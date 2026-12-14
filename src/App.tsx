/**
 * App — корневой компонент с роутингом.
 */

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import AdminLayout from './admin/components/Layout/AdminLayout';
import LoginPage from './admin/pages/LoginPage';
import Dashboard from './admin/pages/Dashboard';
import ThemesPage from './admin/pages/ThemesPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Корневой редирект */}
        <Route path="/" element={<Navigate to="/admin" replace />} />

        {/* Страница входа */}
        <Route path="/admin/login" element={<LoginPage />} />

        {/* Админ-панель */}
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="themes" element={<ThemesPage />} />
          {/* TODO: добавить остальные страницы в следующих частях */}
          <Route path="music" element={<PlaceholderPage title="Музыка" />} />
          <Route path="movies" element={<PlaceholderPage title="Фильмы" />} />
          <Route path="quiz" element={<PlaceholderPage title="Квиз" />} />
          <Route path="lotto" element={<PlaceholderPage title="Лото" />} />
          <Route path="melody" element={<PlaceholderPage title="Мелодия" />} />
          <Route path="jeopardy" element={<PlaceholderPage title="Своя игра" />} />
          <Route path="voice" element={<PlaceholderPage title="Шоу Голос" />} />
          <Route path="settings" element={<PlaceholderPage title="Настройки" />} />
        </Route>

        {/* Игровой экран (будет в Этапе 6) */}
        <Route path="/game/*" element={<PlaceholderPage title="Игровой экран" isGame />} />

        {/* Панель жюри (будет в Этапе 6) */}
        <Route path="/jury/*" element={<PlaceholderPage title="Панель жюри" />} />

        {/* 404 */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}

/**
 * Заглушка для страниц, которые будут реализованы позже.
 */
function PlaceholderPage({ title, isGame = false }: { title: string; isGame?: boolean }) {
  return (
    <div className={isGame ? 'game-screen flex items-center justify-center' : 'flex items-center justify-center h-96'}>
      <div className={isGame ? 'text-center' : 'card p-12 text-center'}>
        <div className="text-6xl mb-4">🚧</div>
        <h2 className={isGame ? 'text-3xl font-bold text-white' : 'text-2xl font-bold text-gray-900'}>
          {title}
        </h2>
        <p className={isGame ? 'text-gray-300 mt-2' : 'text-gray-600 mt-2'}>
          Будет реализовано на Этапе 5–6
        </p>
      </div>
    </div>
  );
}

/**
 * Страница 404.
 */
function NotFoundPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100">
      <div className="text-center">
        <div className="text-8xl mb-4">404</div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Страница не найдена</h1>
        <p className="text-gray-600 mb-6">Запрошенная страница не существует</p>
        <a href="/admin" className="btn-primary">
          Вернуться в админку
        </a>
      </div>
    </div>
  );
}
