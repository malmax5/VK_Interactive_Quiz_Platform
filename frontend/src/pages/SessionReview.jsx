import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { getSessionReviewRequest } from '../api/rooms';
import { formatDateTime, getErrorMessage } from '../utils/helpers';

function toDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function toFixedOrDash(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value).toFixed(digits);
}

function getReviewQuestionMaxPoints(question) {
  const scoringMode = question?.scoringMode || 'all_or_nothing';
  const basePoints = Number(question?.points || 0);
  const options = Array.isArray(question?.options) ? question.options : [];
  const correctOptions = options.filter((option) => option.isCorrect);

  let computedMax = Number(question?.maxPoints || 0);

  if (scoringMode === 'per_option') {
    computedMax = basePoints * correctOptions.length;
  } else if (scoringMode === 'custom_distribution') {
    computedMax = correctOptions.reduce((sum, option) => sum + Number(option.points || 0), 0);
  } else if (!computedMax) {
    computedMax = basePoints;
  }

  return Math.max(computedMax, Number(question?.maxPoints || 0), 0);
}

function SessionReview() {
  const { sessionId } = useParams();
  const [data, setData] = useState(null);
  const [isStatsOpen, setIsStatsOpen] = useState(false);
  const [isLeaderboardOpen, setIsLeaderboardOpen] = useState(false);
  const [isQuestionsOpen, setIsQuestionsOpen] = useState(true);

  useEffect(() => {
    if (!sessionId) return;
    getSessionReviewRequest(sessionId)
      .then(setData)
      .catch((error) => toast.error(getErrorMessage(error)));
  }, [sessionId]);

  const leaderboard = useMemo(() => data?.leaderboard || [], [data]);
  const questions = useMemo(() => data?.questions || [], [data]);
  const myAnswers = useMemo(() => data?.myAnswers || [], [data]);
  const showParticipantAnswers = myAnswers.length > 0;
  const myAnswersByQuestionId = useMemo(
    () => new Map(myAnswers.map((item) => [item.questionId, item])),
    [myAnswers]
  );
  const totalQuestions = data?.session?.quiz?.totalQuestions || 0;

  const analytics = useMemo(() => {
    const overview = data?.overviewStats || {};
    const participants = leaderboard.length;
    const totalScore = leaderboard.reduce((sum, item) => sum + (item.score || 0), 0);
    const totalAnswers = overview.totalGivenAnswers
      ?? leaderboard.reduce((sum, item) => sum + (item.answeredCount || 0), 0);
    const avgScore = participants > 0 ? totalScore / participants : 0;

    const avgAnswersPerParticipant = participants > 0 ? totalAnswers / participants : 0;
    const completionRate =
      participants > 0 && totalQuestions > 0
        ? Math.min(100, (totalAnswers / (participants * totalQuestions)) * 100)
        : 0;
    const expectedAnswers = overview.totalExpectedAnswers ?? (participants * totalQuestions);
    const missedAnswers = overview.missedAnswersCount ?? Math.max(expectedAnswers - totalAnswers, 0);
    const correctAnswers = overview.correctAnswersCount ?? 0;
    const incorrectAnswers = overview.incorrectAnswersCount ?? Math.max(totalAnswers - correctAnswers, 0);

    const correctShare = expectedAnswers > 0
      ? Math.round((correctAnswers / expectedAnswers) * 100)
      : 0;
    const incorrectShare = expectedAnswers > 0
      ? Math.round((incorrectAnswers / expectedAnswers) * 100)
      : 0;
    const missedShare = Math.max(100 - correctShare - incorrectShare, 0);

    const timeSamples = leaderboard
      .map((item) => item.timeSpentSeconds)
      .filter((value) => value !== null && value !== undefined);
    const avgTimeSeconds =
      timeSamples.length > 0
        ? Math.round(timeSamples.reduce((sum, value) => sum + value, 0) / timeSamples.length)
        : null;

    const maxScore = Math.max(...leaderboard.map((item) => item.score || 0), 1);
    const scoreBars = leaderboard
      .slice()
      .sort((a, b) => (b.score || 0) - (a.score || 0))
      .slice(0, 8)
      .map((item) => ({
        ...item,
        widthPercent: Math.max(6, Math.round(((item.score || 0) / maxScore) * 100))
      }));

    const activityBars = leaderboard
      .slice()
      .sort((a, b) => (b.answeredCount || 0) - (a.answeredCount || 0))
      .slice(0, 8)
      .map((item) => {
        const percent = totalQuestions > 0 ? Math.round(((item.answeredCount || 0) / totalQuestions) * 100) : 0;
        return {
          ...item,
          percent: Math.min(100, Math.max(0, percent))
        };
      });

    const backendMaxPossibleScore = Number(data?.session?.quiz?.maxPossibleScore || 0);
    const fallbackMaxPossibleScore = Math.max(
      Number(totalQuestions || 0) * 10,
      ...leaderboard.map((item) => Number(item.score || 0))
    );
    const maxPossibleScore = Math.max(
      backendMaxPossibleScore > 0 ? backendMaxPossibleScore : fallbackMaxPossibleScore,
      1
    );
    const maxScalesCount = 5;
    const minPointsPerScale = 2; // Ensures max-min for each range is at least 1
    const totalScorePoints = Math.floor(maxPossibleScore) + 1; // inclusive range 0..max
    let scalesCount = Math.min(maxScalesCount, Math.max(1, Math.floor(maxPossibleScore) || 1));

    while (scalesCount > 1 && (totalScorePoints / scalesCount) < minPointsPerScale) {
      scalesCount -= 1;
    }

    const basePointsInScale = Math.floor(totalScorePoints / scalesCount);
    const extraPoints = totalScorePoints % scalesCount;
    let currentMin = 0;
    const histogramBins = Array.from({ length: scalesCount }, (_, index) => {
      const pointsInScale = basePointsInScale + (index < extraPoints ? 1 : 0);
      const max = Math.min(currentMin + pointsInScale - 1, maxPossibleScore);
      const min = currentMin;
      const count = leaderboard.filter((item) => {
        const score = item.score || 0;
        if (index === scalesCount - 1) return score >= min;
        return score >= min && score <= max;
      }).length;

      currentMin = max + 1;

      return {
        label: `${min}-${index === scalesCount - 1 ? maxPossibleScore : max}`,
        count
      };
    });

    const maxHistogramCount = Math.max(...histogramBins.map((item) => item.count), 1);
    const histogram = histogramBins.map((item) => ({
      ...item,
      percent: item.count > 0 ? Math.max(8, Math.round((item.count / maxHistogramCount) * 100)) : 0
    }));

    return {
      participants,
      avgScore,
      totalAnswers,
      avgAnswersPerParticipant,
      completionRate,
      expectedAnswers,
      missedAnswers,
      correctAnswers,
      incorrectAnswers,
      correctShare,
      incorrectShare,
      missedShare,
      avgTimeSeconds,
      scoreBars,
      activityBars,
      histogram
    };
  }, [leaderboard, totalQuestions, data?.overviewStats, data?.session?.quiz?.maxPossibleScore]);

  return (
    <div className="review-page stack-lg">
      <section className="review-hero card home-reveal">
        <div className="row-between">
          <div>
            <span className="hero-badge review-badge">Пост-аналитика сессии</span>
            <h2>Разбор сессии</h2>
            {!data ? <p>Загрузка...</p> : null}
            {data ? (
              <>
                <p>
                  <strong>{data.session?.quiz?.title || 'Квиз'}</strong>
                </p>
                <p>
                  Старт: {formatDateTime(data.session?.startedAt)} | Финиш: {formatDateTime(data.session?.finishedAt)}
                </p>
              </>
            ) : null}
          </div>

          {data ? (
            <div className="review-hero-kpis">
              <article>
                <span>Статус</span>
                <strong>{data.session?.status || '—'}</strong>
              </article>
              <article>
                <span>Вопросов</span>
                <strong>{data.session?.quiz?.totalQuestions || 0}</strong>
              </article>
            </div>
          ) : null}
        </div>
      </section>

      <section className="card review-section-card home-reveal">
        <button
          className="section-toggle"
          type="button"
          onClick={() => setIsStatsOpen((prev) => !prev)}
          aria-expanded={isStatsOpen}
        >
          <h3>Статистика квиза</h3>
          <span className="muted">{isStatsOpen ? 'Скрыть' : 'Показать'}</span>
        </button>

        {isStatsOpen ? (
          <>
            <div className="review-kpis">
              <article className="review-kpi">
                <span className="review-kpi-label">Участников</span>
                <strong className="review-kpi-value">{analytics.participants}</strong>
              </article>
              <article className="review-kpi">
                <span className="review-kpi-label">Средний балл</span>
                <strong className="review-kpi-value">{toFixedOrDash(analytics.avgScore)}</strong>
              </article>
              <article className="review-kpi">
                <span className="review-kpi-label">Ответов всего</span>
                <strong className="review-kpi-value">{analytics.totalAnswers}</strong>
              </article>
              <article className="review-kpi">
                <span className="review-kpi-label">Ср. время</span>
                <strong className="review-kpi-value">{toDuration(analytics.avgTimeSeconds)}</strong>
              </article>
            </div>

            <div className="review-grid">
              <article className="review-panel">
                <div className="row-between">
                  <strong>Прогресс прохождения</strong>
                  <span className="muted">{toFixedOrDash(analytics.completionRate)}%</span>
                </div>
                <div className="review-progress-wrap">
                  <div
                    className="review-progress-ring"
                    style={{ '--completion': `${Math.max(0, Math.min(100, analytics.completionRate))}%` }}
                  >
                    <span>{Math.round(analytics.completionRate)}%</span>
                  </div>
                  <div className="stack">
                    <p>
                      Среднее число ответов на участника: <strong>{toFixedOrDash(analytics.avgAnswersPerParticipant)}</strong>
                    </p>
                    <p>
                      Ожидаемый максимум: <strong>{analytics.participants * totalQuestions}</strong>
                    </p>
                    <p>
                      Фактическое количество: <strong>{analytics.totalAnswers}</strong>
                    </p>
                  </div>
                </div>
              </article>

              <article className="review-panel">
                <strong>Распределение очков</strong>
                {analytics.scoreBars.length === 0 ? <p>Недостаточно данных</p> : null}
                <div className="review-bars">
                  {analytics.scoreBars.map((item) => (
                    <div className="review-bar-row" key={item.participantId || item.nickname}>
                      <span className="review-bar-label">{item.nickname}</span>
                      <div className="review-bar-track">
                        <div className="review-bar-fill" style={{ width: `${item.widthPercent}%` }} />
                      </div>
                      <span className="review-bar-value">{item.score}</span>
                    </div>
                  ))}
                </div>
              </article>

              <article className="review-panel">
                <strong>Статусы ответов</strong>
                {analytics.expectedAnswers === 0 ? <p>Недостаточно данных</p> : null}
                {analytics.expectedAnswers > 0 ? (
                  <>
                    <div className="review-donut-wrap">
                      <div
                        className="review-donut"
                        style={{
                          '--correct': `${analytics.correctShare}%`,
                          '--incorrect': `${Math.min(analytics.correctShare + analytics.incorrectShare, 100)}%`
                        }}
                      >
                        <span>{analytics.correctShare}%</span>
                      </div>
                      <div className="stack">
                        <div className="review-legend-row">
                          <span className="review-legend-dot review-legend-dot-correct" />
                          <span>Правильно: <strong>{analytics.correctAnswers}</strong> ({analytics.correctShare}%)</span>
                        </div>
                        <div className="review-legend-row">
                          <span className="review-legend-dot review-legend-dot-incorrect" />
                          <span>Неправильно: <strong>{analytics.incorrectAnswers}</strong> ({analytics.incorrectShare}%)</span>
                        </div>
                        <div className="review-legend-row">
                          <span className="review-legend-dot review-legend-dot-missed" />
                          <span>Пропуск: <strong>{analytics.missedAnswers}</strong> ({analytics.missedShare}%)</span>
                        </div>
                        <p className="muted">
                          Ожидаемое число ответов: {analytics.expectedAnswers}
                        </p>
                      </div>
                    </div>
                  </>
                ) : null}
              </article>

              <article className="review-panel">
                <strong>Распределение очков по диапазонам</strong>
                {analytics.histogram.length === 0 ? <p>Недостаточно данных</p> : null}
                <div className="review-histogram">
                  {analytics.histogram.map((item) => (
                    <div key={item.label} className="review-histogram-row">
                      <span className="review-histogram-label">{item.label}</span>
                      <div className="review-histogram-track">
                        <div className="review-histogram-fill" style={{ width: `${item.percent}%` }} />
                      </div>
                      <span className="review-histogram-value">{item.count}</span>
                    </div>
                  ))}
                </div>
              </article>

              <article className="review-panel review-panel-wide">
                <strong>Активность ответов по участникам</strong>
                {analytics.activityBars.length === 0 ? <p>Недостаточно данных</p> : null}
                <div className="review-bars">
                  {analytics.activityBars.map((item) => (
                    <div className="review-bar-row" key={`activity-${item.participantId || item.nickname}`}>
                      <span className="review-bar-label">{item.nickname}</span>
                      <div className="review-bar-track review-bar-track-accent">
                        <div className="review-bar-fill review-bar-fill-accent" style={{ width: `${item.percent}%` }} />
                      </div>
                      <span className="review-bar-value">{item.answeredCount}/{totalQuestions || 0}</span>
                    </div>
                  ))}
                </div>
              </article>
            </div>
          </>
        ) : null}
      </section>

      <section className="card review-section-card home-reveal">
        <button
          className="section-toggle"
          type="button"
          onClick={() => setIsLeaderboardOpen((prev) => !prev)}
          aria-expanded={isLeaderboardOpen}
        >
          <h3>Рейтинг участников</h3>
          <span className="muted">{isLeaderboardOpen ? 'Скрыть' : 'Показать'}</span>
        </button>

        {isLeaderboardOpen ? (
          <>
            {leaderboard.length === 0 ? <p>Нет данных</p> : null}
            <div className="stack">
              {leaderboard.map((item) => (
                <div className="review-leader-row" key={item.participantId || `${item.nickname}-${item.rank}`}>
                  <div className="history-main">
                    <strong>
                      #{item.rank}{' '}
                      {item.userId ? <Link to={`/profile/${item.userId}`}>{item.nickname}</Link> : item.nickname}
                    </strong>
                    <span className="muted">Ответов: {item.answeredCount} | Время: {toDuration(item.timeSpentSeconds)}</span>
                  </div>
                  <span className="review-score-pill">{item.score} очков</span>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </section>

      <section className="card review-section-card home-reveal">
        <button
          className="section-toggle"
          type="button"
          onClick={() => setIsQuestionsOpen((prev) => !prev)}
          aria-expanded={isQuestionsOpen}
        >
          <h3>Вопросы</h3>
          <span className="muted">{isQuestionsOpen ? 'Скрыть' : 'Показать'}</span>
        </button>

        {isQuestionsOpen ? (
          <>
            {questions.length === 0 ? <p>Вопросы не найдены.</p> : null}
            <div className="stack">
              {questions.map((item) => {
                const myAnswer = myAnswersByQuestionId.get(item.questionId);
                const selectedIds = new Set((myAnswer?.selectedOptions || []).map((opt) => opt.id));
                const pointsEarned = myAnswer?.pointsEarned ?? null;
                const displayMaxPoints = getReviewQuestionMaxPoints(item);
                const questionResultClass = myAnswer
                  ? (myAnswer.isCorrect ? 'review-question-correct' : 'review-question-incorrect')
                  : '';

                return (
                  <article
                    key={item.questionId}
                    className={`history-row review-question-card review-question-layout ${questionResultClass}`.trim()}
                  >
                  <strong>Вопрос {item.order}: {item.questionText}</strong>
                  <span className="muted">Тип: {item.type === 'image' ? 'Изображение' : 'Текст'} | Баллы: {displayMaxPoints}</span>
                  {pointsEarned !== null ? (
                    <span className="muted">Баллы участника за вопрос: {pointsEarned}/{displayMaxPoints}</span>
                  ) : null}
                  <div className={`review-options-grid${showParticipantAnswers ? '' : ' review-options-grid-single'}`}>
                    <div className="review-options-head">Верные варианты</div>
                    {showParticipantAnswers ? <div className="review-options-head">Ответ участника</div> : null}
                    {item.options?.map((option) => {
                      const selected = selectedIds.has(option.id);
                      const participantMark = selected
                        ? (option.isCorrect ? '✓' : '✗')
                        : '○';

                      if (!showParticipantAnswers) {
                        return (
                          <div className="review-option-cell" key={`correct-${item.questionId}-${option.id}`}>
                            {option.isCorrect ? '✓' : '○'} {option.text}
                          </div>
                        );
                      }

                      return [
                        <div className="review-option-cell" key={`correct-${item.questionId}-${option.id}`}>
                          {option.isCorrect ? '✓' : '○'} {option.text}
                        </div>,
                        <div className="review-option-cell" key={`participant-${item.questionId}-${option.id}`}>
                          {participantMark} {option.text}
                        </div>
                      ];
                    })}
                  </div>
                  </article>
                );
              })}
            </div>
          </>
        ) : null}
      </section>

      <div className="cta-row home-reveal">
        <Link className="btn" to="/dashboard">В кабинет</Link>
      </div>
    </div>
  );
}

export default SessionReview;
