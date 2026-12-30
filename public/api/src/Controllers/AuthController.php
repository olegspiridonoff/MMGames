<?php
/**
 * AuthController — Авторизация администратора, ведущих (hosts) и жюри.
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
     * Вход администратора (по мастер-паролю) или ведущего (по login/email + password).
     */
    public function login(Request $request): void
    {
        $loginInput = trim((string) $request->input('login', ''));
        $password = (string) $request->input('password', '');

        if ($password === '') {
            Response::error('Введите пароль', 400);
            return;
        }

        $ttl = (int) (getenv('AUTH_TOKEN_TTL') ?: 86400);

        // 1. Вход главного администратора по мастер-паролю из .env (если логин пустой или 'admin')
        if ($loginInput === '' || strtolower($loginInput) === 'admin') {
            $adminPassword = getenv('APP_ADMIN_PASSWORD');
            if (!empty($adminPassword) && hash_equals($adminPassword, $password)) {
                $token = AuthMiddleware::generateAdminToken();
                Response::success([
                    'token'        => $token,
                    'role'         => 'admin',
                    'user_id'      => 0,
                    'login'        => 'admin',
                    'display_name' => 'Администратор',
                    'expires_at'   => date('c', time() + $ttl),
                    'ttl'          => $ttl,
                ]);
                return;
            }
            if ($loginInput === '') {
                usleep(500000);
                Response::error('Неверный пароль администратора', 401);
                return;
            }
        }

        // 2. Поиск учётной записи в таблице users (по login или email)
        $db = Database::getInstance();
        $user = $db->fetch(
            'SELECT * FROM users WHERE login = :login OR email = :email LIMIT 1',
            [':login' => $loginInput, ':email' => $loginInput]
        );

        if (!$user || !password_verify($password, (string) $user['password_hash'])) {
            usleep(500000);
            Response::error('Неверный логин/e-mail или пароль', 401);
            return;
        }

        if ((int) $user['is_active'] !== 1) {
            Response::error('Учётная запись заблокирована администратором', 403);
            return;
        }

        $userId = (int) $user['id'];
        $role = $user['role'] === 'admin' ? 'admin' : 'host';
        $token = $role === 'admin'
            ? AuthMiddleware::generateAdminToken()
            : AuthMiddleware::generateHostToken($userId, (string) $user['login'], (string) $user['display_name']);

        Response::success([
            'token'        => $token,
            'role'         => $role,
            'user_id'      => $userId,
            'login'        => $user['login'],
            'display_name' => $user['display_name'],
            'expires_at'   => date('c', time() + $ttl),
            'ttl'          => $ttl,
        ]);
    }

    /**
     * POST /api/v1/auth/logout
     */
    public function logout(Request $request): void
    {
        Response::noContent();
    }

    /**
     * GET /api/v1/auth/check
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
            'valid'        => true,
            'role'         => $payload['role'] ?? 'unknown',
            'user_id'      => $payload['user_id'] ?? 0,
            'login'        => $payload['login'] ?? 'admin',
            'display_name' => $payload['display_name'] ?? 'Администратор',
            'exp'          => $payload['exp'] ?? 0,
        ]);
    }
    /**
     * POST /api/v1/auth/forgot-password
     * Запрос сброса пароля по e-mail.
     */
    public function forgotPassword(Request $request): void
    {
        $email = trim((string) $request->input('email', ''));
        if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            Response::error('Укажите корректный e-mail', 422);
            return;
        }

        $db = Database::getInstance();
        $user = $db->fetch('SELECT id, email, display_name, is_active FROM users WHERE email = :email', [':email' => $email]);

        if (!$user || (int) $user['is_active'] !== 1) {
            // Не раскрываем наличие e-mail в базе
            Response::success([
                'message' => 'Если указанный e-mail зарегистрирован, инструкция по сбросу пароля отправлена.',
            ]);
            return;
        }

        $resetToken = bin2hex(random_bytes(24));
        $expiresAt = date('Y-m-d H:i:s', time() + 3600);

        $db->execute(
            'UPDATE users SET reset_token = :token, reset_expires_at = :exp WHERE id = :id',
            [':token' => $resetToken, ':exp' => $expiresAt, ':id' => $user['id']]
        );

        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $host = $_SERVER['HTTP_HOST'] ?? 'localhost:8083';
        $resetUrl = "{$scheme}://{$host}/admin/login?reset_token={$resetToken}";

        $subject = '=?UTF-8?B?' . base64_encode('Сброс пароля — Музыкальные и Киноигры') . '?=';
        $body = "Здравствуйте, {$user['display_name']}!\r\n\r\n"
              . "Для установки нового пароля перейдите по ссылке (действительна 1 час):\r\n{$resetUrl}\r\n";
        $headers = "Content-Type: text/plain; charset=UTF-8\r\nFrom: no-reply@{$host}\r\n";

        $mailSent = @mail($user['email'], $subject, $body, $headers);

        Response::success([
            'message'   => $mailSent
                ? 'Ссылка для сброса пароля отправлена на ваш e-mail.'
                : 'Код сброса сформирован. Если письмо не пришло (на сервере не настроен SMTP), запросите ссылку сброса у администратора.',
            'mail_sent' => $mailSent,
        ]);
    }

    /**
     * POST /api/v1/auth/reset-password
     * Установка нового пароля по токену сброса.
     */
    public function resetPassword(Request $request): void
    {
        $token = trim((string) $request->input('token', ''));
        $newPassword = (string) $request->input('password', '');

        if ($token === '' || strlen($newPassword) < 6) {
            Response::error('Укажите корректный токен и новый пароль (минимум 6 символов)', 422);
            return;
        }

        $db = Database::getInstance();
        $user = $db->fetch(
            'SELECT id FROM users WHERE reset_token = :token AND reset_expires_at > NOW() AND is_active = 1',
            [':token' => $token]
        );

        if (!$user) {
            Response::error('Ссылка для сброса пароля недействительна или устарела', 400);
            return;
        }

        $hash = password_hash($newPassword, PASSWORD_DEFAULT);
        $db->execute(
            'UPDATE users SET password_hash = :hash, reset_token = NULL, reset_expires_at = NULL WHERE id = :id',
            [':hash' => $hash, ':id' => $user['id']]
        );

        Response::success(['message' => 'Пароль успешно изменён. Теперь вы можете войти.']);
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
            'SELECT id, status, jury_pin FROM voice_sessions WHERE id = :id',
            [':id' => $sessionId]
        );

        if (!$session) {
            Response::notFound('Voice session not found');
            return;
        }

        // waiting/active — алиасы для enum('draft','ready','in_progress','finished')
        $status = (string) ($session['status'] ?? '');
        if (!in_array($status, ['ready', 'in_progress', 'waiting', 'active'], true)) {
            Response::error('Жюри может войти только в активную сессию', 403);
            return;
        }

        if (empty($session['jury_pin'])) {
            Response::error('Jury PIN is not configured for this session', 403);
            return;
        }

        if (!hash_equals($session['jury_pin'], $pin)) {
            usleep(500000);
            Response::error('Invalid PIN', 401);
            return;
        }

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
