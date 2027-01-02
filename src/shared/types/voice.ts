/**
 * Типы для «Шоу Голос» (Voice Show) + Live-микрофон со смартфона (WebRTC).
 */

export type VoiceSessionStatus = 'draft' | 'ready' | 'in_progress' | 'finished';

export type VoicePerformanceStatus =
  | 'pending'
  | 'recording'
  | 'scoring'
  | 'scored'
  | 'error';

export interface VoiceSessionConfig {
  ai_weight?: number;
  jury_weight?: number;
  max_jury_score?: number;
  enable_live_mic?: boolean;
  show_lyrics?: boolean;
  backing_mode?: 'minus' | 'full' | 'video';
  background_url?: string | null;
}

export interface VoiceSession {
  id: number;
  created_by_user_id: number | null;
  is_public: number;
  name: string;
  config: VoiceSessionConfig;
  jury_pin?: string | null;
  has_jury_pin?: boolean;
  jury_count: number;
  status: VoiceSessionStatus;
  created_at: string;
  updated_at: string;
  performances?: VoicePerformance[];
}

export interface VoicePerformanceTrack {
  id: number;
  title: string;
  artist: string;
  duration_seconds?: number | null;
  full_track_path?: string | null;
  minus_path: string | null;
  subtitle_path: string | null;
  video_clip_path: string | null;
  /** Ссылка на ролик в VK Видео — воспроизводится онлайн-плеером, пока клип не скачан локально. */
  vk_video_url?: string | null;
  midi_full_path: string | null;
}

export interface VoicePerformance {
  id: number;
  voice_session_id: number;
  participant_name: string;
  music_track_id: number;
  lyrics_text: string | null;
  performance_order: number;
  ai_score: number | null;
  ai_score_details: AiScoreDetails | null;
  jury_total_score: number;
  total_score: number;
  recorded_audio_path: string | null;
  status: VoicePerformanceStatus;
  created_at: string;
  updated_at: string;
  track?: VoicePerformanceTrack;
  subtitle_content?: string | null;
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
  status: VoicePerformanceStatus;
  ai_score: number | null;
  ai_details: AiScoreDetails | null;
  total_score: number;
}

export interface WebRtcIceCandidatePayload {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}

export interface VoiceMicSignalState {
  connection_id: string;
  mic_status: 'idle' | 'connecting' | 'connected' | 'recording' | 'disconnected';
  participant_label?: string;
  offer?: { type: 'offer'; sdp: string } | null;
  answer?: { type: 'answer'; sdp: string } | null;
  mic_candidates: WebRtcIceCandidatePayload[];
  host_candidates: WebRtcIceCandidatePayload[];
  updated_at: number;
}

export type VoiceGamePhase =
  | 'lobby'
  | 'ready_to_sing'
  | 'performing'
  | 'scoring'
  | 'performance_result'
  | 'leaderboard';

export interface VoiceGameState {
  phase: VoiceGamePhase;
  current_performance_id: number | null;
  is_playing: boolean;
  playback_started_at: number | null;
  playback_position_sec: number;
  backing_mode: 'minus' | 'full' | 'video';
  mic_signal?: VoiceMicSignalState | null;
}
