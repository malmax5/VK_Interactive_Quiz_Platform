import express from 'express';
import QuizController from '../controllers/quizController.js';
import { validateRequest, quizSchema, questionSchema, answerOptionSchema } from '../middlewares/validation.js';
import { requireRole, authMiddleware } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.get('/public/:quizId', QuizController.getPublicQuiz);

/**
 * @swagger
 * /api/quizzes:
 *   get:
 *     summary: Get all quizzes
 *     tags: [Quizzes]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of quizzes
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/Quiz'
 *       401:
 *         description: Unauthorized
 *   post:
 *     summary: Create new quiz (organizers only)
 *     tags: [Quizzes]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [title]
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               category:
 *                 type: string
 *               timeLimitPerQuestion:
 *                 type: integer
 *     responses:
 *       201:
 *         description: Quiz created
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Quiz'
 *       403:
 *         description: Forbidden - must be organizer
 */
router.get('/', authMiddleware, QuizController.getQuizzes);
router.post('/', authMiddleware, requireRole(['organizer']), validateRequest(quizSchema), QuizController.createQuiz);
router.post('/restore/:sessionId', authMiddleware, requireRole(['organizer']), QuizController.restoreQuiz);

/**
 * @swagger
 * /api/quizzes/{quizId}:
 *   get:
 *     summary: Get quiz by ID
 *     tags: [Quizzes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: quizId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Quiz details
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Quiz'
 *       404:
 *         description: Quiz not found
 *   put:
 *     summary: Update quiz (organizers only)
 *     tags: [Quizzes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: quizId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               timeLimitPerQuestion:
 *                 type: integer
 *     responses:
 *       200:
 *         description: Quiz updated
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Quiz not found
 *   delete:
 *     summary: Delete quiz (organizers only)
 *     tags: [Quizzes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: quizId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Quiz deleted
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Quiz not found
 */
router.get('/:quizId', authMiddleware, QuizController.getQuiz);
router.put('/:quizId', authMiddleware, requireRole(['organizer']), QuizController.updateQuiz);
router.delete('/:quizId', authMiddleware, requireRole(['organizer']), QuizController.deleteQuiz);

/**
 * @swagger
 * /api/quizzes/{quizId}/publish:
 *   post:
 *     summary: Publish quiz (organizers only)
 *     tags: [Quizzes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: quizId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Quiz published
 *       403:
 *         description: Forbidden
 */
router.post('/:quizId/publish', authMiddleware, requireRole(['organizer']), QuizController.publishQuiz);
router.post('/:quizId/unpublish', authMiddleware, requireRole(['organizer']), QuizController.unpublishQuiz);

/**
 * @swagger
 * /api/quizzes/{quizId}/questions:
 *   post:
 *     summary: Add question to quiz (organizers only)
 *     tags: [Questions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: quizId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [questionText, type]
 *             properties:
 *               questionText:
 *                 type: string
 *               type:
 *                 type: string
 *                 enum: [text, image]
 *               imageUrl:
 *                 type: string
 *               points:
 *                 type: integer
 *               orderNum:
 *                 type: integer
 *               answerOptions:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     optionText:
 *                       type: string
 *                     isCorrect:
 *                       type: boolean
 *     responses:
 *       201:
 *         description: Question added
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Question'
 *       403:
 *         description: Forbidden
 */
router.post('/:quizId/questions', authMiddleware, requireRole(['organizer']), validateRequest(questionSchema), QuizController.addQuestion);

/**
 * @swagger
 * /api/quizzes/{quizId}/questions/{questionId}:
 *   put:
 *     summary: Update question (organizers only)
 *     tags: [Questions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: quizId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *       - name: questionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               questionText:
 *                 type: string
 *               points:
 *                 type: integer
 *     responses:
 *       200:
 *         description: Question updated
 *       403:
 *         description: Forbidden
 *   delete:
 *     summary: Delete question (organizers only)
 *     tags: [Questions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: quizId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *       - name: questionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Question deleted
 *       403:
 *         description: Forbidden
 */
router.put('/:quizId/questions/:questionId', authMiddleware, requireRole(['organizer']), QuizController.updateQuestion);
router.delete('/:quizId/questions/:questionId', authMiddleware, requireRole(['organizer']), QuizController.deleteQuestion);

/**
 * @swagger
 * /api/quizzes/{quizId}/questions/{questionId}/options:
 *   post:
 *     summary: Add answer option to question (organizers only)
 *     tags: [Questions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: quizId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *       - name: questionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AnswerOption'
 *     responses:
 *       201:
 *         description: Answer option added
 *       403:
 *         description: Forbidden
 */
router.post('/:quizId/questions/:questionId/options', authMiddleware, requireRole(['organizer']), validateRequest(answerOptionSchema), QuizController.addAnswerOption);
router.put('/:quizId/questions/:questionId/options/:optionId', authMiddleware, requireRole(['organizer']), QuizController.updateAnswerOption);
router.delete('/:quizId/questions/:questionId/options/:optionId', authMiddleware, requireRole(['organizer']), QuizController.deleteAnswerOption);

export default router;
