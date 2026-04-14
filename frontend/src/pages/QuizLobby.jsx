import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  getParticipantsRequest,
  getRoomByCodeRequest,
  getRoomSessionInfoRequest,
  getSessionResultsRequest
} from '../api/rooms';
import { useAuthStore } from '../store/authStore';
import { useSocketStore } from '../store/socketStore';
import { useSocket } from '../hooks/useSocket';
import { startSessionRequest } from '../api/rooms';
import { getErrorMessage } from '../utils/helpers';

function QuizLobby() {
  const { roomCode } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const user = useAuthStore((state) => state.user);
  const session = useSocketStore((state) => state.session);
  const participants = useSocketStore((state) => state.participants);
  const setParticipantId = useSocketStore((state) => state.setParticipantId);
  const setSocket = useSocketStore((state) => state.setSocket);
  const setConnected = useSocketStore((state) => state.setConnected);
  const setParticipants = useSocketStore((state) => state.setParticipants);
  const setSession = useSocketStore((state) => state.setSession);
  const setActiveQuestion = useSocketStore((state) => state.setActiveQuestion);
  const setTimeLeft = useSocketStore((state) => state.setTimeLeft);
  const clearParticipantId = useSocketStore((state) => state.clearParticipantId);
  const clearActiveParticipation = useSocketStore((state) => state.clearActiveParticipation);
  const removeOrganizerActiveSession = useSocketStore((state) => state.removeOrganizerActiveSession);
  const resetRealtime = useSocketStore((state) => state.resetRealtime);

  const [sessionId, setSessionId] = useState(searchParams.get('sessionId') || '');
  const isHost = useMemo(() => searchParams.get('host') === '1', [searchParams]);
  const participantIdFromQuery = useMemo(() => searchParams.get('participantId') || '', [searchParams]);
  const roomPassword = useMemo(() => searchParams.get('roomPassword') || '', [searchParams]);
  const expiresAtFromQuery = useMemo(() => searchParams.get('expiresAt') || null, [searchParams]);
  const nickname = isHost
    ? 'Host'
    : localStorage.getItem('quiz_nickname') || user?.name || 'Guest';
  const [starting, setStarting] = useState(false);

  const forceExitClosedSession = (message) => {
    const instance = useSocketStore.getState().socket;
    if (instance) {
      instance.removeAllListeners();
      instance.disconnect();
      setSocket(null);
      setConnected(false);
    }

    clearActiveParticipation();
    clearParticipantId();
    removeOrganizerActiveSession(roomCode);
    resetRealtime();
    toast.error(message || 'Сессия завершена или удалена');
    navigate('/dashboard', { replace: true });
  };

  const roomAccess = session?.roomAccess || {};
  const roomMode = session?.mode === 'individual' ? 'individual' : 'live';
  const roomVisibility = roomAccess.visibility || 'public';
  const roomPasswordRequired = Boolean(roomAccess.passwordRequired);
  const roomAccessPassword = roomAccess.password;
  const isPasswordRevealed = Boolean(roomAccess.passwordRevealed);
  const expiresAt = session?.expiresAt || expiresAtFromQuery || null;

  const formatMoscowDateTime = (value) => {
    if (!value) return 'не установлено';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return 'не установлено';

    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Europe/Moscow',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(parsed);
  };

  useEffect(() => {
    // Reset any previous gameplay state when mounting lobby
    resetRealtime();
  }, [resetRealtime, roomCode]);

  useEffect(() => {
    if (isHost) {
      clearParticipantId();
    }
  }, [isHost, clearParticipantId]);

  useEffect(() => {
    if (!isHost && participantIdFromQuery) {
      setParticipantId(participantIdFromQuery);
    }
  }, [isHost, participantIdFromQuery, setParticipantId]);

  useEffect(() => {
    setParticipants([]);
  }, [roomCode, setParticipants]);

  const { socket } = useSocket({
    roomCode,
    nickname,
    userId: user?.id,
    enabled: Boolean(roomCode),
    isHost,
    roomPassword,
    expiresAtHint: expiresAtFromQuery
  });

  useEffect(() => {
    if (session?.id && !sessionId) {
      setSessionId(session.id);
    }
  }, [session, sessionId]);

  useEffect(() => {
    if (!sessionId && roomCode) {
      getRoomSessionInfoRequest(roomCode)
        .then((data) => {
          setSessionId(data.id);
          setSession((previous) => ({
            ...(previous || {}),
            ...data,
            expiresAt: data?.expiresAt || previous?.expiresAt || expiresAtFromQuery || null
          }));
        })
        .catch((error) => {
          const message = getErrorMessage(error);
          if (error?.response?.status === 404 || /session not found|room not found/i.test(message)) {
            forceExitClosedSession('Комната больше не существует');
            return;
          }
          toast.error(message);
        });
    }
  }, [roomCode, sessionId]);

  useEffect(() => {
    if (!roomCode || expiresAt) return;

    getRoomByCodeRequest(roomCode)
      .then((room) => {
        if (!room?.expiresAt) return;

        setSession((previous) => ({
          ...(previous || {}),
          expiresAt: room.expiresAt
        }));
      })
      .catch(() => {});
  }, [roomCode, expiresAt, setSession]);

  useEffect(() => {
    if (!sessionId || !roomCode) return undefined;

    let cancelled = false;

    const syncSessionState = async () => {
      try {
        const data = await getRoomSessionInfoRequest(roomCode);
        if (cancelled) return;

        setSessionId(data.id);
        setSession((previous) => ({
          ...(previous || {}),
          ...data,
          expiresAt: data?.expiresAt || previous?.expiresAt || expiresAtFromQuery || null
        }));
        if (data.status === 'finished') {
          forceExitClosedSession('Комната закрыта организатором');
          return;
        }
        if (data.status === 'active') {
          navigate(`/play/${roomCode}?sessionId=${data.id}&host=${isHost ? '1' : '0'}`);
        }
      } catch (error) {
        if (!cancelled) {
          const message = getErrorMessage(error);
          if (error?.response?.status === 404 || /session not found|room not found/i.test(message)) {
            forceExitClosedSession('Комната больше не существует');
            return;
          }
          toast.error(message);
        }
      }
    };

    syncSessionState();
    const intervalId = setInterval(syncSessionState, 2000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [roomCode, sessionId, isHost, navigate, setSession, expiresAtFromQuery]);

  useEffect(() => {
    if (!sessionId) return undefined;
    const loadParticipants = () => {
      getParticipantsRequest(sessionId)
        .then(setParticipants)
        .catch(() => {});
    };

    loadParticipants();
    const intervalId = setInterval(loadParticipants, 3000);
    return () => clearInterval(intervalId);
  }, [sessionId, setParticipants]);

  useEffect(() => {
    if (!socket) return undefined;

    const handleAborted = (payload) => {
      forceExitClosedSession(payload?.message || 'Комната была завершена организатором');
    };

    socket.on('quiz-aborted', handleAborted);
    socket.on('session_aborted', handleAborted);

    return () => {
      socket.off('quiz-aborted', handleAborted);
      socket.off('session_aborted', handleAborted);
    };
  }, [
    socket,
    roomCode,
    navigate,
    clearActiveParticipation,
    clearParticipantId,
    removeOrganizerActiveSession,
    resetRealtime
  ]);

  const handleStart = async () => {
    if (!sessionId) {
      toast.error('Сессия еще не загружена');
      return;
    }

    setStarting(true);
    try {
      await startSessionRequest(sessionId);
      navigate(`/play/${roomCode}?sessionId=${sessionId}&host=1`);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setStarting(false);
    }
  };

  const handleRevealPassword = () => {
    const socket = useSocketStore.getState().socket;
    if (!socket || !roomCode) {
      toast.error('Соединение с комнатой еще не установлено');
      return;
    }

    socket.emit('reveal-room-password', { roomCode }, (response) => {
      if (!response?.success) {
        toast.error(response?.error || 'Не удалось показать пароль');
        return;
      }

      toast.success('Пароль комнаты показан всем участникам');
    });
  };

  const handleLeaveRoom = () => {
    const disconnectSocket = () => {
      const instance = useSocketStore.getState().socket;
      if (!instance) return;

      instance.removeAllListeners();
      instance.disconnect();
      setSocket(null);
      setConnected(false);
    };

    const socket = useSocketStore.getState().socket;
    if (!socket || !roomCode) {
      disconnectSocket();
      clearParticipantId();
      clearActiveParticipation();
      resetRealtime();
      navigate('/dashboard');
      return;
    }

    socket.emit('leave-room', { roomCode }, () => {
      disconnectSocket();
      clearParticipantId();
      clearActiveParticipation();
      resetRealtime();
      toast.success('Вы вышли из комнаты');
      navigate('/dashboard');
    });
  };

  const handleEndRoom = () => {
    const socketInstance = useSocketStore.getState().socket;

    if (!socketInstance || !roomCode) {
      removeOrganizerActiveSession(roomCode);
      resetRealtime();
      navigate('/dashboard', { replace: true });
      return;
    }

    socketInstance.emit('end-quiz', { roomCode }, (response) => {
      if (!response?.success) {
        toast.error(response?.error || 'Не удалось завершить комнату');
        return;
      }

      removeOrganizerActiveSession(roomCode);
      resetRealtime();
      toast.success('Комната завершена');
      navigate('/dashboard', { replace: true });
    });
  };

  const handleOpenQuizStats = () => {
    if (!sessionId) {
      toast.error('Сессия еще не загружена');
      return;
    }

    navigate(`/history/${sessionId}`);
  };

  const handleStartIndividualAsParticipant = () => {
    if (!sessionId) {
      toast.error('Сессия еще не загружена');
      return;
    }

    if (user?.id) {
      getSessionResultsRequest(sessionId)
        .then((results) => {
          const alreadyFinished = Array.isArray(results)
            ? results.some((item) => item.userId === user.id)
            : false;

          if (alreadyFinished) {
            clearActiveParticipation();
            clearParticipantId();
            navigate(`/results/${roomCode}?sessionId=${sessionId}`);
            return;
          }

          getRoomSessionInfoRequest(roomCode)
            .then((data) => {
              const questions = Array.isArray(data?.quiz?.questions) ? data.quiz.questions : [];
              if (questions.length > 0) {
                const firstQuestion = questions[0];
                const timeLimit = Number(firstQuestion?.timeLimit || data?.quiz?.timeLimitPerQuestion || 30);

                setActiveQuestion({
                  question: {
                    id: firstQuestion.id,
                    text: firstQuestion.questionText,
                    type: firstQuestion.type,
                    selectionType: firstQuestion.selectionType || 'single',
                    maxSelections: firstQuestion.maxSelections ?? null,
                    imageUrl: firstQuestion.imageUrl,
                    options: (firstQuestion.answerOptions || []).map((option) => ({
                      id: option.id,
                      text: option.optionText
                    }))
                  },
                  timeLimit,
                  totalQuestions: questions.length,
                  currentIndex: 1
                });
                setTimeLeft(timeLimit);
              }

              navigate(`/play/${roomCode}?sessionId=${sessionId}&host=0&mode=individual`);
            })
            .catch(() => {
              navigate(`/play/${roomCode}?sessionId=${sessionId}&host=0&mode=individual`);
            });
        })
        .catch(() => {
          getRoomSessionInfoRequest(roomCode)
            .then((data) => {
              const questions = Array.isArray(data?.quiz?.questions) ? data.quiz.questions : [];
              if (questions.length > 0) {
                const firstQuestion = questions[0];
                const timeLimit = Number(firstQuestion?.timeLimit || data?.quiz?.timeLimitPerQuestion || 30);

                setActiveQuestion({
                  question: {
                    id: firstQuestion.id,
                    text: firstQuestion.questionText,
                    type: firstQuestion.type,
                    selectionType: firstQuestion.selectionType || 'single',
                    maxSelections: firstQuestion.maxSelections ?? null,
                    imageUrl: firstQuestion.imageUrl,
                    options: (firstQuestion.answerOptions || []).map((option) => ({
                      id: option.id,
                      text: option.optionText
                    }))
                  },
                  timeLimit,
                  totalQuestions: questions.length,
                  currentIndex: 1
                });
                setTimeLeft(timeLimit);
              }

              navigate(`/play/${roomCode}?sessionId=${sessionId}&host=0&mode=individual`);
            })
            .catch(() => {
              navigate(`/play/${roomCode}?sessionId=${sessionId}&host=0&mode=individual`);
            });
        });

      return;
    }

    getRoomSessionInfoRequest(roomCode)
      .then((data) => {
        const questions = Array.isArray(data?.quiz?.questions) ? data.quiz.questions : [];
        if (questions.length > 0) {
          const firstQuestion = questions[0];
          const timeLimit = Number(firstQuestion?.timeLimit || data?.quiz?.timeLimitPerQuestion || 30);

          setActiveQuestion({
            question: {
              id: firstQuestion.id,
              text: firstQuestion.questionText,
              type: firstQuestion.type,
              selectionType: firstQuestion.selectionType || 'single',
              maxSelections: firstQuestion.maxSelections ?? null,
              imageUrl: firstQuestion.imageUrl,
              options: (firstQuestion.answerOptions || []).map((option) => ({
                id: option.id,
                text: option.optionText
              }))
            },
            timeLimit,
            totalQuestions: questions.length,
            currentIndex: 1
          });
          setTimeLeft(timeLimit);
        }

        navigate(`/play/${roomCode}?sessionId=${sessionId}&host=0&mode=individual`);
      })
      .catch(() => {
        navigate(`/play/${roomCode}?sessionId=${sessionId}&host=0&mode=individual`);
      });
  };

  const modeLabel = roomMode === 'individual' ? 'Индивидуальный' : 'Обычный';
  const visibilityLabel = roomVisibility === 'private' ? 'Приватная' : 'Публичная';

  return (
    <div className="lobby-page stack-lg">
      <section className="lobby-shell home-reveal">
        <div className="lobby-hero-head">
          <div>
            <span className="hero-badge lobby-badge">Лобби квиза</span>
            <h2>Комната {roomCode}</h2>
            <p>
              {isHost
                ? 'Управляйте запуском и следите за подключением участников в реальном времени.'
                : 'Дождитесь старта от организатора или начните индивидуальное прохождение.'}
            </p>
          </div>

          <article className="lobby-code-card" aria-label="Код комнаты">
            <span>Код комнаты</span>
            <strong>{roomCode}</strong>
            <small>Поделитесь кодом с участниками</small>
          </article>
        </div>

        <div className="lobby-meta-grid">
          <article>
            <span>Режим</span>
            <strong>{modeLabel}</strong>
          </article>
          <article>
            <span>Тип комнаты</span>
            <strong>{visibilityLabel}</strong>
          </article>
          <article>
            <span>Участников</span>
            <strong>{participants.length}</strong>
          </article>
          <article>
            <span>Статус</span>
            <strong>{isHost ? 'Вы организатор' : 'Вы участник'}</strong>
          </article>
        </div>

        {roomMode === 'individual' ? (
          <p className="muted lobby-expiry">Действует до: {formatMoscowDateTime(expiresAt)} (MSK)</p>
        ) : null}

        {roomVisibility === 'private' && roomPasswordRequired ? (
          <div className="lobby-password-card">
            <div className="row-between">
              <strong>Пароль комнаты</strong>
              {isHost && !isPasswordRevealed ? (
                <button className="btn ghost" onClick={handleRevealPassword}>
                  Показывать
                </button>
              ) : null}
            </div>
            <p className="lobby-password-value">{roomAccessPassword || '••••••••'}</p>
            {!roomAccessPassword ? (
              <p className="muted">Пароль пока виден только организатору</p>
            ) : null}
          </div>
        ) : null}

        {roomVisibility === 'private' && !roomPasswordRequired ? (
          <p className="muted">Приватная комната без пароля: вход только по коду комнаты.</p>
        ) : null}

        {isHost ? (
          <div className="lobby-actions row-actions">
            {roomMode !== 'individual' ? (
              <button className="btn" onClick={handleStart} disabled={starting || !sessionId}>
                {starting ? 'Запуск...' : 'Начать квиз'}
              </button>
            ) : (
              <button className="btn ghost" onClick={handleOpenQuizStats} disabled={!sessionId}>
                Статистика квиза
              </button>
            )}
            <button className="btn danger" onClick={handleEndRoom}>
              Завершить квиз
            </button>
          </div>
        ) : (
          <div className="lobby-participant-actions stack">
            <p>
              {roomMode === 'individual'
                ? 'Можно начать прохождение в любой момент, пока комната активна.'
                : 'Ожидаем запуск квиза организатором...'}
            </p>
            {roomMode === 'individual' ? (
              <button className="btn" onClick={handleStartIndividualAsParticipant}>
                Начать
              </button>
            ) : null}
            <button className="btn ghost" onClick={handleLeaveRoom}>
              Выйти из комнаты
            </button>
          </div>
        )}
      </section>

      <section className="card lobby-participants-card home-reveal">
        <div className="row-between">
          <h3>Участники</h3>
          <span className="muted">{participants.length} подключено</span>
        </div>
        <div className="stack">
          {participants.map((participant) => (
            <div className="lobby-participant-row" key={participant.id}>
              <div className="history-main">
                {participant.userId ? (
                  <strong>
                    <Link to={`/profile/${participant.userId}`}>{participant.nickname}</Link>
                  </strong>
                ) : (
                  <strong>{participant.nickname}</strong>
                )}
                <span className="muted">Готов к старту</span>
              </div>
              <span className="lobby-score-pill">{participant.score} очков</span>
            </div>
          ))}
          {participants.length === 0 ? (
            <p className="muted">Пока никто не подключился. Отправьте код комнаты участникам.</p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

export default QuizLobby;
