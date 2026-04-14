import { useEffect, useMemo, useRef } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import { WS_URL } from '../utils/constants';
import { useSocketStore } from '../store/socketStore';

const normalizeTimeLimit = (value, fallback = 30) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
};

export const useSocket = ({
  roomCode,
  nickname,
  userId,
  enabled,
  isHost = false,
  roomPassword = '',
  expiresAtHint = null
}) => {
  const participantJoinedToastRef = useRef(new Map());
  const socket = useSocketStore((state) => state.socket);
  const setSocket = useSocketStore((state) => state.setSocket);
  const setConnected = useSocketStore((state) => state.setConnected);
  const setSession = useSocketStore((state) => state.setSession);
  const participantId = useSocketStore((state) => state.participantId);
  const setParticipantId = useSocketStore((state) => state.setParticipantId);
  const setLeaderboard = useSocketStore((state) => state.setLeaderboard);
  const setActiveQuestion = useSocketStore((state) => state.setActiveQuestion);
  const setTimeLeft = useSocketStore((state) => state.setTimeLeft);
  const setQuizFinishedPayload = useSocketStore((state) => state.setQuizFinishedPayload);
  const setParticipants = useSocketStore((state) => state.setParticipants);
  const setActiveParticipation = useSocketStore((state) => state.setActiveParticipation);
  const clearActiveParticipation = useSocketStore((state) => state.clearActiveParticipation);
  const upsertOrganizerActiveSession = useSocketStore((state) => state.upsertOrganizerActiveSession);
  const updateOrganizerActiveSession = useSocketStore((state) => state.updateOrganizerActiveSession);
  const removeOrganizerActiveSession = useSocketStore((state) => state.removeOrganizerActiveSession);

  const shouldConnect = useMemo(() => Boolean(enabled && roomCode && nickname), [enabled, roomCode, nickname]);

  useEffect(() => {
    if (!shouldConnect) {
      return;
    }

    const instance =
      socket ||
      io(WS_URL, {
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 700
      });

    if (!socket) {
      setSocket(instance);
    }

    const joinRoom = () => {
      setConnected(true);
      instance.emit(
        'join-room',
        {
          roomCode,
          nickname,
          userId,
          roomPassword,
          expiresAtHint,
          participantId: isHost ? null : participantId,
          isHost
        },
        (response) => {
        if (!response?.success) {
          toast.error(response?.error || 'Не удалось подключиться к комнате');
          return;
        }

        if (response.participantId) {
          setParticipantId(response.participantId);
          setActiveParticipation({
            participantId: response.participantId,
            roomCode: response.session?.roomCode || roomCode,
            sessionId: response.session?.id || null,
            status: response.session?.status || 'waiting',
            mode: response.session?.mode === 'individual' ? 'individual' : 'live',
            quizTitle: response.session?.quiz?.title || ''
          });
        }

        if (isHost && response.session?.roomCode) {
          upsertOrganizerActiveSession({
            roomCode: response.session.roomCode,
            sessionId: response.session.id || null,
            status: response.session.status || 'waiting',
            quizTitle: response.session?.quiz?.title || ''
          });
        }

        if (response.currentQuestion?.question) {
          const timeLimit = normalizeTimeLimit(response.currentQuestion.timeLimit, 30);
          const startedAtTs = response.currentQuestion.questionStartedAt
            ? new Date(response.currentQuestion.questionStartedAt).getTime()
            : Number.NaN;
          const elapsedSeconds = Number.isFinite(startedAtTs)
            ? Math.floor((Date.now() - startedAtTs) / 1000)
            : 0;

          setActiveQuestion({
            question: response.currentQuestion.question,
            timeLimit,
            totalQuestions: response.currentQuestion.totalQuestions || 0,
            currentIndex: response.currentQuestion.currentIndex || 1
          });
          setTimeLeft(Math.max(timeLimit - elapsedSeconds, 0));
        }

        setSession((currentSession) => ({
          ...(currentSession || {}),
          ...(response.session || {}),
          expiresAt: response?.session?.expiresAt || currentSession?.expiresAt || null
        }));
        }
      );
    };

    const handleConnect = () => {
      joinRoom();
    };

    const handleDisconnect = () => {
      setConnected(false);
    };

    instance.on('connect', handleConnect);
    instance.on('disconnect', handleDisconnect);
    instance.on('participant-joined', (payload) => {
      const participant = payload?.participant;
      if (!participant?.id) return;

      let participantAdded = false;

      setParticipants((currentParticipants) => {
        if (currentParticipants.some((item) => item.id === participant.id)) {
          return currentParticipants;
        }

        participantAdded = true;
        return [...currentParticipants, participant];
      });

      const now = Date.now();
      const lastToastAt = participantJoinedToastRef.current.get(participant.id) || 0;

      if (participantAdded && now - lastToastAt > 4000) {
        participantJoinedToastRef.current.set(participant.id, now);
        toast.success('Новый участник подключился');
      }
    });
    instance.on('participant-left', ({ participantId: leftParticipantId }) => {
      if (!leftParticipantId) return;

      participantJoinedToastRef.current.delete(leftParticipantId);

      setParticipants((currentParticipants) =>
        currentParticipants.filter((item) => item.id !== leftParticipantId)
      );
    });
    instance.on('quiz-started', () => {
      setSession((currentSession) =>
        currentSession ? { ...currentSession, status: 'active' } : currentSession
      );
      setActiveParticipation((current) => {
        if (!current) return current;
        return { ...current, status: 'active' };
      });
      if (isHost && roomCode) {
        updateOrganizerActiveSession(roomCode, { status: 'active' });
      }
    });
    instance.on('room-access-updated', (roomAccess) => {
      setSession((currentSession) =>
        currentSession ? { ...currentSession, roomAccess } : currentSession
      );
    });
    instance.on('question', (payload) => {
      const normalizedTimeLimit = normalizeTimeLimit(payload?.timeLimit, 30);
      setActiveQuestion({
        ...payload,
        timeLimit: normalizedTimeLimit
      });
      setTimeLeft(normalizedTimeLimit);
    });
    instance.on('question_displayed', (payload) => {
      const normalizedTimeLimit = normalizeTimeLimit(payload?.timeLimit, 30);
      setActiveQuestion((current) => ({
        question: {
          id: payload.questionId,
          text: payload.questionText,
          type: payload.type,
          selectionType: payload.selectionType || 'single',
          scoringMode: payload.scoringMode || 'all_or_nothing',
          maxSelections: payload.maxSelections ?? null,
          imageUrl: payload.imageUrl,
          options: (payload.options || []).map((option) => ({
            id: option.id,
            text: option.optionText
          }))
        },
        timeLimit: normalizedTimeLimit,
        totalQuestions: payload.totalQuestions ?? current?.totalQuestions ?? 0,
        currentIndex: payload.currentIndex ?? current?.currentIndex ?? 1
      }));
      setTimeLeft(normalizedTimeLimit);
    });
    instance.on('time-update', ({ remaining }) => {
      setTimeLeft(remaining);
    });
    instance.on('question-timeout', () => {
      setTimeLeft(0);
    });
    instance.on('leaderboard-update', ({ leaderboard }) => {
      setLeaderboard(Array.isArray(leaderboard) ? leaderboard : []);
    });
    instance.on('quiz-finished', (payload) => {
      setQuizFinishedPayload(payload);
      clearActiveParticipation();
      if (roomCode) {
        removeOrganizerActiveSession(roomCode);
      }
    });
    instance.on('session_finished', (payload) => {
      setQuizFinishedPayload(payload);
      clearActiveParticipation();
      if (roomCode) {
        removeOrganizerActiveSession(roomCode);
      }
    });
    instance.on('quiz-aborted', () => {
      if (roomCode) {
        removeOrganizerActiveSession(roomCode);
      }
    });
    instance.on('session_aborted', () => {
      if (roomCode) {
        removeOrganizerActiveSession(roomCode);
      }
    });
    instance.on('error', (payload) => {
      toast.error(payload?.message || 'Socket error');
    });

    if (instance.connected) {
      joinRoom();
    }

    return () => {
      participantJoinedToastRef.current.clear();
      instance.off('connect', handleConnect);
      instance.off('disconnect', handleDisconnect);
      instance.off('participant-joined');
      instance.off('participant-left');
      instance.off('quiz-started');
      instance.off('room-access-updated');
      instance.off('question');
      instance.off('question_displayed');
      instance.off('time-update');
      instance.off('question-timeout');
      instance.off('leaderboard-update');
      instance.off('quiz-finished');
      instance.off('session_finished');
      instance.off('quiz-aborted');
      instance.off('session_aborted');
      instance.off('error');
    };
  }, [
    shouldConnect,
    socket,
    roomCode,
    nickname,
    userId,
    isHost,
    participantId,
    roomPassword,
    expiresAtHint,
    setSocket,
    setConnected,
    setSession,
    setParticipantId,
    setLeaderboard,
    setActiveQuestion,
    setTimeLeft,
    setQuizFinishedPayload,
    setParticipants,
    setActiveParticipation,
    clearActiveParticipation,
    upsertOrganizerActiveSession,
    updateOrganizerActiveSession,
    removeOrganizerActiveSession
  ]);

  return { socket };
};
