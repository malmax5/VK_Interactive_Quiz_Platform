import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { getPublicQuizRequest } from '../api/quizzes';
import { getErrorMessage } from '../utils/helpers';

function PublicQuiz() {
  const { quizId } = useParams();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const loadQuiz = async () => {
      setLoading(true);
      try {
        const data = await getPublicQuizRequest(quizId);
        if (!cancelled) {
          setQuiz(data);
        }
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

    loadQuiz();

    return () => {
      cancelled = true;
    };
  }, [quizId]);

  if (loading) {
    return (
      <section className="card">
        <h2>Загрузка квиза...</h2>
      </section>
    );
  }

  if (!quiz) {
    return (
      <section className="card">
        <h2>Квиз недоступен</h2>
        <p>Проверьте ссылку или попробуйте позже.</p>
      </section>
    );
  }

  return (
    <div className="stack-lg">
      <section className="card">
        <h2>{quiz.title}</h2>
        <p>{quiz.description || 'Без описания'}</p>
        <p className="muted">Категория: {quiz.category || 'Не указана'}</p>
        <p className="muted">Организатор: <Link to={`/profile/${quiz.organizer?.id}`}>{quiz.organizer?.name || 'Неизвестно'}</Link></p>
      </section>

      {quiz.canViewQuestions ? (
        <section className="card stack">
          <h3>Вопросы ({quiz.questions?.length || 0})</h3>
          {(quiz.questions || []).map((question, index) => (
            <article className="question-card" key={question.id}>
              <strong>{index + 1}. {question.questionText}</strong>
              {question.imageUrl ? <img className="question-image" src={question.imageUrl} alt="question" /> : null}
              <div className="stack">
                {(question.answerOptions || []).map((option) => (
                  <div className="option-row" key={option.id}>
                    <span>{option.optionText}</span>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </section>
      ) : (
        <section className="card stack">
          <h3>Квиз сейчас доступен для участия</h3>
          <p>Для незавершённого публичного квиза просмотр вопросов и вариантов ответа скрыт.</p>
          {quiz.activeSession?.roomCode ? (
            <button
              className="btn"
              type="button"
              onClick={() => navigate(`/join?code=${quiz.activeSession.roomCode}`)}
            >
              Присоединиться
            </button>
          ) : (
            <p>Квиз пока не запущен. Присоединение станет доступно после запуска комнаты.</p>
          )}
        </section>
      )}
    </div>
  );
}

export default PublicQuiz;
