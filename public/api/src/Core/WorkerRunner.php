<?php
/**
 * WorkerRunner — Запуск Python CLI-скриптов через proc_open.
 *
 * Используется для:
 * - cut_midi.py: нарезка MIDI по количеству нот
 * - score_vocal.py: оценка вокала
 *
 * Контракт:
 * - Скрипты принимают аргументы через командную строку
 * - Возвращают JSON в stdout
 * - Коды возврата: 0=успех, 1-10=ошибки
 */

declare(strict_types=1);

namespace App\Core;
require_once __DIR__ . '/GpuOffloadClient.php';

class WorkerRunner
{
    /**
     * Путь к интерпретатору Python (из .env).
     */
    private string $pythonPath;

    /**
     * Путь к директории workers (из .env).
     */
    private string $workersPath;

    /**
     * Таймаут выполнения (секунды).
     */
    private int $timeout;

    public function __construct()
    {
        $this->pythonPath = getenv('PYTHON_PATH') ?: 'python';
        $this->workersPath = getenv('WORKERS_PATH') ?: '';
        $this->timeout = (int) (getenv('WORKER_TIMEOUT') ?: 60);

        if (empty($this->workersPath)) {
            throw new \RuntimeException('WORKERS_PATH is not configured in .env');
        }
    }

    /**
     * Запустить cut_midi.py — нарезка MIDI.
     *
     * @param string $inputMidiPath   Полный физический путь к MIDI-файлу
     * @param string $outputDir       Полный физический путь к директории для нарезок
     * @param int    $startOffset     Сдвиг стартовой ноты (0 = без сдвига)
     * @param array  $noteCounts      Массив количеств нот (по умолчанию [3,4,5,6,7])
     *
     * @return array{
     *   success: bool,
     *   selected_track: int,
     *   total_melodic_notes: int,
     *   cuts: array<array{note_count: int, file: string, path: string}>
     * }
     *
     * @throws \RuntimeException При ошибке выполнения
     */
    public function cutMidi(
        string $inputMidiPath,
        string $outputDir,
        int $startOffset = 0,
        array $noteCounts = [3, 4, 5, 6, 7]
    ): array {
        $script = $this->workersPath . DIRECTORY_SEPARATOR . 'cut_midi.py';

        if (!file_exists($script)) {
            throw new \RuntimeException("Worker script not found: {$script}");
        }

        if (!file_exists($inputMidiPath)) {
            throw new \RuntimeException("Input MIDI file not found: {$inputMidiPath}");
        }

        // Создаём выходную директорию, если не существует
        if (!is_dir($outputDir)) {
            mkdir($outputDir, 0755, true);
        }

        // Формируем аргументы
        $args = [
            '--input', $inputMidiPath,
            '--output-dir', $outputDir,
            '--offset', (string) $startOffset,
            '--notes', implode(',', $noteCounts),
        ];

        // Запускаем скрипт
        $result = $this->execute($script, $args);

        if (!$result['success']) {
            throw new \RuntimeException('MIDI cut failed: ' . ($result['error'] ?? 'Unknown error'));
        }

        return $result['data'];
    }

    /**
     * Запустить score_vocal.py — оценка вокала.
     *
     * @param string $referenceMidiPath Полный путь к эталонному MIDI
     * @param string $vocalWavPath      Полный путь к записанному вокалу (.wav)
     * @param int    $sampleRate        Sample rate (по умолчанию 22050)
     *
     * @return array{
     *   success: bool,
     *   score: float,
     *   details: array{
     *     pitch_accuracy: float,
     *     timing_accuracy: float,
     *     coverage: float,
     *     avg_semitone_error: float,
     *     avg_time_error_ms: int,
     *     total_frames: int,
     *     voiced_frames: int
     *   }
     * }
     *
     * @throws \RuntimeException При ошибке выполнения
     */
    public function scoreVocal(
        string $referenceMidiPath,
        string $vocalWavPath,
        int $sampleRate = 22050
    ): array {
        $script = $this->workersPath . DIRECTORY_SEPARATOR . 'score_vocal.py';

        if (!file_exists($script)) {
            throw new \RuntimeException("Worker script not found: {$script}");
        }

        if (!file_exists($referenceMidiPath)) {
            throw new \RuntimeException("Reference MIDI not found: {$referenceMidiPath}");
        }

        if (!file_exists($vocalWavPath)) {
            throw new \RuntimeException("Vocal WAV not found: {$vocalWavPath}");
        }

        // Формируем аргументы
        $args = [
            '--reference', $referenceMidiPath,
            '--vocal', $vocalWavPath,
            '--sample-rate', (string) $sampleRate,
            '--output-json',
        ];

        // Запускаем скрипт
        $result = $this->execute($script, $args);

        if (!$result['success']) {
            throw new \RuntimeException('Vocal scoring failed: ' . ($result['error'] ?? 'Unknown error'));
        }

        return $result['data'];
    }

