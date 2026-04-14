import RoomService from './roomService.js';
import ScoreService from './scoreService.js';
import { timerManager } from '../utils/timerManager.js';

export class SocketService {
  constructor(io) {
    this.io = io;
    this.activeSessions = new Map(); // Track active sessions and their state
    this.recentParticipantJoined = new Map();
  }

  /**
   * Get the room name for a session
   */
  getRoomName(sessionId) {
    return `session_${sessionId}`;
  }

  async getRoomNames(sessionId) {
    // Check cache first to avoid hammering DB every second for timers
    const cached = this.activeSessions.get(sessionId);
    if (cached && cached.roomCode) {
      return [this.getRoomName(sessionId), `room_${cached.roomCode}`];
    }

    try {
      const dbSession = await RoomService.getSession(sessionId);
      if (dbSession && dbSession.roomCode) {
        this.activeSessions.set(sessionId, { ...(this.activeSessions.get(sessionId) || {}), roomCode: dbSession.roomCode });
        return [this.getRoomName(sessionId), `room_${dbSession.roomCode}`];
      }
      return [this.getRoomName(sessionId)];
    } catch {
      return [this.getRoomName(sessionId)];
    }
  }

  emitToTargets(targets, event, data) {
    for (const target of targets) {
      this.io.to(target).emit(event, data);
    }
  }

  /**
   * Broadcast question to all participants in session
   */
  async broadcastQuestion(sessionId, questionData, timeLimit) {
    const targets = await this.getRoomNames(sessionId);
    let totalQuestions = questionData.quiz?.questions?.length;
    let currentIndex = questionData.orderNum !== undefined ? questionData.orderNum + 1 : undefined;

    if (totalQuestions === undefined || currentIndex === undefined) {
      try {
        const session = await RoomService.getSession(sessionId);
        totalQuestions = session.quiz?.questions?.length || totalQuestions;

        if (currentIndex === undefined && session.quiz?.questions?.length) {
          const index = session.quiz.questions.findIndex((item) => item.id === questionData.id);
          currentIndex = index >= 0 ? index + 1 : currentIndex;
        }
      } catch {
        // Leave fallback values as-is
      }
    }

    const payload = {
      question: {
        id: questionData.id,
        text: questionData.questionText,
        type: questionData.type,
        selectionType: questionData.selectionType || 'single',
        scoringMode: questionData.scoringMode || 'all_or_nothing',
        maxSelections: questionData.maxSelections ?? null,
        imageUrl: questionData.imageUrl,
        options: questionData.answerOptions.map((option) => ({
          id: option.id,
          text: option.optionText
        }))
      },
      timeLimit: timeLimit || questionData.timeLimit,
      totalQuestions,
      currentIndex,
      timestamp: new Date()
    };

    this.emitToTargets(targets, 'question', payload);
    this.emitToTargets(targets, 'question_displayed', {
      questionId: questionData.id,
      questionText: questionData.questionText,
      type: questionData.type,
      selectionType: questionData.selectionType || 'single',
      scoringMode: questionData.scoringMode || 'all_or_nothing',
      maxSelections: questionData.maxSelections ?? null,
      imageUrl: questionData.imageUrl,
      options: questionData.answerOptions,
      timeLimit: timeLimit || questionData.timeLimit,
      totalQuestions,
      currentIndex,
      points: questionData.points,
      timestamp: new Date()
    });
  }

  /**
   * Broadcast results to all participants
   */
  async broadcastResults(sessionId, resultsData) {
    const targets = await this.getRoomNames(sessionId);
    this.emitToTargets(targets, 'question_results', {
      ...resultsData,
      timestamp: new Date()
    });
  }

  /**
   * Broadcast leaderboard update
   */
  async broadcastLeaderboard(sessionId, leaderboardData) {
    const targets = await this.getRoomNames(sessionId);
    const payload = {
      leaderboard: leaderboardData,
      timestamp: new Date()
    };

    this.emitToTargets(targets, 'leaderboard-update', payload);
    this.emitToTargets(targets, 'leaderboard_updated', payload);
  }

  /**
   * Broadcast participant joined
   */
  async broadcastParticipantJoined(sessionId, participant) {
    const dedupeKey = `${sessionId}:${participant.id}`;
    const now = Date.now();
    const lastJoinedAt = this.recentParticipantJoined.get(dedupeKey) || 0;

    // Guard against reconnection races emitting duplicate join notifications.
    if (now - lastJoinedAt < 3000) {
      return;
    }
    this.recentParticipantJoined.set(dedupeKey, now);

    const targets = await this.getRoomNames(sessionId);
    const payload = {
      participantId: participant.id,
      nickname: participant.nickname,
      timestamp: new Date()
    };

    this.emitToTargets(targets, 'participant-joined', {
      participant: {
        id: participant.id,
        nickname: participant.nickname,
        score: participant.score || 0
      }
    });
    this.emitToTargets(targets, 'participant_joined', payload);
  }

  /**
   * Broadcast participant left
   */
  async broadcastParticipantLeft(sessionId, participantId) {
    this.recentParticipantJoined.delete(`${sessionId}:${participantId}`);

    const targets = await this.getRoomNames(sessionId);
    const payload = {
      participantId,
      timestamp: new Date()
    };

    this.emitToTargets(targets, 'participant-left', { participantId });
    this.emitToTargets(targets, 'participant_left', payload);
  }

  /**
   * Notify session is finished
   */
  async broadcastSessionEnd(sessionId, finalLeaderboard, results = []) {
    const targets = await this.getRoomNames(sessionId);
    const payload = {
      finalLeaderboard,
      results,
      timestamp: new Date()
    };

    this.emitToTargets(targets, 'quiz-finished', {
      finalLeaderboard,
      results
    });
    this.emitToTargets(targets, 'session_finished', payload);
    
    // Clear active session
    this.activeSessions.delete(sessionId);
  }

