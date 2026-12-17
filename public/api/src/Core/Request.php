<?php
/**
 * Request — Обёртка над HTTP-запросом.
 * Извлекает метод, URI, query-параметры, JSON body, файлы, заголовки.
 */

declare(strict_types=1);

namespace App\Core;

class Request
{
    private string $method;
    private string $path;
    private array $queryParams;
    private array $body;
    private array $files;
    private array $headers;
    private ?string $rawBody;
    
    /** @var array Атрибуты, устанавливаемые middleware */
    private array $attributes = [];
    
    /**
     * Приватный конструктор — используем capture().
     */
    private function __construct()
    {
        $this->method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
        $this->path = $this->parsePath();
        $this->queryParams = $_GET;
        $this->files = $_FILES;
        $this->headers = $this->parseHeaders();
        $this->rawBody = file_get_contents('php://input') ?: null;
        $this->body = $this->parseBody();
    }
    
    /**
     * Создать Request из текущего HTTP-запроса.
     */
    public static function capture(): self
    {
        return new self();
    }
    
    /**
     * Получить HTTP-метод.
     */
    public function getMethod(): string
    {
        return $this->method;
    }
    
    /**
     * Получить путь URI (без query string).
     */
    public function getPath(): string
    {
        return $this->path;
    }
    
    /**
     * Получить query-параметры (?key=value).
     */
    public function query(?string $key = null, mixed $default = null): mixed
    {
        if ($key === null) {
            return $this->queryParams;
        }
        return $this->queryParams[$key] ?? $default;
    }
    
    /**
     * Получить параметр из body (JSON или form-data).
     */
    public function input(?string $key = null, mixed $default = null): mixed
    {
        if ($key === null) {
            return $this->body;
        }
        return $this->body[$key] ?? $default;
    }
    
    /**
     * Получить весь body как массив.
     */
    public function all(): array
    {
        return array_merge($this->queryParams, $this->body);
    }
    
    /**
     * Получить сырой body (строка).
     */
    public function getRawBody(): ?string
    {
        return $this->rawBody;
    }
    
    /**
     * Получить загруженный файл по имени поля.
     */
    public function file(string $key): ?array
    {
        return $this->files[$key] ?? null;
    }
    
    /**
     * Проверить наличие файла.
     */
    public function hasFile(string $key): bool
    {
        return isset($this->files[$key]) && $this->files[$key]['error'] !== UPLOAD_ERR_NO_FILE;
    }
    
    /**
     * Получить все загруженные файлы.
     */
    public function allFiles(): array
    {
        return $this->files;
    }
    
    /**
     * Получить заголовок запроса.
     */
    public function header(string $key, ?string $default = null): ?string
    {
        $key = strtolower($key);
        return $this->headers[$key] ?? $default;
    }
    
    /**
     * Получить Bearer-токен из заголовка Authorization.
     */
    public function bearerToken(): ?string
    {
        $auth = $this->header('authorization')
            ?? ($_SERVER['HTTP_AUTHORIZATION'] ?? null)
            ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? null);

        if ($auth !== null && preg_match('/Bearer\s+(.+)$/i', $auth, $matches)) {
            return trim($matches[1]);
        }

        // Резервный заголовок для IIS FastCGI
        $xToken = $this->header('x-auth-token') ?? ($_SERVER['HTTP_X_AUTH_TOKEN'] ?? null);
        if (!empty($xToken)) {
            return trim($xToken);
        }

        return null;
    }
    /**
     * Проверить, является ли запрос JSON.
     */
    public function isJson(): bool
    {
        $contentType = $this->header('content-type', '');
        return str_contains($contentType, 'application/json');
    }
    
    /**
     * Проверить, является ли запрос multipart (загрузка файлов).
     */
    public function isMultipart(): bool
    {
        $contentType = $this->header('content-type', '');
        return str_contains($contentType, 'multipart/form-data');
    }
    
    /**
     * Получить IP-адрес клиента.
     */
    public function getIp(): string
    {
        return $_SERVER['HTTP_X_FORWARDED_FOR'] 
            ?? $_SERVER['HTTP_X_REAL_IP'] 
            ?? $_SERVER['REMOTE_ADDR'] 
            ?? '0.0.0.0';
    }
    
    /**
     * Получить User-Agent.
     */
    public function getUserAgent(): string
    {
        return $_SERVER['HTTP_USER_AGENT'] ?? '';
    }
    
    // ============================================================
    // Атрибуты (для middleware)
    // ============================================================
    
    /**
     * Установить атрибут (используется middleware для передачи данных).
     */
    public function setAttribute(string $key, mixed $value): void
    {
        $this->attributes[$key] = $value;
    }
    
    /**
     * Получить атрибут.
     */
    public function getAttribute(string $key, mixed $default = null): mixed
    {
        return $this->attributes[$key] ?? $default;
    }
    
    /**
     * Получить все атрибуты.
     */
    public function getAttributes(): array
    {
        return $this->attributes;
    }
    
    // ============================================================
    // Приватные методы парсинга
    // ============================================================
    
    /**
     * Извлечь путь из REQUEST_URI.
     */
    private function parsePath(): string
    {
        $uri = $_SERVER['REQUEST_URI'] ?? '/';
        $path = parse_url($uri, PHP_URL_PATH) ?? '/';
        
        // Убираем trailing slash (кроме корневого пути)
        if ($path !== '/' && str_ends_with($path, '/')) {
            $path = rtrim($path, '/');
        }
        
        return $path;
    }
    
    /**
     * Распарсить заголовки из $_SERVER.
     */
    private function parseHeaders(): array
    {
        $headers = [];
        
        foreach ($_SERVER as $key => $value) {
            if (str_starts_with($key, 'HTTP_')) {
                $headerName = strtolower(str_replace('_', '-', substr($key, 5)));
                $headers[$headerName] = $value;
            }
        }
        
        // Content-Type и Content-Length не имеют префикса HTTP_
        if (isset($_SERVER['CONTENT_TYPE'])) {
            $headers['content-type'] = $_SERVER['CONTENT_TYPE'];
        }
        if (isset($_SERVER['CONTENT_LENGTH'])) {
            $headers['content-length'] = $_SERVER['CONTENT_LENGTH'];
        }
        
        return $headers;
    }
    
    /**
     * Распарсить тело запроса (JSON или form-data).
     */
    private function parseBody(): array
    {
        // JSON body
        if ($this->isJson() && $this->rawBody !== null) {
            $decoded = json_decode($this->rawBody, true);
            if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
                return $decoded;
            }
        }
        
        // Form data (POST)
        if (!empty($_POST)) {
            return $_POST;
        }
        
        // Если ничего не распознано, но есть raw body — пробуем как JSON
        if ($this->rawBody !== null && !empty($this->rawBody)) {
            $decoded = json_decode($this->rawBody, true);
            if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
                return $decoded;
            }
        }
        
        return [];
    }
}
