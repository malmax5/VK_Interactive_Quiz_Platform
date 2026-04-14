import http from 'http';
import app from './app.js';
import config from './config/env.js';
import { initializeSocket } from './config/socket.js';
import SocketService from './services/socketService.js';
import RoomService from './services/roomService.js';
import { timerManager } from './utils/timerManager.js';

const server = http.createServer(app);
const io = initializeSocket(server);
const quizNamespace = io.of('/quiz');
const socketService = new SocketService(quizNamespace);

// Store socket service in app for access from routes if needed
app.locals.io = io;
io.app = app; // link back to let socket handlers find locals
app.locals.socketService = socketService;

const expirySweepIntervalId = setInterval(async () => {
  try {
    const expiredSessions = await RoomService.closeExpiredIndividualSessions();
    for (const session of expiredSessions) {
      await socketService.expireSessionIfNeeded(session);
    }
  } catch (error) {
    console.error('[Session Expiry Sweep] Error:', error);
  }
}, 5_000);

server.listen(config.port, () => {
  console.log(`
╔════════════════════════════════════════╗
║   VK Interactive Quiz Platform         ║
║   Server Running                        ║
╚════════════════════════════════════════╝

🚀 Server: http://localhost:${config.port}
📊 Health: http://localhost:${config.port}/health
🔐 Auth: POST http://localhost:${config.port}/api/auth/register
🔐 Auth: POST http://localhost:${config.port}/api/auth/login

Environment: ${config.nodeEnv}
Database: ${config.databaseUrl.substring(0, 30)}...

WebSocket enabled for real-time quiz updates
  `);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received. Shutting down gracefully...');
  clearInterval(expirySweepIntervalId);
  timerManager.clearAllTimers();
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

export default server;
