import prisma from '../config/db.js';
import RoomService from './roomService.js';
import { timerManager } from '../utils/timerManager.js';

export class QuizService {
  static async ensureQuizEditable(quizId, organizerId) {
    const quiz = await prisma.quiz.findUnique({
      where: { id: quizId },
      select: {
        id: true,
        organizerId: true,
        isPublished: true,
        _count: {
          select: {
            quizSessions: true
          }
        }
      }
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

    if (quiz.isPublished || (quiz._count?.quizSessions || 0) > 0) {
      const error = new Error('Нельзя редактировать: квиз опубликован или уже имеет сессии');
      error.statusCode = 409;
      throw error;
    }

    return quiz;
  }

  static normalizeSelectionType(value) {
    return value === 'multiple' ? 'multiple' : 'single';
  }

  static normalizeMaxSelections(selectionType, value) {
    if (selectionType !== 'multiple') {
      return 1;
    }

    if (value === null || value === undefined || value === '') {
      return null;
    }

    const normalized = Number(value);
    if (!Number.isFinite(normalized) || normalized <= 0) {
      return null;
    }

    return Math.floor(normalized);
  }

  static normalizeScoringMode(selectionType, value) {
    if (selectionType !== 'multiple') {
      return 'all_or_nothing';
    }

    if (value === 'per_option') return 'per_option';
    if (value === 'custom_distribution') return 'custom_distribution';
    return 'all_or_nothing';
  }

  static toBoolean(value) {
    if (typeof value === 'string') {
      return value.toLowerCase() === 'true';
    }

    return Boolean(value);
  }

  static parseRules(rules) {
    if (!rules) return {};

    if (typeof rules === 'object') {
      return rules;
    }

    try {
      return JSON.parse(rules);
    } catch {
      return {};
    }
  }

  static normalizeRules(rules) {
    if (rules === undefined || rules === null) {
      return null;
    }

    if (typeof rules === 'string') {
      const parsedRules = this.parseRules(rules);
      const quizMode = parsedRules.quizMode === 'individual' ? 'individual' : 'live';
      return JSON.stringify({
        visibility: parsedRules.visibility === 'private' ? 'private' : 'public',
        passwordEnabled:
          parsedRules.visibility === 'private'
            ? this.toBoolean(parsedRules.passwordEnabled)
            : false,
        quizMode
      });
    }

    const visibility = rules.visibility === 'private' ? 'private' : 'public';
    const quizMode = rules.quizMode === 'individual' ? 'individual' : 'live';
    return JSON.stringify({
      visibility,
      passwordEnabled: visibility === 'private' ? this.toBoolean(rules.passwordEnabled) : false,
      quizMode
    });
  }

  /**
   * Create a new quiz
   */
  static async createQuiz(data, organizerId) {
    const quiz = await prisma.quiz.create({
      data: {
        title: data.title,
        description: data.description || null,
        timeLimitPerQuestion: data.timeLimitPerQuestion || 30,
        organizerId,
        category: data.category || null,
        rules: this.normalizeRules(data.rules),
        isPublished: data.isPublished || false
      }
    });

    return quiz;
  }

  static async restoreQuizFromSession(sessionId, organizerId) {
    const sourceSession = await prisma.quizSession.findUnique({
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
        }
      }
    });

    if (!sourceSession) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    if (sourceSession.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    const sourceQuiz = sourceSession.quiz;

    const restoredQuiz = await prisma.$transaction(async (tx) => {
      const createdQuiz = await tx.quiz.create({
        data: {
          title: sourceQuiz.title,
          description: sourceQuiz.description,
          category: sourceQuiz.category,
          timeLimitPerQuestion: sourceQuiz.timeLimitPerQuestion || 30,
          rules: sourceQuiz.rules,
          isPublished: false,
          organizerId
        }
      });

      for (const sourceQuestion of sourceQuiz.questions || []) {
        const normalizedSelectionType = QuizService.normalizeSelectionType(sourceQuestion.selectionType);
        const createdQuestion = await tx.question.create({
          data: {
            quizId: createdQuiz.id,
            questionText: sourceQuestion.questionText,
            type: sourceQuestion.type || 'text',
            selectionType: normalizedSelectionType,
            scoringMode: QuizService.normalizeScoringMode(
              normalizedSelectionType,
              sourceQuestion.scoringMode
            ),
            maxSelections: QuizService.normalizeMaxSelections(
              normalizedSelectionType,
              sourceQuestion.maxSelections
            ),
            imageUrl: sourceQuestion.imageUrl,
            points: sourceQuestion.points || 10,
            orderNum: sourceQuestion.orderNum,
            timeLimit: sourceQuestion.timeLimit
          }
        });

        const options = sourceQuestion.answerOptions || [];
        if (options.length > 0) {
          await tx.answerOption.createMany({
            data: options.map((option) => ({
              questionId: createdQuestion.id,
              optionText: option.optionText,
              isCorrect: Boolean(option.isCorrect),
              points: Number(option.points || 0),
              orderNum: option.orderNum
            }))
          });
        }
      }

      return createdQuiz;
    });

    return restoredQuiz;
  }

  /**
   * Get published quizzes (for participants)
   */
  static async getPublishedQuizzes() {
    const quizzes = await prisma.quiz.findMany({
      where: { isPublished: true },
      include: {
        questions: { select: { id: true } },
        organizer: { select: { id: true, name: true } },
        quizSessions: {
          where: {
            status: {
              in: ['waiting', 'active']
            }
          },
          select: {
            id: true,
            roomCode: true,
            status: true,
            mode: true
          },
          orderBy: { createdAt: 'desc' },
          take: 1
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    return quizzes
      .map((quiz) => {
        const rules = this.parseRules(quiz.rules);
        const visibility = rules.visibility === 'private' ? 'private' : 'public';
        return {
          ...quiz,
          visibility,
          activeSession: quiz.quizSessions?.[0] || null
        };
      })
      .filter((quiz) => quiz.visibility === 'public');
  }

  /**
   * Get all quizzes for an organizer
   */
  static async getOrganizerQuizzes(organizerId) {
    return await prisma.quiz.findMany({
      where: { organizerId },
      include: {
        questions: { select: { id: true } },
        quizSessions: { 
          select: { id: true, roomCode: true, status: true, mode: true },
          take: 1,
          orderBy: { createdAt: 'desc' }
        },
        _count: {
          select: {
            quizSessions: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  /**
   * Get quiz by ID
   */
  static async getQuizById(quizId) {
    const quiz = await prisma.quiz.findUnique({
      where: { id: quizId },
      include: {
        questions: {
          include: {
            answerOptions: {
              orderBy: { orderNum: 'asc' }
            }
          },
          orderBy: { orderNum: 'asc' }
        },
        organizer: {
          select: {
            id: true,
            name: true
          }
        }
      }
    });

    if (!quiz) {
      const error = new Error('Quiz not found');
      error.statusCode = 404;
      throw error;
    }

    return quiz;
  }

  static async getPublicQuizById(quizId) {
    const quiz = await prisma.quiz.findUnique({
      where: { id: quizId },
      include: {
        quizSessions: {
          select: {
            id: true,
            roomCode: true,
            status: true,
            mode: true,
            createdAt: true
          },
          orderBy: { createdAt: 'desc' },
          take: 1
        },
        questions: {
          include: {
            answerOptions: {
              orderBy: { orderNum: 'asc' }
            }
          },
          orderBy: { orderNum: 'asc' }
        },
        organizer: {
          select: {
            id: true,
            name: true
          }
        }
      }
    });

    if (!quiz) {
      const error = new Error('Quiz not found');
      error.statusCode = 404;
      throw error;
    }

    const rules = this.parseRules(quiz.rules);
    const visibility = rules.visibility === 'private' ? 'private' : 'public';

    if (!quiz.isPublished || visibility !== 'public') {
      const error = new Error('Quiz is not public');
      error.statusCode = 403;
      throw error;
    }

    const sessions = Array.isArray(quiz.quizSessions) ? quiz.quizSessions : [];
    const latestSession = sessions[0] || null;
    const activeSession = sessions.find(
      (session) => session.status === 'waiting' || session.status === 'active'
    ) || null;
    const canViewQuestions = latestSession?.status === 'finished';

    return {
      ...quiz,
      rules,
      visibility,
      activeSession,
      canViewQuestions,
      questions: !canViewQuestions
        ? []
        : (quiz.questions || []).map((question) => ({
        selectionType: QuizService.normalizeSelectionType(question.selectionType),
        scoringMode: QuizService.normalizeScoringMode(
          QuizService.normalizeSelectionType(question.selectionType),
          question.scoringMode
        ),
        id: question.id,
        questionText: question.questionText,
        type: question.type,
        maxSelections: QuizService.normalizeMaxSelections(
          QuizService.normalizeSelectionType(question.selectionType),
          question.maxSelections
        ),
        imageUrl: question.imageUrl,
        orderNum: question.orderNum,
        answerOptions: (question.answerOptions || []).map((option) => ({
          id: option.id,
          optionText: option.optionText,
          points: Number(option.points || 0),
          orderNum: option.orderNum
        }))
      }))
    };
  }

  /**
   * Update quiz
   */
  static async updateQuiz(quizId, data, organizerId) {
    await this.ensureQuizEditable(quizId, organizerId);
    const quiz = await this.getQuizById(quizId);

    if (quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    return await prisma.quiz.update({
      where: { id: quizId },
      data: {
        title: data.title || quiz.title,
        description: data.description !== undefined ? data.description : quiz.description,
        timeLimitPerQuestion: data.timeLimitPerQuestion || quiz.timeLimitPerQuestion,
        category: data.category || quiz.category,
        rules: data.rules !== undefined ? this.normalizeRules(data.rules) : quiz.rules,
        isPublished: data.isPublished !== undefined ? data.isPublished : quiz.isPublished
      }
    });
  }

  /**
   * Publish quiz
   */
  static async publishQuiz(quizId, organizerId) {
    const quiz = await this.getQuizById(quizId);

    if (quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    if (quiz.questions.length === 0) {
      const error = new Error('Cannot publish quiz without questions');
      error.statusCode = 400;
      throw error;
    }

    return await prisma.quiz.update({
      where: { id: quizId },
      data: { isPublished: true }
    });
  }

  /**
   * Unpublish quiz
   */
  static async unpublishQuiz(quizId, organizerId) {
    const quiz = await this.getQuizById(quizId);

    if (quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    const openSession = await prisma.quizSession.findFirst({
      where: {
        quizId,
        status: {
          in: ['waiting', 'active']
        }
      },
      select: { id: true }
    });

    if (openSession) {
      const error = new Error('Нельзя снять с публикации: сначала закройте активную комнату');
      error.statusCode = 409;
      throw error;
    }

    return await prisma.quiz.update({
      where: { id: quizId },
      data: { isPublished: false }
    });
  }

  /**
   * Add question to quiz
   */
  static async addQuestion(quizId, questionData, organizerId) {
    await this.ensureQuizEditable(quizId, organizerId);
    const quiz = await this.getQuizById(quizId);

    if (quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    // Get next order number
    const maxOrder = quiz.questions.length > 0
      ? Math.max(...quiz.questions.map(q => q.orderNum))
      : -1;

    const selectionType = this.normalizeSelectionType(questionData.selectionType);
    const maxSelections = this.normalizeMaxSelections(selectionType, questionData.maxSelections);
    const scoringMode = this.normalizeScoringMode(selectionType, questionData.scoringMode);

    const question = await prisma.question.create({
      data: {
        quizId,
        questionText: questionData.questionText,
        type: questionData.type,
        selectionType,
        scoringMode,
        maxSelections,
        imageUrl: questionData.imageUrl || null,
        points: questionData.points || 10,
        orderNum: questionData.orderNum ?? maxOrder + 1,
        timeLimit: questionData.timeLimit || null
      }
    });

    return question;
  }

  /**
   * Update a question
   */
  static async updateQuestion(questionId, data, quizId, organizerId) {
    await this.ensureQuizEditable(quizId, organizerId);
    const question = await prisma.question.findUnique({
      where: { id: questionId },
      include: { quiz: true }
    });

    if (!question) {
      const error = new Error('Question not found');
      error.statusCode = 404;
      throw error;
    }

    if (question.quizId !== quizId) {
      const error = new Error('Question does not belong to this quiz');
      error.statusCode = 400;
      throw error;
    }

    if (question.quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    const selectionType = this.normalizeSelectionType(data.selectionType ?? question.selectionType);
    const scoringMode = this.normalizeScoringMode(
      selectionType,
      data.scoringMode ?? question.scoringMode
    );
    const maxSelections = this.normalizeMaxSelections(
      selectionType,
      data.maxSelections !== undefined ? data.maxSelections : question.maxSelections
    );

    return await prisma.question.update({
      where: { id: questionId },
      data: {
        questionText: data.questionText || question.questionText,
        type: data.type || question.type,
        selectionType,
        scoringMode,
        maxSelections,
        imageUrl: data.imageUrl !== undefined ? data.imageUrl : question.imageUrl,
        points: data.points || question.points,
        orderNum: data.orderNum !== undefined ? data.orderNum : question.orderNum,
        timeLimit: data.timeLimit !== undefined ? data.timeLimit : question.timeLimit
      }
    });
  }

  /**
   * Delete a question
   */
  static async deleteQuestion(questionId, quizId, organizerId) {
    await this.ensureQuizEditable(quizId, organizerId);
    const question = await prisma.question.findUnique({
      where: { id: questionId },
      include: { quiz: true }
    });

    if (!question) {
      const error = new Error('Question not found');
      error.statusCode = 404;
      throw error;
    }

    if (question.quizId !== quizId) {
      const error = new Error('Question does not belong to this quiz');
      error.statusCode = 400;
      throw error;
    }

    if (question.quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    return await prisma.question.delete({
      where: { id: questionId }
    });
  }

  /**
   * Add answer options to question
   */
  static async addAnswerOption(questionId, optionData, organizerId) {
    const question = await prisma.question.findUnique({
      where: { id: questionId },
      include: { quiz: true }
    });

    if (!question) {
      const error = new Error('Question not found');
      error.statusCode = 404;
      throw error;
    }

    if (question.quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    await this.ensureQuizEditable(question.quizId, organizerId);

    const normalizedSelectionType = this.normalizeSelectionType(question.selectionType);
    const normalizedScoringMode = this.normalizeScoringMode(normalizedSelectionType, question.scoringMode);
    const nextPoints = normalizedSelectionType === 'multiple'
      ? (normalizedScoringMode === 'custom_distribution'
          ? (optionData.isCorrect ? Number(optionData.points || 0) : 0)
        : 0)
      : 0;

    return await prisma.answerOption.create({
      data: {
        questionId,
        optionText: optionData.optionText,
        isCorrect: optionData.isCorrect || false,
        points: nextPoints,
        orderNum: optionData.orderNum || 0
      }
    });
  }

  /**
   * Update answer option
   */
  static async updateAnswerOption(optionId, questionId, quizId, data, organizerId) {
    await this.ensureQuizEditable(quizId, organizerId);
    const option = await prisma.answerOption.findUnique({
      where: { id: optionId },
      include: {
        question: {
          include: { quiz: true }
        }
      }
    });

    if (!option) {
      const error = new Error('Answer option not found');
      error.statusCode = 404;
      throw error;
    }

    if (option.questionId !== questionId) {
      const error = new Error('Answer option does not belong to this question');
      error.statusCode = 400;
      throw error;
    }

    if (option.question.quizId !== quizId) {
      const error = new Error('Question does not belong to this quiz');
      error.statusCode = 400;
      throw error;
    }

    if (option.question.quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    const normalizedSelectionType = this.normalizeSelectionType(option.question.selectionType);
    const normalizedScoringMode = this.normalizeScoringMode(
      normalizedSelectionType,
      option.question.scoringMode
    );
    const nextIsCorrect = data.isCorrect !== undefined ? data.isCorrect : option.isCorrect;
    const rawPoints = data.points !== undefined ? Number(data.points) : option.points;
    const nextPoints = normalizedSelectionType === 'multiple'
      ? (normalizedScoringMode === 'custom_distribution'
          ? (nextIsCorrect ? rawPoints : 0)
          : 0)
      : 0;

    return await prisma.answerOption.update({
      where: { id: optionId },
      data: {
        optionText: data.optionText !== undefined ? data.optionText : option.optionText,
        isCorrect: nextIsCorrect,
        points: nextPoints,
        orderNum: data.orderNum !== undefined ? data.orderNum : option.orderNum
      }
    });
  }

  /**
   * Delete answer option
   */
  static async deleteAnswerOption(optionId, questionId, quizId, organizerId) {
    await this.ensureQuizEditable(quizId, organizerId);
    const option = await prisma.answerOption.findUnique({
      where: { id: optionId },
      include: {
        question: {
          include: { quiz: true }
        }
      }
    });

    if (!option) {
      const error = new Error('Answer option not found');
      error.statusCode = 404;
      throw error;
    }

    if (option.questionId !== questionId) {
      const error = new Error('Answer option does not belong to this question');
      error.statusCode = 400;
      throw error;
    }

    if (option.question.quizId !== quizId) {
      const error = new Error('Question does not belong to this quiz');
      error.statusCode = 400;
      throw error;
    }

    if (option.question.quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    return await prisma.answerOption.delete({
      where: { id: optionId }
    });
  }

  /**
   * Delete quiz
   */
  static async deleteQuiz(quizId, organizerId, socketService = null) {
    const quiz = await this.getQuizById(quizId);

    if (quiz.organizerId !== organizerId) {
      const error = new Error('Unauthorized');
      error.statusCode = 403;
      throw error;
    }

    const openSessions = await prisma.quizSession.findMany({
      where: {
        quizId,
        organizerId,
        status: {
          in: ['waiting', 'active']
        }
      },
      select: {
        id: true
      }
    });

    for (const session of openSessions) {
      timerManager.clearQuestionTimer(session.id);

      if (socketService) {
        await socketService.broadcastSessionAborted(
          session.id,
          'Комната закрыта: квиз удалён организатором'
        );
      }

      await RoomService.abortSession(session.id, organizerId);
    }

    return await prisma.quiz.delete({
      where: { id: quizId }
    });
  }
}

export default QuizService;
