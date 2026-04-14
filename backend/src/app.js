import express from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import config from './config/env.js';
import swaggerSpecs from './config/swagger.js';
import errorMiddleware from './middlewares/errorMiddleware.js';
import authRoutes from './routes/authRoutes.js';
import quizRoutes from './routes/quizRoutes.js';
import roomRoutes from './routes/roomRoutes.js';
import userRoutes from './routes/userRoutes.js';
import { recordOnlineActivity } from './utils/onlineTracker.js';

const app = express();

// Middleware
app.use(cors({
  origin: config.corsOrigin,
  credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(recordOnlineActivity);

// Swagger documentation
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpecs, { 
  swaggerOptions: {
    url: '/api/swagger.json'
  }
}));

app.get('/api/swagger.json', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(swaggerSpecs);
});

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Public routes
app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);

// Protected routes (auth enforced in route definitions)
app.use('/api/quizzes', quizRoutes);
app.use('/api/users', userRoutes);

// Error middleware (must be last)
app.use(errorMiddleware);

export default app;
