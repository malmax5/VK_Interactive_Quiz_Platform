import prisma from '../config/db.js';
import { timerManager } from '../utils/timerManager.js';

export class ScoreService {
  static getQuestionMaxAwardPoints(question, scoringMode) {
    const selectionType = question.selectionType === 'multiple' ? 'multiple' : 'single';

    if (selectionType === 'multiple' && scoringMode === 'per_option') {
      const correctCount = (question.answerOptions || []).filter((option) => option.isCorrect).length;
      return Math.max(0, Number(question.points || 0)) * correctCount;
    }

    if (selectionType === 'multiple' && scoringMode === 'custom_distribution') {
      return (question.answerOptions || [])
        .filter((option) => option.isCorrect)
        .reduce((sum, option) => sum + Math.max(0, Number(option.points || 0)), 0);
    }

    return Math.max(0, Number(question.points || 10));
  }

  static async ensureUnansweredMarkedIncorrect(sessionId) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      select: {
        organizerId: true,
        quiz: {
          select: {
            questions: {
              select: {
                id: true
              }
            }
          }
        },
        participants: {
          select: {
            id: true,
            userId: true,
            nickname: true
          }
        }
      }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    const questions = session.quiz?.questions || [];
    if (!questions.length) return;

    const participants = (session.participants || []).filter((participant) => {
      if (participant.userId && participant.userId === session.organizerId) {
        return false;
      }

      return participant.nickname !== 'Host';
    });

    if (!participants.length) return;

    const participantIds = participants.map((item) => item.id);
    const existingAnswers = await prisma.answer.findMany({
      where: {
        sessionId,
        participantId: { in: participantIds }
      },
      select: {
        participantId: true,
        questionId: true
      }
    });

    const existingKeySet = new Set(
      existingAnswers.map((item) => `${item.participantId}:${item.questionId}`)
    );

    const recordsToCreate = [];
    for (const participant of participants) {
      for (const question of questions) {
        const key = `${participant.id}:${question.id}`;
        if (existingKeySet.has(key)) continue;

        recordsToCreate.push({
          sessionId,
          participantId: participant.id,
          questionId: question.id,
          selectedOptionIds: '[]',
          isCorrect: false,
          pointsEarned: 0,
          answeredAt: new Date()
        });
      }
    }

    if (!recordsToCreate.length) return;

