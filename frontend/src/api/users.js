import api from './axios';

export const getUserStatsRequest = async () => {
  const { data } = await api.get('/users/stats');
  return data;
};

export const getPublicPlatformStatsRequest = async () => {
  const { data } = await api.get('/users/public-stats');
  return data;
};

export const getParticipantHistoryRequest = async () => {
  const { data } = await api.get('/users/history');
  return data;
};

export const getOrganizerHistoryRequest = async () => {
  const { data } = await api.get('/users/organizer-history');
  return data;
};

export const getProfileByIdRequest = async (userId) => {
  const { data } = await api.get(`/users/${userId}/profile`);
  return data;
};

export const getMyProfileRequest = async () => {
  const { data } = await api.get('/users/me/profile');
  return data;
};

export const updateMyProfileRequest = async (payload) => {
  const { data } = await api.put('/users/me/profile', payload);
  return data;
};

export const changeMyPasswordRequest = async (payload) => {
  const { data } = await api.put('/users/me/password', payload);
  return data;
};

export const searchRequest = async (query) => {
  const { data } = await api.get('/users/search', {
    params: { q: query }
  });
  return data;
};
