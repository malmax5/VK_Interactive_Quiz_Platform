// User roles
export const USER_ROLES = {
  ORGANIZER: 'organizer',
  PARTICIPANT: 'participant'
};

// Session statuses
export const SESSION_STATUS = {
  WAITING: 'waiting',
  ACTIVE: 'active',
  FINISHED: 'finished'
};

// Question types
export const QUESTION_TYPES = {
  TEXT: 'text',
  IMAGE: 'image'
};

// Socket events - Client to Server
export const SOCKET_EVENTS_CLIENT = {
  JOIN_SESSION: 'join_session',
  LEAVE_SESSION: 'leave_session',
  SUBMIT_ANSWER: 'submit_answer',
  DISPLAY_QUESTION: 'display_question',
  SHOW_RESULTS: 'show_results',
  UPDATE_LEADERBOARD: 'update_leaderboard',
  END_SESSION: 'end_session',
  TIME_TICK: 'time_tick',
  TIME_WARNING: 'time_warning'
};

// Socket events - Server to Client
export const SOCKET_EVENTS_SERVER = {
  PARTICIPANT_JOINED: 'participant_joined',
  PARTICIPANT_LEFT: 'participant_left',
  PARTICIPANT_DISCONNECTED: 'participant_disconnected',
  QUESTION_DISPLAYED: 'question_displayed',
  ANSWER_CONFIRMED: 'answer_confirmed',
  ANSWER_SUBMITTED: 'answer_submitted',
  QUESTION_RESULTS: 'question_results',
  LEADERBOARD_UPDATED: 'leaderboard_updated',
  SESSION_FINISHED: 'session_finished',
  TIME_UPDATE: 'time_update',
  TIME_WARNING: 'time_warning',
  TIME_EXPIRED: 'time_expired'
};

// Error codes
export const ERROR_CODES = {
  INVALID_TOKEN: 'INVALID_TOKEN',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  QUIZ_NOT_FOUND: 'QUIZ_NOT_FOUND',
  SESSION_NOT_FOUND: 'SESSION_NOT_FOUND',
  INVALID_SESSION_CODE: 'INVALID_SESSION_CODE',
  SESSION_ALREADY_ACTIVE: 'SESSION_ALREADY_ACTIVE',
  INSUFFICIENT_PERMISSIONS: 'INSUFFICIENT_PERMISSIONS',
  INVALID_OPTION_SELECTED: 'INVALID_OPTION_SELECTED',
  ANSWER_ALREADY_SUBMITTED: 'ANSWER_ALREADY_SUBMITTED'
};

// Default values
export const DEFAULTS = {
  TIME_PER_QUESTION: 30, // seconds
  POINTS_PER_QUESTION: 10,
  ROOM_CODE_LENGTH: 6
};

export default {
  USER_ROLES,
  SESSION_STATUS,
  QUESTION_TYPES,
  SOCKET_EVENTS_CLIENT,
  SOCKET_EVENTS_SERVER,
  ERROR_CODES,
  DEFAULTS
};
