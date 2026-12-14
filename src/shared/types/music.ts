/**
 * Типы для сущности MusicTrack (Музыкальный трек).
 */

import { Theme } from './theme';

export interface MusicTrack {
  id: number;
  title: string;
  artist: string;
  album: string | null;
  release_year: number | null;
  genre: string | null;
  duration_seconds: number | null;
  
  // Медиафайлы (относительные URL)
  full_track_path: string | null;
  video_clip_path: string | null;
  midi_full_path: string | null;
  minus_path: string | null;
  subtitle_path: string | null;
  
  // Флаги доступности режимов
  has_quiz_questions: boolean;
  has_lotto_entry: boolean;
  has_melody_midi: boolean;
  has_voice_show: boolean;
  
  notes: string | null;
  created_at: string;
  updated_at: string;
  
  // Связанные данные (при загрузке с show)
  themes?: Theme[];
  questions?: MusicTrackQuestion[];
  midi_cuts?: MidiCut[];
}

export interface MusicTrackQuestion {
  id: number;
  music_track_id: number;
  question_text: string;
  answer_text: string;
  answer_options: string[] | null;
  answer_type: 'text' | 'multiple_choice';
  timecode_start: number | null;
  timecode_end: number | null;
  host_comment: string | null;
  difficulty: number;
  sort_order: number;
  created_at: string;
}

export interface MidiCut {
  id: number;
  music_track_id: number;
  note_count: number;
  file_path: string;
  start_note_offset: number;
  created_at: string;
  updated_at: string;
}

export interface MusicTrackFormData {
  title: string;
  artist: string;
  album?: string;
  release_year?: number;
  genre?: string;
  duration_seconds?: number;
  notes?: string;
  theme_ids?: number[];
}

export interface MidiCutResult {
  full_path: string;
  cuts: Array<{
    note_count: number;
    path: string;
  }>;
}
