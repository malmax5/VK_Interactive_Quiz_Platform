import RoomService from '../services/roomService.js';
import ScoreService from '../services/scoreService.js';
import QuizService from '../services/quizService.js';
import { timerManager } from '../utils/timerManager.js';
import prisma from '../config/db.js';

function getQuestionMaxPoints(question) {
  const scoringMode =
    question.scoringMode === 'per_option' || question.scoringMode === 'custom_distribution'
      ? question.scoringMode
      : 'all_or_nothing';

  if (scoringMode === 'per_option') {
    const correctCount = (question.answerOptions || []).filter((option) => option.isCorrect).length;
    return Number(question.points || 0) * correctCount;
  }

  if (scoringMode === 'custom_distribution') {
    return (question.answerOptions || [])
      .filter((option) => option.isCorrect)
      .reduce((sum, option) => sum + Number(option.points || 0), 0);
  }

  return Math.max(0, Number(question.points || 10));
}

export class RoomController {
  static async getMyCurrentParticipation(req, res, next) {
    try {
      const participation = await RoomService.getCurrentParticipationForUser(req.userId);
      res.json({ participation });
    } catch (error) {
      next(error);
    }
  }

  static async getMyOrganizerActiveSessions(req, res, next) {
    try {
      const sessions = await RoomService.getActiveSessionsForOrganizer(req.userId);
      res.json({ sessions });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Create a new quiz session (organizer only)
   */
  static async createSession(req, res, next) {
    try {
      const payload = req.validatedBody || req.body;
      const { quizId, mode = 'live', expiresAt = null } = payload;
      const organizerId = req.userId;

      // Verify quiz exists and belongs to organizer
      const quiz = await QuizService.getQuizById(quizId);
      if (quiz.organizerId !== organizerId) {
        return res.status(403).json({ error: 'Unauthorized' });
      }

      const session = await RoomService.createSession(quizId, organizerId, mode, expiresAt);
      const statusCode = session?.reused ? 200 : 201;
      res.status(statusCode).json(session);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get session by room code (public access)
   */
  static async getSessionByCode(req, res, next) {
    try {
      const { roomCode } = req.params;
      const requesterId = req.userId || null;

      const session = await RoomService.getSessionByCode(roomCode);
      if (!session) {
        return res.status(404).json({ error: 'Room not found' });
      }

      const isOrganizer = Boolean(requesterId && requesterId === session.organizerId);

      // Return minimal info: status, quiz title, participant count, current question
      const participants = await RoomService.getParticipants(session.id);
      res.json({
        id: session.id,
        roomCode: session.roomCode,
        mode: session.mode || 'live',
        expiresAt: session.expiresAt || null,
        status: session.status,
        roomAccess: RoomService.getRoomAccess(session.id, session.quiz, { isOrganizer }),
        quiz: {
          id: session.quiz.id,
          title: session.quiz.title,
          description: session.quiz.description
        },
        participantCount: participants.length,
        currentQuestionIndex: session.currentQuestionId ? 
          session.quiz.questions.findIndex(q => q.id === session.currentQuestionId) : null
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get session info (protected)
   */
  static async getSessionInfo(req, res, next) {
    try {
      const { roomCode } = req.params;
      const requesterId = req.userId || null;

      const session = await RoomService.getSessionByCode(roomCode);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      const isOrganizer = Boolean(requesterId && requesterId === session.organizerId);

      res.json({
        id: session.id,
        roomCode: session.roomCode,
        mode: session.mode || 'live',
        expiresAt: session.expiresAt || null,
        status: session.status,
        roomAccess: RoomService.getRoomAccess(session.id, session.quiz, { isOrganizer }),
        quiz: session.quiz,
        participants: session.participants,
        currentQuestionId: session.currentQuestionId,
        questionStartedAt: session.questionStartedAt
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Join session by room code (public)
   */
  static async joinSession(req, res, next) {
    try {
      const { roomCode } = req.params;
      const { nickname, userId, roomPassword } = req.body;

      const session = await RoomService.getSessionByCode(roomCode);
      if (!session) {
        return res.status(404).json({ error: 'Room not found' });
      }

      if (session.status !== 'waiting') {
        return res.status(400).json({ error: 'Session is not accepting new participants' });
      }

      if (RoomService.isSessionExpired(session)) {
        return res.status(410).json({ error: 'Срок действия комнаты истёк' });
      }

      if (userId && await RoomService.hasConcurrentActiveParticipation(userId, session.id)) {
        return res.status(409).json({
          error: 'Вы уже участвуете в другом квизе. Сначала выйдите из него.'
        });
      }

      if (!RoomService.isRoomPasswordValid(session.id, session.quiz, roomPassword)) {
        return res.status(403).json({ error: 'Неверный пароль комнаты' });
      }

      const participant = await RoomService.addParticipant(
        session.id,
        { userId: userId || null, nickname: nickname || 'Anonymous' }
      );

      // Broadcast participant joined
      if (req.app.locals.socketService) {
        await req.app.locals.socketService.broadcastParticipantJoined(session.id, participant);
      }

      res.status(201).json({
        session: {
          id: session.id,
          roomCode: session.roomCode,
          mode: session.mode || 'live',
          expiresAt: session.expiresAt || null,
          status: session.status,
          roomAccess: {
            visibility: session.roomAccess?.visibility || 'public',
            passwordRequired: Boolean(session.roomAccess?.passwordRequired),
            passwordRevealed: Boolean(session.roomAccess?.passwordRevealed)
          },
          quiz: session.quiz
        },
        participant
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Join session by ID (authenticated)
   */
  static async joinSessionById(req, res, next) {
    try {
      const { sessionId } = req.params;
      const { nickname } = req.body;
      const userId = req.userId;

      const session = await RoomService.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      if (session.status !== 'waiting') {
        return res.status(400).json({ error: 'Session is not accepting new participants' });
      }

      if (RoomService.isSessionExpired(session)) {
        return res.status(410).json({ error: 'Срок действия комнаты истёк' });
      }

      const participant = await RoomService.addParticipant(sessionId, {
        userId,
        nickname: nickname || 'User'
      });

      // Broadcast participant joined
      if (req.app.locals.socketService) {
        await req.app.locals.socketService.broadcastParticipantJoined(sessionId, participant);
      }

      res.status(201).json({
        session: {
          id: session.id,
          roomCode: session.roomCode,
          mode: session.mode || 'live',
          expiresAt: session.expiresAt || null,
          status: session.status,
          roomAccess: {
            visibility: session.roomAccess?.visibility || 'public',
            passwordRequired: Boolean(session.roomAccess?.passwordRequired),
            passwordRevealed: Boolean(session.roomAccess?.passwordRevealed)
          }
        },
        participant
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Leave session
   */
  static async leaveSession(req, res, next) {
    try {
      const { sessionId } = req.params;
      const { participantId } = req.body;

      if (!participantId) {
        return res.status(400).json({ error: 'Participant ID required' });
      }

      await RoomService.removeParticipant(sessionId, participantId);

      // Broadcast participant left
      if (req.app.locals.socketService) {
        await req.app.locals.socketService.broadcastParticipantLeft(sessionId, participantId);
      }

      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Quit participation for current authenticated user.
   * For active session marks exited (no rejoin), for waiting removes participant row.
   */
  static async quitParticipation(req, res, next) {
    try {
      const { sessionId } = req.params;
      const userId = req.userId;

      const result = await RoomService.quitSessionParticipation(sessionId, userId);

      if (result?.participantId && result.mode === 'removed' && req.app.locals.socketService) {
        await req.app.locals.socketService.broadcastParticipantLeft(sessionId, result.participantId);
      }

      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get session (protected)
   */
  static async getSession(req, res, next) {
    try {
      const { sessionId } = req.params;

      const session = await RoomService.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      res.json(session);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get participants in session
   */
  static async getParticipants(req, res, next) {
    try {
      const { sessionId } = req.params;

      const participants = await RoomService.getParticipants(sessionId);
      res.json(participants);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Start session (organizer only)
   */
  static async startSession(req, res, next) {
    try {
      const { sessionId } = req.params;
      const organizerId = req.userId;

      const session = await RoomService.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      if (session.organizerId !== organizerId) {
        return res.status(403).json({ error: 'Unauthorized' });
      }

      if (RoomService.isSessionExpired(session)) {
        return res.status(410).json({ error: 'Срок действия комнаты истёк' });
      }

      const questionList = session.quiz.questions || [];
      const firstQuestion = questionList[0];
      if (!firstQuestion) {
        return res.status(400).json({ error: 'Quiz has no questions' });
      }

      const updatedSession = await RoomService.startSession(sessionId, organizerId);
      const timeLimit = firstQuestion.timeLimit || session.quiz.timeLimitPerQuestion || 30;
      await RoomService.startQuestionTimer(sessionId, firstQuestion.id, timeLimit);

      // Start the automated progression and broadcast
      if (req.app.locals.socketService) {
        await req.app.locals.socketService.startQuestionTimerWithAutoProgression(sessionId, timeLimit);
      }

      updatedSession.currentQuestionId = firstQuestion.id;
      updatedSession.questionStartedAt = new Date();

      // Broadcast session started and first question
      if (req.app.locals.socketService && updatedSession.currentQuestionId) {
        const currentQuestion = questionList.find(
          q => q.id === updatedSession.currentQuestionId
        );
        await req.app.locals.socketService.broadcastQuestion(sessionId, currentQuestion, timeLimit);
      }

      res.json(updatedSession);
    } catch (error) {
      next(error);
    }
  }

  /**
   * End session (organizer only)
   */
  static async endSession(req, res, next) {
    try {
      const { sessionId } = req.params;
      const organizerId = req.userId;

      const session = await RoomService.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      if (session.organizerId !== organizerId) {
        return res.status(403).json({ error: 'Unauthorized' });
      }

      const updatedSession = await RoomService.endSession(sessionId, organizerId);

      timerManager.clearQuestionTimer(sessionId);

      // Always recompute and persist latest results to avoid stale history
      await ScoreService.ensureUnansweredMarkedIncorrect(sessionId);
      const results = await ScoreService.createSessionResults(sessionId);
      const leaderboard = await ScoreService.getLeaderboard(sessionId);

      // Broadcast session ended
      if (req.app.locals.socketService) {
        await req.app.locals.socketService.broadcastSessionEnd(
          sessionId,
          leaderboard.map((item) => ({
            participantId: item.participantId,
            nickname: item.nickname,
            score: item.score,
            rank: item.rank,
            answeredCount: item.answeredCount || 0
          })),
          results
        );
      }

      res.json({
        session: updatedSession,
        results
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Abort session (organizer only) and force all participants out.
   */
  static async abortSession(req, res, next) {
    try {
      const { sessionId } = req.params;
      const organizerId = req.userId;

      const session = await RoomService.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      if (session.organizerId !== organizerId) {
        return res.status(403).json({ error: 'Unauthorized' });
      }

      timerManager.clearQuestionTimer(sessionId);

      if (req.app.locals.socketService) {
        await req.app.locals.socketService.broadcastSessionAborted(
          sessionId,
          'Комната закрыта организатором'
        );
      }

      // Hard fallback: force-disconnect any sockets that still remain in session/room.
      const quizNamespace = req.app.locals.io?.of?.('/quiz');
      if (quizNamespace) {
        const roomChannel = `room_${session.roomCode}`;
        const sessionChannel = `session_${sessionId}`;

        quizNamespace.to(roomChannel).emit('quiz-aborted', {
          message: 'Комната закрыта организатором'
        });
        quizNamespace.to(roomChannel).emit('session_aborted', {
          message: 'Комната закрыта организатором',
          timestamp: new Date()
        });

        quizNamespace.to(sessionChannel).emit('quiz-aborted', {
          message: 'Комната закрыта организатором'
        });
        quizNamespace.to(sessionChannel).emit('session_aborted', {
          message: 'Комната закрыта организатором',
          timestamp: new Date()
        });

        quizNamespace.in(roomChannel).disconnectSockets(true);
        quizNamespace.in(sessionChannel).disconnectSockets(true);
      }

      await RoomService.abortSession(sessionId, organizerId);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get leaderboard for session
   */
  static async getLeaderboard(req, res, next) {
    try {
      const { sessionId } = req.params;

      const leaderboard = await ScoreService.getLeaderboard(sessionId);
      res.json(leaderboard);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get results for a specific question
   */
  static async getQuestionResults(req, res, next) {
    try {
      const { sessionId, questionId } = req.params;

      const results = await ScoreService.getQuestionResults(sessionId, questionId);
      res.json(results);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get final session results
   */
  static async getSessionResults(req, res, next) {
    try {
      const { sessionId } = req.params;

      const results = await ScoreService.getSessionResults(sessionId);
      res.json(results);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get detailed session review (organizer or participant of session)
   */
  static async getSessionReview(req, res, next) {
    try {
      const { sessionId } = req.params;

      const session = await RoomService.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      const isOrganizer = session.organizerId === req.userId;
      const myParticipant = (session.participants || []).find((p) => p.userId === req.userId);
      const isPublicSession = RoomService.getQuizVisibility(session.quiz) === 'public';

      if (!isOrganizer && !myParticipant && !isPublicSession) {
        return res.status(403).json({ error: 'Unauthorized' });
      }

      const leaderboard = await ScoreService.getLeaderboard(sessionId);

      let quizQuestions = session.quiz?.questions || [];
      if (!quizQuestions.length && session.quiz?.id) {
        quizQuestions = await prisma.question.findMany({
          where: { quizId: session.quiz.id },
          include: {
            answerOptions: {
              orderBy: { orderNum: 'asc' }
            }
          },
          orderBy: { orderNum: 'asc' }
        });
      }

      const answers = await prisma.answer.findMany({
        where: { sessionId },
        orderBy: { answeredAt: 'asc' }
      });

      const answersByParticipant = answers.reduce((acc, item) => {
        if (!acc.has(item.participantId)) {
          acc.set(item.participantId, []);
        }
        acc.get(item.participantId).push(item);
        return acc;
      }, new Map());

      const sessionStart = session.startedAt ? new Date(session.startedAt) : new Date(session.createdAt);
      const participantTimings = leaderboard.map((item) => {
        const participantAnswers = answersByParticipant.get(item.participantId) || [];
        const lastAnsweredAt = participantAnswers.length > 0
          ? participantAnswers[participantAnswers.length - 1].answeredAt
          : null;

        const timeSpentSeconds = lastAnsweredAt
          ? Math.max(
              0,
              Math.floor((new Date(lastAnsweredAt).getTime() - sessionStart.getTime()) / 1000)
            )
          : null;

        return {
          participantId: item.participantId,
          userId: item.userId || null,
          nickname: item.nickname,
          score: item.score,
          rank: item.rank,
          answeredCount: item.answeredCount || 0,
          timeSpentSeconds
        };
      });

      const totalQuestions = quizQuestions.length || 0;
      const participantsCount = participantTimings.length;
      const totalExpectedAnswers = participantsCount * totalQuestions;
      const participantIds = new Set(participantTimings.map((item) => item.participantId));
      const relevantAnswers = answers.filter((item) => participantIds.has(item.participantId));

      let correctAnswersCount = 0;
      let incorrectAnswersCount = 0;
      let missedAnswersCount = 0;

      for (const answer of relevantAnswers) {
        let selectedOptionIds = [];
        if (typeof answer.selectedOptionIds === 'string') {
          try {
            selectedOptionIds = JSON.parse(answer.selectedOptionIds);
          } catch {
            selectedOptionIds = [];
          }
        } else if (Array.isArray(answer.selectedOptionIds)) {
          selectedOptionIds = answer.selectedOptionIds;
        }

        if (answer.isCorrect) {
          correctAnswersCount += 1;
        } else if (!selectedOptionIds.length) {
          missedAnswersCount += 1;
        } else {
          incorrectAnswersCount += 1;
        }
      }

      const totalGivenAnswers = relevantAnswers.length;
      const implicitMissed = Math.max(totalExpectedAnswers - totalGivenAnswers, 0);
      missedAnswersCount += implicitMissed;

      const maxEarnedByQuestion = relevantAnswers.reduce((acc, answer) => {
        const questionId = answer.questionId;
        const currentMax = acc.get(questionId) || 0;
        const earned = Number(answer.pointsEarned || 0);
        if (earned > currentMax) {
          acc.set(questionId, earned);
        }
        return acc;
      }, new Map());

      let myAnswers = [];
      if (myParticipant) {
        const myAnswersMap = new Map(
          (answersByParticipant.get(myParticipant.id) || []).map((item) => [item.questionId, item])
        );

        myAnswers = quizQuestions.map((question) => {
          const answer = myAnswersMap.get(question.id);
          const selectedOptionIds = answer
            ? (typeof answer.selectedOptionIds === 'string'
                ? JSON.parse(answer.selectedOptionIds)
                : answer.selectedOptionIds)
            : [];

          const selectedOptions = (question.answerOptions || [])
            .filter((opt) => selectedOptionIds.includes(opt.id))
            .map((opt) => ({ id: opt.id, text: opt.optionText }));

          const correctOptions = (question.answerOptions || [])
            .filter((opt) => opt.isCorrect)
            .map((opt) => ({ id: opt.id, text: opt.optionText }));

          return {
            questionId: question.id,
            questionText: question.questionText,
            type: question.type,
            imageUrl: question.imageUrl,
            selectedOptions,
            correctOptions,
            isCorrect: answer ? Boolean(answer.isCorrect) : false,
            pointsEarned: answer ? answer.pointsEarned : 0,
            answeredAt: answer ? answer.answeredAt : null
          };
        });
      }

      const questions = quizQuestions.map((question, index) => {
        const formulaMaxPoints = getQuestionMaxPoints(question);
        const observedMaxPoints = maxEarnedByQuestion.get(question.id) || 0;
        const maxPoints = Math.max(formulaMaxPoints, observedMaxPoints);

        return {
          questionId: question.id,
          order: index + 1,
          questionText: question.questionText,
          type: question.type,
          selectionType: question.selectionType || 'single',
          scoringMode: question.scoringMode || 'all_or_nothing',
          maxSelections: question.maxSelections,
          imageUrl: question.imageUrl,
          points: question.points || 10,
          maxPoints,
          options: (question.answerOptions || []).map((option) => ({
            id: option.id,
            text: option.optionText,
            points: Number(option.points || 0),
            isCorrect: Boolean(option.isCorrect)
          }))
        };
      });

      const maxPossibleScore = questions.reduce((sum, question) => sum + (question.maxPoints || 0), 0);

      res.json({
        session: {
          id: session.id,
          roomCode: session.roomCode,
          status: session.status,
          startedAt: session.startedAt,
          finishedAt: session.finishedAt,
          quiz: {
            id: session.quiz?.id,
            title: session.quiz?.title,
            description: session.quiz?.description,
            totalQuestions,
            maxPossibleScore
          }
        },
        overviewStats: {
          participantsCount,
          totalQuestions,
          totalExpectedAnswers,
          totalGivenAnswers,
          correctAnswersCount,
          incorrectAnswersCount,
          missedAnswersCount
        },
        leaderboard: participantTimings,
        myAnswers,
        questions
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Submit answer for current question
   */
  static async submitAnswer(req, res, next) {
    try {
      const { sessionId, participantId, questionId } = req.params;
      const { selectedOptionIds } = req.body;

      if (!participantId || !questionId || !selectedOptionIds) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      const answer = await ScoreService.recordAnswer({
        sessionId,
        participantId,
        questionId,
        selectedOptionIds
      });

      // Broadcast leaderboard update
      if (req.app.locals.socketService) {
        const leaderboard = await ScoreService.getLeaderboard(sessionId);
        await req.app.locals.socketService.broadcastLeaderboard(sessionId, leaderboard);
      }

      res.json(answer);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get current question for session
   */
  static async getCurrentQuestion(req, res, next) {
    try {
      const { sessionId } = req.params;

      const session = await RoomService.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      if (!session.currentQuestionId) {
        return res.json({ question: null });
      }

      const question = session.quiz.questions.find(q => q.id === session.currentQuestionId);
      res.json({ question });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Move to next question (organizer only)
   */
  static async nextQuestion(req, res, next) {
    try {
      const { sessionId } = req.params;
      const organizerId = req.userId;

      const session = await RoomService.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      if (session.organizerId !== organizerId) {
        return res.status(403).json({ error: 'Unauthorized' });
      }

      const updatedSession = await RoomService.nextQuestion(sessionId);

      // Broadcast next question if available
      if (req.app.locals.socketService && updatedSession.currentQuestionId) {
        const currentQuestion = updatedSession.quiz.questions.find(
          q => q.id === updatedSession.currentQuestionId
        );
        await req.app.locals.socketService.broadcastQuestion(sessionId, currentQuestion, updatedSession.quiz.timeLimitPerQuestion);
      } else if (req.app.locals.socketService) {
        // Quiz finished
        const results = await ScoreService.createSessionResults(sessionId);
        const leaderboard = await ScoreService.getLeaderboard(sessionId);
        await req.app.locals.socketService.broadcastSessionEnd(
          sessionId,
          leaderboard.map((item) => ({
            participantId: item.participantId,
            nickname: item.nickname,
            score: item.score,
            rank: item.rank,
            answeredCount: item.answeredCount || 0
          })),
          results
        );
      }

      res.json(updatedSession);
    } catch (error) {
      next(error);
    }
  }
}

export default RoomController;
