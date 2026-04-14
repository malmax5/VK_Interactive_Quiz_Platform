import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuthStore } from '../store/authStore';
import { getErrorMessage } from '../utils/helpers';

const schema = z.object({
  email: z.string().email('Введите корректный email'),
  password: z.string().min(6, 'Минимум 6 символов')
});

function Login() {
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const isLoading = useAuthStore((state) => state.isLoading);

  const {
    register,
    handleSubmit,
    formState: { errors }
  } = useForm({
    resolver: zodResolver(schema)
  });

  const onSubmit = async (values) => {
    try {
      await login(values);
      toast.success('Вход выполнен');
      navigate('/dashboard');
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  return (
    <section className="auth-page">
      <div className="auth-layout">
        <article className="auth-side">
          <span className="auth-badge">Добро пожаловать обратно</span>
          <h2>Вход в личный кабинет</h2>
          <p>
            Продолжайте создавать квизы, запускать комнаты и отслеживать результаты участников в реальном времени.
          </p>
          <div className="auth-side-list">
            <div>
              <strong>Быстрый старт</strong>
              <span>Доступ к панели организатора сразу после входа.</span>
            </div>
            <div>
              <strong>История сессий</strong>
              <span>Возвращайтесь к прошлым запускам и аналитике.</span>
            </div>
            <div>
              <strong>Управление квизами</strong>
              <span>Публикуйте, редактируйте и проводите игры без лишних шагов.</span>
            </div>
          </div>
        </article>

        <article className="auth-card">
          <h3>Вход</h3>
          <form onSubmit={handleSubmit(onSubmit)} className="stack">
            <label>
              Email
              <input type="email" {...register('email')} />
              {errors.email ? <span className="error-text">{errors.email.message}</span> : null}
            </label>
            <label>
              Пароль
              <input type="password" {...register('password')} />
              {errors.password ? <span className="error-text">{errors.password.message}</span> : null}
            </label>
            <button className="btn" disabled={isLoading} type="submit">
              {isLoading ? 'Входим...' : 'Войти'}
            </button>
          </form>
          <p className="auth-footer-link">
            Нет аккаунта? <Link to="/register">Зарегистрируйтесь</Link>
          </p>
        </article>
      </div>
    </section>
  );
}

export default Login;
