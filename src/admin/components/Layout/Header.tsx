/**
 * Header — верхняя панель админ-панели.
 */

import { useAuth } from '../../hooks/useAuth';
import { useNavigate } from 'react-router-dom';

interface HeaderProps {
  title?: string;
}

export default function Header({ title }: HeaderProps) {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  return (
    <header className="h-16 bg-white border-b border-gray-200 flex items-center justify-between px-6">
      {/* Заголовок страницы */}
      <div>
        {title && <h1 className="text-xl font-semibold text-gray-800">{title}</h1>}
      </div>

      {/* Правая часть */}
      <div className="flex items-center gap-4">
        {/* Ссылка на игровой экран */}
        <a
          href="/game"
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-blue-600 hover:text-blue-800 font-medium"
        >
          🎮 Игровой экран ↗
        </a>

        {/* Кнопка выхода */}
        <button
          onClick={handleLogout}
          className="btn-secondary btn-sm"
        >
          Выйти
        </button>
      </div>
    </header>
  );
}
