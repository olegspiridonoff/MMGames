<?php
/**
 * GameController — Управление игровыми сессиями (состояние, команды, шаги).
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;

class GameController
{
    /**
     * POST /api/v1/game-sessions
     * Создать игровую сессию.
     */
    public function create(Request $request): void
    {
        $db = Database::getInstance();

        $gameType = $request->input('game_type');
        $sourceId = (int) $request->input('source_id', 0);
        $teams = $request->input('teams', []);

        if (!in_array($gameType, ['quiz', 'lotto', 'melody', 'jeopardy', 'voice_show'], true)) {
            Response::error('Invalid game_type', 422);
            return;
        }
        if ($sourceId <= 0) {
            Response::error('source_id is required', 422);
            return;
        }

        // Генерируем уникальный ключ сессии
        $sessionKey = bin2hex(random_bytes(16));

        $id = $db->insert(
            'INSERT INTO game_sessions (session_key, game_type, source_id, state, teams) 
             VALUES (:key, :type, :source, :state, :teams)',
            [
                ':key'    => $sessionKey,
                ':type'   => $gameType,
                ':source' => $sourceId,
                ':state'  => json_encode(new \stdClass(), JSON_UNESCAPED_UNICODE),
                ':teams'  => !empty($teams) ? json_encode($teams, JSON_UNESCAPED_UNICODE) : null,
            ]
        );

        $session = $db->fetch('SELECT * FROM game_sessions WHERE id = :id', [':id' => $id]);
        $session['state'] = json_decode($session['state'], true);
        $session['teams'] = json_decode($session['teams'] ?? 'null', true);

        Response::created($session);
    }

    /**
     * PUT /api/v1/game-sessions/{session_key}/state
     * Обновить состояние игры.
     */
    public function updateState(Request $request, string $session_key): void
    {
        $db = Database::getInstance();

        $session = $db->fetch(
            'SELECT id FROM game_sessions WHERE session_key = :key',
            [':key' => $session_key]
        );
        if (!$session) {
            Response::notFound('Game session not found');
            return;
        }

        $state = $request->input('state');
        $currentStep = $request->input('current_step');

        $updates = [];
        $params = [':key' => $session_key];

        if ($state !== null) {
            $updates[] = 'state = :state';
            $params[':state'] = json_encode($state, JSON_UNESCAPED_UNICODE);
        }

        if ($currentStep !== null) {
            $updates[] = 'current_step = :step';
            $params[':step'] = (int) $currentStep;
        }

        if (!empty($updates)) {
            $sql = 'UPDATE game_sessions SET ' . implode(', ', $updates) . ' WHERE session_key = :key';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch('SELECT * FROM game_sessions WHERE session_key = :key', [':key' => $session_key]);
        $updated['state'] = json_decode($updated['state'], true);
        $updated['teams'] = json_decode($updated['teams'] ?? 'null', true);

        Response::success($updated);
    }

    /**
     * PUT /api/v1/game-sessions/{session_key}/teams
     * Обновить команды и их счёт.
     */
    public function updateTeams(Request $request, string $session_key): void
    {
        $db = Database::getInstance();

        $session = $db->fetch(
            'SELECT id FROM game_sessions WHERE session_key = :key',
            [':key' => $session_key]
        );
        if (!$session) {
            Response::notFound('Game session not found');
            return;
        }

        $teams = $request->input('teams');
        if (!is_array($teams)) {
            Response::error('teams must be an array', 422);
            return;
        }

        $db->execute(
            'UPDATE game_sessions SET teams = :teams WHERE session_key = :key',
            [':teams' => json_encode($teams, JSON_UNESCAPED_UNICODE), ':key' => $session_key]
        );

        $updated = $db->fetch('SELECT * FROM game_sessions WHERE session_key = :key', [':key' => $session_key]);
        $updated['state'] = json_decode($updated['state'], true);
        $updated['teams'] = json_decode($updated['teams'] ?? 'null', true);

        Response::success($updated);
    }

    /**
     * PUT /api/v1/game-sessions/{session_key}/status
     * Сменить статус сессии.
     */
    public function updateStatus(Request $request, string $session_key): void
    {
        $db = Database::getInstance();

        $session = $db->fetch(
            'SELECT id FROM game_sessions WHERE session_key = :key',
            [':key' => $session_key]
        );
        if (!$session) {
            Response::notFound('Game session not found');
            return;
        }

        $status = $request->input('status');
        if (!in_array($status, ['waiting', 'active', 'paused', 'finished'], true)) {
            Response::error('Invalid status', 422);
            return;
        }

        $db->execute(
            'UPDATE game_sessions SET status = :status WHERE session_key = :key',
            [':status' => $status, ':key' => $session_key]
        );

        $updated = $db->fetch('SELECT * FROM game_sessions WHERE session_key = :key', [':key' => $session_key]);
        $updated['state'] = json_decode($updated['state'], true);
        $updated['teams'] = json_decode($updated['teams'] ?? 'null', true);

        Response::success($updated);
    }

    /**
     * POST /api/v1/game-sessions/{session_key}/jeopardy/answer
     * Обработка ответа в «Своей игре».
     */
    public function jeopardyAnswer(Request $request, string $session_key): void
    {
        $db = Database::getInstance();

        $session = $db->fetch(
            'SELECT * FROM game_sessions WHERE session_key = :key',
            [':key' => $session_key]
        );
        if (!$session) {
            Response::notFound('Game session not found');
            return;
        }

        $questionId = (int) $request->input('question_id', 0);
        $correct = (bool) $request->input('correct', false);
        $teamId = $request->input('team_id');
        $bid = $request->input('bid'); // Для аукциона

        if ($questionId <= 0) {
            Response::error('question_id is required', 422);
            return;
        }

        $question = $db->fetch(
            'SELECT * FROM jeopardy_questions WHERE id = :id',
            [':id' => $questionId]
        );
        if (!$question) {
            Response::notFound('Question not found');
            return;
        }

        // Декодируем текущее состояние
        $state = json_decode($session['state'] ?? '{}', true);
        if (!is_array($state)) {
            $state = [];
        }

        // Инициализируем массив отвеченных вопросов
        if (!isset($state['answered_question_ids']) || !is_array($state['answered_question_ids'])) {
            $state['answered_question_ids'] = [];
        }

        // Добавляем ID вопроса в список отвеченных (не трогаем шаблонную таблицу!)
        if (!in_array($questionId, $state['answered_question_ids'], true)) {
            $state['answered_question_ids'][] = $questionId;
        }

        // Обновляем счёт команды
        $teams = json_decode($session['teams'] ?? '[]', true);
        if (!is_array($teams)) {
            $teams = [];
        }
        $points = $bid ?? $question['value'];

        if ($teamId !== null) {
            foreach ($teams as &$team) {
                if (($team['id'] ?? null) == $teamId) {
                    if ($correct) {
                        $team['score'] = ($team['score'] ?? 0) + (int) $points;
                    } else {
                        $team['score'] = ($team['score'] ?? 0) - (int) $points;
                    }
                    break;
                }
            }
        }

        // Сохраняем обновлённые state и teams
        $db->execute(
            'UPDATE game_sessions SET state = :state, teams = :teams WHERE session_key = :key',
            [
                ':state' => json_encode($state, JSON_UNESCAPED_UNICODE),
                ':teams' => json_encode($teams, JSON_UNESCAPED_UNICODE),
                ':key'   => $session_key,
            ]
        );

        $updated = $db->fetch('SELECT * FROM game_sessions WHERE session_key = :key', [':key' => $session_key]);
        $updated['state'] = json_decode($updated['state'], true);
        $updated['teams'] = json_decode($updated['teams'] ?? 'null', true);

        Response::success($updated);
    }
}
