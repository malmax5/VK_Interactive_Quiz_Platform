import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { getSessionResultsRequest } from '../api/rooms';
import { useSocketStore } from '../store/socketStore';
import { getErrorMessage } from '../utils/helpers';

function QuizResults() {
  const [searchParams] = useSearchParams();
  const { roomCode } = useParams();
  const sessionId = searchParams.get('sessionId');
  const socketPayload = useSocketStore((state) => state.quizFinishedPayload);

  const [results, setResults] = useState([]);

  useEffect(() => {
    if (!sessionId) return;
    getSessionResultsRequest(sessionId)
      .then(setResults)
      .catch((error) => toast.error(getErrorMessage(error)));
  }, [sessionId]);

  const mergedResults = useMemo(() => {
    if (results.length > 0) return results;
    if (!socketPayload?.finalLeaderboard) return [];
    return socketPayload.finalLeaderboard.map((item) => ({
      rank: item.rank,
      participantName: item.nickname,
      finalScore: item.score
    }));
  }, [results, socketPayload]);

  const topResult = mergedResults[0] || null;

  return (
    <section className="results-shell card home-reveal">
      <div className="results-head">
        <div>
          <span className="hero-badge results-badge">Финал сессии</span>
          <h2>Подведение итогов</h2>
          <p>Комната {roomCode}. Финальный рейтинг и результаты участников.</p>
        </div>
        <article className="results-highlight">
          <span>Победитель</span>
          <strong>
            {topResult
              ? `#${topResult.rank} ${topResult.participantName}`
              : 'Пока нет данных'}
          </strong>
          <small>{topResult ? `${topResult.finalScore} очков` : 'Ожидаем подсчет результатов'}</small>
        </article>
      </div>

      {mergedResults.length === 0 ? <p className="muted">Пока нет результатов</p> : null}
      <div className="stack">
        {mergedResults.map((result) => (
          <div className="results-row" key={`${result.rank}-${result.participantName}`}>
            <div className="history-main">
              <strong>
                #{result.rank}{' '}
                {result.userId ? (
                  <Link to={`/profile/${result.userId}`}>{result.participantName}</Link>
                ) : (
                  result.participantName
                )}
              </strong>
              <span className="muted">Финальное место в сессии</span>
            </div>
            <span className="results-score-pill">{result.finalScore} очков</span>
          </div>
        ))}
      </div>

      <div className="cta-row">
        <Link className="btn" to="/dashboard">
          В кабинет
        </Link>
        <Link className="btn ghost" to={sessionId ? `/history/${sessionId}` : '/dashboard'}>
          Статистика
        </Link>
      </div>
    </section>
  );
}

export default QuizResults;
