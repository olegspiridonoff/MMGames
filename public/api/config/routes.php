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
use App\Core\Database;
use App\Core\Middleware\AuthMiddleware;
use App\Controllers\AuthController;
use App\Controllers\ThemesController;
use App\Controllers\MusicTracksController;
use App\Controllers\MoviesController;

// ============================================================
// ПУБЛИЧНЫЕ МАРШРУТЫ (без авторизации)
// ============================================================

// Health Check
$router->get('/api/v1/health', function (Request $request) {
    Response::success([
        'status'    => 'ok',
        'timestamp' => date('c'),
        'php'       => PHP_VERSION,
        'env'       => getenv('APP_ENV') ?: 'unknown',
    ]);
});

// Настройки (публичный GET)
$router->get('/api/v1/settings', function (Request $request) {
    $db = Database::getInstance();
    $settings = $db->fetchAll('SELECT setting_key, setting_value, setting_type FROM settings ORDER BY setting_key');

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

// Медиа: дефолтное видео (публичный)
$router->get('/api/v1/media/default-video', function (Request $request) {
    Response::success([
        'path' => getenv('DEFAULT_VIDEO_URL') ?: '/uploads/default/default_video.mp4',
    ]);
});

// Игровые сессии: публичный GET по ключу (для экрана проектора)
$router->get('/api/v1/game-sessions/{session_key}', function (Request $request, string $session_key) {
    $db = Database::getInstance();

    $session = $db->fetch(
        'SELECT * FROM game_sessions WHERE session_key = :key',
        [':key' => $session_key]
    );

    if (!$session) {
        Response::notFound('Game session not found');
        return;
    }

    $session['state'] = json_decode($session['state'], true);
    $session['teams'] = json_decode($session['teams'] ?? 'null', true);

    Response::success($session);
});

// ============================================================
// АВТОРИЗАЦИЯ (публичные маршруты)
// ============================================================

$router->post('/api/v1/auth/login', [AuthController::class, 'login']);
$router->post('/api/v1/auth/logout', [AuthController::class, 'logout']);
$router->get('/api/v1/auth/check', [AuthController::class, 'check']);
$router->post('/api/v1/auth/jury', [AuthController::class, 'juryAuth']);

// ============================================================
// ЗАЩИЩЁННЫЕ МАРШРУТЫ (требуют Bearer-токен)
// ============================================================

$router->group('/api/v1', function (Router $router) {

    // ---------- Тематики ----------
    $router->get('/themes', [ThemesController::class, 'index']);
    $router->get('/themes/{id}', [ThemesController::class, 'show']);
    $router->post('/themes', [ThemesController::class, 'store']);
    $router->put('/themes/{id}', [ThemesController::class, 'update']);
    $router->delete('/themes/{id}', [ThemesController::class, 'destroy']);

    // ---------- Музыкальные треки ----------
    $router->get('/music-tracks', [MusicTracksController::class, 'index']);
    $router->get('/music-tracks/{id}', [MusicTracksController::class, 'show']);
    $router->get('/music-tracks/{id}/midi-cuts', [MusicTracksController::class, 'getMidiCuts']);
    $router->post('/music-tracks', [MusicTracksController::class, 'store']);
    $router->put('/music-tracks/{id}', [MusicTracksController::class, 'update']);
    $router->delete('/music-tracks/{id}', [MusicTracksController::class, 'destroy']);

    // Загрузка медиа
    $router->post('/music-tracks/{id}/upload/track', [MusicTracksController::class, 'uploadTrack']);
    $router->post('/music-tracks/{id}/upload/video', [MusicTracksController::class, 'uploadVideo']);
    $router->post('/music-tracks/{id}/upload/midi', [MusicTracksController::class, 'uploadMidi']);
    $router->post('/music-tracks/{id}/upload/minus', [MusicTracksController::class, 'uploadMinus']);
    $router->post('/music-tracks/{id}/upload/subtitles', [MusicTracksController::class, 'uploadSubtitles']);
    $router->post('/music-tracks/{id}/midi/recut', [MusicTracksController::class, 'recutMidi']);

    // ---------- Фильмы ----------
    $router->get('/movies', [MoviesController::class, 'index']);
    $router->get('/movies/{id}', [MoviesController::class, 'show']);
    $router->post('/movies', [MoviesController::class, 'store']);
    $router->put('/movies/{id}', [MoviesController::class, 'update']);
    $router->delete('/movies/{id}', [MoviesController::class, 'destroy']);

    // Загрузка медиа
    $router->post('/movies/{id}/upload/video', [MoviesController::class, 'uploadVideo']);
    $router->post('/movies/{id}/upload/screenshot', [MoviesController::class, 'uploadScreenshot']);

    // ---------- Настройки (PUT — защищён) ----------
    $router->put('/settings', function (Request $request) {
        $db = Database::getInstance();
        $data = $request->input();

        if (!is_array($data) || empty($data)) {
            Response::error('No settings provided', 400);
            return;
        }

        foreach ($data as $key => $value) {
            $db->execute(
                'INSERT INTO settings (setting_key, setting_value) VALUES (:key, :value) 
                 ON DUPLICATE KEY UPDATE setting_value = :value2',
                [':key' => $key, ':value' => (string) $value, ':value2' => (string) $value]
            );
        }

        Response::success(['updated' => true]);
    });

}, [AuthMiddleware::class]); // Все маршруты в группе требуют авторизацию
