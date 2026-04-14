import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  getLeaderboardRequest,
  getParticipantsRequest,
  getRoomSessionInfoRequest,
  getSessionResultsRequest,
  quitParticipationRequest
} from '../api/rooms';
import { useSocket } from '../hooks/useSocket';
import { useAuthStore } from '../store/authStore';
import { useSocketStore } from '../store/socketStore';

const normalizeTimeLimit = (value, fallback = 30) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
};

const resolveIndividualProgress = ({
  questions,
  startIndex,
  questionStartedAt,
  fallbackTimeLimit
}) => {
  if (!Array.isArray(questions) || questions.length === 0) {
    return { finished: false, questionIndex: 0, questionStartedAt: Date.now(), remaining: fallbackTimeLimit };
  }

  let index = Math.max(0, Math.min(startIndex, questions.length - 1));
  let startedAt = Number(questionStartedAt || Date.now());
  let now = Date.now();

  while (index < questions.length) {
    const question = questions[index];
    const timeLimit = normalizeTimeLimit(question?.timeLimit ?? fallbackTimeLimit, 30);
    const elapsedMs = now - startedAt;

    if (elapsedMs < timeLimit * 1000) {
      const elapsedSeconds = Math.floor(Math.max(0, elapsedMs) / 1000);
      return {
        finished: false,
        questionIndex: index,
        questionStartedAt: startedAt,
        remaining: Math.max(timeLimit - elapsedSeconds, 0),
        timeLimit
      };
    }

    startedAt += timeLimit * 1000;
    index += 1;
    now = Date.now();
  }

  return {
    finished: true,
    questionIndex: questions.length,
    questionStartedAt: startedAt,
    remaining: 0,
    timeLimit: 0
  };
};

