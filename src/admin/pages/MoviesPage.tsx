import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../shared/utils/api';
import { useAuth } from '../hooks/useAuth';

interface Theme {
  id: number;
  name: string;
  color: string;
}

interface Movie {
  id: number;
  title: string;
  director?: string;
  release_year?: number;
  genre?: string;
  video_clip_path?: string;
  screenshot_path?: string;
  has_quiz_questions: number;
  has_lotto_entry: number;
  created_by_user_id?: number | null;
  is_public?: number;
  author_name?: string | null;
}

export default function MoviesPage() {
  const navigate = useNavigate();
  const [movies, setMovies] = useState<Movie[]>([]);
  const [themes, setThemes] = useState<Theme[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedTheme, setSelectedTheme] = useState<string>('');
  const { isAdmin, user } = useAuth();
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDirector, setNewDirector] = useState('');
  const [newYear, setNewYear] = useState('');
  const [creating, setCreating] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ per_page: '100' });
      if (search.trim()) params.set('search', search.trim());
      if (selectedTheme) params.set('theme_id', selectedTheme);

      const [moviesRes, themesRes] = await Promise.all([
        api.get<any>(`/movies?${params.toString()}`),
        api.get<any>('/themes'),
      ]);

      setMovies(moviesRes.data || []);
      setThemes(themesRes.data || []);
    } catch {
      alert('Ошибка загрузки фильмов');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedTheme]);
  
  const handlePublish = async (id: number, title: string) => {
    if (!confirm(`Перенести фильм «${title}» в общий пул для всех ведущих?`)) return;
    try {
      await api.post<any>(`/movies/${id}/publish`);
      setMovies((prev) => prev.map((m) => (m.id === id ? { ...m, is_public: 1 } : m)));
    } catch (err: any) {
      alert(err.message || 'Ошибка публикации');
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadData();
  };

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const res = await api.post<any>('/movies', {
        title: newTitle.trim(),
        director: newDirector.trim() || null,
        release_year: newYear ? Number(newYear) : null,
        theme_ids: selectedTheme ? [Number(selectedTheme)] : [],
      });
      if (res.data?.id) {
        navigate(`/admin/movies/${res.data.id}`);
      }
    } catch (err: any) {
      alert(err.message || 'Ошибка при создании фильма');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number, title: string) => {
    if (!confirm(`Удалить фильм «${title}» и все его файлы и вопросы?`)) return;
    try {
      await api.delete(`/movies/${id}`);
      setMovies((prev) => prev.filter((m) => m.id !== id));
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">База фильмов</h1>
          <p className="text-sm text-gray-500">Фильмы, видеоотрывки, кадры и вопросы для киноквиза</p>
        </div>
        <button onClick={() => setShowCreate(!showCreate)} className="btn-primary">
          + Добавить фильм
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleQuickCreate} className="card p-4 bg-blue-50/50 border-blue-200">
          <h3 className="font-semibold text-gray-800 mb-3">Новый фильм</h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="label">Название фильма *</label>
              <input
                type="text"
                className="input"
                placeholder="Например: Брат"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label">Режиссёр</label>
              <input
                type="text"
                className="input"
                placeholder="Алексей Балабанов"
                value={newDirector}
                onChange={(e) => setNewDirector(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Год выпуска</label>
              <input
                type="number"
                className="input"
                placeholder="1997"
                value={newYear}
                onChange={(e) => setNewYear(e.target.value)}
              />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" disabled={creating} className="btn-primary w-full">
                {creating ? 'Создание...' : 'Создать'}
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="btn-secondary"
              >
                Отмена
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="card p-4">
        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <input
            type="text"
            className="input"
            placeholder="Поиск по названию или режиссёру..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="select"
            value={selectedTheme}
            onChange={(e) => setSelectedTheme(e.target.value)}
          >
            <option value="">Все тематики</option>
            {themes.map((th) => (
              <option key={th.id} value={th.id}>
                {th.name}
              </option>
            ))}
          </select>
          <button type="submit" className="btn-secondary">
            Найти
          </button>
        </form>
      </div>

      <div className="card">
        {loading ? (
          <div className="p-8 text-center text-gray-500">Загрузка фильмов...</div>
        ) : movies.length === 0 ? (
          <div className="p-8 text-center text-gray-500">
            Фильмов пока нет. Нажмите «+ Добавить фильм», чтобы наполнить базу.
          </div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Фильм / Режиссёр</th>
                  <th>Год</th>
                  <th>Медиа и режимы</th>
                  <th className="text-right">Действия</th>
                </tr>
              </thead>
              <tbody>
                {movies.map((movie) => (
                  <tr key={movie.id}>
                    <td>
                      <div className="font-semibold text-gray-900">{movie.title}</div>
                      <div className="text-sm text-gray-600">{movie.director || 'Режиссёр не указан'}</div>
                    </td>
                    <td className="text-sm text-gray-500">{movie.release_year || '—'}</td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        {Number(movie.is_public ?? 1) === 0 && (
                          <span className="badge bg-purple-100 text-purple-800">
                            🔒 Личный{movie.author_name ? ` (${movie.author_name})` : ''}
                          </span>
                        )}
                        {movie.video_clip_path ? (
                          <span className="badge-success">MP4</span>
                        ) : (
                          <span className="badge-warning">Нет видео</span>
                        )}
                        {movie.screenshot_path ? <span className="badge-info">Кадр</span> : null}
                        {movie.has_quiz_questions ? <span className="badge-info">Киноквиз</span> : null}
                      </div>
                    </td>
                    <td className="text-right space-x-2">
                      {isAdmin && Number(movie.is_public ?? 1) === 0 && (
                        <button
                          type="button"
                          onClick={() => handlePublish(movie.id, movie.title)}
                          className="btn-success btn-sm"
                        >
                          🌐 В общий пул
                        </button>
                      )}
                      <Link to={`/admin/movies/${movie.id}`} className="btn-secondary btn-sm">
                        {isAdmin || Number(movie.created_by_user_id) === user?.userId ? 'Настроить' : 'Просмотр'}
                      </Link>
                      {(isAdmin || (Number(movie.is_public ?? 1) === 0 && Number(movie.created_by_user_id) === user?.userId)) && (
                        <button
                          onClick={() => handleDelete(movie.id, movie.title)}
                          className="btn-danger btn-sm"
                        >
                          Удалить
                        </button>
                      )}
                    </td>

                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
