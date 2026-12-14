<?php
/**
 * QuizController — Вопросы квиза, сборка сессий, автогенерация, печать бланков.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;

class QuizController
{
    // ============================================================
    // ВОПРОСЫ КВИЗА
    // ============================================================

    /**
     * GET /api/v1/quiz-questions
     * Список вопросов с фильтрами.
     */
    public function listQuestions(Request $request): void
    {
        $db = Database::getInstance();

        $type = $request->query('type'); // music | movie
        $trackId = $request->query('track_id');
        $movieId = $request->query('movie_id');
        $themeId = $request->query('theme_id');

        $questions = [];

        if ($type === 'music' || $trackId !== null) {
            $sql = 'SELECT q.*, mt.title as track_title, mt.artist as track_artist 
                    FROM music_track_questions q 
                    JOIN music_tracks mt ON q.music_track_id = mt.id';
            $params = [];
            $where = [];

            if ($trackId !== null) {
                $where[] = 'q.music_track_id = :track_id';
                $params[':track_id'] = (int) $trackId;
            }
            if ($themeId !== null) {
                $where[] = 'mt.id IN (SELECT music_track_id FROM music_track_themes WHERE theme_id = :theme_id)';
                $params[':theme_id'] = (int) $themeId;
            }

            if (!empty($where)) {
                $sql .= ' WHERE ' . implode(' AND ', $where);
            }
            $sql .= ' ORDER BY mt.artist, mt.title, q.sort_order';

            $musicQuestions = $db->fetchAll($sql, $params);
            foreach ($musicQuestions as &$q) {
                $q['question_type'] = 'music';
                $q['answer_options'] = $q['answer_options'] ? json_decode($q['answer_options'], true) : null;
            }
            $questions = array_merge($questions, $musicQuestions);
        }

        if ($type === 'movie' || $movieId !== null) {
            $sql = 'SELECT q.*, m.title as movie_title, m.director as movie_director 
                    FROM movie_questions q 
                    JOIN movies m ON q.movie_id = m.id';
            $params = [];
            $where = [];

            if ($movieId !== null) {
                $where[] = 'q.movie_id = :movie_id';
                $params[':movie_id'] = (int) $movieId;
            }
            if ($themeId !== null) {
                $where[] = 'm.id IN (SELECT movie_id FROM movie_themes WHERE theme_id = :theme_id)';
                $params[':theme_id'] = (int) $themeId;
            }

            if (!empty($where)) {
                $sql .= ' WHERE ' . implode(' AND ', $where);
            }
            $sql .= ' ORDER BY m.title, q.sort_order';

            $movieQuestions = $db->fetchAll($sql, $params);
            foreach ($movieQuestions as &$q) {
                $q['question_type'] = 'movie';
                $q['answer_options'] = $q['answer_options'] ? json_decode($q['answer_options'], true) : null;
            }
            $questions = array_merge($questions, $movieQuestions);
        }

        Response::success($questions);
    }

    /**
     * POST /api/v1/quiz-questions/music
     * Создать вопрос к музыкальному треку.
     */
    public function createMusicQuestion(Request $request): void
    {
        $db = Database::getInstance();

        $trackId = (int) $request->input('music_track_id', 0);
        if ($trackId <= 0) {
            Response::error('music_track_id is required', 422);
            return;
        }

        $track = $db->fetch('SELECT id FROM music_tracks WHERE id = :id', [':id' => $trackId]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }

        $questionText = trim((string) $request->input('question_text', ''));
        $answerText = trim((string) $request->input('answer_text', ''));

        if (empty($questionText) || empty($answerText)) {
            Response::error('question_text and answer_text are required', 422);
            return;
        }

        $answerOptions = $request->input('answer_options');
        $answerType = $request->input('answer_type', 'text');
        $timecodeStart = $request->input('timecode_start');
        $timecodeEnd = $request->input('timecode_end');
        $hostComment = $request->input('host_comment');
        $difficulty = (int) $request->input('difficulty', 1);
        $sortOrder = (int) $request->input('sort_order', 0);

        $id = $db->insert(
            'INSERT INTO music_track_questions 
             (music_track_id, question_text, answer_text, answer_options, answer_type, 
              timecode_start, timecode_end, host_comment, difficulty, sort_order) 
             VALUES (:track_id, :question, :answer, :options, :type, :start, :end, :comment, :diff, :sort)',
            [
                ':track_id' => $trackId,
                ':question' => $questionText,
                ':answer'   => $answerText,
                ':options'  => $answerOptions ? json_encode($answerOptions, JSON_UNESCAPED_UNICODE) : null,
                ':type'     => $answerType,
                ':start'    => $timecodeStart,
                ':end'      => $timecodeEnd,
                ':comment'  => $hostComment,
                ':diff'     => $difficulty,
                ':sort'     => $sortOrder,
            ]
        );

        // Обновляем флаг has_quiz_questions у трека
        $db->execute('UPDATE music_tracks SET has_quiz_questions = 1 WHERE id = :id', [':id' => $trackId]);

        $question = $db->fetch('SELECT * FROM music_track_questions WHERE id = :id', [':id' => $id]);
        $question['answer_options'] = $question['answer_options'] ? json_decode($question['answer_options'], true) : null;

        Response::created($question);
    }

    /**
     * POST /api/v1/quiz-questions/movie
     * Создать вопрос к фильму.
     */
    public function createMovieQuestion(Request $request): void
    {
        $db = Database::getInstance();

        $movieId = (int) $request->input('movie_id', 0);
        if ($movieId <= 0) {
            Response::error('movie_id is required', 422);
            return;
        }

        $movie = $db->fetch('SELECT id FROM movies WHERE id = :id', [':id' => $movieId]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        $questionText = trim((string) $request->input('question_text', ''));
        $answerText = trim((string) $request->input('answer_text', ''));

        if (empty($questionText) || empty($answerText)) {
            Response::error('question_text and answer_text are required', 422);
            return;
        }

        $answerOptions = $request->input('answer_options');
        $answerType = $request->input('answer_type', 'text');
        $timecodeStart = $request->input('timecode_start');
        $timecodeEnd = $request->input('timecode_end');
        $screenshotPath = $request->input('screenshot_path');
        $hostComment = $request->input('host_comment');
        $difficulty = (int) $request->input('difficulty', 1);
        $sortOrder = (int) $request->input('sort_order', 0);

        $id = $db->insert(
            'INSERT INTO movie_questions 
             (movie_id, question_text, answer_text, answer_options, answer_type, 
              timecode_start, timecode_end, screenshot_path, host_comment, difficulty, sort_order) 
             VALUES (:movie_id, :question, :answer, :options, :type, :start, :end, :screenshot, :comment, :diff, :sort)',
            [
                ':movie_id'   => $movieId,
                ':question'   => $questionText,
                ':answer'     => $answerText,
                ':options'    => $answerOptions ? json_encode($answerOptions, JSON_UNESCAPED_UNICODE) : null,
                ':type'       => $answerType,
                ':start'      => $timecodeStart,
                ':end'        => $timecodeEnd,
                ':screenshot' => $screenshotPath,
                ':comment'    => $hostComment,
                ':diff'       => $difficulty,
                ':sort'       => $sortOrder,
            ]
        );

        // Обновляем флаг has_quiz_questions у фильма
        $db->execute('UPDATE movies SET has_quiz_questions = 1 WHERE id = :id', [':id' => $movieId]);

        $question = $db->fetch('SELECT * FROM movie_questions WHERE id = :id', [':id' => $id]);
        $question['answer_options'] = $question['answer_options'] ? json_decode($question['answer_options'], true) : null;

        Response::created($question);
    }

    /**
     * PUT /api/v1/quiz-questions/{id}
     * Обновить вопрос (универсальный для music/movie).
     */
    public function updateQuestion(Request $request, int $id): void
    {
        $db = Database::getInstance();

        // Пробуем найти в music_track_questions
        $question = $db->fetch('SELECT * FROM music_track_questions WHERE id = :id', [':id' => $id]);
        $table = 'music_track_questions';
        $idField = 'music_track_id';

        if (!$question) {
            $question = $db->fetch('SELECT * FROM movie_questions WHERE id = :id', [':id' => $id]);
            $table = 'movie_questions';
            $idField = 'movie_id';
        }

        if (!$question) {
            Response::notFound('Question not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        $fields = ['question_text', 'answer_text', 'answer_type', 'timecode_start', 'timecode_end', 'host_comment', 'difficulty', 'sort_order'];
        if ($table === 'movie_questions') {
            $fields[] = 'screenshot_path';
        }

        foreach ($fields as $field) {
            $value = $request->input($field);
            if ($value !== null) {
                if (in_array($field, ['difficulty', 'sort_order'], true)) {
                    $value = (int) $value;
                }
                $updates[] = "{$field} = :{$field}";
                $params[":{$field}"] = $value;
            }
        }

        $answerOptions = $request->input('answer_options');
        if ($answerOptions !== null) {
            $updates[] = 'answer_options = :answer_options';
            $params[':answer_options'] = json_encode($answerOptions, JSON_UNESCAPED_UNICODE);
        }

        if (!empty($updates)) {
            $sql = "UPDATE {$table} SET " . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch("SELECT * FROM {$table} WHERE id = :id", [':id' => $id]);
        $updated['answer_options'] = $updated['answer_options'] ? json_decode($updated['answer_options'], true) : null;

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/quiz-questions/{id}
     * Удалить вопрос.
     */
    public function deleteQuestion(Request $request, int $id): void
    {
        $db = Database::getInstance();

        // Пробуем удалить из music_track_questions
        $deleted = $db->execute('DELETE FROM music_track_questions WHERE id = :id', [':id' => $id]);

        if ($deleted === 0) {
            // Пробуем из movie_questions
            $deleted = $db->execute('DELETE FROM movie_questions WHERE id = :id', [':id' => $id]);
        }

        if ($deleted === 0) {
            Response::notFound('Question not found');
            return;
        }

        Response::noContent();
    }

    // ============================================================
    // СЕССИИ КВИЗА
    // ============================================================

    /**
     * GET /api/v1/quiz-sessions
     * Список сессий квиза.
     */
    public function listSessions(Request $request): void
    {
        $db = Database::getInstance();

        $type = $request->query('type');
        $status = $request->query('status');

        $sql = 'SELECT * FROM quiz_sessions';
        $params = [];
        $where = [];

        if ($type !== null) {
            $where[] = 'type = :type';
            $params[':type'] = $type;
        }
        if ($status !== null) {
            $where[] = 'status = :status';
            $params[':status'] = $status;
        }

        if (!empty($where)) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY created_at DESC';

        $sessions = $db->fetchAll($sql, $params);

        foreach ($sessions as &$session) {
            $session['config'] = json_decode($session['config'], true);
        }

        Response::success($sessions);
    }

    /**
     * GET /api/v1/quiz-sessions/{id}
     * Детали сессии с раундами и вопросами.
     */
    public function showSession(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Quiz session not found');
            return;
        }

        $session['config'] = json_decode($session['config'], true);

        // Загружаем раунды
        $rounds = $db->fetchAll(
            'SELECT * FROM quiz_session_rounds WHERE quiz_session_id = :id ORDER BY sort_order',
            [':id' => $id]
        );

        // Для каждого раунда загружаем вопросы
        foreach ($rounds as &$round) {
            $questions = $db->fetchAll(
                'SELECT * FROM quiz_session_questions WHERE quiz_session_round_id = :id ORDER BY sort_order',
                [':id' => $round['id']]
            );

            // Загружаем детали каждого вопроса
            foreach ($questions as &$q) {
                if ($q['question_type'] === 'music') {
                    $details = $db->fetch(
                        'SELECT q.*, mt.title, mt.artist, mt.full_track_path 
                         FROM music_track_questions q 
                         JOIN music_tracks mt ON q.music_track_id = mt.id 
                         WHERE q.id = :id',
                        [':id' => $q['source_question_id']]
                    );
                } else {
                    $details = $db->fetch(
                        'SELECT q.*, m.title, m.director, m.video_clip_path 
                         FROM movie_questions q 
                         JOIN movies m ON q.movie_id = m.id 
                         WHERE q.id = :id',
                        [':id' => $q['source_question_id']]
                    );
                }
                $q['details'] = $details;
                if ($q['details'] && $q['details']['answer_options']) {
                    $q['details']['answer_options'] = json_decode($q['details']['answer_options'], true);
                }
            }
            $round['questions'] = $questions;
        }
        $session['rounds'] = $rounds;

        Response::success($session);
    }

    /**
     * POST /api/v1/quiz-sessions
     * Создать сессию квиза.
     */
    public function createSession(Request $request): void
    {
        $db = Database::getInstance();

        $name = trim((string) $request->input('name', ''));
        $type = $request->input('type');
        $config = $request->input('config', []);

        if (empty($name)) {
            Response::error('Session name is required', 422);
            return;
        }
        if (!in_array($type, ['music', 'movie'], true)) {
            Response::error('type must be "music" or "movie"', 422);
            return;
        }

        $id = $db->insert(
            'INSERT INTO quiz_sessions (name, type, config) VALUES (:name, :type, :config)',
            [
                ':name'   => $name,
                ':type'   => $type,
                ':config' => json_encode($config, JSON_UNESCAPED_UNICODE),
            ]
        );

        $session = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        $session['config'] = json_decode($session['config'], true);

        Response::created($session);
    }

    /**
     * PUT /api/v1/quiz-sessions/{id}
     * Обновить сессию.
     */
    public function updateSession(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Quiz session not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        $name = $request->input('name');
        if ($name !== null) {
            $updates[] = 'name = :name';
            $params[':name'] = trim((string) $name);
        }

        $config = $request->input('config');
        if ($config !== null) {
            $updates[] = 'config = :config';
            $params[':config'] = json_encode($config, JSON_UNESCAPED_UNICODE);
        }

        $status = $request->input('status');
        if ($status !== null && in_array($status, ['draft', 'ready', 'in_progress', 'finished'], true)) {
            $updates[] = 'status = :status';
            $params[':status'] = $status;
        }

        if (!empty($updates)) {
            $sql = 'UPDATE quiz_sessions SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        $updated['config'] = json_decode($updated['config'], true);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/quiz-sessions/{id}
     * Удалить сессию (каскадно удалит раунды и вопросы).
     */
    public function deleteSession(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT id FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Quiz session not found');
            return;
        }

        $db->execute('DELETE FROM quiz_sessions WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    /**
     * POST /api/v1/quiz-sessions/{id}/auto-generate
     * Автогенерация сессии из тематик.
     */
    public function autoGenerate(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Quiz session not found');
            return;
        }

        $themeIds = $request->input('theme_ids', []);
        $roundsCount = (int) $request->input('rounds', 3);
        $questionsPerRound = (int) $request->input('questions_per_round', 5);

        if (empty($themeIds) || !is_array($themeIds)) {
            Response::error('theme_ids array is required', 422);
            return;
        }

        $type = $session['type'];

        // Удаляем старые раунды
        $db->execute('DELETE FROM quiz_session_rounds WHERE quiz_session_id = :id', [':id' => $id]);

        // Для каждого раунда подбираем вопросы
        for ($roundNum = 1; $roundNum <= $roundsCount; $roundNum++) {
            $roundId = $db->insert(
                'INSERT INTO quiz_session_rounds (quiz_session_id, round_number, round_name, sort_order) 
                 VALUES (:session_id, :num, :name, :sort)',
                [
                    ':session_id' => $id,
                    ':num'        => $roundNum,
                    ':name'       => "Раунд {$roundNum}",
                    ':sort'       => $roundNum,
                ]
            );

            // Подбираем вопросы из указанных тематик
            if ($type === 'music') {
                $placeholders = implode(',', array_fill(0, count($themeIds), '?'));
                $questions = $db->fetchAll(
                    "SELECT q.id FROM music_track_questions q 
                     JOIN music_track_themes mtt ON q.music_track_id = mtt.music_track_id 
                     WHERE mtt.theme_id IN ({$placeholders}) 
                     ORDER BY RAND() 
                     LIMIT :limit",
                    array_merge(array_map('intval', $themeIds), [':limit' => $questionsPerRound])
                );

                $sortOrder = 0;
                foreach ($questions as $q) {
                    $sortOrder++;
                    $db->insert(
                        'INSERT INTO quiz_session_questions (quiz_session_round_id, question_type, source_question_id, sort_order) 
                         VALUES (:round_id, :type, :q_id, :sort)',
                        [
                            ':round_id' => $roundId,
                            ':type'     => 'music',
                            ':q_id'     => $q['id'],
                            ':sort'     => $sortOrder,
                        ]
                    );
                }
            } else {
                $placeholders = implode(',', array_fill(0, count($themeIds), '?'));
                $questions = $db->fetchAll(
                    "SELECT q.id FROM movie_questions q 
                     JOIN movie_themes mt ON q.movie_id = mt.movie_id 
                     WHERE mt.theme_id IN ({$placeholders}) 
                     ORDER BY RAND() 
                     LIMIT :limit",
                    array_merge(array_map('intval', $themeIds), [':limit' => $questionsPerRound])
                );

                $sortOrder = 0;
                foreach ($questions as $q) {
                    $sortOrder++;
                    $db->insert(
                        'INSERT INTO quiz_session_questions (quiz_session_round_id, question_type, source_question_id, sort_order) 
                         VALUES (:round_id, :type, :q_id, :sort)',
                        [
                            ':round_id' => $roundId,
                            ':type'     => 'movie',
                            ':q_id'     => $q['id'],
                            ':sort'     => $sortOrder,
                        ]
                    );
                }
            }
        }

        // Обновляем статус
        $db->execute("UPDATE quiz_sessions SET status = 'ready' WHERE id = :id", [':id' => $id]);

        // Возвращаем полную сессию
        $this->showSession($request, $id);
    }

    /**
     * GET /api/v1/quiz-sessions/{id}/print-blanks
     * Данные для печати бланков ответов (А6, 4 на А4).
     */
    public function printBlanks(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Quiz session not found');
            return;
        }

        $rounds = $db->fetchAll(
            'SELECT * FROM quiz_session_rounds WHERE quiz_session_id = :id ORDER BY sort_order',
            [':id' => $id]
        );

        $blanksData = [
            'session_name' => $session['name'],
            'session_type' => $session['type'],
            'rounds'       => [],
        ];

        foreach ($rounds as $round) {
            $questionCount = (int) $db->fetchColumn(
                'SELECT COUNT(*) FROM quiz_session_questions WHERE quiz_session_round_id = :id',
                [':id' => $round['id']]
            );

            $blanksData['rounds'][] = [
                'round_number'   => $round['round_number'],
                'round_name'     => $round['round_name'],
                'question_count' => $questionCount,
            ];
        }

        Response::success($blanksData);
    }
}
