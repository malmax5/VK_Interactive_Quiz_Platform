import { create } from 'zustand';
import { getQuizzesRequest } from '../api/quizzes';

export const useQuizStore = create((set) => ({
  quizzes: [],
  isLoading: false,

  loadQuizzes: async () => {
    set({ isLoading: true });
    const quizzes = await getQuizzesRequest();
    set({ quizzes, isLoading: false });
    return quizzes;
  }
}));
