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
            $sql = 'SELECT q.*, mt.title as track_title, mt.artist as track_artist,
                    (SELECT GROUP_CONCAT(theme_id) FROM music_track_themes WHERE music_track_id = mt.id) as theme_ids_str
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
                $q['theme_ids'] = !empty($q['theme_ids_str'])
                    ? array_map('intval', explode(',', $q['theme_ids_str']))
                    : [];
                unset($q['theme_ids_str']);
            }
            $questions = array_merge($questions, $musicQuestions);
        }

        if ($type === 'movie' || $movieId !== null) {
            $sql = 'SELECT q.*, m.title as movie_title, m.director as movie_director,
                    (SELECT GROUP_CONCAT(theme_id) FROM movie_themes WHERE movie_id = m.id) as theme_ids_str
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
                $q['theme_ids'] = !empty($q['theme_ids_str'])
                    ? array_map('intval', explode(',', $q['theme_ids_str']))
                    : [];
                unset($q['theme_ids_str']);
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
        if (!in_array($answerType, ['text', 'single_choice', 'multiple_choice'], true)) {
            $answerType = 'text';
        }
        $timecodeStart = $request->input('timecode_start');
        $timecodeEnd = $request->input('timecode_end');
        $hostComment = $request->input('host_comment');
        $autoPlay = $request->input('auto_play_track', true) ? 1 : 0;

        $id = $db->insert(
            'INSERT INTO music_track_questions 
             (music_track_id, question_text, answer_text, answer_options, answer_type, timecode_start, timecode_end, host_comment, auto_play_track) 
             VALUES (:track_id, :question, :answer, :options, :type, :start, :end, :comment, :auto_play)',
            [
                ':track_id'  => $trackId,
                ':question'  => $questionText,
                ':answer'    => $answerText,
                ':options'   => is_array($answerOptions) && count($answerOptions) > 0
                    ? json_encode($answerOptions, JSON_UNESCAPED_UNICODE)
                    : null,
                ':type'      => $answerType,
                ':start'     => $timecodeStart !== null && $timecodeStart !== '' ? (float) $timecodeStart : null,
                ':end'       => $timecodeEnd !== null && $timecodeEnd !== '' ? (float) $timecodeEnd : null,
                ':comment'   => $hostComment,
                ':auto_play' => $autoPlay,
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
        if (!in_array($answerType, ['text', 'single_choice', 'multiple_choice'], true)) {
            $answerType = 'text';
        }
        $timecodeStart = $request->input('timecode_start');
        $timecodeEnd = $request->input('timecode_end');
        $screenshotPath = $request->input('screenshot_path');
        $hostComment = $request->input('host_comment');
        $autoPlayClip = $request->input('auto_play_clip', true) ? 1 : 0;
        $difficulty = (int) $request->input('difficulty', 1);
        $sortOrder = (int) $request->input('sort_order', 0);

        $id = $db->insert(
            'INSERT INTO movie_questions 
             (movie_id, question_text, answer_text, answer_options, answer_type, 
              timecode_start, timecode_end, screenshot_path, host_comment, auto_play_clip, difficulty, sort_order) 
             VALUES (:movie_id, :question, :answer, :options, :type, :start, :end, :screenshot, :comment, :auto_play, :diff, :sort)',
            [
                ':movie_id'   => $movieId,
                ':question'   => $questionText,
                ':answer'     => $answerText,
                ':options'    => is_array($answerOptions) && count($answerOptions) > 0
                    ? json_encode($answerOptions, JSON_UNESCAPED_UNICODE)
                    : null,
                ':type'       => $answerType,
                ':start'      => $timecodeStart !== null && $timecodeStart !== '' ? (float) $timecodeStart : null,
                ':end'        => $timecodeEnd !== null && $timecodeEnd !== '' ? (float) $timecodeEnd : null,
                ':screenshot' => $screenshotPath,
                ':comment'    => $hostComment,
                ':auto_play'  => $autoPlayClip,
                ':diff'       => $difficulty,
                ':sort'       => $sortOrder,
            ]
        );

        $db->execute('UPDATE movies SET has_quiz_questions = 1 WHERE id = :id', [':id' => $movieId]);

        $question = $db->fetch('SELECT * FROM movie_questions WHERE id = :id', [':id' => $id]);
        $question['answer_options'] = $question['answer_options'] ? json_decode($question['answer_options'], true) : null;

        Response::created($question);
    }

    /**
     * PUT /api/v1/quiz-questions/{id}
     * Обновить вопрос (с учётом ?type=movie|music).
     */
    public function updateQuestion(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $reqType = $request->query('type') ?? $request->input('question_type');

        if ($reqType === 'movie') {
            $question = $db->fetch('SELECT * FROM movie_questions WHERE id = :id', [':id' => $id]);
            $table = 'movie_questions';
        } elseif ($reqType === 'music') {
            $question = $db->fetch('SELECT * FROM music_track_questions WHERE id = :id', [':id' => $id]);
            $table = 'music_track_questions';
        } else {
            $question = $db->fetch('SELECT * FROM music_track_questions WHERE id = :id', [':id' => $id]);
            $table = 'music_track_questions';
            if (!$question) {
                $question = $db->fetch('SELECT * FROM movie_questions WHERE id = :id', [':id' => $id]);
                $table = 'movie_questions';
            }
        }

        if (!$question) {
            Response::notFound('Question not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        $fields = ['question_text', 'answer_text', 'answer_type', 'timecode_start', 'timecode_end', 'host_comment', 'difficulty', 'sort_order'];
        if ($table === 'music_track_questions') {
            $fields[] = 'auto_play_track';
        }
        if ($table === 'movie_questions') {
            $fields[] = 'screenshot_path';
            $fields[] = 'auto_play_clip';
        }

        foreach ($fields as $field) {
            $value = $request->input($field);
            if ($value !== null) {
                if ($field === 'auto_play_clip' || $field === 'auto_play_track') {
                    $value = ((int) $value) ? 1 : 0;
                } elseif (in_array($field, ['difficulty', 'sort_order'], true)) {
                    $value = (int) $value;
                }
                if (in_array($field, ['timecode_start', 'timecode_end'], true) && $value === '') {
                    $value = null;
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
     * Удалить вопрос (с учётом ?type=movie|music).
     */
    public function deleteQuestion(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $reqType = $request->query('type');

        if ($reqType === 'movie') {
            $deleted = $db->execute('DELETE FROM movie_questions WHERE id = :id', [':id' => $id]);
        } elseif ($reqType === 'music') {
            $deleted = $db->execute('DELETE FROM music_track_questions WHERE id = :id', [':id' => $id]);
        } else {
            $deleted = $db->execute('DELETE FROM music_track_questions WHERE id = :id', [':id' => $id]);
            if ($deleted === 0) {
                $deleted = $db->execute('DELETE FROM movie_questions WHERE id = :id', [':id' => $id]);
            }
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
     * Автогенерация сессии из тематик без дубликатов.
     */
    public function autoGenerate(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Quiz session not found');
            return;
        }

        $themeIds = array_values(array_unique(array_map('intval', (array) $request->input('theme_ids', []))));
        $roundsCount = max(1, (int) $request->input('rounds', 3));
        $questionsPerRound = max(1, (int) $request->input('questions_per_round', 5));

        if (empty($themeIds)) {
            Response::error('theme_ids array is required', 422);
            return;
        }

        $type = $session['type'];

        // Удаляем старые раунды
        $db->execute('DELETE FROM quiz_session_rounds WHERE quiz_session_id = :id', [':id' => $id]);

        $usedQuestionIds = [];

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

            $themePlaceholders = implode(',', array_fill(0, count($themeIds), '?'));
            $sqlParams = $themeIds;
            $excludeSql = '';

            if (!empty($usedQuestionIds)) {
                $excludePlaceholders = implode(',', array_fill(0, count($usedQuestionIds), '?'));
                $excludeSql = " AND q.id NOT IN ({$excludePlaceholders})";
                $sqlParams = array_merge($sqlParams, $usedQuestionIds);
            }
            $sqlParams[] = $questionsPerRound;

            if ($type === 'music') {
                $questions = $db->fetchAll(
                    "SELECT DISTINCT q.id FROM music_track_questions q 
                     JOIN music_track_themes mtt ON q.music_track_id = mtt.music_track_id 
                     WHERE mtt.theme_id IN ({$themePlaceholders}){$excludeSql}
                     ORDER BY RAND() 
                     LIMIT ?",
                    $sqlParams
                );
            } else {
                $questions = $db->fetchAll(
                    "SELECT DISTINCT q.id FROM movie_questions q 
                     JOIN movie_themes mt ON q.movie_id = mt.movie_id 
                     WHERE mt.theme_id IN ({$themePlaceholders}){$excludeSql}
                     ORDER BY RAND() 
                     LIMIT ?",
                    $sqlParams
                );
            }

            $sortOrder = 0;
            foreach ($questions as $q) {
                $qId = (int) $q['id'];
                $usedQuestionIds[] = $qId;
                $sortOrder++;
                $db->insert(
                    'INSERT INTO quiz_session_questions (quiz_session_round_id, question_type, source_question_id, sort_order) 
                     VALUES (:round_id, :type, :q_id, :sort)',
                    [
                        ':round_id' => $roundId,
                        ':type'     => $type,
                        ':q_id'     => $qId,
                        ':sort'     => $sortOrder,
                    ]
                );
            }
        }

        $db->execute("UPDATE quiz_sessions SET status = 'ready' WHERE id = :id", [':id' => $id]);
        $this->showSession($request, $id);
    }

    /**
     * POST /api/v1/quiz-session-rounds/{id}/questions
     * Добавить вопрос вручную в раунд квиза.
     */
    public function addRoundQuestion(Request $request, int|string $id): void
    {
        $roundId = (int) $id;
        $db = Database::getInstance();

        $round = $db->fetch(
            'SELECT r.*, s.type as session_type, s.id as session_id 
             FROM quiz_session_rounds r 
             JOIN quiz_sessions s ON r.quiz_session_id = s.id 
             WHERE r.id = :id',
            [':id' => $roundId]
        );
        if (!$round) {
            Response::notFound('Quiz round not found');
            return;
        }

        $sourceQuestionId = (int) $request->input('source_question_id', 0);
        if ($sourceQuestionId <= 0) {
            Response::error('source_question_id is required', 422);
            return;
        }

        $qType = $round['session_type'];

        // Проверяем, что вопрос ещё не добавлен в эту сессию
        $exists = $db->fetch(
            'SELECT sq.id FROM quiz_session_questions sq
             JOIN quiz_session_rounds sr ON sq.quiz_session_round_id = sr.id
             WHERE sr.quiz_session_id = :session_id 
               AND sq.question_type = :qtype 
               AND sq.source_question_id = :qid',
            [
                ':session_id' => (int) $round['session_id'],
                ':qtype'      => $qType,
                ':qid'        => $sourceQuestionId,
            ]
        );
        if ($exists) {
            Response::error('Этот вопрос уже добавлен в данный квиз', 422);
            return;
        }

        $maxSort = (int) $db->fetchColumn(
            'SELECT COALESCE(MAX(sort_order), 0) FROM quiz_session_questions WHERE quiz_session_round_id = :rid',
            [':rid' => $roundId]
        );

        $newId = $db->insert(
            'INSERT INTO quiz_session_questions (quiz_session_round_id, question_type, source_question_id, sort_order) 
             VALUES (:round_id, :type, :q_id, :sort)',
            [
                ':round_id' => $roundId,
                ':type'     => $qType,
                ':q_id'     => $sourceQuestionId,
                ':sort'     => $maxSort + 1,
            ]
        );

        Response::created(['id' => $newId]);
    }

    /**
     * DELETE /api/v1/quiz-session-questions/{id}
     * Удалить вопрос из раунда квиза.
     */
    public function deleteRoundQuestion(Request $request, int|string $id): void
    {
        $sqId = (int) $id;
        $db = Database::getInstance();

        $row = $db->fetch('SELECT * FROM quiz_session_questions WHERE id = :id', [':id' => $sqId]);
        if (!$row) {
            Response::notFound('Session question not found');
            return;
        }

        $roundId = (int) $row['quiz_session_round_id'];
        $db->execute('DELETE FROM quiz_session_questions WHERE id = :id', [':id' => $sqId]);

        // Пересчитываем sort_order оставшихся вопросов раунда
        $remaining = $db->fetchAll(
            'SELECT id FROM quiz_session_questions WHERE quiz_session_round_id = :rid ORDER BY sort_order, id',
            [':rid' => $roundId]
        );
        $order = 0;
        foreach ($remaining as $item) {
            $order++;
            $db->execute(
                'UPDATE quiz_session_questions SET sort_order = :sort WHERE id = :id',
                [':sort' => $order, ':id' => $item['id']]
            );
        }

        Response::success(['deleted' => true]);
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
	    /**
     * POST /api/v1/quiz-questions/{id}/upload-media
     * Загрузка картинки (ребуса) или видео к вопросу квиза.
     */
    public function uploadQuestionMedia(Request $request, int|string $id): void
    {
        $id = (int) $id;
        $db = Database::getInstance();

        $question = $db->fetch('SELECT * FROM music_track_questions WHERE id = :id', [':id' => $id]);
        if (!$question) {
            Response::notFound('Question not found');
            return;
        }

        $file = $request->file('file');
        if (!$file) {
            Response::error('No file uploaded', 422);
            return;
        }

        $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
        $isImage = in_array($ext, ['jpg', 'jpeg', 'png', 'webp', 'gif'], true);
        $isVideo = in_array($ext, ['mp4', 'webm'], true);

        if (!$isImage && !$isVideo) {
            Response::error('Allowed formats: jpg, png, webp, gif, mp4, webm', 422);
            return;
        }

        $uploader = new \App\Core\FileUploader();
        if (!empty($question['media_path'])) {
            $uploader->delete($question['media_path']);
        }

        $subDir = $isImage ? 'screenshots' : 'video';
        $mediaType = $isImage ? 'image' : 'video';
        $allowedExt = $isImage ? ['jpg', 'jpeg', 'png', 'webp', 'gif'] : ['mp4', 'webm'];
        $uploadResult = $uploader->upload($file, $subDir, $allowedExt);
        $savedPath = is_array($uploadResult) 
            ? ($uploadResult['url'] ?? $uploadResult['relative_path'] ?? '') 
            : (string) $uploadResult;

        $db->execute(
            'UPDATE music_track_questions SET media_type = :mtype, media_path = :mpath WHERE id = :id',
            [
                ':mtype' => $mediaType,
                ':mpath' => $savedPath,
                ':id'    => $id,
            ]
        );

        Response::success([
            'media_type' => $mediaType,
            'media_path' => $savedPath,
        ]);
    }
	    /**
     * DELETE /api/v1/quiz-questions/{id}/media
     * Удалить прикреплённое медиа у вопроса (?type=music|movie).
     */
    public function deleteQuestionMedia(Request $request, int|string $id): void
    {
        $id = (int) $id;
        $db = Database::getInstance();
        $reqType = $request->query('type') ?? 'music';
        $table = $reqType === 'movie' ? 'movie_questions' : 'music_track_questions';

        $question = $db->fetch("SELECT * FROM {$table} WHERE id = :id", [':id' => $id]);
        if (!$question) {
            Response::notFound('Question not found');
            return;
        }

        if (!empty($question['media_path'])) {
            $uploader = new \App\Core\FileUploader();
            $uploader->delete($question['media_path']);
        }

        $db->execute(
            "UPDATE {$table} SET media_type = 'none', media_path = NULL WHERE id = :id",
            [':id' => $id]
        );

        Response::success(['media_type' => 'none', 'media_path' => null]);
    }

	
	    /**
     * POST /api/v1/quiz-sessions/{id}/upload-bg
     * Загрузка фонового изображения для квиза (сохраняется в config.bg_image).
     */
    public function uploadBackground(Request $request, int|string $id): void
    {
        $id = (int) $id;
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Quiz session not found');
            return;
        }

        $file = $request->file('file');
        if (!$file) {
            Response::error('No file uploaded', 422);
            return;
        }

        $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
        $allowedExt = ['jpg', 'jpeg', 'png', 'webp'];
        if (!in_array($ext, $allowedExt, true)) {
            Response::error('Allowed formats: jpg, jpeg, png, webp', 422);
            return;
        }

        // Проверка разрешения на сервере (не менее 1080px по высоте)
        $imgInfo = @getimagesize($file['tmp_name']);
        if (!$imgInfo || $imgInfo[1] < 1080) {
            Response::error('Image height must be at least 1080px', 422);
            return;
        }

        $config = json_decode($session['config'] ?? '{}', true) ?: [];
        $uploader = new \App\Core\FileUploader();

        if (!empty($config['bg_image'])) {
            $uploader->delete($config['bg_image']);
        }

        $uploadResult = $uploader->upload($file, 'screenshots', $allowedExt);
        $savedUrl = is_array($uploadResult)
            ? ($uploadResult['url'] ?? $uploadResult['relative_path'] ?? '')
            : (string) $uploadResult;

        $config['bg_image'] = $savedUrl;

        $db->execute(
            'UPDATE quiz_sessions SET config = :config WHERE id = :id',
            [
                ':config' => json_encode($config, JSON_UNESCAPED_UNICODE),
                ':id'     => $id,
            ]
        );

        Response::success(['bg_image' => $savedUrl, 'config' => $config]);
    }
	    /**
     * POST /api/v1/quiz-sessions/{id}/upload-victory
     * Загрузка победной анимации (gif/mp4/webm) или фанфар (mp3/wav/ogg) в config квиза.
     */
    public function uploadVictoryMedia(Request $request, int|string $id): void
    {
        $id = (int) $id;
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Quiz session not found');
            return;
        }

        $file = $request->file('file');
        if (!$file) {
            Response::error('No file uploaded', 422);
            return;
        }

        $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
        $isAnim = in_array($ext, ['gif', 'mp4', 'webm'], true);
        $isAudio = in_array($ext, ['mp3', 'wav', 'ogg'], true);

        if (!$isAnim && !$isAudio) {
            Response::error('Allowed formats: gif, mp4, webm, mp3, wav, ogg', 422);
            return;
        }

        $config = json_decode($session['config'] ?? '{}', true) ?: [];
        $uploader = new \App\Core\FileUploader();

        $key = $isAnim ? 'victory_media' : 'victory_fanfare';
        $subDir = $isAnim ? 'video' : 'music';
        $allowedExt = $isAnim ? ['gif', 'mp4', 'webm'] : ['mp3', 'wav', 'ogg'];

        if (!empty($config[$key])) {
            $uploader->delete($config[$key]);
        }

        $uploadResult = $uploader->upload($file, $subDir, $allowedExt);
        $savedUrl = is_array($uploadResult)
            ? ($uploadResult['url'] ?? $uploadResult['relative_path'] ?? '')
            : (string) $uploadResult;

        $config[$key] = $savedUrl;
        if ($isAnim) {
            $config['victory_media_type'] = $ext === 'gif' ? 'image' : 'video';
        }

        $db->execute(
            'UPDATE quiz_sessions SET config = :config WHERE id = :id',
            [
                ':config' => json_encode($config, JSON_UNESCAPED_UNICODE),
                ':id'     => $id,
            ]
        );

        Response::success(['config' => $config]);
    }
}
