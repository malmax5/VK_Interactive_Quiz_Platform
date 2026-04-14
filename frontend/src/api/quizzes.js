import api from './axios';

export const getQuizzesRequest = async () => {
  const { data } = await api.get('/quizzes');
  return data;
};

export const getQuizRequest = async (quizId) => {
  const { data } = await api.get(`/quizzes/${quizId}`);
  return data;
};

export const createQuizRequest = async (payload) => {
  const { data } = await api.post('/quizzes', payload);
  return data;
};

export const restoreQuizRequest = async (sessionId) => {
  const { data } = await api.post(`/quizzes/restore/${sessionId}`);
  return data;
};

export const updateQuizRequest = async (quizId, payload) => {
  const { data } = await api.put(`/quizzes/${quizId}`, payload);
  return data;
};

export const deleteQuizRequest = async (quizId) => {
  await api.delete(`/quizzes/${quizId}`);
};

export const publishQuizRequest = async (quizId) => {
  const { data } = await api.post(`/quizzes/${quizId}/publish`);
  return data;
};

export const unpublishQuizRequest = async (quizId) => {
  const { data } = await api.post(`/quizzes/${quizId}/unpublish`);
  return data;
};

export const addQuestionRequest = async (quizId, payload) => {
  const { data } = await api.post(`/quizzes/${quizId}/questions`, payload);
  return data;
};

export const updateQuestionRequest = async (quizId, questionId, payload) => {
  const { data } = await api.put(`/quizzes/${quizId}/questions/${questionId}`, payload);
  return data;
};

export const deleteQuestionRequest = async (quizId, questionId) => {
  await api.delete(`/quizzes/${quizId}/questions/${questionId}`);
};

export const addOptionRequest = async (quizId, questionId, payload) => {
  const { data } = await api.post(`/quizzes/${quizId}/questions/${questionId}/options`, payload);
  return data;
};

export const updateOptionRequest = async (quizId, questionId, optionId, payload) => {
  const { data } = await api.put(`/quizzes/${quizId}/questions/${questionId}/options/${optionId}`, payload);
  return data;
};

export const deleteOptionRequest = async (quizId, questionId, optionId) => {
  await api.delete(`/quizzes/${quizId}/questions/${questionId}/options/${optionId}`);
};

export const getPublicQuizRequest = async (quizId) => {
  const { data } = await api.get(`/quizzes/public/${quizId}`);
  return data;
};
