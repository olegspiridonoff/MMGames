<?php
/**
 * Фоновый CLI-скрипт для запуска score_vocal.py и обновления БД.
 * Вызов: php workers/run_score_vocal.php <performance_id>
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit(1);
}

$logFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mmgames_score_vocal.log';
$log = static function (string $msg) use ($logFile): void {
    @file_put_contents($logFile, '[' . date('Y-m-d H:i:s') . '] ' . $msg . PHP_EOL, FILE_APPEND);
};

$performanceId = (int) ($argv[1] ?? 0);
if ($performanceId <= 0) {
    $log('Invalid performance_id argument');
    exit(1);
}

$log("Start scoring performance_id={$performanceId}");

try {
    $projectRoot = dirname(__DIR__);
    if (!file_exists($projectRoot . DIRECTORY_SEPARATOR . '.env') && file_exists('C:\\inetpub\\wwwroot\\mmgames\\.env')) {
        $projectRoot = 'C:\\inetpub\\wwwroot\\mmgames';
    }

    $apiBasePath = is_dir($projectRoot . DIRECTORY_SEPARATOR . 'dist' . DIRECTORY_SEPARATOR . 'api')
        ? $projectRoot . DIRECTORY_SEPARATOR . 'dist' . DIRECTORY_SEPARATOR . 'api'
        : $projectRoot . DIRECTORY_SEPARATOR . 'public' . DIRECTORY_SEPARATOR . 'api';

    if (!defined('API_BASE_PATH')) {
        define('API_BASE_PATH', $apiBasePath);
    }
    if (!defined('PROJECT_ROOT')) {
        define('PROJECT_ROOT', $projectRoot);
    }

    require_once API_BASE_PATH . '/config/app.php';

    spl_autoload_register(function (string $class): void {
        $prefix = 'App\\';
        $baseDir = API_BASE_PATH . '/src/';
        if (strncmp($prefix, $class, strlen($prefix)) !== 0) {
            return;
        }
        $relativeClass = substr($class, strlen($prefix));
        $file = $baseDir . str_replace('\\', '/', $relativeClass) . '.php';
        if (file_exists($file)) {
            require $file;
        }
    });

    $db = \App\Core\Database::getInstance();
    $performance = $db->fetch('SELECT * FROM voice_performances WHERE id = :id', [':id' => $performanceId]);

    if (!$performance || empty($performance['recorded_audio_path'])) {
        $log("Performance {$performanceId} not found or recorded_audio_path is empty");
        exit(0);
    }

    $uploader = new \App\Core\FileUploader();
    $aiScore = null;
    $aiDetails = null;
    $newStatus = 'scored';
    $vocalPath = null;
    try {
        $track = $db->fetch(
            'SELECT vocals_path, midi_full_path FROM music_tracks WHERE id = :id',
            [':id' => $performance['music_track_id']]
        );

        $refRelPath = '';
        $refLabel = '';
        if ($track && !empty($track['vocals_path'])) {
            $refRelPath = (string) $track['vocals_path'];
            $refLabel = 'а-капелла';
        } elseif ($track && !empty($track['midi_full_path'])) {
            $refRelPath = (string) $track['midi_full_path'];
            $refLabel = 'MIDI';
        }

        if ($refRelPath !== '') {
            $refPath = $uploader->urlToPath($refRelPath);
            $vocalPath = $uploader->urlToPath($performance['recorded_audio_path']);
            $log("Paths ({$refLabel}): ref={$refPath}, vocal={$vocalPath}");

            if ($refPath && $vocalPath && file_exists($refPath) && file_exists($vocalPath)) {
                $runner = new \App\Core\WorkerRunner();
                $scoreResult = $runner->scoreVocal($refPath, $vocalPath);
                $aiScore = $scoreResult['score'] ?? null;
                $aiDetails = $scoreResult['details'] ?? null;
                $log('Scored OK: score=' . json_encode($aiScore));
            } else {
                $newStatus = 'error';
                $aiDetails = ['error' => "Файл не найден на диске ({$refLabel}: {$refPath}, WAV: {$vocalPath})"];
                $log($aiDetails['error']);
            }
        } else {
            $newStatus = 'error';
            $aiDetails = ['error' => 'У трека нет ни эталонной а-капеллы, ни MIDI-файла'];
            $log($aiDetails['error']);
        }
    } catch (\Throwable $e) {
        $newStatus = 'error';
        $aiDetails = ['error' => $e->getMessage()];
        $log('Scoring exception: ' . $e->getMessage());
    }

    $session = $db->fetch('SELECT config FROM voice_sessions WHERE id = :id', [':id' => $performance['voice_session_id']]);
    $config = $session && !empty($session['config']) ? (json_decode($session['config'], true) ?: []) : [];
    $aiWeight = (float) ($config['ai_weight'] ?? 1.0);
    $juryWeight = (float) ($config['jury_weight'] ?? 1.0);

    $juryTotal = (float) $db->fetchColumn(
        'SELECT COALESCE(SUM(score), 0) FROM voice_jury_scores WHERE voice_performance_id = :id',
        [':id' => $performanceId]
    );

    $totalScore = round(((float) ($aiScore ?? 0)) * $aiWeight + $juryTotal * $juryWeight, 2);

    $recordedPathToSave = $performance['recorded_audio_path'];
    if ($newStatus === 'scored' && $vocalPath && file_exists($vocalPath)) {
        if (@unlink($vocalPath)) {
            $recordedPathToSave = null;
            $log("Temporary WAV deleted: {$vocalPath}");
        } else {
            $log("Warning: could not delete temporary WAV: {$vocalPath}");
        }
    }

    $db->execute(
        'UPDATE voice_performances 
         SET ai_score = :score, ai_score_details = :details, jury_total_score = :jury, total_score = :total, status = :status, recorded_audio_path = :rec_path 
         WHERE id = :id',
        [
            ':score'    => $aiScore,
            ':details'  => $aiDetails ? json_encode($aiDetails, JSON_UNESCAPED_UNICODE) : null,
            ':jury'     => $juryTotal,
            ':total'    => $totalScore,
            ':status'   => $newStatus,
            ':rec_path' => $recordedPathToSave,
            ':id'       => $performanceId,
        ]
    );
    $log("DB updated for performance_id={$performanceId}, status={$newStatus}");
} catch (\Throwable $fatal) {
    $prev = $fatal->getPrevious() ? (' | Caused by: ' . $fatal->getPrevious()->getMessage()) : '';
    $msg = $fatal->getMessage() . $prev . ' in ' . $fatal->getFile() . ':' . $fatal->getLine();
    $log('FATAL: ' . $msg);
    fwrite(STDERR, $msg . PHP_EOL);
    exit(1);
}
