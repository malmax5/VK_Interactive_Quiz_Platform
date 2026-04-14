# Backend - VK Interactive Quiz Platform

Backend API для платформы интерактивных квизов.

- REST API на Express
- авторизация через JWT
- реальное время через Socket.IO
- Prisma ORM + SQLite

## Запуск

Требования:

- Node.js 18+
- npm

Установка зависимостей:

```bash
npm install
```

Создайте `.env` в папке `backend`:

```env
NODE_ENV=development
PORT=5000
DATABASE_URL="file:./dev.db"
JWT_SECRET="replace-with-strong-secret"
JWT_EXPIRY="7d"
BCRYPT_ROUNDS=10
CORS_ORIGIN="http://localhost:5173"
```

Применение миграций и запуск:

```bash
npm run prisma:migrate
npm run dev
```

Полезные команды:

```bash
npm run prisma:generate
npm run prisma:studio
npm run lint
```

## База данных

Используется Prisma со схемой в `prisma/schema.prisma`.

Ключевые сущности:

- `User` - пользователи (participant/organizer)
- `Quiz` - квизы
- `Question` и `AnswerOption` - вопросы и варианты ответов
- `QuizSession` - игровая сессия (комната)
- `Participant` - участники сессий
- `Answer` - ответы участников
- `QuizResult` - итоговые результаты

Текущий datasource:

- `provider = "sqlite"`
- `url = env("DATABASE_URL")`

## WebSocket (Socket.IO)

Сокеты поднимаются в namespace `/quiz`.

Основные входящие события:

- `join-room`
- `leave-room`
- `start-quiz`
- `submit-answer`
- `next-question`
- `end-quiz`

Основные исходящие события:

- `participant-joined`, `participant-left`
- `quiz-started`
- `question`, `question_displayed`
- `time-update`, `question-timeout`
- `leaderboard-update`
- `quiz-finished`, `session_finished`
- `quiz-aborted`, `session_aborted`

Сервер регулярно закрывает просроченные индивидуальные сессии и отправляет уведомления клиентам.

## REST API

Базовый префикс: `/api`

Документация Swagger:

- `GET /api/swagger.json`
- `GET /api-docs`

### Auth

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`

### Quizzes

- `GET /api/quizzes`
- `POST /api/quizzes`
- `POST /api/quizzes/restore/:sessionId`
- `GET /api/quizzes/public/:quizId`
- `GET /api/quizzes/:quizId`
- `PUT /api/quizzes/:quizId`
- `DELETE /api/quizzes/:quizId`
- `POST /api/quizzes/:quizId/publish`
- `POST /api/quizzes/:quizId/unpublish`
- `POST /api/quizzes/:quizId/questions`
- `PUT /api/quizzes/:quizId/questions/:questionId`
- `DELETE /api/quizzes/:quizId/questions/:questionId`
- `POST /api/quizzes/:quizId/questions/:questionId/options`
- `PUT /api/quizzes/:quizId/questions/:questionId/options/:optionId`
- `DELETE /api/quizzes/:quizId/questions/:questionId/options/:optionId`

### Rooms / Sessions

- `POST /api/rooms`
- `GET /api/rooms/my-active`
- `GET /api/rooms/my-organizer-active`
- `GET /api/rooms/:roomCode`
- `GET /api/rooms/:roomCode/session`
- `POST /api/rooms/:roomCode/join`
- `GET /api/rooms/session/:sessionId`
- `POST /api/rooms/:sessionId/join-by-id`
- `POST /api/rooms/:sessionId/leave`
- `POST /api/rooms/:sessionId/quit`
- `POST /api/rooms/:sessionId/start`
- `POST /api/rooms/:sessionId/finish`
- `POST /api/rooms/:sessionId/abort`
- `GET /api/rooms/:sessionId/participants`
- `GET /api/rooms/:sessionId/leaderboard`
- `GET /api/rooms/:sessionId/questions/:questionId/results`
- `GET /api/rooms/:sessionId/results`
- `GET /api/rooms/:sessionId/review`
- `POST /api/rooms/:sessionId/participants/:participantId/answers/:questionId`

### Users

- `GET /api/users/stats`
- `GET /api/users/public-stats`
- `POST /api/users/presence/ping`
- `POST /api/users/presence/leave`
- `GET /api/users/history`
- `GET /api/users/organizer-history`
- `PUT /api/users/profile`
- `GET /api/users/search`
- `GET /api/users/me/profile`
- `PUT /api/users/me/profile`
- `PUT /api/users/me/password`
- `GET /api/users/:userId/profile`

## Проверка доступности

- Health: `GET /health`
- Server base: `http://localhost:5000`
