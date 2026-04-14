import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { searchRequest } from '../api/users';
import { getErrorMessage } from '../utils/helpers';

const ITEMS_PER_PAGE = 5;
const SEARCH_STATE_KEY = 'vk_quiz_search_state_v1';

function Search() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState({
    organizers: [],
    users: [],
    quizzes: [],
    individualQuizzes: []
  });
  const [activeTab, setActiveTab] = useState('');
  const [tabPages, setTabPages] = useState({
    organizers: 1,
    users: 1,
    quizzes: 1
  });
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SEARCH_STATE_KEY);
      if (!raw) return;

      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;

      setQuery(typeof parsed.query === 'string' ? parsed.query : '');
      setResults({
        organizers: Array.isArray(parsed.results?.organizers) ? parsed.results.organizers : [],
        users: Array.isArray(parsed.results?.users) ? parsed.results.users : [],
        quizzes: Array.isArray(parsed.results?.quizzes) ? parsed.results.quizzes : [],
        individualQuizzes: Array.isArray(parsed.results?.individualQuizzes)
          ? parsed.results.individualQuizzes
          : []
      });
      setActiveTab(typeof parsed.activeTab === 'string' ? parsed.activeTab : '');
      setTabPages({
        organizers: Number(parsed.tabPages?.organizers) > 0 ? Number(parsed.tabPages.organizers) : 1,
        users: Number(parsed.tabPages?.users) > 0 ? Number(parsed.tabPages.users) : 1,
        quizzes: Number(parsed.tabPages?.quizzes) > 0 ? Number(parsed.tabPages.quizzes) : 1,
        individualQuizzes:
          Number(parsed.tabPages?.individualQuizzes) > 0
            ? Number(parsed.tabPages.individualQuizzes)
            : 1
      });
      setHasSearched(Boolean(parsed.hasSearched));
    } catch {
      // Ignore corrupted persisted state.
    }
  }, []);

  useEffect(() => {
    const payload = {
      query,
      results,
      activeTab,
      tabPages,
      hasSearched
    };

    try {
      sessionStorage.setItem(SEARCH_STATE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage write errors.
    }
  }, [query, results, activeTab, tabPages, hasSearched]);

  const availableTabs = useMemo(() => {
    const tabs = [];
    if ((results.organizers || []).length > 0) {
      tabs.push({ key: 'organizers', label: 'Организаторы' });
    }
    if ((results.users || []).length > 0) {
      tabs.push({ key: 'users', label: 'Пользователи' });
    }
    if ((results.quizzes || []).length > 0) {
      tabs.push({ key: 'quizzes', label: 'Квизы' });
    }
    if ((results.individualQuizzes || []).length > 0) {
      tabs.push({ key: 'individualQuizzes', label: 'Индивидуальные' });
    }
    return tabs;
  }, [results.organizers, results.users, results.quizzes, results.individualQuizzes]);

  const activeList = useMemo(() => {
    if (!activeTab) return [];
    return results[activeTab] || [];
  }, [activeTab, results]);

  const totalPages = Math.max(1, Math.ceil(activeList.length / ITEMS_PER_PAGE));
  const currentPage = tabPages[activeTab] || 1;

  const pagedItems = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return activeList.slice(start, start + ITEMS_PER_PAGE);
  }, [activeList, currentPage]);

  const handleSearch = async (event) => {
    event.preventDefault();
    setHasSearched(true);

    const safeQuery = String(query || '').trim();
    if (!safeQuery) {
      setResults({ organizers: [], users: [], quizzes: [], individualQuizzes: [] });
      setActiveTab('');
      setTabPages({ organizers: 1, users: 1, quizzes: 1, individualQuizzes: 1 });
      return;
    }

    setLoading(true);
    try {
      const data = await searchRequest(safeQuery);
      const nextResults = {
        organizers: Array.isArray(data?.organizers) ? data.organizers : [],
        users: Array.isArray(data?.users) ? data.users : [],
        quizzes: Array.isArray(data?.quizzes) ? data.quizzes : [],
        individualQuizzes: Array.isArray(data?.individualQuizzes)
          ? data.individualQuizzes
          : []
      };

      setResults(nextResults);
      setTabPages({ organizers: 1, users: 1, quizzes: 1, individualQuizzes: 1 });

      if (nextResults.organizers.length > 0) {
        setActiveTab('organizers');
      } else if (nextResults.users.length > 0) {
        setActiveTab('users');
      } else if (nextResults.quizzes.length > 0) {
        setActiveTab('quizzes');
      } else if (nextResults.individualQuizzes.length > 0) {
        setActiveTab('individualQuizzes');
      } else {
        setActiveTab('');
      }
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const handleChangeTab = (nextTab) => {
    setActiveTab(nextTab);
    setTabPages((prev) => ({
      ...prev,
      [nextTab]: 1
    }));
  };

  const setPage = (nextPage) => {
    if (!activeTab) return;
    setTabPages((prev) => ({
      ...prev,
      [activeTab]: nextPage
    }));
  };

  const hasAnyResults = availableTabs.length > 0;
  const totalFound =
    (results.organizers || []).length
    + (results.users || []).length
    + (results.quizzes || []).length
    + (results.individualQuizzes || []).length;

  const renderPersonResults = () => (
    <div className="stack">
      {pagedItems.map((item) => (
        <article
          className="search-result-card clickable"
          key={item.id}
          role="button"
          tabIndex={0}
          onClick={() => navigate(`/profile/${item.id}`)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              navigate(`/profile/${item.id}`);
            }
          }}
        >
          <div className="search-result-main">
            <strong>{item.name}</strong>
            <span>{item.email}</span>
          </div>
          <span className="search-result-cta">Открыть профиль</span>
        </article>
      ))}
    </div>
  );

  const renderQuizResults = () => (
    <div className="stack">
      {pagedItems.map((item) => (
        <article
          className="search-result-card clickable"
          key={item.id}
          role="button"
          tabIndex={0}
          onClick={() => navigate(`/quizzes/${item.id}/public`)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              navigate(`/quizzes/${item.id}/public`);
            }
          }}
        >
          <div className="search-result-main">
            <div className="search-result-title-row">
              <strong>{item.title}</strong>
              {(item.category || '').trim() ? (
                <span className="category-pill">{item.category}</span>
              ) : null}
            </div>
            <span>{item.description || 'Без описания'}</span>
            {item.hasActiveRoom ? (
              <span className="search-room-ready">
                Комната активна{item.activeRoomCode ? `: ${item.activeRoomCode}` : ''}
              </span>
            ) : (
              <span>Созданной комнаты пока нет</span>
            )}
            {item.organizer?.id ? (
              <span>
                Организатор:{' '}
                <Link
                  to={`/profile/${item.organizer.id}`}
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  {item.organizer.name}
                </Link>
              </span>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );

  return (
    <div className="search-page stack-lg">
      <section className="search-hero card stack">
        <div className="search-hero-head">
          <div>
            <h2>Поиск по платформе</h2>
            <p className="muted">
              Найдите организаторов и пользователей по точному имени/email. Квизы ищутся по части названия.
            </p>
          </div>
          <div className="search-hero-summary">
            <span>Результатов</span>
            <strong>{hasSearched ? totalFound : 0}</strong>
          </div>
        </div>

        <form className="join-inline search-join-inline" onSubmit={handleSearch}>
          <input
            type="text"
            placeholder="Введите имя, email или название квиза"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={120}
          />
          <button className="btn" type="submit" disabled={loading}>
            {loading ? 'Ищем...' : 'Найти'}
          </button>
        </form>

        <div className="search-kpis">
          <article>
            <span>Организаторы</span>
            <strong>{(results.organizers || []).length}</strong>
          </article>
          <article>
            <span>Пользователи</span>
            <strong>{(results.users || []).length}</strong>
          </article>
          <article>
            <span>Квизы</span>
            <strong>{(results.quizzes || []).length}</strong>
          </article>
          <article>
            <span>Индивидуальные</span>
            <strong>{(results.individualQuizzes || []).length}</strong>
          </article>
        </div>
      </section>

      <section className="card stack search-results-shell">
        <div className="search-tabs" role="tablist" aria-label="Категории результатов поиска">
          {availableTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`search-tab ${activeTab === tab.key ? 'active' : ''}`}
              onClick={() => handleChangeTab(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {hasSearched && !loading && !hasAnyResults ? (
          <p>По вашему запросу ничего не найдено.</p>
        ) : null}

        {activeTab === 'organizers' ? renderPersonResults() : null}
        {activeTab === 'users' ? renderPersonResults() : null}
        {activeTab === 'quizzes' ? renderQuizResults() : null}
        {activeTab === 'individualQuizzes' ? renderQuizResults() : null}

        {activeTab && activeList.length > ITEMS_PER_PAGE ? (
          <div className="row-between">
            <button
              className="btn ghost"
              type="button"
              onClick={() => setPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
            >
              ←
            </button>
            <span className="muted">Страница {currentPage} из {totalPages}</span>
            <button
              className="btn ghost"
              type="button"
              onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
            >
              →
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}

export default Search;
