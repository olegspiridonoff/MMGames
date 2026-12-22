<?php
/**
 * Фоновый CLI-скрипт разделения трека на минусовку и а-капеллу (.mp3) + генерация MIDI.
 * Запуск: php workers/run_separate.php <track_id> <job_id>
 */

declare(strict_types=1);
@set_time_limit(0);

$trackId = (int) ($argv[1] ?? 0);
$jobId = preg_replace('/[^a-zA-Z0-9_]/', '', (string) ($argv[2] ?? ''));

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
$logFile = $uploadDir . DIRECTORY_SEPARATOR . 'separate_vocal.log';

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

$jobFile = $uploadDir . DIRECTORY_SEPARATOR . 'music' . DIRECTORY_SEPARATOR . 'job_sep_' . $jobId . '.json';

$writeJob = static function (array $payload) use ($jobFile): void {
    @file_put_contents($jobFile, json_encode($payload, JSON_UNESCAPED_UNICODE));
};

try {
    $log("Start separation track_id={$trackId}, job_id={$jobId}");
    $db = \App\Core\Database::getInstance();
    $uploader = new \App\Core\FileUploader();

    $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $trackId]);
    if (!$track || empty($track['full_track_path'])) {
        throw new \RuntimeException('У трека не загружен основной MP3-файл');
    }

    $inputPath = $uploader->urlToPath($track['full_track_path']);
    if (!$inputPath || !file_exists($inputPath)) {
        throw new \RuntimeException('Исходный MP3-файл не найден на диске');
    }

    $minusBitrate = (string) ($db->fetchColumn("SELECT setting_value FROM settings WHERE setting_key = 'mp3_minus_bitrate'") ?: '192k');
    $vocalsBitrate = (string) ($db->fetchColumn("SELECT setting_value FROM settings WHERE setting_key = 'mp3_vocals_bitrate'") ?: '128k');

    $musicDir = $uploadDir . DIRECTORY_SEPARATOR . 'music';
    $midiFullDir = $uploadDir . DIRECTORY_SEPARATOR . 'midi' . DIRECTORY_SEPARATOR . 'full';
    if (!is_dir($midiFullDir)) {
        mkdir($midiFullDir, 0755, true);
    }

    $prefix = $trackId . '_' . time();
    $midiFilename = 'auto_' . $prefix . '.mid';
    $midiOutPath = $midiFullDir . DIRECTORY_SEPARATOR . $midiFilename;

    $runner = new \App\Core\WorkerRunner();
    $log("Calling separateAndMidi on {$inputPath} (minus={$minusBitrate}, vocals={$vocalsBitrate})");
    $sepData = $runner->separateAndMidi($inputPath, $musicDir, $midiOutPath, $prefix, $minusBitrate, $vocalsBitrate);

    $minusUrl = '/uploads/music/' . $sepData['minus_file'];
    $vocalsUrl = '/uploads/music/' . $sepData['vocals_file'];
    $midiUrl = '/uploads/midi/full/' . $midiFilename;

    if (!empty($track['vocals_path'])) {
        $uploader->delete($track['vocals_path']);
    }
    if (!empty($track['midi_full_path'])) {
        $uploader->delete($track['midi_full_path']);
    }

    $useNewMinus = empty($track['minus_path']);
    if ($useNewMinus) {
        $db->execute(
            'UPDATE music_tracks SET minus_path = :minus, vocals_path = :vocals, midi_full_path = :midi, has_voice_show = 1, has_melody_midi = 1 WHERE id = :id',
            [':minus' => $minusUrl, ':vocals' => $vocalsUrl, ':midi' => $midiUrl, ':id' => $trackId]
        );
    } else {
        $uploader->delete($minusUrl);
        $db->execute(
            'UPDATE music_tracks SET vocals_path = :vocals, midi_full_path = :midi, has_voice_show = 1, has_melody_midi = 1 WHERE id = :id',
            [':vocals' => $vocalsUrl, ':midi' => $midiUrl, ':id' => $trackId]
        );
    }

    $db->execute('DELETE FROM music_track_midi_cuts WHERE music_track_id = :id', [':id' => $trackId]);
    $cutsDir = $uploadDir . DIRECTORY_SEPARATOR . 'midi' . DIRECTORY_SEPARATOR . 'cuts';
    try {
        $cutResult = $runner->cutMidi($midiOutPath, $cutsDir);
        foreach ($cutResult['cuts'] as $cut) {
            $db->insert(
                'INSERT INTO music_track_midi_cuts (music_track_id, note_count, file_path) VALUES (:tid, :nc, :path)',
                [
                    ':tid'  => $trackId,
                    ':nc'   => $cut['note_count'],
                    ':path' => '/uploads/midi/cuts/' . $cut['file'],
                ]
            );
        }
    } catch (\Throwable $cutErr) {
        $log('Warning cutMidi failed: ' . $cutErr->getMessage());
    }

    $writeJob([
        'status'     => 'done',
        'minus_url'  => $useNewMinus ? $minusUrl : $track['minus_path'],
        'vocals_url' => $vocalsUrl,
        'midi_url'   => $midiUrl,
        'note_count' => $sepData['note_count'] ?? 0,
        'kept_minus' => !$useNewMinus,
    ]);
    $log("Separation finished OK for track_id={$trackId}, notes=" . ($sepData['note_count'] ?? 0));
} catch (\Throwable $e) {
    $log('ERROR: ' . $e->getMessage());
    $writeJob([
        'status' => 'error',
        'error'  => $e->getMessage(),
    ]);
    exit(1);
}

