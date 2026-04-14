import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { getRoomByCodeRequest, getRoomSessionInfoRequest, joinRoomByCodeRequest } from '../api/rooms';
import { getErrorMessage } from '../utils/helpers';
import { useAuthStore } from '../store/authStore';

function JoinRoom() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const presetCode = params.get('code') || '';
  const user = useAuthStore((state) => state.user);

  const [roomCode, setRoomCode] = useState(presetCode);
  const [nickname, setNickname] = useState(localStorage.getItem('quiz_nickname') || '');
  const [roomPassword, setRoomPassword] = useState('');
  const [joinStep, setJoinStep] = useState('credentials');
  const [pendingSessionId, setPendingSessionId] = useState('');
  const [pendingRoomCode, setPendingRoomCode] = useState('');
  const [pendingMode, setPendingMode] = useState('live');
  const [pendingExpiresAt, setPendingExpiresAt] = useState('');
  const [loading, setLoading] = useState(false);

  const normalizedCode = useMemo(() => roomCode.trim().toUpperCase(), [roomCode]);

  const proceedToLobby = ({ code, sessionId, passwordRequired, participantId, expiresAt }) => {
    localStorage.setItem('quiz_nickname', nickname.trim());
    const passwordQuery = passwordRequired ? `&roomPassword=${encodeURIComponent(roomPassword.trim())}` : '';
    const participantQuery = participantId ? `&participantId=${encodeURIComponent(participantId)}` : '';
    const expiresAtQuery = expiresAt ? `&expiresAt=${encodeURIComponent(expiresAt)}` : '';
    navigate(`/lobby/${code}?sessionId=${sessionId}${passwordQuery}${participantQuery}${expiresAtQuery}`);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (joinStep === 'credentials') {
      if (!normalizedCode || !nickname.trim()) {
        toast.error('Введите код комнаты и никнейм');
        return;
      }

      setLoading(true);
      try {
        await getRoomByCodeRequest(normalizedCode);
        const session = await getRoomSessionInfoRequest(normalizedCode);

        if (session?.status === 'active') {
          toast.error('Квиз уже запущен. Подключение к текущей сессии закрыто.');
          return;
        }

        if (session?.status === 'finished') {
          toast.error('Эта сессия уже завершена. Попросите новый код комнаты.');
          return;
        }

        const requiresPassword = Boolean(session?.roomAccess?.passwordRequired);
        setPendingMode(session?.mode === 'individual' ? 'individual' : 'live');
        if (requiresPassword) {
          setPendingSessionId(session.id);
          setPendingRoomCode(normalizedCode);
          setRoomPassword('');
          setJoinStep('password');
          setPendingExpiresAt(session?.expiresAt || '');
          return;
        }

        const joinResponse = await joinRoomByCodeRequest(normalizedCode, {
          nickname: nickname.trim(),
          userId: user?.id || null,
          roomPassword: null
        });

        proceedToLobby({
          code: normalizedCode,
          sessionId: session.id,
          passwordRequired: false,
          participantId: joinResponse?.participant?.id || null,
          expiresAt: joinResponse?.session?.expiresAt || session?.expiresAt || null
        });
      } catch (error) {
        toast.error(getErrorMessage(error));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!String(roomPassword || '').trim()) {
      toast.error('Введите пароль комнаты');
      return;
    }

    setLoading(true);
    try {
      const joinResponse = await joinRoomByCodeRequest(pendingRoomCode, {
        nickname: nickname.trim(),
        userId: user?.id || null,
        roomPassword: roomPassword.trim()
      });

      proceedToLobby({
        code: pendingRoomCode,
        sessionId: pendingSessionId,
        passwordRequired: true,
        participantId: joinResponse?.participant?.id || null,
        expiresAt: joinResponse?.session?.expiresAt || pendingExpiresAt || null
      });
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const stepTitle = joinStep === 'credentials' ? 'Шаг 1: данные участника' : 'Шаг 2: пароль комнаты';
  const stepHint =
    joinStep === 'credentials'
      ? 'Укажите код комнаты и никнейм, чтобы продолжить.'
      : 'Комната защищена. Введите пароль для входа в лобби.';

  return (
    <section className="join-room-page">
      <div className="join-room-shell home-reveal">
        <div className="join-room-head">
          <div>
            <span className="hero-badge join-room-badge">Быстрое подключение</span>
            <h2>Подключение к квизу</h2>
            <p>{stepHint}</p>
          </div>
          <article className="join-room-code-glance" aria-label="Информация о комнате">
            <span>Код комнаты</span>
            <strong>{(joinStep === 'password' ? pendingRoomCode : normalizedCode) || '......'}</strong>
            <small>{joinStep === 'password' ? 'Защищенный вход' : 'Проверьте код перед входом'}</small>
          </article>
        </div>

        <form onSubmit={handleSubmit} className="join-room-card">
          <div className="join-room-step">
            <strong>{stepTitle}</strong>
            <span>{stepHint}</span>
          </div>

          {joinStep === 'credentials' ? (
            <div className="join-room-fields stack">
              <label>
                Код комнаты
                <input
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value)}
                  maxLength={6}
                  autoComplete="off"
                  placeholder="Например, AB12CD"
                />
              </label>
              <label>
                Никнейм
                <input
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={32}
                  autoComplete="nickname"
                  placeholder="Как вас показать в лидерборде"
                />
              </label>
            </div>
          ) : (
            <div className="join-room-summary">
              <div>
                <span>Комната</span>
                <strong>{pendingRoomCode}</strong>
              </div>
              <div>
                <span>Режим</span>
                <strong>{pendingMode === 'individual' ? 'Индивидуальный' : 'Обычный'}</strong>
              </div>
              <div>
                <span>Статус доступа</span>
                <strong>Требуется пароль</strong>
              </div>
            </div>
          )}

          {joinStep === 'password' ? (
            <label>
              Пароль комнаты
              <input
                type="password"
                value={roomPassword}
                onChange={(e) => setRoomPassword(e.target.value)}
                maxLength={16}
                autoComplete="off"
                placeholder="Введите пароль комнаты"
              />
            </label>
          ) : null}

          <div className="join-room-actions">
            {joinStep === 'password' ? (
              <button
                className="btn ghost"
                type="button"
                onClick={() => {
                  setJoinStep('credentials');
                  setRoomPassword('');
                }}
              >
                Назад
              </button>
            ) : null}

            <button className="btn" disabled={loading} type="submit">
              {loading
                ? 'Проверяем...'
                : joinStep === 'credentials'
                  ? 'Продолжить'
                  : 'Подтвердить пароль'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}

export default JoinRoom;
