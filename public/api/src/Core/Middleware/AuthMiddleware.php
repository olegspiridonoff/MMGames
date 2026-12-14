<?php
/**
 * AuthMiddleware — Проверка Bearer-токена для защищённых маршрутов.
 */

declare(strict_types=1);

namespace App\Core\Middleware;

use App\Core\Request;
use App\Core\Response;

class AuthMiddleware
{
    /**
     * Проверить токен авторизации.
     * Возвращает false, если токен невалиден (ответ уже отправлен).
     */
    public function handle(Request $request): bool
    {
        $token = $request->bearerToken();
        
        if ($token === null) {
            Response::unauthorized('Bearer token is required');
            return false; // недостижимо, но для ясности
        }
        
        // Разбираем токен: base64(payload).signature
        $parts = explode('.', $token);
        
        if (count($parts) !== 2) {
            Response::unauthorized('Invalid token format');
            return false;
        }
        
        [$payloadBase64, $signature] = $parts;
        
        // Проверяем подпись
        $secret = getenv('AUTH_TOKEN_SECRET') ?: 'default_secret_change_me';
        $expectedSignature = hash_hmac('sha256', $payloadBase64, $secret);
        
        if (!hash_equals($expectedSignature, $signature)) {
            Response::unauthorized('Invalid token signature');
            return false;
        }
        
        // Декодируем payload
        $payload = json_decode(base64_decode($payloadBase64), true);
        
        if (!$payload) {
            Response::unauthorized('Invalid token payload');
            return false;
        }
        
        // Проверяем срок действия
        if (($payload['exp'] ?? 0) < time()) {
            Response::unauthorized('Token has expired');
            return false;
        }
        
        // Токен валиден — сохраняем информацию в request
        // (в реальном приложении можно использовать DI-контейнер)
        $request->setAttribute('auth_user', $payload);
        
        return true;
    }
}
