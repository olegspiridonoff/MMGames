/**
 * Типы для «Угадай мелодию» (Melody).
 */

export interface MelodySession {
  id: number;
  name: string;
  config: MelodyConfig;
  status: 'draft' | 'ready' | 'in_progress' | 'finished';
  created_at: string;
  updated_at: string;
}

export interface MelodyConfig {
  round1?: MelodyRound;
  round2?: MelodyRound;
  round3?: MelodyTradeRound;
  supergame?: MelodySuperGame;
}

export interface MelodyRound {
  name: string;
  categories: MelodyCategory[];
}

export interface MelodyCategory {
  name: string;
  track_ids: number[];
  tracks?: MelodyTrackDetails[];
}

export interface MelodyTradeRound {
  name: string;
  tracks: MelodyTradeTrack[];
}

export interface MelodyTradeTrack {
  track_id: number;
  min_notes: number;
  max_notes: number;
  title?: string;
  artist?: string;
  midi_cuts?: Record<number, string>;
}

export interface MelodySuperGame {
  name: string;
  track_ids: number[];
  time_limit: number;
  tracks?: MelodyTrackDetails[];
}

export interface MelodyTrackDetails {
  id: number;
  title: string;
  artist: string;
  midi_full_path: string | null;
  midi_cuts: Record<number, string>; // {3: "path", 4: "path", ...}
}
