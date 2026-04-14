import prisma from '../config/db.js';
import { generateRoomCode } from '../utils/generateCode.js';

export class RoomService {
  static privateRoomAccess = new Map();
  static exitedParticipants = new Map();
  static MAX_INDIVIDUAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

  static normalizeSessionMode(mode) {
    return mode === 'individual' ? 'individual' : 'live';
  }

  static normalizeExpiryDate(value) {
    if (!value) return null;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      const error = new Error('Invalid expiresAt value');
      error.statusCode = 400;
      throw error;
    }
    return parsed;
  }

  static validateIndividualExpiry(expiresAt) {
    if (!expiresAt) return;

    const now = Date.now();
    const target = new Date(expiresAt).getTime();
    if (!Number.isFinite(target)) {
      const error = new Error('Invalid expiresAt value');
      error.statusCode = 400;
      throw error;
    }

    if (target <= now) {
      const error = new Error('Время окончания должно быть в будущем');
      error.statusCode = 400;
      throw error;
    }

    if (target - now > this.MAX_INDIVIDUAL_WINDOW_MS) {
      const error = new Error('Срок действия индивидуального квиза не может превышать 7 дней');
      error.statusCode = 400;
      throw error;
    }
  }

  static isSessionExpired(session) {
    if (!session || this.normalizeSessionMode(session.mode) !== 'individual') {
      return false;
    }
    if (!session.expiresAt) return false;
    return new Date(session.expiresAt).getTime() <= Date.now();
  }

  static getExitState(sessionId) {
    if (!this.exitedParticipants.has(sessionId)) {
      this.exitedParticipants.set(sessionId, {
        participantIds: new Set(),
        userIds: new Set()
      });
    }

    return this.exitedParticipants.get(sessionId);
  }

  static markParticipantExited(sessionId, { participantId = null, userId = null } = {}) {
    const state = this.getExitState(sessionId);
    if (participantId) state.participantIds.add(participantId);
    if (userId) state.userIds.add(userId);
  }

  static isParticipantExited(sessionId, { participantId = null, userId = null } = {}) {
    const state = this.exitedParticipants.get(sessionId);
    if (!state) return false;

    return Boolean(
      (participantId && state.participantIds.has(participantId)) ||
      (userId && state.userIds.has(userId))
    );
  }

  static clearSessionRuntimeState(sessionId) {
    this.privateRoomAccess.delete(sessionId);
    this.exitedParticipants.delete(sessionId);
  }

  static async hasConcurrentActiveParticipation(userId, sessionIdToJoin) {
    if (!userId) return false;

    const participations = await prisma.participant.findMany({
      where: { userId },
      select: {
        id: true,
        sessionId: true,
        session: {
          select: {
            status: true
          }
        }
      }
    });

    return participations.some((item) => {
      if (item.sessionId === sessionIdToJoin) return false;
      if (item.session?.status !== 'active') return false;

      return !this.isParticipantExited(item.sessionId, {
        participantId: item.id,
        userId
      });
    });
  }

  static async quitSessionParticipation(sessionId, userId) {
    if (!sessionId || !userId) {
      const error = new Error('sessionId and userId are required');
      error.statusCode = 400;
      throw error;
    }

    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        status: true
      }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    const participant = await prisma.participant.findFirst({
      where: {
        sessionId,
        userId
      },
      select: {
        id: true
      }
    });

    if (!participant) {
      return { success: true, participantId: null };
    }

    if (session.status === 'active') {
      this.markParticipantExited(sessionId, {
        participantId: participant.id,
        userId
      });
      return { success: true, participantId: participant.id, mode: 'active-exit' };
    }

    await prisma.participant.delete({ where: { id: participant.id } }).catch(() => null);
    return { success: true, participantId: participant.id, mode: 'removed' };
  }

  static async getCurrentParticipationForUser(userId) {
    if (!userId) return null;

    const participations = await prisma.participant.findMany({
      where: {
        userId,
        session: {
          status: {
            in: ['waiting', 'active']
          }
        }
      },
      select: {
        id: true,
        sessionId: true,
        session: {
          select: {
            status: true,
            roomCode: true,
            createdAt: true,
            quiz: {
              select: {
                title: true
              }
            }
          }
        }
      }
    });

    const allowed = participations.filter((item) =>
      !this.isParticipantExited(item.sessionId, {
        participantId: item.id,
        userId
      })
    );

    if (!allowed.length) return null;

    allowed.sort((a, b) => {
      if (a.session.status !== b.session.status) {
        return a.session.status === 'active' ? -1 : 1;
      }

      return new Date(b.session.createdAt).getTime() - new Date(a.session.createdAt).getTime();
    });

    const current = allowed[0];

    return {
      participantId: current.id,
      roomCode: current.session.roomCode,
      sessionId: current.sessionId,
      status: current.session.status,
      quizTitle: current.session.quiz?.title || ''
    };
  }

  static async getActiveSessionsForOrganizer(organizerId) {
    if (!organizerId) return [];

    const sessions = await prisma.quizSession.findMany({
      where: {
        organizerId,
        status: {
          in: ['waiting', 'active']
        }
      },
      select: {
        id: true,
        roomCode: true,
        mode: true,
        status: true,
        createdAt: true,
        quiz: {
          select: {
            title: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    return sessions.slice(0, 3).map((session) => ({
      sessionId: session.id,
      roomCode: session.roomCode,
      mode: this.normalizeSessionMode(session.mode),
      status: session.status,
      quizTitle: session.quiz?.title || ''
    }));
  }

  static parseQuizRules(rules) {
    if (!rules) return {};
    if (typeof rules === 'object') return rules;

    try {
      return JSON.parse(rules);
    } catch {
      return {};
    }
  }

  static getQuizVisibility(quiz) {
    const rules = this.parseQuizRules(quiz?.rules);
    return rules.visibility === 'private' ? 'private' : 'public';
  }

  static isPasswordEnabled(quiz) {
    const rules = this.parseQuizRules(quiz?.rules);
    if (typeof rules.passwordEnabled === 'string') {
      return rules.passwordEnabled.toLowerCase() === 'true';
    }
    return Boolean(rules.passwordEnabled);
  }

  static generateRoomPassword(length = 8) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let value = '';
    for (let index = 0; index < length; index += 1) {
      value += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }
    return value;
  }

  static ensurePrivateRoomAccess(sessionId, quiz) {
    const visibility = this.getQuizVisibility(quiz);
    if (visibility !== 'private') {
      return null;
    }

    if (!this.isPasswordEnabled(quiz)) {
      this.privateRoomAccess.delete(sessionId);
      return null;
    }

    let access = this.privateRoomAccess.get(sessionId);
    if (!access) {
      access = {
        password: this.generateRoomPassword(),
        revealed: false
      };
      this.privateRoomAccess.set(sessionId, access);
    }

    return access;
  }

  static getRoomAccess(sessionId, quiz, { isOrganizer = false } = {}) {
    const visibility = this.getQuizVisibility(quiz);

    if (visibility !== 'private') {
      return {
        visibility: 'public',
        passwordRequired: false,
        passwordRevealed: false,
        password: null
      };
    }

    const passwordEnabled = this.isPasswordEnabled(quiz);
    if (!passwordEnabled) {
      return {
        visibility: 'private',
        passwordRequired: false,
        passwordRevealed: false,
        password: null
      };
    }

    const access = this.ensurePrivateRoomAccess(sessionId, quiz);
    const isVisible = Boolean(isOrganizer || access?.revealed);

    return {
      visibility: 'private',
      passwordRequired: true,
      passwordRevealed: Boolean(access?.revealed),
      password: isVisible ? access?.password : null
    };
  }

  static isRoomPasswordValid(sessionId, quiz, roomPassword) {
    const visibility = this.getQuizVisibility(quiz);
    if (visibility !== 'private') {
      return true;
    }

    if (!this.isPasswordEnabled(quiz)) {
      return true;
    }

    const access = this.ensurePrivateRoomAccess(sessionId, quiz);
    const providedPassword = String(roomPassword || '').trim();
    return Boolean(providedPassword && providedPassword === access?.password);
  }

  static async revealRoomPassword(sessionId, organizerId) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      include: {
        quiz: {
          select: {
            rules: true
          }
        }
      }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    if (session.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    const access = this.ensurePrivateRoomAccess(sessionId, session.quiz);
    if (!access) {
      return this.getRoomAccess(sessionId, session.quiz, { isOrganizer: true });
    }

    access.revealed = true;
    this.privateRoomAccess.set(sessionId, access);

    return this.getRoomAccess(sessionId, session.quiz, { isOrganizer: true });
  }

  /**
   * Create a new session (room) and start quiz
   */
  static async createSession(quizId, organizerId, mode = 'live', expiresAt = null) {
    const normalizedMode = this.normalizeSessionMode(mode);
    const normalizedExpiresAt = normalizedMode === 'individual'
      ? this.normalizeExpiryDate(expiresAt)
      : null;
    if (normalizedMode === 'individual') {
      this.validateIndividualExpiry(normalizedExpiresAt);
    }
    const staleWaitingCutoff = new Date(Date.now() - 15 * 60 * 1000);
    await prisma.quizSession.deleteMany({
      where: {
        organizerId,
        status: 'waiting',
        createdAt: { lt: staleWaitingCutoff },
        participants: {
          none: {}
        }
      }
    });

    const quiz = await prisma.quiz.findUnique({
      where: { id: quizId }
    });

    if (!quiz) {
      const error = new Error('Quiz not found');
      error.statusCode = 404;
      throw error;
    }

    if (quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    if (!quiz.isPublished) {
      const error = new Error('Quiz must be published before starting');
      error.statusCode = 400;
      throw error;
    }

    const existingRoomForQuiz = await prisma.quizSession.findFirst({
      where: {
        quizId,
        organizerId,
        mode: normalizedMode,
        status: {
          in: ['waiting', 'active']
        }
      }
    });

    if (existingRoomForQuiz) {
      if (
        normalizedMode === 'individual' &&
        normalizedExpiresAt &&
        !existingRoomForQuiz.expiresAt
      ) {
        this.validateIndividualExpiry(normalizedExpiresAt);
        const updated = await prisma.quizSession.update({
          where: { id: existingRoomForQuiz.id },
          data: { expiresAt: normalizedExpiresAt }
        });
        return {
          ...updated,
          reused: true
        };
      }

      return {
        ...existingRoomForQuiz,
        reused: true
      };
    }

    const organizerOpenRoomsCount = await prisma.quizSession.count({
      where: {
        organizerId,
        status: {
          in: ['waiting', 'active']
        }
      }
    });

    if (organizerOpenRoomsCount >= 3) {
      const error = new Error('Можно создать только 3 комнаты одновременно');
      error.statusCode = 409;
      throw error;
    }

    // Check if quiz is already active
    const activeSession = await prisma.quizSession.findFirst({
      where: {
        quizId,
        status: 'active'
      }
    });

    if (activeSession) {
      const error = new Error('Quiz is already active');
      error.statusCode = 409;
      throw error;
    }

    // Generate unique room code
    let roomCode;
    let isUnique = false;
    while (!isUnique) {
      roomCode = generateRoomCode();
      const existing = await prisma.quizSession.findUnique({
        where: { roomCode }
      });
      if (!existing) isUnique = true;
    }

    const session = await prisma.quizSession.create({
      data: {
        roomCode,
        quizId,
        organizerId,
        mode: normalizedMode,
        expiresAt: normalizedExpiresAt,
        status: 'waiting',
        currentQuestionId: null
      }
    });

    this.ensurePrivateRoomAccess(session.id, quiz);

    return session;
  }

  static async backfillIndividualSessionExpiryIfMissing(sessionId, expiresAt) {
    if (!expiresAt) return null;

    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        mode: true,
        expiresAt: true,
        status: true
      }
    });

    if (!session) return null;
    if (this.normalizeSessionMode(session.mode) !== 'individual') return session;
    if (session.expiresAt) return session;
    if (session.status === 'finished') return session;

    const normalizedExpiresAt = this.normalizeExpiryDate(expiresAt);
    this.validateIndividualExpiry(normalizedExpiresAt);

    return prisma.quizSession.update({
      where: { id: session.id },
      data: { expiresAt: normalizedExpiresAt },
      select: {
        id: true,
        mode: true,
        expiresAt: true,
        status: true
      }
    });
  }

  static async closeExpiredIndividualSessions() {
    const now = new Date();

    const expiredSessions = await prisma.quizSession.findMany({
      where: {
        mode: 'individual',
        status: {
          in: ['waiting', 'active']
        },
        expiresAt: {
          lte: now
        }
      },
      select: {
        id: true,
        roomCode: true,
        mode: true,
        status: true,
        expiresAt: true
      }
    });

    return expiredSessions;
  }

  static async expireSessionBySystem(sessionId) {
    const updatedSession = await prisma.quizSession.update({
      where: { id: sessionId },
      data: {
        status: 'finished',
        finishedAt: new Date()
      }
    });

    this.clearSessionRuntimeState(sessionId);
    return updatedSession;
  }

  /**
   * Get session by ID
   */
  static async getSession(sessionId) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      include: {
        quiz: {
          include: {
            questions: {
              include: {
                answerOptions: {
                  orderBy: { orderNum: 'asc' }
                }
              },
              orderBy: { orderNum: 'asc' }
            }
          }
        },
        participants: {
          select: {
            id: true,
            userId: true,
            nickname: true,
            score: true,
            joinedAt: true
          }
        },
        currentQuestion: {
          include: {
            answerOptions: true
          }
        }
      }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    return {
      ...session,
      roomAccess: this.getRoomAccess(session.id, session.quiz),
      participants: session.participants.filter((participant) => {
        if (participant.userId && participant.userId === session.organizerId) {
          return false;
        }

        return participant.nickname !== 'Host';
      })
    };
  }

  /**
   * Get session by room code
   */
  static async getSessionByCode(roomCode) {
    const session = await prisma.quizSession.findUnique({
      where: { roomCode },
      include: {
        quiz: {
          include: {
            questions: {
              include: {
                answerOptions: {
                  orderBy: { orderNum: 'asc' }
                }
              },
              orderBy: { orderNum: 'asc' }
            }
          }
        },
        participants: {
          select: {
            id: true,
            userId: true,
            nickname: true,
            score: true,
            joinedAt: true
          }
        }
      }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    return {
      ...session,
      roomAccess: this.getRoomAccess(session.id, session.quiz),
      participants: session.participants.filter((participant) => {
        if (participant.userId && participant.userId === session.organizerId) {
          return false;
        }

        return participant.nickname !== 'Host';
      })
    };
  }

  /**
   * Start quiz in session
   */
  static async startSession(sessionId, organizerId) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    if (session.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    const activeSessionsCount = await prisma.quizSession.count({
      where: {
        organizerId,
        status: 'active',
        id: { not: sessionId }
      }
    });

    if (activeSessionsCount >= 3) {
      const error = new Error('Можно запустить максимум 3 квиза одновременно');
      error.statusCode = 409;
      throw error;
    }

    return await prisma.quizSession.update({
      where: { id: sessionId },
      data: { 
        status: 'active',
        startedAt: new Date()
      }
    });
  }

  /**
   * Move to next question
   */
  static async nextQuestion(sessionId, questionId) {
    return await prisma.quizSession.update({
      where: { id: sessionId },
      data: {
        currentQuestionId: questionId,
        questionStartedAt: new Date()
      }
    });
  }

  /**
   * End quiz in session
   */
  static async endSession(sessionId, organizerId) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    if (session.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    const updatedSession = await prisma.quizSession.update({
      where: { id: sessionId },
      data: { 
        status: 'finished',
        finishedAt: new Date()
      }
    });

    this.clearSessionRuntimeState(sessionId);
    return updatedSession;
  }

  /**
   * Abort active quiz session (organizer only)
   * Removes session and related runtime data from history/results.
   */
  static async abortSession(sessionId, organizerId) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    if (session.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    const deletedSession = await prisma.quizSession.delete({
      where: { id: sessionId }
    });

    this.clearSessionRuntimeState(sessionId);
    return deletedSession;
  }

  /**
   * Add participant to session
   * @param {string} sessionId - Quiz session ID
   * @param {object} data - { userId?, nickname }
   */
  static async addParticipant(sessionId, data) {
    const { userId = null, nickname } = data;
    const safeNickname = String(nickname || '').trim();

    // Check if session exists and is waiting/active
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    if (session.status === 'finished') {
      const error = new Error('Session has already finished');
      error.statusCode = 400;
      throw error;
    }

    // Check if user is already a participant (if userId provided)
    if (userId) {
      const existing = await prisma.participant.findFirst({
        where: { sessionId, userId }
      });

      if (existing) {
        // Already participating, return existing
        return existing;
      }
    }

    // Also dedupe by nickname (case-insensitive) for guest users
    const participantsInSession = await prisma.participant.findMany({
      where: { sessionId },
      select: { id: true, nickname: true }
    });

    const byNickname = participantsInSession.find(
      (item) => String(item.nickname || '').trim().toLowerCase() === safeNickname.toLowerCase()
    );

    if (byNickname) {
      return prisma.participant.findUnique({ where: { id: byNickname.id } });
    }

    // Create new participant
    return await prisma.participant.create({
      data: {
        sessionId,
        userId: userId || null,
        nickname: safeNickname,
        score: 0
      }
    });
  }

  /**
   * Remove stale participant rows for a host/organizer reconnect
   */
  static async removeParticipantsByIdentity(sessionId, { userId = null, nickname = null } = {}) {
    const filters = [];

    if (userId) {
      filters.push({ userId });
    }

    if (nickname) {
      filters.push({ nickname });
    }

    if (filters.length === 0) {
      return { count: 0 };
    }

    return prisma.participant.deleteMany({
      where: {
        sessionId,
        OR: filters
      }
    });
  }

  /**
   * Remove participant from session
   * @param {string} sessionId - Session ID
   * @param {string} participantId - Participant ID
   */
  static async removeParticipant(sessionId, participantId) {
    return await prisma.participant.delete({
      where: { id: participantId }
    }).catch(() => null); // Ignore if already deleted
  }

  /**
   * Get session participants
   */
  static async getParticipants(sessionId) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      select: {
        organizerId: true,
        participants: {
          select: {
            id: true,
            userId: true,
            nickname: true,
            score: true,
            joinedAt: true
          },
          orderBy: { score: 'desc' }
        }
      }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    return session.participants.filter((participant) => {
      if (participant.userId && participant.userId === session.organizerId) {
        return false;
      }

      if (participant.nickname === 'Host') {
        return false;
      }

      return !this.isParticipantExited(sessionId, {
        participantId: participant.id,
        userId: participant.userId || null
      });
    });
  }

  /**
   * Update participant score
   * @param {string} sessionId - Session ID
   * @param {string} participantId - Participant ID
   * @param {number} points - Points to add
   */
  static async updateParticipantScore(sessionId, participantId, points) {
    return await prisma.participant.update({
      where: { id: participantId },
      data: { score: { increment: points } }
    });
  }

  /**
   * Start question timer for session
   * Saves questionStartedAt and currentQuestionId
   * @param {string} sessionId - Session ID
   * @param {string} questionId - Question ID to start
   * @param {number} timeLimit - Time limit in seconds
   */
  static async startQuestionTimer(sessionId, questionId, timeLimit) {
    return await prisma.quizSession.update({
      where: { id: sessionId },
      data: {
        currentQuestionId: questionId,
        questionStartedAt: new Date()
      }
    });
  }

  /**
   * Get question elapsed time
   * @param {string} sessionId - Session ID
   * @returns {number} Elapsed seconds
   */
  static async getQuestionElapsedTime(sessionId) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      select: { questionStartedAt: true }
    });

    if (!session || !session.questionStartedAt) return 0;

    return Math.floor((Date.now() - new Date(session.questionStartedAt).getTime()) / 1000);
  }
}

export default RoomService;
