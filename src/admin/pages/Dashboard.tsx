/**
 * Dashboard — главная страница админ-панели.
 */

import { useEffect, useState } from 'react';
import { api } from '@/shared/utils/api';
import { Link } from 'react-router-dom';

interface Stats {
  themes: number;
  tracks: number;
  movies: number;
  quizSessions: number;
  lottoSessions: number;
  melodySessions: number;
  jeopardyPacks: number;
  voiceSessions: number;
}

export default function Dashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const loadStats = async () => {
      try {
        // Загружаем статистику параллельно
        const [themes, tracks, movies] = await Promise.all([
          api.get<unknown[]>('/themes'),
          api.get<{ meta: { total: number } }>('/music-tracks', { per_page: 1 }),
          api.get<{ meta: { total: number } }>('/movies', { per_page: 1 }),
        ]);

        setStats({
          themes: themes.data?.length || 0,
          tracks: tracks.meta?.total || 0,
          movies: movies.meta?.total || 0,
          quizSessions: 0,
          lottoSessions: 0,
          melodySessions: 0,
          jeopardyPacks: 0,
          voiceSessions: 0,
        });
      } catch (error) {
        console.error('Failed to load stats:', error);
      } finally {
        setIsLoading(false);
      }
    };

    loadStats();
  }, []);

  const quickLinks = [
    { to: '/admin/themes', label: 'Тематики', icon: '🏷️', color: 'bg-purple-500' },
    { to: '/admin/music', label: 'Музыка', icon: '🎵', color: 'bg-pink-500' },
    { to: '/admin/movies', label: 'Фильмы', icon: '🎬', color: 'bg-blue-500' },
    { to: '/admin/quiz', label: 'Квиз', icon: '❓', color: 'bg-green-500' },
    { to: '/admin/lotto', label: 'Лото', icon: '🎱', color: 'bg-yellow-500' },
    { to: '/admin/melody', label: 'Мелодия', icon: '🎶', color: 'bg-indigo-500' },
    { to: '/admin/jeopardy', label: 'Своя игра', icon: '💰', color: 'bg-amber-500' },
    { to: '/admin/voice', label: 'Шоу Голос', icon: '🎤', color: 'bg-red-500' },
  ];

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Заголовок */}
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Добро пожаловать!</h1>
        <p className="text-gray-600 mt-2">
          Панель управления «Музыкальные и Киноигры»
        </p>
      </div>

      {/* Статистика */}
      {stats && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="card">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500">Тематики</p>
                  <p className="text-3xl font-bold text-gray-900">{stats.themes}</p>
                </div>
                <span className="text-4xl">🏷️</span>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500">Музыкальные треки</p>
                  <p className="text-3xl font-bold text-gray-900">{stats.tracks}</p>
                </div>
                <span className="text-4xl">🎵</span>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500">Фильмы</p>
                  <p className="text-3xl font-bold text-gray-900">{stats.movies}</p>
                </div>
                <span className="text-4xl">🎬</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Быстрые ссылки */}
      <div>
        <h2 className="text-xl font-semibold text-gray-900 mb-4">Быстрый доступ</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {quickLinks.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="card hover:shadow-md transition-shadow group"
            >
              <div className="card-body flex flex-col items-center text-center py-8">
                <div className={`w-16 h-16 ${link.color} rounded-full flex items-center justify-center text-3xl mb-3 group-hover:scale-110 transition-transform`}>
                  {link.icon}
                </div>
                <span className="font-medium text-gray-800">{link.label}</span>
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Информация */}
      <div className="card bg-blue-50 border-blue-200">
        <div className="card-body">
          <h3 className="font-semibold text-blue-900 mb-2">💡 Подсказка</h3>
          <p className="text-blue-800 text-sm">
            Для проведения игры перейдите на{' '}
            <a href="/game" target="_blank" rel="noopener noreferrer" className="underline font-medium">
              Игровой экран
            </a>{' '}
            и выберите нужный режим. Все настройки и пакеты игр создаются в админ-панели.
          </p>
        </div>
      </div>
    </div>
  );
}
