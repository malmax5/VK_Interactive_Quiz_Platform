import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  addOptionRequest,
  addQuestionRequest,
  createQuizRequest,
  deleteOptionRequest,
  deleteQuestionRequest,
  getQuizRequest,
  updateOptionRequest,
  updateQuestionRequest,
  updateQuizRequest
} from '../api/quizzes';
import { getErrorMessage, toQuestionTypeLabel } from '../utils/helpers';
import { QUIZ_BASE_CATEGORIES } from '../utils/constants';

const DEFAULT_CATEGORY_BASE = '';
const CATEGORY_DETAIL_MAX_LENGTH = 20;

function emptyQuestion() {
  return {
    questionText: '',
    type: 'text',
    selectionType: 'single',
    scoringMode: 'all_or_nothing',
    maxSelections: '',
    imageUrl: '',
    points: 10,
    timeLimit: '',
    options: [
      { optionText: '', isCorrect: false, points: 0 },
      { optionText: '', isCorrect: false, points: 0 }
    ]
  };
}

function parseRules(rules) {
  if (!rules) return {};
  if (typeof rules === 'object') return rules;

  try {
    return JSON.parse(rules);
  } catch {
    return {};
  }
}

function parseBooleanRule(value) {
  if (typeof value === 'string') {
    return value.toLowerCase() === 'true';
  }

  return Boolean(value);
}

function parseCategory(categoryValue) {
  const raw = String(categoryValue || '').trim();
  if (!raw) {
    return { categoryBase: DEFAULT_CATEGORY_BASE, categoryDetail: '' };
  }

  const separatorIndex = raw.indexOf(':');
  if (separatorIndex === -1) {
    if (QUIZ_BASE_CATEGORIES.includes(raw)) {
      return { categoryBase: raw, categoryDetail: '' };
    }

    return { categoryBase: 'Другое', categoryDetail: raw };
  }

  const base = raw.slice(0, separatorIndex).trim();
  const detail = raw.slice(separatorIndex + 1).trim();

  if (QUIZ_BASE_CATEGORIES.includes(base)) {
    return { categoryBase: base, categoryDetail: detail };
  }

  return { categoryBase: 'Другое', categoryDetail: raw };
}

function buildCategory(categoryBase, categoryDetail) {
  const safeBase = QUIZ_BASE_CATEGORIES.includes(categoryBase)
    ? categoryBase
    : '';
  const safeDetail = String(categoryDetail || '').trim();

  if (!safeBase) {
    return '';
  }

  return safeDetail ? `${safeBase}: ${safeDetail}` : safeBase;
}

function toEditableExistingQuestion(question) {
  return {
    id: question.id,
    questionText: question.questionText || '',
    type: question.type || 'text',
    selectionType: question.selectionType || 'single',
    scoringMode: question.scoringMode || 'all_or_nothing',
    maxSelections: question.maxSelections ?? '',
    imageUrl: question.imageUrl || '',
    points: question.points ?? 10,
    orderNum: question.orderNum ?? 0,
    timeLimit: question.timeLimit ?? '',
    options: (question.answerOptions || []).map((option) => ({
      id: option.id,
      optionText: option.optionText || '',
      isCorrect: Boolean(option.isCorrect),
      points: Number(option.points || 0),
      orderNum: option.orderNum ?? 0
    })),
    initialOptionIds: (question.answerOptions || []).map((option) => option.id),
    dirty: false
  };
}

const isTempId = (value) => typeof value === 'string' && value.startsWith('new-');
const isNotFoundApiError = (error) => error?.response?.status === 404;