  async broadcastSessionAborted(sessionId, message = 'Квиз прерван организатором') {
    const targets = await this.getRoomNames(sessionId);

    this.emitToTargets(targets, 'quiz-aborted', { message });
    this.emitToTargets(targets, 'session_aborted', {
      message,
      timestamp: new Date()
    });

    await this.forceDisconnectSessionParticipants(sessionId);

    this.activeSessions.delete(sessionId);
  }

  async expireSessionIfNeeded(session) {
    if (!RoomService.isSessionExpired(session)) {
      return false;
    }

    const sessionId = session.id;
    timerManager.clearQuestionTimer(sessionId);

    await RoomService.expireSessionBySystem(sessionId);

    await this.broadcastSessionAborted(
      sessionId,
      'Срок действия индивидуального квиза истёк'
    );
    this.clearActiveSession(sessionId);
    return true;
  }

  async forceDisconnectSessionParticipants(sessionId) {
    const targets = await this.getRoomNames(sessionId);
    const socketsById = new Map();

    for (const target of targets) {
      const sockets = await this.io.in(target).fetchSockets();
      for (const socket of sockets) {
        socketsById.set(socket.id, socket);
      }
    }

    for (const socket of socketsById.values()) {
      if (socket?.data?.sessionId !== sessionId) continue;

      socket.leave(`session_${sessionId}`);
      if (socket?.data?.roomCode) {
        socket.leave(`room_${socket.data.roomCode}`);
      }

      socket.emit('session_aborted', {
        message: 'Срок действия индивидуального квиза истёк',
        timestamp: new Date()
      });
      socket.disconnect(true);
    }
  }

  /**
   * Broadcast time remaining
   */
  async broadcastTimeRemaining(sessionId, remaining) {
    const targets = await this.getRoomNames(sessionId);
    
    if (remaining === 10) {
      // Send warning at 10 seconds
      const payload = {
        remaining,
        message: 'Only 10 seconds remaining!',
        timestamp: new Date()
      };
      this.emitToTargets(targets, 'time-warning', payload);
      this.emitToTargets(targets, 'time_warning', payload);
    } else if (remaining > 0) {
      // Send regular time update
      const payload = {
        remaining,
        timestamp: new Date()
      };
      this.emitToTargets(targets, 'time-update', payload);
      this.emitToTargets(targets, 'time_update', payload);
    } else {
      // Time's up
      const payload = { timestamp: new Date() };
      this.emitToTargets(targets, 'question-timeout', { message: "Time's up!" });
      this.emitToTargets(targets, 'time_expired', payload);
    }
  }

  /**
   * Start auto-progressing timer
   */
  async startQuestionTimerWithAutoProgression(sessionId, timeLimit) {
    timerManager.startQuestionTimer(
      sessionId,
      timeLimit,
      (remaining) => this.broadcastTimeRemaining(sessionId, remaining),
      () => this.broadcastTimeRemaining(sessionId, 10),
      async () => {
        try {
          this.broadcastTimeRemaining(sessionId, 0);

          setTimeout(async () => {
            try {
              const session = await RoomService.getSession(sessionId);

              if (await this.expireSessionIfNeeded(session)) {
                return;
              }

              const currentQuestionIndex = session.quiz.questions.findIndex(q => q.id === session.currentQuestionId);
              const nextQuestionIndex = currentQuestionIndex + 1;

              if (nextQuestionIndex < session.quiz.questions.length) {
                const nextQuestion = session.quiz.questions[nextQuestionIndex];
                const nextTimeLimit = nextQuestion.timeLimit || session.quiz.timeLimitPerQuestion || 30;

                await RoomService.startQuestionTimer(sessionId, nextQuestion.id, nextTimeLimit);

                await this.broadcastQuestion(sessionId, nextQuestion, nextTimeLimit);
                await this.startQuestionTimerWithAutoProgression(sessionId, nextTimeLimit);
              } else {
                await RoomService.endSession(sessionId, session.organizerId);
                const results = await ScoreService.createSessionResults(sessionId);
                const leaderboard = await ScoreService.getLeaderboard(sessionId);
                await this.broadcastSessionEnd(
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
            } catch (error) {
              console.error('[SocketService Timer Flow] Error:', error);
            }
          }, 2000);

        } catch (error) {
          console.error('[SocketService Timeout] Error:', error);
        }
      }
    );
  }

  /**
   * Get active session state
   */
  getActiveSession(sessionId) {
    return this.activeSessions.get(sessionId);
  }

  /**
   * Set active session state
   */
  setActiveSession(sessionId, state) {
    this.activeSessions.set(sessionId, state);
  }

  /**
   * Clear active session
   */
  clearActiveSession(sessionId) {
    this.activeSessions.delete(sessionId);
  }

  /**
   * Get room participants count
   */
  getRoomSize(sessionId) {
    const roomName = this.getRoomName(sessionId);
    return this.io.sockets.adapter.rooms.get(roomName)?.size || 0;
  }

  /**
   * Send message to specific participant
   */
  sendToParticipant(participantSocketId, event, data) {
    this.io.to(participantSocketId).emit(event, data);
  }

  /**
   * Broadcast to all participants except one
   */
  broadcastExcept(sessionId, participantSocketId, event, data) {
    const roomName = this.getRoomName(sessionId);
    this.io.to(roomName).except(participantSocketId).emit(event, data);
  }
}

export default SocketService;
