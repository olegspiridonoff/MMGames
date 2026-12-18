<?php
/**
 * UsersController — Управление учётными записями ведущих (только для администратора).
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;

class UsersController
{
    private function ensureAdmin(Request $request): bool
    {
        $auth = $request->getAttribute('auth_user') ?? [];
        if (($auth['role'] ?? '') !== 'admin') {
            Response::error('Доступ разрешён только администратору', 403);
            return false;
        }
        return true;
    }

    /**
     * GET /api/v1/users
     */
    public function index(Request $request): void
    {
        if (!$this->ensureAdmin($request)) {
            return;
        }

        $db = Database::getInstance();
        $users = $db->fetchAll(
            'SELECT id, login, email, display_name, role, is_active, reset_token, reset_expires_at, created_at 
             FROM users ORDER BY id DESC'
        );
        Response::success($users);
    }

    /**
     * POST /api/v1/users
     */
    public function store(Request $request): void
    {
        if (!$this->ensureAdmin($request)) {
            return;
        }

        $login = trim((string) $request->input('login', ''));
        $email = trim((string) $request->input('email', ''));
        $displayName = trim((string) $request->input('display_name', ''));
        $password = (string) $request->input('password', '');
        $role = $request->input('role') === 'admin' ? 'admin' : 'host';

        if ($login === '' || $email === '' || $displayName === '' || strlen($password) < 6) {
            Response::error('Заполните логин, e-mail, имя и пароль (минимум 6 символов)', 422);
            return;
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            Response::error('Некорректный формат e-mail', 422);
            return;
        }

        $db = Database::getInstance();
        $exists = $db->fetch(
            'SELECT id FROM users WHERE login = :login OR email = :email',
            [':login' => $login, ':email' => $email]
        );
        if ($exists) {
            Response::error('Пользователь с таким логином или e-mail уже существует', 422);
            return;
        }

        $id = $db->insert(
            'INSERT INTO users (login, email, display_name, password_hash, role, is_active) 
             VALUES (:login, :email, :name, :hash, :role, 1)',
            [
                ':login' => $login,
                ':email' => $email,
                ':name'  => $displayName,
                ':hash'  => password_hash($password, PASSWORD_DEFAULT),
                ':role'  => $role,
            ]
        );

        $created = $db->fetch(
            'SELECT id, login, email, display_name, role, is_active, created_at FROM users WHERE id = :id',
            [':id' => $id]
        );
        Response::created($created);
    }

    /**
     * PUT /api/v1/users/{id}
     */
    public function update(Request $request, int|string $id): void
    {
        if (!$this->ensureAdmin($request)) {
            return;
        }

        $id = (int) $id;
        $db = Database::getInstance();
        $user = $db->fetch('SELECT * FROM users WHERE id = :id', [':id' => $id]);
        if (!$user) {
            Response::notFound('Пользователь не найден');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        if ($request->input('display_name') !== null) {
            $updates[] = 'display_name = :name';
            $params[':name'] = trim((string) $request->input('display_name'));
        }
        if ($request->input('email') !== null) {
            $email = trim((string) $request->input('email'));
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                Response::error('Некорректный e-mail', 422);
                return;
            }
            $updates[] = 'email = :email';
            $params[':email'] = $email;
        }
        if ($request->input('is_active') !== null) {
            $updates[] = 'is_active = :active';
            $params[':active'] = ((int) $request->input('is_active')) ? 1 : 0;
        }
        if ($request->input('password') !== null && (string) $request->input('password') !== '') {
            $pwd = (string) $request->input('password');
            if (strlen($pwd) < 6) {
                Response::error('Новый пароль должен быть не короче 6 символов', 422);
                return;
            }
            $updates[] = 'password_hash = :hash';
            $params[':hash'] = password_hash($pwd, PASSWORD_DEFAULT);
        }

        if (!empty($updates)) {
            $db->execute('UPDATE users SET ' . implode(', ', $updates) . ' WHERE id = :id', $params);
        }

        $updated = $db->fetch(
            'SELECT id, login, email, display_name, role, is_active, created_at FROM users WHERE id = :id',
            [':id' => $id]
        );
        Response::success($updated);
    }

    /**
     * POST /api/v1/users/{id}/reset-link
     * Сгенерировать прямую ссылку сброса пароля для передачи ведущему.
     */
    public function generateResetLink(Request $request, int|string $id): void
    {
        if (!$this->ensureAdmin($request)) {
            return;
        }

        $id = (int) $id;
        $db = Database::getInstance();
        $user = $db->fetch('SELECT id FROM users WHERE id = :id', [':id' => $id]);
        if (!$user) {
            Response::notFound('Пользователь не найден');
            return;
        }

        $resetToken = bin2hex(random_bytes(24));
        $expiresAt = date('Y-m-d H:i:s', time() + 86400);
        $db->execute(
            'UPDATE users SET reset_token = :token, reset_expires_at = :exp WHERE id = :id',
            [':token' => $resetToken, ':exp' => $expiresAt, ':id' => $id]
        );

        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $host = $_SERVER['HTTP_HOST'] ?? 'localhost:8083';
        $resetUrl = "{$scheme}://{$host}/admin/login?reset_token={$resetToken}";

        Response::success(['reset_url' => $resetUrl]);
    }

    /**
     * DELETE /api/v1/users/{id}
     */
    public function destroy(Request $request, int|string $id): void
    {
        if (!$this->ensureAdmin($request)) {
            return;
        }

        $db = Database::getInstance();
        $db->execute('DELETE FROM users WHERE id = :id', [':id' => (int) $id]);
        Response::noContent();
    }
}
