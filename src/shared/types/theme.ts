/**
 * Типы для сущности Theme (Тематика/Категория для музыки/кино).
 */

export type ThemeCategory = 'music' | 'movie';

export interface Theme {
  id: number;
  name: string;
  slug: string;
  category: ThemeCategory;
  description?: string | null;
  color: string;
  icon?: string | null;
  sort_order: number;
  is_active: boolean | number;
  track_count?: number;
  movie_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ThemeFormData {
  name: string;
  slug: string;
  category: ThemeCategory;
  description: string;
  color: string;
  icon: string;
  sort_order: number;
  is_active: boolean;
}
