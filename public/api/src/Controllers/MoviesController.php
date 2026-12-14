<?php
/**
 * MoviesController — CRUD фильмов + загрузка видео и скриншотов.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;
use App\Core\FileUploader;

class MoviesController
{
    /**
     * GET /api/v1/movies
     * Список фильмов с пагинацией и фильтрами.
     */
    public function index(Request $request): void
    {
        $db = Database::getInstance();

        $page = max(1, (int) $request->query('page', 1));
        $perPage = min(100, max(1, (int) $request->query('per_page', 20)));
        $offset = ($page - 1) * $perPage;

        $where = [];
        $params = [];

        // Фильтр по тематике
        $themeId = $request->query('theme_id');
        if ($themeId !== null) {
            $where[] = 'm.id IN (SELECT movie_id FROM movie_themes WHERE theme_id = :theme_id)';
            $params[':theme_id'] = (int) $themeId;
        }

        // Фильтр по наличию вопросов квиза
        $hasQuiz = $request->query('has_quiz');
        if ($hasQuiz !== null) {
            $where[] = 'm.has_quiz_questions = :has_quiz';
            $params[':has_quiz'] = (int) $hasQuiz;
        }

        // Фильтр по наличию видео для лото
        $hasLotto = $request->query('has_lotto');
        if ($hasLotto !== null) {
            $where[] = 'm.has_lotto_entry = :has_lotto';
            $params[':has_lotto'] = (int) $hasLotto;
        }

        // Поиск по названию/режиссёру
        $search = $request->query('search');
        if ($search !== null && $search !== '') {
            $where[] = '(m.title LIKE :search OR m.director LIKE :search)';
            $params[':search'] = '%' . $search . '%';
        }

        // Фильтр по году
        $year = $request->query('year');
        if ($year !== null) {
            $where[] = 'm.release_year = :year';
            $params[':year'] = (int) $year;
        }

        // Фильтр по жанру
        $genre = $request->query('genre');
        if ($genre !== null && $genre !== '') {
            $where[] = 'm.genre = :genre';
            $params[':genre'] = $genre;
        }

        $whereClause = !empty($where) ? 'WHERE ' . implode(' AND ', $where) : '';

        // Общее количество
        $total = (int) $db->fetchColumn(
            "SELECT COUNT(*) FROM movies m {$whereClause}",
            $params
        );

        // Получаем данные
        $movies = $db->fetchAll(
            "SELECT m.* FROM movies m {$whereClause} ORDER BY m.title ASC LIMIT :limit OFFSET :offset",
            array_merge($params, [':limit' => $perPage, ':offset' => $offset])
        );

        Response::paginated($movies, $page, $perPage, $total);
    }

    /**
     * GET /api/v1/movies/{id}
     * Детали фильма с вопросами и тематиками.
     */
    public function show(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);

        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        // Тематики
        $movie['themes'] = $db->fetchAll(
            'SELECT t.* FROM themes t 
             INNER JOIN movie_themes mt ON t.id = mt.theme_id 
             WHERE mt.movie_id = :id 
             ORDER BY t.sort_order',
            [':id' => $id]
        );

        // Вопросы квиза
        $movie['questions'] = $db->fetchAll(
            'SELECT * FROM movie_questions WHERE movie_id = :id ORDER BY sort_order',
            [':id' => $id]
        );

        Response::success($movie);
    }

    /**
     * POST /api/v1/movies
     * Создать новый фильм.
     */
    public function store(Request $request): void
    {
        $db = Database::getInstance();

        $title = trim((string) $request->input('title', ''));

        if (empty($title)) {
            Response::error('Movie title is required', 422);
            return;
        }

        $director = $request->input('director');
        $mainCast = $request->input('main_cast');
        $releaseYear = $request->input('release_year');
        $genre = $request->input('genre');
        $imdbUrl = $request->input('imdb_url');
        $kinopoiskUrl = $request->input('kinopoisk_url');
        $duration = $request->input('duration_seconds');
        $notes = $request->input('notes');

        $id = $db->insert(
            'INSERT INTO movies (title, director, main_cast, release_year, genre, imdb_url, kinopoisk_url, duration_seconds, notes) 
             VALUES (:title, :director, :main_cast, :release_year, :genre, :imdb_url, :kinopoisk_url, :duration, :notes)',
            [
                ':title'         => $title,
                ':director'      => $director,
                ':main_cast'     => $mainCast,
                ':release_year'  => $releaseYear !== null ? (int) $releaseYear : null,
                ':genre'         => $genre,
                ':imdb_url'      => $imdbUrl,
                ':kinopoisk_url' => $kinopoiskUrl,
                ':duration'      => $duration !== null ? (int) $duration : null,
                ':notes'         => $notes,
            ]
        );

        // Привязка тематик
        $themeIds = $request->input('theme_ids', []);
        if (is_array($themeIds) && !empty($themeIds)) {
            $this->syncThemes($id, $themeIds);
        }

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);

        Response::created($movie);
    }

    /**
     * PUT /api/v1/movies/{id}
     * Обновить фильм.
     */
    public function update(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        $fields = [
            'title'            => 'title',
            'director'         => 'director',
            'main_cast'        => 'main_cast',
            'release_year'     => 'release_year',
            'genre'            => 'genre',
            'imdb_url'         => 'imdb_url',
            'kinopoisk_url'    => 'kinopoisk_url',
            'duration_seconds' => 'duration',
            'notes'            => 'notes',
        ];

        foreach ($fields as $inputKey => $dbColumn) {
            $value = $request->input($inputKey);
            if ($value !== null) {
                if ($inputKey === 'release_year') {
                    $value = $value !== null && $value !== '' ? (int) $value : null;
                } elseif ($inputKey === 'duration_seconds') {
                    $value = $value !== null && $value !== '' ? (int) $value : null;
                } else {
                    $value = trim((string) $value);
                }
                $updates[] = "{$dbColumn} = :{$dbColumn}";
                $params[":{$dbColumn}"] = $value;
            }
        }

        if (!empty($updates)) {
            $sql = 'UPDATE movies SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        // Синхронизация тематик
        $themeIds = $request->input('theme_ids');
        if (is_array($themeIds)) {
            $this->syncThemes($id, $themeIds);
        }

        $updated = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/movies/{id}
     * Удалить фильм и все связанные медиафайлы.
     */
    public function destroy(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        $uploader = new FileUploader();

        // Удаляем медиафайлы
        if (!empty($movie['video_clip_path'])) {
            $uploader->delete($movie['video_clip_path']);
        }
        if (!empty($movie['screenshot_path'])) {
            $uploader->delete($movie['screenshot_path']);
        }

        // Каскадное удаление из БД
        $db->execute('DELETE FROM movies WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    /**
     * POST /api/v1/movies/{id}/upload/video
     * Загрузить видеоотрывок (.mp4).
     */
    public function uploadVideo(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('No file uploaded', 400);
            return;
        }

        $uploader = new FileUploader();
        $file = $request->file('file');

        // Удаляем старый файл
        if (!empty($movie['video_clip_path'])) {
            $uploader->delete($movie['video_clip_path']);
        }

        // Загружаем новый
        $result = $uploader->upload($file, 'video', ['mp4']);

        // Обновляем БД
        $db->execute(
            'UPDATE movies SET video_clip_path = :path, has_lotto_entry = 1 WHERE id = :id',
            [':path' => $result['url'], ':id' => $id]
        );

        Response::success([
            'path'     => $result['url'],
            'filename' => $result['filename'],
            'size'     => $result['size'],
            'mime'     => $result['mime'],
        ]);
    }

    /**
     * POST /api/v1/movies/{id}/upload/screenshot
     * Загрузить скриншот (.jpg/.png).
     */
    public function uploadScreenshot(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('No file uploaded', 400);
            return;
        }

        $uploader = new FileUploader();
        $file = $request->file('file');

        // Удаляем старый файл
        if (!empty($movie['screenshot_path'])) {
            $uploader->delete($movie['screenshot_path']);
        }

        // Загружаем новый
        $result = $uploader->upload($file, 'screenshots', ['jpg', 'jpeg', 'png']);

        // Обновляем БД
        $db->execute(
            'UPDATE movies SET screenshot_path = :path WHERE id = :id',
            [':path' => $result['url'], ':id' => $id]
        );

        Response::success([
            'path'     => $result['url'],
            'filename' => $result['filename'],
            'size'     => $result['size'],
            'mime'     => $result['mime'],
        ]);
    }

    // ============================================================
    // Приватные методы
    // ============================================================

    /**
     * Синхронизация тематик.
     */
    private function syncThemes(int $movieId, array $themeIds): void
    {
        $db = Database::getInstance();

        // Удаляем все текущие связи
        $db->execute('DELETE FROM movie_themes WHERE movie_id = :id', [':id' => $movieId]);

        // Добавляем новые
        foreach ($themeIds as $themeId) {
            $themeId = (int) $themeId;
            if ($themeId > 0) {
                $db->execute(
                    'INSERT INTO movie_themes (movie_id, theme_id) VALUES (:movie_id, :theme_id)',
                    [':movie_id' => $movieId, ':theme_id' => $themeId]
                );
            }
        }
    }
}
