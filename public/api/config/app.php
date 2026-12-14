<?php
/**
 * Конфигурация приложения — загрузка .env и определение базовых настроек.
 */

declare(strict_types=1);

// ============================================================
// Загрузка .env файла (простой парсер без внешних зависимостей)
// ============================================================

$envFile = PROJECT_ROOT . '/.env';

if (!file_exists($envFile)) {
    // Если .env нет — пытаемся загрузить .env.example для разработки
    $envFile = PROJECT_ROOT . '/.env.example';
    if (!file_exists($envFile)) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'success' => false,
            'errors'  => 'Configuration file .env not found. Copy .env.example to .env and fill in the values.',
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// Парсим .env
$lines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
foreach ($lines as $line) {
    $line = trim($line);
    
    // Пропускаем комментарии
    if ($line === '' || str_starts_with($line, '#')) {
        continue;
    }
    
    // Разделяем key=value
    $eqPos = strpos($line, '=');
    if ($eqPos === false) {
        continue;
    }
    
    $key = trim(substr($line, 0, $eqPos));
    $value = trim(substr($line, $eqPos + 1));
    
    // Убираем кавычки, если есть
    if (
        (str_starts_with($value, '"') && str_ends_with($value, '"')) ||
        (str_starts_with($value, "'") && str_ends_with($value, "'"))
    ) {
        $value = substr($value, 1, -1);
    }
    
    // Устанавливаем переменную окружения (не перезаписываем, если уже установлена)
    if (getenv($key) === false) {
        putenv("$key=$value");
        $_ENV[$key] = $value;
    }
}

// ============================================================
// Валидация обязательных переменных
// ============================================================

$requiredVars = ['DB_HOST', 'DB_NAME', 'DB_USER', 'UPLOAD_PATH'];
$missing = [];

foreach ($requiredVars as $var) {
    if (empty(getenv($var))) {
        $missing[] = $var;
    }
}

if (!empty($missing)) {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'success' => false,
        'errors'  => 'Missing required environment variables: ' . implode(', ', $missing),
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
