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
  video_clip_path?: string | null;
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

  // Быстрое создание трека вручную
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newArtist, setNewArtist] = useState('');
  const [creating, setCreating] = useState(false);

  // Быстрое создание трека по ссылке ВК Видео
  const [vkUrl, setVkUrl] = useState('');
  const [ytdlpSort, setYtdlpSort] = useState('+res:720');
  const [ytdlpOutput, setYtdlpOutput] = useState('%(title)s.%(ext)s');
  const [creatingFromVk, setCreatingFromVk] = useState(false);
  const [vkProgressText, setVkProgressText] = useState('');
  const [fetchingVkMeta, setFetchingVkMeta] = useState(false);
  const [vkConfirmOpen, setVkConfirmOpen] = useState(false);
  const [vkArtist, setVkArtist] = useState('');
  const [vkTitle, setVkTitle] = useState('');


  const loadData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ per_page: '100' });
      if (search.trim()) params.set('search', search.trim());
      if (selectedTheme) params.set('theme_id', selectedTheme);

      const [tracksRes, themesRes] = await Promise.all([
        api.get<any>(`/music-tracks?${params.toString()}`),
        api.get<any>('/themes?category=music'),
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

  const handleFetchVkMeta = async () => {
    if (!vkUrl.trim()) {
      alert('Вставьте ссылку на ролик из ВК Видео');
      return;
    }
    setFetchingVkMeta(true);
    try {
      const res = await api.post<{ artist: string; title: string }>('/music-tracks/preview-vk', {
        vk_url: vkUrl.trim(),
      });
      setVkArtist(res.data?.artist || '');
      setVkTitle(res.data?.title || '');
      setVkConfirmOpen(true);
    } catch (err: any) {
      alert(err.message || 'Не удалось прочитать название видео из VK');
    } finally {
      setFetchingVkMeta(false);
    }
  };

  const handleCreateFromVk = async () => {
    if (!vkUrl.trim()) return;
    if (!vkArtist.trim() || !vkTitle.trim()) {
      alert('Укажите исполнителя и название песни для поиска текста в LRCLIB');
      return;
    }
    setCreatingFromVk(true);
    setVkProgressText(`Создаём «${vkArtist.trim()} — ${vkTitle.trim()}»...`);
    try {
      const startRes = await api.post<{
        track_id: number;
        job_id: string;
        artist: string;
        title: string;
      }>('/music-tracks/create-from-vk', {
        vk_url: vkUrl.trim(),
        artist: vkArtist.trim(),
        title: vkTitle.trim(),
        ytdlp_sort: ytdlpSort.trim(),
        ytdlp_output: ytdlpOutput.trim(),
        theme_ids: selectedTheme ? [Number(selectedTheme)] : [],
      });

      const trackId = startRes.data?.track_id;
      const jobId = startRes.data?.job_id;
      if (!trackId || !jobId) {
        throw new Error('Сервер не вернул ID трека или задачи');
      }

      setVkProgressText(
        `Создан трек «${startRes.data.artist} — ${startRes.data.title}». Скачивание и обработка...`
      );

      await new Promise<void>((resolve, reject) => {
        const timer = window.setInterval(async () => {
          try {
            const stRes = await api.get<{
              status: string;
              step_label?: string;
              error?: string;
            }>(`/music-tracks/${trackId}/import-vk-status?job_id=${encodeURIComponent(jobId)}`);
            const st = stRes.data;
            if (st.step_label) setVkProgressText(st.step_label);
            if (st.status === 'done') {
              window.clearInterval(timer);
              resolve();
            } else if (st.status === 'error') {
              window.clearInterval(timer);
              reject(new Error(st.error || 'Ошибка обработки клипа из VK'));
            }
          } catch (pollErr) {
            window.clearInterval(timer);
            reject(pollErr);
          }
        }, 2500);
      });

      navigate(`/admin/music/${trackId}`);
    } catch (err: any) {
      alert(err.message || 'Ошибка добавления трека по ссылке VK');
    } finally {
      setCreatingFromVk(false);
      setVkProgressText('');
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
        <div className="card p-5 bg-blue-50/50 border-blue-200 space-y-5">
          {isAdmin && (
            <div className="p-4 rounded-xl bg-indigo-50/90 border border-indigo-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-indigo-950">
                  🎬 Добавить по ссылке ВК Видео (автоскачивание + MP3 + Минус/А-капелла + eLRC)
                </h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-6">
                  <label className="label text-xs">Ссылка на видео VK *</label>
                  <input
                    type="url"
                    className="input bg-white text-sm"
                    placeholder="https://vkvideo.ru"
                    value={vkUrl}
                    onChange={(e) => {
                      setVkUrl(e.target.value);
                      setVkConfirmOpen(false);
                    }}
                    disabled={fetchingVkMeta || creatingFromVk}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="label text-xs">Параметр -S</label>
                  <input
                    type="text"
                    className="input bg-white text-sm font-mono"
                    value={ytdlpSort}
                    onChange={(e) => setYtdlpSort(e.target.value)}
                    disabled={fetchingVkMeta || creatingFromVk}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="label text-xs">Параметр -o</label>
                  <input
                    type="text"
                    className="input bg-white text-sm font-mono"
                    value={ytdlpOutput}
                    onChange={(e) => setYtdlpOutput(e.target.value)}
                    disabled={fetchingVkMeta || creatingFromVk}
                  />
                </div>
                <div className="md:col-span-2 flex items-end">
                  <button
                    type="button"
                    onClick={handleFetchVkMeta}
                    disabled={fetchingVkMeta || creatingFromVk || !vkUrl.trim()}
                    className="btn-primary w-full"
                  >
                    {fetchingVkMeta ? '⏳ Читаем...' : '🔍 Проверить'}
                  </button>
                </div>
              </div>

              {vkConfirmOpen && (
                <div className="p-3.5 rounded-xl bg-white border border-indigo-300 space-y-3 shadow-sm">
                  <div className="text-xs font-semibold text-indigo-950">
                    Проверьте исполнителя и название песни (по ним будет искаться текст в LRCLIB):
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                    <div className="md:col-span-4">
                      <label className="label text-xs">Исполнитель *</label>
                      <input
                        type="text"
                        className="input text-sm"
                        value={vkArtist}
                        onChange={(e) => setVkArtist(e.target.value)}
                        disabled={creatingFromVk}
                      />
                    </div>
                    <div className="md:col-span-1 flex justify-center">
                      <button
                        type="button"
                        onClick={() => {
                          const tmp = vkArtist;
                          setVkArtist(vkTitle);
                          setVkTitle(tmp);
                        }}
                        disabled={creatingFromVk}
                        className="btn-secondary btn-sm"
                        title="Поменять местами исполнителя и песню"
                      >
                        ⇄
                      </button>
                    </div>
                    <div className="md:col-span-4">
                      <label className="label text-xs">Название песни *</label>
                      <input
                        type="text"
                        className="input text-sm"
                        value={vkTitle}
                        onChange={(e) => setVkTitle(e.target.value)}
                        disabled={creatingFromVk}
                      />
                    </div>
                    <div className="md:col-span-3">
                      <button
                        type="button"
                        onClick={handleCreateFromVk}
                        disabled={creatingFromVk || !vkArtist.trim() || !vkTitle.trim()}
                        className="btn-success w-full"
                      >
                        {creatingFromVk ? '⏳ Импорт...' : '✅ Подтвердить и запустить'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {creatingFromVk && vkProgressText && (
                <div className="p-2.5 rounded-lg bg-white border border-indigo-300 text-xs font-medium text-indigo-900 flex items-center gap-2">
                  <span className="animate-spin">⚙️</span>
                  <span>{vkProgressText}</span>
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleQuickCreate} className="space-y-3">
            <h3 className="font-semibold text-gray-800">Или создать карточку трека вручную</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="label">Исполнитель *</label>
                <input
                  type="text"
                  className="input bg-white"
                  placeholder="Например: Кино"
                  value={newArtist}
                  onChange={(e) => setNewArtist(e.target.value)}
                  disabled={creatingFromVk}
                  required
                />
              </div>
              <div>
                <label className="label">Название песни *</label>
                <input
                  type="text"
                  className="input bg-white"
                  placeholder="Например: Группа крови"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  disabled={creatingFromVk}
                  required
                />
              </div>
              <div className="flex items-end gap-2">
                <button type="submit" disabled={creating || creatingFromVk} className="btn-primary w-full">
                  {creating ? 'Создание...' : 'Создать вручную'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  disabled={creatingFromVk}
                  className="btn-secondary"
                >
                  Отмена
                </button>
              </div>
            </div>
          </form>
        </div>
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
                        {track.video_clip_path && (
                          <span className="badge bg-indigo-100 text-indigo-800">🎬 Клип</span>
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