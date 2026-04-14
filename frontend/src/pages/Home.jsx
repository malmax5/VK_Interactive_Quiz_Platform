import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { getPublicPlatformStatsRequest } from '../api/users';

const isValidRoomCode = (value) => /^[A-Z0-9]{6}$/.test(String(value || '').trim().toUpperCase());

const normalizePopularQuiz = (quiz) => {
  const activeRoomCode = String(quiz?.activeRoomCode || '').trim().toUpperCase();
  if (!isValidRoomCode(activeRoomCode)) return null;

  const category = String(quiz?.category || '').trim() || 'Не указана';

  return {
    ...quiz,
    activeRoomCode,
    category
  };
};

function Home() {
  const [roomCode, setRoomCode] = useState('');
  const [stats, setStats] = useState({
    onlineUsers: 0,
    activeUsers: 0,
    quizzesCreated: 0,
    testsCompleted: 0,
    averageResult: 0,
    popularIndividualQuizzes: []
  });
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState(false);
  const navigate = useNavigate();

  const displayStat = (value) => {
    if (statsLoading) return '...';
    if (statsError) return '—';
    return value;
  };

  useEffect(() => {
    getPublicPlatformStatsRequest()
      .then((data) => {
        setStats({
            onlineUsers: Number(data?.onlineUsers || 0),
          activeUsers: Number(data?.activeUsers || 0),
          quizzesCreated: Number(data?.quizzesCreated || 0),
          testsCompleted: Number(data?.testsCompleted || 0),
          averageResult: Number(data?.averageResult || 0),
          popularIndividualQuizzes: Array.isArray(data?.popularIndividualQuizzes)
            ? data.popularIndividualQuizzes
              .map(normalizePopularQuiz)
              .filter(Boolean)
            : []
        });
        setStatsError(false);
      })
      .catch(() => {
        setStatsError(true);
      })
      .finally(() => {
        setStatsLoading(false);
      });
  }, []);

  const handleJoin = (e) => {
    e.preventDefault();
    if (!roomCode.trim()) return;
    navigate(`/join?code=${roomCode.trim().toUpperCase()}`);
  };

  return (
    <div className="home-page stack-lg">
      <section className="home-hero-shell">
        <div className="home-hero-grid">
          <div className="home-hero-main home-reveal">
            <div className="hero-badge home-hero-badge">MVP realtime-платформа для викторин</div>
            <h1>Быстрые викторины в эфире.</h1>
            <p className="home-hero-subtitle">
              Создавайте сессии, запускайте квизы и следите за результатами в реальном времени.
              Весь путь участника умещается в один экран.
            </p>

            <div className="home-feature-pills">
              <span className="home-feature-pill">Мгновенный вход по коду комнаты</span>
              <span className="home-feature-pill">Лайв-лидерборд</span>
              <span className="home-feature-pill">Индивидуальный режим 24/7</span>
              <span className="home-feature-pill">Понятная статистика</span>
            </div>

            <form className="join-inline home-join-inline" onSubmit={handleJoin}>
              <input
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value)}
                placeholder="Введите код комнаты"
                maxLength={6}
              />
              <button className="btn" type="submit">
                Войти в комнату
              </button>
            </form>

            <div className="cta-row home-cta-row">
              <Link className="btn" to="/register">
                Начать бесплатно
              </Link>
              <Link className="btn ghost" to="/dashboard">
                Перейти в кабинет
              </Link>
            </div>
          </div>

          <aside className="home-hero-side home-reveal">
            <article className="home-live-card">
              <p className="home-live-title">Сейчас на платформе</p>
              <div className="home-live-metric">
                  <strong>{displayStat(stats.onlineUsers)}</strong>
                <span>участников онлайн</span>
              </div>
              <div className="home-live-list">
                <div>
                    <span>Активные за месяц</span>
                    <strong>{displayStat(stats.activeUsers)}</strong>
                  </div>
                  <div>
                  <span>Запущено квизов</span>
                  <strong>{displayStat(stats.quizzesCreated)}</strong>
                </div>
                <div>
                  <span>Пройдено тестов</span>
                  <strong>{displayStat(stats.testsCompleted)}</strong>
                </div>
                <div>
                  <span>Средний результат</span>
                  <strong>{displayStat(stats.averageResult)}</strong>
                </div>
              </div>
            </article>
          </aside>
        </div>

        <div className="home-stats-grid home-reveal">
          <article className="home-stat-card">
            <span className="home-stat-label">Активные пользователи</span>
            <strong className="home-stat-value">{displayStat(stats.activeUsers)}</strong>
          </article>
          <article className="home-stat-card">
            <span className="home-stat-label">Квизов создано</span>
            <strong className="home-stat-value">{displayStat(stats.quizzesCreated)}</strong>
          </article>
          <article className="home-stat-card">
            <span className="home-stat-label">Пройдено тестов</span>
            <strong className="home-stat-value">{displayStat(stats.testsCompleted)}</strong>
          </article>
          <article className="home-stat-card">
            <span className="home-stat-label">Средний результат</span>
            <strong className="home-stat-value">{displayStat(stats.averageResult)}</strong>
          </article>
        </div>

        {statsError ? (
          <p className="muted">Не удалось загрузить статистику платформы. Проверьте подключение к backend.</p>
        ) : null}
      </section>

      <section className="card home-popular-window home-reveal">
        <div className="row-between">
          <h3>Популярные квизы</h3>
          <span className="muted">Топ-5 индивидуальных, доступных сейчас</span>
        </div>

        {statsLoading ? <p className="muted">Загружаем популярные квизы...</p> : null}
        {!statsLoading && (stats.popularIndividualQuizzes || []).length === 0 ? (
          <p className="muted">Сейчас нет индивидуальных квизов с активной комнатой.</p>
        ) : null}

        <div className="stack">
          {(stats.popularIndividualQuizzes || []).map((quiz, index) => (
            <article
              key={quiz.id}
              className="home-popular-row home-reveal"
              style={{ animationDelay: `${90 + index * 70}ms` }}
            >
              <div className="history-main">
                <div className="home-popular-title-row">
                  <strong>{quiz.title}</strong>
                  <span className="category-pill">{quiz.category}</span>
                </div>
                <span>{quiz.description || 'Без описания'}</span>
                <span className="muted">Организатор: {quiz.organizer?.name || 'Неизвестно'}</span>
              </div>
              <div className="home-popular-actions">
                <span className="home-popular-count">Прохождений: {quiz.completedCount || 0}</span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => navigate(`/join?code=${quiz.activeRoomCode}`)}
                >
                  Присоединиться
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

export default Home;
