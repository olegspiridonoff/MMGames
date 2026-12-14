<?php
/**
 * Router — Легковесный роутер с поддержкой параметров в URL.
 * Поддерживает GET, POST, PUT, DELETE методы.
 * Параметры в маршруте задаются как {param_name}.
 */

declare(strict_types=1);

namespace App\Core;

class Router
{
    /** @var array<string, array<array{pattern: string, handler: callable|array, middleware: array}>> */
    private array $routes = [];
    
    /** @var array Глобальные middleware */
    private array $globalMiddleware = [];
    
    /** @var string Префикс для группы маршрутов */
    private string $groupPrefix = '';
    
    /** @var array Middleware для текущей группы */
    private array $groupMiddleware = [];
    
    /**
     * Добавить маршрут GET.
     */
    public function get(string $path, callable|array $handler, array $middleware = []): self
    {
        return $this->addRoute('GET', $path, $handler, $middleware);
    }
    
    /**
     * Добавить маршрут POST.
     */
    public function post(string $path, callable|array $handler, array $middleware = []): self
    {
        return $this->addRoute('POST', $path, $handler, $middleware);
    }
    
    /**
     * Добавить маршрут PUT.
     */
    public function put(string $path, callable|array $handler, array $middleware = []): self
    {
        return $this->addRoute('PUT', $path, $handler, $middleware);
    }
    
    /**
     * Добавить маршрут DELETE.
     */
    public function delete(string $path, callable|array $handler, array $middleware = []): self
    {
        return $this->addRoute('DELETE', $path, $handler, $middleware);
    }
    
    /**
     * Группа маршрутов с общим префиксом и middleware.
     */
    public function group(string $prefix, callable $callback, array $middleware = []): self
    {
        $previousPrefix = $this->groupPrefix;
        $previousMiddleware = $this->groupMiddleware;
        
        $this->groupPrefix .= $prefix;
        $this->groupMiddleware = array_merge($this->groupMiddleware, $middleware);
        
        $callback($this);
        
        $this->groupPrefix = $previousPrefix;
        $this->groupMiddleware = $previousMiddleware;
        
        return $this;
    }
    
    /**
     * Добавить глобальный middleware.
     */
    public function addGlobalMiddleware(string $middlewareClass): self
    {
        $this->globalMiddleware[] = $middlewareClass;
        return $this;
    }
    
    /**
     * Внутренний метод добавления маршрута.
     */
    private function addRoute(string $method, string $path, callable|array $handler, array $middleware = []): self
    {
        $fullPath = $this->groupPrefix . $path;
        $allMiddleware = array_merge($this->groupMiddleware, $middleware);
        
        // Преобразуем путь в regex-паттерн
        // /api/v1/themes/{id} → /api\/v1\/themes\/([^/]+)
        $pattern = preg_replace('/\{([a-zA-Z_]+)\}/', '(?P<$1>[^/]+)', $fullPath);
        $pattern = '#^' . $pattern . '$#';
        
        $this->routes[$method][] = [
            'pattern'    => $pattern,
            'handler'    => $handler,
            'middleware'  => $allMiddleware,
            'path'       => $fullPath,
        ];
        
        return $this;
    }
    
    /**
     * Обработать входящий запрос.
     */
    public function dispatch(Request $request): void
    {
        $method = $request->getMethod();
        $uri = $request->getPath();
        
        // Убираем query string из URI (на всякий случай)
        $uri = parse_url($uri, PHP_URL_PATH) ?? '/';
        
        // Удаляем trailing slash (кроме корневого пути)
        if ($uri !== '/' && str_ends_with($uri, '/')) {
            $uri = rtrim($uri, '/');
        }
        
        // Ищем подходящий маршрут
        $routes = $this->routes[$method] ?? [];
        
        foreach ($routes as $route) {
            if (preg_match($route['pattern'], $uri, $matches)) {
                // Извлекаем именованные параметры
                $params = array_filter($matches, fn($key) => !is_int($key), ARRAY_FILTER_USE_KEY);
                
                // Применяем middleware
                $allMiddleware = array_merge($this->globalMiddleware, $route['middleware']);
                
                foreach ($allMiddleware as $middlewareClass) {
                    $middleware = new $middlewareClass();
                    $result = $middleware->handle($request);
                    
                    if ($result === false) {
                        // Middleware отклонил запрос (уже отправил ответ)
                        return;
                    }
                }
                
                // Вызываем handler
                $handler = $route['handler'];
                
                if (is_array($handler)) {
                    // [ControllerClass::class, 'method']
                    [$controllerClass, $action] = $handler;
                    $controller = new $controllerClass();
                    
                    // Передаём параметры маршрута как аргументы метода
                    $this->callControllerAction($controller, $action, $request, $params);
                } elseif (is_callable($handler)) {
                    $handler($request, ...array_values($params));
                }
                
                return;
            }
        }
        
        // Маршрут не найден
        Response::json([
            'success' => false,
            'data'    => null,
            'errors'  => "Route not found: {$method} {$uri}",
        ], 404);
    }
    
    /**
     * Вызвать метод контроллера с правильными параметрами.
     */
    private function callControllerAction(object $controller, string $action, Request $request, array $params): void
    {
        $reflection = new \ReflectionMethod($controller, $action);
        $methodParams = $reflection->getParameters();
        
        $args = [];
        
        foreach ($methodParams as $param) {
            $name = $param->getName();
            $type = $param->getType();
            
            // Если параметр — Request, передаём объект запроса
            if ($type instanceof \ReflectionNamedType && $type->getName() === Request::class) {
                $args[] = $request;
                continue;
            }
            
            // Иначе ищем параметр в URL-params
            if (array_key_exists($name, $params)) {
                $value = $params[$name];
                
                // Приводим тип, если указан
                if ($type instanceof \ReflectionNamedType) {
                    $value = match ($type->getName()) {
                        'int' => (int) $value,
                        'float' => (float) $value,
                        'bool' => filter_var($value, FILTER_VALIDATE_BOOLEAN),
                        default => $value,
                    };
                }
                
                $args[] = $value;
            } elseif ($param->isDefaultValueAvailable()) {
                $args[] = $param->getDefaultValue();
            } else {
                throw new \RuntimeException(
                    "Missing required parameter '{$name}' for {$action}()",
                    400
                );
            }
        }
        
        $reflection->invokeArgs($controller, $args);
    }
    
    /**
     * Получить все зарегистрированные маршруты (для отладки).
     */
    public function getRoutes(): array
    {
        return $this->routes;
    }
}
