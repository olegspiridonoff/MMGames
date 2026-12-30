<?php
/**
 * Фоновый CLI-скрипт импорта клипа из VK (yt-dlp -> MP3 -> а-капелла/минус + MIDI -> LRCLIB -> eLRC).
 * Запуск: php workers/run_vk_import.php <track_id> <job_id>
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
$logFile = $uploadDir . DIRECTORY_SEPARATOR . 'vk_import.log';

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

$videoDir = $uploadDir . DIRECTORY_SEPARATOR . 'video';
if (!is_dir($videoDir)) {
    mkdir($videoDir, 0755, true);
}
$jobFile = $videoDir . DIRECTORY_SEPARATOR . 'job_vk_' . $jobId . '.json';
$jobData = file_exists($jobFile) ? (json_decode((string) file_get_contents($jobFile), true) ?: []) : [];

$writeJob = static function (array $payload) use ($jobFile): void {
    @file_put_contents($jobFile, json_encode($payload, JSON_UNESCAPED_UNICODE));
};

// Разрешены только ссылки на видео с доменов VK (дублирует проверку контроллера)
$isValidVkUrl = static function (string $rawUrl): bool {
    $url = trim($rawUrl);
    if ($url === '' || strlen($url) > 2000 || preg_match('/[\s\x00-\x1F]/', $url) === 1) {
        return false;
    }
    if (preg_match('~^https?://(?:(?:www|m|clips)\.)?(?:vk\.com|vkvideo\.ru|vk\.ru)(?::(?:80|443))?(?:[/?#]|$)~i', $url) !== 1) {
        return false;
    }

    $parts = parse_url($url);
    if (!is_array($parts) || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])) {
        return false;
    }
    if (isset($parts['port']) && !in_array((int) $parts['port'], [80, 443], true)) {
        return false;
    }

    return preg_match('#^(?:www\.|m\.|clips\.)?(?:vk\.com|vkvideo\.ru|vk\.ru)$#i', (string) $parts['host']) === 1;
};

$normalizeSort = static function (string $rawSort): string {
    $sort = trim($rawSort);
    if ($sort === '' || str_starts_with($sort, '-')) {
        return '+res:720';
    }

    return preg_match('#^[A-Za-z0-9_:+,.\[\]()<> -]{1,80}$#', $sort) === 1 ? $sort : '+res:720';
};

$sanitizeFilename = static function (string $name): string {
    $name = preg_replace('/[\\\\\\/:*?"<>|\\x00-\\x1F]/u', '_', $name) ?? 'vk_video';
    $name = trim($name, " ._\t\n\r");
    return $name !== '' ? mb_substr($name, 0, 160, 'UTF-8') : ('vk_' . time());
};

try {
    $vkUrl = trim((string) ($jobData['vk_url'] ?? ''));
    $sortArg = $normalizeSort((string) ($jobData['ytdlp_sort'] ?? '+res:720'));
    $runFullPipeline = (bool) ($jobData['full_pipeline'] ?? true);

    if ($vkUrl === '') {
        throw new \RuntimeException('Не передана ссылка на видео VK');
    }
    if (!$isValidVkUrl($vkUrl)) {
        throw new \RuntimeException('Ссылка на видео VK не прошла проверку: разрешены только vk.com, vkvideo.ru и vk.ru');
    }

    $db = \App\Core\Database::getInstance();
    $uploader = new \App\Core\FileUploader();
    $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => $trackId]);
    if (!$track) {
        throw new \RuntimeException('Трек не найден в БД');
    }

    // 1. Скачивание видео через yt-dlp во временную подпапку задачи
    $writeJob(['status' => 'processing', 'step' => 'downloading', 'step_label' => '1/5 Скачивание видео из VK (yt-dlp)...']);
    $log("Start VK import track={$trackId}, url={$vkUrl}, sort={$sortArg}");

    $tempWorkDir = $videoDir . DIRECTORY_SEPARATOR . 'tmp_vk_' . $jobId;
    if (!is_dir($tempWorkDir)) {
        mkdir($tempWorkDir, 0755, true);
    }

    $ytdlpBin = getenv('YTDLP_PATH') ?: 'yt-dlp';
    $ffmpegBin = getenv('FFMPEG_PATH') ?: 'ffmpeg';
    // Шаблон вывода всегда фиксированный и лежит внутри временной папки задачи
    $outPathTemplate = $tempWorkDir . DIRECTORY_SEPARATOR . 'source.%(ext)s';

    $cmd = [
        $ytdlpBin,
        '--no-playlist',
        '--windows-filenames',
        '--merge-output-format', 'mp4',
        '--ffmpeg-location', $ffmpegBin,
        '--write-info-json',
        '-P', $tempWorkDir,
        '-o', $outPathTemplate,
    ];
    if ($sortArg !== '') {
        $cmd[] = '-S';
        $cmd[] = $sortArg;
    }
    // Разделитель '--' исключает трактовку ссылки как опции yt-dlp
    $cmd[] = '--';
    $cmd[] = $vkUrl;

    $stdoutLog = $tempWorkDir . DIRECTORY_SEPARATOR . 'ytdlp_out.log';
    $stderrLog = $tempWorkDir . DIRECTORY_SEPARATOR . 'ytdlp_err.log';
    $descriptors = [
        0 => ['pipe', 'r'],
        1 => ['file', $stdoutLog, 'w'],
        2 => ['file', $stderrLog, 'w'],
    ];

    $proc = @proc_open($cmd, $descriptors, $pipes, $tempWorkDir);
    if (!is_resource($proc)) {
        throw new \RuntimeException('Не удалось запустить yt-dlp');
    }
    fclose($pipes[0]);
    $exitCode = proc_close($proc);

    $primaryVideo = $tempWorkDir . DIRECTORY_SEPARATOR . 'source.mp4';
    $downloadedFiles = is_file($primaryVideo)
        ? [$primaryVideo]
        : (glob($tempWorkDir . DIRECTORY_SEPARATOR . '*.{mp4,webm,mkv,mov}', GLOB_BRACE) ?: []);
    if ($exitCode !== 0 || empty($downloadedFiles)) {
        $errText = file_exists($stderrLog) ? trim((string) file_get_contents($stderrLog)) : '';
        throw new \RuntimeException('Ошибка yt-dlp: ' . ($errText !== '' ? mb_substr($errText, -500) : "код {$exitCode}"));
    }

    $srcVideoFile = $downloadedFiles[0];
    $baseTitle = pathinfo($srcVideoFile, PATHINFO_FILENAME);

    // Читаем метаданные из .info.json, если доступны
    $infoFiles = glob($tempWorkDir . DIRECTORY_SEPARATOR . '*.info.json') ?: [];
    if (!empty($infoFiles)) {
        $infoJson = json_decode((string) @file_get_contents($infoFiles[0]), true);
        if (!empty($infoJson['title'])) {
            $baseTitle = (string) $infoJson['title'];
        }
    }

    $cleanBaseName = $sanitizeFilename($baseTitle);
    $finalVideoName = $cleanBaseName . '_' . $trackId . '_' . time() . '.mp4';
    $finalVideoPath = $videoDir . DIRECTORY_SEPARATOR . $finalVideoName;
    $finalVideoUrl = '/uploads/video/' . $finalVideoName;

    if (!@rename($srcVideoFile, $finalVideoPath)) {
        copy($srcVideoFile, $finalVideoPath);
        @unlink($srcVideoFile);
    }

    // Очищаем временную папку yt-dlp
    foreach (glob($tempWorkDir . DIRECTORY_SEPARATOR . '*') ?: [] as $tmpF) {
        @unlink($tmpF);
    }
    @rmdir($tempWorkDir);

    if (!empty($track['video_clip_path'])) {
        $uploader->delete($track['video_clip_path']);
    }
    $db->execute(
        'UPDATE music_tracks SET video_clip_path = :vpath, has_voice_show = 1, has_lotto_entry = 1 WHERE id = :id',
        [':vpath' => $finalVideoUrl, ':id' => $trackId]
    );
    // 2. Извлечение MP3 из видеоклипа через FFmpeg
    $writeJob(['status' => 'processing', 'step' => 'extracting_mp3', 'step_label' => '2/5 Извлечение аудиодорожки MP3 из видео...']);

    $musicDir = $uploadDir . DIRECTORY_SEPARATOR . 'music';
    if (!is_dir($musicDir)) {
        mkdir($musicDir, 0755, true);
    }
    $mp3Filename = 'vk_' . $trackId . '_' . time() . '.mp3';
    $mp3FullPath = $musicDir . DIRECTORY_SEPARATOR . $mp3Filename;
    $mp3Url = '/uploads/music/' . $mp3Filename;

    $ffErrLog = $musicDir . DIRECTORY_SEPARATOR . 'vk_ff_' . $jobId . '.log';
    $ffCmd = [
        $ffmpegBin,
        '-y',
        '-hide_banner',
        '-loglevel', 'error',
        '-i', $finalVideoPath,
        '-vn',
        '-acodec', 'libmp3lame',
        '-b:a', '192k',
        $mp3FullPath,
    ];
    $ffProc = @proc_open($ffCmd, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['file', $ffErrLog, 'w']], $ffPipes);
    if (!is_resource($ffProc)) {
        throw new \RuntimeException('Не удалось запустить FFmpeg для извлечения MP3');
    }
    fclose($ffPipes[0]);
    fclose($ffPipes[1]);
    $ffExit = proc_close($ffProc);
    $ffErr = file_exists($ffErrLog) ? trim((string) file_get_contents($ffErrLog)) : '';
    @unlink($ffErrLog);

    if ($ffExit !== 0 || !file_exists($mp3FullPath) || filesize($mp3FullPath) === 0) {
        throw new \RuntimeException('Ошибка извлечения MP3: ' . ($ffErr ?: "код {$ffExit}"));
    }

    if (!empty($track['full_track_path'])) {
        $uploader->delete($track['full_track_path']);
    }
    $db->execute(
        'UPDATE music_tracks SET full_track_path = :mpath, has_lotto_entry = 1 WHERE id = :id',
        [':mpath' => $mp3Url, ':id' => $trackId]
    );

    if (!$runFullPipeline) {
        $writeJob([
            'status'     => 'done',
            'video_url'  => $finalVideoUrl,
            'mp3_url'    => $mp3Url,
            'step_label' => 'Готово! Видеоклип и MP3 сохранены.',
        ]);
        exit(0);
    }

    // 3. Разделение на минус и а-капеллу + MIDI
    $writeJob(['status' => 'processing', 'step' => 'separating_vocals', 'step_label' => '3/5 Разделение на минусовку, а-капеллу и MIDI...']);

    $minusBitrate = (string) ($db->fetchColumn("SELECT setting_value FROM settings WHERE setting_key = 'mp3_minus_bitrate'") ?: '192k');
    $vocalsBitrate = (string) ($db->fetchColumn("SELECT setting_value FROM settings WHERE setting_key = 'mp3_vocals_bitrate'") ?: '128k');

    $midiFullDir = $uploadDir . DIRECTORY_SEPARATOR . 'midi' . DIRECTORY_SEPARATOR . 'full';
    if (!is_dir($midiFullDir)) {
        mkdir($midiFullDir, 0755, true);
    }
    $prefix = $trackId . '_' . time();
    $midiFilename = 'auto_' . $prefix . '.mid';
    $midiOutPath = $midiFullDir . DIRECTORY_SEPARATOR . $midiFilename;
    $midiUrl = '/uploads/midi/full/' . $midiFilename;

    $runner = new \App\Core\WorkerRunner();
    $sepData = $runner->separateAndMidi($mp3FullPath, $musicDir, $midiOutPath, $prefix, $minusBitrate, $vocalsBitrate);

    $minusUrl = '/uploads/music/' . $sepData['minus_file'];
    $vocalsUrl = '/uploads/music/' . $sepData['vocals_file'];
    $vocalsFullPath = $musicDir . DIRECTORY_SEPARATOR . $sepData['vocals_file'];

    if (!empty($track['minus_path'])) {
        $uploader->delete($track['minus_path']);
    }
    if (!empty($track['vocals_path'])) {
        $uploader->delete($track['vocals_path']);
    }
    if (!empty($track['midi_full_path'])) {
        $uploader->delete($track['midi_full_path']);
    }

    $db->execute(
        'UPDATE music_tracks SET minus_path = :minus, vocals_path = :vocals, midi_full_path = :midi, has_voice_show = 1, has_melody_midi = 1 WHERE id = :id',
        [':minus' => $minusUrl, ':vocals' => $vocalsUrl, ':midi' => $midiUrl, ':id' => $trackId]
    );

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

    // 4. Поиск текста/таймкодов в LRCLIB
    $writeJob(['status' => 'processing', 'step' => 'fetching_lyrics', 'step_label' => '4/5 Поиск текста песни в LRCLIB...']);
    $lyricsText = '';
    $queryStr = trim(($track['artist'] ?? '') . ' - ' . ($track['title'] ?? ''));
    if ($queryStr !== '' && $queryStr !== '-') {
        try {
            $lrcRes = $runner->searchLrclib($queryStr);
            if (!empty($lrcRes['found']) && !empty($lrcRes['lrc'])) {
                $lyricsText = trim((string) $lrcRes['lrc']);
                $log("LRCLIB found lyrics for '{$queryStr}', is_synced=" . (!empty($lrcRes['is_synced']) ? 'true' : 'false'));
            } else {
                $log("LRCLIB not found for '{$queryStr}'");
            }
        } catch (\Throwable $lrcErr) {
            $log('LRCLIB search skipped: ' . $lrcErr->getMessage());
        }
    }

    // 5. Пословная синхронизация eLRC через Whisper (stable-ts)
    $writeJob(['status' => 'processing', 'step' => 'aligning_elrc', 'step_label' => '5/5 Пословная синхронизация караоке eLRC (Whisper)...']);
    $metaLang = preg_match('/[а-яА-ЯёЁ]/u', $queryStr) ? 'ru' : 'en';
    $whisperModel = (string) ($db->fetchColumn("SELECT setting_value FROM settings WHERE setting_key = 'whisper_model'") ?: 'small');

    $subDir = $uploadDir . DIRECTORY_SEPARATOR . 'subtitles';
    if (!is_dir($subDir)) {
        mkdir($subDir, 0755, true);
    }
    $lrcFilename = 'track_' . $trackId . '_' . time() . '.lrc';
    $lrcOutPath = $subDir . DIRECTORY_SEPARATOR . $lrcFilename;
    $lrcUrl = '/uploads/subtitles/' . $lrcFilename;

    $initialPrompt = trim(($track['artist'] ?? '') . ' - ' . ($track['title'] ?? ''), " \t\n\r\0\x0B-");
    $alignOptions = [
        'initial_prompt' => $initialPrompt,
    ];
    if (isset($jobData['first_line_start']) && $jobData['first_line_start'] !== '') {
        $alignOptions['first_line_start'] = (float) $jobData['first_line_start'];
    }

    $alignAudio = file_exists($vocalsFullPath) ? $vocalsFullPath : $mp3FullPath;
    $alignData = $runner->alignLyrics($alignAudio, $lrcOutPath, $lyricsText, $whisperModel, $metaLang, $alignOptions);

    if (!empty($track['subtitle_path'])) {
        $uploader->delete($track['subtitle_path']);
    }
    $db->execute(
        'UPDATE music_tracks SET subtitle_path = :spath, has_voice_show = 1 WHERE id = :id',
        [':spath' => $lrcUrl, ':id' => $trackId]
    );

    $writeJob([
        'status'     => 'done',
        'video_url'  => $finalVideoUrl,
        'mp3_url'    => $mp3Url,
        'minus_url'  => $minusUrl,
        'vocals_url' => $vocalsUrl,
        'word_count' => $alignData['word_count'] ?? 0,
        'step_label' => 'Импорт и ИИ-обработка полностью завершены!',
    ]);
    $log("VK import finished OK for track_id={$trackId}");
} catch (\Throwable $e) {
    $log('ERROR: ' . $e->getMessage());
    $writeJob([
        'status' => 'error',
        'error'  => $e->getMessage(),
    ]);
    exit(1);
}
