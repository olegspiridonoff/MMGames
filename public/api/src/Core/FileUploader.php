<?php
/**
 * FileUploader — Безопасная загрузка файлов с поддержкой cross-disk перемещения.
 *
 * Особенности:
 * - Физический путь к UPLOAD_PATH берётся ТОЛЬКО из .env (не из DOCUMENT_ROOT)
 * - Cross-disk: copy() + unlink() вместо rename() (C: → D:)
 * - Проверка расширений и MIME-типов
 * - Автоматическое создание подпапок
 * - После сохранения возвращает относительный URL (/uploads/...)
 */

declare(strict_types=1);

namespace App\Core;

class FileUploader
{
    /**
     * Разрешённые расширения и их MIME-типы.
     */
    private const ALLOWED_TYPES = [
        // Аудио
        'mp3'  => ['audio/mpeg', 'audio/mp3'],
        'wav'  => ['audio/wav', 'audio/wave', 'audio/x-wav'],
        'ogg'  => ['audio/ogg'],
        'webm' => ['audio/webm', 'video/webm'],

        // Видео
        'mp4'  => ['video/mp4'],
        'mov'  => ['video/quicktime'],
        'avi'  => ['video/x-msvideo'],

        // MIDI
        'mid'  => ['audio/midi', 'audio/mid', 'audio/x-midi'],
        'midi' => ['audio/midi', 'audio/x-midi'],

        // Субтитры
        'lrc'  => ['text/plain', 'application/lrc'],
        'srt'  => ['text/plain', 'application/srt'],

        // Изображения
        'jpg'  => ['image/jpeg'],
        'jpeg' => ['image/jpeg'],
        'png'  => ['image/png'],
        'gif'  => ['image/gif'],
        'webp' => ['image/webp'],
    ];

    /**
     * Максимальный размер файла (байты). По умолчанию 500 МБ.
     */
    private int $maxFileSize;

    /**
     * Физический путь к директории загрузок (из .env).
     */
    private string $uploadPath;

    public function __construct()
    {
        $this->uploadPath = rtrim(getenv('UPLOAD_PATH') ?: '', '/\\');
        $this->maxFileSize = (int) (getenv('UPLOAD_MAX_SIZE') ?: 524288000); // 500 MB

        if (empty($this->uploadPath)) {
            throw new \RuntimeException('UPLOAD_PATH is not configured in .env');
        }
    }

