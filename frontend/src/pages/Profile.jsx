import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  changeMyPasswordRequest,
  getMyProfileRequest,
  getProfileByIdRequest,
  updateMyProfileRequest
} from '../api/users';
import { useAuthStore } from '../store/authStore';
import { USER_ROLES } from '../utils/constants';
import { formatDateTime, getErrorMessage } from '../utils/helpers';

const ITEMS_PER_PAGE = 5;
const PROFILE_STATE_KEY_PREFIX = 'vk_quiz_profile_state_v1';

function getProfileStateKey(targetUserId) {
  return `${PROFILE_STATE_KEY_PREFIX}:${targetUserId || 'unknown'}`;
}

function maxOrOne(values) {
  const max = Math.max(...values, 0);
  return max > 0 ? max : 1;
}

function formatMonthLabel(value) {
  if (value === null || value === undefined || value === '') return 'Неизвестный период';

  const raw = String(value).trim();
  if (!raw) return 'Неизвестный период';
  if (raw.toLowerCase().includes('nan')) return 'Неизвестный период';

  let date = null;
  if (/^\d{4}-\d{2}$/.test(raw)) {
    date = new Date(`${raw}-01T00:00:00`);
  } else if (/^\d{4}-\d{1}$/.test(raw)) {
    const [year, month] = raw.split('-');
    date = new Date(`${year}-${month.padStart(2, '0')}-01T00:00:00`);
  } else {
    date = new Date(raw);
  }

  if (Number.isNaN(date.getTime())) return raw;

  return new Intl.DateTimeFormat('ru-RU', {
    month: 'long',
    year: 'numeric'
  }).format(date);
}

