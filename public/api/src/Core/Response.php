<?php
/**
 * Response — Формирование HTTP-ответов в формате JSON.
 * Устанавливает заголовки, коды ответов и выводит JSON.
 */

declare(strict_types=1);

namespace App\Core;

class Response
{
    /**
     * Отправить JSON-ответ и завершить выполнение.
     *
     * @param array $data    Данные для ответа
     * @param int   $code    HTTP-код ответа
     * @param array $extra   Дополнительные заголовки
     */
    public static function json(array $data, int $code = 200, array $extra = []): never
    {
        http_response_code($code);
        
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-cache, no-store, must-revalidate');
        header('X-Content-Type-Options: nosniff');
        
        // Дополнительные заголовки
        foreach ($extra as $name => $value) {
            header("$name: $value");
        }
        
        echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        exit;
    }
    
    /**
     * Успешный ответ с данными.
     */
    public static function success(mixed $data = null, int $code = 200, ?array $meta = null): never
    {
        $response = [
            'success' => true,
            'data'    => $data,
        ];
        
        if ($meta !== null) {
            $response['meta'] = $meta;
        }
        
        self::json($response, $code);
    }
    
    /**
     * Успешный ответ с пагинацией.
     */
    public static function paginated(array $items, int $page, int $perPage, int $total): never
    {
        self::json([
            'success' => true,
            'data'    => $items,
            'meta'    => [
                'page'     => $page,
                'per_page' => $perPage,
                'total'    => $total,
                'pages'    => (int) ceil($total / $perPage),
            ],
        ]);
    }
    
    /**
     * Ответ «Создано» (201).
     */
    public static function created(mixed $data): never
    {
        self::success($data, 201);
    }
    
    /**
     * Ответ «Нет контента» (204).
     */
    public static function noContent(): never
    {
        http_response_code(204);
        exit;
    }
    
    /**
     * Ответ с ошибкой.
     */
    public static function error(string $message, int $code = 400, mixed $details = null): never
    {
        $response = [
            'success' => false,
            'data'    => null,
            'errors'  => $message,
        ];
        
        if ($details !== null) {
            $response['details'] = $details;
        }
        
        self::json($response, $code);
    }
    
    /**
     * Ошибка валидации (422).
     */
    public static function validationError(array $errors): never
    {
        self::json([
            'success' => false,
            'data'    => null,
            'errors'  => 'Validation failed',
            'details' => $errors,
        ], 422);
    }
    
    /**
     * Ошибка «Не авторизован» (401).
     */
    public static function unauthorized(string $message = 'Unauthorized'): never
    {
        self::error($message, 401);
    }
    
    /**
     * Ошибка «Запрещено» (403).
     */
    public static function forbidden(string $message = 'Forbidden'): never
    {
        self::error($message, 403);
    }
    
    /**
     * Ошибка «Не найдено» (404).
     */
    public static function notFound(string $message = 'Resource not found'): never
    {
        self::error($message, 404);
    }
    
    /**
     * Ошибка «Метод не разрешён» (405).
     */
    public static function methodNotAllowed(string $message = 'Method not allowed'): never
    {
        self::error($message, 405);
    }
    
    /**
     * Ошибка сервера (500).
     */
    public static function serverError(string $message = 'Internal server error'): never
    {
        self::error($message, 500);
    }
    
    /**
     * Отправить файл (для скачивания).
     *
     * @param string $filePath Полный путь к файлу на диске
     * @param string $filename Имя файла при скачивании
     * @param string $mimeType MIME-тип
     */
    public static function download(string $filePath, string $filename, string $mimeType = 'application/octet-stream'): never
    {
        if (!file_exists($filePath)) {
            self::notFound('File not found');
        }
        
        http_response_code(200);
        header('Content-Type: ' . $mimeType);
        header('Content-Disposition: attachment; filename="' . addslashes($filename) . '"');
        header('Content-Length: ' . filesize($filePath));
        header('Cache-Control: no-cache, no-store, must-revalidate');
        
        readfile($filePath);
        exit;
    }
    
    /**
     * Отдать HTML-контент (для экспорта/печати).
     */
    public static function html(string $content, int $code = 200): never
    {
        http_response_code($code);
        header('Content-Type: text/html; charset=utf-8');
        echo $content;
        exit;
    }
}
