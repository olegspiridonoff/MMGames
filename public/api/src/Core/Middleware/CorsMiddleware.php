<?php
/**
 * CorsMiddleware — Обработка CORS-заголовков.
 * Позволяет запросы с любых источников (для локальной сети).
 */

declare(strict_types=1);

namespace App\Core\Middleware;

use App\Core\Request;
use App\Core\Response;

class CorsMiddleware
{
    /**
     * Обработать запрос — добавить CORS-заголовки.
     * Возвращает false, если это preflight OPTIONS-запрос (нужно ответить сразу).
     */
    public function handle(Request $request): bool
    {
        // Разрешаем запросы с любых источников (локальная сеть)
        header('Access-Control-Allow-Origin: *');
        header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');
        header('Access-Control-Max-Age: 86400');
        
        // Preflight OPTIONS-запрос — отвечаем сразу
        if ($request->getMethod() === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
        
        return true;
    }
}
