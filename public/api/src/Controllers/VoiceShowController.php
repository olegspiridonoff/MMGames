<?php
/**
 * VoiceShowController — Шоу Голос: сессии, выступления, оценка ИИ, жюри, лидерборд.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;
use App\Core\FileUploader;
use App\Core\WorkerRunner;

class VoiceShowController
{
    // ============================================================
    // СЕССИИ
    // ============================================================

    /**
     * GET /api/v1/voice-sessions
     */
    public function index(Request $request): void
    {
        $db = Database::getInstance();

        $status = $request->query('status');

        $sql = 'SELECT * FROM voice_sessions';
        $params = [];

        if ($status !== null) {
            $sql .= ' WHERE status = :status';
            $params[':status'] = $status;
        }
        $sql .= ' ORDER BY created_at DESC';

        $sessions = $db->fetchAll($sql, $params);
        foreach ($sessions as &$s) {
            $s['config'] = json_decode($s['config'], true);
            // Не отдаём jury_pin в списке
            unset($s['jury_pin']);
        }

        Response::success($sessions);
    }

    /**
     * GET /api/v1/voice-sessions/{id}
     */
    public function show(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Voice session not found');
            return;
        }

        $session['config'] = json_decode($session['config'], true);
        // Не отдаём jury_pin
        unset($session['jury_pin']);

        // Загружаем выступления
        $performances = $db->fetchAll(
            'SELECT * FROM voice_performances WHERE voice_session_id = :id ORDER BY performance_order',
            [':id' => $id]
        );

        // Обогащаем деталями треков
        foreach ($performances as &$perf) {
            $track = $db->fetch(
                'SELECT id, title, artist, minus_path, subtitle_path, video_clip_path, midi_full_path 
                 FROM music_tracks WHERE id = :id',
                [':id' => $perf['music_track_id']]
            );
            $perf['track'] = $track;

            // Загружаем оценки жюри
            $perf['jury_scores'] = $db->fetchAll(
                'SELECT * FROM voice_jury_scores WHERE voice_performance_id = :id ORDER BY juror_number',
                [':id' => $perf['id']]
            );
        }
        $session['performances'] = $performances;

        Response::success($session);
    }

    /**
     * POST /api/v1/voice-sessions
     */
    public function store(Request $request): void
    {
        $db = Database::getInstance();

        $name = trim((string) $request->input('name', ''));
        $config = $request->input('config', []);
        $juryPin = $request->input('jury_pin');

        if (empty($name)) {
            Response::error('Session name is required', 422);
            return;
        }

        // Валидация PIN
        if ($juryPin !== null) {
            $juryPin = (string) $juryPin;
            if (strlen($juryPin) !== 4 || !ctype_digit($juryPin)) {
                Response::error('jury_pin must be exactly 4 digits', 422);
                return;
            }
        }

        $id = $db->insert(
            'INSERT INTO voice_sessions (name, config, jury_pin) VALUES (:name, :config, :pin)',
            [
                ':name'   => $name,
                ':config' => json_encode($config, JSON_UNESCAPED_UNICODE),
                ':pin'    => $juryPin,
            ]
        );

        $session = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $id]);
        $session['config'] = json_decode($session['config'], true);
        unset($session['jury_pin']);

        Response::created($session);
    }

    /**
     * PUT /api/v1/voice-sessions/{id}
     */
    public function update(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Voice session not found');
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

        $juryPin = $request->input('jury_pin');
        if ($juryPin !== null) {
            if ($juryPin === '' || $juryPin === null) {
                $updates[] = 'jury_pin = NULL';
            } else {
                $juryPin = (string) $juryPin;
                if (strlen($juryPin) !== 4 || !ctype_digit($juryPin)) {
                    Response::error('jury_pin must be exactly 4 digits', 422);
                    return;
                }
                $updates[] = 'jury_pin = :pin';
                $params[':pin'] = $juryPin;
            }
        }

        $status = $request->input('status');
        if ($status !== null && in_array($status, ['draft', 'ready', 'in_progress', 'finished'], true)) {
            $updates[] = 'status = :status';
            $params[':status'] = $status;
        }

        if (!empty($updates)) {
            $sql = 'UPDATE voice_sessions SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $id]);
        $updated['config'] = json_decode($updated['config'], true);
        unset($updated['jury_pin']);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/voice-sessions/{id}
     */
    public function destroy(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT id FROM voice_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Voice session not found');
            return;
        }

        // Удаляем записи вокала
        $performances = $db->fetchAll(
            'SELECT id, recorded_audio_path FROM voice_performances WHERE voice_session_id = :id',
            [':id' => $id]
        );

        $uploader = new FileUploader();
        foreach ($performances as $perf) {
            if (!empty($perf['recorded_audio_path'])) {
                $uploader->delete($perf['recorded_audio_path']);
            }
        }

        $db->execute('DELETE FROM voice_sessions WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    // ============================================================
    // ВЫСТУПЛЕНИЯ
    // ============================================================

    /**
     * POST /api/v1/voice-sessions/{id}/performances
     */
    public function createPerformance(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT id FROM voice_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Voice session not found');
            return;
        }

        $participantName = trim((string) $request->input('participant_name', ''));
        $musicTrackId = (int) $request->input('music_track_id', 0);

        if (empty($participantName)) {
            Response::error('participant_name is required', 422);
            return;
        }
        if ($musicTrackId <= 0) {
            Response::error('music_track_id is required', 422);
            return;
        }

        $track = $db->fetch('SELECT id FROM music_tracks WHERE id = :id', [':id' => $musicTrackId]);
        if (!$track) {
            Response::notFound('Music track not found');
            return;
        }

        $order = (int) $request->input('performance_order', 0);
        if ($order === 0) {
            $order = (int) $db->fetchColumn(
                'SELECT COALESCE(MAX(performance_order), 0) + 1 FROM voice_performances WHERE voice_session_id = :id',
                [':id' => $id]
            );
        }

        $perfId = $db->insert(
            'INSERT INTO voice_performances (voice_session_id, participant_name, music_track_id, performance_order) 
             VALUES (:session_id, :name, :track_id, :order)',
            [
                ':session_id' => $id,
                ':name'       => $participantName,
                ':track_id'   => $musicTrackId,
                ':order'      => $order,
            ]
        );

        $performance = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $perfId]);

        Response::created($performance);
    }

    /**
     * PUT /api/v1/voice-performances/{id}
     */
    public function updatePerformance(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $performance = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $id]);
        if (!$performance) {
            Response::notFound('Performance not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        $name = $request->input('participant_name');
        if ($name !== null) {
            $updates[] = 'participant_name = :name';
            $params[':name'] = trim((string) $name);
        }

        $order = $request->input('performance_order');
        if ($order !== null) {
            $updates[] = 'performance_order = :order';
            $params[':order'] = (int) $order;
        }

        if (!empty($updates)) {
            $sql = 'UPDATE voice_performances SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $id]);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/voice-performances/{id}
     */
    public function deletePerformance(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $performance = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $id]);
        if (!$performance) {
            Response::notFound('Performance not found');
            return;
        }

        // Удаляем аудиофайл
        if (!empty($performance['recorded_audio_path'])) {
            $uploader = new FileUploader();
            $uploader->delete($performance['recorded_audio_path']);
        }

        $db->execute('DELETE FROM voice_performances WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    /**
     * POST /api/v1/voice-performances/{id}/upload-audio
     * Загрузить записанный вокал (.wav) и запустить оценку ИИ.
     */
    public function uploadAudio(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $performance = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $id]);
        if (!$performance) {
            Response::notFound('Performance not found');
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('No audio file uploaded', 400);
            return;
        }

        // Загружаем WAV
        $uploader = new FileUploader();
        $file = $request->file('file');

        // Удаляем старый файл
        if (!empty($performance['recorded_audio_path'])) {
            $uploader->delete($performance['recorded_audio_path']);
        }

        $result = $uploader->upload($file, 'recordings', ['wav']);

        // Обновляем путь в БД
        $db->execute(
            'UPDATE voice_performances SET recorded_audio_path = :path, status = "recording" WHERE id = :id',
            [':path' => $result['url'], ':id' => $id]
        );

        // Запускаем оценку ИИ
        $aiScore = null;
        $aiDetails = null;

        try {
            $track = $db->fetch(
                'SELECT midi_full_path FROM music_tracks WHERE id = :id',
                [':id' => $performance['music_track_id']]
            );

            if ($track && !empty($track['midi_full_path'])) {
                $midiPath = $uploader->urlToPath($track['midi_full_path']);
                $vocalPath = $uploader->urlToPath($result['url']);

                if ($midiPath && $vocalPath && file_exists($midiPath) && file_exists($vocalPath)) {
                    $runner = new WorkerRunner();
                    $scoreResult = $runner->scoreVocal($midiPath, $vocalPath);

                    // scoreVocal() уже возвращает распакованный массив с 'score' и 'details'
                    $aiScore = $scoreResult['score'] ?? null;
                    $aiDetails = $scoreResult['details'] ?? null;
                }
            }
        } catch (\RuntimeException $e) {
            // Если оценка не удалась — не блокируем
            $aiDetails = ['error' => $e->getMessage()];
        }

        // Обновляем БД
        $db->execute(
            'UPDATE voice_performances SET ai_score = :score, ai_score_details = :details, status = "scored" WHERE id = :id',
            [
                ':score'   => $aiScore,
                ':details' => $aiDetails ? json_encode($aiDetails, JSON_UNESCAPED_UNICODE) : null,
                ':id'      => $id,
            ]
        );

        // Пересчитываем итоговый балл
        $this->recalculateTotalScore($id);

        $updated = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $id]);
        $updated['ai_score_details'] = $updated['ai_score_details'] ? json_decode($updated['ai_score_details'], true) : null;

        Response::success([
            'path'      => $result['url'],
            'ai_score'  => $updated['ai_score'],
            'ai_details' => $updated['ai_score_details'],
            'total_score' => $updated['total_score'],
        ]);
    }

    /**
     * POST /api/v1/voice-performances/{id}/jury-score
     * Добавить/обновить оценку жюри.
     */
    public function addJuryScore(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $performance = $db->fetch('SELECT id FROM voice_performances WHERE id = :id', [':id' => $id]);
        if (!$performance) {
            Response::notFound('Performance not found');
            return;
        }

        $jurorName = trim((string) $request->input('juror_name', ''));
        $jurorNumber = (int) $request->input('juror_number', 0);
        $score = (float) $request->input('score', 0);
        $comment = $request->input('comment');

        if (empty($jurorName)) {
            Response::error('juror_name is required', 422);
            return;
        }
        if ($jurorNumber <= 0) {
            Response::error('juror_number must be positive', 422);
            return;
        }
        if ($score < 1 || $score > 10) {
            Response::error('score must be between 1 and 10', 422);
            return;
        }

        // UPSERT
        $existing = $db->fetch(
            'SELECT id FROM voice_jury_scores WHERE voice_performance_id = :perf_id AND juror_number = :num',
            [':perf_id' => $id, ':num' => $jurorNumber]
        );

        if ($existing) {
            $db->execute(
                'UPDATE voice_jury_scores SET juror_name = :name, score = :score, comment = :comment WHERE id = :id',
                [
                    ':name'    => $jurorName,
                    ':score'   => $score,
                    ':comment' => $comment,
                    ':id'      => $existing['id'],
                ]
            );
        } else {
            $db->insert(
                'INSERT INTO voice_jury_scores (voice_performance_id, juror_name, juror_number, score, comment) 
                 VALUES (:perf_id, :name, :num, :score, :comment)',
                [
                    ':perf_id' => $id,
                    ':name'    => $jurorName,
                    ':num'     => $jurorNumber,
                    ':score'   => $score,
                    ':comment' => $comment,
                ]
            );
        }

        // Пересчитываем итоги
        $this->recalculateTotalScore($id);

        $updated = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $id]);

        Response::success([
            'jury_total_score' => $updated['jury_total_score'],
            'total_score'      => $updated['total_score'],
        ]);
    }

    /**
     * GET /api/v1/voice-sessions/{id}/leaderboard
     * Таблица результатов.
     */
    public function leaderboard(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT id FROM voice_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Voice session not found');
            return;
        }

        $performances = $db->fetchAll(
            'SELECT vp.*, mt.title as track_title, mt.artist as track_artist 
             FROM voice_performances vp 
             JOIN music_tracks mt ON vp.music_track_id = mt.id 
             WHERE vp.voice_session_id = :id 
             ORDER BY vp.total_score DESC, vp.performance_order ASC',
            [':id' => $id]
        );

        // Добавляем позиции
        $position = 0;
        foreach ($performances as &$perf) {
            $position++;
            $perf['position'] = $position;
            $perf['ai_score_details'] = $perf['ai_score_details'] ? json_decode($perf['ai_score_details'], true) : null;
        }

        Response::success($performances);
    }

    // ============================================================
    // Приватные методы
    // ============================================================

    /**
     * Пересчитать итоговый балл выступления.
     */
    private function recalculateTotalScore(int $performanceId): void
    {
        $db = Database::getInstance();

        $performance = $db->fetch(
            'SELECT ai_score FROM voice_performances WHERE id = :id',
            [':id' => $performanceId]
        );

        if (!$performance) {
            return;
        }

        // Сумма оценок жюри
        $juryTotal = (float) $db->fetchColumn(
            'SELECT COALESCE(SUM(score), 0) FROM voice_jury_scores WHERE voice_performance_id = :id',
            [':id' => $performanceId]
        );

        $aiScore = (float) ($performance['ai_score'] ?? 0);
        $totalScore = $aiScore + $juryTotal;

        $db->execute(
            'UPDATE voice_performances SET jury_total_score = :jury, total_score = :total WHERE id = :id',
            [':jury' => $juryTotal, ':total' => $totalScore, ':id' => $performanceId]
        );
    }
}
