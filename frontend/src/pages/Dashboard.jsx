import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import dayjs from 'dayjs';
import 'dayjs/locale/ru';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  abortSessionRequest,
  createRoomRequest,
  getMyOrganizerActiveSessionsRequest,
  getRoomSessionInfoRequest
} from '../api/rooms';
import {
  deleteQuizRequest,
  publishQuizRequest,
  unpublishQuizRequest,
  restoreQuizRequest
} from '../api/quizzes';
import { getOrganizerHistoryRequest, getParticipantHistoryRequest } from '../api/users';
import { useAuthStore } from '../store/authStore';
import { useSocketStore } from '../store/socketStore';
import { useQuizStore } from '../store/quizStore';
import { USER_ROLES } from '../utils/constants';
import { formatDateTime, getErrorMessage } from '../utils/helpers';

const ITEMS_PER_PAGE = 5;
const DASHBOARD_STATE_KEY_PREFIX = 'vk_quiz_dashboard_state_v1';
const MOSCOW_TIMEZONE = 'Europe/Moscow';

dayjs.extend(utc);
dayjs.extend(timezone);

function getDashboardStateKey(user) {
  const userId = user?.id || 'guest';
  const role = user?.role || 'unknown';
  return `${DASHBOARD_STATE_KEY_PREFIX}:${userId}:${role}`;
}

