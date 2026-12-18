<?php
/**
 * MusicTracksController — CRUD музыкальных треков + загрузка медиа.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;
use App\Core\FileUploader;
use App\Core\WorkerRunner;

class MusicTracksController
{
	/**вспомогательные методы проверки прав пользователя**/
	
	private function getAuthContext(Request $request): array
    {
        $auth = $request->getAttribute('auth_user') ?? [];
        return [
            'role'    => $auth['role'] ?? 'admin',
            'user_id' => (int) ($auth['user_id'] ?? 0),
        ];
    }

    private function canModifyTrack(array $auth, array $track): bool
    {
        if ($auth['role'] === 'admin') {
            return true;
        }
        return (int) ($track['created_by_user_id'] ?? 0) === $auth['user_id'] && (int) ($track['is_public'] ?? 1) === 0;
    }

    /**
     * GET /api/v1/music-tracks
     * Список треков с пагинацией и фильтрами.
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
            $where[] = 'mt.id IN (SELECT music_track_id FROM music_track_themes WHERE theme_id = :theme_id)';
            $params[':theme_id'] = (int) $themeId;
        }

        // Фильтр по наличию вопросов квиза
        $hasQuiz = $request->query('has_quiz');
        if ($hasQuiz !== null) {
            $where[] = 'mt.has_quiz_questions = :has_quiz';
            $params[':has_quiz'] = (int) $hasQuiz;
        }

        // Фильтр по наличию MIDI
        $hasMelody = $request->query('has_melody');
        if ($hasMelody !== null) {
            $where[] = 'mt.has_melody_midi = :has_melody';
            $params[':has_melody'] = (int) $hasMelody;
        }

        // Фильтр по наличию минусовки
        $hasVoice = $request->query('has_voice');
        if ($hasVoice !== null) {
            $where[] = 'mt.has_voice_show = :has_voice';
            $params[':has_voice'] = (int) $hasVoice;
        }

        // Фильтр по лото
        $hasLotto = $request->query('has_lotto');
        if ($hasLotto !== null) {
            $where[] = 'mt.has_lotto_entry = :has_lotto';
            $params[':has_lotto'] = (int) $hasLotto;
        }

        // Поиск по названию/исполнителю
        $search = $request->query('search');
        if ($search !== null && $search !== '') {
            $where[] = '(mt.title LIKE :search OR mt.artist LIKE :search)';
            $params[':search'] = '%' . $search . '%';
        }
		// условие видимости треков по пользователям
		$auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host') {
            $where[] = '(mt.is_public = 1 OR mt.created_by_user_id = :owner_id)';
            $params[':owner_id'] = $auth['user_id'];
        }

        $whereClause = !empty($where) ? 'WHERE ' . implode(' AND ', $where) : '';

        // Общее количество
        $total = (int) $db->fetchColumn(
            "SELECT COUNT(*) FROM music_tracks mt {$whereClause}",
            $params
        );

        // Получаем данные
        $tracks = $db->fetchAll(
            "SELECT mt.*, u.display_name AS author_name FROM music_tracks mt 
             LEFT JOIN users u ON mt.created_by_user_id = u.id 
             {$whereClause} ORDER BY mt.is_public ASC, mt.artist ASC, mt.title ASC LIMIT :limit OFFSET :offset",
            array_merge($params, [':limit' => $perPage, ':offset' => $offset])
        );


        Response::paginated($tracks, $page, $perPage, $total);
    }

    /**
     * GET /api/v1/music-tracks/{id}
     * Детали трека с вопросами, MIDI-нарезками и тематиками.
     */
    public function show(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);

        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }
		
		//Проверка доступа
		$auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host' && (int) $track['is_public'] !== 1 && (int) $track['created_by_user_id'] !== $auth['user_id']) {
			Response::error('Нет доступа к приватному треку другого ведущего', 403);
			return;
        }
        $track['can_edit'] = $this->canModifyTrack($auth, $track);


        // Тематики
        $track['themes'] = $db->fetchAll(
            'SELECT t.* FROM themes t 
             INNER JOIN music_track_themes mtt ON t.id = mtt.theme_id 
             WHERE mtt.music_track_id = :id 
             ORDER BY t.sort_order',
            [':id' => $id]
        );

        // Вопросы квиза
        $track['questions'] = $db->fetchAll(
            'SELECT * FROM music_track_questions WHERE music_track_id = :id ORDER BY sort_order',
            [':id' => $id]
        );

        // MIDI-нарезки
        $track['midi_cuts'] = $db->fetchAll(
            'SELECT * FROM music_track_midi_cuts WHERE music_track_id = :id ORDER BY note_count',
            [':id' => $id]
        );

        Response::success($track);
    }

    /**
     * POST /api/v1/music-tracks
     * Создать новый трек.
     */
    public function store(Request $request): void
    {
        $db = Database::getInstance();

        $title = trim((string) $request->input('title', ''));
        $artist = trim((string) $request->input('artist', ''));

        if (empty($title) || empty($artist)) {
            Response::error('Title and artist are required', 422);
            return;
        }

        $auth = $this->getAuthContext($request);
        $createdBy = $auth['role'] === 'host' ? $auth['user_id'] : null;
        $isPublic = $auth['role'] === 'host' ? 0 : 1;

        $id = $db->insert(
            'INSERT INTO music_tracks (created_by_user_id, is_public, title, artist, album, release_year, genre, duration_seconds, notes) 
             VALUES (:created_by, :is_public, :title, :artist, :album, :release_year, :genre, :duration, :notes)',
            [
                ':created_by'   => $createdBy,
                ':is_public'    => $isPublic,
                ':title'        => $title,
                ':artist'       => $artist,
                ':album'        => $album,
                ':release_year' => $releaseYear !== null ? (int) $releaseYear : null,
                ':genre'        => $genre,
                ':duration'     => $duration !== null ? (int) $duration : null,
                ':notes'        => $notes,
            ]
        );


        // Привязка тематик
        $themeIds = $request->input('theme_ids', []);
        if (is_array($themeIds) && !empty($themeIds)) {
            $this->syncThemes($id, $themeIds);
        }

        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);

        Response::created($track);
    }

    /**
     * PUT /api/v1/music-tracks/{id}
     * Обновить трек.
     */
    public function update(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }
		
		if (!$this->canModifyTrack($this->getAuthContext($request), $track)) {
            Response::error('Вы можете редактировать только свои личные треки', 403);
            return;
        }


        $updates = [];
        $params = [':id' => $id];

        $fields = [
            'title'            => 'title',
            'artist'           => 'artist',
            'album'            => 'album',
            'release_year'     => 'release_year',
            'genre'            => 'genre',
            'duration_seconds' => 'duration',
            'notes'            => 'notes',
        ];

        foreach ($fields as $inputKey => $dbColumn) {
            $value = $request->input($inputKey);
            if ($value !== null) {
                if (in_array($inputKey, ['release_year', 'duration_seconds'], true)) {
                    $value = $value !== null && $value !== '' ? (int) $value : null;
                } else {
                    $value = trim((string) $value);
                }
                $updates[] = "{$dbColumn} = :{$dbColumn}";
                $params[":{$dbColumn}"] = $value;
            }
        }

        if (!empty($updates)) {
            $sql = 'UPDATE music_tracks SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        // Синхронизация тематик
        $themeIds = $request->input('theme_ids');
        if (is_array($themeIds)) {
            $this->syncThemes($id, $themeIds);
        }

        $updated = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/music-tracks/{id}
     * Удалить трек и все связанные медиафайлы.
     */
    public function destroy(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }
		
		if (!$this->canModifyTrack($this->getAuthContext($request), $track)) {
            Response::error('Вы можете редактировать только свои личные треки', 403);
            return;
        }

        $uploader = new FileUploader();

        // Удаляем все медиафайлы
        $mediaFields = ['full_track_path', 'video_clip_path', 'midi_full_path', 'minus_path', 'subtitle_path'];
        foreach ($mediaFields as $field) {
            if (!empty($track[$field])) {
                $uploader->delete($track[$field]);
            }
        }

        // Удаляем MIDI-нарезки
        $cuts = $db->fetchAll(
            'SELECT file_path FROM music_track_midi_cuts WHERE music_track_id = :id',
            [':id' => $id]
        );
        foreach ($cuts as $cut) {
            $uploader->delete($cut['file_path']);
        }

        // Каскадное удаление из БД (FOREIGN KEY ON DELETE CASCADE)
        $db->execute('DELETE FROM music_tracks WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    // ============================================================
    // Загрузка медиафайлов
    // ============================================================

    /**
     * POST /api/v1/music-tracks/{id}/upload/track
     * Загрузить полный трек (.mp3).
     */
    public function uploadTrack(Request $request, int $id): void
    {
        $this->uploadMedia($request, $id, 'full_track_path', 'music', ['mp3']);
    }

    /**
     * POST /api/v1/music-tracks/{id}/upload/video
     * Загрузить видеоклип (.mp4).
     */
    public function uploadVideo(Request $request, int $id): void
    {
        $auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host') {
            Response::error('Ведущим запрещена загрузка видеофайлов', 403);
            return;
        }
        $this->uploadMedia($request, $id, 'video_clip_path', 'video', ['mp4']);
    }


    /**
     * POST /api/v1/music-tracks/{id}/upload/midi
     * Загрузить MIDI + автонарезка через cut_midi.py.
     */
    public function uploadMidi(Request $request, int $id): void
    {
        $auth = $this->getAuthContext($request);
        if (!$this->canModifyTrack($auth, $track)) {
            Response::error('Вы можете загружать файлы только в свои личные треки', 403);
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('No file uploaded', 400);
            return;
        }

        $file = $request->file('file');
        if ($auth['role'] === 'host' && in_array($dbField, ['full_track_path', 'minus_path'], true)) {
            $maxHostAudio = 2 * 1024 * 1024; // 2 МБ
            if ((int) ($file['size'] ?? 0) > $maxHostAudio) {
                Response::error('Размер аудиофайла для ведущего не должен превышать 2 МБ', 422);
                return;
            }
        }

		
		$db = Database::getInstance();

        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }
		
		if (!$this->canModifyTrack($this->getAuthContext($request), $track)) {
            Response::error('Вы можете редактировать только свои личные треки', 403);
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('No file uploaded', 400);
            return;
        }

        $uploader = new FileUploader();
        $file = $request->file('file');

        // Удаляем старый MIDI и нарезки
        if (!empty($track['midi_full_path'])) {
            $uploader->delete($track['midi_full_path']);
        }
        $db->execute('DELETE FROM music_track_midi_cuts WHERE music_track_id = :id', [':id' => $id]);

        // Загружаем полный MIDI
        $result = $uploader->upload($file, 'midi/full', ['mid', 'midi']);

        // Обновляем трек
        $db->execute(
            'UPDATE music_tracks SET midi_full_path = :path, has_melody_midi = 1 WHERE id = :id',
            [':path' => $result['url'], ':id' => $id]
        );

        // Запускаем нарезку через Python
        $cuts = [];
        try {
            $runner = new WorkerRunner();
            $outputDir = $uploader->getUploadPath() . DIRECTORY_SEPARATOR . 'midi' . DIRECTORY_SEPARATOR . 'cuts';

            $cutResult = $runner->cutMidi($result['path'], $outputDir);

            // Сохраняем нарезки в БД
            foreach ($cutResult['cuts'] as $cut) {
                $cutUrl = '/uploads/midi/cuts/' . $cut['file'];

                $db->insert(
                    'INSERT INTO music_track_midi_cuts (music_track_id, note_count, file_path) 
                     VALUES (:track_id, :note_count, :path)',
                    [
                        ':track_id'   => $id,
                        ':note_count' => $cut['note_count'],
                        ':path'       => $cutUrl,
                    ]
                );

                $cuts[] = [
                    'note_count' => $cut['note_count'],
                    'path'       => $cutUrl,
                ];
            }
        } catch (\RuntimeException $e) {
            // Если нарезка не удалась — не блокируем загрузку MIDI
            //midi уже сохранён, нарезки можно сделать позже
            $cuts = ['error' => $e->getMessage()];
        }

        Response::success([
            'full_path' => $result['url'],
            'cuts'      => $cuts,
        ]);
    }

    /**
     * POST /api/v1/music-tracks/{id}/upload/minus
     * Загрузить минусовку (.mp3/.wav).
     */
    public function uploadMinus(Request $request, int $id): void
    {
        $this->uploadMedia($request, $id, 'minus_path', 'music', ['mp3', 'wav']);
    }

    /**
     * POST /api/v1/music-tracks/{id}/upload/subtitles
     * Загрузить субтитры (.lrc/.srt).
     */
    public function uploadSubtitles(Request $request, int $id): void
    {
        $this->uploadMedia($request, $id, 'subtitle_path', 'subtitles', ['lrc', 'srt']);
    }

    /**
     * POST /api/v1/music-tracks/{id}/midi/recut
     * Перенарезать MIDI с указанием сдвига стартовой ноты.
     */
    public function recutMidi(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }
		
		if (!$this->canModifyTrack($this->getAuthContext($request), $track)) {
            Response::error('Вы можете редактировать только свои личные треки', 403);
            return;
        }

        if (empty($track['midi_full_path'])) {
            Response::error('No MIDI file uploaded for this track', 400);
            return;
        }

        $offset = (int) $request->input('start_note_offset', 0);
        $noteCounts = $request->input('note_counts', [3, 4, 5, 6, 7]);

        if (!is_array($noteCounts) || empty($noteCounts)) {
            $noteCounts = [3, 4, 5, 6, 7];
        }

        $uploader = new FileUploader();
        $midiPath = $uploader->urlToPath($track['midi_full_path']);

        if ($midiPath === null || !file_exists($midiPath)) {
            Response::error('MIDI file not found on disk', 404);
            return;
        }

        // Сначала получаем старые файлы нарезок
        $oldCuts = $db->fetchAll(
            'SELECT file_path FROM music_track_midi_cuts WHERE music_track_id = :id',
            [':id' => $id]
        );

        // Удаляем старые файлы нарезок с диска
        foreach ($oldCuts as $oldCut) {
            $uploader->delete($oldCut['file_path']);
        }

        // Теперь удаляем записи из БД
        $db->execute('DELETE FROM music_track_midi_cuts WHERE music_track_id = :id', [':id' => $id]);

        // Запускаем нарезку
        $runner = new WorkerRunner();
        $outputDir = $uploader->getUploadPath() . DIRECTORY_SEPARATOR . 'midi' . DIRECTORY_SEPARATOR . 'cuts';

        $cutResult = $runner->cutMidi($midiPath, $outputDir, $offset, $noteCounts);

        // Сохраняем новые нарезки
        $cuts = [];
        foreach ($cutResult['cuts'] as $cut) {
            $cutUrl = '/uploads/midi/cuts/' . $cut['file'];

            $db->insert(
                'INSERT INTO music_track_midi_cuts (music_track_id, note_count, file_path, start_note_offset) 
                 VALUES (:track_id, :note_count, :path, :offset)',
                [
                    ':track_id'   => $id,
                    ':note_count' => $cut['note_count'],
                    ':path'       => $cutUrl,
                    ':offset'     => $offset,
                ]
            );

            $cuts[] = [
                'note_count' => $cut['note_count'],
                'path'       => $cutUrl,
            ];
        }

        // Обновляем offset в записи (берём из первой нарезки)
        Response::success([
            'offset'   => $offset,
            'cuts'     => $cuts,
            'details'  => [
                'selected_track'      => $cutResult['selected_track'] ?? null,
                'total_melodic_notes' => $cutResult['total_melodic_notes'] ?? null,
            ],
        ]);
    }

    /**
     * GET /api/v1/music-tracks/{id}/midi-cuts
     * Получить список MIDI-нарезок.
     */
    public function getMidiCuts(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $track = $db->fetch('SELECT id FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }

        $cuts = $db->fetchAll(
            'SELECT * FROM music_track_midi_cuts WHERE music_track_id = :id ORDER BY note_count',
            [':id' => $id]
        );

        Response::success($cuts);
    }

    // ============================================================
    // Приватные методы
    // ============================================================

    /**
     * Универсальный метод загрузки медиафайла.
     */
    private function uploadMedia(Request $request, int $id, string $dbField, string $subfolder, array $extensions): void
    {
        $auth = $this->getAuthContext($request);
        if (!$this->canModifyTrack($auth, $track)) {
            Response::error('Вы можете загружать файлы только в свои личные треки', 403);
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('No file uploaded', 400);
            return;
        }

        $file = $request->file('file');
        if ($auth['role'] === 'host' && in_array($dbField, ['full_track_path', 'minus_path'], true)) {
            $maxHostAudio = 2 * 1024 * 1024; // 2 МБ
            if ((int) ($file['size'] ?? 0) > $maxHostAudio) {
                Response::error('Размер аудиофайла для ведущего не должен превышать 2 МБ', 422);
                return;
            }
        }
		
		$db = Database::getInstance();

        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('No file uploaded', 400);
            return;
        }

        $uploader = new FileUploader();
        $file = $request->file('file');

        // Удаляем старый файл (если есть)
        if (!empty($track[$dbField])) {
            $uploader->delete($track[$dbField]);
        }

        // Загружаем новый
        $result = $uploader->upload($file, $subfolder, $extensions);

        // Обновляем БД
        $db->execute(
            "UPDATE music_tracks SET {$dbField} = :path WHERE id = :id",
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
     * Синхронизация тематик (удаляет старые, добавляет новые).
     */
    private function syncThemes(int $trackId, array $themeIds): void
    {
        $db = Database::getInstance();

        // Удаляем все текущие связи
        $db->execute('DELETE FROM music_track_themes WHERE music_track_id = :id', [':id' => $trackId]);

        // Добавляем новые
        foreach ($themeIds as $themeId) {
            $themeId = (int) $themeId;
            if ($themeId > 0) {
                $db->execute(
                    'INSERT INTO music_track_themes (music_track_id, theme_id) VALUES (:track_id, :theme_id)',
                    [':track_id' => $trackId, ':theme_id' => $themeId]
                );
            }
        }
    }
	
	    /**
     * POST /api/v1/music-tracks/{id}/publish
     * Перенести личный трек ведущего в общий пул (только admin).
     */
    public function publish(Request $request, int|string $id): void
    {
        $auth = $this->getAuthContext($request);
        if ($auth['role'] !== 'admin') {
            Response::error('Только администратор может переносить треки в общий пул', 403);
            return;
        }

        $db = Database::getInstance();
        $db->execute('UPDATE music_tracks SET is_public = 1 WHERE id = :id', [':id' => (int) $id]);
        Response::success(['is_public' => 1]);
    }
}
