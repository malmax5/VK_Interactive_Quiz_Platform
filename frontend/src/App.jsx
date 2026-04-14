import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import Layout from './components/common/Layout';
import ProtectedRoute from './components/common/ProtectedRoute';
import Dashboard from './pages/Dashboard';
import Home from './pages/Home';
import JoinRoom from './pages/JoinRoom';
import Login from './pages/Login';
import QuizEditor from './pages/QuizEditor';
import QuizLobby from './pages/QuizLobby';
import QuizPlay from './pages/QuizPlay';
import QuizResults from './pages/QuizResults';
import Register from './pages/Register';
import SessionReview from './pages/SessionReview';
import Profile from './pages/Profile';
import PublicQuiz from './pages/PublicQuiz';
import Search from './pages/Search';
import { useAuthStore } from './store/authStore';
import api, { getOrCreateVisitorId } from './api/axios';
import { API_URL } from './utils/constants';

function App() {
  const token = useAuthStore((state) => state.token);
  const user = useAuthStore((state) => state.user);
  const fetchProfile = useAuthStore((state) => state.fetchProfile);

  useEffect(() => {
    if (token && !user) {
      fetchProfile();
    }
  }, [token, user, fetchProfile]);

  useEffect(() => {
    const visitorId = getOrCreateVisitorId();

    const ping = () => {
      api.post('/users/presence/ping').catch(() => {});
    };

    const sendLeave = () => {
      const url = `${API_URL}/users/presence/leave?visitorId=${encodeURIComponent(visitorId)}`;
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const body = new Blob([JSON.stringify({ visitorId })], { type: 'application/json' });
        navigator.sendBeacon(url, body);
        return;
      }

      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Visitor-Id': visitorId
        },
        body: JSON.stringify({ visitorId }),
        keepalive: true
      }).catch(() => {});
    };

    ping();
    const intervalId = setInterval(ping, 25_000);
    window.addEventListener('pagehide', sendLeave);
    window.addEventListener('beforeunload', sendLeave);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('pagehide', sendLeave);
      window.removeEventListener('beforeunload', sendLeave);
      sendLeave();
    };
  }, []);

  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/join" element={<JoinRoom />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/search" element={<Search />} />
          <Route path="/profile/:userId" element={<Profile />} />
          <Route
            path="/profile"
            element={
              <ProtectedRoute>
                <Profile />
              </ProtectedRoute>
            }
          />
          <Route path="/quizzes/:quizId/public" element={<PublicQuiz />} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/quizzes/new"
            element={
              <ProtectedRoute>
                <QuizEditor />
              </ProtectedRoute>
            }
          />
          <Route
            path="/quizzes/:quizId/edit"
            element={
              <ProtectedRoute>
                <QuizEditor />
              </ProtectedRoute>
            }
          />
          <Route path="/lobby/:roomCode" element={<QuizLobby />} />
          <Route path="/play/:roomCode" element={<QuizPlay />} />
          <Route path="/results/:roomCode" element={<QuizResults />} />
          <Route
            path="/history/:sessionId"
            element={
              <ProtectedRoute>
                <SessionReview />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
      <Toaster position="top-right" />
    </BrowserRouter>
  );
}

export default App;
