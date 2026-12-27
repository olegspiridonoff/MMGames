<?php
/**
 * Bootstrap — Инициализация приложения.
 * Загружается из index.php. Настраивает окружение, автозагрузку,
 * подключает .env, инициализирует роутер и запускает обработку запроса.
 */

declare(strict_types=1);

// ============================================================
// 1. Базовые константы
// ============================================================

if (!defined('API_BASE_PATH')) {
    define('API_BASE_PATH', __DIR__);
}

// Корень проекта (на уровень выше public/)
define('PROJECT_ROOT', dirname(dirname(API_BASE_PATH)));

// ============================================================
// 2. Обработка ошибок
// ============================================================

// Загружаем .env до всего остального
require_once API_BASE_PATH . '/config/app.php';

if (getenv('APP_DEBUG') === 'true') {
    error_reporting(E_ALL);
    ini_set('display_errors', '1');
} else {
    error_reporting(E_ALL);
    ini_set('display_errors', '0');
    ini_set('log_errors', '1');
}

// Глобальный обработчик исключений → JSON-ответ
set_exception_handler(function (\Throwable $e) {
    $debug = getenv('APP_DEBUG') === 'true';
    $response = [
        'success' => false,
        'data'    => null,
        'errors'  => $debug ? $e->getMessage() : 'Internal Server Error',
    ];
    
    if ($debug) {
        $response['trace'] = $e->getTraceAsString();
    }
    
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($response, JSON_UNESCAPED_UNICODE);
    exit;
});

// ============================================================
// 3. Автозагрузка классов (PSR-4 style)
// ============================================================

spl_autoload_register(function (string $class) {
    // Базовое пространство имён: App\
    $prefix = 'App\\';
    $baseDir = API_BASE_PATH . '/src/';
    
    // Проверяем, начинается ли класс с нашего префикса
    $len = strlen($prefix);
    if (strncmp($prefix, $class, $len) !== 0) {
        return;
    }
    
    // Получаем относительный путь класса
    $relativeClass = substr($class, $len);
    
    // Преобразуем namespace в путь: App\Core\Router → Core/Router.php
    $file = $baseDir . str_replace('\\', '/', $relativeClass) . '.php';
    
    if (file_exists($file)) {
        require $file;
    }
});

// ============================================================
// 4. Инициализация ядра
// ============================================================

use App\Core\Database;
use App\Core\Router;
use App\Core\Request;
use App\Core\Response;

// Инициализируем PDO (singleton)
Database::getInstance();

// Создаём роутер
$router = new Router();

// Глобальный CORS middleware (для всех запросов)
$router->addGlobalMiddleware(\App\Core\Middleware\CorsMiddleware::class);

// ============================================================
// 5. Определение маршрутов
// ============================================================

// Загружаем файл маршрутов
$routesFile = API_BASE_PATH . '/config/routes.php';
if (file_exists($routesFile)) {
    require $routesFile;
}

// ============================================================
// 6. Обработка запроса
// ============================================================

$request = Request::capture();

try {
    $router->dispatch($request);
} catch (\Throwable $e) {
    $rawCode = $e->getCode();
    $code = is_int($rawCode) ? $rawCode : (is_numeric($rawCode) ? (int) $rawCode : 500);
    if ($code < 100 || $code > 599) {
        $code = 500;
    }
    Response::json([
        'success' => false,
        'data'    => null,
        'errors'  => (getenv('APP_DEBUG') === 'true') ? $e->getMessage() : 'Server Error',
    ], $code);
}
