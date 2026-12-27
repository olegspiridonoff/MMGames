/**
 * ThemesPage — CRUD тематик с разделением на Музыку и Кино.
 */

import { useEffect, useState, FormEvent } from 'react';
import { api } from '@/shared/utils/api';
import { Theme, ThemeCategory, ThemeFormData } from '@/shared/types';

const presetColors = [
  '#EF4444', '#F97316', '#F59E0B', '#10B981', '#14B8A6',
  '#3B82F6', '#6366F1', '#8B5CF6', '#EC4899', '#6B7280',
];

const presetIcons = [
  '🎵', '🎶', '🎸', '🎤', '🎬', '🎭', '🎪', '🎯',
  '🎲', '🎰', '🏆', '⭐', '💎', '🔥', '❤️', '🎄',
  '🕺', '💃', '🎹', '🎺', '🎻', '🥁', '🎷', '📽️',
  '💥', '🤟', '💪', '🦸', '🧙', '💏', '💐', '🤡',
  '👻', '👽', '🤖', '🎞', '📺', '🎼', '🎙', '💣',
];

export default function ThemesPage() {
  const [themes, setThemes] = useState<Theme[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<'all' | ThemeCategory>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingTheme, setEditingTheme] = useState<Theme | null>(null);
  const [formData, setFormData] = useState<ThemeFormData>({
    name: '',
    slug: '',
    category: 'music',
    description: '',
    color: '#3B82F6',
    icon: '🎵',
    sort_order: 0,
    is_active: true,
  });
  const [error, setError] = useState('');

  useEffect(() => {
    loadThemes();
  }, []);

  const loadThemes = async () => {
    try {
      const response = await api.get<Theme[]>('/themes');
      setThemes(response.data || []);
    } catch (err) {
      console.error('Failed to load themes:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreate = () => {
    const defaultCat: ThemeCategory = categoryFilter === 'movie' ? 'movie' : 'music';
    setEditingTheme(null);
    setFormData({
      name: '',
      slug: '',
      category: defaultCat,
      description: '',
      color: defaultCat === 'movie' ? '#8B5CF6' : '#3B82F6',
      icon: defaultCat === 'movie' ? '🎬' : '🎵',
      sort_order: themes.length,
      is_active: true,
    });
    setError('');
    setShowForm(true);
  };

  const handleEdit = (theme: Theme) => {
    setEditingTheme(theme);
    setFormData({
      name: theme.name,
      slug: theme.slug,
      category: theme.category || 'music',
      description: theme.description || '',
      color: theme.color,
      icon: theme.icon || (theme.category === 'movie' ? '🎬' : '🎵'),
      sort_order: theme.sort_order,
      is_active: Boolean(theme.is_active),
    });
    setError('');
    setShowForm(true);
  };

  const handleCloseForm = () => {
    setShowForm(false);
    setEditingTheme(null);
    setError('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!formData.name.trim()) {
      setError('Название обязательно');
      return;
    }

    try {
      if (editingTheme) {
        await api.put(`/themes/${editingTheme.id}`, formData);
      } else {
        await api.post('/themes', formData);
      }

      await loadThemes();
      handleCloseForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения');
    }
  };

  const handleDelete = async (theme: Theme) => {
    if (!confirm(`Удалить тематику "${theme.name}"?`)) {
      return;
    }

    try {
      await api.delete(`/themes/${theme.id}`);
      await loadThemes();
    } catch (err) {
      alert('Ошибка удаления: ' + (err instanceof Error ? err.message : 'неизвестная ошибка'));
    }
  };

  const handleToggleActive = async (theme: Theme) => {
    try {
      await api.put(`/themes/${theme.id}`, { is_active: theme.is_active ? 0 : 1 });
      await loadThemes();
    } catch (err) {
      alert('Ошибка: ' + (err instanceof Error ? err.message : 'неизвестная ошибка'));
    }
  };

  const filteredThemes = themes.filter((t) =>
    categoryFilter === 'all' ? true : (t.category || 'music') === categoryFilter
  );

  const musicCount = themes.filter((t) => (t.category || 'music') === 'music').length;
  const movieCount = themes.filter((t) => t.category === 'movie').length;
  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Тематики</h1>
          <p className="text-gray-600 mt-1">
            Управление категориями отдельно для музыки и фильмов
          </p>
        </div>
        <button onClick={handleCreate} className="btn-primary">
          + Новая тематика
        </button>
      </div>

      {/* Фильтр по принадлежности */}
      <div className="flex gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            categoryFilter === 'all'
              ? 'bg-gray-900 text-white'
              : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
          }`}
        >
          Все ({themes.length})
        </button>
        <button
          type="button"
          onClick={() => setCategoryFilter('music')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            categoryFilter === 'music'
              ? 'bg-blue-600 text-white'
              : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
          }`}
        >
          🎵 Музыка ({musicCount})
        </button>
        <button
          type="button"
          onClick={() => setCategoryFilter('movie')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            categoryFilter === 'movie'
              ? 'bg-purple-600 text-white'
              : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
          }`}
        >
          🎬 Кино ({movieCount})
        </button>
      </div>

      {showForm && (
        <div className="card">
          <div className="card-header">
            <h2 className="text-lg font-semibold">
              {editingTheme ? 'Редактирование тематики' : 'Новая тематика'}
            </h2>
          </div>
          <form onSubmit={handleSubmit} className="card-body space-y-4">
            <div>
              <label className="label">Принадлежность *</label>
              <div className="grid grid-cols-2 gap-3 max-w-md">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, category: 'music' })}
                  className={`py-2.5 px-4 rounded-lg border-2 font-medium flex items-center justify-center gap-2 transition-all ${
                    formData.category === 'music'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  <span>🎵</span> Музыка
                </button>
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, category: 'movie' })}
                  className={`py-2.5 px-4 rounded-lg border-2 font-medium flex items-center justify-center gap-2 transition-all ${
                    formData.category === 'movie'
                      ? 'border-purple-600 bg-purple-50 text-purple-700'
                      : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  <span>🎬</span> Кино
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="label">Название *</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="input"
                  placeholder="Например: Дискотека 80-х или Комедии Гайдая"
                  required
                />
              </div>

              <div>
                <label className="label">Slug (URL)</label>
                <input
                  type="text"
                  value={formData.slug}
                  onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                  className="input"
                  placeholder="Автоматически из названия"
                />
              </div>
            </div>

            <div>
              <label className="label">Описание</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="textarea"
                placeholder="Краткое описание тематики"
                rows={2}
              />
            </div>

            <div>
              <label className="label">Цвет</label>
              <div className="flex items-center gap-3 flex-wrap">
                <input
                  type="color"
                  value={formData.color}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                  className="w-12 h-10 rounded cursor-pointer"
                />
                <input
                  type="text"
                  value={formData.color}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                  className="input w-32 font-mono"
                  placeholder="#3B82F6"
                />
                <div className="flex gap-1 flex-wrap">
                  {presetColors.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setFormData({ ...formData, color })}
                      className="w-7 h-7 rounded-full border-2 border-white shadow-sm hover:scale-110 transition-transform"
                      style={{ backgroundColor: color }}
                      title={color}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="label">Иконка</label>
              <div className="flex items-center gap-3 flex-wrap">
                <input
                  type="text"
                  value={formData.icon}
                  onChange={(e) => setFormData({ ...formData, icon: e.target.value })}
                  className="input w-20 text-center text-2xl"
                  maxLength={4}
                />
                <div className="flex gap-1 flex-wrap">
                  {presetIcons.map((icon) => (
                    <button
                      key={icon}
                      type="button"
                      onClick={() => setFormData({ ...formData, icon })}
                      className="w-9 h-9 rounded border border-gray-200 hover:bg-gray-100 text-xl flex items-center justify-center"
                    >
                      {icon}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-6 flex-wrap">
              <div>
                <label className="label">Порядок сортировки</label>
                <input
                  type="number"
                  value={formData.sort_order}
                  onChange={(e) => setFormData({ ...formData, sort_order: parseInt(e.target.value) || 0 })}
                  className="input w-32"
                  min={0}
                />
              </div>

              <div className="flex items-center gap-3 pt-5">
                <input
                  type="checkbox"
                  id="is_active"
                  checked={formData.is_active}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                  className="w-5 h-5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <label htmlFor="is_active" className="text-sm font-medium text-gray-700">
                  Активна (отображается в списках)
                </label>
              </div>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                {error}
              </div>
            )}

            <div className="flex gap-3 pt-4">
              <button type="submit" className="btn-primary">
                {editingTheme ? 'Сохранить' : 'Создать'}
              </button>
              <button type="button" onClick={handleCloseForm} className="btn-secondary">
                Отмена
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th className="w-12">#</th>
                <th>Иконка</th>
                <th>Категория</th>
                <th>Название</th>
                <th>Slug</th>
                <th>Цвет</th>
                <th>Контент</th>
                <th>Статус</th>
                <th className="w-32">Действия</th>
              </tr>
            </thead>
            <tbody>
              {filteredThemes.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-8 text-gray-500">
                    Нет тематик в выбранной категории.
                  </td>
                </tr>
              ) : (
                filteredThemes.map((theme, index) => {
                  const isMovie = theme.category === 'movie';
                  return (
                    <tr key={theme.id}>
                      <td className="text-gray-500">{index + 1}</td>
                      <td className="text-2xl">{theme.icon || (isMovie ? '🎬' : '🎵')}</td>
                      <td>
                        <span
                          className={`badge ${
                            isMovie
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {isMovie ? '🎬 Кино' : '🎵 Музыка'}
                        </span>
                      </td>
                      <td className="font-medium">{theme.name}</td>
                      <td className="text-gray-500 font-mono text-sm">{theme.slug}</td>
                      <td>
                        <div
                          className="w-8 h-8 rounded-full border-2 border-white shadow-sm"
                          style={{ backgroundColor: theme.color }}
                        />
                      </td>
                      <td className="text-sm text-gray-600">
                        {isMovie
                          ? `🎬 ${theme.movie_count ?? 0} фильмов`
                          : `🎵 ${theme.track_count ?? 0} треков`}
                      </td>
                      <td>
                        <button
                          onClick={() => handleToggleActive(theme)}
                          className={`badge ${
                            theme.is_active ? 'badge-success' : 'badge-danger'
                          } cursor-pointer hover:opacity-80`}
                        >
                          {theme.is_active ? 'Активна' : 'Скрыта'}
                        </button>
                      </td>
                      <td>
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleEdit(theme)}
                            className="text-blue-600 hover:text-blue-800"
                            title="Редактировать"
                          >
                            ✏️
                          </button>
                          <button
                            onClick={() => handleDelete(theme)}
                            className="text-red-600 hover:text-red-800"
                            title="Удалить"
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
