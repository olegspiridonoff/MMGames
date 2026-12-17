/**
 * Типы для сущности Movie (Фильм).
 */

import { Theme } from './theme';

export interface Movie {
  id: number;
  title: string;
  director: string | null;
  main_cast: string | null;
  release_year: number | null;
  genre: string | null;
  imdb_url: string | null;
  kinopoisk_url: string | null;
  duration_seconds: number | null;
  
  // Медиафайлы
  video_clip_path: string | null;
  screenshot_path: string | null;
  
  // Флаги
  has_quiz_questions: boolean;
  has_lotto_entry: boolean;
  
  notes: string | null;
  created_at: string;
  updated_at: string;
  
  // Связанные данные
  themes?: Theme[];
  questions?: MovieQuestion[];
}

export interface MovieQuestion {
  id: number;
  movie_id: number;
  question_text: string;
  answer_text: string;
  answer_options: string[] | null;
  answer_type: 'text' | 'multiple_choice';
  timecode_start: number | null;
  timecode_end: number | null;
  screenshot_path: string | null;
  host_comment: string | null;
  difficulty: number;
  sort_order: number;
  created_at: string;
}

export interface MovieFormData {
  title: string;
  director?: string;
  main_cast?: string;
  release_year?: number;
  genre?: string;
  imdb_url?: string;
  kinopoisk_url?: string;
  duration_seconds?: number;
  notes?: string;
  theme_ids?: number[];
}
