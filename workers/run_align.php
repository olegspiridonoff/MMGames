<?php
/**
 * Фоновый CLI-скрипт пословной синхронизации текста песни (Enhanced LRC) через stable-ts.
 * Запуск: php workers/run_align.php <track_id> <job_id>
 */

declare(strict_types=1);
@set_time_limit(0);

$trackId = (int) ($argv[1] ?? 0);
$jobId = preg_replace('/[^a-zA-Z0-9_]/', '', (string) ($argv[2] ?? ''));
$langArg = strtolower(trim((string) ($argv[3] ?? '')));
if (!in_array($langArg, ['ru', 'en', 'auto'], true)) {
    $langArg = 'ru';
}


if ($trackId <= 0 || $jobId === '') {
    exit(1);
}

$projectRoot = dirname(__DIR__);
if (!file_exists($projectRoot . DIRECTORY_SEPARATOR . '.env') && file_exists('C:\\inetpub\\wwwroot\\mmgames\\.env')) {
    $projectRoot = 'C:\\inetpub\\wwwroot\\mmgames';
}

$envFile = $projectRoot . DIRECTORY_SEPARATOR . '.env';
if (file_exists($envFile)) {
    foreach (file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        $line = trim($line);
        if ($line === '' || str_starts_with($line, '#') || !str_contains($line, '=')) {
            continue;
        }
        [$k, $v] = explode('=', $line, 2);
        $k = trim($k);
        $v = trim($v, " \t\n\r\0\x0B\"'");
        putenv("{$k}={$v}");
        $_ENV[$k] = $v;
    }
}

$uploadDir = rtrim((string) (getenv('UPLOAD_PATH') ?: sys_get_temp_dir()), '\\/');
$logFile = $uploadDir . DIRECTORY_SEPARATOR . 'align_lyrics.log';

$log = static function (string $msg) use ($logFile): void {
    @file_put_contents($logFile, '[' . date('Y-m-d H:i:s') . '] ' . $msg . PHP_EOL, FILE_APPEND);
};

$apiDir = is_dir($projectRoot . '/dist/api') ? $projectRoot . '/dist/api' : $projectRoot . '/public/api';
if (!defined('PROJECT_ROOT')) {
    define('PROJECT_ROOT', $projectRoot);
}
if (!defined('API_BASE_PATH')) {
    define('API_BASE_PATH', $apiDir);
}
require_once $apiDir . '/config/app.php';
require_once $apiDir . '/config/database.php';
require_once $apiDir . '/src/Core/Database.php';
require_once $apiDir . '/src/Core/FileUploader.php';
require_once $apiDir . '/src/Core/WorkerRunner.php';

$subDir = $uploadDir . DIRECTORY_SEPARATOR . 'subtitles';
if (!is_dir($subDir)) {
    mkdir($subDir, 0755, true);
}
$jobFile = $subDir . DIRECTORY_SEPARATOR . 'job_align_' . $jobId . '.json';
$srcTextFile = $subDir . DIRECTORY_SEPARATOR . 'job_align_' . $jobId . '.txt';

$writeJob = static function (array $payload) use ($jobFile): void {
    @file_put_contents($jobFile, json_encode($payload, JSON_UNESCAPED_UNICODE));
};

try {
    $log("Start align_lyrics track_id={$trackId}, job_id={$jobId}");
    $db = \App\Core\Database::getInstance();
    $uploader = new \App\Core\FileUploader();

    $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $trackId]);
    if (!$track) {
        throw new \RuntimeException('Трек не найден в БД');
    }

    $audioRelUrl = !empty($track['vocals_path']) ? $track['vocals_path'] : ($track['full_track_path'] ?? '');
    if ($audioRelUrl === '') {
        throw new \RuntimeException('У трека нет ни а-капеллы, ни основного аудиофайла');
    }

    $audioPath = $uploader->urlToPath($audioRelUrl);
    if (!$audioPath || !file_exists($audioPath)) {
        throw new \RuntimeException('Аудиофайл не найден на диске: ' . $audioRelUrl);
    }

    $lyricsText = file_exists($srcTextFile) ? (string) file_get_contents($srcTextFile) : '';
    @unlink($srcTextFile);

    $whisperModel = (string) ($db->fetchColumn("SELECT setting_value FROM settings WHERE setting_key = 'whisper_model'") ?: 'small');

    $lrcFilename = 'track_' . $trackId . '_' . time() . '.lrc';
    $lrcOutPath = $subDir . DIRECTORY_SEPARATOR . $lrcFilename;
    $lrcUrl = '/uploads/subtitles/' . $lrcFilename;

    $initialPrompt = trim(($track['artist'] ?? '') . ' - ' . ($track['title'] ?? ''), " \t\n\r\0\x0B-");
    $runner = new \App\Core\WorkerRunner();
    $alignData = $runner->alignLyrics($audioPath, $lrcOutPath, $lyricsText, $whisperModel, $langArg, [
        'initial_prompt' => $initialPrompt,
    ]);


    if (!empty($track['subtitle_path'])) {
        $uploader->delete($track['subtitle_path']);
    }

    $db->execute(
        'UPDATE music_tracks SET subtitle_path = :path, has_voice_show = 1 WHERE id = :id',
        [':path' => $lrcUrl, ':id' => $trackId]
    );

    $writeJob([
        'status'           => 'done',
        'subtitle_path'    => $lrcUrl,
        'subtitle_content' => $alignData['lrc_content'] ?? '',
        'word_count'       => $alignData['word_count'] ?? 0,
        'mode'             => $alignData['mode'] ?? 'align',
    ]);
    $log("Align finished OK for track_id={$trackId}, words=" . ($alignData['word_count'] ?? 0));
} catch (\Throwable $e) {
    @unlink($srcTextFile);
    $log('ERROR: ' . $e->getMessage());
    $writeJob([
        'status' => 'error',
        'error'  => $e->getMessage(),
    ]);
    exit(1);
}