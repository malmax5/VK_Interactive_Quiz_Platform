import { Server } from 'socket.io';
import config from './env.js';
import RoomService from '../services/roomService.js';
import ScoreService from '../services/scoreService.js';
import { timerManager } from '../utils/timerManager.js';

const normalizeTimeLimit = (value, fallback = 30) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
};

export const initializeSocket = (httpServer) => {
  const io = new Server(httpServer, {
    cors: {
      origin: config.corsOrigin,
      methods: ['GET', 'POST'],
      credentials: true
    },
    transports: ['websocket', 'polling'],
    namespace: '/quiz'
  });

  // Shared state for rooms and IO instance
  const rooms = new Map();
  const pendingDisconnects = new Map();

  // Store IO instance for use in callbacks
  const ioRef = { io };

  const quizNamespace = io.of('/quiz');

  const clearPendingDisconnect = (participantId) => {
    const timeoutId = pendingDisconnects.get(participantId);
    if (timeoutId) {
      clearTimeout(timeoutId);
      pendingDisconnects.delete(participantId);
    }
  };

  const connectionHandler = (socket) => {
    console.log(`[Socket.IO] Client connected: ${socket.id}`);

    socket.on('join-room', async (data, callback) => {
      try {
        const { roomCode, nickname, userId, participantId, isHost, roomPassword, expiresAtHint } = data;
        const normalizedNickname = String(nickname || '').trim();
        const normalizedNicknameKey = normalizedNickname.toLowerCase();

        if (!roomCode || !normalizedNickname) {
          return callback({ success: false, error: 'roomCode and nickname are required' });
        }

        // Find session by room code
        let session = await RoomService.getSessionByCode(roomCode);
        if (!session) {
          return callback({ success: false, error: 'Room not found' });
        }

        if (isHost && expiresAtHint && !session.expiresAt) {
          await RoomService.backfillIndividualSessionExpiryIfMissing(session.id, expiresAtHint);
          session = await RoomService.getSessionByCode(roomCode);
        }

        if (RoomService.isSessionExpired(session)) {
          return callback({ success: false, error: 'Срок действия комнаты истёк' });
        }

        let participant = null;
        let isNewParticipant = false;

        if (isHost) {
          await RoomService.removeParticipantsByIdentity(session.id, {
            userId: userId || null,
            nickname: normalizedNickname
          });

          participant = {
            id: null,
            nickname: normalizedNickname,
            score: 0
          };
        } else {
          if (userId && await RoomService.hasConcurrentActiveParticipation(userId, session.id)) {
            return callback({
              success: false,
              error: 'Вы уже участвуете в другом квизе. Сначала выйдите из него.'
            });
          }

          const participantByIdRaw = participantId
            ? session.participants.find((item) => item.id === participantId)
            : null;
          const participantById = participantByIdRaw && (
            (userId && participantByIdRaw.userId === userId) ||
            (!userId && String(participantByIdRaw.nickname || '').trim().toLowerCase() === normalizedNicknameKey)
          )
            ? participantByIdRaw
            : null;
          const participantByUserId = userId
            ? session.participants.find((item) => item.userId === userId)
            : null;
          const participantByNickname = session.participants.find(
            (item) => String(item.nickname || '').trim().toLowerCase() === normalizedNicknameKey
          );

          participant = participantById || participantByUserId || participantByNickname || null;

          if (participant && session.status === 'active' && RoomService.isParticipantExited(session.id, {
            participantId: participant.id,
            userId: userId || participant.userId || null
          })) {
            return callback({
              success: false,
              error: 'Вы уже вышли из этого квиза и не можете вернуться.'
            });
          }

          if (!participant) {
            if (!RoomService.isRoomPasswordValid(session.id, session.quiz, roomPassword)) {
              return callback({ success: false, error: 'Неверный пароль комнаты' });
            }

            if (session.status === 'active') {
              return callback({ success: false, error: 'Квиз уже запущен. Подключение закрыто.' });
            }

            if (session.status === 'finished') {
              return callback({ success: false, error: 'Session is not accepting new participants' });
            }

            // Add participant to session
            participant = await RoomService.addParticipant(session.id, {
              userId: userId || null,
              nickname: normalizedNickname
            });
            isNewParticipant = true;
          }

          clearPendingDisconnect(participant.id);
        }

        const roomName = `room_${roomCode}`;
        socket.join(roomName);
        socket.join(`session_${session.id}`);
        if (ioRef?.io?.app?.locals?.socketService) {
          ioRef.io.app.locals.socketService.setActiveSession(session.id, { roomCode });
        }
        socket.data.roomCode = roomCode;
        socket.data.sessionId = session.id;
        socket.data.participantId = participant.id;
        socket.data.nickname = normalizedNickname;
        socket.data.userId = userId || null;
        socket.data.isHost = Boolean(isHost);
        socket.data.organizerId = isHost ? session.organizerId : null;

        // Confirm to joining client
        const roomAccess = RoomService.getRoomAccess(session.id, session.quiz, {
          isOrganizer: Boolean(isHost)
        });

        const currentQuestionIndex = session.currentQuestionId
          ? session.quiz.questions.findIndex((item) => item.id === session.currentQuestionId)
          : -1;
        const currentQuestion = currentQuestionIndex >= 0
          ? session.quiz.questions[currentQuestionIndex]
          : null;
        const currentQuestionPayload = currentQuestion
          ? {
              // Guard against invalid time limits leaking from stale/legacy data.
              timeLimit: normalizeTimeLimit(
                currentQuestion.timeLimit ?? session.quiz.timeLimitPerQuestion,
                30
              ),
              question: {
                id: currentQuestion.id,
                text: currentQuestion.questionText,
                type: currentQuestion.type,
                selectionType: currentQuestion.selectionType || 'single',
                scoringMode: currentQuestion.scoringMode || 'all_or_nothing',
                maxSelections: currentQuestion.maxSelections ?? null,
                imageUrl: currentQuestion.imageUrl,
                options: currentQuestion.answerOptions.map((option) => ({
                  id: option.id,
                  text: option.optionText
                }))
              },
              totalQuestions: session.quiz.questions.length,
              currentIndex: currentQuestionIndex + 1,
              questionStartedAt: session.questionStartedAt
            }
          : null;

        callback({
          success: true,
          participantId: participant.id,
          session: {
            id: session.id,
            roomCode: session.roomCode,
            mode: session.mode || 'live',
            expiresAt: session.expiresAt || null,
            status: session.status,
            roomAccess,
            quiz: {
              id: session.quiz.id,
              title: session.quiz.title
            }
          },
          currentQuestion: currentQuestionPayload
        });

        if (currentQuestionPayload && session.status === 'active') {
          const questionTimeLimit = normalizeTimeLimit(currentQuestionPayload.timeLimit, 30);
          let remaining = timerManager.getRemainingTime(session.id);

          // Recover timer state from persisted questionStartedAt when runtime timer was lost.
          if (remaining <= 0 && session.questionStartedAt && questionTimeLimit > 0) {
            const startedAtTs = new Date(session.questionStartedAt).getTime();
            const elapsedSeconds = Number.isFinite(startedAtTs)
              ? Math.floor((Date.now() - startedAtTs) / 1000)
              : 0;
            remaining = Math.max(questionTimeLimit - elapsedSeconds, 0);

            if (remaining > 0 && ioRef?.io?.app?.locals?.socketService) {
              ioRef.io.app.locals.socketService.startQuestionTimerWithAutoProgression(
                session.id,
                remaining
              );
            }
          }

          socket.emit('question', currentQuestionPayload);
          socket.emit('time-update', {
            remaining
          });
        }

        // Broadcast to all in room only when a new participant really joined
        if (!isHost && isNewParticipant) {
          socket.to(roomName).emit('participant-joined', {
            participant: {
              id: participant.id,
              nickname: participant.nickname,
              score: participant.score || 0
            }
          });
        }

        console.log(`[Socket.IO] ${nickname} (${participant.id}) joined room ${roomCode}`);
      } catch (error) {
        console.error('[Socket.IO] Error in join-room:', error);
        callback({ success: false, error: error.message });
      }
    });

    socket.on('leave-room', async (data, callback) => {
      try {
        const { roomCode } = data;
        const { participantId } = socket.data;

        if (!participantId) {
          return callback?.({ success: false, error: 'Not in a room' });
        }

        const roomName = `room_${roomCode}`;
        socket.leave(roomName);

        // Remove participant from session
        const sessionId = socket.data.sessionId;
        if (sessionId && participantId) {
          await RoomService.removeParticipant(sessionId, participantId);
        }

        // Broadcast to remaining participants
        socket.to(roomName).emit('participant-left', {
          participantId
        });

        callback?.({ success: true });
        console.log(`[Socket.IO] Participant ${participantId} left room ${roomCode}`);
      } catch (error) {
        console.error('[Socket.IO] Error in leave-room:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    socket.on('quit-quiz', async (data, callback) => {
      try {
        const { roomCode, completed = false } = data;
        const { participantId, sessionId, userId } = socket.data;

        if (!participantId || !sessionId) {
          return callback?.({ success: false, error: 'Not in a session' });
        }

        RoomService.markParticipantExited(sessionId, {
          participantId,
          userId: userId || null
        });

        const roomName = `room_${roomCode}`;
        socket.leave(roomName);
        socket.leave(`session_${sessionId}`);

        socket.to(roomName).emit('participant-left', {
          participantId
        });

        if (completed) {
          await ScoreService.createParticipantResult(sessionId, participantId);
        }

        callback?.({ success: true });
      } catch (error) {
        console.error('[Socket.IO] Error in quit-quiz:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    socket.on('submit-answer', async (data, callback) => {
      try {
        const { roomCode, questionId, selectedOptionIds } = data;
        const { participantId, sessionId } = socket.data;

        if (!participantId || !sessionId) {
          return callback?.({ success: false, error: 'Not in a session' });
        }

        const currentSession = await RoomService.getSession(sessionId);
        if (RoomService.isSessionExpired(currentSession)) {
          if (ioRef?.io?.app?.locals?.socketService) {
            await ioRef.io.app.locals.socketService.expireSessionIfNeeded(currentSession);
          }
          return callback?.({ success: false, error: 'Срок действия комнаты истёк' });
        }

        // Record answer
        const answer = await ScoreService.recordAnswer({
          sessionId,
          participantId,
          questionId,
          selectedOptionIds
        });

        const roomName = `room_${roomCode}`;

        // Personal result to this participant
        const updatedParticipant = await RoomService.getParticipants(sessionId);
        const thisParticipant = updatedParticipant.find(p => p.id === participantId);

        socket.emit('answer-result', {
          isCorrect: answer.isCorrect,
          pointsEarned: answer.pointsEarned || 0,
          newScore: thisParticipant?.score || 0
        });

        // Update leaderboard for all
        const leaderboard = await ScoreService.getLeaderboard(sessionId);
        socket.nsp.to(roomName).emit('leaderboard-update', {
          leaderboard: leaderboard.map(item => ({
            participantId: item.participantId,
            nickname: item.nickname,
            score: item.score,
            rank: item.rank,
            answeredCount: item.answeredCount || 0
          }))
        });

        callback?.({ success: true, answer });
        console.log(`[Socket.IO] Answer submitted by ${participantId} for question ${questionId}, points: ${answer.pointsEarned}`);
      } catch (error) {
        console.error('[Socket.IO] Error in submit-answer:', error);
        socket.emit('error', { message: error.message });
        callback?.({ success: false, error: error.message });
      }
    });

    socket.on('start-quiz', async (data, callback) => {
      try {
        const { roomCode } = data;
        const { sessionId, userId, organizerId } = socket.data;

        if (!sessionId) {
          return callback?.({ success: false, error: 'Invalid session' });
        }

        const sessionInfo = await RoomService.getSession(sessionId);
        const firstQuestion = sessionInfo.quiz.questions?.[0];

        if (!firstQuestion) {
          return callback?.({ success: false, error: 'Quiz has no questions' });
        }

        // Start session
        await RoomService.startSession(
          sessionId,
          organizerId || userId || sessionInfo.organizerId
        );
        const roomName = `room_${roomCode}`;

        const timeLimit = normalizeTimeLimit(
          firstQuestion.timeLimit ?? sessionInfo.quiz.timeLimitPerQuestion,
          30
        );

        // Start question timer in database
        await RoomService.startQuestionTimer(sessionId, firstQuestion.id, timeLimit);

        // Broadcast quiz started
        socket.nsp.to(roomName).emit('quiz-started', {
          firstQuestion: firstQuestion.id,
          timeLimit
        });

        // Send first question
        socket.nsp.to(roomName).emit('question', {
          question: {
            id: firstQuestion.id,
            text: firstQuestion.questionText,
            type: firstQuestion.type,
            selectionType: firstQuestion.selectionType || 'single',
            scoringMode: firstQuestion.scoringMode || 'all_or_nothing',
            maxSelections: firstQuestion.maxSelections ?? null,
            imageUrl: firstQuestion.imageUrl,
            options: firstQuestion.answerOptions.map(opt => ({
              id: opt.id,
              text: opt.optionText
            }))
          },
          timeLimit,
          totalQuestions: sessionInfo.quiz.questions.length,
          currentIndex: 1
        });

        // Start timer for this question with auto-progression on timeout
        if (ioRef?.io?.app?.locals?.socketService) {
           ioRef.io.app.locals.socketService.startQuestionTimerWithAutoProgression(sessionId, timeLimit);
        }
        
        callback?.({ success: true });
        console.log(`[Socket.IO] Quiz started in room ${roomCode}`);
      } catch (error) {
        console.error('[Socket.IO] Error in start-quiz:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    socket.on('next-question', async (data, callback) => {
      try {
        const { roomCode } = data;
        const { sessionId, organizerId, userId } = socket.data;

        if (!sessionId) {
          return callback?.({ success: false, error: 'Invalid session' });
        }

        // Clear previous timer
        timerManager.clearQuestionTimer(sessionId);

        // Get current session to find next question
        const session = await RoomService.getSession(sessionId);
        const currentQuestionIndex = session.quiz.questions.findIndex(q => q.id === session.currentQuestionId);
        const nextQuestionIndex = currentQuestionIndex + 1;
        const roomName = `room_${roomCode}`;

        if (nextQuestionIndex < session.quiz.questions.length) {
          // Move to next question
          const nextQuestion = session.quiz.questions[nextQuestionIndex];
          const timeLimit = normalizeTimeLimit(
            nextQuestion.timeLimit ?? session.quiz.timeLimitPerQuestion,
            30
          );

          // Start question timer in database
          await RoomService.startQuestionTimer(sessionId, nextQuestion.id, timeLimit);

          // Send next question
          socket.nsp.to(roomName).emit('question', {
            question: {
              id: nextQuestion.id,
              text: nextQuestion.questionText,
              type: nextQuestion.type,
              selectionType: nextQuestion.selectionType || 'single',
              scoringMode: nextQuestion.scoringMode || 'all_or_nothing',
              maxSelections: nextQuestion.maxSelections ?? null,
              imageUrl: nextQuestion.imageUrl,
              options: nextQuestion.answerOptions.map(opt => ({
                id: opt.id,
                text: opt.optionText
              }))
            },
            timeLimit,
            totalQuestions: session.quiz.questions.length,
            currentIndex: nextQuestionIndex + 1
          });

          // Start timer with auto-progression
          if (ioRef?.io?.app?.locals?.socketService) {
            ioRef.io.app.locals.socketService.startQuestionTimerWithAutoProgression(sessionId, timeLimit);
          }
        } else {
          // No more questions - quiz finished
          await RoomService.endSession(sessionId, organizerId || userId || session.organizerId);
          await ScoreService.ensureUnansweredMarkedIncorrect(sessionId);
          const results = await ScoreService.createSessionResults(sessionId);
          const leaderboard = await ScoreService.getLeaderboard(sessionId);
          const finalLeaderboard = leaderboard.map(item => ({
            participantId: item.participantId,
            nickname: item.nickname,
            score: item.score,
            rank: item.rank,
            answeredCount: item.answeredCount || 0
          }));

          socket.nsp.to(roomName).emit('quiz-finished', {
            finalLeaderboard,
            results
          });
          socket.nsp.to(roomName).emit('session_finished', {
            finalLeaderboard,
            results,
            timestamp: new Date()
          });
        }

        callback?.({ success: true });
        console.log(`[Socket.IO] Next question in room ${roomCode}`);
      } catch (error) {
        console.error('[Socket.IO] Error in next-question:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    socket.on('finish-quiz', async (data, callback) => {
      try {
        const { roomCode } = data;
        const { sessionId, organizerId, userId } = socket.data;

        if (!sessionId) {
          return callback?.({ success: false, error: 'Invalid session' });
        }

        timerManager.clearQuestionTimer(sessionId);

        const session = await RoomService.getSession(sessionId);
        await RoomService.endSession(sessionId, organizerId || userId || session.organizerId);

        await ScoreService.ensureUnansweredMarkedIncorrect(sessionId);
        const results = await ScoreService.createSessionResults(sessionId);
        const leaderboard = await ScoreService.getLeaderboard(sessionId);
        const roomName = `room_${roomCode}`;
        const finalLeaderboard = leaderboard.map(item => ({
          participantId: item.participantId,
          nickname: item.nickname,
          score: item.score,
          rank: item.rank,
          answeredCount: item.answeredCount || 0
        }));

        socket.nsp.to(roomName).emit('quiz-finished', {
          finalLeaderboard,
          results
        });
        socket.nsp.to(roomName).emit('session_finished', {
          finalLeaderboard,
          results,
          timestamp: new Date()
        });

        callback?.({ success: true });
      } catch (error) {
        console.error('[Socket.IO] Error in finish-quiz:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    socket.on('end-quiz', async (data, callback) => {
      try {
        const { roomCode } = data;
        const { sessionId, userId, organizerId } = socket.data;

        if (!sessionId) {
          return callback?.({ success: false, error: 'Invalid session' });
        }

        // Clear timer
        timerManager.clearQuestionTimer(sessionId);

        // Finish session and notify all clients to leave quiz flow
        const sessionInfo = await RoomService.getSession(sessionId);
        const ownerId = organizerId || userId || sessionInfo.organizerId;
        await RoomService.endSession(sessionId, ownerId);

        await ScoreService.ensureUnansweredMarkedIncorrect(sessionId);
        const results = await ScoreService.createSessionResults(sessionId);
        const leaderboard = await ScoreService.getLeaderboard(sessionId);
        const finalLeaderboard = leaderboard.map((item) => ({
          participantId: item.participantId,
          nickname: item.nickname,
          score: item.score,
          rank: item.rank,
          answeredCount: item.answeredCount || 0
        }));

        const roomName = `room_${roomCode}`;
        socket.nsp.to(roomName).emit('quiz-finished', {
          finalLeaderboard,
          results
        });
        socket.nsp.to(roomName).emit('session_finished', {
          finalLeaderboard,
          results,
          timestamp: new Date()
        });

        const socketsInRoom = await socket.nsp.in(roomName).fetchSockets();
        for (const peerSocket of socketsInRoom) {
          if (peerSocket?.data?.sessionId !== sessionId) continue;
          peerSocket.leave(roomName);
          peerSocket.leave(`session_${sessionId}`);
          peerSocket.disconnect(true);
        }

        if (ioRef?.io?.app?.locals?.socketService) {
          ioRef.io.app.locals.socketService.clearActiveSession(sessionId);
        }

        callback?.({ success: true });
        console.log(`[Socket.IO] Quiz finished by organizer in room ${roomCode}`);
      } catch (error) {
        console.error('[Socket.IO] Error in end-quiz:', error);
        callback?.({ success: false, error: error.message });
      }
    });

    socket.on('reveal-room-password', async (data, callback) => {
      try {
        const { roomCode } = data || {};
        const { sessionId, isHost, userId, organizerId } = socket.data;

        if (!sessionId || !roomCode) {
          return callback?.({ success: false, error: 'Invalid session' });
        }

        if (!isHost) {
          return callback?.({ success: false, error: 'Unauthorized' });
        }

        const access = await RoomService.revealRoomPassword(
          sessionId,
          organizerId || userId
        );

        const roomName = `room_${roomCode}`;
        socket.nsp.to(roomName).emit('room-access-updated', access);

        callback?.({ success: true, roomAccess: access });
      } catch (error) {
        callback?.({ success: false, error: error.message });
      }
    });

    socket.on('disconnect', async () => {
      try {
        console.log(`[Socket.IO] Client disconnected: ${socket.id}`);
      } catch (error) {
        console.error('[Socket.IO] Error in disconnect:', error);
      }
    });

    socket.on('error', (error) => {
      console.error(`[Socket.IO Error] ${socket.id}:`, error);
    });
  };

  // Keep both namespaces available for compatibility with current clients
  io.on('connection', connectionHandler);
  quizNamespace.on('connection', connectionHandler);

  return io;
};


export default initializeSocket;
