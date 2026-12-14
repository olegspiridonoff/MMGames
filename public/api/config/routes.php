<?php
/**
 * Определение маршрутов API.
 * Загружается из bootstrap.php.
 *
 * @var \App\Core\Router $router
 */

declare(strict_types=1);

use App\Core\Router;
use App\Core\Request;
use App\Core\Response;

// ============================================================
// Health Check (без авторизации)
// ============================================================

$router->get('/api/v1/health', function (Request $request) {
    Response::success([
        'status'    => 'ok',
        'timestamp' => date('c'),
        'php'       => PHP_VERSION,
        'env'       => getenv('APP_ENV') ?: 'unknown',
    ]);
});

// ============================================================
// Настройки (публичный GET, PUT — с авторизацией)
// ============================================================

$router->get('/api/v1/settings', function (Request $request) {
    $db = \App\Core\Database::getInstance();
    $settings = $db->fetchAll('SELECT setting_key, setting_value, setting_type FROM settings ORDER BY setting_key');
    
    // Преобразуем типы
    $result = [];
    foreach ($settings as $row) {
        $value = $row['setting_value'];
        $result[$row['setting_key']] = match ($row['setting_type']) {
            'number'  => is_numeric($value) ? (str_contains($value, '.') ? (float) $value : (int) $value) : $value,
            'boolean' => filter_var($value, FILTER_VALIDATE_BOOLEAN),
            'json'    => json_decode($value, true) ?? $value,
            default   => $value,
        };
    }
    
    Response::success($result);
});

// ============================================================
// Авторизация (публичные маршруты)
// ============================================================

$router->post('/api/v1/auth/login', function (Request $request) {
    $password = $request->input('password', '');
    $adminPassword = getenv('APP_ADMIN_PASSWORD');
    
    if (empty($adminPassword)) {
        Response::error('Admin password is not configured', 500);
    }
    
    if (!hash_equals($adminPassword, $password)) {
        Response::error('Invalid password', 401);
    }
    
    // Генерируем токен
    $secret = getenv('AUTH_TOKEN_SECRET') ?: 'default_secret_change_me';
    $ttl = (int) (getenv('AUTH_TOKEN_TTL') ?: 86400);
    
    $payload = [
        'role' => 'admin',
        'exp'  => time() + $ttl,
        'iat'  => time(),
    ];
    
    $payloadJson = json_encode($payload);
    $payloadBase64 = base64_encode($payloadJson);
    $signature = hash_hmac('sha256', $payloadBase64, $secret);
    $token = $payloadBase64 . '.' . $signature;
    
    Response::success([
        'token'      => $token,
        'expires_at' => date('c', $payload['exp']),
        'ttl'        => $ttl,
    ]);
});

$router->get('/api/v1/auth/check', function (Request $request) {
    $token = $request->bearerToken();
    
    if ($token === null) {
        Response::success(['valid' => false]);
    }
    
    $parts = explode('.', $token);
    if (count($parts) !== 2) {
        Response::success(['valid' => false]);
    }
    
    [$payloadBase64, $signature] = $parts;
    $secret = getenv('AUTH_TOKEN_SECRET') ?: 'default_secret_change_me';
    $expectedSignature = hash_hmac('sha256', $payloadBase64, $secret);
    
    if (!hash_equals($expectedSignature, $signature)) {
        Response::success(['valid' => false]);
    }
    
    $payload = json_decode(base64_decode($payloadBase64), true);
    
    if (!$payload || ($payload['exp'] ?? 0) < time()) {
        Response::success(['valid' => false]);
    }
    
    Response::success([
        'valid' => true,
        'role'  => $payload['role'] ?? 'unknown',
        'exp'   => $payload['exp'] ?? 0,
    ]);
});

// ============================================================
// Тематики (публичный GET, остальные — с авторизацией)
// ============================================================

$router->get('/api/v1/themes', function (Request $request) {
    $db = \App\Core\Database::getInstance();
    
    $activeOnly = $request->query('active');
    $sort = $request->query('sort', 'sort_order');
    
    $sql = 'SELECT * FROM themes';
    $params = [];
    
    if ($activeOnly !== null) {
        $sql .= ' WHERE is_active = :active';
        $params[':active'] = (int) $activeOnly;
    }
    
    $allowedSorts = ['sort_order', 'name', 'created_at'];
    $sortField = in_array($sort, $allowedSorts) ? $sort : 'sort_order';
    $sql .= " ORDER BY {$sortField} ASC";
    
    $themes = $db->fetchAll($sql, $params);
    
    Response::success($themes);
});

$router->get('/api/v1/themes/{id}', function (Request $request, string $id) {
    $db = \App\Core\Database::getInstance();
    
    $theme = $db->fetch('SELECT * FROM themes WHERE id = :id', [':id' => (int) $id]);
    
    if (!$theme) {
        Response::notFound('Theme not found');
    }
    
    Response::success($theme);
});

// ============================================================
// Музыкальные треки (публичный GET)
// ============================================================