function QuizPlay() {
  const { roomCode } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const user = useAuthStore((state) => state.user);
  const participantId = useSocketStore((state) => state.participantId);
  const activeQuestionPayload = useSocketStore((state) => state.activeQuestion);
  const timeLeft = useSocketStore((state) => state.timeLeft);
  const leaderboard = useSocketStore((state) => state.leaderboard);
  const participants = useSocketStore((state) => state.participants);
  const quizFinishedPayload = useSocketStore((state) => state.quizFinishedPayload);
  const setActiveQuestion = useSocketStore((state) => state.setActiveQuestion);
  const setParticipants = useSocketStore((state) => state.setParticipants);
  const setLeaderboard = useSocketStore((state) => state.setLeaderboard);
  const setTimeLeft = useSocketStore((state) => state.setTimeLeft);
  const setQuizFinishedPayload = useSocketStore((state) => state.setQuizFinishedPayload);
  const setSocket = useSocketStore((state) => state.setSocket);
  const setConnected = useSocketStore((state) => state.setConnected);
  const clearParticipantId = useSocketStore((state) => state.clearParticipantId);
  const clearActiveParticipation = useSocketStore((state) => state.clearActiveParticipation);
  const isHost = useMemo(() => searchParams.get('host') === '1', [searchParams]);
  const forcedIndividualMode = useMemo(() => searchParams.get('mode') === 'individual', [searchParams]);

  const nickname = isHost
    ? 'Host'
    : localStorage.getItem('quiz_nickname') || user?.name || 'Guest';
  const sessionId = searchParams.get('sessionId') || '';
  const individualProgressKey = useMemo(() => {
    if (!sessionId) return null;
    const scopeId = participantId || user?.id || 'anonymous';
    return `individualProgress:${sessionId}:${scopeId}`;
  }, [sessionId, participantId, user?.id]);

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
    if (individualProgressKey) {
      localStorage.removeItem(individualProgressKey);
    }
    toast.error(message || 'Сессия завершена или удалена');
    navigate('/dashboard', { replace: true });
  };

  useEffect(() => {
    if (isHost) {
      clearParticipantId();
    }
  }, [isHost, clearParticipantId]);

  useEffect(() => {
    // Clear only finish payload when entering play route.
    setQuizFinishedPayload(null);
  }, [roomCode, setQuizFinishedPayload]);

  const [selectedOptionIds, setSelectedOptionIds] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [hasAnswered, setHasAnswered] = useState(false);
  const [hydratingQuestion, setHydratingQuestion] = useState(false);
  const [sessionMode, setSessionMode] = useState(forcedIndividualMode ? 'individual' : 'live');
  const [individualQuestions, setIndividualQuestions] = useState([]);
  const [individualQuestionIndex, setIndividualQuestionIndex] = useState(0);
  const [individualQuestionStartedAt, setIndividualQuestionStartedAt] = useState(null);
  const [timedOutQuestionId, setTimedOutQuestionId] = useState(null);
  const [progressRestored, setProgressRestored] = useState(false);

  const { socket } = useSocket({
    roomCode,
    nickname,
    userId: user?.id,
    enabled: Boolean(roomCode),
    isHost
  });

  const question = activeQuestionPayload?.question;

  useEffect(() => {
    if (!roomCode) {
      navigate('/join-room', { replace: true });
    }
  }, [roomCode, navigate]);

  useEffect(() => {
    setSelectedOptionIds([]);
    setHasAnswered(false);
    setTimedOutQuestionId(null);
  }, [question?.id]);

  useEffect(() => {
    if (!quizFinishedPayload) return;
    clearActiveParticipation();
    clearParticipantId();
    if (individualProgressKey) {
      localStorage.removeItem(individualProgressKey);
    }
    navigate(`/results/${roomCode}?sessionId=${sessionId}`);
  }, [
    quizFinishedPayload,
    navigate,
    roomCode,
    sessionId,
    individualProgressKey,
    clearActiveParticipation,
    clearParticipantId
  ]);

  useEffect(() => {
    setProgressRestored(false);
  }, [individualProgressKey]);

  useEffect(() => {
    if (progressRestored) return;
    if (!individualProgressKey) {
      setProgressRestored(true);
      return;
    }

    try {
      const raw = localStorage.getItem(individualProgressKey);
      if (!raw) {
        setProgressRestored(true);
        return;
      }

      const parsed = JSON.parse(raw);
      if (Number.isInteger(parsed?.questionIndex) && parsed.questionIndex >= 0) {
        setIndividualQuestionIndex(parsed.questionIndex);
      }
      if (typeof parsed?.questionStartedAt === 'number' && parsed.questionStartedAt > 0) {
        setIndividualQuestionStartedAt(parsed.questionStartedAt);
      }
    } catch {
      // Ignore invalid stored data.
    } finally {
      setProgressRestored(true);
    }
  }, [individualProgressKey, progressRestored]);

  useEffect(() => {
    if (isHost) return undefined;
    if (!(forcedIndividualMode || sessionMode === 'individual')) return undefined;
    if (!roomCode) return undefined;
    if (question?.id) return undefined;

    let cancelled = false;

    const bootstrapIndividualQuestion = async () => {
      try {
        const sessionData = await getRoomSessionInfoRequest(roomCode);
        if (cancelled) return;

        const allQuestions = Array.isArray(sessionData?.quiz?.questions)
          ? sessionData.quiz.questions
          : [];
        if (!allQuestions.length) return;

        setSessionMode('individual');
        setIndividualQuestions(allQuestions);

        const fallbackTimeLimit = normalizeTimeLimit(sessionData?.quiz?.timeLimitPerQuestion, 30);

        let storedIndex = individualQuestionIndex;
        let storedStartedAt = individualQuestionStartedAt;

        if (individualProgressKey) {
          try {
            const raw = localStorage.getItem(individualProgressKey);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Number.isInteger(parsed?.questionIndex) && parsed.questionIndex >= 0) {
                storedIndex = parsed.questionIndex;
              }
              if (typeof parsed?.questionStartedAt === 'number' && parsed.questionStartedAt > 0) {
                storedStartedAt = parsed.questionStartedAt;
              }
            }
          } catch {
            // Ignore malformed saved progress.
          }
        }

        const progress = resolveIndividualProgress({
          questions: allQuestions,
          startIndex: storedIndex,
          questionStartedAt: storedStartedAt,
          fallbackTimeLimit
        });

        if (progress.finished) {
          clearActiveParticipation();
          clearParticipantId();
          if (socket && roomCode) {
            socket.emit('quit-quiz', { roomCode, completed: true }, () => {});
          }
          navigate(`/results/${roomCode}?sessionId=${sessionId}`);
          return;
        }

        const currentQuestion = allQuestions[progress.questionIndex];
        if (!currentQuestion) return;

        const timeLimit = normalizeTimeLimit(currentQuestion.timeLimit ?? fallbackTimeLimit, 30);

        setIndividualQuestionIndex(progress.questionIndex);
        setIndividualQuestionStartedAt(progress.questionStartedAt);
        setActiveQuestion({
          question: {
            id: currentQuestion.id,
            text: currentQuestion.questionText,
            type: currentQuestion.type,
            selectionType: currentQuestion.selectionType || 'single',
            maxSelections: currentQuestion.maxSelections ?? null,
            imageUrl: currentQuestion.imageUrl,
            options: (currentQuestion.answerOptions || []).map((option) => ({
              id: option.id,
              text: option.optionText
            }))
          },
          timeLimit,
          totalQuestions: allQuestions.length,
          currentIndex: progress.questionIndex + 1
        });
        setTimeLeft(progress.remaining);
      } catch {
        // Keep existing fallback UI and regular polling behavior.
      }
    };

    bootstrapIndividualQuestion();

    return () => {
      cancelled = true;
    };
  }, [
    isHost,
    forcedIndividualMode,
    sessionMode,
    roomCode,
    question?.id,
    individualProgressKey,
    individualQuestionIndex,
    individualQuestionStartedAt,
    socket,
    navigate,
    sessionId,
    setActiveQuestion,
    setTimeLeft
  ]);

  useEffect(() => {
    if (!socket) return undefined;

    const handleAborted = (payload) => {
      forceExitClosedSession(payload?.message || 'Квиз сброшен организатором');
    };

    socket.on('quiz-aborted', handleAborted);
    socket.on('session_aborted', handleAborted);

    return () => {
      socket.off('quiz-aborted', handleAborted);
      socket.off('session_aborted', handleAborted);
    };
  }, [socket, navigate]);

  useEffect(() => {
    let cancelled = false;

    const hydrateCurrentQuestion = async () => {
      if (quizFinishedPayload || hydratingQuestion) {
        return;
      }

      try {
        setHydratingQuestion(true);
        const response = await getRoomSessionInfoRequest(roomCode);
        const sessionData = response;
        const mode = (forcedIndividualMode || sessionData?.mode === 'individual') ? 'individual' : 'live';
        setSessionMode(mode);

        if (!isHost && mode === 'individual' && !progressRestored) {
          return;
        }

        if (sessionData?.status === 'finished') {
          forceExitClosedSession('Комната завершена или срок действия истёк');
          return;
        }

        if (!isHost && mode === 'individual') {
          const allQuestions = Array.isArray(sessionData?.quiz?.questions)
            ? sessionData.quiz.questions
            : [];

          if (!allQuestions.length) {
            return;
          }

          setIndividualQuestions(allQuestions);

          const fallbackTimeLimit = normalizeTimeLimit(sessionData.quiz?.timeLimitPerQuestion, 30);
          const progress = resolveIndividualProgress({
            questions: allQuestions,
            startIndex: individualQuestionIndex,
            questionStartedAt: individualQuestionStartedAt,
            fallbackTimeLimit
          });

          if (progress.finished) {
            toast('Время индивидуального прохождения истекло. Показываем результаты.');
            clearActiveParticipation();
            clearParticipantId();
            if (socket && roomCode) {
              socket.emit('quit-quiz', { roomCode, completed: true }, () => {});
            }
            navigate(`/results/${roomCode}?sessionId=${sessionId}`);
            return;
          }

          if (progress.questionIndex !== individualQuestionIndex) {
            setIndividualQuestionIndex(progress.questionIndex);
          }
          if (progress.questionStartedAt !== individualQuestionStartedAt) {
            setIndividualQuestionStartedAt(progress.questionStartedAt);
          }

          const currentQuestion = allQuestions[progress.questionIndex];
          if (!currentQuestion) {
            return;
          }

          const timeLimit = normalizeTimeLimit(
            currentQuestion.timeLimit ?? fallbackTimeLimit,
            30
          );

          setActiveQuestion((current) => {
            if (
              current?.question?.id === currentQuestion.id &&
              current?.currentIndex === progress.questionIndex + 1 &&
              current?.totalQuestions === allQuestions.length
            ) {
              setTimeLeft(progress.remaining);
              return current;
            }

            setTimeLeft(progress.remaining);

            return {
              question: {
                id: currentQuestion.id,
                text: currentQuestion.questionText,
                type: currentQuestion.type,
                selectionType: currentQuestion.selectionType || 'single',
                maxSelections: currentQuestion.maxSelections ?? null,
                imageUrl: currentQuestion.imageUrl,
                options: (currentQuestion.answerOptions || []).map((option) => ({
                  id: option.id,
                  text: option.optionText
                }))
              },
              timeLimit,
              totalQuestions: allQuestions.length,
              currentIndex: progress.questionIndex + 1
            };
          });
          return;
        }

        if (!sessionData || sessionData.status !== 'active' || !sessionData.currentQuestionId) {
          return;
        }

        const currentQuestion = sessionData.quiz?.questions?.find((item) => item.id === sessionData.currentQuestionId);
        if (!currentQuestion || cancelled) {
          return;
        }

        const timeLimit = normalizeTimeLimit(
          currentQuestion.timeLimit ?? sessionData.quiz?.timeLimitPerQuestion,
          30
        );

        setActiveQuestion((current) => {
          const nextIndex = Math.max(
            (sessionData.quiz?.questions || []).findIndex((item) => item.id === currentQuestion.id) + 1,
            1
          );

          if (
            current?.question?.id === currentQuestion.id &&
            current?.currentIndex === nextIndex &&
            current?.totalQuestions === (sessionData.quiz?.questions?.length || 0)
          ) {
            return current;
          }

          return {
            question: {
              id: currentQuestion.id,
              text: currentQuestion.questionText,
              type: currentQuestion.type,
              selectionType: currentQuestion.selectionType || 'single',
              maxSelections: currentQuestion.maxSelections ?? null,
              imageUrl: currentQuestion.imageUrl,
              options: (currentQuestion.answerOptions || []).map((option) => ({
                id: option.id,
                text: option.optionText
              }))
            },
            timeLimit,
            totalQuestions: sessionData.quiz?.questions?.length || 0,
            currentIndex: nextIndex
          };
        });

        // Automatically sync the countdown timer
        const startedAtTs = sessionData.questionStartedAt
          ? new Date(sessionData.questionStartedAt).getTime()
          : Number.NaN;
        const elapsed = Number.isFinite(startedAtTs)
          ? Math.floor((Date.now() - startedAtTs) / 1000)
          : 0;
        setTimeLeft(Math.max(timeLimit - elapsed, 0));
      } catch (error) {
        if (!cancelled) {
          const message = error?.response?.data?.error || error?.message || '';
          if (error?.response?.status === 404 || /session not found|room not found/i.test(message)) {
            forceExitClosedSession('Сессия больше не существует');
            return;
          }
          console.error('Failed to hydrate current question', error);
        }
      } finally {
        if (!cancelled) {
          setHydratingQuestion(false);
        }
      }
    };

    hydrateCurrentQuestion();
    const intervalId = setInterval(hydrateCurrentQuestion, 1500);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [
    quizFinishedPayload,
    roomCode,
    sessionId,
    hydratingQuestion,
    isHost,
    forcedIndividualMode,
    progressRestored,
    individualQuestionIndex,
    individualQuestionStartedAt,
    setActiveQuestion,
    setTimeLeft
  ]);

  useEffect(() => {
    if (isHost || sessionMode !== 'individual') return undefined;
    if (!question?.id || !activeQuestionPayload?.timeLimit) return undefined;
    if (!individualQuestionStartedAt) return undefined;
    if (!individualProgressKey) return undefined;

    const intervalId = setInterval(() => {
      const elapsedSeconds = Math.floor((Date.now() - individualQuestionStartedAt) / 1000);
      const remaining = Math.max(0, activeQuestionPayload.timeLimit - elapsedSeconds);
      setTimeLeft(remaining);

      localStorage.setItem(individualProgressKey, JSON.stringify({
        questionIndex: Math.max(0, individualQuestionIndex),
        questionStartedAt: individualQuestionStartedAt
      }));
    }, 250);

    return () => clearInterval(intervalId);
  }, [
    isHost,
    sessionMode,
    question?.id,
    activeQuestionPayload?.timeLimit,
    individualQuestionStartedAt,
    individualProgressKey,
    individualQuestionIndex,
    setTimeLeft
  ]);

  useEffect(() => {
    if (isHost) return;
    if (!(forcedIndividualMode || sessionMode === 'individual')) return;
    if (!sessionId || !user?.id) return;

    let cancelled = false;

    const verifyAlreadyCompleted = async () => {
      try {
        const results = await getSessionResultsRequest(sessionId);
        if (cancelled || !Array.isArray(results)) return;

        const alreadyFinished = results.some((item) => item.userId === user.id);
        if (!alreadyFinished) return;

        clearActiveParticipation();
        clearParticipantId();
        if (individualProgressKey) {
          localStorage.removeItem(individualProgressKey);
        }
        navigate(`/results/${roomCode}?sessionId=${sessionId}`, { replace: true });
      } catch {
        // Ignore and continue normal flow.
      }
    };

    void verifyAlreadyCompleted();

    return () => {
      cancelled = true;
    };
  }, [
    isHost,
    forcedIndividualMode,
    sessionMode,
    sessionId,
    user?.id,
    clearActiveParticipation,
    clearParticipantId,
    individualProgressKey,
    navigate,
    roomCode
  ]);

  useEffect(() => {
    if (isHost || sessionMode !== 'individual') return;
    if (!progressRestored) return;
    if (!individualProgressKey) return;
    if (!individualQuestionStartedAt) return;

    const payload = {
      questionIndex: Math.max(0, individualQuestionIndex),
      questionStartedAt: individualQuestionStartedAt
    };
    localStorage.setItem(individualProgressKey, JSON.stringify(payload));
  }, [
    isHost,
    sessionMode,
    progressRestored,
    individualProgressKey,
    individualQuestionIndex,
    individualQuestionStartedAt
  ]);

  useEffect(() => {
    if (isHost || sessionMode !== 'individual') return;
    if (!question?.id) return;
    if (timeLeft > 0) return;
    if (hasAnswered) return;
    if (timedOutQuestionId === question.id) return;

    setTimedOutQuestionId(question.id);

    const advanceAfterTimeout = async () => {
      let questionsSnapshot = individualQuestions;
      const nextQuestionIndex = individualQuestionIndex + 1;

      if (!questionsSnapshot[nextQuestionIndex]) {
        try {
          const refreshed = await getRoomSessionInfoRequest(roomCode);
          const refreshedQuestions = Array.isArray(refreshed?.quiz?.questions)
            ? refreshed.quiz.questions
            : [];

          if (refreshedQuestions.length) {
            questionsSnapshot = refreshedQuestions;
            setIndividualQuestions(refreshedQuestions);
          }
        } catch {
          // Keep local fallback snapshot.
        }
      }

      const totalQuestions = Math.max(
        questionsSnapshot.length,
        Number(activeQuestionPayload?.totalQuestions || 0)
      );

      if (nextQuestionIndex >= totalQuestions || !questionsSnapshot[nextQuestionIndex]) {
        toast('Время вышло. Квиз завершён.');
        clearActiveParticipation();
        clearParticipantId();
        if (socket && roomCode) {
          socket.emit('quit-quiz', { roomCode, completed: true }, () => {});
        }
        navigate(`/results/${roomCode}?sessionId=${sessionId}`);
        return;
      }

      const nextQuestion = questionsSnapshot[nextQuestionIndex];
      const nextTimeLimit = normalizeTimeLimit(
        nextQuestion.timeLimit ?? activeQuestionPayload?.timeLimit,
        30
      );

      setActiveQuestion({
        question: {
          id: nextQuestion.id,
          text: nextQuestion.questionText,
          type: nextQuestion.type,
          selectionType: nextQuestion.selectionType || 'single',
          maxSelections: nextQuestion.maxSelections ?? null,
          imageUrl: nextQuestion.imageUrl,
          options: (nextQuestion.answerOptions || []).map((option) => ({
            id: option.id,
            text: option.optionText
          }))
        },
        timeLimit: nextTimeLimit,
        totalQuestions,
        currentIndex: nextQuestionIndex + 1
      });

      setIndividualQuestionStartedAt(Date.now());
      setIndividualQuestionIndex(nextQuestionIndex);
      setSelectedOptionIds([]);
      setHasAnswered(false);
      setTimeLeft(nextTimeLimit);
      toast('Время вышло. Переходим к следующему вопросу.');
    };

    void advanceAfterTimeout();
  }, [
    isHost,
    sessionMode,
    question?.id,
    timeLeft,
    hasAnswered,
    timedOutQuestionId,
    individualQuestionIndex,
    individualQuestions,
    activeQuestionPayload?.timeLimit,
    individualQuestionStartedAt,
    navigate,
    roomCode,
    sessionId,
    setActiveQuestion,
    setTimeLeft
  ]);

  useEffect(() => {
    if (isHost || sessionMode !== 'individual') return;
    if (question?.id) return;
    if (!individualQuestions.length) return;

    const safeIndex = Math.max(0, Math.min(individualQuestionIndex, individualQuestions.length - 1));
    const currentQuestion = individualQuestions[safeIndex];
    if (!currentQuestion) return;

    const timeLimit = normalizeTimeLimit(currentQuestion.timeLimit ?? activeQuestionPayload?.timeLimit, 30);
    const startedAt = individualQuestionStartedAt || Date.now();
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    const remaining = Math.max(timeLimit - elapsed, 0);

    setActiveQuestion({
      question: {
        id: currentQuestion.id,
        text: currentQuestion.questionText,
        type: currentQuestion.type,
        selectionType: currentQuestion.selectionType || 'single',
        maxSelections: currentQuestion.maxSelections ?? null,
        imageUrl: currentQuestion.imageUrl,
        options: (currentQuestion.answerOptions || []).map((option) => ({
          id: option.id,
          text: option.optionText
        }))
      },
      timeLimit,
      totalQuestions: individualQuestions.length,
      currentIndex: safeIndex + 1
    });
    if (!individualQuestionStartedAt) {
      setIndividualQuestionStartedAt(startedAt);
    }
    setTimeLeft(remaining);
  }, [
    isHost,
    sessionMode,
    question?.id,
    individualQuestions,
    individualQuestionIndex,
    activeQuestionPayload?.timeLimit,
    individualQuestionStartedAt,
    setActiveQuestion,
    setTimeLeft
  ]);

  useEffect(() => {
    if (!isHost || !sessionId || !roomCode) return undefined;

    let cancelled = false;

    const syncHostPanel = async () => {
      try {
        const [participantsData, leaderboardData, sessionData] = await Promise.all([
          getParticipantsRequest(sessionId),
          getLeaderboardRequest(sessionId),
          getRoomSessionInfoRequest(roomCode)
        ]);

        if (cancelled) return;

        setParticipants(Array.isArray(participantsData) ? participantsData : []);
        setLeaderboard(Array.isArray(leaderboardData) ? leaderboardData : []);

        if (sessionData?.currentQuestionId && sessionData?.quiz?.questions?.length) {
          const currentQuestion = sessionData.quiz.questions.find((item) => item.id === sessionData.currentQuestionId);
          if (currentQuestion) {
            setActiveQuestion((current) => ({
              ...(current || {}),
              totalQuestions: sessionData.quiz.questions.length,
              currentIndex: Math.max(
                sessionData.quiz.questions.findIndex((item) => item.id === sessionData.currentQuestionId) + 1,
                1
              ),
              question: current?.question || {
                id: currentQuestion.id,
                text: currentQuestion.questionText,
                type: currentQuestion.type,
                selectionType: currentQuestion.selectionType || 'single',
                maxSelections: currentQuestion.maxSelections ?? null,
                imageUrl: currentQuestion.imageUrl,
                options: (currentQuestion.answerOptions || []).map((option) => ({
                  id: option.id,
                  text: option.optionText
                }))
              }
            }));
          }
        }
      } catch {
        // Silent polling fallback
      }
    };

    syncHostPanel();
    const intervalId = setInterval(syncHostPanel, 2000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [isHost, sessionId, roomCode, setParticipants, setLeaderboard, setActiveQuestion]);

  const toggleOption = (optionId) => {
    const selectionType = question?.selectionType === 'multiple' ? 'multiple' : 'single';
    const rawMaxSelections = question?.maxSelections;
    const maxSelections =
      rawMaxSelections === null || rawMaxSelections === undefined || rawMaxSelections === ''
        ? null
        : Number(rawMaxSelections);

    setSelectedOptionIds((prev) => {
      if (selectionType === 'single') {
        return [optionId];
      }

      if (prev.includes(optionId)) {
        return prev.filter((id) => id !== optionId);
      }

      if (maxSelections && maxSelections > 0 && prev.length >= maxSelections) {
        toast.error(`Можно выбрать максимум ${maxSelections} вариантов`);
        return prev;
      }

      return [...prev, optionId];
    });
  };

  const submitAnswer = () => {
    if (!socket || !question?.id || selectedOptionIds.length === 0 || hasAnswered) return;

    setSubmitting(true);
    socket.emit(
      'submit-answer',
      {
        roomCode,
        questionId: question.id,
        selectedOptionIds
      },
      (response) => {
        setSubmitting(false);
        if (!response?.success) {
          toast.error(response?.error || 'Ошибка отправки ответа');
        } else {
          toast.success('Ответ отправлен');

          if (!isHost && sessionMode === 'individual') {
            const advanceAfterAnswer = async () => {
              const nextQuestionIndex = individualQuestionIndex + 1;
              let questionsSnapshot = individualQuestions;

              if (!questionsSnapshot[nextQuestionIndex]) {
                try {
                  const refreshed = await getRoomSessionInfoRequest(roomCode);
                  const refreshedQuestions = Array.isArray(refreshed?.quiz?.questions)
                    ? refreshed.quiz.questions
                    : [];

                  if (refreshedQuestions.length) {
                    questionsSnapshot = refreshedQuestions;
                    setIndividualQuestions(refreshedQuestions);
                  }
                } catch {
                  // Keep local fallback snapshot.
                }
              }

              const totalQuestions = Math.max(
                questionsSnapshot.length,
                Number(activeQuestionPayload?.totalQuestions || 0)
              );

              if (nextQuestionIndex >= totalQuestions || !questionsSnapshot[nextQuestionIndex]) {
                clearActiveParticipation();
                clearParticipantId();
                if (socket && roomCode) {
                  socket.emit('quit-quiz', { roomCode, completed: true }, () => {});
                }
                navigate(`/results/${roomCode}?sessionId=${sessionId}`);
                return;
              }

              const nextQuestion = questionsSnapshot[nextQuestionIndex];
              const nextTimeLimit = normalizeTimeLimit(
                nextQuestion.timeLimit ?? activeQuestionPayload?.timeLimit,
                30
              );

              setActiveQuestion({
                question: {
                  id: nextQuestion.id,
                  text: nextQuestion.questionText,
                  type: nextQuestion.type,
                  selectionType: nextQuestion.selectionType || 'single',
                  maxSelections: nextQuestion.maxSelections ?? null,
                  imageUrl: nextQuestion.imageUrl,
                  options: (nextQuestion.answerOptions || []).map((option) => ({
                    id: option.id,
                    text: option.optionText
                  }))
                },
                timeLimit: nextTimeLimit,
                totalQuestions,
                currentIndex: nextQuestionIndex + 1
              });

              setIndividualQuestionStartedAt(Date.now());
              setTimeLeft(nextTimeLimit);
              setIndividualQuestionIndex(nextQuestionIndex);
              setSelectedOptionIds([]);
              setHasAnswered(false);
            };

            void advanceAfterAnswer();
            return;
          }

          setHasAnswered(true);
        }
      }
    );
  };

  const handleQuitQuiz = async () => {
    const disconnectSocket = () => {
      const instance = useSocketStore.getState().socket;
      if (!instance) return;

      instance.removeAllListeners();
      instance.disconnect();
      setSocket(null);
      setConnected(false);
    };

    const finalizeQuit = () => {
      disconnectSocket();
      clearActiveParticipation();
      clearParticipantId();
      if (individualProgressKey) {
        localStorage.removeItem(individualProgressKey);
      }
      toast.success('Вы вышли из квиза и не сможете вернуться в эту сессию');
      navigate('/dashboard', { replace: true });
    };

    const quitViaRest = async () => {
      if (!sessionId) {
        throw new Error('Не удалось определить сессию квиза');
      }
      await quitParticipationRequest(sessionId);
      finalizeQuit();
    };

    if (!socket || !roomCode) {
      try {
        await quitViaRest();
      } catch (error) {
        toast.error(error?.response?.data?.error || error?.message || 'Не удалось выйти из квиза');
      }
      return;
    }

    socket.emit('quit-quiz', { roomCode }, async (response) => {
      if (response?.success) {
        finalizeQuit();
        return;
      }

      try {
        await quitViaRest();
      } catch (error) {
        toast.error(
          response?.error ||
          error?.response?.data?.error ||
          error?.message ||
          'Не удалось выйти из квиза'
        );
      }
    });
  };

  const goNext = () => {
    if (!socket || !isHost) return;
    const isLastQuestion = activeQuestionPayload?.currentIndex === activeQuestionPayload?.totalQuestions;
    const eventName = isLastQuestion ? 'finish-quiz' : 'next-question';

    socket.emit(eventName, { roomCode }, (response) => {
      if (!response?.success) toast.error(response?.error || 'Не удалось перейти к вопросу');
    });
  };

  const participantProgress = useMemo(() => {
    const safeLeaderboard = Array.isArray(leaderboard) ? leaderboard : [];
    const answeredByParticipantId = new Map(
      safeLeaderboard.map((item) => [item.participantId, item.answeredCount || 0])
    );
    const scoreByParticipantId = new Map(
      safeLeaderboard.map((item) => [item.participantId, item.score || 0])
    );
    const totalQuestions = activeQuestionPayload?.totalQuestions || 0;
    return participants.map((item) => ({
      id: item.id,
      nickname: item.nickname,
      score: scoreByParticipantId.get(item.id) ?? item.score ?? 0,
      answeredCount: answeredByParticipantId.get(item.id) || 0,
      totalQuestions
    }));
  }, [leaderboard, participants, activeQuestionPayload?.totalQuestions]);

  if (!question) {
    if (isHost && sessionMode === 'individual') {
      return (
        <section className="play-wait-shell card stack home-reveal">
          <span className="hero-badge play-badge">Режим организатора</span>
          <h2>Статистика индивидуального квиза</h2>
          <p className="muted">Участники проходят квиз в свободном темпе до завершения действия комнаты.</p>
          <div className="stack">
            {participantProgress.length === 0 ? <p className="muted">Пока нет данных по участникам</p> : null}
            {participantProgress.map((p) => (
              <div className="play-participant-row" key={p.id}>
                <div className="history-main">
                  <strong>
                    {participants.find((item) => item.id === p.id)?.userId ? (
                      <Link to={`/profile/${participants.find((item) => item.id === p.id)?.userId}`}>
                        {p.nickname}
                      </Link>
                    ) : (
                      p.nickname
                    )}
                  </strong>
                  <span className="muted">{p.answeredCount}/{p.totalQuestions || '?'} ответов</span>
                </div>
                <span className="play-score-pill">{p.score} очков</span>
              </div>
            ))}
          </div>
        </section>
      );
    }

    return (
      <section className="play-wait-shell card home-reveal">
        <span className="hero-badge play-badge">Лайв-сессия</span>
        <h2>{sessionMode === 'individual' ? 'Запуск индивидуального квиза' : 'Ожидание вопроса'}</h2>
        <p>
          {sessionMode === 'individual'
            ? `Подключены к комнате ${roomCode}. Загружаем ваш текущий вопрос...`
            : `Подключены к комнате ${roomCode}. Организатор скоро начнёт игру.`}
        </p>
        <p className="muted">{participantId ? `ID участника: ${participantId}` : 'Подключение к комнате...'}</p>
      </section>
    );
  }

  if (isHost) {
    const isLastQuestion = activeQuestionPayload?.currentIndex === activeQuestionPayload?.totalQuestions;

    return (
      <div className="play-page grid-play">
        <section className="play-main-card card stack home-reveal">
          <div className="play-head row-between">
            <div>
              <span className="hero-badge play-badge">Панель ведущего</span>
              <h2>Вопрос {activeQuestionPayload?.currentIndex || 1} из {activeQuestionPayload?.totalQuestions || '?'}</h2>
            </div>
            <span className="timer-pill play-timer-pill">Осталось: {timeLeft} сек</span>
          </div>
          <h3>{question.text}</h3>

          <div className="row-actions play-actions-row">
            <button className="btn ghost" disabled={!socket} onClick={goNext}>
              {isLastQuestion ? 'Подвести итоги' : 'Следующий вопрос'}
            </button>
            <button className="btn danger" disabled={!socket} onClick={() => {
              socket.emit('end-quiz', { roomCode }, (response) => {
                if (!response?.success) toast.error(response?.error || 'Не удалось завершить квиз');
              });
            }}>
              Прервать квиз
            </button>
          </div>
        </section>

        <section className="play-side-card card home-reveal">
          <div className="row-between">
            <h3>Участники</h3>
            <span className="muted">{participantProgress.length} в игре</span>
          </div>
          <div className="stack">
            {participantProgress.length === 0 ? <p className="muted">Пока никто не ответил</p> : null}
            {participantProgress.map((p) => (
              <div className="play-participant-row" key={p.id}>
                <div className="history-main">
                  <strong>
                    {participants.find((item) => item.id === p.id)?.userId ? (
                      <Link to={`/profile/${participants.find((item) => item.id === p.id)?.userId}`}>{p.nickname}</Link>
                    ) : (
                      p.nickname
                    )}
                  </strong>
                  <span className="muted">{p.answeredCount}/{p.totalQuestions || '?'} ответов</span>
                </div>
                <span className="play-score-pill">{p.score} очков</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="play-page grid-play">
      <section className="play-main-card card home-reveal">
        <div className="play-head row-between">
          <div>
            <span className="hero-badge play-badge">Участие в квизе</span>
            <h2>Вопрос {activeQuestionPayload?.currentIndex || 1}</h2>
          </div>
          <span className="timer-pill play-timer-pill">Осталось: {timeLeft} сек</span>
        </div>
        <h3>{question.text}</h3>

        <p className="muted play-question-meta">
          {question.selectionType === 'multiple'
            ? (question.maxSelections
                ? `Выберите до ${question.maxSelections} вариантов`
                : 'Можно выбрать несколько вариантов')
            : 'Выберите один вариант'}
        </p>

        {question.type === 'image' && question.imageUrl ? (
          <img src={question.imageUrl} alt="question" className="question-image" />
        ) : null}

        <div className="stack">
          {(() => {
            const isMultiple = question.selectionType === 'multiple';
            const rawMax = question.maxSelections;
            const maxSelections =
              rawMax === null || rawMax === undefined || rawMax === '' ? null : Number(rawMax);
            const reachedLimit = Boolean(
              isMultiple &&
              maxSelections &&
              maxSelections > 0 &&
              selectedOptionIds.length >= maxSelections
            );

            return (
              <>
          {question.options?.map((option) => (
            <label
              className={`option-row ${
                reachedLimit && !selectedOptionIds.includes(option.id) ? 'option-row-disabled' : ''
              }`}
              key={option.id}
            >
              <input
                type={question.selectionType === 'multiple' ? 'checkbox' : 'radio'}
                name={`question-${question.id}`}
                checked={selectedOptionIds.includes(option.id)}
                onChange={() => toggleOption(option.id)}
                disabled={
                  timeLeft <= 0 ||
                  hasAnswered ||
                  (reachedLimit && !selectedOptionIds.includes(option.id))
                }
              />
              <span>{option.text}</span>
            </label>
          ))}
              </>
            );
          })()}
        </div>

        <div className="row-actions play-actions-row">
          {!isHost && (
            <>
              <button className="btn" onClick={submitAnswer} disabled={submitting || timeLeft <= 0 || hasAnswered || selectedOptionIds.length === 0}>
                {submitting ? 'Отправка...' : (hasAnswered ? 'Ответ принят' : 'Отправить ответ')}
              </button>
              <button className="btn ghost" onClick={handleQuitQuiz}>
                Выйти из квиза
              </button>
            </>
          )}
        </div>
      </section>

      <section className="play-side-card card home-reveal">
        <div className="row-between">
          <h3>Текущий прогресс</h3>
          <span className="muted">Комната {roomCode}</span>
        </div>
        <div className="play-kpis">
          <article>
            <span>Вопрос</span>
            <strong>{activeQuestionPayload?.currentIndex || 1}/{activeQuestionPayload?.totalQuestions || '?'}</strong>
          </article>
          <article>
            <span>Осталось времени</span>
            <strong>{timeLeft} сек</strong>
          </article>
        </div>
        <p className="muted">После отправки ответа система автоматически переведет вас дальше по сценарию сессии.</p>
      </section>
    </div>
  );
}

export default QuizPlay;
