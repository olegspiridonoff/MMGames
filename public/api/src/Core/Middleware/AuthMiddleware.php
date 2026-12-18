<?php
/**
 * AuthMiddleware — Проверка Bearer-токена для защищённых маршрутов.
 *
 * Токен формируется как: base64(payload).hmac_signature
 * Payload: {role, exp, iat}
 */

declare(strict_types=1);

namespace App\Core\Middleware;

use App\Core\Request;
use App\Core\Response;

class AuthMiddleware
{
    /**
     * Проверить токен авторизации.
     * Возвращает true если токен валиден, иначе отправляет 401 и возвращает false.
     */
    public function handle(Request $request): bool
    {
        $token = $request->bearerToken();

        if ($token === null) {
            Response::unauthorized('Bearer token is required');
            return false;
        }

        $payload = $this->validateToken($token);

        if ($payload === null) {
            Response::unauthorized('Invalid or expired token');
            return false;
        }

        // Сохраняем информацию о пользователе в request
        $request->setAttribute('auth_user', $payload);

        return true;
    }

    /**
     * Валидировать токен и вернуть payload.
     *
     * @return array|null Payload или null если токен невалиден
     */
    public static function validateToken(string $token): ?array
    {
        $parts = explode('.', $token);

        if (count($parts) !== 2) {
            return null;
        }

        [$payloadBase64, $signature] = $parts;

        // Проверяем подпись
        $secret = self::getSecret();
        $expectedSignature = hash_hmac('sha256', $payloadBase64, $secret);

        if (!hash_equals($expectedSignature, $signature)) {
            return null;
        }

        // Декодируем payload
        $payload = json_decode(base64_decode($payloadBase64), true);

        if (!$payload || !is_array($payload)) {
            return null;
        }

        // Проверяем срок действия
        if (($payload['exp'] ?? 0) < time()) {
            return null;
        }

        return $payload;
    }

    /**
     * Сгенерировать токен для администратора.
     */
    public static function generateAdminToken(): string
    {
        $ttl = (int) (getenv('AUTH_TOKEN_TTL') ?: 86400);

        $payload = [
            'role' => 'admin',
            'exp'  => time() + $ttl,
            'iat'  => time(),
        ];

        return self::signPayload($payload);
    }

    /**
     * Сгенерировать токен для ведущего (host).
     */
    public static function generateHostToken(int $userId, string $login, string $displayName): string
    {
        $ttl = (int) (getenv('AUTH_TOKEN_TTL') ?: 86400);

        $payload = [
            'role'         => 'host',
            'user_id'      => $userId,
            'login'        => $login,
            'display_name' => $displayName,
            'exp'          => time() + $ttl,
            'iat'          => time(),
        ];

        return self::signPayload($payload);
    }


    /**
     * Сгенерировать токен для жюри (с привязкой к сессии).
     */
    public static function generateJuryToken(int $voiceSessionId): string
    {
        $ttl = (int) (getenv('AUTH_TOKEN_TTL') ?: 86400);

        $payload = [
            'role'             => 'jury',
            'voice_session_id' => $voiceSessionId,
            'exp'              => time() + $ttl,
            'iat'              => time(),
        ];

        return self::signPayload($payload);
    }

    /**
     * Подписать payload и вернуть токен.
     */
    private static function signPayload(array $payload): string
    {
        $payloadJson = json_encode($payload);
        $payloadBase64 = base64_encode($payloadJson);
        $signature = hash_hmac('sha256', $payloadBase64, self::getSecret());

        return $payloadBase64 . '.' . $signature;
    }

    /**
     * Получить секретный ключ.
     */
    private static function getSecret(): string
    {
        $secret = getenv('AUTH_TOKEN_SECRET') ?: '';

        if (empty($secret) || $secret === 'change_this_to_random_64_char_string') {
            throw new \RuntimeException(
                'AUTH_TOKEN_SECRET is not configured or using default value. ' .
                'Set a secure random string in .env'
            );
        }

        return $secret;
    }
}