function Profile() {
  const { userId: routeUserId } = useParams();
  const authUser = useAuthStore((state) => state.user);
  const fetchProfile = useAuthStore((state) => state.fetchProfile);
  const targetUserId = routeUserId || authUser?.id;
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [changingPassword, setChangingPassword] = useState(false);
  const [publicPage, setPublicPage] = useState(1);
  const [privatePage, setPrivatePage] = useState(1);
  const [isStateHydrated, setIsStateHydrated] = useState(false);

  const isSelf = Boolean(data?.permissions?.isSelf);
  const profile = data?.profile;
  const stats = data?.stats || {};
  const publicData = data?.publicData || {};
  const privateData = data?.privateData || null;

  useEffect(() => {
    let cancelled = false;
    setIsStateHydrated(false);

    const loadProfile = async () => {
      if (!targetUserId) {
        setLoading(false);
        setIsStateHydrated(true);
        return;
      }

      const stateKey = getProfileStateKey(targetUserId);
      let hasCachedState = false;
      try {
        const raw = sessionStorage.getItem(stateKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            if (parsed.data && typeof parsed.data === 'object') {
              setData(parsed.data);
              setName(parsed.name || parsed.data?.profile?.name || '');
              hasCachedState = true;
            }

            if (Number(parsed.publicPage) > 0) {
              setPublicPage(Number(parsed.publicPage));
            } else {
              setPublicPage(1);
            }

            if (Number(parsed.privatePage) > 0) {
              setPrivatePage(Number(parsed.privatePage));
            } else {
              setPrivatePage(1);
            }
          }
        } else {
          setPublicPage(1);
          setPrivatePage(1);
        }
      } catch {
        setPublicPage(1);
        setPrivatePage(1);
      } finally {
        if (!cancelled) {
          setIsStateHydrated(true);
        }
      }

      setLoading(!hasCachedState);
      try {
        const response = routeUserId
          ? await getProfileByIdRequest(routeUserId)
          : await getMyProfileRequest();

        if (cancelled) return;
        setData(response);
        setName(response?.profile?.name || '');
      } catch (error) {
        if (!cancelled) {
          toast.error(getErrorMessage(error));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, [targetUserId, routeUserId]);

  useEffect(() => {
    if (!isStateHydrated || !targetUserId || !data) return;

    const payload = {
      data,
      name,
      publicPage,
      privatePage
    };

    try {
      sessionStorage.setItem(getProfileStateKey(targetUserId), JSON.stringify(payload));
    } catch {
      // Ignore storage write errors.
    }
  }, [isStateHydrated, targetUserId, data, name, publicPage, privatePage]);

  const monthlySeries = useMemo(() => {
    if (profile?.role === USER_ROLES.ORGANIZER) {
      return stats.monthlySessions || [];
    }

    return stats.monthlyActivity || [];
  }, [profile?.role, stats.monthlySessions, stats.monthlyActivity]);

  const publicItems = useMemo(() => {
    if (profile?.role === USER_ROLES.ORGANIZER) {
      return publicData.publicQuizzes || [];
    }

    return publicData.publicQuizzes || [];
  }, [profile?.role, publicData.publicQuizzes]);

  const privateItems = useMemo(() => {
    if (!isSelf || !privateData) return [];

    if (profile?.role === USER_ROLES.PARTICIPANT) {
      return privateData.privateQuizzes || [];
    }

    return privateData.privateQuizzes || [];
  }, [isSelf, privateData, profile?.role]);

  const totalPublicPages = Math.max(1, Math.ceil(publicItems.length / ITEMS_PER_PAGE));
  const totalPrivatePages = Math.max(1, Math.ceil(privateItems.length / ITEMS_PER_PAGE));

  const pagedPublicItems = useMemo(() => {
    const start = (publicPage - 1) * ITEMS_PER_PAGE;
    return publicItems.slice(start, start + ITEMS_PER_PAGE);
  }, [publicItems, publicPage]);

  const pagedPrivateItems = useMemo(() => {
    const start = (privatePage - 1) * ITEMS_PER_PAGE;
    return privateItems.slice(start, start + ITEMS_PER_PAGE);
  }, [privateItems, privatePage]);

  useEffect(() => {
    if (!isStateHydrated) return;
    setPublicPage((prev) => Math.min(prev, totalPublicPages));
  }, [totalPublicPages, isStateHydrated]);

  useEffect(() => {
    if (!isStateHydrated) return;
    setPrivatePage((prev) => Math.min(prev, totalPrivatePages));
  }, [totalPrivatePages, isStateHydrated]);

  const monthlyMax = maxOrOne(monthlySeries.map((item) => item.count));
  const roleLabel = profile?.role === USER_ROLES.ORGANIZER ? 'Организатор' : 'Участник';
  const profileInitials = String(profile?.name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';
  const statsCards = profile?.role === USER_ROLES.ORGANIZER
    ? [
        { label: 'Публичных квизов', value: stats.totalPublicQuizzes || 0 },
        { label: 'Проведено сессий', value: stats.totalSessions || 0 },
        { label: 'Завершено сессий', value: stats.finishedSessions || 0 },
        { label: 'Среднее участников/сессию', value: stats.avgParticipantsPerSession || 0 }
      ]
    : [
        { label: 'Всего прохождений', value: stats.totalParticipations || 0 },
        { label: 'Суммарный счет', value: stats.totalScore || 0 },
        { label: 'Средний счет', value: stats.averageScore || 0 },
        { label: 'Лучший счет', value: stats.bestScore || 0 }
      ];

  const handleOpenPublicQuiz = (quiz) => {
    if (!quiz) return;

    if (profile?.role === USER_ROLES.ORGANIZER && isSelf) {
      if (quiz.reviewSessionId) {
        navigate(`/history/${quiz.reviewSessionId}`);
        return;
      }

      toast.error('Для этого квиза еще нет сессии в истории');
      return;
    }

    if (quiz.reviewSessionId) {
      navigate(`/history/${quiz.reviewSessionId}`);
      return;
    }

    toast.error('Для этого квиза еще нет сессии в истории');
  };

  const handleOpenPrivateQuiz = (quiz) => {
    if (!quiz) return;

    if (profile?.role === USER_ROLES.ORGANIZER && isSelf) {
      if (quiz.reviewSessionId) {
        navigate(`/history/${quiz.reviewSessionId}`);
        return;
      }

      toast.error('Для этого квиза еще нет сессии в истории');
      return;
    }

    if (quiz.sessionId) {
      navigate(`/history/${quiz.sessionId}`);
      return;
    }

    toast.error('Недостаточно данных для открытия квиза');
  };

  const handleSaveName = async () => {
    if (!isSelf || !name.trim()) return;

    setSavingName(true);
    try {
      await updateMyProfileRequest({ name: name.trim() });
      await fetchProfile();
      const refreshed = await getMyProfileRequest();
      setData(refreshed);
      setName(refreshed?.profile?.name || '');
      toast.success('Имя обновлено');
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSavingName(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!isSelf) return;

    setChangingPassword(true);
    try {
      await changeMyPasswordRequest(passwordForm);
      setPasswordForm({
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
      });
      toast.success('Пароль обновлен');
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setChangingPassword(false);
    }
  };

  if (loading) {
    return (
      <section className="card">
        <h2>Загружаем профиль...</h2>
      </section>
    );
  }

  if (!profile) {
    return (
      <section className="card">
        <h2>Профиль не найден</h2>
      </section>
    );
  }

  return (
    <div className="profile-page stack-lg">
      <section className="card profile-hero">
        <div className="profile-hero-head">
          <div className="profile-identity">
            <div className="profile-avatar">{profileInitials}</div>
            <div className="profile-identity-main">
              <h2>{profile.name}</h2>
              <div className="profile-hero-meta">
                <span className="profile-role-pill">{roleLabel}</span>
                <span className="muted">Зарегистрирован: {formatDateTime(profile.createdAt)}</span>
              </div>
              {isSelf && profile.email ? <p>Email: {profile.email}</p> : null}
            </div>
          </div>
          <div className="profile-hero-side">
            <article>
              <span>Публичные записи</span>
              <strong>{publicItems.length}</strong>
            </article>
            {isSelf ? (
              <article>
                <span>Приватные записи</span>
                <strong>{privateItems.length}</strong>
              </article>
            ) : null}
          </div>
        </div>
      </section>

      <section className="card profile-section">
        <div className="row-between profile-section-headline">
          <h3>Статистика</h3>
          <span className="muted">Ключевые показатели профиля</span>
        </div>

        <div className="grid-two profile-stats-grid">
          {statsCards.map((item) => (
            <article key={item.label} className="profile-stat-card">
              <span>{item.label}</span>
              <strong>{item.value}</strong>
            </article>
          ))}
        </div>

        <div className="review-bars profile-monthly-wrap" style={{ marginTop: '0.7rem' }}>
          <p className="muted">
            {profile.role === USER_ROLES.ORGANIZER
              ? 'Количество проведенных квизов за месяц'
              : 'Количество пройденных квизов за месяц'}
          </p>
          {monthlySeries.length === 0 ? <p className="muted">Пока нет данных для графика.</p> : null}
          {monthlySeries.map((point, index) => {
            const monthValue = point?.month ?? point?.period ?? point?.date ?? point?.label ?? '';

            return (
            <div className="review-bar-row" key={`${monthValue || 'period'}-${index}`}>
              <span className="review-bar-label">{formatMonthLabel(monthValue)}</span>
              <div className="review-bar-track review-bar-track-accent">
                <div
                  className="review-bar-fill review-bar-fill-accent"
                  style={{ width: `${Math.round((point.count / monthlyMax) * 100)}%` }}
                />
              </div>
              <span className="review-bar-value">{point.count}</span>
            </div>
            );
          })}
        </div>
      </section>

      <section className="card profile-section">
        <div className="row-between profile-section-headline">
          <h3>Публичная активность</h3>
          <span className="muted">Записи, доступные другим пользователям</span>
        </div>
        {profile.role === USER_ROLES.ORGANIZER ? (
          <div className="stack">
            {publicItems.length === 0 ? <p>Нет публичных квизов</p> : null}
            {pagedPublicItems.map((quiz) => (
              <article
                className="history-row profile-activity-row clickable"
                key={quiz.id}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenPublicQuiz(quiz)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenPublicQuiz(quiz);
                  }
                }}
              >
                <div className="history-main">
                  <strong>{quiz.title}</strong>
                  <span>{quiz.description || 'Без описания'}</span>
                </div>
                {quiz.category ? (
                  <div className="history-actions">
                    <span className="category-pill">{quiz.category}</span>
                  </div>
                ) : null}
              </article>
            ))}
            {publicItems.length > ITEMS_PER_PAGE ? (
              <div className="row-between">
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => setPublicPage((prev) => Math.max(1, prev - 1))}
                  disabled={publicPage === 1}
                >
                  ←
                </button>
                <span className="muted">Страница {publicPage} из {totalPublicPages}</span>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => setPublicPage((prev) => Math.min(totalPublicPages, prev + 1))}
                  disabled={publicPage === totalPublicPages}
                >
                  →
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="stack">
            {publicItems.length === 0 ? <p>Нет публичных квизов</p> : null}
            {pagedPublicItems.map((item) => (
              <article
                className="history-row profile-activity-row clickable"
                key={item.id || item.quizId}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenPublicQuiz(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenPublicQuiz(item);
                  }
                }}
              >
                <div className="history-main">
                  <strong>{item.title || item.quizTitle}</strong>
                  <span>Тип: Публичный</span>
                  {item.myLastNickname ? <span>Ваш никнейм: {item.myLastNickname}</span> : null}
                  {item.organizer?.id ? (
                    <span>
                      Организатор:{' '}
                      <Link
                        to={`/profile/${item.organizer.id}`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        {item.organizer.name}
                      </Link>
                    </span>
                  ) : null}
                  <span>{item.description || 'Без описания'}</span>
                </div>
                {(item.category || '').trim() ? (
                  <div className="history-actions">
                    <span className="category-pill">{item.category}</span>
                  </div>
                ) : null}
              </article>
            ))}
            {publicItems.length > ITEMS_PER_PAGE ? (
              <div className="row-between">
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => setPublicPage((prev) => Math.max(1, prev - 1))}
                  disabled={publicPage === 1}
                >
                  ←
                </button>
                <span className="muted">Страница {publicPage} из {totalPublicPages}</span>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => setPublicPage((prev) => Math.min(totalPublicPages, prev + 1))}
                  disabled={publicPage === totalPublicPages}
                >
                  →
                </button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {isSelf && privateData ? (
        <section className="card stack profile-section">
          <div className="row-between profile-section-headline">
            <h3>Приватная активность</h3>
            <span className="muted">Личные результаты и закрытые квизы</span>
          </div>
          {profile.role === USER_ROLES.PARTICIPANT ? (
            <>
              {privateItems.length === 0 ? <p>Нет приватных квизов</p> : null}
              {pagedPrivateItems.map((item) => (
                <article
                  className="history-row profile-activity-row clickable"
                  key={item.resultId}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpenPrivateQuiz(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenPrivateQuiz(item);
                    }
                  }}
                >
                  <div className="history-main">
                    <strong>{item.quizTitle}</strong>
                    <span>Тип: Приватный</span>
                    <span>Никнейм: {item.nickname}</span>
                  </div>
                  {(item.category || '').trim() ? (
                    <div className="history-actions">
                      <span className="category-pill">{item.category}</span>
                    </div>
                  ) : null}
                </article>
              ))}
              {privateItems.length > ITEMS_PER_PAGE ? (
                <div className="row-between">
                  <button
                    className="btn ghost"
                    type="button"
                    onClick={() => setPrivatePage((prev) => Math.max(1, prev - 1))}
                    disabled={privatePage === 1}
                  >
                    ←
                  </button>
                  <span className="muted">Страница {privatePage} из {totalPrivatePages}</span>
                  <button
                    className="btn ghost"
                    type="button"
                    onClick={() => setPrivatePage((prev) => Math.min(totalPrivatePages, prev + 1))}
                    disabled={privatePage === totalPrivatePages}
                  >
                    →
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <>
              {privateItems.length === 0 ? <p>Нет приватных квизов</p> : null}
              {pagedPrivateItems.map((quiz) => (
                <article
                  className="history-row profile-activity-row clickable"
                  key={quiz.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpenPrivateQuiz(quiz)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenPrivateQuiz(quiz);
                    }
                  }}
                >
                  <div className="history-main">
                    <strong>{quiz.title}</strong>
                    <span>{quiz.description || 'Без описания'}</span>
                  </div>
                  {(quiz.category || '').trim() ? (
                    <div className="history-actions">
                      <span className="category-pill">{quiz.category}</span>
                    </div>
                  ) : null}
                </article>
              ))}
              {privateItems.length > ITEMS_PER_PAGE ? (
                <div className="row-between">
                  <button
                    className="btn ghost"
                    type="button"
                    onClick={() => setPrivatePage((prev) => Math.max(1, prev - 1))}
                    disabled={privatePage === 1}
                  >
                    ←
                  </button>
                  <span className="muted">Страница {privatePage} из {totalPrivatePages}</span>
                  <button
                    className="btn ghost"
                    type="button"
                    onClick={() => setPrivatePage((prev) => Math.min(totalPrivatePages, prev + 1))}
                    disabled={privatePage === totalPrivatePages}
                  >
                    →
                  </button>
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {isSelf ? (
        <section className="card stack profile-section">
          <div className="row-between profile-section-headline">
            <h3>Редактирование профиля</h3>
            <span className="muted">Обновите имя и параметры безопасности</span>
          </div>
          <label>
            Имя
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={64} />
          </label>
          <button className="btn" disabled={savingName} onClick={handleSaveName}>
            {savingName ? 'Сохраняем...' : 'Сохранить имя'}
          </button>

          <form className="stack" onSubmit={handleChangePassword}>
            <label>
              Текущий пароль
              <input
                type="password"
                value={passwordForm.currentPassword}
                onChange={(e) => setPasswordForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
              />
            </label>
            <label>
              Новый пароль
              <input
                type="password"
                value={passwordForm.newPassword}
                onChange={(e) => setPasswordForm((prev) => ({ ...prev, newPassword: e.target.value }))}
              />
            </label>
            <label>
              Повторите новый пароль
              <input
                type="password"
                value={passwordForm.confirmPassword}
                onChange={(e) => setPasswordForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
              />
            </label>
            <button className="btn" type="submit" disabled={changingPassword}>
              {changingPassword ? 'Меняем...' : 'Сменить пароль'}
            </button>
          </form>
        </section>
      ) : null}
    </div>
  );
}

export default Profile;
