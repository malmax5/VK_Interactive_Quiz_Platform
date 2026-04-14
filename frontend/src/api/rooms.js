import api from './axios';

export const createRoomRequest = async (quizId, options = {}) => {
  const mode = options?.mode === 'individual' ? 'individual' : 'live';
  const payload = { quizId, mode };
  if (options?.expiresAt) {
    payload.expiresAt = options.expiresAt;
  }
  const { data } = await api.post('/rooms', payload);
  return data;
};

export const startSessionRequest = async (sessionId) => {
  const { data } = await api.post(`/rooms/${sessionId}/start`);
  return data;
};

export const finishSessionRequest = async (sessionId) => {
  const { data } = await api.post(`/rooms/${sessionId}/finish`);
  return data;
};

export const abortSessionRequest = async (sessionId) => {
  const { data } = await api.post(`/rooms/${sessionId}/abort`);
  return data;
};

export const quitParticipationRequest = async (sessionId) => {
  const { data } = await api.post(`/rooms/${sessionId}/quit`);
  return data;
};

export const getRoomByCodeRequest = async (roomCode) => {
  const { data } = await api.get(`/rooms/${roomCode}`);
  return data;
};

export const getMyActiveParticipationRequest = async () => {
  const { data } = await api.get('/rooms/my-active');
  return data?.participation || null;
};

export const getMyOrganizerActiveSessionsRequest = async () => {
  const { data } = await api.get('/rooms/my-organizer-active');
  return Array.isArray(data?.sessions) ? data.sessions : [];
};

export const getRoomSessionInfoRequest = async (roomCode) => {
  const { data } = await api.get(`/rooms/${roomCode}/session`);
  return data;
};

export const joinRoomByCodeRequest = async (roomCode, payload) => {
  const { data } = await api.post(`/rooms/${roomCode}/join`, payload);
  return data;
};

export const getSessionRequest = async (sessionId) => {
  const { data } = await api.get(`/rooms/session/${sessionId}`);
  return data;
};

export const getParticipantsRequest = async (sessionId) => {
  const { data } = await api.get(`/rooms/${sessionId}/participants`);
  return data;
};

export const getLeaderboardRequest = async (sessionId) => {
  const { data } = await api.get(`/rooms/${sessionId}/leaderboard`);
  return data;
};

export const getSessionResultsRequest = async (sessionId) => {
  const { data } = await api.get(`/rooms/${sessionId}/results`);
  return data;
};

export const getSessionReviewRequest = async (sessionId) => {
  const { data } = await api.get(`/rooms/${sessionId}/review`);
  return data;
};

export const submitAnswerRequest = async (sessionId, participantId, questionId, selectedOptionIds) => {
  const { data } = await api.post(
    `/rooms/${sessionId}/participants/${participantId}/answers/${questionId}`,
    { selectedOptionIds }
  );
  return data;
};
