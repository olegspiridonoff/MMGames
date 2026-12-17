/**
 * API Client — обёртка над fetch с автоматической подстановкой токена,
 * обработкой JSON-ошибок и поддержкой загрузки файлов.
 */

const API_BASE = '/api/v1';

// ============================================================
// Типы
// ============================================================

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  meta?: {
    page?: number;
    per_page?: number;
    total?: number;
    pages?: number;
  };
  errors?: string | null;
  details?: Record<string, string[]> | null;
}

export interface ApiError {
  message: string;
  status: number;
  details?: Record<string, string[]> | null;
}

// ============================================================
// Токен
// ============================================================

const TOKEN_KEY = 'auth_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function removeToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

export function isAuthenticated(): boolean {
  return getToken() !== null;
}

// ============================================================
// Базовый fetch
// ============================================================

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const url = `${API_BASE}${endpoint}`;

  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string>) || {}),
  };

  // Добавляем Authorization, если есть токен
  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
    headers['X-Auth-Token'] = token;
  }

  // Если тело не FormData, добавляем Content-Type
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  // Обработка 401 — токен истёк
  if (response.status === 401) {
    removeToken();
    if (
      window.location.pathname.startsWith('/admin') &&
      !window.location.pathname.includes('/login')
    ) {
      window.location.href = '/admin/login';
    }
  }

  // Обработка пустого ответа (204 No Content)
  if (response.status === 204) {
    return {
      success: true,
      data: null as T,
    };
  }

  // Парсим JSON
  const rawText = await response.text();
  if (!rawText.trim()) {
    if (response.ok) {
      return {
        success: true,
        data: null as T,
      };
    }
    throw {
      message: `HTTP ${response.status}`,
      status: response.status,
    } as ApiError;
  }

  let data: ApiResponse<T>;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw {
      message: 'Invalid JSON response from server',
      status: response.status,
    } as ApiError;
  }

  // Проверяем success
  if (!response.ok || !data.success) {
    throw {
      message: data.errors || `HTTP ${response.status}`,
      status: response.status,
      details: data.details || null,
    } as ApiError;
  }

  return data;
}
// ============================================================
// Методы
// ============================================================

export const api = {
  /**
   * GET запрос
   */
  async get<T>(
    endpoint: string,
    params?: Record<string, string | number | boolean | null | undefined>
  ): Promise<ApiResponse<T>> {
    let url = endpoint;

    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== null && value !== undefined) {
          searchParams.append(key, String(value));
        }
      });
      const qs = searchParams.toString();
      if (qs) {
        url += `?${qs}`;
      }
    }

    return request<T>(url, { method: 'GET' });
  },

  /**
   * POST запрос (JSON)
   */
  async post<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
    return request<T>(endpoint, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    });
  },

  /**
   * PUT запрос (JSON)
   */
  async put<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
    return request<T>(endpoint, {
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
    });
  },

  /**
   * DELETE запрос
   */
  async delete<T>(endpoint: string): Promise<ApiResponse<T>> {
    return request<T>(endpoint, { method: 'DELETE' });
  },

  /**
   * Загрузка файла (multipart/form-data)
   */
  async upload<T>(
    endpoint: string,
    file: File,
    fieldName: string = 'file',
    extraFields?: Record<string, string>
  ): Promise<ApiResponse<T>> {
    const formData = new FormData();
    formData.append(fieldName, file);

    if (extraFields) {
      Object.entries(extraFields).forEach(([key, value]) => {
        formData.append(key, value);
      });
    }

    return request<T>(endpoint, {
      method: 'POST',
      body: formData,
    });
  },

  /**
   * Загрузка нескольких файлов
   */
  async uploadMultiple<T>(
    endpoint: string,
    files: File[],
    fieldName: string = 'files'
  ): Promise<ApiResponse<T>> {
    const formData = new FormData();
    files.forEach((file) => {
      formData.append(`${fieldName}[]`, file);
    });

    return request<T>(endpoint, {
      method: 'POST',
      body: formData,
    });
  },
};

export default api;
