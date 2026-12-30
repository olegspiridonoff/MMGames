<?php
/**
 * SettingsController — Управление настройками приложения.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;
use App\Core\Middleware\AuthMiddleware;

class SettingsController
{
    /** Слова в ключах настроек, которые нельзя отдавать не-администраторам. */
    private const SECRET_KEY_WORDS = ['token', 'secret', 'password', 'gpu_worker'];

    /** GET /api/v1/settings — публичный маршрут, поэтому роль проверяем по токену сами. */
    private function isAdmin(Request $request): bool
    {
        $auth = $request->getAttribute('auth_user') ?? [];
        if (($auth['role'] ?? '') === 'admin') {
            return true;
        }

        $token = $request->bearerToken();
        if ($token === null) {
            return false;
        }

        try {
            $payload = AuthMiddleware::validateToken($token);
        } catch (\Throwable $e) {
            return false;
        }

        return ($payload['role'] ?? '') === 'admin';
    }

    private function isSecretKey(string $key): bool
    {
        $key = strtolower($key);
        foreach (self::SECRET_KEY_WORDS as $word) {
            if (str_contains($key, $word)) {
                return true;
            }
        }
        return false;
    }

    /**
     * GET /api/v1/settings
     * Получить настройки: администратору — все, остальным — только безопасные UI-ключи.
     */
    public function index(Request $request): void
    {
        $db = Database::getInstance();

        $settings = $db->fetchAll('SELECT setting_key, setting_value, setting_type FROM settings ORDER BY setting_key');

        $isAdmin = $this->isAdmin($request);

        $result = [];
        foreach ($settings as $row) {
            if (!$isAdmin && $this->isSecretKey((string) $row['setting_key'])) {
                continue;
            }

            $value = $row['setting_value'];
            $result[$row['setting_key']] = match ($row['setting_type']) {
                'number'  => is_numeric($value) ? (str_contains($value, '.') ? (float) $value : (int) $value) : $value,
                'boolean' => filter_var($value, FILTER_VALIDATE_BOOLEAN),
                'json'    => json_decode($value, true) ?? $value,
                default   => $value,
            };
        }

        Response::success($result);
    }

    /**
     * PUT /api/v1/settings
     * Обновить настройки.
     */
    public function update(Request $request): void
    {
        $auth = $request->getAttribute('auth_user') ?? [];
        if (($auth['role'] ?? '') !== 'admin') {
            Response::error('Доступ разрешён только администратору', 403);
            return;
        }

        $db = Database::getInstance();

        $data = $request->input();

        if (!is_array($data) || empty($data)) {
            Response::error('No settings provided', 400);
            return;
        }

        $updated = [];
        foreach ($data as $key => $value) {
            // Проверяем, существует ли настройка
            $exists = $db->fetch('SELECT setting_key FROM settings WHERE setting_key = :key', [':key' => $key]);

            if ($exists) {
                $db->execute(
                    'UPDATE settings SET setting_value = :value WHERE setting_key = :key',
                    [':value' => (string) $value, ':key' => $key]
                );
            } else {
                // Создаём новую настройку
                $db->insert(
                    'INSERT INTO settings (setting_key, setting_value, setting_type) VALUES (:key, :value, :type)',
                    [
                        ':key'   => $key,
                        ':value' => (string) $value,
                        ':type'  => is_bool($value) ? 'boolean' : (is_numeric($value) ? 'number' : 'string'),
                    ]
                );
            }
            $updated[] = $key;
        }

        Response::success(['updated' => $updated]);
    }
}
