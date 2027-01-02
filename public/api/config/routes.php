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
use App\Controllers\UsersController;
use App\Controllers\ThemesController;
use App\Controllers\MusicTracksController;
use App\Controllers\MoviesController;
use App\Controllers\QuizController;
use App\Controllers\LottoController;
use App\Controllers\MelodyController;
use App\Controllers\JeopardyController;
use App\Controllers\VoiceShowController;
use App\Controllers\GameController;
use App\Controllers\MediaController;
use App\Controllers\ExportController;
use App\Controllers\SettingsController;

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
$router->get('/api/v1/settings', [SettingsController::class, 'index']);

// Медиа: дефолтные файлы (публичные)
$router->get('/api/v1/media/default-video', [MediaController::class, 'defaultVideo']);
$router->get('/api/v1/movies/library/stream', [MoviesController::class, 'streamLibraryVideo']);
$router->get('/api/v1/media/default-bg', [MediaController::class, 'defaultBg']);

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

// Шоу Голос: публичные маршруты для игры, Live-микрофона (WebRTC) и жюри
$router->get('/api/v1/game/voice/{session_key}', [VoiceShowController::class, 'publicGameData']);
$router->post('/api/v1/game/voice/{session_key}/mic-signal', [VoiceShowController::class, 'micSignal']);
$router->post('/api/v1/game/voice/{session_key}/performances/{id}/upload-mic-audio', [VoiceShowController::class, 'uploadMicAudio']);
$router->post('/api/v1/game/voice/{session_key}/jury-score', [VoiceShowController::class, 'publicJuryScore']);

// ============================================================
// АВТОРИЗАЦИЯ (публичные маршруты)
// ============================================================

$router->post('/api/v1/auth/login', [AuthController::class, 'login']);
$router->post('/api/v1/auth/forgot-password', [AuthController::class, 'forgotPassword']);
$router->post('/api/v1/auth/reset-password', [AuthController::class, 'resetPassword']);
$router->post('/api/v1/auth/logout', [AuthController::class, 'logout']);
$router->get('/api/v1/auth/check', [AuthController::class, 'check']);
$router->post('/api/v1/auth/jury', [AuthController::class, 'juryAuth']);
$router->post('/api/v1/game/voice/{session_key}/state', [VoiceShowController::class, 'updatePublicGameState']);
$router->get('/api/v1/game/lotto/{session_key}', [LottoController::class, 'publicGameData']);
$router->post('/api/v1/game/lotto/{session_key}/state', [LottoController::class, 'updatePublicGameState']);
// ============================================================
// ЗАЩИЩЁННЫЕ МАРШРУТЫ (требуют Bearer-токен)
// ============================================================