function QuizEditor() {
  const { quizId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isEdit = Boolean(quizId);
  const queryMode = searchParams.get('mode') === 'individual' ? 'individual' : 'live';

  const [meta, setMeta] = useState({
    title: '',
    description: '',
    categoryBase: DEFAULT_CATEGORY_BASE,
    categoryDetail: '',
    timeLimitPerQuestion: 30,
    quizMode: queryMode,
    visibility: 'public',
    passwordEnabled: false
  });
  const [questions, setQuestions] = useState([emptyQuestion()]);
  const [existingQuestions, setExistingQuestions] = useState([]);
  const [saving, setSaving] = useState(false);
  const [savingExistingQuestionId, setSavingExistingQuestionId] = useState(null);
  const [deletingExistingQuestionId, setDeletingExistingQuestionId] = useState(null);

  const loadQuiz = async () => {
    const quiz = await getQuizRequest(quizId);
    const parsedRules = parseRules(quiz.rules);
    const parsedCategory = parseCategory(quiz.category);

    setMeta({
      title: quiz.title,
      description: quiz.description || '',
      categoryBase: parsedCategory.categoryBase,
      categoryDetail: parsedCategory.categoryDetail,
      timeLimitPerQuestion: quiz.timeLimitPerQuestion || 30,
      quizMode: parsedRules.quizMode === 'individual' ? 'individual' : 'live',
      visibility: parsedRules.visibility === 'private' ? 'private' : 'public',
      passwordEnabled: parseBooleanRule(parsedRules.passwordEnabled)
    });
    setExistingQuestions((quiz.questions || []).map(toEditableExistingQuestion));
  };

  useEffect(() => {
    if (!isEdit) {
      setMeta((previous) => ({ ...previous, quizMode: queryMode }));
    }
  }, [isEdit, queryMode]);

  useEffect(() => {
    if (!isEdit) return;
    loadQuiz()
      .catch((error) => toast.error(getErrorMessage(error)));
  }, [isEdit, quizId]);

  const setQuestionField = (index, field, value) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, [field]: value } : q)));
  };

  const setOptionField = (qIndex, oIndex, field, value) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        return {
          ...q,
          options: q.options.map((o, j) => (j === oIndex ? { ...o, [field]: value } : o))
        };
      })
    );
  };

  const setCorrectOptionDraft = (qIndex, oIndex, checked) => {
    setQuestions((prev) =>
      prev.map((question, i) => {
        if (i !== qIndex) return question;

        const isSingle = question.selectionType !== 'multiple';
        const isCustomDistribution =
          question.selectionType === 'multiple' && question.scoringMode === 'custom_distribution';
        return {
          ...question,
          options: question.options.map((option, j) => {
            if (j === oIndex) {
              return {
                ...option,
                isCorrect: checked,
                points: isCustomDistribution && !checked ? 0 : option.points
              };
            }

            if (isSingle && checked) {
              return { ...option, isCorrect: false };
            }

            return option;
          })
        };
      })
    );
  };

  const addQuestionDraft = () => setQuestions((prev) => [...prev, emptyQuestion()]);
  const removeQuestionDraft = (index) => {
    setQuestions((prev) => prev.filter((_, i) => i !== index));
  };

  const addOptionDraft = (index) => {
    setQuestions((prev) =>
      prev.map((q, i) =>
        i === index
          ? { ...q, options: [...q.options, { optionText: '', isCorrect: false, points: 0 }] }
          : q
      )
    );
  };

  const removeOptionDraft = (qIndex, oIndex) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        return {
          ...q,
          options: q.options.filter((_, j) => j !== oIndex)
        };
      })
    );
  };

  const setExistingQuestionField = (questionId, field, value) => {
    setExistingQuestions((prev) =>
      prev.map((question) =>
        question.id === questionId ? { ...question, [field]: value, dirty: true } : question
      )
    );
  };

  const setExistingOptionField = (questionId, optionId, field, value) => {
    setExistingQuestions((prev) =>
      prev.map((question) => {
        if (question.id !== questionId) return question;
        return {
          ...question,
          dirty: true,
          options: question.options.map((option) =>
            option.id === optionId ? { ...option, [field]: value } : option
          )
        };
      })
    );
  };

  const setCorrectOptionExisting = (questionId, optionId, checked) => {
    setExistingQuestions((prev) =>
      prev.map((question) => {
        if (question.id !== questionId) return question;

        const isSingle = question.selectionType !== 'multiple';
        const isCustomDistribution =
          question.selectionType === 'multiple' && question.scoringMode === 'custom_distribution';
        return {
          ...question,
          dirty: true,
          options: question.options.map((option) => {
            if (option.id === optionId) {
              return {
                ...option,
                isCorrect: checked,
                points: isCustomDistribution && !checked ? 0 : option.points
              };
            }

            if (isSingle && checked) {
              return { ...option, isCorrect: false };
            }

            return option;
          })
        };
      })
    );
  };

  const addExistingOption = (questionId) => {
    const optionId = `new-${crypto.randomUUID()}`;
    setExistingQuestions((prev) =>
      prev.map((question) => {
        if (question.id !== questionId) return question;
        return {
          ...question,
          dirty: true,
          options: [...question.options, { id: optionId, optionText: '', isCorrect: false, points: 0 }]
        };
      })
    );
  };

  const removeExistingOption = (questionId, optionId) => {
    setExistingQuestions((prev) =>
      prev.map((question) => {
        if (question.id !== questionId) return question;
        return {
          ...question,
          dirty: true,
          options: question.options.filter((option) => option.id !== optionId)
        };
      })
    );
  };

  const buildOptionPayloadPoints = (question, option) => {
    if (question.selectionType === 'multiple' && question.scoringMode === 'custom_distribution') {
      return Number(option.points || 0);
    }

    return 0;
  };

  const persistExistingQuestion = async (question) => {
    if (!question.questionText.trim()) {
      const error = new Error('Текст вопроса не может быть пустым');
      error.isValidation = true;
      throw error;
    }

    const questionPayload = {
      questionText: question.questionText,
      type: question.type,
      selectionType: question.selectionType || 'single',
      scoringMode:
        question.selectionType === 'multiple'
          ? (question.scoringMode || 'all_or_nothing')
          : 'all_or_nothing',
      maxSelections:
        question.selectionType === 'multiple'
          ? (question.maxSelections === '' ? null : Number(question.maxSelections))
          : 1,
      imageUrl: question.type === 'image' ? question.imageUrl : '',
      points: Number(question.points || 10),
      orderNum: question.orderNum,
      timeLimit: question.timeLimit === '' ? null : Number(question.timeLimit)
    };

    const syncSavedQuestionInState = ({ currentQuestionId, nextQuestionId, options }) => {
      setExistingQuestions((prev) =>
        prev.map((item) => {
          if (item.id !== currentQuestionId) return item;

          return {
            ...item,
            id: nextQuestionId,
            options,
            initialOptionIds: options.filter((option) => !isTempId(option.id)).map((option) => option.id),
            dirty: false
          };
        })
      );
    };

    try {
      await updateQuestionRequest(quizId, question.id, questionPayload);

      const currentPersistedOptionIds = question.options
        .filter((option) => option.id && !isTempId(option.id))
        .map((option) => option.id);

      const removedOptionIds = question.initialOptionIds.filter(
        (optionId) => !currentPersistedOptionIds.includes(optionId)
      );

      for (const optionId of removedOptionIds) {
        await deleteOptionRequest(quizId, question.id, optionId);
      }

      const savedOptions = [];
      for (let oIndex = 0; oIndex < question.options.length; oIndex += 1) {
        const option = question.options[oIndex];
        if (!option.optionText.trim()) {
          continue;
        }

        if (isTempId(option.id)) {
          const createdOption = await addOptionRequest(quizId, question.id, {
            optionText: option.optionText,
            isCorrect: Boolean(option.isCorrect),
            points: buildOptionPayloadPoints(question, option),
            orderNum: oIndex
          });

          savedOptions.push({
            ...option,
            id: createdOption.id,
            orderNum: oIndex
          });
          continue;
        }

        await updateOptionRequest(quizId, question.id, option.id, {
          optionText: option.optionText,
          isCorrect: Boolean(option.isCorrect),
          points: buildOptionPayloadPoints(question, option),
          orderNum: oIndex
        });

        savedOptions.push({ ...option, orderNum: oIndex });
      }

      syncSavedQuestionInState({
        currentQuestionId: question.id,
        nextQuestionId: question.id,
        options: savedOptions
      });
      return;
    } catch (error) {
      if (!isNotFoundApiError(error)) {
        throw error;
      }
    }

    // Fallback for environments where option update/delete endpoints are not available yet.
    await deleteQuestionRequest(quizId, question.id);

    const recreatedQuestion = await addQuestionRequest(quizId, questionPayload);
    const recreatedOptions = [];

    for (let oIndex = 0; oIndex < question.options.length; oIndex += 1) {
      const option = question.options[oIndex];
      if (!option.optionText.trim()) continue;

      const createdOption = await addOptionRequest(quizId, recreatedQuestion.id, {
        optionText: option.optionText,
        isCorrect: Boolean(option.isCorrect),
        points: buildOptionPayloadPoints(question, option),
        orderNum: oIndex
      });

      recreatedOptions.push({
        ...option,
        id: createdOption.id,
        orderNum: oIndex
      });
    }

    syncSavedQuestionInState({
      currentQuestionId: question.id,
      nextQuestionId: recreatedQuestion.id,
      options: recreatedOptions
    });
  };

  const handleSaveExistingQuestion = async (questionId) => {
    const question = existingQuestions.find((item) => item.id === questionId);
    if (!question) return;

    setSavingExistingQuestionId(questionId);
    try {
      await persistExistingQuestion(question);
      toast.success('Вопрос обновлён');
    } catch (error) {
      toast.error(error?.isValidation ? error.message : getErrorMessage(error));
    } finally {
      setSavingExistingQuestionId(null);
    }
  };

  const handleDeleteExistingQuestion = async (questionId) => {
    const confirmed = window.confirm('Удалить этот вопрос?');
    if (!confirmed) return;

    setDeletingExistingQuestionId(questionId);
    try {
      await deleteQuestionRequest(quizId, questionId);
      setExistingQuestions((prev) => prev.filter((question) => question.id !== questionId));
      toast.success('Вопрос удалён');
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setDeletingExistingQuestionId(null);
    }
  };

  const handleSave = async () => {
    if (!meta.title.trim()) {
      toast.error('Заполните заголовок квиза');
      return;
    }

    if (!QUIZ_BASE_CATEGORIES.includes(meta.categoryBase)) {
      toast.error('Выберите обобщенную категорию');
      return;
    }

    if (String(meta.categoryDetail || '').trim().length > CATEGORY_DETAIL_MAX_LENGTH) {
      toast.error(`Уточнение категории не должно превышать ${CATEGORY_DETAIL_MAX_LENGTH} символов`);
      return;
    }

    setSaving(true);
    try {
      const quiz = isEdit
        ? await updateQuizRequest(quizId, {
            ...meta,
            category: buildCategory(meta.categoryBase, meta.categoryDetail),
            rules: {
              quizMode: meta.quizMode,
              visibility: meta.visibility,
              passwordEnabled: meta.visibility === 'private' ? Boolean(meta.passwordEnabled) : false
            },
            timeLimitPerQuestion: Number(meta.timeLimitPerQuestion)
          })
        : await createQuizRequest({
            ...meta,
            category: buildCategory(meta.categoryBase, meta.categoryDetail),
            rules: {
              quizMode: meta.quizMode,
              visibility: meta.visibility,
              passwordEnabled: meta.visibility === 'private' ? Boolean(meta.passwordEnabled) : false
            },
            timeLimitPerQuestion: Number(meta.timeLimitPerQuestion)
          });

      const targetQuizId = quiz.id;

      if (isEdit) {
        const dirtyExistingQuestions = existingQuestions.filter((question) => question.dirty);
        for (const question of dirtyExistingQuestions) {
          await persistExistingQuestion(question);
        }
      }

      for (let qIndex = 0; qIndex < questions.length; qIndex += 1) {
        const q = questions[qIndex];
        if (!q.questionText.trim()) continue;

        const createdQuestion = await addQuestionRequest(targetQuizId, {
          questionText: q.questionText,
          type: q.type,
          selectionType: q.selectionType || 'single',
          scoringMode:
            q.selectionType === 'multiple'
              ? (q.scoringMode || 'all_or_nothing')
              : 'all_or_nothing',
          maxSelections: q.selectionType === 'multiple'
            ? (q.maxSelections === '' ? null : Number(q.maxSelections))
            : 1,
          imageUrl: q.type === 'image' ? q.imageUrl : '',
          points: Number(q.points || 10),
          orderNum: qIndex,
          timeLimit: Number(q.timeLimit || meta.timeLimitPerQuestion || 30)
        });

        for (let oIndex = 0; oIndex < q.options.length; oIndex += 1) {
          const option = q.options[oIndex];
          if (!option.optionText.trim()) continue;
          await addOptionRequest(targetQuizId, createdQuestion.id, {
            optionText: option.optionText,
            isCorrect: Boolean(option.isCorrect),
            points: q.selectionType === 'multiple' && q.scoringMode === 'custom_distribution'
              ? Number(option.points || 0)
              : 0,
            orderNum: oIndex
          });
        }
      }

      toast.success('Квиз сохранён');
      navigate('/dashboard');
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="quiz-editor-page stack-lg">
      <section className="card editor-meta-card home-reveal">
        <div className="row-between">
          <div>
            <span className="hero-badge editor-badge">Конструктор квиза</span>
            <h2>{isEdit ? 'Редактирование квиза' : 'Новый квиз'}</h2>
          </div>
          <Link className="btn ghost" to="/dashboard">Назад</Link>
        </div>
        <p className="muted editor-mode-line">
          Тип квиза: {meta.quizMode === 'individual' ? 'Индивидуальный' : 'Обычный'}
        </p>

        <div className="grid-two editor-meta-grid">
          <label>
            Название
            <input value={meta.title} onChange={(e) => setMeta((p) => ({ ...p, title: e.target.value }))} />
          </label>
          <label>
            Обобщенная категория *
            <select
              value={meta.categoryBase}
              onChange={(e) => setMeta((p) => ({ ...p, categoryBase: e.target.value }))}
              required
            >
              <option value="" disabled>Выберите категорию</option>
              {QUIZ_BASE_CATEGORIES.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
          </label>
          <label>
            Уточнение категории (необязательно)
            <input
              value={meta.categoryDetail}
              onChange={(e) => setMeta((p) => ({ ...p, categoryDetail: e.target.value }))}
              maxLength={CATEGORY_DETAIL_MAX_LENGTH}
              placeholder="Например: футбол"
            />
          </label>
          <p className="muted editor-category-preview">
            Итоговая категория: {buildCategory(meta.categoryBase, meta.categoryDetail) || 'не выбрана'}
          </p>
          <label>
            Доступ
            <select
              value={meta.visibility}
              onChange={(e) =>
                setMeta((p) => ({
                  ...p,
                  visibility: e.target.value,
                  passwordEnabled: e.target.value === 'private' ? p.passwordEnabled : false
                }))
              }
            >
              <option value="public">Публичный</option>
              <option value="private">Приватный</option>
            </select>
          </label>
          {meta.visibility === 'private' ? (
            <label className="checkbox-inline editor-password-toggle">
              <input
                type="checkbox"
                checked={Boolean(meta.passwordEnabled)}
                onChange={(e) => setMeta((p) => ({ ...p, passwordEnabled: e.target.checked }))}
              />
              Установить пароль
            </label>
          ) : null}
        </div>
        <label>
          Описание
          <textarea
            value={meta.description}
            onChange={(e) => setMeta((p) => ({ ...p, description: e.target.value }))}
            rows={3}
          />
        </label>
        <label>
          Лимит времени на вопрос (сек)
          <input
            type="number"
            min={5}
            value={meta.timeLimitPerQuestion}
            onChange={(e) => setMeta((p) => ({ ...p, timeLimitPerQuestion: e.target.value }))}
          />
        </label>
      </section>

      {existingQuestions.length > 0 ? (
        <section className="card editor-section-card home-reveal">
          <h3>Уже сохранённые вопросы</h3>
          {existingQuestions.map((question, qIndex) => (
            <article key={question.id} className="question-card editor-question-card">
              <div className="row-between">
                <strong>Вопрос {qIndex + 1}</strong>
                <span>{toQuestionTypeLabel(question.type)}</span>
              </div>

              <label>
                Текст вопроса
                <input
                  value={question.questionText}
                  onChange={(e) => setExistingQuestionField(question.id, 'questionText', e.target.value)}
                />
              </label>

              <div className="grid-two">
                <label>
                  Тип
                  <select
                    value={question.type}
                    onChange={(e) => setExistingQuestionField(question.id, 'type', e.target.value)}
                  >
                    <option value="text">Текст</option>
                    <option value="image">Изображение</option>
                  </select>
                </label>

                <label>
                  Режим ответа
                  <select
                    value={question.selectionType || 'single'}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      setExistingQuestionField(question.id, 'selectionType', nextType);
                      if (nextType !== 'multiple') {
                        setExistingQuestionField(question.id, 'scoringMode', 'all_or_nothing');
                        setExistingQuestionField(question.id, 'maxSelections', 1);
                        const firstCorrectId = question.options.find((option) => option.isCorrect)?.id;
                        if (firstCorrectId) {
                          setCorrectOptionExisting(question.id, firstCorrectId, true);
                        }
                      } else {
                        setExistingQuestionField(
                          question.id,
                          'maxSelections',
                          question.maxSelections === 1 ? '' : question.maxSelections
                        );
                      }
                    }}
                  >
                    <option value="single">Один ответ</option>
                    <option value="multiple">Несколько ответов</option>
                  </select>
                </label>

                {question.selectionType === 'multiple' ? (
                  <label>
                    Начисление баллов
                    <select
                      value={question.scoringMode || 'all_or_nothing'}
                      onChange={(e) => {
                        const nextMode = e.target.value;
                        setExistingQuestionField(question.id, 'scoringMode', nextMode);

                        if (nextMode === 'custom_distribution') {
                          question.options.forEach((option) => {
                            setExistingOptionField(question.id, option.id, 'isCorrect', false);
                          });
                        }
                      }}
                    >
                      <option value="all_or_nothing">За полностью верный набор</option>
                      <option value="per_option">За каждый верный ответ</option>
                      <option value="custom_distribution">Собственное распределение баллов</option>
                    </select>
                  </label>
                ) : null}

                {!(question.selectionType === 'multiple' && question.scoringMode === 'custom_distribution') ? (
                  <label>
                    {question.selectionType === 'multiple' && question.scoringMode === 'per_option'
                      ? 'Баллов за каждый верный ответ'
                      : 'Баллы'}
                    <input
                      type="number"
                      min={1}
                      value={question.points}
                      onChange={(e) => setExistingQuestionField(question.id, 'points', e.target.value)}
                    />
                  </label>
                ) : null}
              </div>

              {question.selectionType === 'multiple' && question.scoringMode === 'per_option' ? (
                <p className="muted">Баллы начисляются за каждый выбранный верный ответ по значению поля выше.</p>
              ) : null}

              {question.selectionType === 'multiple' ? (
                <label>
                  Максимум выбираемых вариантов
                  <input
                    type="number"
                    min={1}
                    value={question.maxSelections ?? ''}
                    onChange={(e) => setExistingQuestionField(question.id, 'maxSelections', e.target.value)}
                    placeholder="Без ограничения"
                  />
                </label>
              ) : null}

              <label>
                Лимит времени вопроса (сек, пусто = общий)
                <input
                  type="number"
                  min={1}
                  placeholder={`${meta.timeLimitPerQuestion || 30}`}
                  value={question.timeLimit}
                  onChange={(e) => setExistingQuestionField(question.id, 'timeLimit', e.target.value)}
                />
              </label>

              {question.type === 'image' ? (
                <label>
                  URL изображения
                  <input
                    value={question.imageUrl}
                    onChange={(e) => setExistingQuestionField(question.id, 'imageUrl', e.target.value)}
                  />
                </label>
              ) : null}

              <div className="stack">
                <div className="row-between">
                  <strong>Варианты ответа</strong>
                  <button className="btn ghost" onClick={() => addExistingOption(question.id)}>
                    Добавить вариант
                  </button>
                </div>

                {question.options.map((option, oIndex) => (
                  <div key={option.id} className="option-row editor-option-row">
                    <input
                      placeholder={`Вариант ${oIndex + 1}`}
                      value={option.optionText}
                      onChange={(e) =>
                        setExistingOptionField(question.id, option.id, 'optionText', e.target.value)
                      }
                    />
                    <label className="checkbox-inline">
                      <input
                        type={question.selectionType === 'multiple' ? 'checkbox' : 'radio'}
                        name={`correct-existing-${question.id}`}
                        checked={option.isCorrect}
                        onChange={(e) => setCorrectOptionExisting(question.id, option.id, e.target.checked)}
                      />
                      Верный
                    </label>
                    {question.selectionType === 'multiple' && question.scoringMode === 'custom_distribution' ? (
                      <input
                        type="number"
                        min={0}
                        style={{ maxWidth: '6.5rem' }}
                        value={option.points ?? 0}
                        onChange={(e) =>
                          setExistingOptionField(question.id, option.id, 'points', e.target.value)
                        }
                        disabled={question.scoringMode === 'custom_distribution' && !option.isCorrect}
                        placeholder="Баллы"
                      />
                    ) : null}
                    <button
                      className="btn ghost"
                      onClick={() => removeExistingOption(question.id, option.id)}
                    >
                      Удалить
                    </button>
                  </div>
                ))}
              </div>

              <div className="row-between">
                <button
                  className="btn"
                  onClick={() => handleSaveExistingQuestion(question.id)}
                  disabled={savingExistingQuestionId === question.id}
                >
                  {savingExistingQuestionId === question.id ? 'Сохраняем...' : 'Сохранить изменения'}
                </button>
                <button
                  className="btn danger"
                  onClick={() => handleDeleteExistingQuestion(question.id)}
                  disabled={deletingExistingQuestionId === question.id}
                >
                  {deletingExistingQuestionId === question.id ? 'Удаляем...' : 'Удалить вопрос'}
                </button>
              </div>
            </article>
          ))}
        </section>
      ) : null}

      <section className="card stack editor-section-card home-reveal">
        <div className="row-between">
          <h3>Новые вопросы</h3>
          <button className="btn ghost" onClick={addQuestionDraft}>
            Добавить вопрос
          </button>
        </div>

        {questions.map((question, qIndex) => (
          <article key={qIndex} className="question-card editor-question-card">
            <div className="row-between">
              <strong>Новый вопрос {qIndex + 1}</strong>
              <button className="btn ghost" onClick={() => removeQuestionDraft(qIndex)}>
                Удалить
              </button>
            </div>
            <label>
              Текст вопроса
              <input
                value={question.questionText}
                onChange={(e) => setQuestionField(qIndex, 'questionText', e.target.value)}
              />
            </label>
            <div className="grid-two">
              <label>
                Тип
                <select
                  value={question.type}
                  onChange={(e) => setQuestionField(qIndex, 'type', e.target.value)}
                >
                  <option value="text">Текст</option>
                  <option value="image">Изображение</option>
                </select>
              </label>
              <label>
                Режим ответа
                <select
                  value={question.selectionType || 'single'}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    setQuestionField(qIndex, 'selectionType', nextType);
                    if (nextType !== 'multiple') {
                        setQuestionField(qIndex, 'scoringMode', 'all_or_nothing');
                      setQuestionField(qIndex, 'maxSelections', 1);
                      } else {
                        setQuestionField(
                          qIndex,
                          'maxSelections',
                          question.maxSelections === 1 ? '' : question.maxSelections
                        );
                    }
                  }}
                >
                  <option value="single">Один ответ</option>
                  <option value="multiple">Несколько ответов</option>
                </select>
              </label>
              {question.selectionType === 'multiple' ? (
                <label>
                  Начисление баллов
                  <select
                    value={question.scoringMode || 'all_or_nothing'}
                    onChange={(e) => {
                      const nextMode = e.target.value;
                      setQuestionField(qIndex, 'scoringMode', nextMode);

                      if (nextMode === 'custom_distribution') {
                        question.options.forEach((_, optionIndex) => {
                          setOptionField(qIndex, optionIndex, 'isCorrect', false);
                        });
                      }
                    }}
                  >
                    <option value="all_or_nothing">За полностью верный набор</option>
                    <option value="per_option">За каждый верный ответ</option>
                    <option value="custom_distribution">Собственное распределение баллов</option>
                  </select>
                </label>
              ) : null}
              {!(question.selectionType === 'multiple' && question.scoringMode === 'custom_distribution') ? (
                <label>
                  {question.selectionType === 'multiple' && question.scoringMode === 'per_option'
                    ? 'Баллов за каждый верный ответ'
                    : 'Баллы'}
                  <input
                    type="number"
                    min={1}
                    value={question.points}
                    onChange={(e) => setQuestionField(qIndex, 'points', e.target.value)}
                  />
                </label>
              ) : null}
            </div>
            {question.selectionType === 'multiple' && question.scoringMode === 'per_option' ? (
              <p className="muted">Баллы начисляются за каждый выбранный верный ответ по значению поля выше.</p>
            ) : null}
            {question.selectionType === 'multiple' ? (
              <label>
                Максимум выбираемых вариантов
                <input
                  type="number"
                  min={1}
                  value={question.maxSelections ?? ''}
                  onChange={(e) => setQuestionField(qIndex, 'maxSelections', e.target.value)}
                  placeholder="Без ограничения"
                />
              </label>
            ) : null}
            <label>
              Лимит времени вопроса (сек, пусто = общий)
              <input
                type="number"
                min={1}
                placeholder={`${meta.timeLimitPerQuestion || 30}`}
                value={question.timeLimit}
                onChange={(e) => setQuestionField(qIndex, 'timeLimit', e.target.value)}
              />
            </label>
            {question.type === 'image' ? (
              <label>
                URL изображения
                <input
                  value={question.imageUrl}
                  onChange={(e) => setQuestionField(qIndex, 'imageUrl', e.target.value)}
                />
              </label>
            ) : null}

            <div className="stack">
              <div className="row-between">
                <strong>Варианты ответа</strong>
                <button className="btn ghost" onClick={() => addOptionDraft(qIndex)}>
                  Добавить вариант
                </button>
              </div>
              {question.options.map((option, oIndex) => (
                <div key={oIndex} className="option-row editor-option-row">
                  <input
                    placeholder={`Вариант ${oIndex + 1}`}
                    value={option.optionText}
                    onChange={(e) => setOptionField(qIndex, oIndex, 'optionText', e.target.value)}
                  />
                  <label className="checkbox-inline">
                    <input
                      type={question.selectionType === 'multiple' ? 'checkbox' : 'radio'}
                      name={`correct-draft-${qIndex}`}
                      checked={option.isCorrect}
                      onChange={(e) => setCorrectOptionDraft(qIndex, oIndex, e.target.checked)}
                    />
                    Верный
                  </label>
                  {question.selectionType === 'multiple' && question.scoringMode === 'custom_distribution' ? (
                    <input
                      type="number"
                      min={0}
                      style={{ maxWidth: '6.5rem' }}
                      value={option.points ?? 0}
                      onChange={(e) => setOptionField(qIndex, oIndex, 'points', e.target.value)}
                      disabled={question.scoringMode === 'custom_distribution' && !option.isCorrect}
                      placeholder="Баллы"
                    />
                  ) : null}
                  <button className="btn ghost" onClick={() => removeOptionDraft(qIndex, oIndex)}>
                    Удалить
                  </button>
                </div>
              ))}
            </div>
          </article>
        ))}

        <button className="btn" onClick={handleSave} disabled={saving}>
          {saving ? 'Сохраняем...' : 'Сохранить квиз'}
        </button>
      </section>
    </div>
  );
}

export default QuizEditor;
