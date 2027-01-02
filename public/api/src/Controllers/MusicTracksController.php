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
        $role = (string) ($auth['role'] ?? '');
        if (!in_array($role, ['admin', 'host', 'jury'], true)) {
            $role = '';
        }
        return [
            'role'    => $role,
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
    /**
     * GET /api/v1/music-tracks
     * Список треков с пагинацией и фильтрами.
     */
    public function index(Request $request): void
    {
        $db = Database::getInstance();

        $page = max(1, (int) $request->query('page', 1));
        $perPage = min(1000, max(1, (int) $request->query('per_page', 20)));
        $offset = ($page - 1) * $perPage;

        $where = [];
        $params = [];

        // Фильтр по тематике
        $themeId = $request->query('theme_id');
        if ($themeId !== null && $themeId !== '') {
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

        // Фильтр для «Шоу Голос»: заполнено хотя бы одно поле из блока 2.2
        // (ссылка на ролик VK также считается готовностью — плеер работает онлайн до скачивания клипа)
        $voiceReady = $request->query('voice_ready');
        if ($voiceReady === '1') {
            $where[] = "(
                (mt.minus_path IS NOT NULL AND mt.minus_path != '') OR
                (mt.video_clip_path IS NOT NULL AND mt.video_clip_path != '') OR
                (mt.midi_full_path IS NOT NULL AND mt.midi_full_path != '') OR
                (mt.subtitle_path IS NOT NULL AND mt.subtitle_path != '') OR
                (mt.vk_video_url IS NOT NULL AND mt.vk_video_url != '')
            )";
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

        // Условие видимости треков по пользователям
        $auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host') {
            $where[] = '(mt.is_public = 1 OR mt.created_by_user_id = :owner_id)';
            $params[':owner_id'] = $auth['user_id'];
        }

        $whereClause = !empty($where) ? 'WHERE ' . implode(' AND ', $where) : '';

        $total = (int) $db->fetchColumn(
            "SELECT COUNT(*) FROM music_tracks mt {$whereClause}",
            $params
        );

        $tracks = $db->fetchAll(
            "SELECT mt.*, u.display_name AS author_name FROM music_tracks mt 
             LEFT JOIN users u ON mt.created_by_user_id = u.id 
             {$whereClause} ORDER BY mt.is_public ASC, mt.artist ASC, mt.title ASC LIMIT :limit OFFSET :offset",
            array_merge($params, [':limit' => $perPage, ':offset' => $offset])
        );

        if ($voiceReady === '1' && !empty($tracks)) {
            $trackIds = array_map(static fn(array $t): int => (int) $t['id'], $tracks);
            $placeholders = implode(',', $trackIds);
            $themeRows = $db->fetchAll(
                "SELECT mtt.music_track_id, t.id AS theme_id, t.name AS theme_name
                 FROM music_track_themes mtt
                 INNER JOIN themes t ON t.id = mtt.theme_id
                 WHERE mtt.music_track_id IN ({$placeholders})
                 ORDER BY t.sort_order ASC"
            );

            $themesByTrack = [];
            foreach ($themeRows as $tr) {
                $tid = (int) $tr['music_track_id'];
                $themesByTrack[$tid][] = [
                    'id'   => (int) $tr['theme_id'],
                    'name' => (string) $tr['theme_name'],
                ];
            }

            $uploader = new FileUploader();
            foreach ($tracks as &$t) {
                $tid = (int) $t['id'];
                $t['themes'] = $themesByTrack[$tid] ?? [];
                $t['lyrics_preview'] = null;
                if (!empty($t['subtitle_path'])) {
                    $subFile = $uploader->urlToPath($t['subtitle_path']);
                    if ($subFile && file_exists($subFile)) {
                        $rawSub = $this->extractSubtitleText($subFile);
                        $clean = preg_replace('/\[\d{1,3}:\d{2}(?:[.,]\d{1,3})?\]/', '', $rawSub);
                        $clean = preg_replace('/<\d{1,3}:\d{2}(?:[.,]\d{1,3})?>/', '', (string) $clean);
                        $clean = preg_replace('/^\d+\s*$/m', '', (string) $clean);
                        $clean = preg_replace('/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->.*$/m', '', (string) $clean);
                        $t['lyrics_preview'] = trim((string) $clean);
                    }
                }
            }
            unset($t);
        }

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

        // Проверка доступа
        $auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host' && (int) $track['is_public'] !== 1 && (int) $track['created_by_user_id'] !== $auth['user_id']) {
            Response::error('Нет доступа к приватному треку другого ведущего', 403);
            return;
        }
        $track['can_edit'] = $this->canModifyTrack($auth, $track);

        // Читаем содержимое файла субтитров (.lrc, .srt, .kar) для редактора
        $track['subtitle_content'] = null;
        if (!empty($track['subtitle_path'])) {
            $uploader = new FileUploader();
            $subFile = $uploader->urlToPath($track['subtitle_path']);
            if ($subFile && file_exists($subFile)) {
                $track['subtitle_content'] = $this->extractSubtitleText($subFile);
            }
        }

        // Тематики
        $track['themes'] = $db->fetchAll(
            'SELECT t.* FROM themes t 
             INNER JOIN music_track_themes mtt ON t.id = mtt.theme_id 
             WHERE mtt.music_track_id = :id 
             ORDER BY t.sort_order',
            [':id' => $id]
        );

        // Вопросы квиза
        $trackQuestions = $db->fetchAll(
            'SELECT * FROM music_track_questions WHERE music_track_id = :id ORDER BY sort_order',
            [':id' => $id]
        );
        foreach ($trackQuestions as &$tq) {
            $tq['answer_options'] = !empty($tq['answer_options'])
                ? json_decode((string) $tq['answer_options'], true)
                : null;
        }
        unset($tq);
        $track['questions'] = $trackQuestions;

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

        if ($title === '' || $artist === '') {
            Response::error('Title and artist are required', 422);
            return;
        }

        $albumRaw = $request->input('album');
        $album = ($albumRaw !== null && trim((string) $albumRaw) !== '') ? trim((string) $albumRaw) : null;

        $releaseYearRaw = $request->input('release_year');
        $releaseYear = ($releaseYearRaw !== null && $releaseYearRaw !== '') ? (int) $releaseYearRaw : null;

        $genreRaw = $request->input('genre');
        $genre = ($genreRaw !== null && trim((string) $genreRaw) !== '') ? trim((string) $genreRaw) : null;

        $durationRaw = $request->input('duration_seconds');
        $duration = ($durationRaw !== null && $durationRaw !== '') ? (int) $durationRaw : null;

        $notesRaw = $request->input('notes');
        $notes = ($notesRaw !== null && trim((string) $notesRaw) !== '') ? trim((string) $notesRaw) : null;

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
                ':release_year' => $releaseYear,
                ':genre'        => $genre,
                ':duration'     => $duration,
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
            'duration_seconds' => 'duration_seconds',
            'notes'            => 'notes',
        ];

        foreach ($fields as $inputKey => $dbColumn) {
            $value = $request->input($inputKey);
            if ($value !== null) {
                if (in_array($inputKey, ['release_year', 'duration_seconds'], true)) {
                    $value = $value !== '' ? (int) $value : null;
                } else {
                    $value = trim((string) $value);
                }
                $updates[] = "{$dbColumn} = :{$dbColumn}";
                $params[":{$dbColumn}"] = $value;
            }
        }
		
        $lottoStart = $request->input('lotto_start_sec');
        if ($lottoStart !== null) {
            $updates[] = 'lotto_start_sec = :lotto_start_sec';
            $params[':lotto_start_sec'] = max(0.0, (float) $lottoStart);
        }

        $lottoUseSubtitles = $request->input('lotto_use_subtitles');
        if ($lottoUseSubtitles !== null) {
            $updates[] = 'lotto_use_subtitles = :lotto_use_subtitles';
            $params[':lotto_use_subtitles'] = (int) $lottoUseSubtitles ? 1 : 0;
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
        $mediaFields = ['full_track_path', 'video_clip_path', 'midi_full_path', 'minus_path', 'vocals_path', 'subtitle_path'];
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
     */
    public function uploadTrack(Request $request, int $id): void
    {
        $this->uploadMedia($request, $id, 'full_track_path', 'music', ['mp3'], ['has_lotto_entry' => 1]);
    }

    /**
     * POST /api/v1/music-tracks/{id}/upload/video
     */
    public function uploadVideo(Request $request, int $id): void
    {
        $auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host') {
            Response::error('Ведущим запрещена загрузка видеофайлов', 403);
            return;
        }
        $this->uploadMedia($request, $id, 'video_clip_path', 'video', ['mp4', 'webm'], [
            'has_voice_show'  => 1,
            'has_lotto_entry' => 1,
        ]);
    }
    /**
     * DELETE /api/v1/music-tracks/{id}/video
     * Удалить видеоклип трека.
     */
    public function deleteVideo(Request $request, int $id): void
    {
        $auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host') {
            Response::error('Ведущим запрещено удаление видеофайлов', 403);
            return;
        }

        $db = Database::getInstance();
        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }

        if (!empty($track['video_clip_path'])) {
            $uploader = new FileUploader();
            $uploader->delete($track['video_clip_path']);
        }

        $hasAudio = !empty($track['full_track_path']) ? 1 : 0;
        $db->execute(
            'UPDATE music_tracks SET video_clip_path = NULL, has_lotto_entry = :has_lotto WHERE id = :id',
            [':has_lotto' => $hasAudio, ':id' => $id]
        );

        Response::success(['deleted' => true]);
    }


    /**
     * POST /api/v1/music-tracks/{id}/upload/midi
     */
    public function uploadMidi(Request $request, int $id): void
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

        if (!$request->hasFile('file')) {
            Response::error('No file uploaded', 400);
            return;
        }

        $uploader = new FileUploader();
        $file = $request->file('file');

        if (!empty($track['midi_full_path'])) {
            $uploader->delete($track['midi_full_path']);
        }
        $db->execute('DELETE FROM music_track_midi_cuts WHERE music_track_id = :id', [':id' => $id]);

        $result = $uploader->upload($file, 'midi/full', ['mid', 'midi', 'kar']);

        $db->execute(
            'UPDATE music_tracks SET midi_full_path = :path, has_melody_midi = 1 WHERE id = :id',
            [':path' => $result['url'], ':id' => $id]
        );

        $cuts = [];
        try {
            $runner = new WorkerRunner();
            $outputDir = $uploader->getUploadPath() . DIRECTORY_SEPARATOR . 'midi' . DIRECTORY_SEPARATOR . 'cuts';
            $cutResult = $runner->cutMidi($result['path'], $outputDir);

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
            $cuts = ['error' => $e->getMessage()];
        }

        Response::success([
            'full_path' => $result['url'],
            'cuts'      => $cuts,
        ]);
    }

    /**
     * POST /api/v1/music-tracks/{id}/upload/minus
     * Загрузить минусовку (.mp3/.wav/.kar).
     */
    public function uploadMinus(Request $request, int $id): void
    {
        $this->uploadMedia($request, $id, 'minus_path', 'music', ['mp3', 'wav', 'kar'], ['has_voice_show' => 1]);
    }

    /**
     * POST /api/v1/music-tracks/{id}/upload/subtitles
     * Загрузить субтитры (.lrc/.srt/.kar/.txt) или сохранить текст из визуального редактора.
     */
    public function uploadSubtitles(Request $request, int $id): void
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

        // Вариант А: сохранение текста из визуального редактора LRC
        $rawContent = $request->input('content');
        if (!$request->hasFile('file') && $rawContent !== null) {
            if (!empty($track['subtitle_path'])) {
                $uploader->delete($track['subtitle_path']);
            }
            $subDir = $uploader->getUploadPath() . DIRECTORY_SEPARATOR . 'subtitles';
            if (!is_dir($subDir)) {
                mkdir($subDir, 0755, true);
            }
            $fileName = 'track_' . $id . '_' . time() . '.lrc';
            $fullPath = $subDir . DIRECTORY_SEPARATOR . $fileName;
            file_put_contents($fullPath, (string) $rawContent);
            $url = '/uploads/subtitles/' . $fileName;

            $db->execute(
                'UPDATE music_tracks SET subtitle_path = :path, has_voice_show = 1 WHERE id = :id',
                [':path' => $url, ':id' => $id]
            );

            Response::success([
                'path'             => $url,
                'subtitle_content' => (string) $rawContent,
            ]);
            return;
        }

        // Вариант Б: загрузка файла .lrc / .srt / .kar / .txt
        if (!$request->hasFile('file')) {
            Response::error('Файл или текст субтитров не передан', 400);
            return;
        }

        $file = $request->file('file');
        if (!empty($track['subtitle_path'])) {
            $uploader->delete($track['subtitle_path']);
        }

        $result = $uploader->upload($file, 'subtitles', ['lrc', 'srt', 'kar', 'txt']);
        $parsedText = $this->extractSubtitleText($result['path']);

        $db->execute(
            'UPDATE music_tracks SET subtitle_path = :path, has_voice_show = 1 WHERE id = :id',
            [':path' => $result['url'], ':id' => $id]
        );

        Response::success([
            'path'             => $result['url'],
            'filename'         => $result['filename'],
            'subtitle_content' => $parsedText,
        ]);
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
     * POST /api/v1/music-tracks/{id}/midi/from-vocals
     * Быстро перегенерировать эталонный MIDI и нарезки из уже сохранённой а-капеллы.
     */
    public function generateMidiFromVocals(Request $request, int $id): void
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

        if (empty($track['vocals_path'])) {
            Response::error('У трека нет извлечённой а-капеллы', 422);
            return;
        }

        $uploader = new FileUploader();
        $vocalsPath = $uploader->urlToPath($track['vocals_path']);
        if (!$vocalsPath || !file_exists($vocalsPath)) {
            Response::error('Файл а-капеллы не найден на диске', 404);
            return;
        }

        $uploadBase = rtrim((string) getenv('UPLOAD_PATH'), '\\/');
        $midiFullDir = $uploadBase . DIRECTORY_SEPARATOR . 'midi' . DIRECTORY_SEPARATOR . 'full';
        if (!is_dir($midiFullDir)) {
            mkdir($midiFullDir, 0755, true);
        }

        $midiFilename = 'voc_' . $id . '_' . time() . '.mid';
        $midiOutPath = $midiFullDir . DIRECTORY_SEPARATOR . $midiFilename;
        $midiUrl = '/uploads/midi/full/' . $midiFilename;

        try {
            $runner = new WorkerRunner();
            $midiOptions = [
                'median_ms'   => (int) $request->input('median_ms', 220),
                'min_note_ms' => (int) $request->input('min_note_ms', 240),
                'sensitivity' => (int) $request->input('sensitivity', 75),
                'quantize_ms' => (int) $request->input('quantize_ms', 30),
            ];
            $res = $runner->vocalsToMidi($vocalsPath, $midiOutPath, $midiOptions);

            if (!empty($track['midi_full_path'])) {
                $uploader->delete($track['midi_full_path']);
            }
            $db->execute(
                'UPDATE music_tracks SET midi_full_path = :midi, has_melody_midi = 1 WHERE id = :id',
                [':midi' => $midiUrl, ':id' => $id]
            );

            $oldCuts = $db->fetchAll('SELECT file_path FROM music_track_midi_cuts WHERE music_track_id = :id', [':id' => $id]);
            foreach ($oldCuts as $oldCut) {
                $uploader->delete($oldCut['file_path']);
            }
            $db->execute('DELETE FROM music_track_midi_cuts WHERE music_track_id = :id', [':id' => $id]);

            $cutsDir = $uploadBase . DIRECTORY_SEPARATOR . 'midi' . DIRECTORY_SEPARATOR . 'cuts';
            $cutResult = $runner->cutMidi($midiOutPath, $cutsDir);
            foreach ($cutResult['cuts'] as $cut) {
                $db->insert(
                    'INSERT INTO music_track_midi_cuts (music_track_id, note_count, file_path) VALUES (:tid, :nc, :path)',
                    [
                        ':tid'  => $id,
                        ':nc'   => $cut['note_count'],
                        ':path' => '/uploads/midi/cuts/' . $cut['file'],
                    ]
                );
            }

            Response::success([
                'midi_url'   => $midiUrl,
                'note_count' => $res['note_count'] ?? 0,
            ]);
        } catch (\Throwable $e) {
            Response::error('Ошибка генерации MIDI из а-капеллы: ' . $e->getMessage(), 500);
        }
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

    /**
     * POST /api/v1/music-tracks/{id}/separate-vocal
     * Запустить в фоне разделение MP3 на минусовку и а-капеллу + генерацию MIDI (только admin).
     */
    public function separateVocal(Request $request, int $id): void
    {
        $auth = $this->getAuthContext($request);
        if ($auth['role'] !== 'admin') {
            Response::error('Автоматическое разделение трека доступно только администратору', 403);
            return;
        }

        $db = Database::getInstance();
        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }
        if (empty($track['full_track_path'])) {
            Response::error('Сначала загрузите основной MP3-файл трека', 422);
            return;
        }

        $uploadBase = rtrim((string) getenv('UPLOAD_PATH'), '\\/');
        $musicDir = $uploadBase . DIRECTORY_SEPARATOR . 'music';
        if (!is_dir($musicDir)) {
            mkdir($musicDir, 0755, true);
        }

        $jobId = $id . '_' . time() . '_' . random_int(100, 999);
        $jobFile = $musicDir . DIRECTORY_SEPARATOR . 'job_sep_' . $jobId . '.json';
        file_put_contents($jobFile, json_encode(['status' => 'processing'], JSON_UNESCAPED_UNICODE));

        $phpBin = PHP_BINARY ?: 'php';
        if (stripos(basename($phpBin), 'php-cgi') !== false) {
            $cliCandidate = dirname($phpBin) . DIRECTORY_SEPARATOR . 'php.exe';
            if (file_exists($cliCandidate)) {
                $phpBin = $cliCandidate;
            }
        }

        $workersPath = getenv('WORKERS_PATH') ?: (dirname(__DIR__, 4) . DIRECTORY_SEPARATOR . 'workers');
        $scriptPath = $workersPath . DIRECTORY_SEPARATOR . 'run_separate.php';

        if (!file_exists($scriptPath)) {
            Response::error("Скрипт воркера не найден: {$scriptPath}", 500);
            return;
        }

        $bootLog = $uploadBase . DIRECTORY_SEPARATOR . 'separate_vocal.log';
        $psErrLog = $uploadBase . DIRECTORY_SEPARATOR . 'separate_ps_err.log';
        @file_put_contents(
            $bootLog,
            '[' . date('Y-m-d H:i:s') . "] Dispatching separateVocal track={$id}, job={$jobId}, php={$phpBin}" . PHP_EOL,
            FILE_APPEND
        );

        if (stripos(PHP_OS_FAMILY, 'Windows') !== false) {
            try {
                $psScript = sprintf(
                    "Start-Process -FilePath '%s' -ArgumentList @('%s','%d','%s') -WorkingDirectory '%s' -WindowStyle Hidden -RedirectStandardOutput '%s' -RedirectStandardError '%s'",
                    str_replace("'", "''", $phpBin),
                    str_replace("'", "''", $scriptPath),
                    $id,
                    $jobId,
                    str_replace("'", "''", $workersPath),
                    str_replace("'", "''", $bootLog),
                    str_replace("'", "''", $psErrLog)
                );
                $encoded = base64_encode(mb_convert_encoding($psScript, 'UTF-16LE', 'UTF-8'));

                $descriptors = [
                    0 => ['pipe', 'r'],
                    1 => ['pipe', 'w'],
                    2 => ['pipe', 'w'],
                ];
                $proc = proc_open(
                    ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded],
                    $descriptors,
                    $pipes,
                    $workersPath
                );
                if (!is_resource($proc)) {
                    throw new \RuntimeException('Не удалось запустить powershell.exe через proc_open');
                }
                fclose($pipes[0]);
                fclose($pipes[1]);
                fclose($pipes[2]);
                proc_close($proc);
            } catch (\Throwable $e) {
                @unlink($jobFile);
                Response::error('Ошибка запуска фонового процесса: ' . $e->getMessage(), 500);
                return;
            }
        } else {
            exec('"' . $phpBin . '" "' . $scriptPath . '" ' . $id . ' ' . $jobId . ' >>"' . $bootLog . '" 2>&1 &');
        }

        Response::success([
            'status' => 'processing',
            'job_id' => $jobId,
        ]);
    }
    
	
    /**
     * GET /api/v1/music-tracks/{id}/separate-status?job_id=...
     * Проверка статуса фонового разделения трека.
     */
    public function separateStatus(Request $request, int $id): void
    {
        $jobId = preg_replace('/[^a-zA-Z0-9_]/', '', (string) $request->query('job_id', ''));
        $uploadBase = rtrim((string) getenv('UPLOAD_PATH'), '\\/');
        $jobFile = $uploadBase . DIRECTORY_SEPARATOR . 'music' . DIRECTORY_SEPARATOR . 'job_sep_' . $jobId . '.json';

        if ($jobId === '' || !file_exists($jobFile)) {
            Response::notFound('Задача разделения не найдена');
            return;
        }

        $data = json_decode((string) file_get_contents($jobFile), true) ?: ['status' => 'processing'];
        if (($data['status'] ?? '') !== 'processing') {
            @unlink($jobFile);
        }

        Response::success($data);
    }

    /**
     * POST /api/v1/music-tracks/{id}/align-lyrics
     * Запустить в фоне пословную синхронизацию текста песни (Enhanced LRC).
     */
    public function alignLyrics(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }

        if (!$this->canModifyTrack($this->getAuthContext($request), $track)) {
            Response::error('Нет прав на изменение этого трека', 403);
            return;
        }

        if (empty($track['vocals_path']) && empty($track['full_track_path'])) {
            Response::error('Сначала выполните разделение MP3 на а-капеллу или загрузите трек', 422);
            return;
        }

        $rawLang = strtolower(trim((string) $request->input('language', '')));
        if (!in_array($rawLang, ['ru', 'en', 'auto'], true)) {
            $meta = ($track['title'] ?? '') . ' ' . ($track['artist'] ?? '');
            $rawLang = preg_match('/[а-яА-ЯёЁ]/u', $meta) ? 'ru' : 'en';
        }

        $uploadBase = rtrim((string) getenv('UPLOAD_PATH'), '\\/');
        $subDir = $uploadBase . DIRECTORY_SEPARATOR . 'subtitles';
        if (!is_dir($subDir)) {
            mkdir($subDir, 0755, true);
        }

        $jobId = $id . '_' . time() . '_' . random_int(100, 999);
        $jobFile = $subDir . DIRECTORY_SEPARATOR . 'job_align_' . $jobId . '.json';
        $srcTextFile = $subDir . DIRECTORY_SEPARATOR . 'job_align_' . $jobId . '.txt';

        $lyricsText = (string) $request->input('lyrics_text', '');



        file_put_contents($srcTextFile, $lyricsText);
        file_put_contents($jobFile, json_encode(['status' => 'processing'], JSON_UNESCAPED_UNICODE));

        $phpBin = PHP_BINARY ?: 'php';
        if (stripos(basename($phpBin), 'php-cgi') !== false) {
            $cliCandidate = dirname($phpBin) . DIRECTORY_SEPARATOR . 'php.exe';
            if (file_exists($cliCandidate)) {
                $phpBin = $cliCandidate;
            }
        }

        $workersPath = getenv('WORKERS_PATH') ?: (dirname(__DIR__, 4) . DIRECTORY_SEPARATOR . 'workers');
        $scriptPath = $workersPath . DIRECTORY_SEPARATOR . 'run_align.php';
        $bootLog = $uploadBase . DIRECTORY_SEPARATOR . 'align_lyrics.log';
        $psErrLog = $uploadBase . DIRECTORY_SEPARATOR . 'align_ps_err.log';

        if (stripos(PHP_OS_FAMILY, 'Windows') !== false) {
            try {
                $psScript = sprintf(
                    "Start-Process -FilePath '%s' -ArgumentList @('%s','%d','%s','%s') -WorkingDirectory '%s' -WindowStyle Hidden -RedirectStandardOutput '%s' -RedirectStandardError '%s'",
                    str_replace("'", "''", $phpBin),
                    str_replace("'", "''", $scriptPath),
                    $id,
                    $jobId,
                    $rawLang,
                    str_replace("'", "''", $workersPath),
                    str_replace("'", "''", $bootLog),
                    str_replace("'", "''", $psErrLog)
                );

                $encoded = base64_encode(mb_convert_encoding($psScript, 'UTF-16LE', 'UTF-8'));
                $proc = proc_open(
                    ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded],
                    [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
                    $pipes,
                    $workersPath
                );
                if (!is_resource($proc)) {
                    throw new \RuntimeException('Не удалось запустить powershell.exe');
                }
                fclose($pipes[0]);
                fclose($pipes[1]);
                fclose($pipes[2]);
                proc_close($proc);
            } catch (\Throwable $e) {
                @unlink($jobFile);
                @unlink($srcTextFile);
                Response::error('Ошибка запуска синхронизации: ' . $e->getMessage(), 500);
                return;
            }
        } else {
            exec('"' . $phpBin . '" "' . $scriptPath . '" ' . $id . ' ' . $jobId . ' >>"' . $bootLog . '" 2>&1 &');
        }

        Response::success([
            'status' => 'processing',
            'job_id' => $jobId,
        ]);
    }

    /**
     * GET /api/v1/music-tracks/{id}/align-status?job_id=...
     */
    public function alignStatus(Request $request, int $id): void
    {
        $jobId = preg_replace('/[^a-zA-Z0-9_]/', '', (string) $request->query('job_id', ''));
        $uploadBase = rtrim((string) getenv('UPLOAD_PATH'), '\\/');
        $jobFile = $uploadBase . DIRECTORY_SEPARATOR . 'subtitles' . DIRECTORY_SEPARATOR . 'job_align_' . $jobId . '.json';

        if ($jobId === '' || !file_exists($jobFile)) {
            Response::notFound('Задача синхронизации не найдена');
            return;
        }

        $data = json_decode((string) file_get_contents($jobFile), true) ?: ['status' => 'processing'];
        if (($data['status'] ?? '') !== 'processing') {
            @unlink($jobFile);
        }

        Response::success($data);
    }

    /**
     * POST /api/v1/music-tracks/{id}/search-lrclib
     * Поиск субтитров (.lrc) или текста песни в открытой базе LRCLIB.
     */
    public function searchLrclib(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }

        if (!$this->canModifyTrack($this->getAuthContext($request), $track)) {
            Response::error('Нет прав на изменение этого трека', 403);
            return;
        }

        $query = trim((string) $request->input('query', ''));
        if ($query === '') {
            $artist = trim((string) ($track['artist'] ?? ''));
            $title = trim((string) ($track['title'] ?? ''));
            $query = trim($artist . ($artist !== '' && $title !== '' ? ' - ' : '') . $title);
        }

        if ($query === '') {
            Response::error('Укажите исполнителя и название трека для поиска', 422);
            return;
        }

        try {
            $runner = new WorkerRunner();
            $data = $runner->searchLrclib($query);
            Response::success($data);
        } catch (\Throwable $e) {
            Response::error($e->getMessage(), 500);
        }
    }

    /**
     * POST /api/v1/music-tracks/lookup-metadata
     * Поиск альбома и года выпуска по исполнителю/названию: iTunes Search API
     * (без ключа) + Last.fm, если LASTFM_API_KEY задан. Внешние API недоступны —
     * возвращаем пустой список, не падая.
     */
    public function lookupMetadata(Request $request): void
    {
        $artist = trim((string) $request->input('artist', ''));
        $title = trim((string) $request->input('title', ''));

        if ($artist === '' && $title === '') {
            Response::error('Укажите исполнителя или название трека', 422);
            return;
        }

        $candidates = $this->searchItunesMetadata($artist, $title);

        if (count(array_filter($candidates, static fn (array $item): bool => $item['release_year'] !== null)) < 3) {
            foreach ($this->searchLastFmMetadata($artist, $title) as $item) {
                $candidates[] = $item;
            }
        }

        $unique = [];
        foreach ($candidates as $item) {
            $key = mb_strtolower($item['album'] . '|' . ($item['release_year'] ?? ''));
            if (!isset($unique[$key])) {
                $unique[$key] = $item;
            }
        }

        $items = array_values($unique);
        usort($items, static function (array $a, array $b): int {
            $scoreA = ($a['album'] !== '' ? 2 : 0) + ($a['release_year'] !== null ? 1 : 0);
            $scoreB = ($b['album'] !== '' ? 2 : 0) + ($b['release_year'] !== null ? 1 : 0);

            return $scoreB <=> $scoreA;
        });

        Response::success(['items' => array_slice($items, 0, 8)]);
    }

    /** Коды ошибок curl, связанные с проверкой TLS-сертификата (числовые — константы CURLE_* есть не во всех сборках PHP). */
    private const SSL_ERROR_CODES = [
        35, // CURLE_SSL_CONNECT_ERROR
        58, // CURLE_SSL_CERTPROBLEM
        59, // CURLE_SSL_CIPHER
        60, // CURLE_PEER_FAILED_VERIFICATION
        77, // CURLE_SSL_CACERT_BADFILE
    ];

    /**
     * GET-запрос внешнего API (User-Agent MMGames/1.0, таймаут 6 сек).
     * null при сетевой ошибке, не-JSON или пустом ответе — внешний API недоступен без падения.
     */
    private function httpGetJson(string $url): ?array
    {
        $body = null;

        try {
            if (function_exists('curl_init')) {
                $errno = 0;
                $body = $this->curlGet($url, true, $errno);
                if ($body === null && in_array($errno, self::SSL_ERROR_CODES, true)) {
                    $body = $this->curlGet($url, false);
                }
            } else {
                $body = file_get_contents($url, false, stream_context_create([
                    'http' => [
                        'timeout' => 6,
                        'header' => "User-Agent: MMGames/1.0\r\n",
                    ],
                    'ssl' => [
                        'verify_peer' => false,
                        'verify_peer_name' => false,
                    ],
                ]));
            }
        } catch (\Throwable $e) {
            return null;
        }

        if (!is_string($body) || $body === '') {
            return null;
        }

        $decoded = json_decode($body, true);

        return is_array($decoded) ? $decoded : null;
    }

    /**
     * curl-запрос с таймаутом 6 сек. null при ошибке; $errno — код ошибки curl.
     * TLS-проверка включена; при ошибках сертификата (Windows PHP без curl.cainfo)
     * вызывающий делает повтор с $verifyTls = false.
     */
    private function curlGet(string $url, bool $verifyTls, ?int &$errno = null): ?string
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_TIMEOUT => 6,
            CURLOPT_CONNECTTIMEOUT => 6,
            CURLOPT_HTTPHEADER => ['User-Agent: MMGames/1.0', 'Accept: application/json'],
            CURLOPT_SSL_VERIFYPEER => $verifyTls,
            CURLOPT_SSL_VERIFYHOST => $verifyTls ? 2 : 0,
        ]);

        $body = curl_exec($ch);
        $errno = curl_errno($ch);

        if (PHP_VERSION_ID < 80500) {
            curl_close($ch);
        }

        if ($errno !== 0 || !is_string($body) || $body === '') {
            return null;
        }

        return $body;
    }

    /** 4-значный год в разумных границах, иначе null. */
    private function normalizeReleaseYear(string $raw): ?int
    {
        if (preg_match('/^\d{4}$/', $raw) !== 1) {
            return null;
        }

        $year = (int) $raw;
        if ($year < 1900 || $year > (int) date('Y') + 1) {
            return null;
        }

        return $year;
    }

    /**
     * Кандидаты релизов из iTunes Search API (ключ не требуется).
     * Для кириллицы сначала country=RU, при пустом результате — без country и затем US.
     */
    private function searchItunesMetadata(string $artist, string $title): array
    {
        $term = trim($artist . ' ' . $title);
        if ($term === '') {
            return [];
        }

        $isCyrillic = preg_match('/[а-яА-ЯёЁ]/u', $term) === 1;

        $raw = $this->fetchItunesResults($term, $isCyrillic ? 'RU' : 'US');
        if ($raw === [] && $isCyrillic) {
            $raw = $this->fetchItunesResults($term, '');
            if ($raw === []) {
                $raw = $this->fetchItunesResults($term, 'US');
            }
        }

        $candidates = [];
        foreach ($raw as $item) {
            if (!is_array($item)) {
                continue;
            }

            $album = trim((string) ($item['collectionName'] ?? ''));
            $album = trim((string) preg_replace('/\s*-\s*Single$/i', '', $album));
            $releaseYear = $this->normalizeReleaseYear(substr((string) ($item['releaseDate'] ?? ''), 0, 4));

            if ($album === '' && $releaseYear === null) {
                continue;
            }

            $candidates[] = [
                'artist'       => (string) ($item['artistName'] ?? ''),
                'title'        => (string) ($item['trackName'] ?? ''),
                'album'        => $album,
                'release_year' => $releaseYear,
                'genre'        => (string) ($item['primaryGenreName'] ?? ''),
                'artwork_url'  => (string) ($item['artworkUrl100'] ?? ''),
                'source'       => 'iTunes',
            ];
        }

        return $candidates;
    }

    /** Сырые results из iTunes Search API (пустой массив при недоступности API). */
    private function fetchItunesResults(string $term, string $country): array
    {
        $url = 'https://itunes.apple.com/search?term=' . rawurlencode($term)
            . '&media=music&entity=song&limit=10';
        if ($country !== '') {
            $url .= '&country=' . rawurlencode($country);
        }

        $data = $this->httpGetJson($url);
        if (!$data || !isset($data['results']) || !is_array($data['results'])) {
            return [];
        }

        return $data['results'];
    }

    /**
     * Дополнительный кандидат из Last.fm (требуется LASTFM_API_KEY).
     * Год берётся из track/wiki/published, при его отсутствии — из album.getInfo.
     */
    private function searchLastFmMetadata(string $artist, string $title): array
    {
        $apiKey = trim((string) getenv('LASTFM_API_KEY'));
        if ($apiKey === '' || $artist === '' || $title === '') {
            return [];
        }

        $data = $this->httpGetJson(
            'https://ws.audioscrobbler.com/2.0/?method=track.getInfo'
            . '&api_key=' . rawurlencode($apiKey)
            . '&artist=' . rawurlencode($artist)
            . '&track=' . rawurlencode($title)
            . '&format=json'
        );

        $track = $data['track'] ?? null;
        if (!is_array($track)) {
            return [];
        }

        $albumRaw = $track['album'] ?? '';
        $album = is_array($albumRaw)
            ? trim((string) ($albumRaw['title'] ?? ''))
            : trim((string) $albumRaw);
        if ($album === '') {
            return [];
        }

        $releaseYear = $this->normalizeReleaseYear(
            (preg_match('/\b(19\d{2}|20\d{2})\b/', (string) ($track['wiki']['published'] ?? ''), $m) === 1) ? $m[1] : ''
        );

        if ($releaseYear === null) {
            $albumData = $this->httpGetJson(
                'https://ws.audioscrobbler.com/2.0/?method=album.getInfo'
                . '&api_key=' . rawurlencode($apiKey)
                . '&artist=' . rawurlencode($artist)
                . '&album=' . rawurlencode($album)
                . '&format=json'
            );

            $published = $albumData['album']['wiki']['published'] ?? '';
            if (preg_match('/\b(19\d{2}|20\d{2})\b/', (string) $published, $m) === 1) {
                $releaseYear = $this->normalizeReleaseYear($m[1]);
            }
        }

        return [[
            'artist'       => $artist,
            'title'        => $title,
            'album'        => $album,
            'release_year' => $releaseYear,
            'genre'        => '',
            'artwork_url'  => '',
            'source'       => 'Last.fm',
        ]];
    }

    /** Ссылки на видео принимаются только с доменов VK. */
    private const VK_URL_PATTERN = '~^https?://(?:(?:www|m|clips)\.)?(?:vk\.com|vkvideo\.ru|vk\.ru)(?::(?:80|443))?(?:[/?#]|$)~i';

    /** Разрешённые символы спецификации сортировки yt-dlp (-S). */
    private const YTDLP_SORT_PATTERN = '#^[A-Za-z0-9_:+,.\[\]()<> -]{1,80}$#';

    /**
     * Проверить и нормализовать ссылку на ролик VK (только http(s) и домены vk.com / vkvideo.ru / vk.ru).
     */
    private function normalizeVkUrl(string $rawUrl): ?string
    {
        $url = trim($rawUrl);
        if ($url === '' || strlen($url) > 2000 || preg_match('/[\s\x00-\x1F]/', $url) === 1) {
            return null;
        }
        if (preg_match(self::VK_URL_PATTERN, $url) !== 1) {
            return null;
        }

        $parts = parse_url($url);
        if (!is_array($parts) || empty($parts['host'])) {
            return null;
        }
        if (isset($parts['user']) || isset($parts['pass'])) {
            return null;
        }
        if (isset($parts['port']) && !in_array((int) $parts['port'], [80, 443], true)) {
            return null;
        }

        return preg_match('#^(?:www\.|m\.|clips\.)?(?:vk\.com|vkvideo\.ru|vk\.ru)$#i', $parts['host']) === 1
            ? $url
            : null;
    }

    /**
     * Спека сортировки yt-dlp: только allowlist-символы, иначе значение по умолчанию.
     */
    private function normalizeYtdlpSort(string $rawSort): string
    {
        $sort = trim($rawSort);
        if ($sort === '' || str_starts_with($sort, '-')) {
            return '+res:720';
        }

        return preg_match(self::YTDLP_SORT_PATTERN, $sort) === 1 ? $sort : '+res:720';
    }

    /**
     * Извлечь исполнителя и название песни из ролика VK через yt-dlp --dump-single-json.
     *
     * @return array{artist: string, title: string}
     */
    private function extractVkVideoMeta(string $vkUrl): array
    {
        $safeUrl = $this->normalizeVkUrl($vkUrl);
        if ($safeUrl === null) {
            throw new \RuntimeException('Разрешены только ссылки на видео с vk.com, vkvideo.ru или vk.ru');
        }

        $ytdlpBin = getenv('YTDLP_PATH') ?: 'yt-dlp';
        // Разделитель '--' исключает трактовку ссылки как опции yt-dlp
        $metaCmd = [$ytdlpBin, '--no-playlist', '--dump-single-json', '--no-warnings', '--', $safeUrl];

        $descriptors = [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ];
        $proc = @proc_open($metaCmd, $descriptors, $pipes);
        if (!is_resource($proc)) {
            throw new \RuntimeException('Не удалось запустить yt-dlp для чтения метаданных');
        }
        fclose($pipes[0]);
        $stdout = (string) stream_get_contents($pipes[1]);
        $stderr = (string) stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $exitCode = proc_close($proc);

        $info = json_decode($stdout, true);
        if ($exitCode !== 0 || !is_array($info)) {
            $errMsg = trim($stderr) !== '' ? mb_substr(trim($stderr), -350) : "код {$exitCode}";
            throw new \RuntimeException('Не удалось получить данные видео из VK: ' . $errMsg);
        }

        $artist = trim((string) ($info['artist'] ?? $info['creator'] ?? ''));
        $title = trim((string) ($info['track'] ?? ''));
        $rawTitle = trim((string) ($info['title'] ?? ''));

        if ($artist === '' || $title === '') {
            $cleanedRaw = preg_replace('/\s*[\(\[\|].*$/u', '', $rawTitle) ?? $rawTitle;
            $cleanedRaw = trim($cleanedRaw);
            if (preg_match('/^(.+?)\s*[-–—]\s*(.+)$/u', $cleanedRaw, $m)) {
                if ($artist === '') {
                    $artist = trim($m[1]);
                }
                if ($title === '') {
                    $title = trim($m[2]);
                }
            }
        }

        if ($artist === '') {
            $artist = trim((string) ($info['uploader'] ?? ''));
        }
        if ($title === '') {
            $title = $rawTitle;
        }

        return [
            'artist' => mb_substr($artist, 0, 255, 'UTF-8'),
            'title'  => mb_substr($title, 0, 255, 'UTF-8'),
        ];
    }

    /**
     * POST /api/v1/music-tracks/preview-vk
     * Получить распарсенные исполнителя и название ролика VK для подтверждения перед запуском импорта.
     */
    public function previewVk(Request $request): void
    {
        $auth = $this->getAuthContext($request);
        if (!in_array($auth['role'], ['admin', 'host'], true)) {
            Response::error('Импорт видео из VK доступен администратору и ведущему', 403);
            return;
        }

        $vkUrl = $this->normalizeVkUrl((string) $request->input('vk_url', ''));
        if ($vkUrl === null) {
            Response::error('Укажите корректную ссылку на видео VK (vk.com, vkvideo.ru или vk.ru)', 422);
            return;
        }

        try {
            $meta = $this->extractVkVideoMeta($vkUrl);
            Response::success($meta);
        } catch (\Throwable $e) {
            Response::error($e->getMessage(), 422);
        }
    }


    /**
     * POST /api/v1/music-tracks/create-from-vk
     * Создать трек в БД с подтверждёнными метаданными и запустить полный фоновый импорт из VK.
     */
    public function createFromVk(Request $request): void
    {
        $auth = $this->getAuthContext($request);
        if (!in_array($auth['role'], ['admin', 'host'], true)) {
            Response::error('Импорт видео из VK доступен администратору и ведущему', 403);
            return;
        }

        $vkUrl = $this->normalizeVkUrl((string) $request->input('vk_url', ''));
        if ($vkUrl === null) {
            Response::error('Укажите корректную ссылку на видео VK (vk.com, vkvideo.ru или vk.ru)', 422);
            return;
        }

        $ytdlpSort = $this->normalizeYtdlpSort((string) $request->input('ytdlp_sort', '+res:720'));
        $themeIds = $request->input('theme_ids', []);
        // «Шоу Голос» передаёт false: воркер только скачивает клип и MP3 (без Demucs/Whisper)
        $fullPipeline = (bool) $request->input('full_pipeline', true);

        $artist = trim((string) $request->input('artist', ''));
        $title = trim((string) $request->input('title', ''));

        if ($artist === '' || $title === '') {
            try {
                $meta = $this->extractVkVideoMeta($vkUrl);
                if ($artist === '') {
                    $artist = $meta['artist'];
                }
                if ($title === '') {
                    $title = $meta['title'];
                }
            } catch (\Throwable $e) {
                Response::error($e->getMessage(), 422);
                return;
            }
        }

        if ($artist === '') {
            $artist = 'Неизвестный исполнитель';
        }
        if ($title === '') {
            $title = 'Клип VK ' . date('d.m.Y H:i');
        }

        $db = Database::getInstance();
        $isHost = $auth['role'] === 'host';
        $trackId = $db->insert(
            'INSERT INTO music_tracks (created_by_user_id, is_public, title, artist, vk_video_url, has_voice_show)
             VALUES (:uid, :is_public, :title, :artist, :vk_url, 1)',
            [
                ':uid'       => $auth['user_id'] > 0 ? $auth['user_id'] : null,
                ':is_public' => $isHost ? 0 : 1,
                ':title'     => mb_substr($title, 0, 255, 'UTF-8'),
                ':artist'    => mb_substr($artist, 0, 255, 'UTF-8'),
                ':vk_url'    => mb_substr($vkUrl, 0, 2048, 'UTF-8'),
            ]
        );

        if (is_array($themeIds)) {
            foreach ($themeIds as $tid) {
                $tidInt = (int) $tid;
                if ($tidInt > 0) {
                    $db->execute(
                        'INSERT IGNORE INTO music_track_themes (music_track_id, theme_id) VALUES (:track_id, :theme_id)',
                        [':track_id' => $trackId, ':theme_id' => $tidInt]
                    );
                }
            }
        }

        $uploadBase = rtrim((string) getenv('UPLOAD_PATH'), '\\/');
        $videoDir = $uploadBase . DIRECTORY_SEPARATOR . 'video';
        if (!is_dir($videoDir)) {
            mkdir($videoDir, 0755, true);
        }

        $jobId = $trackId . '_' . time() . '_' . random_int(100, 999);
        $jobFile = $videoDir . DIRECTORY_SEPARATOR . 'job_vk_' . $jobId . '.json';
        file_put_contents($jobFile, json_encode([
            'status'        => 'processing',
            'step'          => 'starting',
            'step_label'    => "Создан трек «{$artist} — {$title}». Запуск скачивания...",
            'vk_url'        => $vkUrl,
            'ytdlp_sort'    => $ytdlpSort,
            'full_pipeline' => $fullPipeline,
        ], JSON_UNESCAPED_UNICODE));

        $phpBin = PHP_BINARY ?: 'php';
        if (stripos(basename($phpBin), 'php-cgi') !== false) {
            $cliCandidate = dirname($phpBin) . DIRECTORY_SEPARATOR . 'php.exe';
            if (file_exists($cliCandidate)) {
                $phpBin = $cliCandidate;
            }
        }

        $workersPath = getenv('WORKERS_PATH') ?: (dirname(__DIR__, 4) . DIRECTORY_SEPARATOR . 'workers');
        $scriptPath = $workersPath . DIRECTORY_SEPARATOR . 'run_vk_import.php';
        $bootLog = $uploadBase . DIRECTORY_SEPARATOR . 'vk_import.log';
        $psErrLog = $uploadBase . DIRECTORY_SEPARATOR . 'vk_import_ps_err.log';

        if (stripos(PHP_OS_FAMILY, 'Windows') !== false) {
            $psScript = sprintf(
                "Start-Process -FilePath '%s' -ArgumentList @('%s','%d','%s') -WorkingDirectory '%s' -WindowStyle Hidden -RedirectStandardOutput '%s' -RedirectStandardError '%s'",
                str_replace("'", "''", $phpBin),
                str_replace("'", "''", $scriptPath),
                $trackId,
                $jobId,
                str_replace("'", "''", $workersPath),
                str_replace("'", "''", $bootLog),
                str_replace("'", "''", $psErrLog)
            );
            $encoded = base64_encode(mb_convert_encoding($psScript, 'UTF-16LE', 'UTF-8'));
            $procBg = proc_open(
                ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded],
                [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
                $pipesBg,
                $workersPath
            );
            if (!is_resource($procBg)) {
                @unlink($jobFile);
                Response::error('Трек создан, но не удалось запустить фоновый процесс импорта', 500);
                return;
            }
            fclose($pipesBg[0]);
            fclose($pipesBg[1]);
            fclose($pipesBg[2]);
            proc_close($procBg);
        } else {
            exec('"' . $phpBin . '" "' . $scriptPath . '" ' . $trackId . ' ' . $jobId . ' >>"' . $bootLog . '" 2>&1 &');
        }

        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $trackId]);

        Response::success([
            'track'    => $track,
            'track_id' => $trackId,
            'job_id'   => $jobId,
            'artist'   => $artist,
            'title'    => $title,
        ]);
    }

    /**
     * POST /api/v1/music-tracks/{id}/import-vk
     * Запустить в фоне импорт клипа из VK (yt-dlp + MP3 + а-капелла/минус + eLRC).
     */
    public function importVk(Request $request, int $id): void
    {
        $auth = $this->getAuthContext($request);
        if ($auth['role'] !== 'admin') {
            Response::error('Импорт видео из VK доступен только администратору', 403);
            return;
        }

        $db = Database::getInstance();
        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }

        $vkUrl = $this->normalizeVkUrl((string) $request->input('vk_url', ''));
        if ($vkUrl === null) {
            Response::error('Укажите корректную ссылку на видео VK (vk.com, vkvideo.ru или vk.ru)', 422);
            return;
        }

        $ytdlpSort = $this->normalizeYtdlpSort((string) $request->input('ytdlp_sort', '+res:720'));
        $fullPipeline = (bool) $request->input('full_pipeline', true);

        $uploadBase = rtrim((string) getenv('UPLOAD_PATH'), '\\/');
        $videoDir = $uploadBase . DIRECTORY_SEPARATOR . 'video';
        if (!is_dir($videoDir)) {
            mkdir($videoDir, 0755, true);
        }

        $jobId = $id . '_' . time() . '_' . random_int(100, 999);
        $jobFile = $videoDir . DIRECTORY_SEPARATOR . 'job_vk_' . $jobId . '.json';
        file_put_contents($jobFile, json_encode([
            'status'        => 'processing',
            'step'          => 'starting',
            'step_label'    => 'Запуск задачи импорта из VK...',
            'vk_url'        => $vkUrl,
            'ytdlp_sort'    => $ytdlpSort,
            'full_pipeline' => $fullPipeline,
        ], JSON_UNESCAPED_UNICODE));

        $phpBin = PHP_BINARY ?: 'php';
        if (stripos(basename($phpBin), 'php-cgi') !== false) {
            $cliCandidate = dirname($phpBin) . DIRECTORY_SEPARATOR . 'php.exe';
            if (file_exists($cliCandidate)) {
                $phpBin = $cliCandidate;
            }
        }

        $workersPath = getenv('WORKERS_PATH') ?: (dirname(__DIR__, 4) . DIRECTORY_SEPARATOR . 'workers');
        $scriptPath = $workersPath . DIRECTORY_SEPARATOR . 'run_vk_import.php';
        $bootLog = $uploadBase . DIRECTORY_SEPARATOR . 'vk_import.log';
        $psErrLog = $uploadBase . DIRECTORY_SEPARATOR . 'vk_import_ps_err.log';

        if (stripos(PHP_OS_FAMILY, 'Windows') !== false) {
            $psScript = sprintf(
                "Start-Process -FilePath '%s' -ArgumentList @('%s','%d','%s') -WorkingDirectory '%s' -WindowStyle Hidden -RedirectStandardOutput '%s' -RedirectStandardError '%s'",
                str_replace("'", "''", $phpBin),
                str_replace("'", "''", $scriptPath),
                $id,
                $jobId,
                str_replace("'", "''", $workersPath),
                str_replace("'", "''", $bootLog),
                str_replace("'", "''", $psErrLog)
            );
            $encoded = base64_encode(mb_convert_encoding($psScript, 'UTF-16LE', 'UTF-8'));
            $proc = proc_open(
                ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded],
                [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
                $pipes,
                $workersPath
            );
            if (!is_resource($proc)) {
                @unlink($jobFile);
                Response::error('Не удалось запустить фоновый процесс импорта', 500);
                return;
            }
            fclose($pipes[0]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            proc_close($proc);
        } else {
            exec('"' . $phpBin . '" "' . $scriptPath . '" ' . $id . ' ' . $jobId . ' >>"' . $bootLog . '" 2>&1 &');
        }

        Response::success([
            'status' => 'processing',
            'job_id' => $jobId,
        ]);
    }

    /**
     * GET /api/v1/music-tracks/{id}/import-vk-status?job_id=...
     */
    public function importVkStatus(Request $request, int $id): void
    {
        $jobId = preg_replace('/[^a-zA-Z0-9_]/', '', (string) $request->query('job_id', ''));
        $uploadBase = rtrim((string) getenv('UPLOAD_PATH'), '\\/');
        $jobFile = $uploadBase . DIRECTORY_SEPARATOR . 'video' . DIRECTORY_SEPARATOR . 'job_vk_' . $jobId . '.json';

        if ($jobId === '' || !file_exists($jobFile)) {
            Response::notFound('Задача импорта не найдена');
            return;
        }

        $data = json_decode((string) file_get_contents($jobFile), true) ?: ['status' => 'processing'];
        if (($data['status'] ?? '') !== 'processing') {
            @unlink($jobFile);
        }

        Response::success($data);
    }


    // ============================================================
    // Приватные методы
    // ============================================================

    /**
     * Универсальный метод загрузки медиафайла.
     */
    private function uploadMedia(
        Request $request,
        int $id,
        string $dbField,
        string $subfolder,
        array $extensions,
        array $extraColumns = []
    ): void {
        $db = Database::getInstance();
        $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $id]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }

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
            $maxHostAudio = 2 * 1024 * 1024;
            if ((int) ($file['size'] ?? 0) > $maxHostAudio) {
                Response::error('Размер аудиофайла для ведущего не должен превышать 2 МБ', 422);
                return;
            }
        }

        $uploader = new FileUploader();
        if (!empty($track[$dbField])) {
            $uploader->delete($track[$dbField]);
        }

        $result = $uploader->upload($file, $subfolder, $extensions);

        $setParts = ["{$dbField} = :path"];
        $params = [':path' => $result['url'], ':id' => $id];
        foreach ($extraColumns as $col => $val) {
            $setParts[] = "{$col} = :extra_{$col}";
            $params[":extra_{$col}"] = $val;
        }

        $db->execute(
            'UPDATE music_tracks SET ' . implode(', ', $setParts) . ' WHERE id = :id',
            $params
        );

        Response::success([
            'path'     => $result['url'],
            'filename' => $result['filename'],
            'size'     => $result['size'],
            'mime'     => $result['mime'],
        ]);
    }

    /**
     * Извлечь читаемый текст / LRC из файлов .lrc, .srt, .txt или бинарного .kar (MIDI Karaoke).
     */
    private function extractSubtitleText(string $filePath): string
    {
        $ext = strtolower(pathinfo($filePath, PATHINFO_EXTENSION));
        $raw = @file_get_contents($filePath);
        if ($raw === false || $raw === '') {
            return '';
        }

        // Если это .kar (MIDI Karaoke) — извлекаем текстовые/лирические мета-события
        if ($ext === 'kar' || str_starts_with($raw, 'MThd')) {
            preg_match_all('/\xFF[\x01\x05]([\x01-\x7F])([^\x00-\x1F\xFF]{1,120})/', $raw, $matches);
            if (!empty($matches[2])) {
                $chunks = [];
                foreach ($matches[2] as $piece) {
                    $clean = str_replace(['/', '\\'], "\n", $piece);
                    if (!str_starts_with($clean, '@')) {
                        $chunks[] = $clean;
                    }
                }
                $joined = implode('', $chunks);
                if (!mb_check_encoding($joined, 'UTF-8')) {
                    $joined = @iconv('Windows-1251', 'UTF-8//IGNORE', $joined) ?: $joined;
                }
                return trim($joined);
            }
        }

        // Определяем кодировку (поддержка Windows-1251 для старых русских .srt/.lrc)
        if (!mb_check_encoding($raw, 'UTF-8')) {
            $converted = @iconv('Windows-1251', 'UTF-8//IGNORE', $raw);
            if ($converted !== false) {
                $raw = $converted;
            }
        }

        return trim($raw);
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
