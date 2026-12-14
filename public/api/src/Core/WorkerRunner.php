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
     * Выполнить Python-скрипт с аргументами.
     *
     * @param string $script Путь к скрипту
     * @param array  $args   Аргументы командной строки
     *
     * @return array{success: bool, data: array|null, error: string|null}
     */
    private function execute(string $script, array $args): array
    {
        // Формируем команду
        $command = $this->buildCommand($script, $args);

        // Дескрипторы для proc_open
        $descriptors = [
            0 => ['pipe', 'r'], // stdin
            1 => ['pipe', 'w'], // stdout
            2 => ['pipe', 'w'], // stderr
        ];

        // Запускаем процесс
        $process = proc_open($command, $descriptors, $pipes, $this->workersPath);

        if (!is_resource($process)) {
            throw new \RuntimeException('Failed to start Python process');
        }

        // Закрываем stdin (скрипты не читают ввод)
        fclose($pipes[0]);

        // Читаем stdout и stderr
        $stdout = stream_get_contents($pipes[1]);
        $stderr = stream_get_contents($pipes[2]);

        fclose($pipes[1]);
        fclose($pipes[2]);

        // Получаем код возврата
        $exitCode = proc_close($process);

        // Парсим JSON из stdout
        $output = json_decode($stdout, true);

        if (json_last_error() !== JSON_ERROR_NONE) {
            // Скрипт не вернул JSON — ошибка
            return [
                'success' => false,
                'data'    => null,
                'error'   => 'Worker did not return valid JSON. Exit code: ' . $exitCode . '. Stderr: ' . $stderr,
            ];
        }

        return $output;
    }

    /**
     * Построить команду для выполнения.
     */
    private function buildCommand(string $script, array $args): string
    {
        // Экранируем путь к Python и скрипту (на Windows могут быть пробелы)
        $python = $this->escapeArgument($this->pythonPath);
        $scriptPath = $this->escapeArgument($script);

        // Экранируем аргументы
        $escapedArgs = array_map([$this, 'escapeArgument'], $args);

        return $python . ' ' . $scriptPath . ' ' . implode(' ', $escapedArgs);
    }

    /**
     * Экранировать аргумент для командной строки.
     */
    private function escapeArgument(string $arg): string
    {
        // На Windows используем escapeshellarg
        if (DIRECTORY_SEPARATOR === '\\') {
            // Windows: оборачиваем в двойные кавычки, экранируем внутренние кавычки
            return '"' . str_replace('"', '""', $arg) . '"';
        }

        // Linux/Unix
        return escapeshellarg($arg);
    }

    /**
     * Проверить доступность Python и зависимостей.
     *
     * @return array{available: bool, version: string|null, error: string|null}
     */
    public function checkPython(): array
    {
        $command = $this->escapeArgument($this->pythonPath) . ' --version';

        $output = [];
        $returnCode = 0;

        exec($command, $output, $returnCode);

        if ($returnCode !== 0) {
            return [
                'available' => false,
                'version'   => null,
                'error'     => 'Python not found or not executable',
            ];
        }

        $versionLine = $output[0] ?? '';

        return [
            'available' => true,
            'version'   => $versionLine,
            'error'     => null,
        ];
    }
}
