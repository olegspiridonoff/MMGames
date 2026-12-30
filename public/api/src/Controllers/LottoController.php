<?php
/**
 * LottoController — Сборка Музыкального и Кинолото, генерация билетов 6×5, оформление и игровой экран.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;
use App\Core\FileUploader;

class LottoController
{
    private function getAuthContext(Request $request): array
    {
        $auth = $request->getAttribute('auth_user') ?? [];
        $role = (string) ($auth['role'] ?? '');
        if (!in_array($role, ['admin', 'host', 'jury'], true)) {
            $role = '';
        }
        return [
            'role'    => $role,
            'user_id' => (int) ($auth['user_id'] ?? 0),
        ];
    }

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

        if ($type !== null && in_array($type, ['music', 'movie'], true)) {
            $where[] = 'type = :type';
            $params[':type'] = $type;
        }
        if ($status !== null) {
            $where[] = 'status = :status';
            $params[':status'] = $status;
        }

        $auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host') {
            $where[] = '(is_public = 1 OR created_by_user_id = :owner_id)';
            $params[':owner_id'] = $auth['user_id'];
        }

        if (!empty($where)) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY created_at DESC';

        $sessions = $db->fetchAll($sql, $params);
        foreach ($sessions as &$s) {
            $s['item_ids'] = json_decode((string) ($s['item_ids'] ?? '[]'), true) ?: [];
            $s['config'] = !empty($s['config']) ? json_decode((string) $s['config'], true) : [];
        }
        unset($s);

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

        $session['item_ids'] = json_decode((string) ($session['item_ids'] ?? '[]'), true) ?: [];
        $session['config'] = !empty($session['config']) ? json_decode((string) $session['config'], true) : [];
        $session['items'] = $this->loadSessionItems($session['type'], $session['item_ids'], false);

        $session['card_count'] = (int) $db->fetchColumn(
            'SELECT COUNT(*) FROM lotto_cards WHERE lotto_session_id = :id',
            [':id' => $id]
        );

        Response::success($session);
    }

    /**
     * POST /api/v1/lotto-sessions
     */
    public function store(Request $request): void
    {
        $db = Database::getInstance();

        $name = trim((string) $request->input('name', ''));
        $type = (string) $request->input('type', 'music');
        $itemIds = $request->input('item_ids', []);
        $config = $request->input('config', ['bg_effect' => 'none']);

        if ($name === '') {
            Response::error('Название сессии обязательно', 422);
            return;
        }
        if (!in_array($type, ['music', 'movie'], true)) {
            Response::error('type must be "music" or "movie"', 422);
            return;
        }

        $cleanIds = is_array($itemIds) ? array_values(array_unique(array_map('intval', $itemIds))) : [];
        if (count($cleanIds) > 0 && count($cleanIds) < 90) {
            $cleanIds = $this->fillToNinety($cleanIds, $type, []);
        }
        $cleanIds = array_slice($cleanIds, 0, 90);

        $auth = $this->getAuthContext($request);
        $createdBy = $auth['role'] === 'host' ? $auth['user_id'] : null;
        $isPublic = $auth['role'] === 'host' ? 0 : 1;

        $id = $db->insert(
            'INSERT INTO lotto_sessions (created_by_user_id, is_public, name, type, total_numbers, item_ids, config) 
             VALUES (:created_by, :is_public, :name, :type, 90, :items, :config)',
            [
                ':created_by' => $createdBy,
                ':is_public'  => $isPublic,
                ':name'       => $name,
                ':type'       => $type,
                ':items'      => json_encode($cleanIds),
                ':config'     => json_encode(is_array($config) ? $config : ['bg_effect' => 'none'], JSON_UNESCAPED_UNICODE),
            ]
        );

        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        $session['item_ids'] = json_decode((string) $session['item_ids'], true) ?: [];
        $session['config'] = json_decode((string) ($session['config'] ?? '{}'), true) ?: [];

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
        if ($name !== null && trim((string) $name) !== '') {
            $updates[] = 'name = :name';
            $params[':name'] = trim((string) $name);
        }

        $itemIds = $request->input('item_ids');
        if ($itemIds !== null && is_array($itemIds)) {
            $cleanIds = array_values(array_unique(array_filter(array_map('intval', $itemIds), static fn(int $v): bool => $v > 0)));
            $cleanIds = array_slice($cleanIds, 0, 90);
            $updates[] = 'item_ids = :items';
            $params[':items'] = json_encode($cleanIds);
        }

        $config = $request->input('config');
        if ($config !== null && is_array($config)) {
            $updates[] = 'config = :config';
            $params[':config'] = json_encode($config, JSON_UNESCAPED_UNICODE);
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
        $updated['item_ids'] = json_decode((string) $updated['item_ids'], true) ?: [];
        $updated['config'] = !empty($updated['config']) ? json_decode((string) $updated['config'], true) : [];
        $updated['items'] = $this->loadSessionItems($updated['type'], $updated['item_ids'], false);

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
     * POST /api/v1/lotto-sessions/{id}/auto-generate
     * Автоподбор 90 треков или фильмов по выбранным тематикам.
     */
    public function autoGenerate(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        $themeIds = $request->input('theme_ids', []);
        $cleanThemes = is_array($themeIds) ? array_values(array_filter(array_map('intval', $themeIds))) : [];

        $items = $this->fillToNinety([], $session['type'], $cleanThemes);
        if (empty($items)) {
            Response::error(
                $session['type'] === 'music'
                    ? 'В базе не найдено треков с загруженным аудио или видео'
                    : 'В базе не найдено фильмов с загруженным видеоотрывком или кадром',
                422
            );
            return;
        }

        shuffle($items);
        $items = array_slice($items, 0, 90);

        $db->execute(
            'UPDATE lotto_sessions SET item_ids = :items, status = :status WHERE id = :id',
            [
                ':items'  => json_encode($items),
                ':status' => count($items) === 90 ? 'ready' : 'draft',
                ':id'     => $id,
            ]
        );

        $updated = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        $updated['item_ids'] = $items;
        $updated['config'] = !empty($updated['config']) ? json_decode((string) $updated['config'], true) : [];
        $updated['items'] = $this->loadSessionItems($updated['type'], $items, false);
        $updated['card_count'] = (int) $db->fetchColumn(
            'SELECT COUNT(*) FROM lotto_cards WHERE lotto_session_id = :id',
            [':id' => $id]
        );

        Response::success($updated);
    }

    /**
     * POST /api/v1/lotto-sessions/{id}/generate-cards
     * Генерация уникальных билетов 6×5 (30 чисел от 1 до 90, по 5 чисел из каждой группы по 15).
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
            Response::error('Количество билетов должно быть от 1 до 500', 422);
            return;
        }

        $db->execute('DELETE FROM lotto_cards WHERE lotto_session_id = :id', [':id' => $id]);

        $generatedCards = [];
        $usedKeys = [];

        for ($i = 0; $i < $count; $i++) {
            $cardNumber = $i + 1;
            $grid = $this->generateUniqueGrid($usedKeys);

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
     * GET /api/v1/lotto-sessions/{id}/print-cards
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
            'SELECT id, lotto_session_id, card_number, numbers_grid, is_printed FROM lotto_cards WHERE lotto_session_id = :id ORDER BY card_number ASC',
            [':id' => $id]
        );

        foreach ($cards as &$card) {
            $card['numbers_grid'] = json_decode((string) $card['numbers_grid'], true) ?: [];
        }
        unset($card);

        Response::success([
            'session_name' => $session['name'],
            'session_type' => $session['type'],
            'cards'        => $cards,
        ]);
    }

    /**
     * POST /api/v1/lotto-sessions/{id}/upload-bg
     */
    public function uploadBackground(Request $request, int $id): void
    {
        $this->uploadSessionAsset($request, $id, 'bg_image', 'backgrounds', ['jpg', 'jpeg', 'png', 'webp']);
    }

    /**
     * POST /api/v1/lotto-sessions/{id}/upload-victory
     */
    public function uploadVictoryMedia(Request $request, int $id): void
    {
        if (!$request->hasFile('file')) {
            Response::error('Файл не передан', 400);
            return;
        }
        $file = $request->file('file');
        $ext = strtolower(pathinfo((string) ($file['name'] ?? ''), PATHINFO_EXTENSION));
        $isAudio = in_array($ext, ['mp3', 'wav', 'ogg'], true);

        if ($isAudio) {
            $this->uploadSessionAsset($request, $id, 'victory_fanfare', 'music', ['mp3', 'wav', 'ogg']);
        } else {
            $mediaType = in_array($ext, ['mp4', 'webm'], true) ? 'video' : 'image';
            $this->uploadSessionAsset($request, $id, 'victory_media', 'backgrounds', ['gif', 'mp4', 'webm', 'webp'], [
                'victory_media_type' => $mediaType,
            ]);
        }
    }

    /**
     * POST /api/v1/lotto-sessions/{id}/upload-bg-music
     */
    public function uploadBackgroundMusic(Request $request, int $id): void
    {
        if (!$request->hasFile('file')) {
            Response::error('Файл не передан', 400);
            return;
        }
        $file = $request->file('file');
        $origName = pathinfo((string) ($file['name'] ?? 'Фоновая музыка'), PATHINFO_FILENAME);

        $this->uploadSessionAsset($request, $id, 'bg_music', 'music', ['mp3', 'wav', 'ogg'], [
            'bg_music_title'  => $origName,
            'bg_music_source' => 'upload',
            'bg_music_volume' => 0.35,
        ]);
    }

    /**
     * DELETE /api/v1/lotto-sessions/{id}/bg-music
     */
    public function deleteBackgroundMusic(Request $request, int $id): void
    {
        $db = Database::getInstance();
        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        $config = !empty($session['config']) ? json_decode((string) $session['config'], true) : [];
        if (!empty($config['bg_music']) && ($config['bg_music_source'] ?? '') === 'upload') {
            $uploader = new FileUploader();
            $uploader->delete($config['bg_music']);
        }

        unset($config['bg_music'], $config['bg_music_title'], $config['bg_music_source']);
        $db->execute(
            'UPDATE lotto_sessions SET config = :config WHERE id = :id',
            [':config' => json_encode($config, JSON_UNESCAPED_UNICODE), ':id' => $id]
        );

        Response::success(['config' => $config]);
    }
    /**
     * GET /api/v1/game/lotto/{session_key}
     * Публичные данные игровой сессии Лото (для проектора/ТВ и проверки билетов).
     */
    public function publicGameData(Request $request, string $session_key): void
    {
        $db = Database::getInstance();

        $game = $db->fetch(
            'SELECT * FROM game_sessions WHERE session_key = :key AND game_type = :gt',
            [':key' => $session_key, ':gt' => 'lotto']
        );
        if (!$game) {
            Response::notFound('Игровая сессия лото не найдена');
            return;
        }

        $lotto = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => (int) $game['source_id']]);
        if (!$lotto) {
            Response::notFound('Пакет лото не найден');
            return;
        }

        $itemIds = json_decode((string) ($lotto['item_ids'] ?? '[]'), true) ?: [];
        $config = !empty($lotto['config']) ? json_decode((string) $lotto['config'], true) : [];
        $items = $this->loadSessionItems($lotto['type'], $itemIds, true);

        $cards = $db->fetchAll(
            'SELECT card_number, numbers_grid FROM lotto_cards WHERE lotto_session_id = :id ORDER BY card_number ASC',
            [':id' => (int) $lotto['id']]
        );
        foreach ($cards as &$c) {
            $c['numbers_grid'] = json_decode((string) $c['numbers_grid'], true) ?: [];
        }
        unset($c);

        Response::success([
            'game'  => [
                'id'          => (int) $game['id'],
                'session_key' => $game['session_key'],
                'status'      => $game['status'],
                'state'       => json_decode((string) ($game['state'] ?? '{}'), true) ?: [],
            ],
            'lotto' => [
                'id'            => (int) $lotto['id'],
                'name'          => $lotto['name'],
                'type'          => $lotto['type'],
                'total_numbers' => (int) $lotto['total_numbers'],
                'item_ids'      => $itemIds,
                'config'        => $config,
                'items'         => $items,
                'cards'         => $cards,
            ],
        ]);
    }

    /**
     * POST /api/v1/game/lotto/{session_key}/state
     * Сохранение прогресса выпавших бочонков.
     */
    public function updatePublicGameState(Request $request, string $session_key): void
    {
        $db = Database::getInstance();

        $game = $db->fetch(
            'SELECT id FROM game_sessions WHERE session_key = :key AND game_type = :gt',
            [':key' => $session_key, ':gt' => 'lotto']
        );
        if (!$game) {
            Response::notFound('Game session not found');
            return;
        }

        $state = $request->input('state', []);
        $status = $request->input('status');

        $sql = 'UPDATE game_sessions SET state = :state';
        $params = [
            ':state' => json_encode(is_array($state) ? $state : [], JSON_UNESCAPED_UNICODE),
            ':id'    => (int) $game['id'],
        ];

        if ($status !== null && in_array($status, ['waiting', 'active', 'paused', 'finished'], true)) {
            $sql .= ', status = :status';
            $params[':status'] = $status;
        }

        $sql .= ' WHERE id = :id';
        $db->execute($sql, $params);

        Response::success(['saved' => true]);
    }

    // ============================================================
    // Приватные методы
    // ============================================================

    private function uploadSessionAsset(
        Request $request,
        int $id,
        string $configKey,
        string $subfolder,
        array $extensions,
        array $extraConfig = []
    ): void {
        $db = Database::getInstance();
        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('Файл не передан', 400);
            return;
        }

        $config = !empty($session['config']) ? json_decode((string) $session['config'], true) : [];
        $uploader = new FileUploader();

        if (!empty($config[$configKey]) && ($configKey !== 'bg_music' || ($config['bg_music_source'] ?? '') === 'upload')) {
            $uploader->delete($config[$configKey]);
        }

        $result = $uploader->upload($request->file('file'), $subfolder, $extensions);
        $config[$configKey] = $result['url'];
        foreach ($extraConfig as $k => $v) {
            $config[$k] = $v;
        }

        $db->execute(
            'UPDATE lotto_sessions SET config = :config WHERE id = :id',
            [':config' => json_encode($config, JSON_UNESCAPED_UNICODE), ':id' => $id]
        );

        Response::success(['config' => $config]);
    }

    private function loadSessionItems(string $type, array $itemIds, bool $includeSubtitles): array
    {
        if (empty($itemIds)) {
            return [];
        }

        $db = Database::getInstance();
        $ids = array_values(array_unique(array_map('intval', $itemIds)));
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $items = [];

        if ($type === 'music') {
            $rows = $db->fetchAll(
                "SELECT id, title, artist, album, release_year, full_track_path, video_clip_path,
                        subtitle_path, lotto_start_sec, lotto_use_subtitles
                 FROM music_tracks WHERE id IN ({$placeholders})",
                $ids
            );
            $uploader = $includeSubtitles ? new FileUploader() : null;

            foreach ($rows as $row) {
                $row['lotto_start_sec'] = (float) ($row['lotto_start_sec'] ?? 0);
                $row['lotto_use_subtitles'] = (int) ($row['lotto_use_subtitles'] ?? 1);
                $row['subtitle_content'] = null;

                if ($includeSubtitles && $uploader && $row['lotto_use_subtitles'] === 1 && !empty($row['subtitle_path'])) {
                    $subPath = $uploader->urlToPath($row['subtitle_path']);
                    if ($subPath && file_exists($subPath)) {
                        $raw = (string) @file_get_contents($subPath);
                        if (!mb_check_encoding($raw, 'UTF-8')) {
                            $raw = @iconv('Windows-1251', 'UTF-8//IGNORE', $raw) ?: $raw;
                        }
                        $row['subtitle_content'] = trim($raw);
                    }
                }
                $items[(int) $row['id']] = $row;
            }
        } else {
            $rows = $db->fetchAll(
                "SELECT id, title, director, release_year, video_clip_path, screenshot_path, lotto_start_sec
                 FROM movies WHERE id IN ({$placeholders})",
                $ids
            );
            foreach ($rows as $row) {
                $row['lotto_start_sec'] = (float) ($row['lotto_start_sec'] ?? 0);
                $items[(int) $row['id']] = $row;
            }
        }

        return $items;
    }

    private function fillToNinety(array $existingIds, string $type, array $themeIds): array
    {
        $db = Database::getInstance();
        $existing = array_values(array_unique(array_map('intval', $existingIds)));
        $needed = 90 - count($existing);
        if ($needed <= 0) {
            return $existing;
        }

        $existingMap = array_flip($existing);

        if ($type === 'music') {
            $mediaCondition = "((t.full_track_path IS NOT NULL AND t.full_track_path != '') OR (t.video_clip_path IS NOT NULL AND t.video_clip_path != ''))";
            if (!empty($themeIds)) {
                $tPlaceholders = implode(',', array_fill(0, count($themeIds), '?'));
                $rows = $db->fetchAll(
                    "SELECT DISTINCT t.id FROM music_tracks t
                     INNER JOIN music_track_themes mtt ON mtt.music_track_id = t.id
                     WHERE mtt.theme_id IN ({$tPlaceholders}) AND {$mediaCondition}",
                    $themeIds
                );
            } else {
                $rows = $db->fetchAll(
                    "SELECT t.id FROM music_tracks t WHERE {$mediaCondition}"
                );
            }
        } else {
            $mediaCondition = "((t.video_clip_path IS NOT NULL AND t.video_clip_path != '') OR (t.screenshot_path IS NOT NULL AND t.screenshot_path != ''))";
            if (!empty($themeIds)) {
                $tPlaceholders = implode(',', array_fill(0, count($themeIds), '?'));
                $rows = $db->fetchAll(
                    "SELECT DISTINCT t.id FROM movies t
                     INNER JOIN movie_themes mt ON mt.movie_id = t.id
                     WHERE mt.theme_id IN ({$tPlaceholders}) AND {$mediaCondition}",
                    $themeIds
                );
            } else {
                $rows = $db->fetchAll(
                    "SELECT t.id FROM movies t WHERE {$mediaCondition}"
                );
            }
        }

        $candidates = [];
        foreach ($rows as $r) {
            $candId = (int) $r['id'];
            if (!isset($existingMap[$candId])) {
                $candidates[] = $candId;
            }
        }

        shuffle($candidates);
        foreach (array_slice($candidates, 0, $needed) as $pickedId) {
            $existing[] = $pickedId;
        }

        return array_values(array_unique($existing));
    }

    /**
     * Генерация сетки 6 столбцов × 5 строк (по 5 уникальных чисел в каждом диапазоне: 1-15, 16-30, ..., 76-90).
     */
    private function generateUniqueGrid(array &$usedKeys): array
    {
        $grid = [];
        for ($attempt = 0; $attempt < 500; $attempt++) {
            $grid = [];
            for ($col = 0; $col < 6; $col++) {
                $min = $col * 15 + 1;
                $max = ($col + 1) * 15;
                $pool = range($min, $max);
                shuffle($pool);
                $colNums = array_slice($pool, 0, 5);
                sort($colNums);
                $grid[] = $colNums;
            }
            $key = json_encode($grid);
            if (!isset($usedKeys[$key])) {
                $usedKeys[$key] = true;
                return $grid;
            }
        }
        return $grid;
    }
}
