export interface LottoConfig {
  bg_image?: string;
  bg_effect?: 'none' | 'snow' | 'confetti' | 'stars' | 'notes';
  bg_music?: string;
  bg_music_title?: string;
  bg_music_source?: 'upload' | 'library';
  bg_music_volume?: number;
  victory_fanfare?: string;
  victory_media?: string;
  victory_media_type?: 'image' | 'video';
}

export interface LottoItem {
  id: number;
  title: string;
  artist?: string;
  album?: string | null;
  director?: string | null;
  release_year?: number | null;
  full_track_path?: string | null;
  video_clip_path?: string | null;
  screenshot_path?: string | null;
  subtitle_path?: string | null;
  subtitle_content?: string | null;
  lotto_start_sec?: number;
  lotto_use_subtitles?: number;
}

export interface LottoSession {
  id: number;
  name: string;
  type: 'music' | 'movie';
  total_numbers: number;
  item_ids: number[];
  config?: LottoConfig;
  status: 'draft' | 'ready' | 'in_progress' | 'finished';
  created_at?: string;
  updated_at?: string;
  items?: Record<number, LottoItem>;
  card_count?: number;
}

export interface LottoCard {
  id?: number;
  lotto_session_id?: number;
  card_number: number;
  numbers_grid: number[][]; // 6 столбцов × 5 строк
  is_printed?: boolean | number;
}
