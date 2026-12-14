<?php
/**
 * Database — Singleton PDO wrapper.
 * Обеспечивает единое подключение к БД с prepared statements.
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
    
    /**
     * Приватный конструктор (Singleton).
     */
    private function __construct()
    {
        $config = require API_BASE_PATH . '/config/database.php';
        
        try {
            $this->pdo = new PDO(
                $config['dsn'],
                $config['username'],
                $config['password'],
                $config['options']
            );
        } catch (PDOException $e) {
            throw new \RuntimeException(
                'Database connection failed: ' . (
                    getenv('APP_DEBUG') === 'true' ? $e->getMessage() : 'Check DB configuration'
                ),
                500
            );
        }
    }
    
    /**
     * Запрет клонирования.
     */
    private function __clone() {}
    
    /**
     * Запрет десериализации.
     */
    public function __wakeup()
    {
        throw new \RuntimeException('Cannot unserialize singleton');
    }
    
    /**
     * Получить экземпляр Database (Singleton).
     */
    public static function getInstance(): self
    {
        if (self::$instance === null) {
            self::$instance = new self();
        }
        return self::$instance;
    }
    
    /**
     * Получить PDO-соединение.
     */
    public function getPdo(): PDO
    {
        return $this->pdo;
    }
    
    /**
     * Выполнить запрос с параметрами и вернуть PDOStatement.
     *
     * @param string $sql    SQL-запрос с плейсхолдерами (?, :name)
     * @param array  $params Параметры запроса
     * @return PDOStatement
     */
    public function query(string $sql, array $params = []): PDOStatement
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt;
    }
    
    /**
     * Получить все строки результата.
     */
    public function fetchAll(string $sql, array $params = []): array
    {
        return $this->query($sql, $params)->fetchAll();
    }
    
    /**
     * Получить одну строку результата.
     */
    public function fetch(string $sql, array $params = []): array|false
    {
        return $this->query($sql, $params)->fetch();
    }
    
    /**
     * Получить одно значение (первый столбец первой строки).
     */
    public function fetchColumn(string $sql, array $params = []): mixed
    {
        return $this->query($sql, $params)->fetchColumn();
    }
    
    /**
     * Выполнить INSERT и вернуть последний ID.
     */
    public function insert(string $sql, array $params = []): int
    {
        $this->query($sql, $params);
        return (int) $this->pdo->lastInsertId();
    }
    
    /**
     * Выполнить UPDATE/DELETE и вернуть количество затронутых строк.
     */
    public function execute(string $sql, array $params = []): int
    {
        return $this->query($sql, $params)->rowCount();
    }
    
    /**
     * Начать транзакцию.
     */
    public function beginTransaction(): bool
    {
        return $this->pdo->beginTransaction();
    }
    
    /**
     * Зафиксировать транзакцию.
     */
    public function commit(): bool
    {
        return $this->pdo->commit();
    }
    
    /**
     * Откатить транзакцию.
     */
    public function rollBack(): bool
    {
        return $this->pdo->rollBack();
    }
    
    /**
     * Проверить, активна ли транзакция.
     */
    public function inTransaction(): bool
    {
        return $this->pdo->inTransaction();
    }
    
    /**
     * Выполнить callback в транзакции.
     * При исключении — автоматический rollback.
     *
     * @template T
     * @param callable(): T $callback
     * @return T
     */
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
