import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import PropTypes from 'prop-types';
import { useAuthStore } from '../../store/authStore';
import { useSocketStore } from '../../store/socketStore';
import { getMyActiveParticipationRequest, getRoomSessionInfoRequest } from '../../api/rooms';

function Layout({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const logout = useAuthStore((state) => state.logout);
  const activeParticipation = useSocketStore((state) => state.activeParticipation);
  const organizerActiveSessions = useSocketStore((state) => state.organizerActiveSessions);
  const setActiveParticipation = useSocketStore((state) => state.setActiveParticipation);
  const clearActiveParticipation = useSocketStore((state) => state.clearActiveParticipation);
  const updateOrganizerActiveSession = useSocketStore((state) => state.updateOrganizerActiveSession);
  const removeOrganizerActiveSession = useSocketStore((state) => state.removeOrganizerActiveSession);
  const clearOrganizerActiveSessions = useSocketStore((state) => state.clearOrganizerActiveSessions);
  const isAuthenticated = Boolean(token);

  const isLobbyOrPlayPage =
    location.pathname.startsWith('/lobby/') ||
    location.pathname.startsWith('/play/');

  const shouldShowActiveBanner =
    Boolean(isAuthenticated && user?.role === 'participant' && activeParticipation && !isLobbyOrPlayPage);
  const shouldShowOrganizerBanner =
    Boolean(
      isAuthenticated &&
      user?.role === 'organizer' &&
      !isLobbyOrPlayPage &&
      Array.isArray(organizerActiveSessions) &&
      organizerActiveSessions.length > 0
    );

  useEffect(() => {
    if (!activeParticipation?.roomCode || isLobbyOrPlayPage) return undefined;

    let cancelled = false;

    const syncState = async () => {
      try {
        const myParticipation = await getMyActiveParticipationRequest();
        if (cancelled) return;

        if (!myParticipation) {
          clearActiveParticipation();
          return;
        }

        const data = await getRoomSessionInfoRequest(activeParticipation.roomCode);
        if (cancelled) return;

        if (!data || data.status === 'finished') {
          clearActiveParticipation();
          return;
        }

        setActiveParticipation((current) => {
          if (!current) return current;
          return {
            ...current,
            participantId: myParticipation.participantId || current.participantId,
            roomCode: myParticipation.roomCode || data.roomCode || current.roomCode,
            sessionId: myParticipation.sessionId || data.id,
            status: myParticipation.status || data.status,
            mode: data.mode === 'individual' ? 'individual' : 'live',
            quizTitle: myParticipation.quizTitle || data.quiz?.title || current.quizTitle
          };
        });
      } catch {
        if (!cancelled) {
          clearActiveParticipation();
        }
      }
    };

    syncState();
    const intervalId = setInterval(syncState, 5000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [activeParticipation?.roomCode, isLobbyOrPlayPage, setActiveParticipation, clearActiveParticipation]);

  useEffect(() => {
    if (!Array.isArray(organizerActiveSessions) || organizerActiveSessions.length === 0 || isLobbyOrPlayPage) {
      return undefined;
    }

    let cancelled = false;

    const syncOrganizerSessions = async () => {
      const sessionsToCheck = [...organizerActiveSessions];

      await Promise.all(
        sessionsToCheck.map(async (item) => {
          try {
            const data = await getRoomSessionInfoRequest(item.roomCode);
            if (cancelled) return;

            if (!data || data.status === 'finished') {
              removeOrganizerActiveSession(item.roomCode);
              return;
            }

            updateOrganizerActiveSession(item.roomCode, {
              sessionId: data.id,
              status: data.status,
              quizTitle: data.quiz?.title || item.quizTitle
            });
          } catch {
            if (!cancelled) {
              removeOrganizerActiveSession(item.roomCode);
            }
          }
        })
      );
    };

    syncOrganizerSessions();
    const intervalId = setInterval(syncOrganizerSessions, 5000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [
    organizerActiveSessions,
    isLobbyOrPlayPage,
    updateOrganizerActiveSession,
    removeOrganizerActiveSession
  ]);

  const handleLogout = async () => {
    clearOrganizerActiveSessions();
    clearActiveParticipation();
    logout();
    navigate('/login');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/" className="brand">
          VK Quiz Live
        </Link>
        <nav className="nav-links">
          <Link to="/">Главная</Link>
          <Link to="/search">Поиск</Link>
          {isAuthenticated ? <Link to="/dashboard">Кабинет</Link> : null}
          {isAuthenticated && user?.id ? <Link to={`/profile/${user.id}`}>Профиль</Link> : null}
          <Link to="/join">Присоединиться</Link>
          {!isAuthenticated ? <Link to="/login">Вход</Link> : null}
          {!isAuthenticated ? <Link to="/register">Регистрация</Link> : null}
          {isAuthenticated ? (
            <button className="btn ghost" onClick={handleLogout}>
              Выйти
            </button>
          ) : null}
        </nav>
      </header>
      <main className="page-wrap">{children}</main>
      {shouldShowActiveBanner ? (
        <div className="card active-session-banner">
          <div className="row-between">
            <div className="history-main">
              <strong>
                {(activeParticipation.mode === 'individual' || activeParticipation.status === 'active')
                  ? 'Квиз уже идет'
                  : 'Вы сейчас находитесь в комнате квиза'}
              </strong>
              <span>
                {activeParticipation.quizTitle || 'Квиз'} | Комната: {activeParticipation.roomCode}
              </span>
            </div>
            <button
              className="btn"
              onClick={() =>
                navigate(
                  (activeParticipation.mode === 'individual' || activeParticipation.status === 'active')
                    ? `/play/${activeParticipation.roomCode}?sessionId=${activeParticipation.sessionId}${activeParticipation.mode === 'individual' ? '&mode=individual' : ''}`
                    : `/lobby/${activeParticipation.roomCode}?sessionId=${activeParticipation.sessionId}`
                )
              }
            >
              Вернуться
            </button>
          </div>
        </div>
      ) : null}
      {shouldShowOrganizerBanner ? (
        <div className="card active-session-banner organizer-session-banner">
          <div className="history-main">
            <strong>У вас есть активные квизы</strong>
            <span>Можно вернуться к любому из запущенных квизов</span>
          </div>
          <div className="row-actions">
            {organizerActiveSessions.map((item) => (
              <button
                key={item.roomCode}
                className="btn"
                onClick={() =>
                  navigate(
                    item.status === 'active'
                      ? `/play/${item.roomCode}?sessionId=${item.sessionId}&host=1`
                      : `/lobby/${item.roomCode}?sessionId=${item.sessionId}&host=1`
                  )
                }
              >
                {item.quizTitle || 'Квиз'} | {item.roomCode}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <footer className="footer">MVP интерактивной викторины VK</footer>
    </div>
  );
}

export default Layout;

Layout.propTypes = {
  children: PropTypes.node.isRequired
};