/**
 * Типы для сущности Theme (Тематика/Категория).
 */

export interface Theme {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  color: string;
  icon: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  // Дополнительные поля (при загрузке с show)
  track_count?: number;
  movie_count?: number;
}

export interface ThemeFormData {
  name: string;
  slug?: string;
  description?: string;
  color?: string;
  icon?: string;
  sort_order?: number;
  is_active?: boolean;
}