    /**
     * Запустить separate_and_midi.py — разделение MP3 на минус + а-капеллу (MP3) и генерация MIDI.
     */
    public function separateAndMidi(
        string $inputMp3Path,
        string $musicDir,
        string $midiOutPath,
        string $prefix,
        string $minusBitrate = '192k',
        string $vocalsBitrate = '128k'
    ): array {
        $gpuClient = new GpuOffloadClient();
        $gpuResult = $gpuClient->separateAndMidi(
            $inputMp3Path,
            $musicDir,
            $midiOutPath,
            $prefix,
            $minusBitrate,
            $vocalsBitrate
        );
        if ($gpuResult !== null) {
            return $gpuResult;
        }

        $script = $this->workersPath . DIRECTORY_SEPARATOR . 'separate_and_midi.py';
        if (!file_exists($script)) {
            throw new \RuntimeException("Worker script not found: {$script}");
        }

        $modelDir = $this->workersPath . DIRECTORY_SEPARATOR . 'models_cache';
        $ffmpegBin = getenv('FFMPEG_PATH') ?: 'ffmpeg';

        $args = [
            '--input', $inputMp3Path,
            '--music-dir', $musicDir,
            '--midi-path', $midiOutPath,
            '--prefix', $prefix,
            '--model-dir', $modelDir,
            '--ffmpeg', $ffmpegBin,
            '--minus-bitrate', $minusBitrate,
            '--vocals-bitrate', $vocalsBitrate,
        ];

        $result = $this->execute($script, $args);
        if (!$result['success']) {
            throw new \RuntimeException('Vocal separation failed: ' . ($result['error'] ?? 'Unknown error'));
        }

        return $result['data'];
    }

    /**
     * Быстрая генерация MIDI из уже извлечённой а-капеллы (--vocals-only).
     */
    public function vocalsToMidi(string $vocalsPath, string $midiOutPath, array $options = []): array
    {
        $script = $this->workersPath . DIRECTORY_SEPARATOR . 'separate_and_midi.py';
        if (!file_exists($script)) {
            throw new \RuntimeException("Worker script not found: {$script}");
        }

        $medianMs = max(40, min(600, (int) ($options['median_ms'] ?? 220)));
        $minNoteMs = max(60, min(800, (int) ($options['min_note_ms'] ?? 240)));
        $sensitivity = max(10, min(95, (int) ($options['sensitivity'] ?? 75)));
        $quantizeMs = max(0, min(250, (int) ($options['quantize_ms'] ?? 30)));

        $args = [
            '--input', $vocalsPath,
            '--music-dir', dirname($vocalsPath),
            '--midi-path', $midiOutPath,
            '--prefix', 'voc_' . time(),
            '--vocals-only',
            '--median-ms', (string) $medianMs,
            '--min-note-ms', (string) $minNoteMs,
            '--sensitivity', (string) $sensitivity,
            '--quantize-ms', (string) $quantizeMs,
        ];

        $result = $this->execute($script, $args);
        if (!$result['success']) {
            throw new \RuntimeException('Vocals to MIDI failed: ' . ($result['error'] ?? 'Unknown error'));
        }

        return $result['data'];
    }