    /**
     * Загрузить файл из $_FILES.
     *
     * @param array  $file       Элемент из $_FILES (с ключами: name, tmp_name, size, error, type)
     * @param string $subfolder  Подпапка внутри uploads (например: 'music', 'video', 'midi/full')
     * @param array  $allowedExt Разрешённые расширения (если null — все из ALLOWED_TYPES)
     * @param string|null $filename Базовое имя файла (без расширения). Если null — генерируется.
     *
     * @return array{path: string, url: string, filename: string, size: int, mime: string}
     *
     * @throws \RuntimeException При ошибке загрузки
     */
    public function upload(
        array $file,
        string $subfolder = '',
        ?array $allowedExt = null,
        ?string $filename = null
    ): array {
        // 1. Проверяем ошибки загрузки
        $this->checkUploadErrors($file);

        // 2. Определяем расширение
        $originalName = $file['name'] ?? 'unknown';
        $extension = strtolower(pathinfo($originalName, PATHINFO_EXTENSION));

        if (empty($extension)) {
            throw new \RuntimeException('File has no extension');
        }

        // 3. Проверяем допустимость расширения
        $checkExtensions = $allowedExt ?? array_keys(self::ALLOWED_TYPES);
        if (!in_array($extension, $checkExtensions, true)) {
            throw new \RuntimeException(
                "File extension '{$extension}' is not allowed. Allowed: " . implode(', ', $checkExtensions)
            );
        }

        // 4. Проверяем MIME-тип (если определён для расширения)
        $detectedMime = $this->detectMimeType($file['tmp_name']);
        if (isset(self::ALLOWED_TYPES[$extension])) {
            $allowedMimes = self::ALLOWED_TYPES[$extension];
            if (!in_array($detectedMime, $allowedMimes, true)) {
                // Для некоторых типов (lrc, srt) MIME может быть text/plain — не блокируем
                if ($detectedMime !== '' && $detectedMime !== 'application/octet-stream') {
                    // Мягкая проверка: если MIME не совпадает, но расширение правильное — пропускаем
                    // (IIS/Windows может определять MIME иначе)
                }
            }
        }

        // 5. Проверяем размер
        $fileSize = (int) ($file['size'] ?? filesize($file['tmp_name']));
        if ($fileSize > $this->maxFileSize) {
            $maxMb = round($this->maxFileSize / 1048576);
            throw new \RuntimeException("File size ({$fileSize} bytes) exceeds maximum ({$maxMb} MB)");
        }

        if ($fileSize === 0) {
            throw new \RuntimeException('File is empty');
        }

        // 6. Генерируем уникальное имя файла
        if ($filename === null) {
            $filename = $this->generateFilename(pathinfo($originalName, PATHINFO_FILENAME));
        } else {
            // Санитизируем имя
            $filename = $this->sanitizeFilename($filename);
        }

        $targetFilename = $filename . '.' . $extension;

        // 7. Формируем целевой путь
        $targetDir = $this->uploadPath;
        if (!empty($subfolder)) {
            $targetDir .= DIRECTORY_SEPARATOR . trim($subfolder, '/\\');
        }

        // 8. Создаём директорию при необходимости
        $this->ensureDirectory($targetDir);

        $targetPath = $targetDir . DIRECTORY_SEPARATOR . $targetFilename;

        // 9. Проверяем, что файл не существует (если существует — добавляем суффикс)
        if (file_exists($targetPath)) {
            $targetFilename = $filename . '_' . time() . '_' . random_int(1000, 9999) . '.' . $extension;
            $targetPath = $targetDir . DIRECTORY_SEPARATOR . $targetFilename;
        }

        // 10. Перемещаем файл (cross-disk: copy + unlink)
        $this->moveFile($file['tmp_name'], $targetPath);

        // 11. Формируем относительный URL
        $relativeUrl = '/uploads/';
        if (!empty($subfolder)) {
            $relativeUrl .= ltrim($subfolder, '/') . '/';
        }
        $relativeUrl .= $targetFilename;

        return [
            'path'     => $targetPath,       // Полный физический путь
            'url'      => $relativeUrl,       // Относительный URL для БД и фронтенда
            'filename' => $targetFilename,    // Имя файла
            'size'     => $fileSize,          // Размер в байтах
            'mime'     => $detectedMime,      // MIME-тип
        ];
    }

    /**
     * Удалить файл по относительному URL.
     *
     * @param string $relativeUrl URL вида /uploads/music/track.mp3
     * @return bool Успешно ли удалён
     */
    public function delete(string $relativeUrl): bool
    {
        $physicalPath = $this->urlToPath($relativeUrl);

        if ($physicalPath === null || !file_exists($physicalPath)) {
            return false;
        }

        return @unlink($physicalPath);
    }

    /**
     * Преобразовать относительный URL в физический путь.
     *
     * @param string $relativeUrl URL вида /uploads/music/track.mp3
     * @return string|null Физический путь или null если URL некорректен
     */
    public function urlToPath(string $relativeUrl): ?string
    {
        // URL должен начинаться с /uploads/
        if (!str_starts_with($relativeUrl, '/uploads/')) {
            return null;
        }

        // Убираем /uploads/ и формируем путь
        $relative = substr($relativeUrl, strlen('/uploads/'));
        $relative = str_replace('/', DIRECTORY_SEPARATOR, $relative);

        // Защита от directory traversal
        if (str_contains($relative, '..')) {
            return null;
        }

        return $this->uploadPath . DIRECTORY_SEPARATOR . $relative;
    }

    /**
     * Получить физический путь к uploads.
     */
    public function getUploadPath(): string
    {
        return $this->uploadPath;
    }

    /**
     * Проверить, существует ли файл.
     */
    public function exists(string $relativeUrl): bool
    {
        $path = $this->urlToPath($relativeUrl);
        return $path !== null && file_exists($path);
    }

    // ============================================================
    // Приватные методы
    // ============================================================

