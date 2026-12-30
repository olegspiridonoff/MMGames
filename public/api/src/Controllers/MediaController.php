<?php
/**
 * MediaController — Управление медиафайлами (дефолтные, удаление).
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\FileUploader;

class MediaController
{
    /**
     * GET /api/v1/media/default-video
     * Получить путь к дефолтному видео.
     */
    public function defaultVideo(Request $request): void
    {
        Response::success([
            'path' => getenv('DEFAULT_VIDEO_URL') ?: '/uploads/default/default_video.mp4',
        ]);
    }

    /**
     * GET /api/v1/media/default-bg
     * Получить путь к дефолтному фону.
     */
    public function defaultBg(Request $request): void
    {
        Response::success([
            'path' => getenv('DEFAULT_BG_URL') ?: '/uploads/default/default_bg.jpg',
        ]);
    }

    /**
     * DELETE /api/v1/media/{type}/{filename}
     * Удалить медиафайл.
     */
    public function delete(Request $request, string $type, string $filename): void
    {
        $auth = $request->getAttribute('auth_user') ?? [];
        if (($auth['role'] ?? '') !== 'admin') {
            Response::error('Доступ разрешён только администратору', 403);
            return;
        }

        // Валидация типа (защита от directory traversal)
        // Используем midi-full и midi-cuts вместо midi/full и midi/cuts,
        // чтобы роут /api/v1/media/{type}/{filename} корректно разбирал сегменты URL
        $allowedTypes = ['music', 'video', 'midi-full', 'midi-cuts', 'subtitles', 'screenshots', 'recordings', 'default', 'exports'];
        if (!in_array($type, $allowedTypes, true)) {
            Response::error('Invalid media type', 400);
            return;
        }

        // Преобразуем midi-full -> midi/full, midi-cuts -> midi/cuts для физического пути
        $physicalType = str_replace(['midi-full', 'midi-cuts'], ['midi/full', 'midi/cuts'], $type);

        // Защита от directory traversal в filename
        if (str_contains($filename, '/') || str_contains($filename, '\\') || str_contains($filename, '..')) {
            Response::error('Invalid filename', 400);
            return;
        }

        $relativeUrl = "/uploads/{$physicalType}/{$filename}";

        $uploader = new FileUploader();
        $deleted = $uploader->delete($relativeUrl);

        if (!$deleted) {
            Response::notFound('File not found');
            return;
        }

        Response::noContent();
    }
}
