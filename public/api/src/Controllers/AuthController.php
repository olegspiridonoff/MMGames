<?php
/**
 * AuthController — Авторизация администратора и жюри.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;
use App\Core\Middleware\AuthMiddleware;

class AuthController
{
    /**
     * POST /api/v1/auth/login
     * Вход в админ-панель по паролю.
     */
    public function login(Request $request): void
    {
        $password = (string) $request->input('password', '');

        if (empty($password)) {
            Response::error('Password is required', 400);
            return;
        }

        $adminPassword = getenv('APP_ADMIN_PASSWORD');

        if (empty($adminPassword)) {
            Response::error('Admin password is not configured on the server', 500);
            return;
        }

        // Безопасное сравнение (timing-safe)
        if (!hash_equals($adminPassword, $password)) {
            Response::error('Invalid password', 401);
            return;
        }

        // Генерируем токен
        $token = AuthMiddleware::generateAdminToken();
        $ttl = (int) (getenv('AUTH_TOKEN_TTL') ?: 86400);

        Response::success([
            'token'      => $token,
            'role'       => 'admin',
            'expires_at' => date('c', time() + $ttl),
            'ttl'        => $ttl,
        ]);
    }

    /**
     * POST /api/v1/auth/logout
     * Выход (на клиенте удаляем токен, на сервере ничего не делаем — токен не хранится).
     */
    public function logout(Request $request): void
    {
        Response::noContent();
    }

    /**
     * GET /api/v1/auth/check
     * Проверка валидности текущего токена.
     */
    public function check(Request $request): void
    {
        $token = $request->bearerToken();

        if ($token === null) {
            Response::success(['valid' => false]);
            return;
        }

        $payload = AuthMiddleware::validateToken($token);

        if ($payload === null) {
            Response::success(['valid' => false]);
            return;
        }

        Response::success([
            'valid' => true,
            'role'  => $payload['role'] ?? 'unknown',
            'exp'   => $payload['exp'] ?? 0,
        ]);
    }

    /**
     * POST /api/v1/auth/jury
     * Авторизация жюри по PIN-коду.
     */
    public function juryAuth(Request $request): void
    {
        $sessionId = (int) $request->input('session_id', 0);
        $pin = (string) $request->input('pin', '');

        if ($sessionId <= 0) {
            Response::error('session_id is required', 400);
            return;
        }

        if (empty($pin) || strlen($pin) !== 4 || !ctype_digit($pin)) {
            Response::error('PIN must be exactly 4 digits', 400);
            return;
        }

        $db = Database::getInstance();

        $session = $db->fetch(
            'SELECT id, jury_pin FROM voice_sessions WHERE id = :id',
            [':id' => $sessionId]
        );

        if (!$session) {
            Response::notFound('Voice session not found');
            return;
        }

        if (empty($session['jury_pin'])) {
            Response::error('Jury PIN is not configured for this session', 403);
            return;
        }

        if (!hash_equals($session['jury_pin'], $pin)) {
            Response::error('Invalid PIN', 401);
            return;
        }

        // Генерируем токен жюри с привязкой к сессии
        $token = AuthMiddleware::generateJuryToken($sessionId);
        $ttl = (int) (getenv('AUTH_TOKEN_TTL') ?: 86400);

        Response::success([
            'token'      => $token,
            'role'       => 'jury',
            'session_id' => $sessionId,
            'expires_at' => date('c', time() + $ttl),
            'ttl'        => $ttl,
        ]);
    }
}
