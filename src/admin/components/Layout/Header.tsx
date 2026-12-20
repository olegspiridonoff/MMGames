/**
 * Header — верхняя панель админ-панели.
 */

import { useAuth } from '../../hooks/useAuth';
import { useNavigate, useLocation } from 'react-router-dom';

interface HeaderProps {
  title?: string;
}

export default function Header({ title }: HeaderProps) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  const path = location.pathname;
  const musicMatch = path.match(/^\/admin\/music\/(\d+)/);
  const movieMatch = path.match(/^\/admin\/movies\/(\d+)/);

  let gameHref = '/game/quiz/preview';
  let gameLabel = '🎮 Игровой экран ↗';

  if (musicMatch) {
    gameHref = `/game/quiz/preview?trackId=${musicMatch[1]}`;
    gameLabel = '🎮 Предпросмотр вопросов трека ↗';
  } else if (movieMatch) {
    gameHref = `/game/quiz/preview?movieId=${movieMatch[1]}`;
    gameLabel = '🎮 Предпросмотр вопросов фильма ↗';
  } else if (path.startsWith('/admin/lotto')) {
    gameHref = '/game/lotto/preview';
  } else if (path.startsWith('/admin/melody')) {
    gameHref = '/game/melody/preview';
  } else if (path.startsWith('/admin/jeopardy')) {
    gameHref = '/game/jeopardy/preview';
  } else if (path.startsWith('/admin/voice')) {
    gameHref = '/game/voice/preview';
  } else if (path.startsWith('/admin/quiz')) {
    gameHref = '/game/quiz/preview';
  }

  return (
    <header className="h-16 bg-white border-b border-gray-200 flex items-center justify-between px-6">
      <div>
        {title && <h1 className="text-xl font-semibold text-gray-800">{title}</h1>}
      </div>

      <div className="flex items-center gap-4">
        <a
          href={gameHref}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-blue-600 hover:text-blue-800 font-medium"
        >
          {gameLabel}
        </a>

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
