/**
 * Типы для игровых сессий (Game Session).
 */

export interface GameSession {
  id: number;
  session_key: string;
  game_type: 'quiz' | 'lotto' | 'melody' | 'jeopardy' | 'voice_show';
  source_id: number;
  state: Record<string, unknown>;
  teams: GameTeam[] | null;
  current_step: number;
  status: 'waiting' | 'active' | 'paused' | 'finished';
  created_at: string;
  updated_at: string;
}

export interface GameTeam {
  id: string;
  name: string;
  score: number;
  color?: string;
}

export interface CreateGameSessionRequest {
  game_type: GameSession['game_type'];
  source_id: number;
  teams?: GameTeam[];
}