    /**
     * Запустить align_lyrics.py — пословная синхронизация текста по а-капелле (Enhanced LRC).
     */
    public function alignLyrics(
        string $vocalsPath,
        string $outputLrcPath,
        string $lyricsText = '',
        string $modelSize = 'base',
        string $language = 'auto',
        array $options = []
    ): array {
        $gpuClient = new GpuOffloadClient();
        $gpuResult = $gpuClient->alignLyrics(
            $vocalsPath,
            $outputLrcPath,
            $lyricsText,
            $modelSize,
            $language,
            $options
        );
        if ($gpuResult !== null) {
            return $gpuResult;
        }

        $script = $this->workersPath . DIRECTORY_SEPARATOR . 'align_lyrics.py';
        if (!file_exists($script)) {
            throw new \RuntimeException("Worker script not found: {$script}");
        }

        $modelDir = $this->workersPath . DIRECTORY_SEPARATOR . 'models_cache';
        $textTmp = '';

        $args = [
            '--vocals', $vocalsPath,
            '--output-lrc', $outputLrcPath,
            '--model', $modelSize,
            '--model-dir', $modelDir,
            '--language', $language,
        ];

        if (!empty($options['auto_shift'])) {
            $args[] = '--auto-shift';
        }
        if (isset($options['first_line_start']) && $options['first_line_start'] !== '' && $options['first_line_start'] !== null) {
            $args[] = '--first-line-start';
            $args[] = (string) $options['first_line_start'];
        }
        if (!empty($options['initial_prompt'])) {
            $args[] = '--initial-prompt';
            $args[] = trim((string) $options['initial_prompt']);
        }

        if (trim($lyricsText) !== '') {
            $textTmp = $outputLrcPath . '.src.txt';
            file_put_contents($textTmp, $lyricsText);
            $args[] = '--lyrics-file';
            $args[] = $textTmp;
        }

        try {
            $result = $this->execute($script, $args);
        } finally {
            if ($textTmp !== '' && file_exists($textTmp)) {
                @unlink($textTmp);
            }
        }

        if (!$result['success']) {
            throw new \RuntimeException('Lyrics alignment failed: ' . ($result['error'] ?? 'Unknown error'));
        }

        return $result['data'];
    }


    /**
     * Запустить fetch_lrclib.py — поиск субтитров (LRC / текста) в базе LRCLIB.
     */
    public function searchLrclib(string $query): array
    {
        $script = $this->workersPath . DIRECTORY_SEPARATOR . 'fetch_lrclib.py';
        if (!file_exists($script)) {
            throw new \RuntimeException("Worker script not found: {$script}");
        }

        $uploadBase = rtrim((string) (getenv('UPLOAD_PATH') ?: sys_get_temp_dir()), '\\/');
        $cacheDir = $uploadBase . DIRECTORY_SEPARATOR . 'py_cache';

        $result = $this->execute($script, [
            '--query', $query,
            '--cache-dir', $cacheDir,
        ]);

        if (!$result['success']) {
            throw new \RuntimeException($result['error'] ?? 'LRCLIB search failed');
        }

        return $result['data'] ?? ['found' => false, 'lrc' => '', 'is_synced' => false];
    }



