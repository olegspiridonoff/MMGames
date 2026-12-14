/**
 * Типы для «Шоу Голос» (Voice Show).
 */

export interface VoiceSession {
  id: number;
  name: string;
  config: Record<string, unknown>;
  status: 'draft' | 'ready' | 'in_progress' | 'finished';
  created_at: string;
  updated_at: string;
  performances?: VoicePerformance[];
}

export interface VoicePerformance {
  id: number;
  voice_session_id: number;
  participant_name: string;
  music_track_id: number;
  performance_order: number;
  ai_score: number | null;
  ai_score_details: AiScoreDetails | null;
  jury_total_score: number;
  total_score: number;
  recorded_audio_path: string | null;
  status: 'pending' | 'recording' | 'scored';
  created_at: string;
  updated_at: string;
  
  // Связанные данные
  track?: {
    id: number;
    title: string;
    artist: string;
    minus_path: string | null;
    subtitle_path: string | null;
    video_clip_path: string | null;
    midi_full_path: string | null;
  };
  jury_scores?: JuryScore[];
  position?: number;
}

export interface AiScoreDetails {
  pitch_accuracy: number;
  timing_accuracy: number;
  coverage: number;
  avg_semitone_error: number;
  avg_time_error_ms: number;
  total_frames: number;
  voiced_frames: number;
  error?: string;
}

export interface JuryScore {
  id: number;
  voice_performance_id: number;
  juror_name: string;
  juror_number: number;
  score: number;
  comment: string | null;
  created_at: string;
  updated_at: string;
}

export interface VoiceUploadResult {
  path: string;
  ai_score: number | null;
  ai_details: AiScoreDetails | null;
  total_score: number;
}
