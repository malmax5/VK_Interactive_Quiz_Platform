import QuizService from '../services/quizService.js';
import { questionSchema, answerOptionSchema } from '../middlewares/validation.js';

export class QuizController {
  static async getPublicQuiz(req, res, next) {
    try {
      const { quizId } = req.params;
      const quiz = await QuizService.getPublicQuizById(quizId);
      res.status(200).json(quiz);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get all quizzes (published for participants, all for organizers)
   */
  static async getQuizzes(req, res, next) {
    try {
      const quizzes = req.userRole === 'organizer'
        ? await QuizService.getOrganizerQuizzes(req.userId)
        : await QuizService.getPublishedQuizzes();
      res.status(200).json(quizzes);
    } catch (error) {
      next(error);
    }
  }

  static async createQuiz(req, res, next) {
    try {
      const quiz = await QuizService.createQuiz(req.validatedBody, req.userId);
      res.status(201).json(quiz);
    } catch (error) {
      next(error);
    }
  }

  static async restoreQuiz(req, res, next) {
    try {
      const { sessionId } = req.params;
      const quiz = await QuizService.restoreQuizFromSession(sessionId, req.userId);
      res.status(201).json(quiz);
    } catch (error) {
      next(error);
    }
  }

  static async getQuiz(req, res, next) {
    try {
      const { quizId } = req.params;
      const quiz = await QuizService.getQuizById(quizId);
      res.status(200).json(quiz);
    } catch (error) {
      next(error);
    }
  }

  static async updateQuiz(req, res, next) {
    try {
      const { quizId } = req.params;
      const quiz = await QuizService.updateQuiz(quizId, req.body, req.userId);
      res.status(200).json(quiz);
    } catch (error) {
      next(error);
    }
  }

  static async publishQuiz(req, res, next) {
    try {
      const { quizId } = req.params;
      const quiz = await QuizService.publishQuiz(quizId, req.userId);
      res.status(200).json(quiz);
    } catch (error) {
      next(error);
    }
  }

  static async unpublishQuiz(req, res, next) {
    try {
      const { quizId } = req.params;
      const quiz = await QuizService.unpublishQuiz(quizId, req.userId);
      res.status(200).json(quiz);
    } catch (error) {
      next(error);
    }
  }

  static async deleteQuiz(req, res, next) {
    try {
      const { quizId } = req.params;
      await QuizService.deleteQuiz(quizId, req.userId, req.app.locals.socketService || null);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }

  static async addQuestion(req, res, next) {
    try {
      const { quizId } = req.params;
      const validatedQuestion = req.validatedBody || questionSchema.parse(req.body);
      const question = await QuizService.addQuestion(quizId, validatedQuestion, req.userId);
      res.status(201).json(question);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update an existing question
   */
  static async updateQuestion(req, res, next) {
    try {
      const { quizId, questionId } = req.params;
      const question = await QuizService.updateQuestion(questionId, req.body, quizId, req.userId);
      res.status(200).json(question);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Delete a question
   */
  static async deleteQuestion(req, res, next) {
    try {
      const { quizId, questionId } = req.params;
      await QuizService.deleteQuestion(questionId, quizId, req.userId);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }

  static async addAnswerOption(req, res, next) {
    try {
      const { questionId } = req.params;
      const validatedOption = req.validatedBody || answerOptionSchema.parse(req.body);
      const option = await QuizService.addAnswerOption(questionId, validatedOption, req.userId);
      res.status(201).json(option);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update answer option
   */
  static async updateAnswerOption(req, res, next) {
    try {
      const { quizId, questionId, optionId } = req.params;
      const option = await QuizService.updateAnswerOption(optionId, questionId, quizId, req.body, req.userId);
      res.status(200).json(option);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Delete answer option
   */
  static async deleteAnswerOption(req, res, next) {
    try {
      const { quizId, questionId, optionId } = req.params;
      await QuizService.deleteAnswerOption(optionId, questionId, quizId, req.userId);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
}

export default QuizController;