    /**
     * Выполнить Python-скрипт с аргументами.
     * В PHP 8+ на Windows передача массива в proc_open вызывает CreateProcess напрямую,
     * минуя cmd.exe, что решает проблемы с экранированием кириллицы и пробелов.
     *
     * @param string $script Путь к скрипту
     * @param array  $args   Аргументы командной строки
     *
     * @return array{success: bool, data: array|null, error: string|null}
     */
    private function execute(string $script, array $args): array
    {
        // Формируем массив команды для proc_open (PHP 8+ на Windows → CreateProcess)
        $commandArray = array_merge([$this->pythonPath, $script], $args);

        // Дескрипторы для proc_open
        $descriptors = [
            0 => ['pipe', 'r'], // stdin
            1 => ['pipe', 'w'], // stdout
            2 => ['pipe', 'w'], // stderr
        ];

        // Формируем плоский массив окружения (только строковые значения для proc_open)
        $baseEnv = [];
        foreach (($_ENV + $_SERVER) as $k => $v) {
            if (is_string($k) && (is_string($v) || is_numeric($v))) {
                $baseEnv[$k] = (string) $v;
            }
        }

        $ffmpegDir = getenv('FFMPEG_PATH') ? dirname((string) getenv('FFMPEG_PATH')) : '';
        $currentPath = $baseEnv['PATH'] ?? $baseEnv['Path'] ?? (string) (getenv('PATH') ?: '');
        if ($ffmpegDir !== '' && stripos($currentPath, $ffmpegDir) === false) {
            $currentPath = $ffmpegDir . PATH_SEPARATOR . $currentPath;
        }
		

        $uploadBase = rtrim((string) (getenv('UPLOAD_PATH') ?: sys_get_temp_dir()), '\\/');
        $pyCacheDir = $uploadBase . DIRECTORY_SEPARATOR . 'py_cache';
        if (!is_dir($pyCacheDir)) {
            @mkdir($pyCacheDir, 0775, true);
        }

        $tmpId = uniqid('py_', true);
        $stdoutFile = $pyCacheDir . DIRECTORY_SEPARATOR . $tmpId . '.out';
        $stderrFile = $pyCacheDir . DIRECTORY_SEPARATOR . $tmpId . '.err';

        // Используем файловые дескрипторы вместо pipe, чтобы исключить deadlock
        // при большом объёме прогресс-логов (tqdm) в stderr на Windows
        $descriptors = [
            0 => ['file', 'NUL', 'r'],
            1 => ['file', $stdoutFile, 'w'],
            2 => ['file', $stderrFile, 'w'],
        ];

        $baseEnv = [];
        foreach (($_ENV + $_SERVER) as $k => $v) {
            if (is_string($k) && (is_string($v) || is_numeric($v))) {
                $baseEnv[$k] = (string) $v;
            }
        }

        $ffmpegDir = getenv('FFMPEG_PATH') ? dirname((string) getenv('FFMPEG_PATH')) : '';
        $currentPath = $baseEnv['PATH'] ?? $baseEnv['Path'] ?? (string) (getenv('PATH') ?: '');
        if ($ffmpegDir !== '' && stripos($currentPath, $ffmpegDir) === false) {
            $currentPath = $ffmpegDir . PATH_SEPARATOR . $currentPath;
        }

        $env = array_merge($baseEnv, [
            'PATH'             => $currentPath,
            'Path'             => $currentPath,
            'PYTHONIOENCODING' => 'utf-8',
            'PYTHONUTF8'       => '1',
            'HOME'             => $pyCacheDir,
            'USERPROFILE'      => $pyCacheDir,
            'APPDATA'          => $pyCacheDir,
            'LOCALAPPDATA'     => $pyCacheDir,
            'TEMP'             => $pyCacheDir,
            'TMP'              => $pyCacheDir,
            'NUMBA_CACHE_DIR'  => $pyCacheDir,
            'TORCH_HOME'       => $pyCacheDir,
            'HF_HOME'          => $pyCacheDir,
        ]);

        $process = proc_open($commandArray, $descriptors, $pipes, $this->workersPath, $env);

        if (!is_resource($process)) {
            @unlink($stdoutFile);
            @unlink($stderrFile);
            throw new \RuntimeException('Failed to start Python process');
        }

        $exitCode = proc_close($process);

        $stdout = file_exists($stdoutFile) ? (string) file_get_contents($stdoutFile) : '';
        $stderr = file_exists($stderrFile) ? (string) file_get_contents($stderrFile) : '';
        @unlink($stdoutFile);
        @unlink($stderrFile);

        $output = json_decode($stdout, true);

        if (json_last_error() !== JSON_ERROR_NONE) {
            $tailErr = trim(mb_substr($stderr, -1200));
            $tailOut = trim(mb_substr($stdout, -400));
            return [
                'success' => false,
                'data'    => null,
                'error'   => 'Worker did not return valid JSON. Exit code: ' . $exitCode
                    . ($tailErr !== '' ? '. Stderr: ' . $tailErr : '')
                    . ($tailOut !== '' ? '. Stdout: ' . $tailOut : ''),
            ];
        }


        return $output;

    }

    /**
     * Проверить доступность Python и зависимостей.
     *
     * @return array{available: bool, version: string|null, error: string|null}
     */
    public function checkPython(): array
    {
        $descriptors = [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ];

        $env = $_ENV + $_SERVER + ['PYTHONIOENCODING' => 'utf-8'];

        $process = proc_open(
            [$this->pythonPath, '--version'],
            $descriptors,
            $pipes,
            $this->workersPath,
            $env
        );

        if (!is_resource($process)) {
            return [
                'available' => false,
                'version'   => null,
                'error'     => 'Failed to start Python process',
            ];
        }

        fclose($pipes[0]);
        $stdout = trim(stream_get_contents($pipes[1]));
        $stderr = trim(stream_get_contents($pipes[2]));
        fclose($pipes[1]);
        fclose($pipes[2]);

        $exitCode = proc_close($process);

        if ($exitCode !== 0) {
            return [
                'available' => false,
                'version'   => null,
                'error'     => 'Python not found or not executable. Stderr: ' . $stderr,
            ];
        }

        return [
            'available' => true,
            'version'   => $stdout ?: $stderr,
            'error'     => null,
        ];
    }
}
