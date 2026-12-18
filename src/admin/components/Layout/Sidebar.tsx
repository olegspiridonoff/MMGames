/**
 * Sidebar — боковая навигация админ-панели с учётом роли (admin / host).
 */

import { NavLink } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  adminOnly?: boolean;
}

const navItems: NavItem[] = [
  { to: '/admin', label: 'Главная', icon: '🏠' },
  { to: '/admin/themes', label: 'Тематики', icon: '🏷️' },
  { to: '/admin/music', label: 'Музыка', icon: '🎵' },
  { to: '/admin/movies', label: 'Фильмы', icon: '🎬' },
  { to: '/admin/quiz', label: 'Квиз', icon: '❓' },
  { to: '/admin/lotto', label: 'Лото', icon: '🎱' },
  { to: '/admin/melody', label: 'Мелодия', icon: '🎶' },
  { to: '/admin/jeopardy', label: 'Своя игра', icon: '💰' },
  { to: '/admin/voice', label: 'Шоу Голос', icon: '🎤' },
  { to: '/admin/users', label: 'Ведущие', icon: '👥', adminOnly: true },
  { to: '/admin/settings', label: 'Настройки', icon: '⚙️', adminOnly: true },
];

export default function Sidebar() {
  const { isAdmin, user } = useAuth();

  const visibleItems = navItems.filter((item) => !item.adminOnly || isAdmin);

  return (
    <aside className="w-64 bg-gray-900 text-white min-h-screen flex flex-col">
      <div className="p-6 border-b border-gray-800">
        <h1 className="text-xl font-bold flex items-center gap-2">
          <span>🎵🎬</span>
          <span>МузКиноИгры</span>
        </h1>
        <p className="text-xs text-blue-300 mt-1.5 font-medium truncate">
          {user?.displayName || 'Администратор'} ({isAdmin ? 'Админ' : 'Ведущий'})
        </p>
      </div>

      <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
        {visibleItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/admin'}
            className={({ isActive }) =>
              `flex items-center gap-3 px-4 py-2.5 rounded-lg transition-colors ${
                isActive
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-300 hover:bg-gray-800 hover:text-white'
              }`
            }
          >
            <span className="text-lg">{item.icon}</span>
            <span className="font-medium">{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="p-4 border-t border-gray-800">
        <a
          href="/game"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 px-4 py-2.5 rounded-lg text-gray-300 hover:bg-gray-800 hover:text-white transition-colors"
        >
          <span className="text-lg">🎮</span>
          <span className="font-medium">Игровой экран</span>
        </a>
      </div>
    </aside>
  );
}
