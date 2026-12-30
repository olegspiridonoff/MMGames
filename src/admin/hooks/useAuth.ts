import { useState, useEffect, useCallback } from 'react';
import { api, setToken, removeToken, getToken } from '../../shared/utils/api';

export interface AuthUser {
  role: 'admin' | 'host';
  userId: number;
  login: string;
  displayName: string;
}

const USER_META_KEY = 'auth_user_meta';

export function useAuth() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(!!getToken());
  const [user, setUser] = useState<AuthUser | null>(() => {
    try {
      const raw = localStorage.getItem(USER_META_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const checkAuth = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setIsAuthenticated(false);
      setUser(null);
      setIsLoading(false);
      return;
    }

    try {
      const res = await api.get<any>('/auth/check');
      if (res.data?.valid) {
        const meta: AuthUser = {
          role: res.data.role === 'host' ? 'host' : 'admin',
          userId: Number(res.data.user_id || 0),
          login: res.data.login || 'admin',
          displayName: res.data.display_name || 'Администратор',
        };
        localStorage.setItem(USER_META_KEY, JSON.stringify(meta));
        setUser(meta);
        setIsAuthenticated(true);
      } else {
        removeToken();
        localStorage.removeItem(USER_META_KEY);
        setUser(null);
        setIsAuthenticated(false);
      }
    } catch {
      removeToken();
      localStorage.removeItem(USER_META_KEY);
      setUser(null);
      setIsAuthenticated(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const login = async (password: string, loginInput: string = '') => {
    try {
      const res = await api.post<any>('/auth/login', {
        login: loginInput,
        password,
      });
      if (res.data?.token) {
        setToken(res.data.token);
        const meta: AuthUser = {
          role: res.data.role === 'host' ? 'host' : 'admin',
          userId: Number(res.data.user_id || 0),
          login: res.data.login || 'admin',
          displayName: res.data.display_name || 'Администратор',
        };
        localStorage.setItem(USER_META_KEY, JSON.stringify(meta));
        setUser(meta);
        setIsAuthenticated(true);
        return { success: true };
      }
      return { success: false, error: 'Не удалось получить токен' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Ошибка авторизации' };
    }
  };

  const logout = () => {
    removeToken();
    localStorage.removeItem(USER_META_KEY);
    setUser(null);
    setIsAuthenticated(false);
  };

  return {
    isAuthenticated,
    isLoading,
    user,
    role: user?.role ?? null,
    isAdmin: user?.role === 'admin',
    isHost: user?.role === 'host',
    login,
    logout,
  };
}
