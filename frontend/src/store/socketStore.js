import { create } from 'zustand';

export const useSocketStore = create((set) => ({
  socket: null,
  connected: false,
  session: null,
  participantId: localStorage.getItem('participantId') || null,
  participants: [],
  leaderboard: [],
  activeQuestion: null,
  timeLeft: 0,
  quizFinishedPayload: null,
  activeParticipation: (() => {
    const raw = localStorage.getItem('activeParticipation');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  })(),
  organizerActiveSessions: (() => {
    const raw = localStorage.getItem('organizerActiveSessions');
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })(),

  setSocket: (socket) => set({ socket }),
  setConnected: (connected) => set({ connected }),
  setSession: (sessionOrUpdater) =>
    set((state) => ({
      session:
        typeof sessionOrUpdater === 'function'
          ? sessionOrUpdater(state.session)
          : sessionOrUpdater
    })),
  setParticipantId: (participantId) => {
    localStorage.setItem('participantId', participantId);
    set({ participantId });
  },
  clearParticipantId: () => {
    localStorage.removeItem('participantId');
    set({ participantId: null });
  },
  setParticipants: (participantsOrUpdater) =>
    set((state) => ({
      participants:
        typeof participantsOrUpdater === 'function'
          ? participantsOrUpdater(state.participants)
          : participantsOrUpdater
    })),
  setLeaderboard: (leaderboard) => set({ leaderboard }),
  setActiveQuestion: (activeQuestionOrUpdater) =>
    set((state) => ({
      activeQuestion:
        typeof activeQuestionOrUpdater === 'function'
          ? activeQuestionOrUpdater(state.activeQuestion)
          : activeQuestionOrUpdater
    })),
  setTimeLeft: (timeLeft) => set({ timeLeft }),
  setQuizFinishedPayload: (quizFinishedPayload) => set({ quizFinishedPayload }),
  setActiveParticipation: (payloadOrUpdater) => {
    set((state) => {
      const nextPayload =
        typeof payloadOrUpdater === 'function'
          ? payloadOrUpdater(state.activeParticipation)
          : payloadOrUpdater;

      if (!nextPayload) {
        localStorage.removeItem('activeParticipation');
        return { activeParticipation: null };
      }

      localStorage.setItem('activeParticipation', JSON.stringify(nextPayload));
      return { activeParticipation: nextPayload };
    });
  },
  clearActiveParticipation: () => {
    localStorage.removeItem('activeParticipation');
    set({ activeParticipation: null });
  },
  upsertOrganizerActiveSession: (sessionOrUpdater) => {
    set((state) => {
      const nextSession =
        typeof sessionOrUpdater === 'function'
          ? sessionOrUpdater(null)
          : sessionOrUpdater;

      if (!nextSession?.roomCode) {
        return { organizerActiveSessions: state.organizerActiveSessions };
      }

      const withoutCurrent = state.organizerActiveSessions.filter(
        (item) => item.roomCode !== nextSession.roomCode
      );

      const nextList = [nextSession, ...withoutCurrent].slice(0, 3);
      localStorage.setItem('organizerActiveSessions', JSON.stringify(nextList));

      return { organizerActiveSessions: nextList };
    });
  },
  updateOrganizerActiveSession: (roomCode, updates) => {
    set((state) => {
      const nextList = state.organizerActiveSessions.map((item) =>
        item.roomCode === roomCode ? { ...item, ...updates } : item
      );
      localStorage.setItem('organizerActiveSessions', JSON.stringify(nextList));
      return { organizerActiveSessions: nextList };
    });
  },
  removeOrganizerActiveSession: (roomCode) => {
    set((state) => {
      const nextList = state.organizerActiveSessions.filter((item) => item.roomCode !== roomCode);
      localStorage.setItem('organizerActiveSessions', JSON.stringify(nextList));
      return { organizerActiveSessions: nextList };
    });
  },
  clearOrganizerActiveSessions: () => {
    localStorage.removeItem('organizerActiveSessions');
    set({ organizerActiveSessions: [] });
  },
  setOrganizerActiveSessions: (sessions) => {
    const safeSessions = Array.isArray(sessions) ? sessions.slice(0, 3) : [];
    localStorage.setItem('organizerActiveSessions', JSON.stringify(safeSessions));
    set({ organizerActiveSessions: safeSessions });
  },
  resetRealtime: () =>
    set({
      session: null,
      participants: [],
      leaderboard: [],
      activeQuestion: null,
      timeLeft: 0,
      quizFinishedPayload: null
    })
}));
