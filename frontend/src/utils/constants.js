export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
export const WS_URL = import.meta.env.VITE_WS_URL || 'http://localhost:5000/quiz';

export const USER_ROLES = {
  ORGANIZER: 'organizer',
  PARTICIPANT: 'participant'
};

export const SESSION_STATUS = {
  WAITING: 'waiting',
  ACTIVE: 'active',
  FINISHED: 'finished'
};

export const QUIZ_BASE_CATEGORIES = [
  'Общее',
  'Спорт',
  'Наука',
  'История',
  'География',
  'Искусство',
  'Кино и сериалы',
  'Музыка',
  'Литература',
  'Технологии',
  'Игры',
  'Другое'
];
