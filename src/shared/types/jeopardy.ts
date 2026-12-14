/**
 * Типы для «Своей игры» (Jeopardy).
 */

export interface JeopardyPack {
  id: number;
  name: string;
  type: 'music' | 'movie';
  description: string | null;
  round_number: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  topics?: JeopardyTopic[];
  topic_count?: number;
}

export interface JeopardyTopic {
  id: number;
  jeopardy_pack_id: number;
  name: string;
  sort_order: number;
  created_at: string;
  questions?: JeopardyQuestion[];
}

export interface JeopardyQuestion {
  id: number;
  jeopardy_topic_id: number;
  value: number; // 100, 200, ..., 1000
  question_text: string;
  answer_text: string;
  special_type: 'normal' | 'cat_in_bag' | 'auction';
  media_type: 'none' | 'audio' | 'video' | 'image';
  media_path: string | null;
  linked_music_track_id: number | null;
  linked_movie_id: number | null;
  sort_order: number;
  is_answered: boolean;
  created_at: string;
}

export interface JeopardyGameState {
  answered_question_ids: number[];
  current_topic_id?: number;
  current_question_id?: number;
  auction_state?: {
    question_id: number;
    bids: Record<string, number>; // team_id -> bid
    winner_team_id?: string;
  };
  cat_in_bag_state?: {
    question_id: number;
    from_team_id: string;
    to_team_id?: string;
    new_topic_name?: string;
  };
}
