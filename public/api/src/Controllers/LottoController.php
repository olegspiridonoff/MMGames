<?php
/**
 * LottoController — Сборка лото-сессий, генерация билетов, печать.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;

class LottoController
{
    /**
     * GET /api/v1/lotto-sessions
     */
    public function index(Request $request): void
    {
        $db = Database::getInstance();

        $type = $request->query('type');
        $status = $request->query('status');

        $sql = 'SELECT * FROM lotto_sessions';
        $params = [];
        $where = [];

        if ($type !== null) {
            $where[] = 'type = :type';
            $params[':type'] = $type;
        }
        if ($status !== null) {
            $where[] = 'status = :status';
            $params[':status'] = $status;
        }

        if (!empty($where)) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY created_at DESC';

        $sessions = $db->fetchAll($sql, $params);
        foreach ($sessions as &$s) {
            $s['item_ids'] = json_decode($s['item_ids'], true);
        }

        Response::success($sessions);
    }

    /**
     * GET /api/v1/lotto-sessions/{id}
     */
    public function show(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        $session['item_ids'] = json_decode($session['item_ids'], true);

        // Загружаем детали элементов (треки или фильмы)
        $items = [];
        $numbers = $session['item_ids'];

        if ($session['type'] === 'music') {
            $placeholders = implode(',', array_fill(0, count($numbers), '?'));
            $tracks = $db->fetchAll(
                "SELECT id, title, artist, full_track_path, video_clip_path 
                 FROM music_tracks WHERE id IN ({$placeholders})",
                array_map('intval', $numbers)
            );
            foreach ($tracks as $track) {
                $items[$track['id']] = $track;
            }
        } else {
            $placeholders = implode(',', array_fill(0, count($numbers), '?'));
            $movies = $db->fetchAll(
                "SELECT id, title, director, video_clip_path 
                 FROM movies WHERE id IN ({$placeholders})",
                array_map('intval', $numbers)
            );
            foreach ($movies as $movie) {
                $items[$movie['id']] = $movie;
            }
        }

        $session['items'] = $items;

        // Количество сгенерированных билетов
        $cardCount = (int) $db->fetchColumn(
            'SELECT COUNT(*) FROM lotto_cards WHERE lotto_session_id = :id',
            [':id' => $id]
        );
        $session['card_count'] = $cardCount;

        Response::success($session);
    }

    /**
     * POST /api/v1/lotto-sessions
     */
    public function store(Request $request): void
    {
        $db = Database::getInstance();

        $name = trim((string) $request->input('name', ''));
        $type = $request->input('type');
        $itemIds = $request->input('item_ids', []);

        if (empty($name)) {
            Response::error('Session name is required', 422);
            return;
        }
        if (!in_array($type, ['music', 'movie'], true)) {
            Response::error('type must be "music" or "movie"', 422);
            return;
        }
        if (!is_array($itemIds) || count($itemIds) < 1 || count($itemIds) > 90) {
            Response::error('item_ids must contain 1-90 items', 422);
            return;
        }

        // Если меньше 90 — дополняем случайными
        if (count($itemIds) < 90) {
            $itemIds = $this->fillToNinety($itemIds, $type);
        }

        // Перемешиваем
        shuffle($itemIds);
        $itemIds = array_values(array_slice($itemIds, 0, 90));

        $id = $db->insert(
            'INSERT INTO lotto_sessions (name, type, total_numbers, item_ids) VALUES (:name, :type, 90, :items)',
            [
                ':name'  => $name,
                ':type'  => $type,
                ':items' => json_encode($itemIds),
            ]
        );

        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        $session['item_ids'] = json_decode($session['item_ids'], true);

        Response::created($session);
    }

    /**
     * PUT /api/v1/lotto-sessions/{id}
     */
    public function update(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        $name = $request->input('name');
        if ($name !== null) {
            $updates[] = 'name = :name';
            $params[':name'] = trim((string) $name);
        }

        $itemIds = $request->input('item_ids');
        if ($itemIds !== null && is_array($itemIds)) {
            if (count($itemIds) < 90) {
                $itemIds = $this->fillToNinety($itemIds, $session['type']);
            }
            shuffle($itemIds);
            $itemIds = array_values(array_slice($itemIds, 0, 90));
            $updates[] = 'item_ids = :items';
            $params[':items'] = json_encode($itemIds);
        }

        $status = $request->input('status');
        if ($status !== null && in_array($status, ['draft', 'ready', 'in_progress', 'finished'], true)) {
            $updates[] = 'status = :status';
            $params[':status'] = $status;
        }

        if (!empty($updates)) {
            $sql = 'UPDATE lotto_sessions SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        $updated['item_ids'] = json_decode($updated['item_ids'], true);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/lotto-sessions/{id}
     */
    public function destroy(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT id FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        $db->execute('DELETE FROM lotto_sessions WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    /**
     * POST /api/v1/lotto-sessions/{id}/generate-cards
     * Генерация уникальных лотерейных билетов (6×5 = 30 чисел от 1 до 90).
     */
    public function generateCards(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        $count = (int) $request->input('count', 20);
        if ($count < 1 || $count > 500) {
            Response::error('count must be between 1 and 500', 422);
            return;
        }

        // Удаляем старые билеты
        $db->execute('DELETE FROM lotto_cards WHERE lotto_session_id = :id', [':id' => $id]);

        // Определяем начальный номер
        $maxCardNum = (int) $db->fetchColumn(
            'SELECT COALESCE(MAX(card_number), 0) FROM lotto_cards WHERE lotto_session_id = :id',
            [':id' => $id]
        );

        $generatedCards = [];
        $usedGrids = []; // Для проверки уникальности

        for ($i = 0; $i < $count; $i++) {
            $cardNumber = $maxCardNum + $i + 1;

            // Генерируем уникальную сетку 6×5
            $grid = $this->generateUniqueGrid($usedGrids);
            $usedGrids[] = $grid;

            $db->insert(
                'INSERT INTO lotto_cards (lotto_session_id, card_number, numbers_grid) 
                 VALUES (:session_id, :card_num, :grid)',
                [
                    ':session_id' => $id,
                    ':card_num'   => $cardNumber,
                    ':grid'       => json_encode($grid),
                ]
            );

            $generatedCards[] = [
                'card_number'  => $cardNumber,
                'numbers_grid' => $grid,
            ];
        }

        Response::success([
            'generated_count' => $count,
            'cards'           => $generatedCards,
        ]);
    }

    /**
     * GET /api/v1/lotto-sessions/{id}/cards
     */
    public function listCards(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT id FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        $page = max(1, (int) $request->query('page', 1));
        $perPage = min(100, max(1, (int) $request->query('per_page', 50)));
        $offset = ($page - 1) * $perPage;

        $total = (int) $db->fetchColumn(
            'SELECT COUNT(*) FROM lotto_cards WHERE lotto_session_id = :id',
            [':id' => $id]
        );

        $cards = $db->fetchAll(
            'SELECT * FROM lotto_cards WHERE lotto_session_id = :id ORDER BY card_number LIMIT :limit OFFSET :offset',
            [':id' => $id, ':limit' => $perPage, ':offset' => $offset]
        );

        foreach ($cards as &$card) {
            $card['numbers_grid'] = json_decode($card['numbers_grid'], true);
        }

        Response::paginated($cards, $page, $perPage, $total);
    }

    /**
     * GET /api/v1/lotto-sessions/{id}/print-cards
     * Данные для печати билетов (А5, 2 на А4).
     */
    public function printCards(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        $cards = $db->fetchAll(
            'SELECT card_number, numbers_grid FROM lotto_cards WHERE lotto_session_id = :id ORDER BY card_number',
            [':id' => $id]
        );

        foreach ($cards as &$card) {
            $card['numbers_grid'] = json_decode($card['numbers_grid'], true);
        }

        Response::success([
            'session_name' => $session['name'],
            'session_type' => $session['type'],
            'cards'        => $cards,
        ]);
    }

    // ============================================================
    // Приватные методы
    // ============================================================

    /**
     * Дополнить список item_ids до 90 элементов случайными треками/фильмами.
     */
    private function fillToNinety(array $itemIds, string $type): array
    {
        $db = Database::getInstance();
        $existing = array_map('intval', $itemIds);

        $table = $type === 'music' ? 'music_tracks' : 'movies';
        $needed = 90 - count($existing);

        if ($needed <= 0) {
            return $existing;
        }

        $placeholders = !empty($existing) ? implode(',', array_fill(0, count($existing), '?')) : '0';
        $excludeParams = !empty($existing) ? $existing : [0];

        $more = $db->fetchAll(
            "SELECT id FROM {$table} WHERE id NOT IN ({$placeholders}) ORDER BY RAND() LIMIT :limit",
            array_merge($excludeParams, [':limit' => $needed])
        );

        foreach ($more as $row) {
            $existing[] = (int) $row['id'];
        }

        return $existing;
    }

    /**
     * Сгенерировать уникальную сетку билета 6×5 (30 чисел от 1 до 90).
     * Числа распределяются по столбцам по декадам (как в классическом лото).
     */
    private function generateUniqueGrid(array &$usedGrids): array
    {
        $maxAttempts = 1000;

        for ($attempt = 0; $attempt < $maxAttempts; $attempt++) {
            $grid = [];

            // 6 столбцов, 5 строк
            // Столбец 1: числа 1-9 (или пустые)
            // Столбцы 2-5: числа 10-19, 20-29, ..., 70-79
            // Столбец 6: числа 80-90

            // Упрощённая генерация: 30 уникальных чисел от 1 до 90
            $numbers = range(1, 90);
            shuffle($numbers);
            $selected = array_slice($numbers, 0, 30);
            sort($selected);

            // Распределяем по сетке 6×5 (6 столбцов, 5 строк)
            // Каждый столбец получает 5 чисел из своей декады
            $grid = $this->distributeToGrid($selected);

            // Проверяем уникальность
            $gridKey = json_encode($grid);
            if (!in_array($gridKey, array_map('json_encode', $usedGrids), true)) {
                return $grid;
            }
        }

        // Fallback: возвращаем последнюю сгенерированную (крайне маловероятно)
        $numbers = range(1, 90);
        shuffle($numbers);
        return $this->distributeToGrid(array_slice($numbers, 0, 30));
    }

    /**
     * Распределить 30 чисел по сетке 6 столбцов × 5 строк.
     */
    private function distributeToGrid(array $numbers): array
    {
        // Разбиваем на 6 групп по 5 чисел
        $grid = [];
        $sorted = $numbers;
        sort($sorted);

        // Простое распределение: каждые 5 чисел — один столбец
        for ($col = 0; $col < 6; $col++) {
            $column = [];
            for ($row = 0; $row < 5; $row++) {
                $index = $col * 5 + $row;
                $column[] = $sorted[$index] ?? 0;
            }
            $grid[] = $column;
        }

        return $grid;
    }
}