$router->group('/api/v1', function (Router $router) {

    // ---------- Настройки ----------
    $router->put('/settings', [SettingsController::class, 'update']);

    // ---------- Ведущие (пользователи) ----------
    $router->get('/users', [UsersController::class, 'index']);
    $router->post('/users', [UsersController::class, 'store']);
    $router->put('/users/{id}', [UsersController::class, 'update']);
    $router->post('/users/{id}/reset-link', [UsersController::class, 'generateResetLink']);
    $router->delete('/users/{id}', [UsersController::class, 'destroy']);

    // ---------- Медиа ----------
    $router->delete('/media/{type}/{filename}', [MediaController::class, 'delete']);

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
    $router->post('/music-tracks/{id}/upload/track', [MusicTracksController::class, 'uploadTrack']);
    $router->post('/music-tracks/{id}/upload/video', [MusicTracksController::class, 'uploadVideo']);
    $router->post('/music-tracks/{id}/upload/midi', [MusicTracksController::class, 'uploadMidi']);
    $router->post('/music-tracks/{id}/upload/minus', [MusicTracksController::class, 'uploadMinus']);
    $router->post('/music-tracks/{id}/upload/subtitles', [MusicTracksController::class, 'uploadSubtitles']);
    $router->post('/music-tracks/{id}/midi/recut', [MusicTracksController::class, 'recutMidi']);
	$router->post('/music-tracks/{id}/midi/from-vocals', [MusicTracksController::class, 'generateMidiFromVocals']);
    $router->post('/music-tracks/{id}/publish', [MusicTracksController::class, 'publish']);
	$router->post('/music-tracks/{id}/separate-vocal', [MusicTracksController::class, 'separateVocal']);
    $router->get('/music-tracks/{id}/separate-status', [MusicTracksController::class, 'separateStatus']);
    $router->post('/music-tracks/{id}/align-lyrics', [MusicTracksController::class, 'alignLyrics']);
    $router->get('/music-tracks/{id}/align-status', [MusicTracksController::class, 'alignStatus']);
    $router->post('/music-tracks/{id}/search-lrclib', [MusicTracksController::class, 'searchLrclib']);
    $router->delete('/music-tracks/{id}/video', [MusicTracksController::class, 'deleteVideo']);
    $router->post('/music-tracks/preview-vk', [MusicTracksController::class, 'previewVk']);
    $router->post('/music-tracks/create-from-vk', [MusicTracksController::class, 'createFromVk']);
    $router->post('/music-tracks/lookup-metadata', [MusicTracksController::class, 'lookupMetadata']);
    $router->post('/music-tracks/{id}/import-vk', [MusicTracksController::class, 'importVk']);
    $router->get('/music-tracks/{id}/import-vk-status', [MusicTracksController::class, 'importVkStatus']);



    // ---------- Фильмы ----------
    $router->get('/movies', [MoviesController::class, 'index']);
    $router->get('/movies/library/browse', [MoviesController::class, 'browseLibrary']);
    $router->get('/movies/library/probe', [MoviesController::class, 'probeLibraryVideo']);
    $router->get('/movies/{id}', [MoviesController::class, 'show']);
    $router->post('/movies', [MoviesController::class, 'store']);
    $router->put('/movies/{id}', [MoviesController::class, 'update']);
    $router->delete('/movies/{id}', [MoviesController::class, 'destroy']);
    $router->post('/movies/{id}/upload/video', [MoviesController::class, 'uploadVideo']);
    $router->delete('/movies/{id}/video', [MoviesController::class, 'deleteVideo']);
    $router->post('/movies/{id}/cut-video', [MoviesController::class, 'cutVideoServer']);
    $router->get('/movies/{id}/cut-status', [MoviesController::class, 'cutVideoStatus']);
    $router->post('/movies/{id}/upload/screenshot', [MoviesController::class, 'uploadScreenshot']);
    $router->post('/movies/{id}/publish', [MoviesController::class, 'publish']);

    // ---------- Вопросы квиза ----------
    $router->get('/quiz-questions', [QuizController::class, 'listQuestions']);
    $router->post('/quiz-questions/music', [QuizController::class, 'createMusicQuestion']);
    $router->post('/quiz-questions/movie', [QuizController::class, 'createMovieQuestion']);
    $router->put('/quiz-questions/{id}', [QuizController::class, 'updateQuestion']);
    $router->delete('/quiz-questions/{id}', [QuizController::class, 'deleteQuestion']);
    $router->post('/quiz-questions/{id}/upload-media', [QuizController::class, 'uploadQuestionMedia']);
    $router->delete('/quiz-questions/{id}/media', [QuizController::class, 'deleteQuestionMedia']);
    $router->post('/quiz-sessions/{id}/upload-bg', [QuizController::class, 'uploadBackground']);
    $router->post('/quiz-sessions/{id}/upload-victory', [QuizController::class, 'uploadVictoryMedia']);
    $router->post('/quiz-sessions/{id}/upload-bg-music', [QuizController::class, 'uploadBackgroundMusic']);
    $router->delete('/quiz-sessions/{id}/bg-music', [QuizController::class, 'deleteBackgroundMusic']);

    // ---------- Сессии квиза ----------
    $router->get('/quiz-sessions', [QuizController::class, 'listSessions']);
    $router->get('/quiz-sessions/{id}', [QuizController::class, 'showSession']);
    $router->post('/quiz-sessions', [QuizController::class, 'createSession']);
    $router->put('/quiz-sessions/{id}', [QuizController::class, 'updateSession']);
    $router->delete('/quiz-sessions/{id}', [QuizController::class, 'deleteSession']);
    $router->post('/quiz-sessions/{id}/auto-generate', [QuizController::class, 'autoGenerate']);
    $router->get('/quiz-sessions/{id}/print-blanks', [QuizController::class, 'printBlanks']);
    $router->post('/quiz-session-rounds/{id}/questions', [QuizController::class, 'addRoundQuestion']);
    $router->delete('/quiz-session-questions/{id}', [QuizController::class, 'deleteRoundQuestion']);

    // ---------- Лото ----------
    $router->get('/lotto-sessions', [LottoController::class, 'index']);
    $router->get('/lotto-sessions/{id}', [LottoController::class, 'show']);
    $router->post('/lotto-sessions', [LottoController::class, 'store']);
    $router->put('/lotto-sessions/{id}', [LottoController::class, 'update']);
    $router->delete('/lotto-sessions/{id}', [LottoController::class, 'destroy']);
    $router->post('/lotto-sessions/{id}/generate-cards', [LottoController::class, 'generateCards']);
    $router->get('/lotto-sessions/{id}/cards', [LottoController::class, 'listCards']);
    $router->get('/lotto-sessions/{id}/print-cards', [LottoController::class, 'printCards']);
    $router->post('/lotto-sessions/{id}/auto-generate', [LottoController::class, 'autoGenerate']);
    $router->post('/lotto-sessions/{id}/upload-bg', [LottoController::class, 'uploadBackground']);
    $router->post('/lotto-sessions/{id}/upload-victory', [LottoController::class, 'uploadVictoryMedia']);
    $router->post('/lotto-sessions/{id}/upload-bg-music', [LottoController::class, 'uploadBackgroundMusic']);
    $router->delete('/lotto-sessions/{id}/bg-music', [LottoController::class, 'deleteBackgroundMusic']);

    // ---------- Угадай мелодию ----------
    $router->get('/melody-sessions', [MelodyController::class, 'index']);
    $router->get('/melody-sessions/{id}', [MelodyController::class, 'show']);
    $router->post('/melody-sessions', [MelodyController::class, 'store']);
    $router->put('/melody-sessions/{id}', [MelodyController::class, 'update']);
    $router->delete('/melody-sessions/{id}', [MelodyController::class, 'destroy']);
    $router->post('/melody-sessions/{id}/auto-generate', [MelodyController::class, 'autoGenerate']);

    // ---------- Своя игра ----------
    $router->get('/jeopardy-packs', [JeopardyController::class, 'listPacks']);
    $router->get('/jeopardy-packs/{id}', [JeopardyController::class, 'showPack']);
    $router->post('/jeopardy-packs', [JeopardyController::class, 'createPack']);
    $router->put('/jeopardy-packs/{id}', [JeopardyController::class, 'updatePack']);
    $router->delete('/jeopardy-packs/{id}', [JeopardyController::class, 'deletePack']);
    $router->post('/jeopardy-packs/{id}/topics', [JeopardyController::class, 'createTopic']);
    $router->put('/jeopardy-topics/{id}', [JeopardyController::class, 'updateTopic']);
    $router->delete('/jeopardy-topics/{id}', [JeopardyController::class, 'deleteTopic']);
    $router->post('/jeopardy-topics/{id}/questions', [JeopardyController::class, 'createQuestion']);
    $router->put('/jeopardy-questions/{id}', [JeopardyController::class, 'updateQuestion']);
    $router->delete('/jeopardy-questions/{id}', [JeopardyController::class, 'deleteQuestion']);
    $router->post('/jeopardy-packs/{id}/auto-generate', [JeopardyController::class, 'autoGenerate']);

    // ---------- Шоу Голос ----------
    $router->get('/voice-sessions', [VoiceShowController::class, 'index']);
    $router->get('/voice-sessions/{id}', [VoiceShowController::class, 'show']);
    $router->post('/voice-sessions', [VoiceShowController::class, 'store']);
    $router->put('/voice-sessions/{id}', [VoiceShowController::class, 'update']);
    $router->delete('/voice-sessions/{id}', [VoiceShowController::class, 'destroy']);
    $router->post('/voice-sessions/{id}/performances', [VoiceShowController::class, 'createPerformance']);
    $router->put('/voice-performances/{id}', [VoiceShowController::class, 'updatePerformance']);
    $router->delete('/voice-performances/{id}', [VoiceShowController::class, 'deletePerformance']);
    $router->post('/voice-performances/{id}/upload-audio', [VoiceShowController::class, 'uploadAudio']);
    $router->get('/voice-performances/{id}/score-status', [VoiceShowController::class, 'scoreStatus']);
    $router->post('/voice-performances/{id}/jury-score', [VoiceShowController::class, 'addJuryScore']);
    $router->get('/voice-sessions/{id}/leaderboard', [VoiceShowController::class, 'leaderboard']);




    // ---------- Игровые сессии (защищённые операции) ----------
    $router->post('/game-sessions', [GameController::class, 'create']);
    $router->put('/game-sessions/{session_key}/state', [GameController::class, 'updateState']);
    $router->put('/game-sessions/{session_key}/teams', [GameController::class, 'updateTeams']);
    $router->put('/game-sessions/{session_key}/status', [GameController::class, 'updateStatus']);
    $router->post('/game-sessions/{session_key}/jeopardy/answer', [GameController::class, 'jeopardyAnswer']);

    // ---------- Экспорт ----------
    $router->get('/export/quiz-blanks/{session_id}', [ExportController::class, 'quizBlanks']);
    $router->get('/export/lotto-cards/{session_id}', [ExportController::class, 'lottoCards']);
    $router->get('/export/jeopardy/{pack_id}', [ExportController::class, 'jeopardyPack']);

}, [AuthMiddleware::class]);
