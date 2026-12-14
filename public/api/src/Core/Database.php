<?php
/**
 * Database — Singleton PDO wrapper.
 * PHP 8.5+ совместимость: Pdo\Mysql::* вместо PDO::MYSQL_ATTR_*.
 */

declare(strict_types=1);

namespace App\Core;

use PDO;
use PDOStatement;
use PDOException;

class Database
{
    private static ?Database $instance = null;
    private PDO $pdo;

    private function __construct()
    {
        $config = require API_BASE_PATH . '/config/database.php';

        try {
            // Базовые опции PDO
            $options = $config['options'];

            // PHP 8.5+: используем Pdo\Mysql::ATTR_INIT_COMMAND
            // В PHP < 8.5 это PDO::MYSQL_ATTR_INIT_COMMAND
            if (class_exists('Pdo\\Mysql') && defined('Pdo\\Mysql::ATTR_INIT_COMMAND')) {
                $options[\Pdo\Mysql::ATTR_INIT_COMMAND] = $config['mysql_attributes']['init_command'];
            } elseif (defined('PDO::MYSQL_ATTR_INIT_COMMAND')) {
                // Fallback для старых версий PHP
                $options[\PDO::MYSQL_ATTR_INIT_COMMAND] = $config['mysql_attributes']['init_command'];
            }

            $this->pdo = new PDO(
                $config['dsn'],
                $config['username'],
                $config['password'],
                $options
            );

            // Если init_command не сработал через атрибут — выполняем вручную
            if (!class_exists('Pdo\\Mysql') || !defined('Pdo\\Mysql::ATTR_INIT_COMMAND')) {
                $this->pdo->exec($config['mysql_attributes']['init_command']);
            }
        } catch (PDOException $e) {
            throw new \RuntimeException(
                'Database connection failed: ' . (
                    getenv('APP_DEBUG') === 'true' ? $e->getMessage() : 'Check DB configuration'
                ),
                500
            );
        }
    }

    private function __clone() {}

    public function __wakeup()
    {
        throw new \RuntimeException('Cannot unserialize singleton');
    }

    public static function getInstance(): self
    {
        if (self::$instance === null) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    public function getPdo(): PDO
    {
        return $this->pdo;
    }

    public function query(string $sql, array $params = []): PDOStatement
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt;
    }

    public function fetchAll(string $sql, array $params = []): array
    {
        return $this->query($sql, $params)->fetchAll();
    }

    public function fetch(string $sql, array $params = []): array|false
    {
        return $this->query($sql, $params)->fetch();
    }

    public function fetchColumn(string $sql, array $params = []): mixed
    {
        return $this->query($sql, $params)->fetchColumn();
    }

    public function insert(string $sql, array $params = []): int
    {
        $this->query($sql, $params);
        return (int) $this->pdo->lastInsertId();
    }

    public function execute(string $sql, array $params = []): int
    {
        return $this->query($sql, $params)->rowCount();
    }

    public function beginTransaction(): bool
    {
        return $this->pdo->beginTransaction();
    }

    public function commit(): bool
    {
        return $this->pdo->commit();
    }

    public function rollBack(): bool
    {
        return $this->pdo->rollBack();
    }

    public function inTransaction(): bool
    {
        return $this->pdo->inTransaction();
    }

    public function transaction(callable $callback): mixed
    {
        $this->beginTransaction();

        try {
            $result = $callback($this);
            $this->commit();
            return $result;
        } catch (\Throwable $e) {
            $this->rollBack();
            throw $e;
        }
    }
}
