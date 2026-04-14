import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuthStore } from '../store/authStore';
import { getErrorMessage } from '../utils/helpers';

const schema = z.object({
  name: z.string().min(2, 'Минимум 2 символа'),
  email: z.string().email('Введите корректный email'),
  password: z.string().min(6, 'Минимум 6 символов'),
  role: z.enum(['participant', 'organizer'])
});

function Register() {
  const navigate = useNavigate();
  const registerUser = useAuthStore((state) => state.register);
  const isLoading = useAuthStore((state) => state.isLoading);

  const {
    register,
    handleSubmit,
    formState: { errors }
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      role: 'participant'
    }
  });

  const onSubmit = async (values) => {
    try {
      await registerUser(values);
      toast.success('Регистрация успешна');
      navigate('/dashboard');
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  return (
    <section className="auth-page">
      <div className="auth-layout">
        <article className="auth-side">
          <span className="auth-badge">Создайте аккаунт</span>
          <h2>Регистрация на платформе</h2>
          <p>
            Присоединяйтесь как участник или организатор и запускайте интерактивные квизы в один клик.
          </p>
          <div className="auth-side-list">
            <div>
              <strong>Участник</strong>
              <span>Проходите публичные и индивидуальные квизы, следите за прогрессом.</span>
            </div>
            <div>
              <strong>Организатор</strong>
              <span>Создавайте собственные квизы, комнаты и управляйте игровыми сессиями.</span>
            </div>
            <div>
              <strong>Гибкий профиль</strong>
              <span>Роль выбирается на старте и может использоваться в персональном сценарии.</span>
            </div>
          </div>
        </article>

        <article className="auth-card">
          <h3>Регистрация</h3>
          <form onSubmit={handleSubmit(onSubmit)} className="stack">
            <label>
              Имя
              <input {...register('name')} />
              {errors.name ? <span className="error-text">{errors.name.message}</span> : null}
            </label>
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
            <label>
              Роль
              <select {...register('role')}>
                <option value="participant">Участник</option>
                <option value="organizer">Организатор</option>
              </select>
            </label>
            <button className="btn" disabled={isLoading} type="submit">
              {isLoading ? 'Создаём...' : 'Создать аккаунт'}
            </button>
          </form>
          <p className="auth-footer-link">
            Уже есть аккаунт? <Link to="/login">Войдите</Link>
          </p>
        </article>
      </div>
    </section>
  );
}

export default Register;
