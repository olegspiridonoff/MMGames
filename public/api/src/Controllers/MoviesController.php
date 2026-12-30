<?php
/**
 * MoviesController — CRUD фильмов + загрузка видео и скриншотов.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;
use App\Core\FileUploader;

class MoviesController
{
    /**Методы доступа**/
	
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

    private function canModifyMovie(array $auth, array $movie): bool
    {
        if ($auth['role'] === 'admin') {
            return true;
        }
        return (int) ($movie['created_by_user_id'] ?? 0) === $auth['user_id']
            && (int) ($movie['is_public'] ?? 1) === 0;
    }

    private function denyIfHost(Request $request, string $message = 'Ведущим запрещена работа с видеофайлами'): bool
    {
        $auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host') {
            Response::error($message, 403);
            return true;
        }
        return false;
    }

	
	
	/**
     * GET /api/v1/movies
     * Список фильмов с пагинацией и фильтрами.
     */
    public function index(Request $request): void
    {
        $db = Database::getInstance();

        $page = max(1, (int) $request->query('page', 1));
        $perPage = min(100, max(1, (int) $request->query('per_page', 20)));
        $offset = ($page - 1) * $perPage;

        $where = [];
        $params = [];

        // Фильтр по тематике
        $themeId = $request->query('theme_id');
        if ($themeId !== null) {
            $where[] = 'm.id IN (SELECT movie_id FROM movie_themes WHERE theme_id = :theme_id)';
            $params[':theme_id'] = (int) $themeId;
        }

        // Фильтр по наличию вопросов квиза
        $hasQuiz = $request->query('has_quiz');
        if ($hasQuiz !== null) {
            $where[] = 'm.has_quiz_questions = :has_quiz';
            $params[':has_quiz'] = (int) $hasQuiz;
        }

        // Фильтр по наличию видео для лото
        $hasLotto = $request->query('has_lotto');
        if ($hasLotto !== null) {
            $where[] = 'm.has_lotto_entry = :has_lotto';
            $params[':has_lotto'] = (int) $hasLotto;
        }

        // Поиск по названию/режиссёру
        $search = $request->query('search');
        if ($search !== null && $search !== '') {
            $where[] = '(m.title LIKE :search OR m.director LIKE :search)';
            $params[':search'] = '%' . $search . '%';
        }

        // Фильтр по году
        $year = $request->query('year');
        if ($year !== null) {
            $where[] = 'm.release_year = :year';
            $params[':year'] = (int) $year;
        }

        // Фильтр по жанру
        $genre = $request->query('genre');
        if ($genre !== null && $genre !== '') {
            $where[] = 'm.genre = :genre';
            $params[':genre'] = $genre;
        }
		//Фильтр по роли
		$auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host') {
            $where[] = '(m.is_public = 1 OR m.created_by_user_id = :owner_id)';
            $params[':owner_id'] = $auth['user_id'];
        }

        $whereClause = !empty($where) ? 'WHERE ' . implode(' AND ', $where) : '';

        // Общее количество
        $total = (int) $db->fetchColumn(
            "SELECT COUNT(*) FROM movies m {$whereClause}",
            $params
        );

        // Получаем данные
        $movies = $db->fetchAll(
            "SELECT m.*, u.display_name AS author_name FROM movies m 
             LEFT JOIN users u ON m.created_by_user_id = u.id 
             {$whereClause} ORDER BY m.is_public ASC, m.title ASC LIMIT :limit OFFSET :offset",
            array_merge($params, [':limit' => $perPage, ':offset' => $offset])
        );


        Response::paginated($movies, $page, $perPage, $total);
    }

    /**
     * GET /api/v1/movies/{id}
     * Детали фильма с вопросами и тематиками.
     */
    /**
     * GET /api/v1/movies/{id}
     * Детали фильма с вопросами и тематиками.
     */
    public function show(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);

        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        // Проверка роли пользователя
        $auth = $this->getAuthContext($request);
        if ($auth['role'] === 'host' && (int) $movie['is_public'] !== 1 && (int) $movie['created_by_user_id'] !== $auth['user_id']) {
            Response::error('Нет доступа к приватному фильму другого ведущего', 403);
            return;
        }
        $movie['can_edit'] = $this->canModifyMovie($auth, $movie);

        // Тематики
        $movie['themes'] = $db->fetchAll(
            'SELECT t.* FROM themes t 
             INNER JOIN movie_themes mt ON t.id = mt.theme_id 
             WHERE mt.movie_id = :id 
             ORDER BY t.sort_order',
            [':id' => $id]
        );

        // Вопросы квиза
        $movieQuestions = $db->fetchAll(
            'SELECT * FROM movie_questions WHERE movie_id = :id ORDER BY sort_order',
            [':id' => $id]
        );
        foreach ($movieQuestions as &$mq) {
            $mq['answer_options'] = !empty($mq['answer_options'])
                ? json_decode((string) $mq['answer_options'], true)
                : null;
        }
        unset($mq);
        $movie['questions'] = $movieQuestions;

        Response::success($movie);
    }


    /**
     * POST /api/v1/movies
     * Создать новый фильм.
     */
    public function store(Request $request): void
    {
        $db = Database::getInstance();

        $title = trim((string) $request->input('title', ''));

        if (empty($title)) {
            Response::error('Movie title is required', 422);
            return;
        }

        $director = $request->input('director');
        $mainCast = $request->input('main_cast');
        $releaseYear = $request->input('release_year');
        $genre = $request->input('genre');
        $imdbUrl = $request->input('imdb_url');
        $kinopoiskUrl = $request->input('kinopoisk_url');
        $duration = $request->input('duration_seconds');
        $notes = $request->input('notes');
		        $auth = $this->getAuthContext($request);
        $createdBy = $auth['role'] === 'host' ? $auth['user_id'] : null;
        $isPublic = $auth['role'] === 'host' ? 0 : 1;

        $id = $db->insert(
            'INSERT INTO movies (created_by_user_id, is_public, title, director, main_cast, release_year, genre, duration_seconds, notes) 
             VALUES (:created_by, :is_public, :title, :director, :main_cast, :release_year, :genre, :duration, :notes)',
            [
                ':created_by'   => $createdBy,
                ':is_public'    => $isPublic,
                ':title'        => $title,
                ':director'     => $director,
                ':main_cast'    => $mainCast,
                ':release_year' => $releaseYear !== null && $releaseYear !== '' ? (int) $releaseYear : null,
                ':genre'        => $genre,
                ':duration'     => $duration !== null && $duration !== '' ? (int) $duration : null,
                ':notes'        => $notes,
            ]
        );


        // Привязка тематик
        $themeIds = $request->input('theme_ids', []);
        if (is_array($themeIds) && !empty($themeIds)) {
            $this->syncThemes($id, $themeIds);
        }

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);

        Response::created($movie);
    }

    /**
     * PUT /api/v1/movies/{id}
     * Обновить фильм.
     */
    public function update(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }
        if (!$this->canModifyMovie($this->getAuthContext($request), $movie)) {
            Response::error('Вы можете редактировать только свои личные фильмы', 403);
            return;
        }


        $updates = [];
        $params = [':id' => $id];
		$lottoStart = $request->input('lotto_start_sec');
        if ($lottoStart !== null) {
            $updates[] = 'lotto_start_sec = :lotto_start_sec';
            $params[':lotto_start_sec'] = max(0.0, (float) $lottoStart);
        }


        $fields = [
            'title'            => 'title',
            'director'         => 'director',
            'main_cast'        => 'main_cast',
            'release_year'     => 'release_year',
            'genre'            => 'genre',
            'imdb_url'         => 'imdb_url',
            'kinopoisk_url'    => 'kinopoisk_url',
            'duration_seconds' => 'duration_seconds',
            'notes'            => 'notes',
        ];

        foreach ($fields as $inputKey => $dbColumn) {
            $value = $request->input($inputKey);
            if ($value !== null) {
                if ($inputKey === 'release_year') {
                    $value = $value !== null && $value !== '' ? (int) $value : null;
                } elseif ($inputKey === 'duration_seconds') {
                    $value = $value !== null && $value !== '' ? (int) $value : null;
                } else {
                    $value = trim((string) $value);
                }
                $updates[] = "{$dbColumn} = :{$dbColumn}";
                $params[":{$dbColumn}"] = $value;
            }
        }

        if (!empty($updates)) {
            $sql = 'UPDATE movies SET ' . implode(', ', $updates) . ' WHERE id = :id';
            $db->execute($sql, $params);
        }

        // Синхронизация тематик
        $themeIds = $request->input('theme_ids');
        if (is_array($themeIds)) {
            $this->syncThemes($id, $themeIds);
        }

        $updated = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/movies/{id}
     * Удалить фильм и все связанные медиафайлы.
     */
    public function destroy(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }
        if (!$this->canModifyMovie($this->getAuthContext($request), $movie)) {
            Response::error('Вы можете редактировать только свои личные фильмы', 403);
            return;
        }

        $uploader = new FileUploader();

        // Удаляем медиафайлы
        if (!empty($movie['video_clip_path'])) {
            $uploader->delete($movie['video_clip_path']);
        }
        if (!empty($movie['screenshot_path'])) {
            $uploader->delete($movie['screenshot_path']);
        }

        // Каскадное удаление из БД
        $db->execute('DELETE FROM movies WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    /**
     * POST /api/v1/movies/{id}/upload/video
     * Загрузить видеоотрывок (.mp4).
     */
    public function uploadVideo(Request $request, int $id): void
    {
        if ($this->denyIfHost($request)) {
            return;
        }
        
		$db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('No file uploaded', 400);
            return;
        }

        $uploader = new FileUploader();
        $file = $request->file('file');

        // Удаляем старый файл
        if (!empty($movie['video_clip_path'])) {
            $uploader->delete($movie['video_clip_path']);
        }

        // Загружаем новый
        $result = $uploader->upload($file, 'video', ['mp4', 'webm']);

        // Обновляем БД
        $db->execute(
            'UPDATE movies SET video_clip_path = :path, has_lotto_entry = 1 WHERE id = :id',
            [':path' => $result['url'], ':id' => $id]
        );

        Response::success([
            'path'     => $result['url'],
            'filename' => $result['filename'],
            'size'     => $result['size'],
            'mime'     => $result['mime'],
        ]);
    }
    /**
     * DELETE /api/v1/movies/{id}/video
     * Удалить видеоотрывок фильма.
     */
    public function deleteVideo(Request $request, int $id): void
    {
        if ($this->denyIfHost($request)) {
            return;
        }

        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        if (!empty($movie['video_clip_path'])) {
            $uploader = new FileUploader();
            $uploader->delete($movie['video_clip_path']);
        }

        $db->execute(
            'UPDATE movies SET video_clip_path = NULL, has_lotto_entry = 0 WHERE id = :id',
            [':id' => $id]
        );

        Response::success(['deleted' => true]);
    }

    /**
     * POST /api/v1/movies/{id}/cut-video
     * Запуск фоновой (асинхронной) нарезки фрагмента через FFmpeg без таймаутов IIS.
     */
    public function cutVideoServer(Request $request, int|string $id): void
    {
        if ($this->denyIfHost($request)) {
            return;
        }

        $id = (int) $id;
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }

        $sourcePath = trim((string) $request->input('source_path', ''));
        $parseSec = static function (mixed $val): float {
            if ($val === null || $val === '') {
                return 0.0;
            }
            if (is_numeric($val)) {
                return (float) $val;
            }
            $parts = array_map('floatval', explode(':', (string) $val));
            if (count($parts) === 3) {
                return $parts[0] * 3600 + $parts[1] * 60 + $parts[2];
            }
            if (count($parts) === 2) {
                return $parts[0] * 60 + $parts[1];
            }
            return $parts[0] ?? 0.0;
        };

        $startSec = $request->input('start_sec') !== null
            ? (float) $request->input('start_sec')
            : $parseSec($request->input('start_time'));
        $endSec = $request->input('end_sec') !== null
            ? (float) $request->input('end_sec')
            : $parseSec($request->input('end_time'));
        $duration = $endSec - $startSec;

        if (!is_finite($startSec) || !is_finite($endSec) || $startSec < 0) {
            Response::error('Некорректные границы фрагмента', 422);
            return;
        }
        if ($duration <= 0.5) {
            Response::error('Длительность фрагмента должна быть больше 0.5 секунды', 422);
            return;
        }

        // Путь берётся только из библиотеки MOVIES_LIBRARY_PATH — иначе FFmpeg читал бы любой файл сервера
        $sourceFile = $this->resolveSafeLibraryFile($sourcePath);
        if ($sourceFile === null) {
            Response::error('Исходный видеофайл не найден в папке MOVIES_LIBRARY_PATH', 422);
            return;
        }

        $uploadBase = rtrim(getenv('UPLOAD_PATH') ?: '', '/\\');
        if ($uploadBase === '') {
            Response::error('UPLOAD_PATH не настроен в .env', 500);
            return;
        }

        $videoDir = $uploadBase . DIRECTORY_SEPARATOR . 'video';
        if (!is_dir($videoDir)) {
            mkdir($videoDir, 0755, true);
        }

        $jobId = $id . '_' . time() . '_' . random_int(100, 999);
        $outFilename = 'cut_' . $jobId . '.mp4';
        $outFullPath = $videoDir . DIRECTORY_SEPARATOR . $outFilename;
        $outWebUrl = '/uploads/video/' . $outFilename;
        $jobFile = $videoDir . DIRECTORY_SEPARATOR . 'job_' . $jobId . '.json';
        $doneFlag = $videoDir . DIRECTORY_SEPARATOR . 'job_' . $jobId . '.done';
        $logFile = $videoDir . DIRECTORY_SEPARATOR . 'job_' . $jobId . '.log';

        file_put_contents($jobFile, json_encode([
            'status'       => 'processing',
            'movie_id'     => $id,
            'out_full'     => $outFullPath,
            'out_url'      => $outWebUrl,
            'out_filename' => $outFilename,
            'done_flag'    => $doneFlag,
            'log_file'     => $logFile,
        ], JSON_UNESCAPED_UNICODE));

        $ffmpegBin = getenv('FFMPEG_PATH') ?: 'ffmpeg';

        // Аргументы передаются массивом (CreateProcess напрямую, без cmd.exe и .bat-файлов)
        $ffmpegArgs = [
            '-y',
            '-hide_banner',
            '-loglevel', 'error',
            '-ss', (string) $startSec,
            '-i', $sourceFile,
            '-t', (string) $duration,
            '-threads', '0',
            '-vf', "scale='min(1280,iw)':-2",
            '-c:v', 'libx264',
            '-preset', 'ultrafast',
            '-crf', '24',
            '-c:a', 'aac',
            '-b:a', '128k',
            '-movflags', '+faststart',
            $outFullPath,
        ];

        $descriptors = [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ];

        if (stripos(PHP_OS_FAMILY, 'Windows') !== false) {
            $psQuote = static fn (string $value): string => "'" . str_replace("'", "''", $value) . "'";

            // Start-Process принимает строку аргументов как есть, поэтому кавычки расставляем по правилам CommandLineToArgvW
            $escapeWinArg = static function (string $arg): string {
                $escaped = '';
                $backslashes = 0;
                foreach (str_split($arg) as $char) {
                    if ($char === '\\') {
                        $backslashes++;
                        continue;
                    }
                    $escaped .= $char === '"'
                        ? str_repeat('\\', $backslashes * 2 + 1) . '"'
                        : str_repeat('\\', $backslashes) . $char;
                    $backslashes = 0;
                }
                return '"' . $escaped . str_repeat('\\', $backslashes * 2) . '"';
            };

            $argLine = implode(' ', array_map($escapeWinArg, $ffmpegArgs));

            // Внутренний скрипт ждёт FFmpeg и пишет код возврата в done-флаг
            $innerScript = sprintf(
                '$p = $null; try { $p = Start-Process -FilePath %s -ArgumentList %s -Wait -PassThru -RedirectStandardError %s } catch {};' .
                ' $code = if ($p) { $p.ExitCode } else { -1 }; Set-Content -LiteralPath %s -Value $code',
                $psQuote($ffmpegBin),
                $psQuote($argLine),
                $psQuote($logFile),
                $psQuote($doneFlag)
            );
            $innerEncoded = base64_encode(mb_convert_encoding($innerScript, 'UTF-16LE', 'UTF-8'));

            // Внешний скрипт завершается сразу, поэтому запрос не ждёт окончания кодирования
            $outerScript = sprintf(
                'Start-Process -FilePath %s -ArgumentList @(%s) -WindowStyle Hidden',
                $psQuote('powershell.exe'),
                implode(',', array_map($psQuote, [
                    '-NoProfile',
                    '-NonInteractive',
                    '-ExecutionPolicy',
                    'Bypass',
                    '-EncodedCommand',
                    $innerEncoded,
                ]))
            );

            $process = @proc_open(
                [
                    'powershell.exe',
                    '-NoProfile',
                    '-NonInteractive',
                    '-ExecutionPolicy',
                    'Bypass',
                    '-EncodedCommand',
                    base64_encode(mb_convert_encoding($outerScript, 'UTF-16LE', 'UTF-8')),
                ],
                $descriptors,
                $pipes
            );
            if (!is_resource($process)) {
                @unlink($jobFile);
                Response::error('Не удалось запустить фоновую нарезку видео', 500);
                return;
            }
            fclose($pipes[0]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            proc_close($process);
        } else {
            $outLog = $logFile . '.out';
            $process = @proc_open(
                $ffmpegArgs,
                [
                    0 => ['pipe', 'r'],
                    1 => ['file', $outLog, 'w'],
                    2 => ['file', $logFile, 'w'],
                ],
                $pipes
            );
            if (!is_resource($process)) {
                @unlink($jobFile);
                Response::error('Не удалось запустить фоновую нарезку видео', 500);
                return;
            }
            fclose($pipes[0]);
            file_put_contents($doneFlag, (string) proc_close($process));
            @unlink($outLog);
        }

        Response::success([
            'status' => 'processing',
            'job_id' => $jobId,
        ]);
    }

    /**
     * GET /api/v1/movies/{id}/cut-status?job_id=...
     * Проверка готовности фоновой нарезки видео.
     */
    public function cutVideoStatus(Request $request, int|string $id): void
    {
        $id = (int) $id;
        $jobId = preg_replace('/[^a-zA-Z0-9_]/', '', (string) $request->query('job_id', ''));
        $uploadBase = rtrim(getenv('UPLOAD_PATH') ?: '', '/\\');
        $videoDir = $uploadBase . DIRECTORY_SEPARATOR . 'video';
        $jobFile = $videoDir . DIRECTORY_SEPARATOR . 'job_' . $jobId . '.json';

        if ($jobId === '' || !file_exists($jobFile)) {
            Response::notFound('Задача нарезки не найдена');
            return;
        }

        $job = json_decode((string) file_get_contents($jobFile), true);
        $doneFlag = $job['done_flag'] ?? '';

        // Ещё выполняется
        if ($doneFlag === '' || !file_exists($doneFlag)) {
            Response::success(['status' => 'processing']);
            return;
        }

        $exitCode = (int) trim((string) file_get_contents($doneFlag));
        $outFull = $job['out_full'] ?? '';
        $outUrl = $job['out_url'] ?? '';
        $logFile = $job['log_file'] ?? '';
        // bat_file остался только в задачах, созданных до перехода на запуск без cmd.exe
        $batFile = (string) ($job['bat_file'] ?? '');

        $errText = file_exists($logFile) ? trim((string) file_get_contents($logFile)) : '';

        // Очищаем служебные файлы задачи
        @unlink($jobFile);
        @unlink($doneFlag);
        @unlink($logFile);
        if ($batFile !== '') {
            @unlink($batFile);
        }

        if ($exitCode !== 0 || !file_exists($outFull) || filesize($outFull) === 0) {
            Response::success([
                'status' => 'error',
                'error'  => 'Ошибка FFmpeg: ' . ($errText ?: "код {$exitCode}"),
            ]);
            return;
        }

        $db = Database::getInstance();
        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if ($movie && !empty($movie['video_clip_path']) && $movie['video_clip_path'] !== $outUrl) {
            try {
                $uploader = new FileUploader();
                $uploader->delete($movie['video_clip_path']);
            } catch (\Throwable) {
                // Игнорируем блокировку старого файла на Windows
            }
        }

        $db->execute(
            'UPDATE movies SET video_clip_path = :path, has_lotto_entry = 1 WHERE id = :id',
            [':path' => $outUrl, ':id' => $id]
        );

        Response::success([
            'status'   => 'done',
            'path'     => $outUrl,
            'filename' => $job['out_filename'] ?? '',
        ]);
    }


    /**
     * GET /api/v1/movies/library/stream?path=...&start=...&token=...
     * Живой предпросмотр видеофайла (AVI, MKV, MP4) в браузере через FFmpeg.
     */
    public function streamLibraryVideo(Request $request): void
    {
        $token = (string) $request->query('token', '');
        if ($token === '' || \App\Core\Middleware\AuthMiddleware::validateToken($token) === null) {
            Response::unauthorized('Invalid token');
            return;
        }

        $filePath = $this->resolveSafeLibraryFile((string) $request->query('path', ''));
        if ($filePath === null) {
            Response::error('File not found', 404);
            return;
        }

        $startSec = max(0, (float) $request->query('start', 0));
        $ffmpegBin = getenv('FFMPEG_PATH') ?: 'ffmpeg';

        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        @set_time_limit(0);

        header('Content-Type: video/mp4');
        header('Cache-Control: no-cache, no-store, must-revalidate');

        $cmd = [
            $ffmpegBin,
            '-ss', (string) $startSec,
            '-i', $filePath,
            '-c:v', 'libx264',
            '-preset', 'ultrafast',
            '-crf', '28',
            '-vf', 'scale=-2:480',
            '-c:a', 'aac',
            '-b:a', '96k',
            '-f', 'mp4',
            '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
            'pipe:1',
        ];

        $descriptors = [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ];

        $process = @proc_open($cmd, $descriptors, $pipes);
        if (!is_resource($process)) {
            exit;
        }

        fclose($pipes[0]);
        fclose($pipes[2]);

        while (!feof($pipes[1])) {
            $chunk = fread($pipes[1], 65536);
            if ($chunk === false || $chunk === '') {
                break;
            }
            echo $chunk;
            flush();
            if (connection_aborted()) {
                break;
            }
        }

        fclose($pipes[1]);
        @proc_terminate($process);
        @proc_close($process);
        exit;
    }

    private function normalizeLogicalPath(string $path): string
    {
        $path = str_replace(['/', '\\'], DIRECTORY_SEPARATOR, trim($path));
        $prefix = '';
        if (preg_match('/^[a-zA-Z]:\\\\/', $path)) {
            $prefix = strtoupper(substr($path, 0, 2)) . DIRECTORY_SEPARATOR;
            $path = substr($path, 3);
        } elseif (str_starts_with($path, '\\\\')) {
            $prefix = '\\\\';
            $path = substr($path, 2);
        } elseif (str_starts_with($path, DIRECTORY_SEPARATOR)) {
            $prefix = DIRECTORY_SEPARATOR;
            $path = substr($path, 1);
        }

        $parts = [];
        foreach (explode(DIRECTORY_SEPARATOR, $path) as $seg) {
            if ($seg === '' || $seg === '.') {
                continue;
            }
            if ($seg === '..') {
                array_pop($parts);
                continue;
            }
            $parts[] = $seg;
        }
        return $prefix . implode(DIRECTORY_SEPARATOR, $parts);
    }

    private function isWithinRoot(string $candidate, string $root): bool
    {
        $cLower = mb_strtolower(rtrim($candidate, DIRECTORY_SEPARATOR), 'UTF-8');
        $rLower = mb_strtolower(rtrim($root, DIRECTORY_SEPARATOR), 'UTF-8');
        return $cLower === $rLower || str_starts_with($cLower, $rLower . DIRECTORY_SEPARATOR);
    }

    private function resolveSafeLibraryFile(string $rawPath): ?string
    {
        $rootRaw = trim((string) (getenv('MOVIES_LIBRARY_PATH') ?: ''));
        if ($rootRaw === '' || $rawPath === '') {
            return null;
        }
        $rootNorm = $this->normalizeLogicalPath($rootRaw);
        $fileNorm = $this->normalizeLogicalPath($rawPath);

        if (!$this->isWithinRoot($fileNorm, $rootNorm) || !is_file($fileNorm)) {
            return null;
        }
        return $fileNorm;
    }



    /**
     * GET /api/v1/movies/library/probe?path=...
     * Определить общую длительность видеофайла без риска 500 на кириллице.
     */
    public function probeLibraryVideo(Request $request): void
    {
        if ($this->denyIfHost($request)) {
            return;
        }

        try {
            $rawPath = (string) $request->query('path', '');
            $filePath = $this->resolveSafeLibraryFile($rawPath);
            if ($filePath === null) {
                Response::success(['duration' => 0, 'error' => 'File not found']);
                return;
            }

            $ffmpegBin = getenv('FFMPEG_PATH') ?: 'ffmpeg';
            $durationSec = 0.0;

            $descriptors = [
                0 => ['pipe', 'r'],
                1 => ['pipe', 'w'],
                2 => ['pipe', 'w'],
            ];

            // Пробуем ffprobe
            $ffprobeBin = preg_replace('/ffmpeg(\.exe)?$/i', 'ffprobe$1', $ffmpegBin);
            if ($ffprobeBin && $ffprobeBin !== $ffmpegBin) {
                $p = @proc_open(
                    [
                        $ffprobeBin,
                        '-v', 'error',
                        '-show_entries', 'format=duration',
                        '-of', 'default=noprint_wrappers=1:nokey=1',
                        $filePath,
                    ],
                    $descriptors,
                    $pipes
                );
                if (is_resource($p)) {
                    fclose($pipes[0]);
                    fclose($pipes[2]);
                    $out = trim((string) stream_get_contents($pipes[1]));
                    fclose($pipes[1]);
                    @proc_close($p);

                    if (is_numeric($out) && (float) $out > 0) {
                        $durationSec = (float) $out;
                    }
                }
            }

            // Фолбэк через ffmpeg -i
            if ($durationSec <= 0) {
                $process = @proc_open([$ffmpegBin, '-hide_banner', '-i', $filePath], $descriptors, $pipes);
                if (is_resource($process)) {
                    fclose($pipes[0]);
                    fclose($pipes[1]);
                    $stderr = (string) stream_get_contents($pipes[2]);
                    fclose($pipes[2]);
                    @proc_close($process);

                    if (preg_match('/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i', $stderr, $m)) {
                        $durationSec = (int) $m[1] * 3600 + (int) $m[2] * 60 + (float) $m[3];
                    }
                }
            }

            Response::success(['duration' => round($durationSec, 1)]);
        } catch (\Throwable $e) {
            Response::success(['duration' => 0, 'error' => $e->getMessage()]);
        }
    }




    /**
     * POST /api/v1/movies/{id}/upload/screenshot
     * Загрузить скриншот (.jpg/.png/.webp).
     */
    public function uploadScreenshot(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $movie = $db->fetch('SELECT * FROM movies WHERE id = :id', [':id' => $id]);
        if (!$movie) {
            Response::notFound('Movie not found');
            return;
        }
        if (!$this->canModifyMovie($this->getAuthContext($request), $movie)) {
            Response::error('Вы можете редактировать только свои личные фильмы', 403);
            return;
        }

        if (!$request->hasFile('file')) {
            Response::error('No file uploaded', 400);
            return;
        }

        $uploader = new FileUploader();
        $file = $request->file('file');

        if (!empty($movie['screenshot_path'])) {
            $uploader->delete($movie['screenshot_path']);
        }

        $result = $uploader->upload($file, 'screenshots', ['jpg', 'jpeg', 'png', 'webp']);

        $db->execute(
            'UPDATE movies SET screenshot_path = :path WHERE id = :id',
            [':path' => $result['url'], ':id' => $id]
        );

        Response::success([
            'path'     => $result['url'],
            'filename' => $result['filename'],
            'size'     => $result['size'],
            'mime'     => $result['mime'],
        ]);
    }

    /**
     * GET /api/v1/movies/library/browse?dir=...
     * Обзор папок и видеофайлов внутри MOVIES_LIBRARY_PATH (включая симлинки/junction).
     */
    public function browseLibrary(Request $request): void
    {
        if ($this->denyIfHost($request)) {
            return;
        }

        $rootRaw = trim((string) (getenv('MOVIES_LIBRARY_PATH') ?: ''));
        if ($rootRaw === '') {
            Response::error('Переменная MOVIES_LIBRARY_PATH не задана в .env', 422);
            return;
        }

        $rootNorm = $this->normalizeLogicalPath($rootRaw);
        if (!is_dir($rootNorm)) {
            Response::error('Папка MOVIES_LIBRARY_PATH не найдена на сервере: ' . $rootRaw, 422);
            return;
        }

        $relDir = trim((string) $request->query('dir', ''), "/\\ \t\n\r\0\x0B");
        $targetPath = $relDir === ''
            ? $rootNorm
            : $this->normalizeLogicalPath($rootNorm . DIRECTORY_SEPARATOR . $relDir);

        if (!$this->isWithinRoot($targetPath, $rootNorm) || !is_dir($targetPath)) {
            Response::error('Некорректный или недоступный путь к папке', 403);
            return;
        }

        $currentRel = ltrim(substr($targetPath, strlen($rootNorm)), '/\\');
        $currentRelUnix = str_replace('\\', '/', $currentRel);

        $folders = [];
        $files = [];
        $videoExts = ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'm4v', 'ts', 'mpg', 'mpeg'];

        $entries = @scandir($targetPath) ?: [];
        foreach ($entries as $entry) {
            if ($entry === '.' || $entry === '..') {
                continue;
            }
            $full = $targetPath . DIRECTORY_SEPARATOR . $entry;
            if (is_dir($full)) {
                $folders[] = [
                    'name'     => $entry,
                    'rel_path' => $currentRelUnix === '' ? $entry : $currentRelUnix . '/' . $entry,
                ];
            } elseif (is_file($full)) {
                $ext = strtolower(pathinfo($entry, PATHINFO_EXTENSION));
                if (in_array($ext, $videoExts, true)) {
                    $sizeBytes = @filesize($full) ?: 0;
                    $files[] = [
                        'name'      => $entry,
                        'full_path' => $full,
                        'ext'       => $ext,
                        'size_mb'   => round($sizeBytes / 1048576, 1),
                    ];
                }
            }
        }

        usort($folders, fn($a, $b) => strnatcasecmp($a['name'], $b['name']));
        usort($files, fn($a, $b) => strnatcasecmp($a['name'], $b['name']));

        Response::success([
            'root_path'   => $rootNorm,
            'current_dir' => $currentRelUnix,
            'folders'     => $folders,
            'files'       => $files,
        ]);
    }

    // ============================================================
    // Приватные методы
    // ============================================================

    /**
     * Синхронизация тематик.
     */
    private function syncThemes(int $movieId, array $themeIds): void
    {
        $db = Database::getInstance();

        // Удаляем все текущие связи
        $db->execute('DELETE FROM movie_themes WHERE movie_id = :id', [':id' => $movieId]);

        // Добавляем новые
        foreach ($themeIds as $themeId) {
            $themeId = (int) $themeId;
            if ($themeId > 0) {
                $db->execute(
                    'INSERT INTO movie_themes (movie_id, theme_id) VALUES (:movie_id, :theme_id)',
                    [':movie_id' => $movieId, ':theme_id' => $themeId]
                );
            }
        }
    }
	
	    /**
     * POST /api/v1/movies/{id}/publish
     * Перенести личный фильм ведущего в общий пул (только admin).
     */
    public function publish(Request $request, int|string $id): void
    {
        $auth = $this->getAuthContext($request);
        if ($auth['role'] !== 'admin') {
            Response::error('Только администратор может переносить фильмы в общий пул', 403);
            return;
        }

        $db = Database::getInstance();
        $db->execute('UPDATE movies SET is_public = 1 WHERE id = :id', [':id' => (int) $id]);
        Response::success(['is_public' => 1]);
    }
}