$router->get('/api/v1/music-tracks', function (Request $request) {
    $db = \App\Core\Database::getInstance();
    
    $page = max(1, (int) ($request->query('page', 1)));
    $perPage = min(100, max(1, (int) ($request->query('per_page', 20))));
    $offset = ($page - 1) * $perPage;
    
    $where = [];
    $params = [];
    
    // Фильтр по тематике
    $themeId = $request->query('theme_id');
    if ($themeId !== null) {
        $where[] = 'mt.id IN (SELECT music_track_id FROM music_track_themes WHERE theme_id = :theme_id)';
        $params[':theme_id'] = (int) $themeId;
    }
    
    // Фильтр по наличию вопросов
    $hasQuiz = $request->query('has_quiz');
    if ($hasQuiz !== null) {
        $where[] = 'mt.has_quiz_questions = :has_quiz';
        $params[':has_quiz'] = (int) $hasQuiz;
    }
    
    // Фильтр по наличию MIDI
    $hasMelody = $request->query('has_melody');
    if ($hasMelody !== null) {
        $where[] = 'mt.has_melody_midi = :has_melody';
        $params[':has_melody'] = (int) $hasMelody;
    }
    
    // Поиск
    $search = $request->query('search');
    if ($search !== null && $search !== '') {
        $where[] = '(mt.title LIKE :search OR mt.artist LIKE :search)';
        $params[':search'] = '%' . $search . '%';
    }
    
    $whereClause = !empty($where) ? 'WHERE ' . implode(' AND ', $where) : '';
    
    // Общее количество
    $total = (int) $db->fetchColumn(
        "SELECT COUNT(*) FROM music_tracks mt {$whereClause}",
        $params
    );
    
    // Получаем данные
    $tracks = $db->fetchAll(
        "SELECT mt.* FROM music_tracks mt {$whereClause} ORDER BY mt.artist ASC, mt.title ASC LIMIT :limit OFFSET :offset",
        array_merge($params, [':limit' => $perPage, ':offset' => $offset])
    );
    
    Response::paginated($tracks, $page, $perPage, $total);
});

$router->get('/api/v1/music-tracks/{id}', function (Request $request, string $id) {
    $db = \App\Core\Database::getInstance();
    
    $track = $db->fetch('SELECT * FROM music_tracks WHERE id = :id', [':id' => (int) $id]);
    
    if (!$track) {
        Response::notFound('Music track not found');
    }
    
    // Загружаем связанные тематики
    $themes = $db->fetchAll(
        'SELECT t.* FROM themes t INNER JOIN music_track_themes mtt ON t.id = mtt.theme_id WHERE mtt.music_track_id = :id ORDER BY t.sort_order',
        [':id' => (int) $id]
    );
    $track['themes'] = $themes;
    
    // Загружаем вопросы
    $questions = $db->fetchAll(
        'SELECT * FROM music_track_questions WHERE music_track_id = :id ORDER BY sort_order',
        [':id' => (int) $id]
    );
    $track['questions'] = $questions;
    
    // Загружаем MIDI-нарезки
    $cuts = $db->fetchAll(
        'SELECT * FROM music_track_midi_cuts WHERE music_track_id = :id ORDER BY note_count',
        [':id' => (int) $id]
    );
    $track['midi_cuts'] = $cuts;
    
    Response::success($track);
});

// ============================================================
// Фильмы (публичный GET)
// ============================================================

$router->get('/api/v1/movies', function (Request $request) {
    $db = \App\Core\Database::getInstance();
    
    $page = max(1, (int) ($request->query('page', 1)));
    $perPage = min(100, max(1, (int) ($request->query('per_page', 20))));
    $offset = ($page - 1) * $perPage;
    
    $where = [];
    $params = [];
    
    $themeId = $request->query('theme_id');
    if ($themeId !== null) {
        $where[] = 'm.id IN (SELECT movie_id FROM movie_themes WHERE theme_id = :theme_id)';
        $params[':theme_id'] = (int) $themeId;
    }
    
    $search = $request->query('search');
    if ($search !== null && $search !== '') {
        $where[] = '(m.title LIKE :search OR m.director LIKE :search)';
        $params[':search'] = '%' . $search . '%';
    }
    
    $whereClause = !empty($where) ? 'WHERE ' . implode(' AND ', $where) : '';
    
    $total = (int) $db->fetchColumn(
        "SELECT COUNT(*) FROM movies m {$whereClause}",
        $params
    );
    
    $movies = $db->fetchAll(
        "SELECT m.* FROM movies m {$whereClause} ORDER BY m.title ASC LIMIT :limit OFFSET :offset",
        array_merge($params, [':limit' => $perPage, ':offset' => $offset])
    );
    
    Response::paginated($movies, $page, $perPage, $total);
});

$router->get('/api/v1/movies/{id}', function (Request $request, string $id) {
    $db = \App\Core\Database::getInstance();
    
    $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => (int) $id]);
    
    if (!$movie) {
        Response::notFound('Movie not found');
    }
    
    $themes = $db->fetchAll(
        'SELECT t.* FROM themes t INNER JOIN movie_themes mt ON t.id = mt.theme_id WHERE mt.movie_id = :id ORDER BY t.sort_order',
        [':id' => (int) $id]
    );
    $movie['themes'] = $themes;
    
    $questions = $db->fetchAll(
        'SELECT * FROM movie_questions WHERE movie_id = :id ORDER BY sort_order',
        [':id' => (int) $id]
    );
    $movie['questions'] = $questions;
    
    Response::success($movie);
});

// ============================================================
// Медиа: дефолтное видео
// ============================================================

$router->get('/api/v1/media/default-video', function (Request $request) {
    Response::success([
        'path' => getenv('DEFAULT_VIDEO_URL') ?: '/uploads/default/default_video.mp4',
    ]);
});

// ============================================================
// Игровые сессии: публичный GET по ключу (для экрана проектора)
// ============================================================

$router->get('/api/v1/game-sessions/{session_key}', function (Request $request, string $session_key) {
    $db = \App\Core\Database::getInstance();
    
    $session = $db->fetch(
        'SELECT * FROM game_sessions WHERE session_key = :key',
        [':key' => $session_key]
    );
    
    if (!$session) {
        Response::notFound('Game session not found');
    }
    
    // Декодируем JSON-поля
    $session['state'] = json_decode($session['state'], true);
    $session['teams'] = json_decode($session['teams'] ?? 'null', true);
    
    Response::success($session);
});
