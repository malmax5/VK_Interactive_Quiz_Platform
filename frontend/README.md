# Frontend - VK Interactive Quiz Platform

Клиентская часть платформы интерактивных квизов на React + Vite.

## Что реализовано

- аутентификация и защищенные маршруты;
- личный кабинет и профиль пользователя;
- создание/редактирование квизов организатором;
- подключение в комнату по коду;
- лобби, проведение квиза в real-time, таймеры;
- экран итогов и страница разбора сессии;
- поиск пользователей и публичных квизов.

## Технологии

- React 18
- Vite 5
- React Router 6
- Zustand (state management)
- Axios (HTTP)
- Socket.IO Client (real-time)
- React Hot Toast

## Запуск

Требования:

- Node.js 18+
- npm

Установка:

```bash
npm install
```

Создайте `.env` в папке `frontend` (опционально):

```env
VITE_API_URL="http://localhost:5000/api"
VITE_WS_URL="http://localhost:5000/quiz"
```

Запуск dev-сервера:

```bash
npm run dev
```

Сборка production:

```bash
npm run build
npm run preview
```

## Маршруты приложения

- `/` - главная
- `/join` - подключение к комнате
- `/login`, `/register` - авторизация
- `/search` - поиск
- `/profile`, `/profile/:userId` - профиль
- `/dashboard` - панель пользователя
- `/quizzes/new` - создание квиза
- `/quizzes/:quizId/edit` - редактирование квиза
- `/quizzes/:quizId/public` - публичный просмотр квиза
- `/lobby/:roomCode` - лобби
- `/play/:roomCode` - проведение/прохождение квиза
- `/results/:roomCode` - итоги
- `/history/:sessionId` - разбор сессии

## Структура

```text
src/
├── api/          # Axios-клиенты и API функции
├── components/   # Общие компоненты (Layout, ProtectedRoute)
├── hooks/        # useAuth/useSocket/useQuizTimer
├── pages/        # Страницы приложения
├── store/        # Zustand stores
└── utils/        # Константы и хелперы
```

## Интеграция с backend

- HTTP базируется на `VITE_API_URL`.
- WebSocket подключается через `VITE_WS_URL`.
- Токен хранится в `localStorage` и автоматически добавляется в `Authorization` заголовок.
- Для трекинга онлайна используется `visitorId` + события присутствия.

## Полезно при разработке

- Если backend запущен локально, убедитесь, что CORS разрешает origin фронтенда.
- Для корректной real-time работы должны совпадать URL API и WS между `.env` frontend и backend.
