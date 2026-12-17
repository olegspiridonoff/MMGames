/**
 * Типы для Лото (Lotto).
 */

export interface LottoSession {
  id: number;
  name: string;
  type: 'music' | 'movie';
  total_numbers: number;
  item_ids: number[];
  status: 'draft' | 'ready' | 'in_progress' | 'finished';
  created_at: string;
  updated_at: string;
  items?: Record<number, LottoItem>;
  card_count?: number;
}

export type LottoItem = {
  id: number;
  title: string;
  artist?: string;
  director?: string;
  full_track_path?: string | null;
  video_clip_path?: string | null;
};

export interface LottoCard {
  id: number;
  lotto_session_id: number;
  card_number: number;
  numbers_grid: number[][]; // 6 столбцов × 5 строк
  is_printed: boolean;
  created_at: string;
}

export interface LottoCardsData {
  session_name: string;
  session_type: string;
  cards: LottoCard[];
}
