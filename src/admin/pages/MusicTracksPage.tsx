import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../shared/utils/api';
import { useAuth } from '../hooks/useAuth';

interface Theme {
  id: number;
  name: string;
  color: string;
}

interface MusicTrack {
  id: number;
  title: string;
  artist: string;
  album?: string;
  release_year?: number;
  full_track_path?: string;
  has_quiz_questions: number;
  has_melody_midi: number;
  has_voice_show: number;
  created_by_user_id?: number | null;
  is_public?: number;
  author_name?: string | null;
}

export default function MusicTracksPage() {
  const navigate = useNavigate();
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [themes, setThemes] = useState<Theme[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedTheme, setSelectedTheme] = useState<string>('');
  const { isAdmin, user } = useAuth();

  // Быстрое создание трека
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newArtist, setNewArtist] = useState('');
  const [creating, setCreating] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ per_page: '100' });
      if (search.trim()) params.set('search', search.trim());
      if (selectedTheme) params.set('theme_id', selectedTheme);

      const [tracksRes, themesRes] = await Promise.all([
        api.get<any>(`/music-tracks?${params.toString()}`),
        api.get<any>('/themes'),
      ]);

      setTracks(tracksRes.data || []);
      setThemes(themesRes.data || []);
    } catch (err) {
      console.error(err);
      alert('Ошибка загрузки треков');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedTheme]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadData();
  };

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newArtist.trim()) return;
    setCreating(true);
    try {
      const res = await api.post<any>('/music-tracks', {
        title: newTitle.trim(),
        artist: newArtist.trim(),
        theme_ids: selectedTheme ? [Number(selectedTheme)] : [],
      });
      if (res.data?.id) {
        navigate(`/admin/music/${res.data.id}`);
      }
    } catch (err: any) {
      alert(err.message || 'Ошибка при создании трека');
    } finally {
      setCreating(false);
    }
  };
  const handlePublish = async (id: number, title: string) => {
    if (!confirm(`Перенести трек «${title}» в общий пул для всех ведущих?`)) return;
    try {
      await api.post<any>(`/music-tracks/${id}/publish`);
      setTracks((prev) => prev.map((t) => (t.id === id ? { ...t, is_public: 1 } : t)));
    } catch (err: any) {
      alert(err.message || 'Ошибка публикации');
    }
  };

  const handleDelete = async (id: number, title: string) => {
    if (!confirm(`Удалить трек «${title}» и все его файлы?`)) return;
    try {
      await api.delete(`/music-tracks/${id}`);
      setTracks((prev) => prev.filter((t) => t.id !== id));
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Музыкальная база</h1>
          <p className="text-sm text-gray-500">Треки, аудиофайлы и вопросы для музыкального квиза</p>
        </div>
        <button
          onClick={() => setShowCreate(!showCreate)}
          className="btn-primary"
        >
          + Добавить трек
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleQuickCreate} className="card p-4 bg-blue-50/50 border-blue-200">
          <h3 className="font-semibold text-gray-800 mb-3">Новый музыкальный трек</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="label">Исполнитель *</label>
              <input
                type="text"
                className="input"
                placeholder="Например: Кино"
                value={newArtist}
                onChange={(e) => setNewArtist(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label">Название песни *</label>
              <input
                type="text"
                className="input"
                placeholder="Например: Группа крови"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                required
              />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" disabled={creating} className="btn-primary w-full">
                {creating ? 'Создание...' : 'Создать и перейти к файлам'}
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

      {/* Фильтры */}
      <div className="card p-4">
        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <input
            type="text"
            className="input"
            placeholder="Поиск по исполнителю или названию..."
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

      {/* Таблица треков */}
      <div className="card">
        {loading ? (
          <div className="p-8 text-center text-gray-500">Загрузка треков...</div>
        ) : tracks.length === 0 ? (
          <div className="p-8 text-center text-gray-500">
            Треков пока нет. Нажмите «+ Добавить трек», чтобы наполнить базу.
          </div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Исполнитель / Песня</th>
                  <th>Год</th>
                  <th>Медиа и режимы</th>
                  <th className="text-right">Действия</th>
                </tr>
              </thead>
              <tbody>
                {tracks.map((track) => (
                  <tr key={track.id}>
                    <td>
                      <div className="font-semibold text-gray-900">{track.artist}</div>
                      <div className="text-sm text-gray-600">{track.title}</div>
                    </td>
                    <td className="text-sm text-gray-500">{track.release_year || '—'}</td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        {Number(track.is_public ?? 1) === 0 && (
                          <span className="badge bg-purple-100 text-purple-800">
                            🔒 Личный{track.author_name ? ` (${track.author_name})` : ''}
                          </span>
                        )}
                        {track.full_track_path ? (
                          <span className="badge-success">MP3</span>
                        ) : (
                          <span className="badge-warning">Нет MP3</span>
                        )}
                        {track.has_quiz_questions ? <span className="badge-info">Квиз</span> : null}
                        {track.has_melody_midi ? <span className="badge-info">MIDI</span> : null}
                      </div>
                    </td>
                    <td className="text-right space-x-2">
                      {isAdmin && Number(track.is_public ?? 1) === 0 && (
                        <button
                          type="button"
                          onClick={() => handlePublish(track.id, `${track.artist} - ${track.title}`)}
                          className="btn-success btn-sm"
                        >
                          🌐 В общий пул
                        </button>
                      )}
                      <Link to={`/admin/music/${track.id}`} className="btn-secondary btn-sm">
                        {isAdmin || Number(track.created_by_user_id) === user?.userId ? 'Настроить' : 'Просмотр'}
                      </Link>
                      {(isAdmin || (Number(track.is_public ?? 1) === 0 && Number(track.created_by_user_id) === user?.userId)) && (
                        <button
                          onClick={() => handleDelete(track.id, `${track.artist} - ${track.title}`)}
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
