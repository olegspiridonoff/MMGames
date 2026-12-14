<?php
/**
 * Front Controller — Единая точка входа для всех API-запросов.
 * Все маршруты /api/* перенаправляются сюда через web.config (URL Rewrite).
 */

declare(strict_types=1);

// Определяем базовую директорию API
define('API_BASE_PATH', __DIR__);

// Загружаем bootstrap (инициализация, автозагрузка, конфиги, роутинг)
require_once API_BASE_PATH . '/bootstrap.php';
