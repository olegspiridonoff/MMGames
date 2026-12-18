import { useState, FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { api } from '../../shared/utils/api';

type AuthView = 'login' | 'forgot' | 'reset';

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const initialResetToken = searchParams.get('reset_token') || '';

  const [view, setView] = useState<AuthView>(initialResetToken ? 'reset' : 'login');
  const [loginInput, setLoginInput] = useState('');
  const [password, setPassword] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [newPassword, setNewPassword] = useState('');

  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setIsLoading(true);

    const result = await login(password, loginInput.trim());
    if (result.success) {
      navigate('/admin');
    } else {
      setError(result.error || 'Неверный логин или пароль');
    }
    setIsLoading(false);
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setIsLoading(true);
    try {
      const res = await api.post<any>('/auth/forgot-password', { email: emailInput.trim() });
      setInfoMsg(res.data?.message || 'Инструкция отправлена');
    } catch (err: any) {
      setError(err.message || 'Ошибка отправки запроса');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setIsLoading(true);
    try {
      const res = await api.post<any>('/auth/reset-password', {
        token: resetToken.trim(),
        password: newPassword,
      });
      setInfoMsg(res.data?.message || 'Пароль изменён');
      setView('login');
      setPassword('');
    } catch (err: any) {
      setError(err.message || 'Ошибка сброса пароля');
    } finally {
      setIsLoading(false);
    }
  };
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-game-bg via-game-bg-2 to-game-bg-3 p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold text-white mb-2">🎵🎬</h1>
          <h2 className="text-2xl font-bold text-white">Музыкальные и Киноигры</h2>
          <p className="text-gray-400 mt-2">Панель управления</p>
        </div>

        <div className="bg-white rounded-xl shadow-xl p-8">
          {view === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-5">
              <div>
                <label htmlFor="login" className="label">
                  Логин или E-mail ведущего
                </label>
                <input
                  id="login"
                  type="text"
                  value={loginInput}
                  onChange={(e) => setLoginInput(e.target.value)}
                  className="input"
                  placeholder="Логин / e-mail (пусто для входа админа)"
                  autoFocus
                />
              </div>

              <div>
                <div className="flex justify-between items-center">
                  <label htmlFor="password" className="label">
                    Пароль
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setInfoMsg('');
                      setView('forgot');
                    }}
                    className="text-xs text-blue-600 hover:underline mb-1"
                  >
                    Забыли пароль?
                  </button>
                </div>
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input"
                  placeholder="Введите пароль"
                  required
                />
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                  {error}
                </div>
              )}
              {infoMsg && (
                <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg text-sm">
                  {infoMsg}
                </div>
              )}

              <button type="submit" disabled={isLoading || !password} className="btn-primary w-full">
                {isLoading ? 'Вход...' : 'Войти'}
              </button>
            </form>
          )}

          {view === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-5">
              <h3 className="text-lg font-bold text-gray-900">Восстановление пароля</h3>
              <div>
                <label className="label">Ваш E-mail</label>
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="input"
                  placeholder="host@example.com"
                  required
                />
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                  {error}
                </div>
              )}
              {infoMsg && (
                <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg text-sm">
                  {infoMsg}
                </div>
              )}

              <button type="submit" disabled={isLoading} className="btn-primary w-full">
                {isLoading ? 'Отправка...' : 'Восстановить пароль'}
              </button>

              <div className="flex justify-between text-xs pt-2">
                <button type="button" onClick={() => setView('login')} className="text-gray-600 hover:underline">
                  ← Назад ко входу
                </button>
                <button type="button" onClick={() => setView('reset')} className="text-blue-600 hover:underline">
                  У меня уже есть код сброса
                </button>
              </div>
            </form>
          )}

          {view === 'reset' && (
            <form onSubmit={handleResetSubmit} className="space-y-5">
              <h3 className="text-lg font-bold text-gray-900">Установка нового пароля</h3>
              <div>
                <label className="label">Код / токен сброса</label>
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="input font-mono text-xs"
                  placeholder="Вставьте код из письма или от администратора"
                  required
                />
              </div>
              <div>
                <label className="label">Новый пароль (минимум 6 символов)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="input"
                  minLength={6}
                  required
                />
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                  {error}
                </div>
              )}

              <button type="submit" disabled={isLoading} className="btn-primary w-full">
                {isLoading ? 'Сохранение...' : 'Сохранить новый пароль'}
              </button>

              <button type="button" onClick={() => setView('login')} className="text-xs text-gray-600 hover:underline">
                ← Назад ко входу
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
