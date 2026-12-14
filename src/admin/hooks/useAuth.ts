/**
 * useAuth — хук для управления авторизацией.
 */

import { useState, useEffect, useCallback } from 'react';
import { api, getToken, setToken, removeToken, isAuthenticated } from '@/shared/utils/api';

interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  role: string | null;
}

interface LoginResult {
  success: boolean;
  error?: string;
}

export function useAuth() {
  const [state, setState] = useState<AuthState>({
    isAuthenticated: isAuthenticated(),
    isLoading: true,
    role: null,
  });

  // Проверяем токен при монтировании
  useEffect(() => {
    const checkAuth = async () => {
      const token = getToken();
      
      if (!token) {
        setState({ isAuthenticated: false, isLoading: false, role: null });
        return;
      }

      try {
        const response = await api.get<{ valid: boolean; role: string }>('/auth/check');
        
        if (response.data.valid) {
          setState({
            isAuthenticated: true,
            isLoading: false,
            role: response.data.role,
          });
        } else {
          removeToken();
          setState({ isAuthenticated: false, isLoading: false, role: null });
        }
      } catch {
        removeToken();
        setState({ isAuthenticated: false, isLoading: false, role: null });
      }
    };

    checkAuth();
  }, []);

  // Вход по паролю
  const login = useCallback(async (password: string): Promise<LoginResult> => {
    try {
      const response = await api.post<{ token: string; role: string }>('/auth/login', { password });
      
      setToken(response.data.token);
      setState({
        isAuthenticated: true,
        isLoading: false,
        role: response.data.role,
      });
      
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Ошибка входа';
      return { success: false, error: message };
    }
  }, []);

  // Выход
  const logout = useCallback(() => {
    removeToken();
    setState({ isAuthenticated: false, isLoading: false, role: null });
  }, []);

  return {
    ...state,
    login,
    logout,
  };
}
