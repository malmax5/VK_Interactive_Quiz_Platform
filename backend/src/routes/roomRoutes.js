import express from 'express';
import RoomController from '../controllers/roomController.js';
import { authMiddleware, optionalAuthMiddleware, requireRole } from '../middlewares/authMiddleware.js';
import {
	createRoomSchema,
	validateRequest
} from '../middlewares/validation.js';

const router = express.Router();

router.get('/my-active', authMiddleware, RoomController.getMyCurrentParticipation);
router.get('/my-organizer-active', authMiddleware, RoomController.getMyOrganizerActiveSessions);

/**
 * @swagger
 * /api/rooms:
 *   post:
 *     summary: Create quiz session (organizers only)
 *     tags: [Rooms]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [quizId]
 *             properties:
 *               quizId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Session created
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/QuizSession'
 *       403:
 *         description: Forbidden - must be organizer
 */
router.post(
	'/',
	authMiddleware,
	requireRole(['organizer']),
	validateRequest(createRoomSchema),
	RoomController.createSession
);

/**
 * @swagger
 * /api/rooms/{roomCode}:
 *   get:
 *     summary: Get session by room code (public)
 *     tags: [Rooms]
 *     parameters:
 *       - name: roomCode
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Session info
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/QuizSession'
 *       404:
 *         description: Room not found
 */
router.get('/:roomCode', optionalAuthMiddleware, RoomController.getSessionByCode);

/**
 * @swagger
 * /api/rooms/{roomCode}/session:
 *   get:
 *     summary: Get session info for joining (public)
 *     tags: [Rooms]
 *     parameters:
 *       - name: roomCode
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Session details
 */
router.get('/:roomCode/session', optionalAuthMiddleware, RoomController.getSessionInfo);

/**
 * @swagger
 * /api/rooms/{roomCode}/join:
 *   post:
 *     summary: Join session by room code (public)
 *     tags: [Rooms]
 *     parameters:
 *       - name: roomCode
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
 *             required: [nickname]
 *             properties:
 *               nickname:
 *                 type: string
 *               userId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Joined successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 session:
 *                   $ref: '#/components/schemas/QuizSession'
 *                 participant:
 *                   $ref: '#/components/schemas/Participant'
 *       404:
 *         description: Room not found
 */
router.post('/:roomCode/join', RoomController.joinSession);

/**
 * @swagger
 * /api/rooms/session/{sessionId}:
 *   get:
 *     summary: Get session details
 *     tags: [Rooms]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: sessionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Session details
 */
router.get('/session/:sessionId', authMiddleware, RoomController.getSession);

/**
 * @swagger
 * /api/rooms/{sessionId}/join-by-id:
 *   post:
 *     summary: Join session by ID (authenticated)
 *     tags: [Rooms]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: sessionId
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
 *               nickname:
 *                 type: string
 *     responses:
 *       201:
 *         description: Joined successfully
 */
router.post('/:sessionId/join-by-id', authMiddleware, RoomController.joinSessionById);

/**
 * @swagger
 * /api/rooms/{sessionId}/leave:
 *   post:
 *     summary: Leave session
 *     tags: [Rooms]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: sessionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Left successfully
 */
router.post('/:sessionId/leave', authMiddleware, RoomController.leaveSession);
router.post('/:sessionId/quit', authMiddleware, RoomController.quitParticipation);

/**
 * @swagger
 * /api/rooms/{sessionId}/start:
 *   post:
 *     summary: Start quiz (organizers only)
 *     tags: [Rooms]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: sessionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Quiz started
 */
router.post('/:sessionId/start', authMiddleware, requireRole(['organizer']), RoomController.startSession);

/**
 * @swagger
 * /api/rooms/{sessionId}/finish:
 *   post:
 *     summary: End quiz (organizers only)
 *     tags: [Rooms]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: sessionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Quiz ended
 */
router.post('/:sessionId/finish', authMiddleware, requireRole(['organizer']), RoomController.endSession);
router.post('/:sessionId/abort', authMiddleware, requireRole(['organizer']), RoomController.abortSession);

/**
 * @swagger
 * /api/rooms/{sessionId}/participants:
 *   get:
 *     summary: Get session participants
 *     tags: [Rooms]
 *     parameters:
 *       - name: sessionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of participants
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/Participant'
 */
router.get('/:sessionId/participants', RoomController.getParticipants);

/**
 * @swagger
 * /api/rooms/{sessionId}/leaderboard:
 *   get:
 *     summary: Get session leaderboard
 *     tags: [Rooms]
 *     parameters:
 *       - name: sessionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Leaderboard
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Leaderboard'
 */
router.get('/:sessionId/leaderboard', RoomController.getLeaderboard);

/**
 * @swagger
 * /api/rooms/{sessionId}/questions/{questionId}/results:
 *   get:
 *     summary: Get question results
 *     tags: [Rooms]
 *     parameters:
 *       - name: sessionId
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
 *         description: Question results and statistics
 */
router.get('/:sessionId/questions/:questionId/results', RoomController.getQuestionResults);

/**
 * @swagger
 * /api/rooms/{sessionId}/results:
 *   get:
 *     summary: Get session final results
 *     tags: [Rooms]
 *     parameters:
 *       - name: sessionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Final results
 */
router.get('/:sessionId/results', RoomController.getSessionResults);

/**
 * Get detailed session review for organizer/participant
 */
router.get('/:sessionId/review', authMiddleware, RoomController.getSessionReview);

/**
 * @swagger
 * /api/rooms/{sessionId}/participants/{participantId}/answers/{questionId}:
 *   post:
 *     summary: Submit answer to question
 *     tags: [Rooms]
 *     parameters:
 *       - name: sessionId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *       - name: participantId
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
 *             type: object
 *             properties:
 *               selectedOptionIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Answer recorded
 */
router.post('/:sessionId/participants/:participantId/answers/:questionId', RoomController.submitAnswer);

export default router;
