import express from 'express';
import UserController from '../controllers/userController.js';
import { authMiddleware, optionalAuthMiddleware, requireRole } from '../middlewares/authMiddleware.js';

const router = express.Router();

/**
 * @swagger
 * /api/users/stats:
 *   get:
 *     summary: Get user statistics
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     description: Returns user statistics including total quizzes participated, correct answers, average score, and other metrics
 *     responses:
 *       200:
 *         description: User statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 totalQuizzesParticipated:
 *                   type: number
 *                 totalCorrectAnswers:
 *                   type: number
 *                 totalIncorrectAnswers:
 *                   type: number
 *                 averageScore:
 *                   type: number
 *                 bestScore:
 *                   type: number
 *                 totalPoints:
 *                   type: number
 *       401:
 *         description: Unauthorized
 */
router.get('/stats', authMiddleware, UserController.getUserStats);
router.get('/public-stats', UserController.getPublicPlatformStats);
router.post('/presence/ping', optionalAuthMiddleware, UserController.pingPresence);
router.post('/presence/leave', optionalAuthMiddleware, UserController.leavePresence);

/**
 * @swagger
 * /api/users/history:
 *   get:
 *     summary: Get participation history (participants only)
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     description: Returns list of quizzes that the participant has participated in
 *     responses:
 *       200:
 *         description: List of participation records
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   sessionId:
 *                     type: string
 *                   quizId:
 *                     type: string
 *                   quizTitle:
 *                     type: string
 *                   score:
 *                     type: number
 *                   answers:
 *                     type: number
 *                   participatedAt:
 *                     type: string
 *                     format: date-time
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - must be participant
 */
router.get('/history', authMiddleware, requireRole(['participant']), UserController.getParticipationHistory);

/**
 * @swagger
 * /api/users/organizer-history:
 *   get:
 *     summary: Get organizer session history (organizers only)
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     description: Returns list of quizzes created and sessions hosted by the organizer
 *     responses:
 *       200:
 *         description: List of organizer's quizzes and sessions
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   sessionId:
 *                     type: string
 *                   quizId:
 *                     type: string
 *                   quizTitle:
 *                     type: string
 *                   participantCount:
 *                     type: number
 *                   createdAt:
 *                     type: string
 *                     format: date-time
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - must be organizer
 */
router.get('/organizer-history', authMiddleware, requireRole(['organizer']), UserController.getOrganizerHistory);

/**
 * @swagger
 * /api/users/profile:
 *   put:
 *     summary: Update user profile
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     description: Update user profile information such as name and email
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: Profile updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/User'
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 *       409:
 *         description: Email already in use
 */
router.put('/profile', authMiddleware, UserController.updateProfile);
router.get('/search', optionalAuthMiddleware, UserController.search);

router.get('/me/profile', authMiddleware, UserController.getMyProfile);
router.put('/me/profile', authMiddleware, UserController.updateMyProfile);
router.put('/me/password', authMiddleware, UserController.changeMyPassword);
router.get('/:userId/profile', optionalAuthMiddleware, UserController.getProfileById);

export default router;
