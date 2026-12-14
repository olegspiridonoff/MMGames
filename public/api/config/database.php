<?php
/**
 * Конфигурация подключения к базе данных.
 * Совместимость с PHP 8.5+ (Pdo\Mysql::* вместо PDO::MYSQL_ATTR_*).
 */

declare(strict_types=1);

return [
    'driver'   => 'mysql',
    'host'     => getenv('DB_HOST') ?: '127.0.0.1',
    'port'     => getenv('DB_PORT') ?: '3306',
    'dbname'   => getenv('DB_NAME') ?: 'music_kino_games',
    'username' => getenv('DB_USER') ?: 'root',
    'password' => getenv('DB_PASS') ?: '',
    'charset'  => getenv('DB_CHARSET') ?: 'utf8mb4',

    // PDO опции
    // В PHP 8.5+ используем Pdo\Mysql::* вместо устаревших PDO::MYSQL_ATTR_*
    'options' => [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ],

    // Атрибуты MySQL (PHP 8.5+ совместимость)
    // Используем Pdo\Mysql::ATTR_INIT_COMMAND вместо PDO::MYSQL_ATTR_INIT_COMMAND
    'mysql_attributes' => [
        'init_command' => "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci",
    ],

    // DSN строка
    'dsn' => sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=%s',
        getenv('DB_HOST') ?: '127.0.0.1',
        getenv('DB_PORT') ?: '3306',
        getenv('DB_NAME') ?: 'music_kino_games',
        getenv('DB_CHARSET') ?: 'utf8mb4'
    ),
];