    await prisma.$transaction(
      recordsToCreate.map((record) =>
        prisma.answer.create({
          data: record
        })
      )
    );
  }

  /**
   * Validate answer correctness
   * Checks:
   * 1. All selected options are valid for this question
   * 2. All correct options were selected
   * 3. No incorrect options were selected
   */
  static validateAnswerCorrectness(question, selectedOptionIds) {
    const validOptionIds = question.answerOptions.map(opt => opt.id);
    const selectedIds = Array.isArray(selectedOptionIds) ? selectedOptionIds : [selectedOptionIds];
    const uniqueSelectedIds = [...new Set(selectedIds)];

    // Verify all selected IDs are valid
    const allValid = uniqueSelectedIds.every(id => validOptionIds.includes(id));
    if (!allValid) {
      const error = new Error('Invalid option selected');
      error.statusCode = 400;
      throw error;
    }

    const selectionType = question.selectionType === 'multiple' ? 'multiple' : 'single';
    const scoringMode =
      question.scoringMode === 'per_option' || question.scoringMode === 'custom_distribution'
        ? question.scoringMode
        : 'all_or_nothing';
    const maxSelections = selectionType === 'multiple'
      ? (question.maxSelections && question.maxSelections > 0 ? question.maxSelections : null)
      : 1;

    if (selectionType === 'single' && uniqueSelectedIds.length !== 1) {
      const error = new Error('For single-choice question exactly one option must be selected');
      error.statusCode = 400;
      throw error;
    }

    if (selectionType === 'multiple' && maxSelections && uniqueSelectedIds.length > maxSelections) {
      const error = new Error(`You can select at most ${maxSelections} options`);
      error.statusCode = 400;
      throw error;
    }

    // Get correct options
    const correctOptions = question.answerOptions.filter(opt => opt.isCorrect);
    const correctOptionIds = correctOptions.map(opt => opt.id);

    // Check correctness: all correct options selected AND no wrong options selected
    const isCorrect =
      correctOptionIds.length > 0 &&
      correctOptionIds.length === uniqueSelectedIds.length &&
      correctOptionIds.every(id => uniqueSelectedIds.includes(id));

    const selectedCorrectOptions = question.answerOptions.filter(
      (opt) => opt.isCorrect && uniqueSelectedIds.includes(opt.id)
    );
    const selectedCorrectPoints = selectedCorrectOptions
      .reduce((sum, opt) => sum + Number(opt.points || 0), 0);

    const computedIsCorrect = scoringMode === 'all_or_nothing'
      ? isCorrect
      : selectedCorrectOptions.length > 0;

    return {
      isCorrect: computedIsCorrect,
      correctOptionIds,
      uniqueSelectedIds,
      selectedCorrectPoints,
      scoringMode
    };
  }

  /**
   * Calculate speed bonus based on remaining time
   * @param {number} remainingSeconds - Seconds remaining on question
   * @param {number} totalSeconds - Total time limit for question
   * @param {number} basePoints - Base points for correct answer
   * @returns {number} Speed bonus points (0 if no bonus enabled or answer too slow)
   */
  static calculateSpeedBonus(remainingSeconds, totalSeconds, basePoints) {
    // Speed bonus is 25% of base points for answers with >50% time remaining
    // Bonus decreases proportionally
    const timeRatio = remainingSeconds / totalSeconds;
    
    if (timeRatio <= 0) return 0; // No bonus if time expired
    if (timeRatio >= 0.5) return Math.floor(basePoints * 0.25); // Full bonus for fast answers
    
    // Proportional bonus between 0-25%
    return Math.floor(basePoints * (timeRatio / 2));
  }

  /**
   * Record an answer with validation
   * @param {object} data - { sessionId, participantId, questionId, selectedOptionIds }
   * @returns {object} Answer record with isCorrect and pointsEarned
   */
  static async recordAnswer(data) {
    const { sessionId, participantId, questionId, selectedOptionIds } = data;

    // Normalize selected option IDs to array
    const selectedIds = Array.isArray(selectedOptionIds) ? selectedOptionIds : [selectedOptionIds];

    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        mode: true,
        status: true,
        expiresAt: true
      }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    const isIndividualMode = session.mode === 'individual';
    if (isIndividualMode) {
      if (session.status === 'finished') {
        const error = new Error('Session has already finished');
        error.statusCode = 400;
        throw error;
      }

      if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) {
        const error = new Error('Срок действия комнаты истёк');
        error.statusCode = 410;
        throw error;
      }
    }

    // Check if answer is still within time limit
    if (!isIndividualMode && !timerManager.isAnswerOnTime(sessionId)) {
      const error = new Error('Time expired for this question');
      error.statusCode = 400;
      throw error;
    }

    // Verify the selected options are valid
    const question = await prisma.question.findUnique({
      where: { id: questionId },
      include: { answerOptions: true }
    });

    if (!question) {
      const error = new Error('Question not found');
      error.statusCode = 404;
      throw error;
    }

    // Validate answer correctness
    const {
      isCorrect,
      uniqueSelectedIds,
      selectedCorrectPoints,
      scoringMode
    } = this.validateAnswerCorrectness(question, selectedIds);

    // Calculate points
    let pointsEarned = 0;
    const selectionType = question.selectionType === 'multiple' ? 'multiple' : 'single';
    if (selectionType === 'multiple' && scoringMode === 'per_option') {
      const perCorrectPoints = Math.max(0, Number(question.points || 0));
      const selectedCorrectCount = question.answerOptions.filter(
        (opt) => opt.isCorrect && uniqueSelectedIds.includes(opt.id)
      ).length;
      pointsEarned = selectedCorrectCount * perCorrectPoints;
    } else if (selectionType === 'multiple' && scoringMode === 'custom_distribution') {
      pointsEarned = Math.max(0, selectedCorrectPoints);
    } else if (isCorrect) {
      pointsEarned = question.points || 10;
    }

    const maxAwardPoints = this.getQuestionMaxAwardPoints(question, scoringMode);
    pointsEarned = Math.max(0, Math.min(pointsEarned, maxAwardPoints));

    // Check for duplicate answer
    const existing = await prisma.answer.findUnique({
      where: {
        participantId_questionId_sessionId: {
          participantId,
          questionId,
          sessionId
        }
      }
    });

    if (existing) {
      const previousPoints = existing.pointsEarned || 0;
      const pointsDelta = pointsEarned - previousPoints;

      // Update existing answer
      const updatedAnswer = await prisma.answer.update({
        where: { id: existing.id },
        data: {
          selectedOptionIds: JSON.stringify(uniqueSelectedIds),
          isCorrect,
          pointsEarned,
          answeredAt: new Date()
        }
      });

      // Keep participant score in sync when answer changes
      if (pointsDelta !== 0) {
        await prisma.participant.update({
          where: { id: participantId },
          data: { score: { increment: pointsDelta } }
        });
      }

      return updatedAnswer;
    }

    // Create new answer
    const answer = await prisma.answer.create({
      data: {
        sessionId,
        participantId,
        questionId,
        selectedOptionIds: JSON.stringify(uniqueSelectedIds),
        isCorrect,
        pointsEarned,
        answeredAt: new Date()
      }
    });

    // Update participant score
    if (pointsEarned > 0) {
      await prisma.participant.update({
        where: { id: participantId },
        data: { score: { increment: pointsEarned } }
      });
    }

    return answer;
  }

  /**
   * Calculate score for a participant
   */
  static async calculateParticipantScore(sessionId, participantId) {
    const answers = await prisma.answer.findMany({
      where: { sessionId, participantId },
      select: { pointsEarned: true }
    });

    return answers.reduce((total, answer) => total + answer.pointsEarned, 0);
  }

  /**
   * Get leaderboard for a session
   */
  static async getLeaderboard(sessionId) {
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

    const participants = session.participants.filter((participant) => {
      if (participant.userId && participant.userId === session.organizerId) {
        return false;
      }

      return participant.nickname !== 'Host';
    });

    const answerCounts = await prisma.answer.groupBy({
      by: ['participantId'],
      where: { sessionId },
      _count: { id: true }
    });

    const answersByParticipantId = new Map(
      answerCounts.map((item) => [item.participantId, item._count.id])
    );

    return participants.map((p, index) => ({
      rank: index + 1,
      participantId: p.id,
      userId: p.userId,
      nickname: p.nickname,
      score: p.score,
      answeredCount: answersByParticipantId.get(p.id) || 0,
      joinedAt: p.joinedAt
    }));
  }

  /**
   * Create or update final results for session
   */
  static async createSessionResults(sessionId) {
    const participants = await prisma.participant.findMany({
      where: { sessionId },
      include: { user: true }
    });

    // Get leaderboard ranked
    const leaderboard = await this.getLeaderboard(sessionId);

    // Persist quiz results for authenticated participants
    const results = await Promise.all(
      leaderboard
        .filter(leader => participants.find(p => p.id === leader.participantId)?.userId)
        .map(leader => {
          const participant = participants.find(p => p.id === leader.participantId);

          return prisma.quizResult.upsert({
            where: {
              sessionId_participantId: {
                sessionId,
                participantId: leader.participantId
              }
            },
            create: {
              sessionId,
              participantId: leader.participantId,
              finalScore: leader.score,
              rank: leader.rank,
              userId: participant.userId
            },
            update: {
              finalScore: leader.score,
              rank: leader.rank,
              userId: participant.userId
            }
          });
        })
    );

    return results;
  }

  /**
   * Create or update final result for a single participant.
   * Used by individual sessions when participant finishes earlier than session closes.
   */
  static async createParticipantResult(sessionId, participantId) {
    const participant = await prisma.participant.findUnique({
      where: { id: participantId },
      select: {
        id: true,
        sessionId: true,
        userId: true
      }
    });

    if (!participant || participant.sessionId !== sessionId || !participant.userId) {
      return null;
    }

    const leaderboard = await this.getLeaderboard(sessionId);
    const leader = leaderboard.find((item) => item.participantId === participantId);
    if (!leader) {
      return null;
    }

    return prisma.quizResult.upsert({
      where: {
        sessionId_participantId: {
          sessionId,
          participantId
        }
      },
      create: {
        sessionId,
        participantId,
        finalScore: leader.score,
        rank: leader.rank,
        userId: participant.userId
      },
      update: {
        finalScore: leader.score,
        rank: leader.rank,
        userId: participant.userId
      }
    });
  }

  /**
   * Get question results
   */
  static async getQuestionResults(sessionId, questionId) {
    const answers = await prisma.answer.findMany({
      where: { sessionId, questionId },
      include: {
        question: {
          include: { answerOptions: true }
        }
      }
    });

    const question = answers[0]?.question;
    if (!question) {
      const error = new Error('Question not found');
      error.statusCode = 404;
      throw error;
    }

    const results = {
      questionId,
      totalAnswers: answers.length,
      correctAnswersCount: answers.filter(a => a.isCorrect).length,
      distribution: {} // Option ID -> count
    };

    // Count answers per option
    answers.forEach(answer => {
      // Parse JSON if it's a string (SQLite returns as string)
      const optionIds = typeof answer.selectedOptionIds === 'string' 
        ? JSON.parse(answer.selectedOptionIds)
        : answer.selectedOptionIds;
      
      optionIds.forEach(optionId => {
        results.distribution[optionId] = (results.distribution[optionId] || 0) + 1;
      });
    });

    // Add option details
    results.options = question.answerOptions.map(opt => ({
      id: opt.id,
      text: opt.optionText,
      isCorrect: opt.isCorrect,
      selectedCount: results.distribution[opt.id] || 0,
      percentage: results.totalAnswers > 0 
        ? Math.round(((results.distribution[opt.id] || 0) / results.totalAnswers) * 100)
        : 0
    }));

    return results;
  }

  /**
   * Get session final results
   */
  static async getSessionResults(sessionId) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      select: {
        organizerId: true
      }
    });

    if (!session) {
      const error = new Error('Session not found');
      error.statusCode = 404;
      throw error;
    }

    const results = await prisma.quizResult.findMany({
      where: { sessionId },
      include: {
        participant: {
          select: {
            id: true,
            nickname: true,
            userId: true,
            joinedAt: true
          }
        }
      },
      orderBy: { rank: 'asc' }
    });

    return results
      .filter((result) => {
        if (result.participant.userId && result.participant.userId === session.organizerId) {
          return false;
        }

        return result.participant.nickname !== 'Host';
      })
      .map(result => ({
        rank: result.rank,
        userId: result.participant.userId,
        participantName: result.participant.nickname,
        finalScore: result.finalScore,
        joinedAt: result.participant.joinedAt
      }));
  }
}

export default ScoreService;
