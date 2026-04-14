import axios from 'axios';
import { API_URL } from '../utils/constants';

const VISITOR_ID_KEY = 'visitorId';

export const getOrCreateVisitorId = () => {
  const existing = localStorage.getItem(VISITOR_ID_KEY);
  if (existing) return existing;

  const generated = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `v-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  localStorage.setItem(VISITOR_ID_KEY, generated);
  return generated;
};

const api = axios.create({
  baseURL: API_URL,
  timeout: 15000
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  const visitorId = getOrCreateVisitorId();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  config.headers['X-Visitor-Id'] = visitorId;
  return config;
});

export default api;
