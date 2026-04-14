import swaggerJsdoc from 'swagger-jsdoc';

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'VK Interactive Quiz Platform API',
      version: '1.0.0',
      description: 'Real-time interactive quiz platform with WebSocket support',
      contact: {
        name: 'API Support'
      }
    },
    servers: [
      {
        url: 'http://localhost:5000',
        description: 'Development Server'
      }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT Token from /api/auth/login'
        }
      },
      schemas: {
        User: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            email: { type: 'string', format: 'email' },
            name: { type: 'string' },
            role: { type: 'string', enum: ['participant', 'organizer'] },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' }
          }
        },
        Quiz: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            title: { type: 'string' },
            description: { type: 'string' },
            category: { type: 'string' },
            timeLimitPerQuestion: { type: 'integer' },
            isPublished: { type: 'boolean' },
            organizerId: { type: 'string', format: 'uuid' },
            createdAt: { type: 'string', format: 'date-time' }
          }
        },
        Question: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            quizId: { type: 'string', format: 'uuid' },
            questionText: { type: 'string' },
            type: { type: 'string', enum: ['text', 'image'] },
            imageUrl: { type: 'string' },
            points: { type: 'integer' },
            orderNum: { type: 'integer' },
            timeLimit: { type: 'integer' }
          }
        },
        AnswerOption: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            questionId: { type: 'string', format: 'uuid' },
            optionText: { type: 'string' },
            isCorrect: { type: 'boolean' },
            orderNum: { type: 'integer' }
          }
        },
        QuizSession: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            quizId: { type: 'string', format: 'uuid' },
            roomCode: { type: 'string' },
            status: { type: 'string', enum: ['waiting', 'active', 'finished'] },
            currentQuestionId: { type: 'string', format: 'uuid' },
            participantCount: { type: 'integer' },
            createdAt: { type: 'string', format: 'date-time' },
            startedAt: { type: 'string', format: 'date-time' },
            finishedAt: { type: 'string', format: 'date-time' }
          }
        },
        Participant: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            sessionId: { type: 'string', format: 'uuid' },
            nickname: { type: 'string' },
            score: { type: 'integer' },
            joinedAt: { type: 'string', format: 'date-time' }
          }
        },
        Leaderboard: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              rank: { type: 'integer' },
              nickname: { type: 'string' },
              score: { type: 'integer' }
            }
          }
        },
        Error: {
          type: 'object',
          properties: {
            error: { type: 'string' }
          }
        }
      }
    },
    security: []
  },
  apis: [
    './src/routes/authRoutes.js',
    './src/routes/quizRoutes.js',
    './src/routes/roomRoutes.js',
    './src/routes/userRoutes.js'
  ]
};

const specs = swaggerJsdoc(options);

export default specs;
