<?php
/**
 * MelodyController — Управление сессиями «Угадай мелодию».
 * 3 тура + суперигра.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;

class MelodyController
{
    /**
     * GET /api/v1/melody-sessions
     */
    public function index(Request $request): void
    {
        $db = Database::getInstance();

        $status = $request->query('status');

        $sql = 'SELECT * FROM melody_sessions';
        $params = [];

        if ($status !== null) {
            $sql .= ' WHERE status = :status';
            $params[':status'] = $status;
        }
        $sql .= ' ORDER BY created_at DESC';

        $sessions = $db->fetchAll($sql, $params);
        foreach ($sessions as &$s) {
            $s['config'] = json_decode($s['config'], true);
        }

        Response::success($sessions);
    }

    /**
     * GET /api/v1/melody-sessions/{id}
     */
    public function show(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM melody_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Melody session not found');
            return;
        }

        $config = json_decode($session['config'], true);
        $session['config'] = $config;

        // Загружаем детали треков для каждого раунда
        $session['config'] = $this->enrichConfigWithTrackDetails($config);

        Response::success($session);
    }

    /**
     * POST /api/v1/melody-sessions
     */
    public function store(Request $request): void
    {
        $db = Database::getInstance();

        $name = trim((string) $request->input('name', ''));
        $config = $request->input('config', []);

        if (empty($name)) {
            Response::error('Session name is required', 422);
            return;
        }

        $id = $db->insert(
            'INSERT INTO melody_sessions (name, config) VALUES (:name, :config)',
            [
                ':name'   => $name,
                ':config' => json_encode($config, JSON_UNESCAPED_UNICODE),
            ]
        );

        $session = $db->fetch('SELECT * FROM melody_sessions WHERE id = :id', [':id' => $id]);
        $session['config'] = json_decode($session['config'], true);

        Response::created($session);
    }

    /**
     * PUT /api/v1/melody-sessions/{id}
     */
    public function update(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM melody_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Melody session not found');
            return;
        }

        $updates = [];
        $params = [':id' => $id];

        $name = $request->input('name');
        if ($name !== null) {
            $updates[] = 'name = :name';
            $params[':name'] = trim((string) $name);
        }

        $config = $request->input('config');
        if ($config !== null) {
            $updates[] = 'config = :config';
            $params[':config'] = json_encode($config, JSON_UNESCAPED_UNICODE);
        }

        $status = $request->input('status');
        if ($status !== null && in_array($status, ['draft', 'ready', 'in_progress', 'finished'], true)) {
            $updates[] = 'status = :status';
            $params[':status'] = $status;
        }

        if (!empty($updates)) {
            $sql = 'UPDATE melody_sessions SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        $updated = $db->fetch('SELECT * FROM melody_sessions WHERE id = :id', [':id' => $id]);
        $updated['config'] = json_decode($updated['config'], true);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/melody-sessions/{id}
     */
    public function destroy(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT id FROM melody_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Melody session not found');
            return;
        }

        $db->execute('DELETE FROM melody_sessions WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    /**
     * POST /api/v1/melody-sessions/{id}/auto-generate
     * Автогенерация 3 туров + суперигры по тематикам.
     */
    public function autoGenerate(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM melody_sessions WHERE id = :id', [':id' => $id]);
        if (!$session) {
            Response::notFound('Melody session not found');
            return;
        }

        $themeIds = $request->input('theme_ids', []);
        $categoriesPerRound = (int) $request->input('categories_per_round', 4);
        $tracksPerCategory = (int) $request->input('tracks_per_category', 4);
        $supergameTracks = (int) $request->input('supergame_tracks', 7);

        if (empty($themeIds) || !is_array($themeIds)) {
            Response::error('theme_ids array is required', 422);
            return;
        }

        $config = [];

        // Получаем все треки с MIDI из указанных тематик
        $placeholders = implode(',', array_fill(0, count($themeIds), '?'));
        $tracks = $db->fetchAll(
            "SELECT DISTINCT mt.id, mt.title, mt.artist, mt.midi_full_path 
             FROM music_tracks mt 
             JOIN music_track_themes mtt ON mt.id = mtt.music_track_id 
             WHERE mtt.theme_id IN ({$placeholders}) 
               AND mt.has_melody_midi = 1 
               AND mt.midi_full_path IS NOT NULL",
            array_map('intval', $themeIds)
        );

        if (count($tracks) < ($categoriesPerRound * $tracksPerCategory * 2 + $supergameTracks)) {
            Response::error(
                'Not enough tracks with MIDI. Need at least ' . 
                ($categoriesPerRound * $tracksPerCategory * 2 + $supergameTracks) . 
                ', found ' . count($tracks),
                422
            );
            return;
        }

        // Перемешиваем треки
        shuffle($tracks);
        $trackIndex = 0;

        // Тур 1: 4 категории по 4 трека (полные MIDI)
        $round1 = ['name' => 'Тур 1', 'categories' => []];
        for ($cat = 0; $cat < $categoriesPerRound; $cat++) {
            $categoryTracks = [];
            for ($t = 0; $t < $tracksPerCategory; $t++) {
                if ($trackIndex < count($tracks)) {
                    $categoryTracks[] = $tracks[$trackIndex]['id'];
                    $trackIndex++;
                }
            }
            $round1['categories'][] = [
                'name'      => 'Категория ' . ($cat + 1),
                'track_ids' => $categoryTracks,
            ];
        }
        $config['round1'] = $round1;

        // Тур 2: 4 категории по 4 трека (разная стоимость)
        $round2 = ['name' => 'Тур 2', 'categories' => []];
        for ($cat = 0; $cat < $categoriesPerRound; $cat++) {
            $categoryTracks = [];
            for ($t = 0; $t < $tracksPerCategory; $t++) {
                if ($trackIndex < count($tracks)) {
                    $categoryTracks[] = $tracks[$trackIndex]['id'];
                    $trackIndex++;
                }
            }
            $round2['categories'][] = [
                'name'      => 'Категория ' . ($cat + 1),
                'track_ids' => $categoryTracks,
            ];
        }
        $config['round2'] = $round2;

        // Тур 3 (Торги): треки с указанием min/max нот
        $round3 = ['name' => 'Тур 3 (Торги)', 'tracks' => []];
        $tradeTrackCount = $categoriesPerRound * 2; // 8 треков для торгов
        for ($t = 0; $t < $tradeTrackCount; $t++) {
            if ($trackIndex < count($tracks)) {
                $round3['tracks'][] = [
                    'track_id'  => $tracks[$trackIndex]['id'],
                    'min_notes' => 7,
                    'max_notes' => 3,
                ];
                $trackIndex++;
            }
        }
        $config['round3'] = $round3;

        // Суперигра: 7 треков за 30 секунд
        $supergame = ['name' => 'Суперигра', 'track_ids' => [], 'time_limit' => 30];
        for ($t = 0; $t < $supergameTracks; $t++) {
            if ($trackIndex < count($tracks)) {
                $supergame['track_ids'][] = $tracks[$trackIndex]['id'];
                $trackIndex++;
            }
        }
        $config['supergame'] = $supergame;

        // Обновляем сессию
        $db->execute(
            'UPDATE melody_sessions SET config = :config, status = "ready" WHERE id = :id',
            [':config' => json_encode($config, JSON_UNESCAPED_UNICODE), ':id' => $id]
        );

        $updated = $db->fetch('SELECT * FROM melody_sessions WHERE id = :id', [':id' => $id]);
        $updated['config'] = json_decode($updated['config'], true);
        $updated['config'] = $this->enrichConfigWithTrackDetails($updated['config']);

        Response::success($updated);
    }

    // ============================================================
    // Приватные методы
    // ============================================================

    /**
     * Обогатить config деталями треков (название, исполнитель, пути к MIDI).
     */
    private function enrichConfigWithTrackDetails(array $config): array
    {
        $db = Database::getInstance();

        // Собираем все track_ids
        $allTrackIds = [];

        foreach (['round1', 'round2'] as $roundKey) {
            if (isset($config[$roundKey]['categories'])) {
                foreach ($config[$roundKey]['categories'] as $cat) {
                    $allTrackIds = array_merge($allTrackIds, $cat['track_ids'] ?? []);
                }
            }
        }

        if (isset($config['round3']['tracks'])) {
            foreach ($config['round3']['tracks'] as $track) {
                $allTrackIds[] = $track['track_id'];
            }
        }

        if (isset($config['supergame']['track_ids'])) {
            $allTrackIds = array_merge($allTrackIds, $config['supergame']['track_ids']);
        }

        $allTrackIds = array_unique(array_filter($allTrackIds));

        if (empty($allTrackIds)) {
            return $config;
        }

        // Загружаем треки
        $placeholders = implode(',', array_fill(0, count($allTrackIds), '?'));
        $tracks = $db->fetchAll(
            "SELECT id, title, artist, midi_full_path FROM music_tracks WHERE id IN ({$placeholders})",
            array_map('intval', $allTrackIds)
        );

        $tracksMap = [];
        foreach ($tracks as $track) {
            $tracksMap[$track['id']] = $track;
        }

        // Загружаем MIDI-нарезки для всех треков
        $cuts = $db->fetchAll(
            "SELECT music_track_id, note_count, file_path FROM music_track_midi_cuts 
             WHERE music_track_id IN ({$placeholders})",
            array_map('intval', $allTrackIds)
        );

        $cutsMap = [];
        foreach ($cuts as $cut) {
            $cutsMap[$cut['music_track_id']][$cut['note_count']] = $cut['file_path'];
        }

        // Обогащаем config
        foreach (['round1', 'round2'] as $roundKey) {
            if (isset($config[$roundKey]['categories'])) {
                foreach ($config[$roundKey]['categories'] as &$cat) {
                    $cat['tracks'] = [];
                    foreach ($cat['track_ids'] as $trackId) {
                        if (isset($tracksMap[$trackId])) {
                            $cat['tracks'][] = array_merge($tracksMap[$trackId], [
                                'midi_cuts' => $cutsMap[$trackId] ?? [],
                            ]);
                        }
                    }
                }
            }
        }

        if (isset($config['round3']['tracks'])) {
            foreach ($config['round3']['tracks'] as &$track) {
                $trackId = $track['track_id'];
                if (isset($tracksMap[$trackId])) {
                    $track['title'] = $tracksMap[$trackId]['title'];
                    $track['artist'] = $tracksMap[$trackId]['artist'];
                    $track['midi_cuts'] = $cutsMap[$trackId] ?? [];
                }
            }
        }

        if (isset($config['supergame']['track_ids'])) {
            $config['supergame']['tracks'] = [];
            foreach ($config['supergame']['track_ids'] as $trackId) {
                if (isset($tracksMap[$trackId])) {
                    $config['supergame']['tracks'][] = array_merge($tracksMap[$trackId], [
                        'midi_cuts' => $cutsMap[$trackId] ?? [],
                    ]);
                }
            }
        }

        return $config;
    }
}
