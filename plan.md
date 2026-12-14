# 🎵🎬 Музыкальные и Киноигры — Мастер-план проекта

> **Версия документа:** 1.2 (с правками PHP 8.5 + IIS)  
> **Дата:** 2026  
> **Роль документа:** Опорная спецификация для всех этапов разработки  

### Правки окружения (зафиксированы после деплоя Этапа 2)

| # | Правка | Описание |
|---|--------|----------|
| 1 | **PHP 8.5 PDO** | Константы `PDO::MYSQL_ATTR_*` устарели → используем `Pdo\Mysql::*` |
| 2 | **Очищенный web.config** | Убраны `<caching>` и `<requestFiltering>` (заблокированы в IIS `applicationHost.config`). В `<staticContent>` — только нестандартные MIME (`.mid`, `.midi`, `.lrc`, `.srt`) |
| 3 | **Парсинг .env** | Значения со спецсимволами оборачиваются в двойные кавычки. `DB_HOST=127.0.0.1` |
| 4 | **Uploads на отдельном диске** | `UPLOAD_PATH` из `.env` — единственный источник физического пути. В БД — только относительные URL `/uploads/...` |

---

## Содержание

1. [Архитектура и структура директорий](#1-архитектура-и-структура-директорий)
2. [Конфигурация окружения (IIS + PHP + MySQL)](#2-конфигурация-окружения)
3. [Схема базы данных (MySQL 8.0)](#3-схема-базы-данных)
4. [Спецификация REST API](#4-спецификация-rest-api)
5. [Спецификация Python CLI-воркеров](#5-спецификация-python-cli-воркеров)
6. [Архитектура Frontend и печатных форм](#6-архитектура-frontend-и-печатных-форм)
7. [Дорожная карта (Этапы разработки)](#7-дорожная-карта)

---

## 1. Архитектура и структура директорий

### 1.1. Ключевые архитектурные решения

| Решение | Обоснование |
|---------|-------------|
| **Document Root IIS = `public/`** | Папки `api/`, `workers/`, `src/`, `database/`, `.env` находятся на уровень выше и **полностью недоступны из веба** — это защита от случайного раскрытия |
| **Медиафайлы на отдельном диске** | `/uploads` физически на `D:\MediaStorage\...`, подключается в IIS как **Virtual Directory** или NTFS symlink. Путь берётся строго из `.env` (`UPLOAD_PATH`) |
| **Относительные URL в БД** | В MySQL хранятся только относительные пути `/uploads/music/...`, фронтенд обращается к ним напрямую (IIS отдаёт статику) |
| **PHP не использует `DOCUMENT_ROOT` для uploads** | Cross-disk перемещение файлов требует явного указания пути из `.env` |
| **Запись голоса в WAV** | `librosa` на Windows без `ffmpeg` не читает WebM → фронтенд кодирует PCM WAV через Web Audio API |
| **Базовая авторизация** | Админ-панель защищена паролем (Bearer-токен / PHP-сессия). Жюри — по PIN-коду |
| **httpErrors = PassThrough** | Не заменяет JSON-ошибки PHP на HTML — критично для API |

### 1.2. Общее дерево проекта

```
music-kino-games/                     ← КОРЕНЬ ПРОЕКТА (НЕ Document Root!)
│
├── .env                              # Переменные окружения (ВНЕ веб-доступа!)
├── .env.example                      # Шаблон .env
├── composer.json                     # PHP-зависимости (если нужны)
├── package.json                      # Node.js-зависимости для сборки frontend
├── vite.config.js                    # Vite конфиг (output → public/assets/)
├── tailwind.config.js                # Tailwind CSS конфигурация
├── tsconfig.json                     # TypeScript конфиг
│
├── public/                           # ★ DOCUMENT ROOT IIS ★
│   ├── web.config                    # IIS: URL Rewrite, MIME-типы, лимиты
│   ├── index.html                    # Точка входа SPA (собирается из src/)
│   ├── favicon.ico
│   ├── robots.txt
│   │
│   ├── assets/                       # Статические ассеты сборки SPA (JS, CSS)
│   │   ├── app.[hash].js
│   │   └── app.[hash].css
│   │
│   ├── api/                          # ★ PHP Backend (REST API) ★
│   │   ├── index.php                 # Единая точка входа (Front Controller)
│   │   ├── bootstrap.php             # Инициализация: автозагрузка, .env, PDO, роутер
│   │   │
│   │   ├── config/
│   │   │   ├── database.php          # Конфигурация PDO подключения
│   │   │   ├── app.php               # Общие настройки приложения
│   │   │   └── workers.php           # Пути к Python-скриптам, интерпретатор
│   │   │
│   │   └── src/
│   │       ├── Core/
│   │       │   ├── Router.php        # Легковесный роутер (regex-based)
│   │       │   ├── Request.php       # Обёртка над $_GET, $_POST, $_FILES, JSON body
│   │       │   ├── Response.php      # JSON-ответы, HTTP-коды, заголовки
│   │       │   ├── Database.php      # Singleton PDO wrapper
│   │       │   ├── Validator.php     # Валидация входных данных
│   │       │   ├── FileUploader.php  # Безопасная загрузка (IIS + cross-disk)
│   │       │   ├── WorkerRunner.php  # Вызов Python CLI через proc_open
│   │       │   └── Middleware/
│   │       │       ├── CorsMiddleware.php
│   │       │       └── AuthMiddleware.php
│   │       │
│   │       ├── Controllers/
│   │       │   ├── ThemesController.php
│   │       │   ├── MusicTracksController.php
│   │       │   ├── MoviesController.php
│   │       │   ├── QuizController.php
│   │       │   ├── LottoController.php
│   │       │   ├── MelodyController.php
│   │       │   ├── JeopardyController.php
│   │       │   ├── VoiceShowController.php
│   │       │   ├── GameController.php
│   │       │   ├── MediaController.php
│   │       │   └── ExportController.php
│   │       │
│   │       ├── Models/
│   │       │   ├── Theme.php
│   │       │   ├── MusicTrack.php
│   │       │   ├── Movie.php
│   │       │   ├── QuizQuestion.php
│   │       │   ├── JeopardyPack.php
│   │       │   ├── JeopardyTopic.php
│   │       │   ├── JeopardyQuestion.php
│   │       │   ├── LottoSession.php
│   │       │   ├── LottoCard.php
│   │       │   ├── MelodySession.php
│   │       │   ├── VoiceSession.php
│   │       │   └── GameSession.php
│   │       │
│   │       └── Services/
│   │           ├── ThemeService.php
│   │           ├── MusicTrackService.php
│   │           ├── MovieService.php
│   │           ├── QuizService.php
│   │           ├── LottoService.php
│   │           ├── MelodyService.php
│   │           ├── JeopardyService.php
│   │           ├── VoiceShowService.php
│   │           ├── GameSessionService.php
│   │           ├── MidiCutService.php
│   │           ├── MediaService.php
│   │           └── ExportService.php
│   │
│   └── uploads/                      # ★ ВИРТУАЛЬНЫЙ КАТАЛОГ IIS ★
│       │                             # Физически: D:\MediaStorage\music-kino-games\uploads\
│       │                             # Подключается через IIS Virtual Directory или mklink /D
│       ├── music/                    # Полные треки (.mp3) и минусовки (.mp3, .wav)
│       ├── video/                    # Видеоклипы и отрывки фильмов (.mp4)
│       ├── midi/                     # MIDI-файлы (полные и нарезанные)
│       │   ├── full/                 # Оригинальные полные MIDI
│       │   └── cuts/                 # Нарезанные MIDI (3, 4, 5, 6, 7 нот)
│       ├── subtitles/                # Файлы субтитров караоке (.lrc, .srt)
│       ├── screenshots/              # Скриншоты для кино-квиза
│       ├── recordings/               # Записи вокала участников (.wav)
│       ├── default/                  # Дефолтные медиа-заглушки
│       │   ├── default_video.mp4     # Стандартный фоновый видеоряд
│       │   └── default_bg.jpg        # Стандартный фон для экранов
│       └── exports/                  # Экспортированные файлы для печати
│
├── workers/                          # Python CLI-скрипты (ВНЕ веб-доступа!)
│   ├── requirements.txt              # mido, librosa, numpy, scipy, pretty_midi
│   ├── cut_midi.py                   # Нарезка MIDI по количеству нот
│   ├── score_vocal.py                # Оценка вокала (F0 extraction + scoring)
│   └── README.md                     # Документация по воркерам
│
├── src/                              # Frontend исходники (ВНЕ веб-доступа!)
│   ├── main.ts                       # Точка входа SPA
│   ├── App.tsx                       # Корневой компонент с роутингом
│   │
│   ├── admin/                        # Модуль Админ-панели
│   │   ├── pages/
│   │   │   ├── Dashboard.tsx
│   │   │   ├── ThemesPage.tsx
│   │   │   ├── MusicTracksPage.tsx
│   │   │   ├── MusicTrackEditPage.tsx
│   │   │   ├── MoviesPage.tsx
│   │   │   ├── MovieEditPage.tsx
│   │   │   ├── QuizBuilderPage.tsx
│   │   │   ├── LottoBuilderPage.tsx
│   │   │   ├── MelodyBuilderPage.tsx
│   │   │   ├── JeopardyBuilderPage.tsx
│   │   │   ├── VoiceShowBuilderPage.tsx
│   │   │   ├── SettingsPage.tsx
│   │   │   └── LoginPage.tsx
│   │   ├── components/
│   │   │   ├── Layout/
│   │   │   │   ├── Sidebar.tsx
│   │   │   │   └── Header.tsx
│   │   │   ├── MusicTrackForm.tsx
│   │   │   ├── MovieForm.tsx
│   │   │   ├── QuizQuestionEditor.tsx
│   │   │   ├── MidiPlayer.tsx
│   │   │   ├── MidiCutter.tsx
│   │   │   ├── JeopardyGrid.tsx
│   │   │   ├── LottoCardPreview.tsx
│   │   │   ├── PrintQuizBlanks.tsx
│   │   │   ├── PrintLottoCards.tsx
│   │   │   └── FileUpload.tsx
│   │   └── hooks/
│   │       ├── useApi.ts
│   │       ├── useFileUpload.ts
│   │       └── useAuth.ts
│   │
│   ├── game/                         # Модуль Игрового экрана (Проектор)
│   │   ├── pages/
│   │   │   ├── GameSelect.tsx
│   │   │   ├── QuizGameScreen.tsx
│   │   │   ├── LottoGameScreen.tsx
│   │   │   ├── MelodyGameScreen.tsx
│   │   │   ├── JeopardyGameScreen.tsx
│   │   │   └── VoiceShowScreen.tsx
│   │   ├── components/
│   │   │   ├── QuizQuestion.tsx
│   │   │   ├── QuizAnswer.tsx
│   │   │   ├── QuizTimer.tsx
│   │   │   ├── Scoreboard.tsx
│   │   │   ├── LottoBoard.tsx
│   │   │   ├── LottoBall.tsx
│   │   │   ├── MelodyCategory.tsx
│   │   │   ├── MelodyPlayer.tsx
│   │   │   ├── JeopardyBoard.tsx
│   │   │   ├── JeopardyCell.tsx
│   │   │   ├── AuctionModal.tsx
│   │   │   ├── CatInBagModal.tsx
│   │   │   ├── KaraokeSubtitles.tsx
│   │   │   ├── VideoPlayer.tsx
│   │   │   ├── AudioPlayer.tsx
│   │   │   ├── VoiceRecorder.tsx
│   │   │   └── JuryPanel.tsx
│   │   └── hooks/
│   │       ├── useMidiPlayer.ts
│   │       ├── useKaraokeSync.ts
│   │       ├── useVoiceRecorder.ts   # Захват микрофона → PCM WAV
│   │       └── useGameTimer.ts
│   │
│   ├── shared/
│   │   ├── components/
│   │   │   ├── Button.tsx
│   │   │   ├── Modal.tsx
│   │   │   ├── Toast.tsx
│   │   │   ├── Spinner.tsx
│   │   │   └── ConfirmDialog.tsx
│   │   ├── utils/
│   │   │   ├── api.ts                # Fetch-обёртка с относительными путями + auth headers
│   │   │   ├── format.ts
│   │   │   ├── storage.ts
│   │   │   └── wavEncoder.ts         # Кодирование Float32 → PCM WAV (16-bit)
│   │   └── types/
│   │       ├── theme.ts
│   │       ├── music.ts
│   │       ├── movie.ts
│   │       ├── quiz.ts
│   │       ├── lotto.ts
│   │       ├── melody.ts
│   │       ├── jeopardy.ts
│   │       ├── voice.ts
│   │       └── game.ts
│   │
│   └── styles/
│       ├── globals.css
│       ├── print.css                 # @media print для бланков и билетов
│       └── animations.css
│
├── database/                         # SQL-файлы (ВНЕ веб-доступа!)
│   ├── schema.sql                    # Полный дамп структуры БД
│   ├── seed.sql                      # Начальные данные
│   └── migrations/
│       └── 001_initial.sql
│
└── docs/
    ├── deployment.md
    ├── api-examples.md
    └── python-setup.md
```

### 1.3. Принципы организации

| Принцип | Описание |
|---------|----------|
| **Document Root = `public/`** | IIS обслуживает только содержимое `public/`. Всё остальное — недоступно из веба |
| **API внутри public** | `public/api/index.php` — Front Controller для всех `/api/*` запросов |
| **Относительные пути** | Frontend обращается к API через `/api/v1/...` (без домена) |
| **Медиа через IIS напрямую** | Файлы из `/uploads/` отдаются IIS-ом напрямую (виртуальный каталог → диск D:) |
| **Путь к uploads из .env** | PHP использует `UPLOAD_PATH` из `.env`, **никогда** `$_SERVER['DOCUMENT_ROOT']` |
| **Cross-disk move** | `FileUploader` использует `copy()` + `unlink()` вместо `rename()` для cross-disk |
| **Медиа НЕ проксируются через PHP** | IIS отдаёт mp4/mp3/mid напрямую, включая Range-запросы (HTTP 206) |

---

## 2. Конфигурация окружения

### 2.1. web.config (IIS) — `public/web.config`

> **⚠️ Правка v1.2:** Убраны `<caching>` и `<requestFiltering>` (заблокированы в `applicationHost.config` IIS, вызывают 500.19). Лимит загрузки настраивается напрямую в IIS Manager. В `<staticContent>` оставлены только нестандартные MIME-типы (`.mid`, `.midi`, `.lrc`, `.srt`).

```xml
<?xml version="1.0" encoding="UTF-8"?>
<configuration>
  <system.webServer>
    <!-- URL Rewrite -->
    <rewrite>
      <rules>
        <!-- API маршруты → PHP Front Controller -->
        <rule name="API Routes" stopProcessing="true">
          <match url="^api/(.*)$" />
          <conditions logicalGrouping="MatchAll">
            <!-- Не перенаправляем прямые запросы к файлам в api/ (если нужны) -->
            <add input="{REQUEST_FILENAME}" matchType="IsFile" negate="true" />
          </conditions>
          <action type="Rewrite" url="api/index.php" appendQueryString="true" />
        </rule>

        <!-- Прямой доступ к загруженным файлам (Virtual Directory → D:\...) -->
        <rule name="Uploads Direct Access" stopProcessing="true">
          <match url="^uploads/(.*)" />
          <action type="None" />
        </rule>

        <!-- Прямой доступ к статическим ассетам сборки -->
        <rule name="Static Assets" stopProcessing="true">
          <match url="^assets/(.*)" />
          <action type="None" />
        </rule>

        <!-- Прямой доступ к существующим файлам (favicon, robots, etc.) -->
        <rule name="Existing Files" stopProcessing="true">
          <match url=".*" />
          <conditions>
            <add input="{REQUEST_FILENAME}" matchType="IsFile" />
          </conditions>
          <action type="None" />
        </rule>

        <!-- SPA Fallback: всё остальное → index.html -->
        <rule name="SPA Fallback" stopProcessing="true">
          <match url=".*" />
          <conditions logicalGrouping="MatchAll">
            <add input="{REQUEST_FILENAME}" matchType="IsFile" negate="true" />
            <add input="{REQUEST_FILENAME}" matchType="IsDirectory" negate="true" />
          </conditions>
          <action type="Rewrite" url="index.html" />
        </rule>
      </rules>
    </rewrite>

    <!-- Лимит загрузки: 500 МБ (для видео до 5 минут) -->
    <security>
      <requestFiltering>
        <requestLimits maxAllowedContentLength="524288000" />
      </requestFiltering>
    </security>

    <!-- MIME-типы для медиафайлов -->
    <staticContent>
      <remove fileExtension=".mp4" />
      <mimeMap fileExtension=".mp4" mimeType="video/mp4" />
      <remove fileExtension=".mid" />
      <mimeMap fileExtension=".mid" mimeType="audio/midi" />
      <remove fileExtension=".midi" />
      <mimeMap fileExtension=".midi" mimeType="audio/midi" />
      <remove fileExtension=".lrc" />
      <mimeMap fileExtension=".lrc" mimeType="text/plain" />
      <remove fileExtension=".srt" />
      <mimeMap fileExtension=".srt" mimeType="text/plain" />
      <remove fileExtension=".wav" />
      <mimeMap fileExtension=".wav" mimeType="audio/wav" />
      <remove fileExtension=".mp3" />
      <mimeMap fileExtension=".mp3" mimeType="audio/mpeg" />
      <remove fileExtension=".json" />
      <mimeMap fileExtension=".json" mimeType="application/json" />
      <remove fileExtension=".woff2" />
      <mimeMap fileExtension=".woff2" mimeType="font/woff2" />
      <remove fileExtension=".webm" />
      <mimeMap fileExtension=".webm" mimeType="video/webm" />
    </staticContent>

    <!-- Кэширование статики -->
    <caching>
      <profile extension=".js" policy="CacheUntilChange" duration="01:00:00" />
      <profile extension=".css" policy="CacheUntilChange" duration="01:00:00" />
      <profile extension=".mp4" policy="CacheUntilChange" duration="24:00:00" />
      <profile extension=".mp3" policy="CacheUntilChange" duration="24:00:00" />
      <profile extension=".mid" policy="CacheUntilChange" duration="24:00:00" />
      <profile extension=".wav" policy="CacheUntilChange" duration="24:00:00" />
    </caching>

    <!--
      ВАЖНО: existingResponse="PassThrough" — НЕ заменяет ответы PHP.
      Без этого IIS заменяет JSON-ошибки и POST-ответы на HTML-страницу index.html.
      Range-запросы (HTTP 206) для mp4/mp3 работают из коробки для статики IIS
      (включая Virtual Directory), главное — не проксировать медиа через PHP.
    -->
    <httpErrors existingResponse="PassThrough" />
  </system.webServer>
</configuration>
```

### 2.2. Настройка Virtual Directory в IIS

```powershell
# Вариант A: Через IIS Manager
#   1. Выбрать сайт → Правой кнопкой → "Add Virtual Directory"
#   2. Alias: uploads
#   3. Physical path: D:\MediaStorage\music-kino-games\uploads

# Вариант B: Через appcmd
%windir%\system32\inetsrv\appcmd add vdir /app.name:"Default Web Site/music-kino-games/" /path:/uploads /physicalPath:D:\MediaStorage\music-kino-games\uploads

# Вариант C: NTFS Symlink (альтернатива)
mklink /D "C:\inetpub\wwwroot\music-kino-games\public\uploads" "D:\MediaStorage\music-kino-games\uploads"
```

### 2.3. Требования к php.ini

```ini
[PHP]
; Загрузка файлов
upload_max_filesize = 500M
post_max_size = 512M
max_file_uploads = 20
file_uploads = On

; Временная папка (диск C:, PHP сохраняет сюда перед перемещением на D:)
upload_tmp_dir = C:\inetpub\temp\upload

; Таймауты (для обработки больших файлов и вызовов Python)
max_execution_time = 300
max_input_time = 300
memory_limit = 512M

; Сессии
session.gc_maxlifetime = 86400

; Ошибки (production)
display_errors = Off
log_errors = On
error_log = C:\inetpub\logs\php_errors.log

[PDO]
pdo_mysql.default_socket =

[Date]
date.timezone = Europe/Moscow
```

### 2.4. Права доступа (IIS)

| Путь | Расположение | Пользователь | Права |
|------|-------------|-------------|-------|
| `D:\MediaStorage\music-kino-games\uploads\` | Диск D: | `IUSR`, `IIS_IUSRS` | Read, Write, Modify |
| `C:\inetpub\temp\upload\` | Диск C: | `IUSR`, `IIS_IUSRS` | Read, Write |
| `public/api/` | Диск C: | `IUSR` | Read & Execute |
| `workers/` | Диск C: | Пользователь пула приложений | Read & Execute |
| `C:\inetpub\logs\` | Диск C: | `IUSR` | Write (для логов PHP) |

### 2.5. Переменные окружения (.env)

```env
# Database
DB_HOST=localhost
DB_PORT=3306
DB_NAME=music_kino_games
DB_USER=app_user
DB_PASS=secure_password_here
DB_CHARSET=utf8mb4

# Application
APP_ENV=production
APP_DEBUG=false
APP_URL=http://localhost
APP_ADMIN_PASSWORD=your_admin_password_here

# Python
PYTHON_PATH=C:\Python311\python.exe
WORKERS_PATH=C:\inetpub\wwwroot\music-kino-games\workers

# Uploads (ФИЗИЧЕСКИЙ путь на отдельном диске!)
# PHP использует ТОЛЬКО эту переменную, НЕ $_SERVER['DOCUMENT_ROOT']
UPLOAD_PATH=D:\MediaStorage\music-kino-games\uploads

# Default Media (относительные URL для фронтенда)
DEFAULT_VIDEO_URL=/uploads/default/default_video.mp4
DEFAULT_BG_URL=/uploads/default/default_bg.jpg

# Auth
AUTH_TOKEN_SECRET=change_this_to_random_64_char_string
AUTH_TOKEN_TTL=86400
```

### 2.6. Требования к MySQL 8.0

```sql
CREATE DATABASE IF NOT EXISTS music_kino_games
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

### 2.7. Совместимость с PHP 8.5 (PDO MySQL)

> **⚠️ Правка v1.2:** В PHP 8.5 глобальные константы `PDO::MYSQL_ATTR_*` объявлены устаревшими (`Deprecated`). Везде использовать только новые константы пространства имён `Pdo\Mysql::*`:

| Устаревшая константа | Замена (PHP 8.5+) |
|----------------------|-------------------|
| `PDO::MYSQL_ATTR_INIT_COMMAND` | `Pdo\Mysql::ATTR_INIT_COMMAND` |
| `PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT` | `Pdo\Mysql::ATTR_SSL_VERIFY_SERVER_CERT` |

**Не использовать:** `PDO::MYSQL_ATTR_LOCAL_INFILE`, `ATTR_ALLOW_PUBLIC_KEY_RETRIEVAL` (не существует в `mysqlnd`).

В `Database.php` реализована совместимость с обеими версиями PHP:
```php
if (class_exists('Pdo\\Mysql') && defined('Pdo\\Mysql::ATTR_INIT_COMMAND')) {
    $options[\Pdo\Mysql::ATTR_INIT_COMMAND] = $initCommand;
} elseif (defined('PDO::MYSQL_ATTR_INIT_COMMAND')) {
    $options[\PDO::MYSQL_ATTR_INIT_COMMAND] = $initCommand;
}
```

---

## 3. Схема базы данных

### 3.1. Общая диаграмма связей

```
themes ←→ music_tracks (M:N через music_track_themes)
themes ←→ movies (M:N через movie_themes)

music_tracks → music_track_questions (1:N)
music_tracks → music_track_midi_cuts (1:N)
movies → movie_questions (1:N)

jeopardy_packs → jeopardy_topics (1:N)
jeopardy_topics → jeopardy_questions (1:N)
jeopardy_questions → music_tracks | movies (опционально)

quiz_sessions → quiz_session_rounds → quiz_session_questions
lotto_sessions → lotto_cards
melody_sessions (3 тура + суперигра)
voice_sessions → voice_performances → voice_jury_scores
game_sessions (общая таблица сессий)
```

### 3.2. Полный перечень таблиц

---

#### Таблица: `themes`

```sql
CREATE TABLE themes (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(255) NOT NULL,
    slug            VARCHAR(255) NOT NULL UNIQUE,
    description     TEXT NULL,
    color           VARCHAR(7) DEFAULT '#3B82F6',
    icon            VARCHAR(100) NULL,
    sort_order      INT UNSIGNED DEFAULT 0,
    is_active       TINYINT(1) DEFAULT 1,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_slug (slug),
    INDEX idx_active_sort (is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `music_tracks`

```sql
CREATE TABLE music_tracks (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title               VARCHAR(500) NOT NULL,
    artist              VARCHAR(500) NOT NULL,
    album               VARCHAR(500) NULL,
    release_year        SMALLINT UNSIGNED NULL,
    genre               VARCHAR(200) NULL,
    duration_seconds    INT UNSIGNED NULL,

    -- Медиафайлы (относительные URL: /uploads/...)
    full_track_path     VARCHAR(1000) NULL,
    video_clip_path     VARCHAR(1000) NULL,
    midi_full_path      VARCHAR(1000) NULL,
    minus_path          VARCHAR(1000) NULL,
    subtitle_path       VARCHAR(1000) NULL,

    -- Флаги доступности режимов
    has_quiz_questions  TINYINT(1) DEFAULT 0,
    has_lotto_entry     TINYINT(1) DEFAULT 0,
    has_melody_midi     TINYINT(1) DEFAULT 0,
    has_voice_show      TINYINT(1) DEFAULT 0,

    notes               TEXT NULL,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_artist_title (artist(191), title(191)),
    INDEX idx_genre (genre),
    INDEX idx_year (release_year),
    INDEX idx_has_quiz (has_quiz_questions),
    INDEX idx_has_lotto (has_lotto_entry),
    INDEX idx_has_melody (has_melody_midi),
    INDEX idx_has_voice (has_voice_show)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `music_track_themes`

```sql
CREATE TABLE music_track_themes (
    music_track_id  INT UNSIGNED NOT NULL,
    theme_id        INT UNSIGNED NOT NULL,

    PRIMARY KEY (music_track_id, theme_id),
    FOREIGN KEY (music_track_id) REFERENCES music_tracks(id) ON DELETE CASCADE,
    FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE CASCADE,
    INDEX idx_theme (theme_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `music_track_questions`

```sql
CREATE TABLE music_track_questions (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    music_track_id      INT UNSIGNED NOT NULL,
    question_text       TEXT NOT NULL,
    answer_text         VARCHAR(1000) NOT NULL,
    answer_options      JSON NULL,
    answer_type         ENUM('text', 'multiple_choice') DEFAULT 'text',
    timecode_start      DECIMAL(10,2) NULL,
    timecode_end        DECIMAL(10,2) NULL,
    host_comment        TEXT NULL,
    difficulty          TINYINT UNSIGNED DEFAULT 1,
    sort_order          INT UNSIGNED DEFAULT 0,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (music_track_id) REFERENCES music_tracks(id) ON DELETE CASCADE,
    INDEX idx_track (music_track_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `music_track_midi_cuts`

```sql
CREATE TABLE music_track_midi_cuts (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    music_track_id      INT UNSIGNED NOT NULL,
    note_count          TINYINT UNSIGNED NOT NULL,
    file_path           VARCHAR(1000) NOT NULL,
    start_note_offset   INT UNSIGNED DEFAULT 0,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (music_track_id) REFERENCES music_tracks(id) ON DELETE CASCADE,
    UNIQUE KEY uk_track_notes (music_track_id, note_count),
    INDEX idx_note_count (note_count)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `movies`

```sql
CREATE TABLE movies (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title               VARCHAR(500) NOT NULL,
    director            VARCHAR(500) NULL,
    main_cast           TEXT NULL,
    release_year        SMALLINT UNSIGNED NULL,
    genre               VARCHAR(200) NULL,
    imdb_url            VARCHAR(1000) NULL,
    kinopoisk_url       VARCHAR(1000) NULL,
    duration_seconds    INT UNSIGNED NULL,

    video_clip_path     VARCHAR(1000) NULL,
    screenshot_path     VARCHAR(1000) NULL,

    has_quiz_questions  TINYINT(1) DEFAULT 0,
    has_lotto_entry     TINYINT(1) DEFAULT 0,

    notes               TEXT NULL,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_title (title(191)),
    INDEX idx_year (release_year),
    INDEX idx_genre (genre),
    INDEX idx_has_quiz (has_quiz_questions),
    INDEX idx_has_lotto (has_lotto_entry)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `movie_themes`

```sql
CREATE TABLE movie_themes (
    movie_id    INT UNSIGNED NOT NULL,
    theme_id    INT UNSIGNED NOT NULL,

    PRIMARY KEY (movie_id, theme_id),
    FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE,
    FOREIGN KEY (theme_id) REFERENCES themes(id) ON DELETE CASCADE,
    INDEX idx_theme (theme_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `movie_questions`

```sql
CREATE TABLE movie_questions (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    movie_id            INT UNSIGNED NOT NULL,
    question_text       TEXT NOT NULL,
    answer_text         VARCHAR(1000) NOT NULL,
    answer_options      JSON NULL,
    answer_type         ENUM('text', 'multiple_choice') DEFAULT 'text',
    timecode_start      DECIMAL(10,2) NULL,
    timecode_end        DECIMAL(10,2) NULL,
    screenshot_path     VARCHAR(1000) NULL,
    host_comment        TEXT NULL,
    difficulty          TINYINT UNSIGNED DEFAULT 1,
    sort_order          INT UNSIGNED DEFAULT 0,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE,
    INDEX idx_movie (movie_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `jeopardy_packs`

```sql
CREATE TABLE jeopardy_packs (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(500) NOT NULL,
    type            ENUM('music', 'movie') NOT NULL,
    description     TEXT NULL,
    round_number    TINYINT UNSIGNED DEFAULT 1,
    is_active       TINYINT(1) DEFAULT 1,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_type (type),
    INDEX idx_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `jeopardy_topics`

```sql
CREATE TABLE jeopardy_topics (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    jeopardy_pack_id    INT UNSIGNED NOT NULL,
    name                VARCHAR(500) NOT NULL,
    sort_order          TINYINT UNSIGNED DEFAULT 0,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (jeopardy_pack_id) REFERENCES jeopardy_packs(id) ON DELETE CASCADE,
    INDEX idx_pack_sort (jeopardy_pack_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `jeopardy_questions`

```sql
CREATE TABLE jeopardy_questions (
    id                      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    jeopardy_topic_id       INT UNSIGNED NOT NULL,
    value                   SMALLINT UNSIGNED NOT NULL,
    question_text           TEXT NOT NULL,
    answer_text             VARCHAR(1000) NOT NULL,
    special_type            ENUM('normal', 'cat_in_bag', 'auction') DEFAULT 'normal',
    media_type              ENUM('none', 'audio', 'video', 'image') DEFAULT 'none',
    media_path              VARCHAR(1000) NULL,
    linked_music_track_id   INT UNSIGNED NULL,
    linked_movie_id         INT UNSIGNED NULL,
    sort_order              TINYINT UNSIGNED DEFAULT 0,
    is_answered             TINYINT(1) DEFAULT 0,
    created_at              DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (jeopardy_topic_id) REFERENCES jeopardy_topics(id) ON DELETE CASCADE,
    FOREIGN KEY (linked_music_track_id) REFERENCES music_tracks(id) ON DELETE SET NULL,
    FOREIGN KEY (linked_movie_id) REFERENCES movies(id) ON DELETE SET NULL,
    UNIQUE KEY uk_topic_value (jeopardy_topic_id, value),
    INDEX idx_special (special_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `quiz_sessions`

```sql
CREATE TABLE quiz_sessions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(500) NOT NULL,
    type            ENUM('music', 'movie') NOT NULL,
    config          JSON NOT NULL,
    status          ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_type_status (type, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `quiz_session_rounds`

```sql
CREATE TABLE quiz_session_rounds (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    quiz_session_id     INT UNSIGNED NOT NULL,
    round_number        TINYINT UNSIGNED NOT NULL,
    round_name          VARCHAR(255) NULL,
    sort_order          INT UNSIGNED DEFAULT 0,

    FOREIGN KEY (quiz_session_id) REFERENCES quiz_sessions(id) ON DELETE CASCADE,
    INDEX idx_session (quiz_session_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `quiz_session_questions`

```sql
CREATE TABLE quiz_session_questions (
    id                          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    quiz_session_round_id       INT UNSIGNED NOT NULL,
    question_type               ENUM('music', 'movie') NOT NULL,
    source_question_id          INT UNSIGNED NOT NULL,
    sort_order                  INT UNSIGNED DEFAULT 0,

    FOREIGN KEY (quiz_session_round_id) REFERENCES quiz_session_rounds(id) ON DELETE CASCADE,
    INDEX idx_round (quiz_session_round_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `lotto_sessions`

```sql
CREATE TABLE lotto_sessions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(500) NOT NULL,
    type            ENUM('music', 'movie') NOT NULL,
    total_numbers   SMALLINT UNSIGNED DEFAULT 90,
    item_ids        JSON NOT NULL,
    status          ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_type_status (type, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `lotto_cards`

```sql
CREATE TABLE lotto_cards (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    lotto_session_id    INT UNSIGNED NOT NULL,
    card_number         SMALLINT UNSIGNED NOT NULL,
    numbers_grid        JSON NOT NULL,
    is_printed          TINYINT(1) DEFAULT 0,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (lotto_session_id) REFERENCES lotto_sessions(id) ON DELETE CASCADE,
    INDEX idx_session (lotto_session_id),
    UNIQUE KEY uk_session_card (lotto_session_id, card_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `melody_sessions`

Сессии игры «Угадай мелодию» (3 тура + суперигра).

```sql
CREATE TABLE melody_sessions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(500) NOT NULL,
    config          JSON NOT NULL,
    -- Структура config:
    -- {
    --   "round1": { "name": "Тур 1", "categories": [
    --     { "name": "Категория 1", "track_ids": [1, 2, 3, 4] },
    --     ...
    --   ]},
    --   "round2": { "name": "Тур 2", "categories": [...] },
    --   "round3": { "name": "Тур 3 (Торги)", "tracks": [
    --     { "track_id": 5, "min_notes": 7, "max_notes": 3 },
    --     ...
    --   ]},
    --   "supergame": { "name": "Суперигра", "track_ids": [...], "time_limit": 30 }
    -- }
    status          ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `voice_sessions`

```sql
CREATE TABLE voice_sessions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(500) NOT NULL,
    config          JSON NOT NULL,
    jury_pin        CHAR(4) NULL,           -- 4-значный PIN для доступа жюри
    status          ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `voice_performances`

```sql
CREATE TABLE voice_performances (
    id                      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    voice_session_id        INT UNSIGNED NOT NULL,
    participant_name        VARCHAR(255) NOT NULL,
    music_track_id          INT UNSIGNED NOT NULL,
    performance_order       TINYINT UNSIGNED DEFAULT 0,
    ai_score                DECIMAL(4,2) NULL,
    ai_score_details        JSON NULL,
    jury_total_score        DECIMAL(6,2) DEFAULT 0,
    total_score             DECIMAL(6,2) DEFAULT 0,
    recorded_audio_path     VARCHAR(1000) NULL,
    status                  ENUM('pending', 'recording', 'scored') DEFAULT 'pending',
    created_at              DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at              DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (voice_session_id) REFERENCES voice_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (music_track_id) REFERENCES music_tracks(id) ON DELETE CASCADE,
    INDEX idx_session (voice_session_id),
    INDEX idx_participant (participant_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `voice_jury_scores`

```sql
CREATE TABLE voice_jury_scores (
    id                      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    voice_performance_id    INT UNSIGNED NOT NULL,
    juror_name              VARCHAR(255) NOT NULL,
    juror_number            TINYINT UNSIGNED NOT NULL,
    score                   DECIMAL(4,2) NOT NULL,
    comment                 TEXT NULL,
    created_at              DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at              DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (voice_performance_id) REFERENCES voice_performances(id) ON DELETE CASCADE,
    INDEX idx_performance (voice_performance_id),
    UNIQUE KEY uk_performance_juror (voice_performance_id, juror_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `game_sessions`

```sql
CREATE TABLE game_sessions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    session_key     VARCHAR(64) NOT NULL UNIQUE,
    game_type       ENUM('quiz', 'lotto', 'melody', 'jeopardy', 'voice_show') NOT NULL,
    source_id       INT UNSIGNED NOT NULL,
    state           JSON NOT NULL,
    teams           JSON NULL,
    current_step    INT UNSIGNED DEFAULT 0,
    status          ENUM('waiting', 'active', 'paused', 'finished') DEFAULT 'waiting',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_key (session_key),
    INDEX idx_type_status (game_type, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `settings`

```sql
CREATE TABLE settings (
    setting_key     VARCHAR(255) PRIMARY KEY,
    setting_value   TEXT NULL,
    setting_type    ENUM('string', 'number', 'boolean', 'json') DEFAULT 'string',
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

### 3.3. Логика хранения дефолтных медиафайлов

| Ситуация | Логика |
|----------|--------|
| Видео для лото отсутствует (`video_clip_path IS NULL`) | Frontend подставляет `/uploads/default/default_video.mp4` |
| Видео для шоу голос отсутствует | Аналогично — дефолтный фон |
| MIDI не загружен | Трек не участвует в «Угадай мелодию» (`has_melody_midi = 0`) |
| Субтитры не загружены | Караоке-режим недоступен для трека |

---

## 4. Спецификация REST API

### 4.1. Общие принципы

- **Базовый путь:** `/api/v1/`
- **Формат ответов:** JSON (`Content-Type: application/json`)
- **Коды ответов:** 200, 201, 204, 400, 401, 403, 404, 422, 500
- **Загрузка файлов:** `multipart/form-data`
- **Все пути к медиа:** относительные (`/uploads/...`)
- **Авторизация:** Bearer-токен в заголовке `Authorization` для `/admin/*` и чувствительных эндпоинтов

### 4.2. Структура ответа

```json
{
    "success": true,
    "data": { ... },
    "meta": {
        "page": 1,
        "per_page": 20,
        "total": 150
    },
    "errors": null
}
```

### 4.3. Эндпоинты

---

#### Авторизация (`/api/v1/auth`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| POST | `/api/v1/auth/login` | Вход в админку | JSON: `{password}` | `{token, expires_at}` |
| POST | `/api/v1/auth/logout` | Выход | Bearer token | 204 |
| GET | `/api/v1/auth/check` | Проверка токена | Bearer token | `{valid: bool}` |

---

#### Тематики (`/api/v1/themes`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/themes` | Список всех тематик | `?active=1&sort=name` | Массив тем |
| GET | `/api/v1/themes/{id}` | Одна тематика | — | Объект темы |
| POST | `/api/v1/themes` | Создать тематику | JSON | Созданный объект |
| PUT | `/api/v1/themes/{id}` | Обновить тематику | JSON | Обновлённый объект |
| DELETE | `/api/v1/themes/{id}` | Удалить тематику | — | 204 |

---

#### Музыкальные треки (`/api/v1/music-tracks`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/music-tracks` | Список треков | `?page=1&per_page=20&theme_id=1&search=...` | Массив + meta |
| GET | `/api/v1/music-tracks/{id}` | Детали трека | — | Полный объект |
| POST | `/api/v1/music-tracks` | Создать трек | `multipart/form-data` | Созданный объект |
| PUT | `/api/v1/music-tracks/{id}` | Обновить трек | `multipart/form-data` | Обновлённый объект |
| DELETE | `/api/v1/music-tracks/{id}` | Удалить трек | — | 204 |
| POST | `/api/v1/music-tracks/{id}/upload/track` | Загрузить трек (.mp3) | `multipart/form-data` file | `{path}` |
| POST | `/api/v1/music-tracks/{id}/upload/video` | Загрузить видео (.mp4) | `multipart/form-data` file | `{path}` |
| POST | `/api/v1/music-tracks/{id}/upload/midi` | Загрузить MIDI + автонарезка | `multipart/form-data` file | `{full_path, cuts}` |
| POST | `/api/v1/music-tracks/{id}/upload/minus` | Загрузить минусовку | `multipart/form-data` file | `{path}` |
| POST | `/api/v1/music-tracks/{id}/upload/subtitles` | Загрузить субтитры | `multipart/form-data` file | `{path}` |
| POST | `/api/v1/music-tracks/{id}/midi/recut` | Перенарезать MIDI | JSON: `{start_note_offset}` | `{cuts}` |
| GET | `/api/v1/music-tracks/{id}/midi-cuts` | Список нарезок | — | Массив нарезок |

---

#### Фильмы (`/api/v1/movies`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/movies` | Список фильмов | `?page=1&per_page=20&theme_id=1` | Массив + meta |
| GET | `/api/v1/movies/{id}` | Детали фильма | — | Полный объект |
| POST | `/api/v1/movies` | Создать фильм | `multipart/form-data` | Созданный объект |
| PUT | `/api/v1/movies/{id}` | Обновить фильм | `multipart/form-data` | Обновлённый объект |
| DELETE | `/api/v1/movies/{id}` | Удалить фильм | — | 204 |
| POST | `/api/v1/movies/{id}/upload/video` | Загрузить видео (.mp4) | `multipart/form-data` file | `{path}` |
| POST | `/api/v1/movies/{id}/upload/screenshot` | Загрузить скриншот | `multipart/form-data` file | `{path}` |

---

#### Вопросы квиза (`/api/v1/quiz-questions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/quiz-questions` | Список вопросов | `?type=music&track_id=1` | Массив |
| POST | `/api/v1/quiz-questions/music` | Вопрос к треку | JSON | Созданный вопрос |
| POST | `/api/v1/quiz-questions/movie` | Вопрос к фильму | JSON | Созданный вопрос |
| PUT | `/api/v1/quiz-questions/{id}` | Обновить вопрос | JSON | Обновлённый вопрос |
| DELETE | `/api/v1/quiz-questions/{id}` | Удалить вопрос | — | 204 |

---

#### Сборка квиза (`/api/v1/quiz-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/quiz-sessions` | Список сессий | `?type=music&status=draft` | Массив |
| GET | `/api/v1/quiz-sessions/{id}` | Детали сессии | — | Полная сессия |
| POST | `/api/v1/quiz-sessions` | Создать сессию | JSON | Созданная сессия |
| PUT | `/api/v1/quiz-sessions/{id}` | Обновить сессию | JSON | Обновлённая |
| DELETE | `/api/v1/quiz-sessions/{id}` | Удалить сессию | — | 204 |
| POST | `/api/v1/quiz-sessions/{id}/auto-generate` | Автогенерация | JSON: `{theme_ids, rounds}` | Сессия |
| GET | `/api/v1/quiz-sessions/{id}/print-blanks` | Данные для печати | — | JSON для печати |

---

#### Лото (`/api/v1/lotto-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/lotto-sessions` | Список сессий | `?type=music` | Массив |
| GET | `/api/v1/lotto-sessions/{id}` | Детали сессии | — | Полная сессия |
| POST | `/api/v1/lotto-sessions` | Создать сессию | JSON | Созданная |
| PUT | `/api/v1/lotto-sessions/{id}` | Обновить | JSON | Обновлённая |
| DELETE | `/api/v1/lotto-sessions/{id}` | Удалить | — | 204 |
| POST | `/api/v1/lotto-sessions/{id}/generate-cards` | Генерация билетов | JSON: `{count}` | Карточки |
| GET | `/api/v1/lotto-sessions/{id}/cards` | Все билеты | `?page=1` | Массив |
| GET | `/api/v1/lotto-sessions/{id}/print-cards` | Данные для печати | — | JSON |

---

#### Угадай мелодию (`/api/v1/melody-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/melody-sessions` | Список сессий | — | Массив |
| GET | `/api/v1/melody-sessions/{id}` | Детали сессии | — | Полная сессия |
| POST | `/api/v1/melody-sessions` | Создать сессию | JSON | Созданная |
| PUT | `/api/v1/melody-sessions/{id}` | Обновить | JSON | Обновлённая |
| DELETE | `/api/v1/melody-sessions/{id}` | Удалить | — | 204 |
| POST | `/api/v1/melody-sessions/{id}/auto-generate` | Автогенерация | JSON: `{theme_ids}` | Сессия |

---

#### Своя игра (`/api/v1/jeopardy-packs`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/jeopardy-packs` | Список пакетов | `?type=music` | Массив |
| GET | `/api/v1/jeopardy-packs/{id}` | Детали пакета | — | Полный пакет |
| POST | `/api/v1/jeopardy-packs` | Создать пакет | JSON | Созданный |
| PUT | `/api/v1/jeopardy-packs/{id}` | Обновить | JSON | Обновлённый |
| DELETE | `/api/v1/jeopardy-packs/{id}` | Удалить | — | 204 |
| POST | `/api/v1/jeopardy-packs/{id}/topics` | Добавить тему | JSON | Созданная тема |
| PUT | `/api/v1/jeopardy-topics/{id}` | Обновить тему | JSON | Обновлённая |
| DELETE | `/api/v1/jeopardy-topics/{id}` | Удалить тему | — | 204 |
| POST | `/api/v1/jeopardy-topics/{id}/questions` | Добавить вопрос | JSON | Созданный |
| PUT | `/api/v1/jeopardy-questions/{id}` | Обновить вопрос | JSON | Обновлённый |
| DELETE | `/api/v1/jeopardy-questions/{id}` | Удалить вопрос | — | 204 |
| POST | `/api/v1/jeopardy-packs/{id}/auto-generate` | Автогенерация | JSON | Пакет |

---

#### Шоу Голос (`/api/v1/voice-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/voice-sessions` | Список сессий | — | Массив |
| GET | `/api/v1/voice-sessions/{id}` | Детали сессии | — | Полная сессия |
| POST | `/api/v1/voice-sessions` | Создать сессию | JSON | Созданная |
| PUT | `/api/v1/voice-sessions/{id}` | Обновить | JSON | Обновлённая |
| DELETE | `/api/v1/voice-sessions/{id}` | Удалить | — | 204 |
| POST | `/api/v1/voice-sessions/{id}/performances` | Добавить выступление | JSON | Выступление |
| PUT | `/api/v1/voice-performances/{id}` | Обновить | JSON | Обновлённое |
| DELETE | `/api/v1/voice-performances/{id}` | Удалить | — | 204 |
| POST | `/api/v1/voice-performances/{id}/upload-audio` | Записать вокал (.wav) | `multipart/form-data` audio | `{path, ai_score, ai_details}` |
| POST | `/api/v1/voice-performances/{id}/jury-score` | Оценка жюри | JSON: `{juror_name, juror_number, score}` | Обновлённые итоги |
| GET | `/api/v1/voice-sessions/{id}/leaderboard` | Таблица результатов | — | Массив участников |
| POST | `/api/v1/voice-sessions/{id}/jury-auth` | Авторизация жюри по PIN | JSON: `{pin}` | `{token}` |

---

#### Игровые сессии (`/api/v1/game-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| POST | `/api/v1/game-sessions` | Создать сессию | JSON: `{game_type, source_id, teams}` | Сессия + key |
| GET | `/api/v1/game-sessions/{session_key}` | Состояние игры | — | Полное состояние |
| PUT | `/api/v1/game-sessions/{session_key}/state` | Обновить состояние | JSON | Обновлённое |
| PUT | `/api/v1/game-sessions/{session_key}/teams` | Обновить команды | JSON: `{teams}` | Обновлённые |
| PUT | `/api/v1/game-sessions/{session_key}/status` | Сменить статус | JSON: `{status}` | Новый статус |
| POST | `/api/v1/game-sessions/{session_key}/jeopardy/answer` | Ответ в Своей игре | JSON | Обновлённый вопрос |

---

#### Медиа и экспорт (`/api/v1/media`, `/api/v1/export`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/media/default-video` | Дефолтное видео | — | `{path}` |
| DELETE | `/api/v1/media/{type}/{filename}` | Удалить файл | — | 204 |
| GET | `/api/v1/export/quiz-blanks/{session_id}` | Бланки квиза | `?format=html` | HTML |
| GET | `/api/v1/export/lotto-cards/{session_id}` | Билеты лото | `?format=html` | HTML |

---

#### Настройки (`/api/v1/settings`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/settings` | Все настройки | — | Объект |
| PUT | `/api/v1/settings` | Обновить | JSON | Обновлённые |

---

## 5. Спецификация Python CLI-воркеров

### 5.1. Общие принципы вызова из PHP

**Контракт вызова:**
```bash
python workers/cut_midi.py --input <path> --output-dir <dir> --offset <N>
python workers/score_vocal.py --reference <midi_path> --vocal <wav_path> --output-json
```

**Коды возврата:**
| Код | Значение |
|-----|----------|
| 0 | Успех |
| 1 | Ошибка входных параметров |
| 2 | Файл не найден |
| 3 | Ошибка обработки |
| 10 | Зависимость не установлена |

**Формат stdout (JSON):**
```json
{"success": true, "data": { ... }, "error": null}
```

---

### 5.2. `workers/cut_midi.py`

**Аргументы:**
```
--input         Путь к полному MIDI
--output-dir    Директория для нарезок
--track-index   (опц.) Индекс дорожки
--offset        (опц.) Сдвиг стартовой ноты (default: 0)
--notes         (опц.) "3,4,5,6,7" (default)
```

**Алгоритм:**
1. Загрузка MIDI через `mido.MidiFile`
2. Выбор мелодической дорожки (максимум `note_on` с `velocity > 0`, канал ≠ 10)
3. Фильтрация аккордов: одновременные `note_on` → берём самую высокую ноту
4. Применение `--offset`: пропуск первых N событий `note_on`
5. Генерация 5 файлов (3, 4, 5, 6, 7 нот) с сохранением delta times

---

### 5.3. `workers/score_vocal.py`

**Аргументы:**
```
--reference     Путь к эталонному MIDI
--vocal         Путь к записанному вокалу (.wav, PCM 16-bit)
--sample-rate   (опц.) Default: 22050
--output-json   Флаг вывода JSON в stdout
```

**Алгоритм:**
1. Загрузка WAV через `librosa.load` (моно, нормализация, highpass 80 Hz)
2. Извлечение F0: `librosa.pyin(y, fmin=80, fmax=1000)`
3. Конвертация в MIDI-ноты: `69 + 12 * log2(freq / 440)`
4. Эталон из MIDI: `pretty_midi` → массив `(start, end, midi_note)`
5. Выравнивание: `librosa.sequence.dtw` или линейное
6. Формула оценки:

```python
raw_score = pitch_accuracy * 0.5 + timing_accuracy * 0.3 + coverage * 0.2
final_score = round(1 + raw_score * 9, 2)  # диапазон 1-10
```

---

### 5.4. `workers/requirements.txt`

```
mido>=1.3.0
pretty_midi>=0.2.10
librosa>=0.10.0
numpy>=1.24.0
scipy>=1.10.0
soundfile>=0.12.0
```

---

## 6. Архитектура Frontend и печатных форм

### 6.1. Общая структура SPA

| Маршрут | Модуль | Описание |
|---------|--------|----------|
| `/admin/login` | Авторизация | Вход по паролю |
| `/admin/*` | Админ-панель | Управление базой, сборка игр |
| `/game` | Выбор игры | Стартовый экран проектора |
| `/game/quiz/:key` | Квиз | Игровой экран |
| `/game/lotto/:key` | Лото | Игровой экран |
| `/game/melody/:key` | Мелодия | Игровой экран |
| `/game/jeopardy/:key` | Своя игра | Игровое табло |
| `/game/voice/:key` | Шоу Голос | Караоке + запись |
| `/jury/:sessionKey` | Жюри | Мобильная панель (PIN-вход) |

### 6.2. Авторизация

**Админ-панель:**
1. Пользователь вводит пароль на `/admin/login`
2. PHP проверяет `APP_ADMIN_PASSWORD` из `.env`
3. При успехе — генерирует HMAC-токен (`hash_hmac('sha256', $payload, $secret)`)
4. Токен хранится в `localStorage`, отправляется как `Authorization: Bearer <token>`
5. `AuthMiddleware.php` проверяет токен для всех `/api/v1/*` кроме `/auth/login` и публичных game/jury эндпоинтов

**Жюри:**
1. Открывает `/jury/:sessionKey`
2. Вводит 4-значный PIN
3. PHP проверяет `jury_pin` в `voice_sessions`
4. При успехе — выдаёт временный токен с привязкой к сессии

### 6.3. Запись голоса в WAV (Web Audio API)

```typescript
// useVoiceRecorder.ts — запись в PCM WAV (16-bit, 22050 Hz)
// Библиотека librosa на Windows читает только WAV без ffmpeg!

async function recordAsWav(): Promise<Blob> {
    const sampleRate = 22050;
    const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: { sampleRate, channelCount: 1 } 
    });
    
    const audioContext = new AudioContext({ sampleRate });
    const source = audioContext.createMediaStreamSource(stream);
    const processor = audioContext.createScriptProcessor(4096, 1, 1);
    
    const samples: Float32Array[] = [];
    
    processor.onaudioprocess = (e) => {
        samples.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
    
    // Запись → остановка → конвертация Float32 в Int16 WAV
    // Используется wavEncoder.ts (encodeWav(samples, sampleRate))
}
```

### 6.4. MIDI-плеер в браузере

**Библиотека:** Tone.js + `@tonejs/midi`

### 6.5. Караоке-субтитры

**Формат LRC** → парсинг → синхронизация с `HTMLMediaElement.currentTime`

### 6.6. Печатные формы (CSS @media print)

#### 6.6.1. Бланки ответов для Квиза (А6, 4 на А4)

```css
@media print {
    @page {
        size: A4 portrait;
        margin: 10mm;
    }
    
    .print-quiz-blanks {
        display: grid;
        grid-template-columns: 1fr 1fr;
        grid-template-rows: 1fr 1fr;
        gap: 0;
        width: 190mm;
        height: 277mm;
    }
    
    .quiz-blank-card {
        width: 95mm;
        height: 138mm;
        padding: 5mm;
        border: 1px dashed #ccc;
        page-break-inside: avoid;
        box-sizing: border-box;
    }
    
    .quiz-blank-card .team-name {
        font-size: 14pt;
        font-weight: bold;
        border-bottom: 2px solid #000;
        padding-bottom: 3mm;
        margin-bottom: 3mm;
    }
    
    .quiz-blank-card .round-title {
        font-size: 10pt;
        font-weight: bold;
        text-decoration: underline;
    }
    
    .quiz-blank-card .answer-line {
        display: flex;
        align-items: baseline;
        margin: 2mm 0;
        font-size: 10pt;
    }
    
    .quiz-blank-card .answer-line .number {
        width: 8mm;
        font-weight: bold;
    }
    
    .quiz-blank-card .answer-line .line {
        flex: 1;
        border-bottom: 1px solid #999;
        height: 6mm;
    }
    
    body * { visibility: hidden; }
    .print-quiz-blanks, .print-quiz-blanks * { visibility: visible; }
    .print-quiz-blanks { position: absolute; left: 0; top: 0; }
}
```

---

#### 6.6.2. Билеты Лото (А5, 2 на А4, сетка 6×5)

```css
@media print {
    @page {
        size: A4 portrait;
        margin: 10mm;
    }
    
    .print-lotto-cards {
        display: flex;
        flex-direction: column;
        gap: 3mm;
        width: 190mm;
    }
    
    .lotto-card {
        width: 148mm;
        height: 135mm;    /* ★ ИСПРАВЛЕНО: 135mm вместо 120mm ★ */
        padding: 5mm;
        border: 2px solid #000;
        page-break-inside: avoid;
        box-sizing: border-box;
        position: relative;
    }
    
    .lotto-card .card-header {
        text-align: center;
        font-size: 12pt;
        font-weight: bold;
        margin-bottom: 3mm;
    }
    
    .lotto-card .card-number {
        position: absolute;
        top: 3mm;
        right: 5mm;
        font-size: 8pt;
        color: #666;
    }
    
    .lotto-card .grid {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        grid-template-rows: repeat(5, 1fr);
        gap: 1mm;
        width: 100%;
        height: 105mm;
    }
    
    .lotto-card .grid-cell {
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1.5px solid #333;
        font-size: 16pt;
        font-weight: bold;
        border-radius: 2mm;
        background: #fff;
    }
    
    body * { visibility: hidden; }
    .print-lotto-cards, .print-lotto-cards * { visibility: visible; }
    .print-lotto-cards { position: absolute; left: 0; top: 0; }
}
```

---

## 7. Дорожная карта (Этапы разработки)

### Этап 2: SQL-дамп и конфигурации IIS ✅ ЗАВЕРШЁН

| # | Задача | Файлы | Статус |
|---|--------|-------|--------|
| 2.1 | `web.config` для IIS | `public/web.config` | ✅ |
| 2.2 | `.env.example` | `.env.example` | ✅ |
| 2.3 | `schema.sql` | `database/schema.sql` | ✅ |
| 2.4 | `seed.sql` | `database/seed.sql` | ✅ |
| 2.5 | PHP ядро: Front Controller | `public/api/index.php` | ✅ |
| 2.6 | PHP ядро: Bootstrap | `public/api/bootstrap.php` | ✅ |
| 2.7 | PHP ядро: Config | `public/api/config/database.php`, `app.php` | ✅ |
| 2.8 | PHP ядро: Core classes | `public/api/src/Core/Database.php`, `Router.php`, `Request.php`, `Response.php` | ✅ |

**Развёрнуто на:** IIS + PHP 8.5 + MySQL 8.0  
**Эндпоинт `/api/v1/health` отвечает 200 OK** ✅

### Этап 3: PHP API и загрузка файлов (в процессе)

#### Часть 1: Базовые сервисы и справочники ✅ ЗАВЕРШЕНА

| # | Задача | Файлы | Статус |
|---|--------|-------|--------|
| 3.1 | FileUploader (cross-disk, IIS) | `public/api/src/Core/FileUploader.php` | ✅ |
| 3.2 | WorkerRunner (вызов Python) | `public/api/src/Core/WorkerRunner.php` | ✅ |
| 3.3 | AuthMiddleware + AuthController | `public/api/src/Core/Middleware/AuthMiddleware.php`, `Controllers/AuthController.php` | ✅ |
| 3.4 | ThemesController (CRUD) | `public/api/src/Controllers/ThemesController.php` | ✅ |
| 3.5 | MusicTracksController (CRUD + загрузка) | `public/api/src/Controllers/MusicTracksController.php` | ✅ |
| 3.6 | MoviesController (CRUD + загрузка) | `public/api/src/Controllers/MoviesController.php` | ✅ |
| 3.7 | Обновлённые маршруты | `public/api/config/routes.php` | ✅ |
| 3.8 | PHP 8.5 совместимость | `public/api/config/database.php`, `Core/Database.php` | ✅ |

#### Часть 2: Игровые режимы и экспорт ✅ ЗАВЕРШЕНА

| # | Задача | Файлы | Статус |
|---|--------|-------|--------|
| 3.9 | QuizController (вопросы, сессии, автогенерация, печать) | `Controllers/QuizController.php` | ✅ |
| 3.10 | LottoController (сессии, билеты 6×5, печать) | `Controllers/LottoController.php` | ✅ |
| 3.11 | MelodyController (3 тура + суперигра) | `Controllers/MelodyController.php` | ✅ |
| 3.12 | JeopardyController (пакеты, темы, вопросы, спецметки) | `Controllers/JeopardyController.php` | ✅ |
| 3.13 | VoiceShowController (сессии, выступления, ИИ-оценка, жюри) | `Controllers/VoiceShowController.php` | ✅ |
| 3.14 | GameController (состояние, команды, шаги) | `Controllers/GameController.php` | ✅ |
| 3.15 | MediaController, ExportController, SettingsController | `Controllers/Media*.php`, `Export*.php`, `Settings*.php` | ✅ |
| 3.16 | Обновлённые маршруты (все эндпоинты) | `config/routes.php` | ✅ |

**⚠️ Правки PHP 8.5 + Windows/IIS (применены):**
- `FileUploader::moveFile()` — только `copy()` + `unlink()` (без `rename()`)
- `FileUploader::detectMimeType()` — удалён `finfo_close()` (deprecated)
- `WorkerRunner::execute()` — массив в `proc_open()` + `PYTHONIOENCODING=utf-8`

### Этап 4: Python-воркеры ✅ ЗАВЕРШЁН

| # | Задача | Файлы | Статус |
|---|--------|-------|--------|
| 4.1 | `requirements.txt` | `workers/requirements.txt` | ✅ |
| 4.2 | `cut_midi.py` — нарезка MIDI | `workers/cut_midi.py` | ✅ |
| 4.3 | `score_vocal.py` — оценка вокала (октавная инвариантность) | `workers/score_vocal.py` | ✅ |
| 4.4 | `README.md` — инструкция по установке и тестированию | `workers/README.md` | ✅ |

**⚠️ 8 точечных исправлений PHP (применены перед Этапом 4):**
1. `QuizController::autoGenerate` — `:limit` → `?` (исправление HY093)
2. `MusicTracksController::recutMidi` — SELECT → delete файлов → DELETE FROM
3. `GameController::jeopardyAnswer` — вычитание при неверном ответе + `answered_question_ids` в state
4. `VoiceShowController::uploadAudio` — прямой доступ к `$scoreResult['score']`
5. `ThemesController::generateSlug` — транслитерация кириллицы
6. `LottoController::fillToNinety` — `:limit` → `?` (исправление HY093)
7. `JeopardyController::autoGenerate` — один запрос на тему вместо цикла
8. `MediaController::delete` — `midi-full` → `midi/full`, `midi-cuts` → `midi/cuts`

### Этап 5: Админ-панель и печатные формы (в процессе)

#### Часть 1: Каркас, Авторизация, Справочники ✅ ЗАВЕРШЕНА

| # | Задача | Файлы | Статус |
|---|--------|-------|--------|
| 5.1 | Конфигурация проекта | `package.json`, `vite.config.ts`, `tailwind.config.js`, `tsconfig.json`, `postcss.config.js`, `index.html` | ✅ |
| 5.2 | API клиент с авторизацией | `src/shared/utils/api.ts` | ✅ |
| 5.3 | WAV-энкодер для записи вокала | `src/shared/utils/wavEncoder.ts` | ✅ |
| 5.4 | TypeScript-типы для всех сущностей | `src/shared/types/*.ts` (9 файлов) | ✅ |
| 5.5 | Точка входа и роутинг | `src/App.tsx`, `src/main.tsx` | ✅ |
| 5.6 | Стили (Tailwind + Print) | `src/styles/globals.css`, `src/styles/print.css` | ✅ |
| 5.7 | Авторизация (хук + страница) | `src/admin/hooks/useAuth.ts`, `src/admin/pages/LoginPage.tsx` | ✅ |
| 5.8 | Layout (Sidebar, Header, AdminLayout) | `src/admin/components/Layout/*.tsx` | ✅ |
| 5.9 | Dashboard | `src/admin/pages/Dashboard.tsx` | ✅ |
| 5.10 | ThemesPage (полноценный CRUD) | `src/admin/pages/ThemesPage.tsx` | ✅ |

**⚠️ 4 правки Python-воркеров (применены перед Этапом 5):**
1. `cut_midi.py`: `mido.Message` → `mido.MetaMessage` для `set_tempo`
2. `cut_midi.py`: извлечение реальной длительности нот (пары `note_on`/`note_off`), убрано ограничение 100 тиков
3. `score_vocal.py`: компенсация задержки микрофона (±3 сек)
4. `score_vocal.py`: точный расчёт `time_diff` (0.0 при попадании в ноту, расстояние до границ в паузе)

#### Часть 2: Страницы треков, фильмов, сборка квиза/лото (следующая)

### Этап 6: Игровые экраны

---

## Приложение A: Глоссарий

| Термин | Определение |
|--------|-------------|
| **Virtual Directory** | Виртуальный каталог IIS, связывающий URL-путь с физической папкой на другом диске |
| **Cross-disk move** | Перемещение файла между дисками C: и D: (copy + unlink вместо rename) |
| **PassThrough** | Режим httpErrors, при котором IIS не подменяет ответы приложения |
| **F0** | Основной тон (питч) голосового сигнала |
| **DTW** | Dynamic Time Warping — выравнивание временных рядов |

## Приложение B: Чеклист развёртывания

- [ ] IIS с модулем URL Rewrite
- [ ] PHP 8.1+ (php.ini настроен)
- [ ] MySQL 8.0+ (БД создана, schema.sql импортирован)
- [ ] Python 3.9+ (requirements.txt установлен)
- [ ] Virtual Directory `/uploads` → `D:\MediaStorage\...`
- [ ] Права IUSR/IIS_IUSRS на `D:\MediaStorage\...\uploads\`
- [ ] `.env` заполнен (включая UPLOAD_PATH)
- [ ] Frontend собран (`npm run build` → `public/`)
- [ ] `APP_ADMIN_PASSWORD` установлен
- [ ] API отвечает на `GET /api/v1/settings`
- [ ] Тестовая загрузка файла работает

---

*Версия 1.1 — с техническими корректировками для IIS.*
