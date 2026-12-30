/**
 * App — корневой компонент с роутингом.
 */

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import type { ReactElement } from 'react';
import AdminLayout from './admin/components/Layout/AdminLayout';
import LoginPage from './admin/pages/LoginPage';
import Dashboard from './admin/pages/Dashboard';
import ThemesPage from './admin/pages/ThemesPage';
import MusicTracksPage from './admin/pages/MusicTracksPage';
import MusicTrackEditPage from './admin/pages/MusicTrackEditPage';
import MoviesPage from './admin/pages/MoviesPage';
import MovieEditPage from './admin/pages/MovieEditPage';
import QuizBuilderPage from './admin/pages/QuizBuilderPage';
import QuizGameScreen from './game/pages/QuizGameScreen';
import UsersPage from './admin/pages/UsersPage';
import VoiceShowBuilderPage from './admin/pages/VoiceShowBuilderPage';
import VoiceShowGameScreen from './game/pages/VoiceShowGameScreen';
import VoiceMicMobilePage from './game/pages/VoiceMicMobilePage';
import VoiceJuryPage from './game/pages/VoiceJuryPage';
import LottoBuilderPage from './admin/pages/LottoBuilderPage';
import LottoGameScreen from './game/pages/LottoGameScreen';
import { useAuth } from './admin/hooks/useAuth';


const MelodyGameScreen = () => <PlaceholderPage title="Угадай мелодию — Игровой экран" isGame />;
const JeopardyGameScreen = () => <PlaceholderPage title="Своя игра — Игровой экран" isGame />;

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/admin" replace />} />
        <Route path="/admin/login" element={<LoginPage />} />

        {/* Админ-панель */}
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="themes" element={<ThemesPage />} />
          <Route path="music" element={<MusicTracksPage />} />
          <Route path="music/:id" element={<MusicTrackEditPage />} />
          <Route path="movies" element={<MoviesPage />} />
          <Route path="movies/:id" element={<MovieEditPage />} />
          <Route path="quiz" element={<QuizBuilderPage />} />
          <Route path="lotto" element={<LottoBuilderPage />} />
          <Route path="melody" element={<PlaceholderPage title="Мелодия" />} />
          <Route path="jeopardy" element={<PlaceholderPage title="Своя игра" />} />
          <Route path="voice" element={<VoiceShowBuilderPage />} />
          <Route path="users" element={<AdminOnly><UsersPage /></AdminOnly>} />
          <Route path="settings" element={<PlaceholderPage title="Настройки" />} />
        </Route>

        {/* Игровые экраны */}
        <Route path="/game/quiz/:sessionKey" element={<QuizGameScreen />} />
        <Route path="/game/lotto/:sessionKey" element={<LottoGameScreen />} />
        <Route path="/game/melody/:sessionKey" element={<MelodyGameScreen />} />
        <Route path="/game/jeopardy/:sessionKey" element={<JeopardyGameScreen />} />
        <Route path="/game/voice/:sessionKey" element={<VoiceShowGameScreen />} />
        <Route path="/game/voice/:sessionKey/mic" element={<VoiceMicMobilePage />} />
        <Route path="/game/*" element={<PlaceholderPage title="Игровой экран" isGame />} />

        {/* Панель жюри (смартфоны / планшеты) */}
        <Route path="/jury/:sessionKey" element={<VoiceJuryPage />} />
        <Route path="/jury/*" element={<PlaceholderPage title="Панель жюри" />} />

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}

/** Доступ только для администратора — иначе ведущий уходит на главный дашборд. */
function AdminOnly({ children }: { children: ReactElement }) {
  const { isAdmin, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Загрузка...</p>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return <Navigate to="/admin" replace />;
  }

  return children;
}

function PlaceholderPage({ title, isGame = false }: { title: string; isGame?: boolean }) {
  return (
    <div className={isGame ? 'game-screen flex items-center justify-center' : 'flex items-center justify-center h-96'}>
      <div className={isGame ? 'text-center' : 'card p-12 text-center'}>
        <div className="text-6xl mb-4">🚧</div>
        <h2 className={isGame ? 'text-3xl font-bold text-white' : 'text-2xl font-bold text-gray-900'}>
          {title}
        </h2>
        <p className={isGame ? 'text-gray-300 mt-2' : 'text-gray-600 mt-2'}>
          В разработке
        </p>
      </div>
    </div>
  );
}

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
