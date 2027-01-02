<?php
/**
 * VoiceShowController — Шоу Голос: сессии, выступления, оценка ИИ, жюри, WebRTC-сигналинг.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;
use App\Core\FileUploader;
use App\Core\Middleware\AuthMiddleware;

class VoiceShowController
{
    private function getCurrentAuth(Request $request): array
    {
        $token = $request->bearerToken();
        $payload = $token ? AuthMiddleware::validateToken($token) : null;
        $role = (string) ($payload['role'] ?? '');
        if (!in_array($role, ['admin', 'host', 'jury'], true)) {
            $role = '';
        }
        return [
            'role'    => $role,
            'user_id' => (int) ($payload['user_id'] ?? 0),
        ];
    }

    private function canAccessSession(array $session, array $auth): bool
    {
        if ($auth['role'] === 'admin') {
            return true;
        }
        if ((int) ($session['is_public'] ?? 0) === 1) {
            return true;
        }
        return (int) ($session['created_by_user_id'] ?? 0) === $auth['user_id'];
    }

    private function canEditSession(array $session, array $auth): bool
    {
        if ($auth['role'] === 'admin') {
            return true;
        }
        return (int) ($session['created_by_user_id'] ?? 0) === $auth['user_id'];
    }

    /**
     * GET /api/v1/voice-sessions
     */
    public function index(Request $request): void
    {
        $db = Database::getInstance();
        $auth = $this->getCurrentAuth($request);
        $status = $request->query('status');

        $where = [];
        $params = [];

        if ($auth['role'] !== 'admin') {
            $where[] = '(is_public = 1 OR created_by_user_id = :uid)';
            $params[':uid'] = $auth['user_id'];
        }

        if ($status !== null && $status !== '') {
            $where[] = 'status = :status';
            $params[':status'] = $status;
        }

        $sql = 'SELECT * FROM voice_sessions';
        if (!empty($where)) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY created_at DESC';

        $sessions = $db->fetchAll($sql, $params);
        foreach ($sessions as &$s) {
            $s['config'] = json_decode($s['config'] ?? '{}', true) ?: [];
            $s['has_jury_pin'] = !empty($s['jury_pin']);
            if ($auth['role'] !== 'admin' && (int) $s['created_by_user_id'] !== $auth['user_id']) {
                unset($s['jury_pin']);
            }
        }

        Response::success($sessions);
    }

    /**
     * GET /api/v1/voice-sessions/{id}
     */
    public function show(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $auth = $this->getCurrentAuth($request);

        $session = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $id]);
        if (!$session || !$this->canAccessSession($session, $auth)) {
            Response::notFound('Voice session not found');
            return;
        }

        $session['config'] = json_decode($session['config'] ?? '{}', true) ?: [];
        $session['has_jury_pin'] = !empty($session['jury_pin']);
        if (!$this->canEditSession($session, $auth)) {
            unset($session['jury_pin']);
        }

        $session['performances'] = $this->loadSessionPerformances($id);
        Response::success($session);
    }

    /**
     * POST /api/v1/voice-sessions
     */
    public function store(Request $request): void
    {
        $db = Database::getInstance();
        $auth = $this->getCurrentAuth($request);

        $name = trim((string) $request->input('name', ''));
        $config = $request->input('config', []);
        $juryPin = $request->input('jury_pin');
        $juryCount = max(1, min(10, (int) $request->input('jury_count', 3)));

        if ($name === '') {
            Response::error('Укажите название сессии', 422);
            return;
        }

        if ($juryPin !== null && $juryPin !== '') {
            $juryPin = (string) $juryPin;
            if (strlen($juryPin) !== 4 || !ctype_digit($juryPin)) {
                Response::error('PIN жюри должен состоять ровно из 4 цифр', 422);
                return;
            }
        } else {
            $juryPin = str_pad((string) random_int(0, 9999), 4, '0', STR_PAD_LEFT);
        }

        $isAdmin = $auth['role'] === 'admin';
        $createdBy = $isAdmin ? null : $auth['user_id'];
        $isPublic = $isAdmin ? 1 : 0;

        $id = $db->insert(
            'INSERT INTO voice_sessions (created_by_user_id, is_public, name, config, jury_pin, jury_count) 
             VALUES (:uid, :pub, :name, :config, :pin, :jcount)',
            [
                ':uid'    => $createdBy,
                ':pub'    => $isPublic,
                ':name'   => $name,
                ':config' => json_encode($config, JSON_UNESCAPED_UNICODE),
                ':pin'    => $juryPin,
                ':jcount' => $juryCount,
            ]
        );

        $session = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $id]);
        $session['config'] = json_decode($session['config'] ?? '{}', true) ?: [];
        $session['has_jury_pin'] = !empty($session['jury_pin']);
        $session['performances'] = [];

        Response::created($session);
    }

    /**
     * PUT /api/v1/voice-sessions/{id}
     */
    public function update(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $auth = $this->getCurrentAuth($request);

        $session = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $id]);
        if (!$session || !$this->canEditSession($session, $auth)) {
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

        $juryCount = $request->input('jury_count');
        if ($juryCount !== null) {
            $updates[] = 'jury_count = :jcount';
            $params[':jcount'] = max(1, min(10, (int) $juryCount));
        }

        $juryPin = $request->input('jury_pin');
        if ($juryPin !== null) {
            if ($juryPin === '') {
                $updates[] = 'jury_pin = NULL';
            } else {
                $juryPin = (string) $juryPin;
                if (strlen($juryPin) !== 4 || !ctype_digit($juryPin)) {
                    Response::error('PIN жюри должен состоять ровно из 4 цифр', 422);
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
        $updated['config'] = json_decode($updated['config'] ?? '{}', true) ?: [];
        $updated['has_jury_pin'] = !empty($updated['jury_pin']);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/voice-sessions/{id}
     */
    public function destroy(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $auth = $this->getCurrentAuth($request);

        $session = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $id]);
        if (!$session || !$this->canEditSession($session, $auth)) {
            Response::notFound('Voice session not found');
            return;
        }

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

    /**
     * POST /api/v1/voice-sessions/{id}/performances
     */
    public function createPerformance(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $auth = $this->getCurrentAuth($request);

        $session = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $id]);
        if (!$session || !$this->canEditSession($session, $auth)) {
            Response::notFound('Voice session not found');
            return;
        }

        $participantName = trim((string) $request->input('participant_name', ''));
        $musicTrackId = (int) $request->input('music_track_id', 0);
        $lyricsText = $request->input('lyrics_text');

        if ($participantName === '' || $musicTrackId <= 0) {
            Response::error('Укажите имя участника и выберите трек', 422);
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
            'INSERT INTO voice_performances (voice_session_id, participant_name, music_track_id, lyrics_text, performance_order) 
             VALUES (:session_id, :name, :track_id, :lyrics, :order)',
            [
                ':session_id' => $id,
                ':name'       => $participantName,
                ':track_id'   => $musicTrackId,
                ':lyrics'     => $lyricsText !== null ? (string) $lyricsText : null,
                ':order'      => $order,
            ]
        );

        $performance = $this->enrichSinglePerformance($perfId);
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

        $trackId = $request->input('music_track_id');
        if ($trackId !== null && (int) $trackId > 0) {
            $updates[] = 'music_track_id = :track_id';
            $params[':track_id'] = (int) $trackId;
        }

        if ($request->input('lyrics_text') !== null) {
            $updates[] = 'lyrics_text = :lyrics';
            $params[':lyrics'] = (string) $request->input('lyrics_text');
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

        Response::success($this->enrichSinglePerformance($id));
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

        if (!empty($performance['recorded_audio_path'])) {
            (new FileUploader())->delete($performance['recorded_audio_path']);
        }

        $db->execute('DELETE FROM voice_performances WHERE id = :id', [':id' => $id]);
        Response::noContent();
    }

    /**
     * POST /api/v1/voice-performances/{id}/upload-audio
     * Загрузить WAV и запустить фоновую оценку ИИ (без блокировки FastCGI).
     */
    public function uploadAudio(Request $request, int $id): void
    {
        $this->handleWavUploadAndStartScoring($request, $id);
    }

    /**
     * GET /api/v1/voice-performances/{id}/score-status
     * Polling статуса оценки ИИ.
     */
    public function scoreStatus(Request $request, int $id): void
    {
        $perf = $this->enrichSinglePerformance($id);
        if (!$perf) {
            Response::notFound('Performance not found');
            return;
        }
        Response::success($perf);
    }

    /**
     * POST /api/v1/voice-performances/{id}/jury-score (из админки)
     */
    public function addJuryScore(Request $request, int $id): void
    {
        $this->saveJuryScore($request, $id);
    }

    /**
     * GET /api/v1/voice-sessions/{id}/leaderboard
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

        $position = 0;
        foreach ($performances as &$perf) {
            $position++;
            $perf['position'] = $position;
            $perf['ai_score_details'] = $perf['ai_score_details'] ? json_decode($perf['ai_score_details'], true) : null;
        }

        Response::success($performances);
    }

    // ============================================================
    // ПУБЛИЧНЫЕ МЕТОДЫ ДЛЯ ИГРОВОГО ЭКРАНА, LIVE-МИКРОФОНА И ЖЮРИ
    // ============================================================

    /**
     * GET /api/v1/game/voice/{session_key}
     */
    public function publicGameData(Request $request, string $session_key): void
    {
        $db = Database::getInstance();
        $gameSession = $db->fetch(
            'SELECT * FROM game_sessions WHERE session_key = :key AND game_type = "voice_show"',
            [':key' => $session_key]
        );
        if (!$gameSession) {
            Response::notFound('Game session not found');
            return;
        }

        $voiceSession = $db->fetch('SELECT * FROM voice_sessions WHERE id = :id', [':id' => $gameSession['source_id']]);
        if (!$voiceSession) {
            Response::notFound('Voice session not found');
            return;
        }

        $voiceSession['config'] = json_decode($voiceSession['config'] ?? '{}', true) ?: [];
        $voiceSession['has_jury_pin'] = !empty($voiceSession['jury_pin']);
        unset($voiceSession['jury_pin']);
        $voiceSession['performances'] = $this->loadSessionPerformances((int) $voiceSession['id'], true);

        $gameSession['state'] = json_decode($gameSession['state'] ?? '{}', true) ?: [];
        $gameSession['teams'] = json_decode($gameSession['teams'] ?? 'null', true);

        Response::success([
            'game_session'  => $gameSession,
            'voice_session' => $voiceSession,
        ]);
    }

    /**
     * PUT /api/v1/game/voice/{session_key}/state
     */
    public function updatePublicGameState(Request $request, string $session_key): void
    {
        $db = Database::getInstance();
        $gameSession = $db->fetch(
            'SELECT id FROM game_sessions WHERE session_key = :key AND game_type = "voice_show"',
            [':key' => $session_key]
        );
        if (!$gameSession) {
            Response::notFound('Game session not found');
            return;
        }

        $state = $request->input('state');
        if ($state !== null) {
            $db->execute(
                'UPDATE game_sessions SET state = :state WHERE id = :id',
                [':state' => json_encode($state, JSON_UNESCAPED_UNICODE), ':id' => $gameSession['id']]
            );
        }

        Response::success(['updated' => true]);
    }


    /**
     * POST /api/v1/game/voice/{session_key}/mic-signal
     * Обмен WebRTC SDP Offer/Answer и ICE-кандидатами между смартфоном и проектором.
     */
    public function micSignal(Request $request, string $session_key): void
    {
        $db = Database::getInstance();
        $gameSession = $db->fetch(
            'SELECT id, state FROM game_sessions WHERE session_key = :key AND game_type = "voice_show"',
            [':key' => $session_key]
        );
        if (!$gameSession) {
            Response::notFound('Game session not found');
            return;
        }

        $state = json_decode($gameSession['state'] ?? '{}', true);
        if (!is_array($state)) {
            $state = [];
        }

        $role = (string) $request->input('role', '');
        $action = (string) $request->input('action', '');
        $connectionId = (string) $request->input('connection_id', '');

        $signal = $state['mic_signal'] ?? [
            'connection_id'  => $connectionId,
            'mic_status'     => 'idle',
            'offer'          => null,
            'answer'         => null,
            'mic_candidates' => [],
            'host_candidates'=> [],
            'updated_at'     => time(),
        ];

        if ($action === 'reset') {
            $state['mic_signal'] = null;
        } elseif ($role === 'mic') {
            if ($action === 'offer') {
                $signal = [
                    'connection_id'     => $connectionId,
                    'mic_status'        => 'connecting',
                    'participant_label' => (string) $request->input('participant_label', 'Смартфон'),
                    'offer'             => $request->input('offer'),
                    'answer'            => null,
                    'mic_candidates'    => [],
                    'host_candidates'   => [],
                    'updated_at'        => time(),
                ];
            } elseif ($action === 'candidate' && ($signal['connection_id'] ?? '') === $connectionId) {
                $cand = $request->input('candidate');
                if (is_array($cand)) {
                    $signal['mic_candidates'][] = $cand;
                }
                $signal['updated_at'] = time();
            } elseif ($action === 'status' && ($signal['connection_id'] ?? '') === $connectionId) {
                $signal['mic_status'] = (string) $request->input('mic_status', $signal['mic_status']);
                $signal['updated_at'] = time();
            }
            $state['mic_signal'] = $signal;
        } elseif ($role === 'host') {
            if ($action === 'answer' && ($signal['connection_id'] ?? '') === $connectionId) {
                $signal['answer'] = $request->input('answer');
                $signal['mic_status'] = 'connected';
                $signal['updated_at'] = time();
            } elseif ($action === 'candidate' && ($signal['connection_id'] ?? '') === $connectionId) {
                $cand = $request->input('candidate');
                if (is_array($cand)) {
                    $signal['host_candidates'][] = $cand;
                }
                $signal['updated_at'] = time();
            }
            $state['mic_signal'] = $signal;
        }

        $db->execute(
            'UPDATE game_sessions SET state = :state WHERE id = :id',
            [':state' => json_encode($state, JSON_UNESCAPED_UNICODE), ':id' => $gameSession['id']]
        );

        Response::success(['mic_signal' => $state['mic_signal'] ?? null]);
    }
    /**
     * POST /api/v1/game/voice/{session_key}/performances/{id}/upload-mic-audio
     */
    public function uploadMicAudio(Request $request, string $session_key, int $id): void
    {
        $db = Database::getInstance();
        $gameSession = $db->fetch(
            'SELECT source_id FROM game_sessions WHERE session_key = :key AND game_type = "voice_show"',
            [':key' => $session_key]
        );
        if (!$gameSession) {
            Response::notFound('Game session not found');
            return;
        }

        $perf = $db->fetch(
            'SELECT id FROM voice_performances WHERE id = :id AND voice_session_id = :sid',
            [':id' => $id, ':sid' => $gameSession['source_id']]
        );
        if (!$perf) {
            Response::notFound('Performance does not belong to this game session');
            return;
        }

        $this->handleWavUploadAndStartScoring($request, $id);
    }

    /**
     * POST /api/v1/game/voice/{session_key}/jury-score
     */
    public function publicJuryScore(Request $request, string $session_key): void
    {
        $token = $request->bearerToken();
        $payload = $token ? AuthMiddleware::validateToken($token) : null;
        if (!$payload || ($payload['role'] ?? '') !== 'jury') {
            Response::error('Требуется авторизация жюри по PIN-коду', 401);
            return;
        }

        $db = Database::getInstance();
        $gameSession = $db->fetch(
            'SELECT source_id FROM game_sessions WHERE session_key = :key AND game_type = "voice_show"',
            [':key' => $session_key]
        );
        $tokenSessionId = (int) ($payload['voice_session_id'] ?? $payload['session_id'] ?? 0);
        if (!$gameSession || (int) $gameSession['source_id'] !== $tokenSessionId) {
            Response::error('Токен жюри не соответствует данной игровой сессии', 403);
            return;
        }


        $performanceId = (int) $request->input('performance_id', 0);
        $perf = $db->fetch(
            'SELECT id FROM voice_performances WHERE id = :id AND voice_session_id = :sid',
            [':id' => $performanceId, ':sid' => $gameSession['source_id']]
        );
        if (!$perf) {
            Response::notFound('Performance not found');
            return;
        }

        $this->saveJuryScore($request, $performanceId);
    }

    // ============================================================
    // Приватные помощники
    // ============================================================

    private function handleWavUploadAndStartScoring(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $performance = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $id]);
        if (!$performance) {
            Response::notFound('Performance not found');
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('Аудиофайл не передан', 400);
            return;
        }

        $uploader = new FileUploader();
        $file = $request->file('file');

        if (!empty($performance['recorded_audio_path'])) {
            $uploader->delete($performance['recorded_audio_path']);
        }

        $result = $uploader->upload($file, 'recordings', ['wav']);

        $db->execute(
            'UPDATE voice_performances SET recorded_audio_path = :path, status = "scoring" WHERE id = :id',
            [':path' => $result['url'], ':id' => $id]
        );

        // Запускаем фоновую оценку вокала без блокировки FastCGI
        $phpBin = PHP_BINARY ?: 'php';
        if (stripos(basename($phpBin), 'php-cgi') !== false) {
            $cliCandidate = dirname($phpBin) . DIRECTORY_SEPARATOR . 'php.exe';
            if (file_exists($cliCandidate)) {
                $phpBin = $cliCandidate;
            }
        }

        $workersPath = getenv('WORKERS_PATH') ?: (dirname(__DIR__, 4) . DIRECTORY_SEPARATOR . 'workers');
        $scriptPath = $workersPath . DIRECTORY_SEPARATOR . 'run_score_vocal.php';
        $tempLog = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mmgames_score_vocal.log';

        $writeBootLog = static function (string $msg) use ($tempLog, $workersPath): void {
            $line = '[' . date('Y-m-d H:i:s') . '] ' . $msg . PHP_EOL;
            @file_put_contents($tempLog, $line, FILE_APPEND);
            @file_put_contents($workersPath . DIRECTORY_SEPARATOR . 'score_vocal.log', $line, FILE_APPEND);
        };

        if (!file_exists($scriptPath)) {
            $err = "Скрипт воркера не найден: {$scriptPath}";
            $writeBootLog($err);
            $db->execute(
                'UPDATE voice_performances SET status = "error", ai_score_details = :d WHERE id = :id',
                [':d' => json_encode(['error' => $err], JSON_UNESCAPED_UNICODE), ':id' => $id]
            );
        } else {
            $perfArg = (int) $id;
            $writeBootLog("Dispatching perf={$perfArg}, php={$phpBin}, script={$scriptPath}");

            if (stripos(PHP_OS_FAMILY, 'Windows') !== false) {
                $launched = false;

                if (class_exists('COM')) {
                    try {
                        $cmd = 'cmd.exe /c ""' . $phpBin . '" "' . $scriptPath . '" ' . $perfArg . ' >> "' . $tempLog . '" 2>&1"';
                        $shell = new \COM('WScript.Shell');
                        $shell->CurrentDirectory = $workersPath;
                        $shell->Run($cmd, 0, false);
                        $launched = true;
                        $writeBootLog('Launched via WScript.Shell');
                    } catch (\Throwable $e) {
                        $writeBootLog('WScript.Shell error: ' . $e->getMessage());
                    }
                }

                if (!$launched) {
                    try {
                        $psScript = sprintf(
                            "Start-Process -FilePath '%s' -ArgumentList @('%s','%d') -WorkingDirectory '%s' -WindowStyle Hidden -RedirectStandardOutput '%s' -RedirectStandardError '%s'",
                            str_replace("'", "''", $phpBin),
                            str_replace("'", "''", $scriptPath),
                            $perfArg,
                            str_replace("'", "''", $workersPath),
                            str_replace("'", "''", $tempLog),
                            str_replace("'", "''", $workersPath . DIRECTORY_SEPARATOR . 'score_vocal_err.log')
                        );
                        $encoded = base64_encode(mb_convert_encoding($psScript, 'UTF-16LE', 'UTF-8'));
                        $proc = proc_open(
                            ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded],
                            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
                            $pipes,
                            $workersPath
                        );
                        if (is_resource($proc)) {
                            fclose($pipes[0]);
                            fclose($pipes[1]);
                            fclose($pipes[2]);
                            proc_close($proc);
                            $launched = true;
                            $writeBootLog('Launched via PowerShell EncodedCommand');
                        }
                    } catch (\Throwable $e) {
                        $writeBootLog('PowerShell launch error: ' . $e->getMessage());
                    }
                }

                if (!$launched) {
                    $db->execute(
                        'UPDATE voice_performances SET status = "error", ai_score_details = :d WHERE id = :id',
                        [
                            ':d'  => json_encode(['error' => 'Не удалось запустить фоновый процесс PHP под IIS. Проверьте ' . $tempLog], JSON_UNESCAPED_UNICODE),
                            ':id' => $id,
                        ]
                    );
                }
            } else {
                exec('"' . $phpBin . '" "' . $scriptPath . '" ' . $perfArg . ' >> "' . $tempLog . '" 2>&1 &');
            }
        } 
        $updated = $this->enrichSinglePerformance($id);
        Response::success([
            'path'        => $result['url'],
            'status'      => $updated['status'],
            'ai_score'    => $updated['ai_score'],
            'ai_details'  => $updated['ai_score_details'],
            'total_score' => $updated['total_score'],
        ]);
    }

    private function saveJuryScore(Request $request, int $performanceId): void
    {
        $db = Database::getInstance();
        $jurorName = trim((string) $request->input('juror_name', ''));
        $jurorNumber = (int) $request->input('juror_number', 0);
        $score = (float) $request->input('score', 0);
        $comment = $request->input('comment');

        if ($jurorName === '' || $jurorNumber <= 0 || $score < 1 || $score > 10) {
            Response::error('Проверьте имя члена жюри, номер (≥1) и оценку (1–10)', 422);
            return;
        }

        $existing = $db->fetch(
            'SELECT id FROM voice_jury_scores WHERE voice_performance_id = :perf_id AND juror_number = :num',
            [':perf_id' => $performanceId, ':num' => $jurorNumber]
        );

        if ($existing) {
            $db->execute(
                'UPDATE voice_jury_scores SET juror_name = :name, score = :score, comment = :comment WHERE id = :id',
                [':name' => $jurorName, ':score' => $score, ':comment' => $comment, ':id' => $existing['id']]
            );
        } else {
            $db->insert(
                'INSERT INTO voice_jury_scores (voice_performance_id, juror_name, juror_number, score, comment) 
                 VALUES (:perf_id, :name, :num, :score, :comment)',
                [
                    ':perf_id' => $performanceId,
                    ':name'    => $jurorName,
                    ':num'     => $jurorNumber,
                    ':score'   => $score,
                    ':comment' => $comment,
                ]
            );
        }

        $this->recalculateTotalScore($performanceId);
        $updated = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $performanceId]);

        Response::success([
            'jury_total_score' => (float) $updated['jury_total_score'],
            'total_score'      => (float) $updated['total_score'],
        ]);
    }

    private function loadSessionPerformances(int $sessionId, bool $withSubtitleContent = false): array
    {
        $db = Database::getInstance();
        $performances = $db->fetchAll(
            'SELECT * FROM voice_performances WHERE voice_session_id = :id ORDER BY performance_order ASC, id ASC',
            [':id' => $sessionId]
        );

        $uploader = $withSubtitleContent ? new FileUploader() : null;

        foreach ($performances as &$perf) {
            $perf['ai_score'] = $perf['ai_score'] !== null ? (float) $perf['ai_score'] : null;
            $perf['jury_total_score'] = (float) ($perf['jury_total_score'] ?? 0);
            $perf['total_score'] = (float) ($perf['total_score'] ?? 0);
            $perf['ai_score_details'] = $perf['ai_score_details'] ? json_decode($perf['ai_score_details'], true) : null;

            $track = $db->fetch(
                'SELECT id, title, artist, duration_seconds, full_track_path, minus_path, vocals_path, subtitle_path, video_clip_path, vk_video_url, midi_full_path 
                 FROM music_tracks WHERE id = :id',
                [':id' => $perf['music_track_id']]
            );
            $perf['track'] = $track ?: null;

            if ($withSubtitleContent && $uploader && $track && !empty($track['subtitle_path'])) {
                $subFile = $uploader->urlToPath($track['subtitle_path']);
                if ($subFile && file_exists($subFile)) {
                    $perf['subtitle_content'] = @file_get_contents($subFile) ?: null;
                }
            }

            $perf['jury_scores'] = $db->fetchAll(
                'SELECT * FROM voice_jury_scores WHERE voice_performance_id = :id ORDER BY juror_number ASC',
                [':id' => $perf['id']]
            );
        }

        return $performances;
    }

    private function enrichSinglePerformance(int $id): ?array
    {
        $db = Database::getInstance();
        $perf = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $id]);
        if (!$perf) {
            return null;
        }
        $perf['ai_score'] = $perf['ai_score'] !== null ? (float) $perf['ai_score'] : null;
        $perf['jury_total_score'] = (float) ($perf['jury_total_score'] ?? 0);
        $perf['total_score'] = (float) ($perf['total_score'] ?? 0);
        $perf['ai_score_details'] = $perf['ai_score_details'] ? json_decode($perf['ai_score_details'], true) : null;
        $perf['track'] = $db->fetch(
            'SELECT id, title, artist, duration_seconds, full_track_path, minus_path, vocals_path, subtitle_path, video_clip_path, vk_video_url, midi_full_path 
             FROM music_tracks WHERE id = :id',
            [':id' => $perf['music_track_id']]
        ) ?: null;
        $perf['jury_scores'] = $db->fetchAll(
            'SELECT * FROM voice_jury_scores WHERE voice_performance_id = :id ORDER BY juror_number ASC',
            [':id' => $id]
        );
        return $perf;
    }

    private function recalculateTotalScore(int $performanceId): void
    {
        $db = Database::getInstance();
        $performance = $db->fetch(
            'SELECT voice_session_id, ai_score FROM voice_performances WHERE id = :id',
            [':id' => $performanceId]
        );
        if (!$performance) {
            return;
        }

        $session = $db->fetch('SELECT config FROM voice_sessions WHERE id = :id', [':id' => $performance['voice_session_id']]);
        $config = $session && !empty($session['config']) ? (json_decode($session['config'], true) ?: []) : [];
        $aiWeight = (float) ($config['ai_weight'] ?? 1.0);
        $juryWeight = (float) ($config['jury_weight'] ?? 1.0);

        $juryTotal = (float) $db->fetchColumn(
            'SELECT COALESCE(SUM(score), 0) FROM voice_jury_scores WHERE voice_performance_id = :id',
            [':id' => $performanceId]
        );

        $aiScore = (float) ($performance['ai_score'] ?? 0);
        $totalScore = round($aiScore * $aiWeight + $juryTotal * $juryWeight, 2);

        $db->execute(
            'UPDATE voice_performances SET jury_total_score = :jury, total_score = :total WHERE id = :id',
            [':jury' => $juryTotal, ':total' => $totalScore, ':id' => $performanceId]
        );
    }
}
