# VK Interactive Quiz Platform

Интерактивная платформа для проведения квизов в реальном времени.
Проект состоит из двух приложений:

- `backend` - Express + Prisma + Socket.IO API
- `frontend` - React + Vite клиент

## Суть проекта

Платформа позволяет организатору:

- создавать и редактировать квизы;
- запускать live-сессии с комнатой и кодом подключения;
- проводить квиз в реальном времени с таймерами, автопереходами и таблицей лидеров;
- смотреть итоги и детальный разбор сессии.

Участник может:

- подключаться по коду комнаты;
- отвечать на вопросы (single/multi select);
- видеть прогресс, таймер и финальные результаты.

## Цели и задачи

- Реализовать стабильный real-time опыт через WebSocket.
- Поддержать разные режимы оценки и форматы вопросов.
- Дать организатору удобные инструменты запуска и анализа сессий.
- Сохранить историю участия и базовую социальную функциональность (поиск профилей, публичная статистика).

## Технологический стек

- Frontend: React 18, Vite, React Router, Zustand, Axios, Socket.IO Client.
- Backend: Express 5, Prisma, SQLite, Socket.IO, JWT, Zod.
- Документация API: Swagger (`/api-docs`).

## Быстрый запуск

### 1) Backend

```bash
cd backend
npm install
```

Создайте файл `.env` в папке `backend`:

```env
NODE_ENV=development
PORT=5000
DATABASE_URL="file:./dev.db"
JWT_SECRET="replace-with-strong-secret"
JWT_EXPIRY="7d"
BCRYPT_ROUNDS=10
CORS_ORIGIN="http://localhost:5173"
```

Примените миграции и запустите сервер:

```bash
npm run prisma:migrate
npm run dev
```

### 2) Frontend

```bash
cd frontend
npm install
```

(Опционально) создайте `.env` в папке `frontend`:

```env
VITE_API_URL="http://localhost:5000/api"
VITE_WS_URL="http://localhost:5000/quiz"
```

Запуск dev-сервера:

```bash
npm run dev
```

### 3) Открыть приложение

- Frontend: `http://localhost:5173`
- Backend health: `http://localhost:5000/health`
- Swagger: `http://localhost:5000/api-docs`

## Структура репозитория

```text
PRACTICA_VK/
├── backend/
│   ├── prisma/
│   └── src/
└── frontend/
    └── src/
```

## Дополнительно

Подробности по backend смотрите в `backend/README.md`, по frontend - в `frontend/README.md`.
