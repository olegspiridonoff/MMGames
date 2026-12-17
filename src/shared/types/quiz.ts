/**
 * Типы для Квиза (Quiz).
 */

export interface QuizSession {
  id: number;
  name: string;
  type: 'music' | 'movie';
  config: Record<string, unknown>;
  status: 'draft' | 'ready' | 'in_progress' | 'finished';
  created_at: string;
  updated_at: string;
  rounds?: QuizRound[];
}

export interface QuizRound {
  id: number;
  quiz_session_id: number;
  round_number: number;
  round_name: string | null;
  sort_order: number;
  questions?: QuizSessionQuestion[];
}

export interface QuizSessionQuestion {
  id: number;
  quiz_session_round_id: number;
  question_type: 'music' | 'movie';
  source_question_id: number;
  sort_order: number;
  details?: {
    id: number;
    question_text: string;
    answer_text: string;
    answer_options: string[] | null;
    answer_type: 'text' | 'multiple_choice';
    timecode_start: number | null;
    timecode_end: number | null;
    title?: string;
    artist?: string;
    director?: string;
    full_track_path?: string | null;
    video_clip_path?: string | null;
  };
}

export interface QuizBlanksData {
  session_name: string;
  session_type: string;
  rounds: Array<{
    round_number: number;
    round_name: string | null;
    question_count: number;
  }>;
}
