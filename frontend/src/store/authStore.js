import { create } from 'zustand';
import { getMeRequest, loginRequest, registerRequest } from '../api/auth';
import {
  getMyActiveParticipationRequest,
  getMyOrganizerActiveSessionsRequest
} from '../api/rooms';
import { useSocketStore } from './socketStore';

export const useAuthStore = create((set, get) => ({
  user: null,
  token: localStorage.getItem('token') || null,
  isLoading: false,

  hydrateParticipationState: async (userRole) => {
    try {
      if (userRole === 'organizer') {
        const sessions = await getMyOrganizerActiveSessionsRequest();
        useSocketStore.getState().setOrganizerActiveSessions(sessions);
        useSocketStore.getState().clearActiveParticipation();
      } else {
        const participation = await getMyActiveParticipationRequest();
        if (participation) {
          useSocketStore.getState().setActiveParticipation(participation);
        } else {
          useSocketStore.getState().clearActiveParticipation();
        }
        useSocketStore.getState().clearOrganizerActiveSessions();
      }
    } catch {
      // Ignore hydration errors to avoid blocking auth flow.
    }
  },

  login: async (payload) => {
    set({ isLoading: true });
    const data = await loginRequest(payload);
    localStorage.setItem('token', data.token);
    set({ user: data.user, token: data.token, isLoading: false });
    await get().hydrateParticipationState(data.user?.role);
    return data;
  },

  register: async (payload) => {
    set({ isLoading: true });
    const data = await registerRequest(payload);
    localStorage.setItem('token', data.token);
    set({ user: data.user, token: data.token, isLoading: false });
    await get().hydrateParticipationState(data.user?.role);
    return data;
  },

  fetchProfile: async () => {
    if (!get().token) return null;
    set({ isLoading: true });
    try {
      const user = await getMeRequest();
      set({ user, isLoading: false });
      await get().hydrateParticipationState(user?.role);
      return user;
    } catch (error) {
      localStorage.removeItem('token');
      set({ user: null, token: null, isLoading: false });
      useSocketStore.getState().clearActiveParticipation();
      useSocketStore.getState().clearOrganizerActiveSessions();
      return null;
    }
  },

  logout: () => {
    localStorage.removeItem('token');
    useSocketStore.getState().clearActiveParticipation();
    useSocketStore.getState().clearOrganizerActiveSessions();
    set({ user: null, token: null });
  }
}));