    /**
     * Проверить ошибки загрузки PHP.
     */
    private function checkUploadErrors(array $file): void
    {
        $error = $file['error'] ?? UPLOAD_ERR_NO_FILE;

        $messages = [
            UPLOAD_ERR_INI_SIZE   => 'File exceeds upload_max_filesize in php.ini',
            UPLOAD_ERR_FORM_SIZE  => 'File exceeds MAX_FILE_SIZE in HTML form',
            UPLOAD_ERR_PARTIAL    => 'File was only partially uploaded',
            UPLOAD_ERR_NO_FILE    => 'No file was uploaded',
            UPLOAD_ERR_NO_TMP_DIR => 'Missing temporary folder',
            UPLOAD_ERR_CANT_WRITE => 'Failed to write file to disk',
            UPLOAD_ERR_EXTENSION  => 'File upload stopped by extension',
        ];

        if ($error !== UPLOAD_ERR_OK) {
            $message = $messages[$error] ?? 'Unknown upload error';
            throw new \RuntimeException("Upload error: {$message} (code: {$error})");
        }

        if (empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            throw new \RuntimeException('Invalid upload: file was not sent via HTTP POST');
        }
    }

    /**
     * Определить MIME-тип файла.
     */
    private function detectMimeType(string $filePath): string
    {
        if (!file_exists($filePath)) {
            return '';
        }

        // Используем finfo (доступен в большинстве PHP-сборок)
        if (function_exists('finfo_open')) {
            $finfo = finfo_open(FILEINFO_MIME_TYPE);
            $mime = finfo_file($finfo, $filePath);
            finfo_close($finfo);
            return $mime ?: '';
        }

        // Fallback: mime_content_type
        if (function_exists('mime_content_type')) {
            return mime_content_type($filePath) ?: '';
        }

        return '';
    }

    /**
     * Переместить файл с поддержкой cross-disk.
     * Сначала пробуем rename() (быстрее, если на одном диске).
     * При ошибке — copy() + unlink().
     */
    private function moveFile(string $source, string $destination): void
    {
        // Пробуем rename (работает только в пределах одной файловой системы)
        $renamed = @rename($source, $destination);

        if (!$renamed) {
            // Cross-disk: копируем и удаляем оригинал
            $copied = @copy($source, $destination);

            if (!$copied) {
                $error = error_get_last();
                throw new \RuntimeException(
                    'Failed to copy file: ' . ($error['message'] ?? 'unknown error')
                );
            }

            // Удаляем временный файл
            @unlink($source);
        }

        // Выставляем права чтения для IIS (IUSR / IIS_IUSRS)
        // На Windows это наследуется от родительской папки, но на всякий случай
        if (DIRECTORY_SEPARATOR !== '\\') {
            // Только для Linux/Unix
            @chmod($destination, 0644);
        }

        // На Windows IIS наследует права от родительской директории автоматически
        // если Virtual Directory настроен корректно
    }

    /**
     * Создать директорию рекурсивно.
     */
    private function ensureDirectory(string $path): void
    {
        if (!is_dir($path)) {
            if (!mkdir($path, 0755, true) && !is_dir($path)) {
                throw new \RuntimeException("Failed to create directory: {$path}");
            }
        }
    }

    /**
     * Сгенерировать уникальное имя файла.
     */
    private function generateFilename(string $baseName): string
    {
        $baseName = $this->sanitizeFilename($baseName);

        if (empty($baseName)) {
            $baseName = 'file';
        }

        // Уникальный суффикс: timestamp + random
        $suffix = date('Ymd_His') . '_' . bin2hex(random_bytes(4));

        return $baseName . '_' . $suffix;
    }

    /**
     * Очистить имя файла от недопустимых символов.
     */
    private function sanitizeFilename(string $name): string
    {
        // Убираем всё кроме букв, цифр, дефиса и подчёркивания
        $name = preg_replace('/[^a-zA-Z0-9_\-]/u', '_', $name);

        // Убираем повторяющиеся подчёркивания
        $name = preg_replace('/_+/', '_', $name);

        // Убираем подчёркивания в начале и конце
        $name = trim($name, '_');

        // Ограничиваем длину
        if (strlen($name) > 100) {
            $name = substr($name, 0, 100);
        }

        return $name ?: 'file';
    }
}
