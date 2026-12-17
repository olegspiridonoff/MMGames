/**
 * ThemesPage — CRUD тематик с выбором цвета и иконки.
 */

import { useEffect, useState, FormEvent } from 'react';
import { api } from '@/shared/utils/api';
import { Theme, ThemeFormData } from '@/shared/types';

// Популярные цвета для быстрого выбора
const presetColors = [
  '#EF4444', '#F97316', '#F59E0B', '#10B981', '#14B8A6',
  '#3B82F6', '#6366F1', '#8B5CF6', '#EC4899', '#6B7280',
];

// Популярные иконки
const presetIcons = [
  '🎵', '🎶', '🎸', '🎤', '🎬', '🎭', '🎪', '🎯',
  '🎲', '🎰', '🏆', '⭐', '💎', '🔥', '❤️', '🎄',
  '🕺', '💃', '🎹', '🎺', '🎻', '🥁', '🎷', '🎸',
];

export default function ThemesPage() {
  const [themes, setThemes] = useState<Theme[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingTheme, setEditingTheme] = useState<Theme | null>(null);
  const [formData, setFormData] = useState<ThemeFormData>({
    name: '',
    slug: '',
    description: '',
    color: '#3B82F6',
    icon: '🎵',
    sort_order: 0,
    is_active: true,
  });
  const [error, setError] = useState('');

  // Загрузка списка тематик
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

  // Открыть форму создания
  const handleCreate = () => {
    setEditingTheme(null);
    setFormData({
      name: '',
      slug: '',
      description: '',
      color: '#3B82F6',
      icon: '🎵',
      sort_order: themes.length,
      is_active: true,
    });
    setError('');
    setShowForm(true);
  };

  // Открыть форму редактирования
  const handleEdit = (theme: Theme) => {
    setEditingTheme(theme);
    setFormData({
      name: theme.name,
      slug: theme.slug,
      description: theme.description || '',
      color: theme.color,
      icon: theme.icon || '🎵',
      sort_order: theme.sort_order,
      is_active: theme.is_active,
    });
    setError('');
    setShowForm(true);
  };

  // Закрыть форму
  const handleCloseForm = () => {
    setShowForm(false);
    setEditingTheme(null);
    setError('');
  };

  // Сохранение (создание или обновление)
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

  // Удаление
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

  // Переключение активности
  const handleToggleActive = async (theme: Theme) => {
    try {
      await api.put(`/themes/${theme.id}`, { is_active: !theme.is_active });
      await loadThemes();
    } catch (err) {
      alert('Ошибка: ' + (err instanceof Error ? err.message : 'неизвестная ошибка'));
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Заголовок */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Тематики</h1>
          <p className="text-gray-600 mt-1">
            Управление категориями для музыки и фильмов
          </p>
        </div>
        <button onClick={handleCreate} className="btn-primary">
          + Новая тематика
        </button>
      </div>

      {/* Форма создания/редактирования */}
      {showForm && (
        <div className="card">
          <div className="card-header">
            <h2 className="text-lg font-semibold">
              {editingTheme ? 'Редактирование тематики' : 'Новая тематика'}
            </h2>
          </div>
          <form onSubmit={handleSubmit} className="card-body space-y-4">
            {/* Название */}
            <div>
              <label className="label">Название *</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="input"
                placeholder="Например: Дискотека 80-х"
                required
              />
            </div>

            {/* Slug */}
            <div>
              <label className="label">Slug (URL)</label>
              <input
                type="text"
                value={formData.slug}
                onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                className="input"
                placeholder="Автоматически из названия"
              />
              <p className="text-xs text-gray-500 mt-1">
                Оставьте пустым для автогенерации
              </p>
            </div>

            {/* Описание */}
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

            {/* Цвет */}
            <div>
              <label className="label">Цвет</label>
              <div className="flex items-center gap-3">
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

            {/* Иконка */}
            <div>
              <label className="label">Иконка</label>
              <div className="flex items-center gap-3">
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

            {/* Порядок сортировки */}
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

            {/* Активность */}
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="is_active"
                checked={formData.is_active}
                onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                className="w-5 h-5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <label htmlFor="is_active" className="text-sm font-medium text-gray-700">
                Активна (отображается в списке)
              </label>
            </div>

            {/* Ошибка */}
            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                {error}
              </div>
            )}

            {/* Кнопки */}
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

      {/* Список тематик */}
      <div className="card">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th className="w-12">#</th>
                <th>Иконка</th>
                <th>Название</th>
                <th>Slug</th>
                <th>Цвет</th>
                <th>Треки</th>
                <th>Фильмы</th>
                <th>Статус</th>
                <th className="w-32">Действия</th>
              </tr>
            </thead>
            <tbody>
              {themes.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-8 text-gray-500">
                    Нет тематик. Создайте первую!
                  </td>
                </tr>
              ) : (
                themes.map((theme, index) => (
                  <tr key={theme.id}>
                    <td className="text-gray-500">{index + 1}</td>
                    <td className="text-2xl">{theme.icon || '🏷️'}</td>
                    <td className="font-medium">{theme.name}</td>
                    <td className="text-gray-500 font-mono text-sm">{theme.slug}</td>
                    <td>
                      <div
                        className="w-8 h-8 rounded-full border-2 border-white shadow-sm"
                        style={{ backgroundColor: theme.color }}
                      />
                    </td>
                    <td>{theme.track_count ?? '—'}</td>
                    <td>{theme.movie_count ?? '—'}</td>
                    <td>
                      <button
                        onClick={() => handleToggleActive(theme)}
                        className={`badge ${theme.is_active ? 'badge-success' : 'badge-danger'} cursor-pointer hover:opacity-80`}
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