function Dashboard() {
  const user = useAuthStore((state) => state.user);
  const loadQuizzes = useQuizStore((state) => state.loadQuizzes);
  const quizzes = useQuizStore((state) => state.quizzes);
  const isLoading = useQuizStore((state) => state.isLoading);
  const navigate = useNavigate();
  const setOrganizerActiveSessions = useSocketStore((state) => state.setOrganizerActiveSessions);

  const [history, setHistory] = useState([]);
  const [restoringSessionId, setRestoringSessionId] = useState(null);
  const [quizzesPage, setQuizzesPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [isStateHydrated, setIsStateHydrated] = useState(false);
  const [isIndividualLaunchModalOpen, setIsIndividualLaunchModalOpen] = useState(false);
  const [pendingIndividualQuizId, setPendingIndividualQuizId] = useState('');
  const [launchExpiryMode, setLaunchExpiryMode] = useState('datetime');
  const [launchDurationMinutes, setLaunchDurationMinutes] = useState('1440');
  const [launchDate, setLaunchDate] = useState(null);
  const [launchTime, setLaunchTime] = useState('');

  const isOrganizer = user?.role === USER_ROLES.ORGANIZER;

  const completedQuizIds = useMemo(() => {
    if (isOrganizer) return new Set();
    return new Set(
      history
        .map((item) => item.quiz?.id)
        .filter(Boolean)
    );
  }, [history, isOrganizer]);

  const visibleQuizzes = useMemo(() => {
    if (isOrganizer) {
      return quizzes.filter((quiz) => quiz.quizSessions?.[0]?.status !== 'finished');
    }

    return quizzes.filter((quiz) => !completedQuizIds.has(quiz.id));
  }, [quizzes, isOrganizer, completedQuizIds]);

  const totalQuizzesPages = Math.max(1, Math.ceil(visibleQuizzes.length / ITEMS_PER_PAGE));
  const totalHistoryPages = Math.max(1, Math.ceil(history.length / ITEMS_PER_PAGE));

  const pagedQuizzes = useMemo(() => {
    const start = (quizzesPage - 1) * ITEMS_PER_PAGE;
    return visibleQuizzes.slice(start, start + ITEMS_PER_PAGE);
  }, [visibleQuizzes, quizzesPage]);

  const pagedHistory = useMemo(() => {
    const start = (historyPage - 1) * ITEMS_PER_PAGE;
    return history.slice(start, start + ITEMS_PER_PAGE);
  }, [history, historyPage]);

  useEffect(() => {
    setQuizzesPage((prev) => Math.min(prev, totalQuizzesPages));
  }, [totalQuizzesPages]);

  useEffect(() => {
    setHistoryPage((prev) => Math.min(prev, totalHistoryPages));
  }, [totalHistoryPages]);

  const loadHistory = async () => {
    const historyRequest = isOrganizer ? getOrganizerHistoryRequest : getParticipantHistoryRequest;
    const data = await historyRequest();
    setHistory(data);
  };

  useEffect(() => {
    if (!user?.id) {
      setIsStateHydrated(true);
      return;
    }

    try {
      const raw = sessionStorage.getItem(getDashboardStateKey(user));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.history)) {
            setHistory(parsed.history);
          }

          if (Number(parsed.quizzesPage) > 0) {
            setQuizzesPage(Number(parsed.quizzesPage));
          }

          if (Number(parsed.historyPage) > 0) {
            setHistoryPage(Number(parsed.historyPage));
          }
        }
      }
    } catch {
      // Ignore invalid persisted state.
    } finally {
      setIsStateHydrated(true);
    }
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (!isStateHydrated || !user?.id) return;

    const payload = {
      history,
      quizzesPage,
      historyPage
    };

    try {
      sessionStorage.setItem(getDashboardStateKey(user), JSON.stringify(payload));
    } catch {
      // Ignore storage write errors.
    }
  }, [isStateHydrated, user?.id, user?.role, history, quizzesPage, historyPage]);

  useEffect(() => {
    loadQuizzes().catch((error) => toast.error(getErrorMessage(error)));
    loadHistory().catch(() => setHistory([]));
  }, [loadQuizzes, isOrganizer]);

  const modeLabel = (mode) => (mode === 'individual' ? 'Индивидуальный' : 'Обычный');
  const compactModeLabel = (mode) => (mode === 'individual' ? 'individual' : 'live');

  const getMoscowNow = () => dayjs().tz(MOSCOW_TIMEZONE);

  const toMoscowDateTime = (dateValue, timeValue) => {
    if (!dateValue || !timeValue) return null;

    const datePart = dayjs(dateValue).format('YYYY-MM-DD');
    const timePart = String(timeValue);
    return dayjs.tz(`${datePart} ${timePart}`, 'YYYY-MM-DD HH:mm', MOSCOW_TIMEZONE);
  };

  const getDefaultIndividualExpiry = () => {
    const target = getMoscowNow().add(1, 'day').startOf('minute');
    return {
      date: target,
      time: target.format('HH:mm')
    };
  };

  const openIndividualLaunchModal = (quizId) => {
    const defaults = getDefaultIndividualExpiry();
    setPendingIndividualQuizId(quizId);
    setLaunchExpiryMode('datetime');
    setLaunchDurationMinutes('1440');
    setLaunchDate(defaults.date);
    setLaunchTime(defaults.time);
    setIsIndividualLaunchModalOpen(true);
  };

  const closeIndividualLaunchModal = () => {
    setIsIndividualLaunchModalOpen(false);
    setPendingIndividualQuizId('');
  };

  const parseRules = (rules) => {
    if (!rules) return {};
    if (typeof rules === 'object') return rules;
    try {
      return JSON.parse(rules);
    } catch {
      return {};
    }
  };

  const syncOrganizerActiveSessions = async () => {
    if (!isOrganizer) return;

    try {
      const sessions = await getMyOrganizerActiveSessionsRequest();
      setOrganizerActiveSessions(
        (sessions || []).map((session) => ({
          roomCode: session.roomCode,
          sessionId: session.sessionId,
          status: session.status,
          quizTitle: session.quizTitle || ''
        }))
      );
    } catch {
      // Keep current local banner state on transient API errors.
    }
  };

  const handleStartQuiz = async (quizId, mode = 'live', expiresAt = null, shouldNavigate = false) => {
    try {
      const options = { mode };
      if (expiresAt) {
        options.expiresAt = expiresAt;
      }

      const session = await createRoomRequest(quizId, options);
      const label = modeLabel(mode);
      if (session?.reused) {
        toast.success(`${label} комната уже существует: ${session.roomCode}`);
      } else {
        toast.success(`${label} комната ${session.roomCode} создана`);
      }
      await loadQuizzes();
      await syncOrganizerActiveSessions();

      if (shouldNavigate) {
        const effectiveExpiresAt = session?.expiresAt || expiresAt || null;
        const expiresAtQuery = effectiveExpiresAt
          ? `&expiresAt=${encodeURIComponent(effectiveExpiresAt)}`
          : '';

        navigate(`/lobby/${session.roomCode}?sessionId=${session.id}&host=1${expiresAtQuery}`);
      }
    } catch (error) {
      if (error?.response?.status === 409) {
        toast.error('У вас уже запущено 3 сессии. Завершите одну из них, чтобы создать новую.');
        return;
      }
      toast.error(getErrorMessage(error));
    }
  };

  const handleConfirmIndividualLaunch = async () => {
    if (!pendingIndividualQuizId) {
      toast.error('Квиз не выбран');
      return;
    }

    let expiresAt = null;

    if (launchExpiryMode === 'duration') {
      const minutes = Number(launchDurationMinutes);
      if (!Number.isInteger(minutes) || minutes <= 0) {
        toast.error('Укажите корректное количество минут');
        return;
      }

      if (minutes > 7 * 24 * 60) {
        toast.error('Максимальная длительность: 7 дней');
        return;
      }

      expiresAt = new Date(Date.now() + minutes * 60 * 1000).toISOString();
    } else {
      if (!launchDate) {
        toast.error('Сначала выберите дату');
        return;
      }

      if (!launchTime) {
        toast.error('Выберите время');
        return;
      }

      if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(String(launchTime))) {
        toast.error('Время должно быть в формате HH:mm');
        return;
      }

      const target = toMoscowDateTime(launchDate, launchTime);
      if (!target || !target.isValid()) {
        toast.error('Некорректная дата или время');
        return;
      }

      const nowMoscow = getMoscowNow();
      const diff = target.valueOf() - nowMoscow.valueOf();
      if (diff <= 0) {
        toast.error('Дата окончания должна быть в будущем');
        return;
      }

      if (diff > 7 * 24 * 60 * 60 * 1000) {
        toast.error('Срок действия не может быть больше 7 дней');
        return;
      }

      expiresAt = target.toISOString();
    }

    await handleStartQuiz(pendingIndividualQuizId, 'individual', expiresAt, false);
    closeIndividualLaunchModal();
  };

  const handleInterruptSession = async (sessionId) => {
    if (!sessionId) return;

    const confirmed = window.confirm('Прервать текущую сессию для этого квиза?');
    if (!confirmed) return;

    try {
      await abortSessionRequest(sessionId);
      toast.success('Сессия прервана');
      await Promise.all([loadQuizzes(), loadHistory(), syncOrganizerActiveSessions()]);
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const handlePublish = async (quizId) => {
    try {
      await publishQuizRequest(quizId);
      toast.success('Квиз опубликован');
      await loadQuizzes();
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const handleUnpublish = async (quizId) => {
    try {
      await unpublishQuizRequest(quizId);
      toast.success('Квиз снят с публикации');
      await loadQuizzes();
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const handleDelete = async (quizId) => {
    try {
      await deleteQuizRequest(quizId);
      toast.success('Квиз удалён');
      await loadQuizzes();
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const handleJoinPublicQuiz = async (quiz) => {
    const roomCode = quiz?.activeSession?.roomCode;
    const sessionId = quiz?.activeSession?.id;

    if (!roomCode || !sessionId) {
      toast.error('Сейчас нет активной комнаты для этого квиза');
      return;
    }

    try {
      const sessionInfo = await getRoomSessionInfoRequest(roomCode);
      const expiresAt = sessionInfo?.expiresAt || '';
      const expiresAtQuery = expiresAt ? `&expiresAt=${encodeURIComponent(expiresAt)}` : '';
      navigate(`/lobby/${roomCode}?sessionId=${sessionId}${expiresAtQuery}`);
    } catch {
      navigate(`/lobby/${roomCode}?sessionId=${sessionId}`);
    }
  };

  const openHistorySession = (sessionId) => {
    if (!sessionId) return;
    navigate(`/history/${sessionId}`);
  };

  const handleRestoreQuiz = async (sessionId) => {
    if (!sessionId) return;

    setRestoringSessionId(sessionId);
    try {
      await restoreQuizRequest(sessionId);

      await loadQuizzes();
      toast.success('Квиз скопирован в разделе «Квизы»');
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setRestoringSessionId(null);
    }
  };

  const handleOpenOrganizerSession = (openSession, roomCodeFallback = '') => {
    if (!openSession?.id) return;

    const roomCode = openSession.roomCode || roomCodeFallback;
    if (!roomCode) return;

    navigate(
      openSession.status === 'active'
        ? `/play/${roomCode}?sessionId=${openSession.id}&host=1`
        : `/lobby/${roomCode}?sessionId=${openSession.id}&host=1`
    );
  };

  return (
    <div className="dashboard-page stack-lg">
      <section className="card dashboard-hero">
        <div className="dashboard-hero-head">
          <div>
            <h2>Личный кабинет</h2>
            <p>
              Пользователь: <strong>{user?.name}</strong> ({user?.role})
            </p>
          </div>
          <span className="dashboard-role-pill">{isOrganizer ? 'Организатор' : 'Участник'}</span>
        </div>
        <div className="dashboard-kpis">
          <article>
            <span>Доступных квизов</span>
            <strong>{visibleQuizzes.length}</strong>
          </article>
          <article>
            <span>Записей в истории</span>
            <strong>{history.length}</strong>
          </article>
          <article>
            <span>Страница квизов</span>
            <strong>{quizzesPage}/{totalQuizzesPages}</strong>
          </article>
          <article>
            <span>Страница истории</span>
            <strong>{historyPage}/{totalHistoryPages}</strong>
          </article>
        </div>
      </section>

      <section className="card dashboard-section">
        <div className="row-between dashboard-section-head">
          <h3>Квизы</h3>
          {isOrganizer ? (
            <div className="row-actions">
              <Link className="btn" to="/quizzes/new">
                Создать квиз
              </Link>
              <Link className="btn ghost" to="/quizzes/new?mode=individual">
                Создать индивидуальный квиз
              </Link>
            </div>
          ) : null}
        </div>

        {isLoading ? <p>Загружаем...</p> : null}
        {!isLoading && visibleQuizzes.length === 0 ? <p>Квизов пока нет.</p> : null}

        <div className="stack">
          {pagedQuizzes.map((quiz) => {
            const openSession = (quiz.quizSessions || []).find(
              (session) => session.status === 'waiting' || session.status === 'active'
            );
            const hasAnySession = Number(quiz?._count?.quizSessions || 0) > 0;
            const rules = parseRules(quiz.rules);
            const visibilityLabel = rules.visibility === 'private' ? 'private' : 'public';
            const isIndividualQuiz = rules.quizMode === 'individual';
            const typeLabel = isIndividualQuiz ? 'individual' : '';
            const canEditQuiz = !quiz.isPublished && !hasAnySession;
            const hasOpenSessionForOrganizer = Boolean(isOrganizer && openSession?.id);

            return (
            <article
              key={quiz.id}
              className={`quiz-row dashboard-quiz-row ${(!isOrganizer && quiz.activeSession) || hasOpenSessionForOrganizer ? 'clickable' : ''}`}
              role={(!isOrganizer && quiz.activeSession) || hasOpenSessionForOrganizer ? 'button' : undefined}
              tabIndex={(!isOrganizer && quiz.activeSession) || hasOpenSessionForOrganizer ? 0 : undefined}
              onClick={
                !isOrganizer && quiz.activeSession
                  ? () => handleJoinPublicQuiz(quiz)
                  : hasOpenSessionForOrganizer
                    ? () => handleOpenOrganizerSession(openSession, quiz.roomCode)
                    : undefined
              }
              onKeyDown={
                (!isOrganizer && quiz.activeSession) || hasOpenSessionForOrganizer
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                      if (!isOrganizer && quiz.activeSession) {
                        handleJoinPublicQuiz(quiz);
                        return;
                      }

                      if (hasOpenSessionForOrganizer) {
                        handleOpenOrganizerSession(openSession, quiz.roomCode);
                      }
                      }
                    }
                  : undefined
              }
            >
              <div>
                <p className="muted" style={{ marginBottom: '0.2rem', textTransform: 'lowercase' }}>
                  {typeLabel ? `${typeLabel} • ${visibilityLabel}` : visibilityLabel}
                </p>
                <div className="row-between">
                  <h4>{quiz.title}</h4>
                  {quiz.category ? <span className="category-pill">{quiz.category}</span> : null}
                </div>
                <p>{quiz.description || 'Без описания'}</p>
                {!isOrganizer && quiz.organizer?.id ? (
                  <p className="muted">
                    Организатор:{' '}
                    <Link
                      to={`/profile/${quiz.organizer.id}`}
                      onClick={(event) => event.stopPropagation()}
                    >
                      {quiz.organizer.name}
                    </Link>
                  </p>
                ) : null}
                {!isOrganizer ? (
                  <p className="muted">
                    {quiz.activeSession
                      ? `Комната: ${quiz.activeSession.roomCode} (${modeLabel(quiz.activeSession.mode || 'live')})`
                      : 'Активной комнаты сейчас нет'}
                  </p>
                ) : null}
                {isOrganizer && openSession ? (
                  <p className="muted">Активный режим: {modeLabel(openSession.mode || 'live')}</p>
                ) : null}
              </div>
              <div className="row-actions" onClick={(event) => event.stopPropagation()}>
                {isOrganizer ? (
                  <>
                    {openSession ? (
                      <button
                        className="btn danger"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleInterruptSession(openSession.id);
                        }}
                      >
                        Прервать
                      </button>
                    ) : null}

                    {!openSession && canEditQuiz ? (
                      <Link
                        className="btn ghost"
                        to={`/quizzes/${quiz.id}/edit`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        Редактировать
                      </Link>
                    ) : null}

                    {!openSession && quiz.isPublished ? (
                      <button
                        className="btn ghost"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleUnpublish(quiz.id);
                        }}
                      >
                        Снять с публикации
                      </button>
                    ) : null}

                    {!openSession && !quiz.isPublished ? (
                      <button
                        className="btn ghost"
                        onClick={(event) => {
                          event.stopPropagation();
                          handlePublish(quiz.id);
                        }}
                      >
                        Опубликовать
                      </button>
                    ) : null}

                    {!openSession && quiz.isPublished ? (
                      <button
                        className="btn"
                        onClick={(event) => {
                          event.stopPropagation();
                          if (isIndividualQuiz) {
                            openIndividualLaunchModal(quiz.id);
                            return;
                          }

                          handleStartQuiz(quiz.id, 'live', null, false);
                        }}
                      >
                        Запустить
                      </button>
                    ) : null}
                    <button
                      className="btn danger"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleDelete(quiz.id);
                      }}
                    >
                      Удалить
                    </button>
                  </>
                ) : null}
              </div>
            </article>
            );
          })}
        </div>

        {visibleQuizzes.length > ITEMS_PER_PAGE ? (
          <div className="row-between">
            <button
              className="btn ghost"
              type="button"
              onClick={() => setQuizzesPage((prev) => Math.max(1, prev - 1))}
              disabled={quizzesPage === 1}
            >
              ←
            </button>
            <span className="muted">Страница {quizzesPage} из {totalQuizzesPages}</span>
            <button
              className="btn ghost"
              type="button"
              onClick={() => setQuizzesPage((prev) => Math.min(totalQuizzesPages, prev + 1))}
              disabled={quizzesPage === totalQuizzesPages}
            >
              →
            </button>
          </div>
        ) : null}
      </section>

      <section className="card dashboard-section">
        <h3>История</h3>
        {history.length === 0 ? <p>История пока пуста.</p> : null}
        {pagedHistory.map((item) => {
          const sessionId = item.session?.id || item.id;
          const isFinishedOrganizerHistory = isOrganizer && item.status === 'finished';
          const visibilityLabel = item.visibility === 'private' ? 'private' : 'public';
          const modeBadge = compactModeLabel(item.mode);

          return (
          <div
            key={item.id || item.session?.id || item.roomCode}
            className="history-row dashboard-history-row clickable"
            role="button"
            tabIndex={0}
            onClick={() => openHistorySession(sessionId)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openHistorySession(sessionId);
              }
            }}
          >
            <div className="history-main">
            <p className="muted" style={{ marginBottom: '0.2rem', textTransform: 'lowercase' }}>
              {modeBadge} • {visibilityLabel}
            </p>
            <strong>
              {item.quiz?.title || 'Сессия'}
              {isOrganizer ? ` (${item.status === 'finished' ? 'Завершен' : 'В процессе'})` : ''}
            </strong>
            <span>{formatDateTime(item.finishedAt || item.completedAt || item.createdAt)}</span>
            </div>
            <div className="history-actions" onClick={(e) => e.stopPropagation()}>
              {isFinishedOrganizerHistory ? (
                <button
                  className="btn ghost"
                  onClick={() => handleRestoreQuiz(sessionId)}
                  disabled={restoringSessionId === sessionId}
                >
                  {restoringSessionId === sessionId ? 'Копируем...' : 'Скопировать'}
                </button>
              ) : null}
            </div>
          </div>
        );})}

        {history.length > ITEMS_PER_PAGE ? (
          <div className="row-between">
            <button
              className="btn ghost"
              type="button"
              onClick={() => setHistoryPage((prev) => Math.max(1, prev - 1))}
              disabled={historyPage === 1}
            >
              ←
            </button>
            <span className="muted">Страница {historyPage} из {totalHistoryPages}</span>
            <button
              className="btn ghost"
              type="button"
              onClick={() => setHistoryPage((prev) => Math.min(totalHistoryPages, prev + 1))}
              disabled={historyPage === totalHistoryPages}
            >
              →
            </button>
          </div>
        ) : null}
      </section>

      {isIndividualLaunchModalOpen ? (
        <div className="modal-backdrop" onClick={closeIndividualLaunchModal}>
          <section className="modal-card" onClick={(event) => event.stopPropagation()}>
            <h3>Запуск индивидуального квиза</h3>
            <p className="muted">Выберите, до какого момента комната будет доступна.</p>

            <div className="row-actions" style={{ marginTop: '0.4rem' }}>
              <button
                type="button"
                className={`btn ${launchExpiryMode === 'datetime' ? '' : 'ghost'}`}
                onClick={() => setLaunchExpiryMode('datetime')}
              >
                Дата и время
              </button>
              <button
                type="button"
                className={`btn ${launchExpiryMode === 'duration' ? '' : 'ghost'}`}
                onClick={() => setLaunchExpiryMode('duration')}
              >
                Минуты с текущего момента
              </button>
            </div>

            {launchExpiryMode === 'duration' ? (
              <div className="stack">
                <label htmlFor="individual-duration">Минут до окончания</label>
                <input
                  id="individual-duration"
                  type="number"
                  min={1}
                  max={7 * 24 * 60}
                  value={launchDurationMinutes}
                  onChange={(event) => setLaunchDurationMinutes(event.target.value)}
                />
              </div>
            ) : (
              <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale="ru">
                <div className="stack">
                  <label>Дата окончания (Москва, MSK)</label>
                  <DatePicker
                    value={launchDate}
                    onChange={(newValue) => {
                      setLaunchDate(newValue);
                      if (!newValue) {
                        setLaunchTime(null);
                      }
                    }}
                    minDate={getMoscowNow()}
                    maxDate={getMoscowNow().add(7, 'day')}
                    format="DD.MM.YYYY"
                    slotProps={{
                      textField: {
                        inputProps: { readOnly: true },
                        fullWidth: true
                      }
                    }}
                  />

                  {launchDate ? (
                    <div className="stack">
                      <label>Время окончания (Москва, MSK)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="^([01]\\d|2[0-3]):([0-5]\\d)$"
                        placeholder="HH:mm"
                        value={launchTime}
                        onChange={(event) => {
                          const next = event.target.value.replace(/[^0-9:]/g, '').slice(0, 5);
                          setLaunchTime(next);
                        }}
                      />
                      <p className="muted">Формат 24 часа: например 09:30 или 21:45</p>
                    </div>
                  ) : null}
                </div>
              </LocalizationProvider>
            )}

            <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn ghost" onClick={closeIndividualLaunchModal}>
                Отмена
              </button>
              <button type="button" className="btn" onClick={handleConfirmIndividualLaunch}>
                Принять
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

export default Dashboard;
