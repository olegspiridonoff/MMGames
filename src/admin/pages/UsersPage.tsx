import React, { useEffect, useState } from 'react';
import { api } from '../../shared/utils/api';

interface HostUser {
  id: number;
  login: string;
  email: string;
  display_name: string;
  role: 'admin' | 'host';
  is_active: number;
  created_at: string;
}

export default function UsersPage() {
  const [users, setUsers] = useState<HostUser[]>([]);
  const [loading, setLoading] = useState(true);

  const [login, setLogin] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const res = await api.get<any>('/users');
      setUsers(res.data || []);
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки списка ведущих');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await api.post<any>('/users', {
        login: login.trim(),
        email: email.trim(),
        display_name: displayName.trim(),
        password,
        role: 'host',
      });
      setLogin('');
      setEmail('');
      setDisplayName('');
      setPassword('');
      await loadUsers();
    } catch (err: any) {
      alert(err.message || 'Ошибка создания учётной записи');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (u: HostUser) => {
    try {
      await api.put<any>(`/users/${u.id}`, { is_active: u.is_active ? 0 : 1 });
      await loadUsers();
    } catch (err: any) {
      alert(err.message || 'Ошибка изменения статуса');
    }
  };

  const handleGenerateResetLink = async (u: HostUser) => {
    try {
      const res = await api.post<any>(`/users/${u.id}/reset-link`);
      const url = res.data?.reset_url;
      if (url) {
        await navigator.clipboard?.writeText(url).catch(() => {});
        prompt(`Ссылка для сброса пароля ведущего «${u.display_name}» (скопирована в буфер):`, url);
      }
    } catch (err: any) {
      alert(err.message || 'Ошибка генерации ссылки');
    }
  };

  const handleDelete = async (u: HostUser) => {
    if (!confirm(`Удалить учётную запись «${u.display_name}» (${u.login})?`)) return;
    try {
      await api.delete(`/users/${u.id}`);
      setUsers((prev) => prev.filter((item) => item.id !== u.id));
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления');
    }
  };
  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Учётные записи ведущих</h1>
        <p className="text-sm text-gray-500">
          Ведущие могут создавать игры, добавлять свои треки (аудио до 2 МБ, без видео) и фильмы (без видео), доступные только им до переноса в общий пул
        </p>
      </div>

      <form onSubmit={handleCreate} className="card p-5 space-y-4">
        <h2 className="font-semibold text-gray-800">Новый ведущий</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="label">Имя ведущего *</label>
            <input
              type="text"
              className="input"
              placeholder="Иван Петров"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label">Логин *</label>
            <input
              type="text"
              className="input"
              placeholder="ivan_host"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label">E-mail *</label>
            <input
              type="email"
              className="input"
              placeholder="ivan@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label">Пароль (от 6 симв.) *</label>
            <input
              type="password"
              className="input"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
        </div>
        <button type="submit" disabled={creating} className="btn-primary">
          {creating ? 'Создание...' : '+ Создать ведущего'}
        </button>
      </form>

      <div className="card">
        {loading ? (
          <div className="p-6 text-gray-500">Загрузка...</div>
        ) : users.length === 0 ? (
          <div className="p-6 text-gray-500">Учётных записей ведущих пока нет.</div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Имя</th>
                  <th>Логин / E-mail</th>
                  <th>Статус</th>
                  <th className="text-right">Действия</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="font-semibold text-gray-900">{u.display_name}</td>
                    <td className="text-sm">
                      <div>{u.login}</div>
                      <div className="text-gray-500 text-xs">{u.email}</div>
                    </td>
                    <td>
                      {u.is_active ? (
                        <span className="badge-success">Активен</span>
                      ) : (
                        <span className="badge-danger">Заблокирован</span>
                      )}
                    </td>
                    <td className="text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => handleGenerateResetLink(u)}
                        className="btn-secondary btn-sm"
                      >
                        🔑 Ссылка сброса
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(u)}
                        className="btn-secondary btn-sm"
                      >
                        {u.is_active ? 'Заблокировать' : 'Разблокировать'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(u)}
                        className="btn-danger btn-sm"
                      >
                        Удалить
                      </button>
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
