<?php
/**
 * JeopardyController — Пакеты «Своей игры», темы, вопросы, спецметки.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;

class JeopardyController
{
    // ============================================================
    // ПАКЕТЫ
    // ============================================================

    /**
     * GET /api/v1/jeopardy-packs
     */
    public function listPacks(Request $request): void
    {
        $db = Database::getInstance();

        $type = $request->query('type');
        $active = $request->query('active');

        $sql = 'SELECT * FROM jeopardy_packs';
        $params = [];
        $where = [];

        if ($type !== null) {
            $where[] = 'type = :type';
            $params[':type'] = $type;
        }
        if ($active !== null) {
            $where[] = 'is_active = :active';
            $params[':active'] = (int) $active;
        }

        if (!empty($where)) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY round_number, created_at DESC';

        $packs = $db->fetchAll($sql, $params);

        // Добавляем количество тем и вопросов
        foreach ($packs as &$pack) {
            $pack['topic_count'] = (int) $db->fetchColumn(
                'SELECT COUNT(*) FROM jeopardy_topics WHERE jeopardy_pack_id = :id',
                [':id' => $pack['id']]
            );
        }

        Response::success($packs);
    }

    /**
     * GET /api/v1/jeopardy-packs/{id}
     */
    public function showPack(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $pack = $db->fetch('SELECT * FROM jeopardy_packs WHERE id = :id', [':id' => $id]);
        if (!$pack) {
            Response::notFound('Jeopardy pack not found');
            return;
        }

        // Загружаем темы
        $topics = $db->fetchAll(
            'SELECT * FROM jeopardy_topics WHERE jeopardy_pack_id = :id ORDER BY sort_order',
            [':id' => $id]
        );

        // Для каждой темы загружаем вопросы
        foreach ($topics as &$topic) {
            $topic['questions'] = $db->fetchAll(
                'SELECT * FROM jeopardy_questions WHERE jeopardy_topic_id = :id ORDER BY value',
                [':id' => $topic['id']]
            );
        }
        $pack['topics'] = $topics;

        Response::success($pack);
    }

    /**
     * POST /api/v1/jeopardy-packs
     */
    public function createPack(Request $request): void
    {
        $db = Database::getInstance();

        $name = trim((string) $request->input('name', ''));
        $type = $request->input('type');
        $description = $request->input('description');
        $roundNumber = (int) $request->input('round_number', 1);

        if (empty($name)) {
            Response::error('Pack name is required', 422);
            return;
        }
        if (!in_array($type, ['music', 'movie'], true)) {
            Response::error('type must be "music" or "movie"', 422);
            return;
        }

        $id = $db->insert(
            'INSERT INTO jeopardy_packs (name, type, description, round_number) 
             VALUES (:name, :type, :desc, :round)',
            [
                ':name'  => $name,
                ':type'  => $type,
                ':desc'  => $description,
                ':round' => $roundNumber,
            ]
        );

        $pack = $db->fetch('SELECT * FROM jeopardy_packs WHERE id = :id', [':id' => $id]);

        Response::created($pack);
    }

    /**
     * PUT /api/v1/jeopardy-packs/{id}
     */
    public function updatePack(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $pack = $db->fetch('SELECT * FROM jeopardy_packs WHERE id = :id', [':id' => $id]);
        if (!$pack) {
            Response::notFound('Jeopardy pack not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        foreach (['name', 'description'] as $field) {
            $value = $request->input($field);
            if ($value !== null) {
                $updates[] = "{$field} = :{$field}";
                $params[":{$field}"] = trim((string) $value);
            }
        }

        $isActive = $request->input('is_active');
        if ($isActive !== null) {
            $updates[] = 'is_active = :is_active';
            $params[':is_active'] = (int) $isActive;
        }

        $roundNumber = $request->input('round_number');
        if ($roundNumber !== null) {
            $updates[] = 'round_number = :round_number';
            $params[':round_number'] = (int) $roundNumber;
        }

        if (!empty($updates)) {
            $sql = 'UPDATE jeopardy_packs SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch('SELECT * FROM jeopardy_packs WHERE id = :id', [':id' => $id]);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/jeopardy-packs/{id}
     */
    public function deletePack(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $pack = $db->fetch('SELECT id FROM jeopardy_packs WHERE id = :id', [':id' => $id]);
        if (!$pack) {
            Response::notFound('Jeopardy pack not found');
            return;
        }

        $db->execute('DELETE FROM jeopardy_packs WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    // ============================================================
    // ТЕМЫ
    // ============================================================

    /**
     * POST /api/v1/jeopardy-packs/{id}/topics
     */
    public function createTopic(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $pack = $db->fetch('SELECT id FROM jeopardy_packs WHERE id = :id', [':id' => $id]);
        if (!$pack) {
            Response::notFound('Jeopardy pack not found');
            return;
        }

        $name = trim((string) $request->input('name', ''));
        $sortOrder = (int) $request->input('sort_order', 0);

        if (empty($name)) {
            Response::error('Topic name is required', 422);
            return;
        }

        $topicId = $db->insert(
            'INSERT INTO jeopardy_topics (jeopardy_pack_id, name, sort_order) VALUES (:pack_id, :name, :sort)',
            [':pack_id' => $id, ':name' => $name, ':sort' => $sortOrder]
        );

        $topic = $db->fetch('SELECT * FROM jeopardy_topics WHERE id = :id', [':id' => $topicId]);

        Response::created($topic);
    }

    /**
     * PUT /api/v1/jeopardy-topics/{id}
     */
    public function updateTopic(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $topic = $db->fetch('SELECT * FROM jeopardy_topics WHERE id = :id', [':id' => $id]);
        if (!$topic) {
            Response::notFound('Topic not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        $name = $request->input('name');
        if ($name !== null) {
            $updates[] = 'name = :name';
            $params[':name'] = trim((string) $name);
        }

        $sortOrder = $request->input('sort_order');
        if ($sortOrder !== null) {
            $updates[] = 'sort_order = :sort_order';
            $params[':sort_order'] = (int) $sortOrder;
        }

        if (!empty($updates)) {
            $sql = 'UPDATE jeopardy_topics SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch('SELECT * FROM jeopardy_topics WHERE id = :id', [':id' => $id]);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/jeopardy-topics/{id}
     */
    public function deleteTopic(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $topic = $db->fetch('SELECT id FROM jeopardy_topics WHERE id = :id', [':id' => $id]);
        if (!$topic) {
            Response::notFound('Topic not found');
            return;
        }

        $db->execute('DELETE FROM jeopardy_topics WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    // ============================================================
    // ВОПРОСЫ
    // ============================================================

    /**
     * POST /api/v1/jeopardy-topics/{id}/questions
     */
    public function createQuestion(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $topic = $db->fetch('SELECT * FROM jeopardy_topics WHERE id = :id', [':id' => $id]);
        if (!$topic) {
            Response::notFound('Topic not found');
            return;
        }

        $value = (int) $request->input('value', 0);
        $questionText = trim((string) $request->input('question_text', ''));
        $answerText = trim((string) $request->input('answer_text', ''));

        if ($value < 100 || $value > 1000 || $value % 100 !== 0) {
            Response::error('value must be 100, 200, ..., 1000', 422);
            return;
        }
        if (empty($questionText) || empty($answerText)) {
            Response::error('question_text and answer_text are required', 422);
            return;
        }

        $specialType = $request->input('special_type', 'normal');
        if (!in_array($specialType, ['normal', 'cat_in_bag', 'auction'], true)) {
            $specialType = 'normal';
        }

        $mediaType = $request->input('media_type', 'none');
        $mediaPath = $request->input('media_path');
        $linkedMusicTrackId = $request->input('linked_music_track_id');
        $linkedMovieId = $request->input('linked_movie_id');
        $sortOrder = (int) $request->input('sort_order', 0);

        $qId = $db->insert(
            'INSERT INTO jeopardy_questions 
             (jeopardy_topic_id, value, question_text, answer_text, special_type, 
              media_type, media_path, linked_music_track_id, linked_movie_id, sort_order) 
             VALUES (:topic_id, :value, :question, :answer, :special, :media_type, :media_path, :music_id, :movie_id, :sort)',
            [
                ':topic_id'   => $id,
                ':value'      => $value,
                ':question'   => $questionText,
                ':answer'     => $answerText,
                ':special'    => $specialType,
                ':media_type' => $mediaType,
                ':media_path' => $mediaPath,
                ':music_id'   => $linkedMusicTrackId ? (int) $linkedMusicTrackId : null,
                ':movie_id'   => $linkedMovieId ? (int) $linkedMovieId : null,
                ':sort'       => $sortOrder,
            ]
        );

        $question = $db->fetch('SELECT * FROM jeopardy_questions WHERE id = :id', [':id' => $qId]);

        Response::created($question);
    }

    /**
     * PUT /api/v1/jeopardy-questions/{id}
     */
    public function updateQuestion(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $question = $db->fetch('SELECT * FROM jeopardy_questions WHERE id = :id', [':id' => $id]);
        if (!$question) {
            Response::notFound('Question not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        $fields = [
            'value'                  => 'value',
            'question_text'          => 'question_text',
            'answer_text'            => 'answer_text',
            'special_type'           => 'special_type',
            'media_type'             => 'media_type',
            'media_path'             => 'media_path',
            'linked_music_track_id'  => 'linked_music_track_id',
            'linked_movie_id'        => 'linked_movie_id',
            'sort_order'             => 'sort_order',
            'is_answered'            => 'is_answered',
        ];

        foreach ($fields as $inputKey => $dbColumn) {
            $value = $request->input($inputKey);
            if ($value !== null) {
                if (in_array($inputKey, ['value', 'sort_order', 'is_answered', 'linked_music_track_id', 'linked_movie_id'], true)) {
                    $value = $value !== null && $value !== '' ? (int) $value : null;
                }
                $updates[] = "{$dbColumn} = :{$dbColumn}";
                $params[":{$dbColumn}"] = $value;
            }
        }

        if (!empty($updates)) {
            $sql = 'UPDATE jeopardy_questions SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch('SELECT * FROM jeopardy_questions WHERE id = :id', [':id' => $id]);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/jeopardy-questions/{id}
     */
    public function deleteQuestion(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $question = $db->fetch('SELECT id FROM jeopardy_questions WHERE id = :id', [':id' => $id]);
        if (!$question) {
            Response::notFound('Question not found');
            return;
        }

        $db->execute('DELETE FROM jeopardy_questions WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    /**
     * POST /api/v1/jeopardy-packs/{id}/auto-generate
     * Автогенерация пакета из треков/фильмов по тематикам.
     */
    public function autoGenerate(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $pack = $db->fetch('SELECT * FROM jeopardy_packs WHERE id = :id', [':id' => $id]);
        if (!$pack) {
            Response::notFound('Jeopardy pack not found');
            return;
        }

        $themeIds = $request->input('theme_ids', []);
        $topicsCount = (int) $request->input('topics_count', 6);
        $questionsPerTopic = (int) $request->input('questions_per_topic', 5);

        if (empty($themeIds) || !is_array($themeIds)) {
            Response::error('theme_ids array is required', 422);
            return;
        }

        // Удаляем старые темы и вопросы
        $oldTopics = $db->fetchAll(
            'SELECT id FROM jeopardy_topics WHERE jeopardy_pack_id = :id',
            [':id' => $id]
        );
        foreach ($oldTopics as $t) {
            $db->execute('DELETE FROM jeopardy_questions WHERE jeopardy_topic_id = :id', [':id' => $t['id']]);
        }
        $db->execute('DELETE FROM jeopardy_topics WHERE jeopardy_pack_id = :id', [':id' => $id]);

        $type = $pack['type'];
        $placeholders = implode(',', array_fill(0, count($themeIds), '?'));

        // Получаем тематики для названий
        $themes = $db->fetchAll(
            "SELECT id, name FROM themes WHERE id IN ({$placeholders})",
            array_map('intval', $themeIds)
        );

        // Создаём темы
        $sortOrder = 0;
        foreach ($themes as $theme) {
            if ($sortOrder >= $topicsCount) break;
            $sortOrder++;

            $topicId = $db->insert(
                'INSERT INTO jeopardy_topics (jeopardy_pack_id, name, sort_order) VALUES (:pack_id, :name, :sort)',
                [':pack_id' => $id, ':name' => $theme['name'], ':sort' => $sortOrder]
            );

            // Для каждой стоимости (100-1000) создаём вопрос
            $values = [];
            for ($v = 100; $v <= 1000 && count($values) < $questionsPerTopic; $v += 100) {
                $values[] = $v;
            }

            foreach ($values as $value) {
                if ($type === 'music') {
                    // Берём случайный трек с вопросами из этой тематики
                    $track = $db->fetch(
                        "SELECT q.id, q.question_text, q.answer_text, mt.id as track_id, mt.title, mt.artist 
                         FROM music_track_questions q 
                         JOIN music_tracks mt ON q.music_track_id = mt.id 
                         JOIN music_track_themes mtt ON mt.id = mtt.music_track_id 
                         WHERE mtt.theme_id = :theme_id 
                           AND q.id NOT IN (
                               SELECT source_question_id FROM quiz_session_questions WHERE question_type = 'music'
                           )
                         ORDER BY RAND() LIMIT 1",
                        [':theme_id' => $theme['id']]
                    );

                    if ($track) {
                        $db->insert(
                            'INSERT INTO jeopardy_questions 
                             (jeopardy_topic_id, value, question_text, answer_text, linked_music_track_id) 
                             VALUES (:topic_id, :value, :question, :answer, :track_id)',
                            [
                                ':topic_id' => $topicId,
                                ':value'    => $value,
                                ':question' => $track['question_text'],
                                ':answer'   => $track['answer_text'],
                                ':track_id' => $track['track_id'],
                            ]
                        );
                    }
                } else {
                    $movie = $db->fetch(
                        "SELECT q.id, q.question_text, q.answer_text, m.id as movie_id, m.title 
                         FROM movie_questions q 
                         JOIN movies m ON q.movie_id = m.id 
                         JOIN movie_themes mt ON m.id = mt.movie_id 
                         WHERE mt.theme_id = :theme_id 
                         ORDER BY RAND() LIMIT 1",
                        [':theme_id' => $theme['id']]
                    );

                    if ($movie) {
                        $db->insert(
                            'INSERT INTO jeopardy_questions 
                             (jeopardy_topic_id, value, question_text, answer_text, linked_movie_id) 
                             VALUES (:topic_id, :value, :question, :answer, :movie_id)',
                            [
                                ':topic_id' => $topicId,
                                ':value'    => $value,
                                ':question' => $movie['question_text'],
                                ':answer'   => $movie['answer_text'],
                                ':movie_id' => $movie['movie_id'],
                            ]
                        );
                    }
                }
            }
        }

        Response::success(['generated' => true, 'topics_count' => $sortOrder]);
    }
}
