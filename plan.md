# 🎵🎬 Музыкальные и Киноигры — Мастер-план проекта

> **Версия документа:** 1.0  
> **Дата:** 2026  
> **Роль документа:** Опорная спецификация для всех этапов разработки  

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

### 1.1. Общее дерево проекта

```
music-kino-games/
│
├── web.config                      # IIS: URL Rewrite, MIME-типы, лимиты загрузки
├── .env                            # Переменные окружения (DB credentials, paths)
├── .env.example                    # Шаблон .env
├── composer.json                   # PHP-зависимости (если нужны)
├── package.json                    # Node.js-зависимости для сборки frontend
├── vite.config.js                  # Vite конфиг для сборки React/Vue SPA
├── tailwind.config.js              # Tailwind CSS конфигурация
├── tsconfig.json                   # TypeScript конфиг
│
├── public/                         # Корневая директория IIS (Document Root)
│   ├── index.html                  # Точка входа SPA (собирается из src/)
│   ├── favicon.ico
│   ├── robots.txt
│   │
│   ├── assets/                     # Статические ассеты сборки SPA (JS, CSS)
│   │   ├── app.[hash].js
│   │   └── app.[hash].css
│   │
│   └── uploads/                    # Загруженные пользователем медиафайлы
│       ├── music/                  # Полные треки (.mp3) и минусовки (.mp3, .wav)
│       ├── video/                  # Видеоклипы и отрывки фильмов (.mp4)
│       ├── midi/                   # MIDI-файлы (полные и нарезанные)
│       │   ├── full/               # Оригинальные полные MIDI
│       │   └── cuts/               # Нарезанные MIDI (3, 4, 5, 6, 7 нот)
│       ├── subtitles/              # Файлы субтитров караоке (.lrc, .srt)
│       ├── screenshots/            # Скриншоты для кино-квиза
│       ├── default/                # Дефолтные медиа-заглушки
│       │   ├── default_video.mp4   # Стандартный фоновый видеоряд для лото/шоу голос
│       │   └── default_bg.jpg      # Стандартный фон для экранов
│       └── exports/                # Экспортированные PDF/файлы для печати
│
├── api/                            # PHP Backend (REST API)
│   ├── index.php                   # Единая точка входа (Front Controller)
│   ├── bootstrap.php               # Инициализация: автозагрузка, .env, PDO, роутер
│   │
│   ├── config/
│   │   ├── database.php            # Конфигурация PDO подключения
│   │   ├── app.php                 # Общие настройки приложения
│   │   └── workers.php             # Пути к Python-скриптам, интерпретатор
│   │
│   ├── src/
│   │   ├── Core/
│   │   │   ├── Router.php          # Легковесный роутер (regex-based)
│   │   │   ├── Request.php         # Обёртка над $_GET, $_POST, $_FILES, JSON body
│   │   │   ├── Response.php        # JSON-ответы, HTTP-коды, заголовки
│   │   │   ├── Database.php        # Singleton PDO wrapper с prepared statements
│   │   │   ├── Validator.php       # Валидация входных данных
│   │   │   ├── FileUploader.php    # Безопасная загрузка файлов (IIS-совместимая)
│   │   │   ├── WorkerRunner.php    # Вызов Python CLI через proc_open / shell_exec
│   │   │   └── Middleware/
│   │   │       ├── CorsMiddleware.php
│   │   │       └── AuthMiddleware.php
│   │   │
│   │   ├── Controllers/
│   │   │   ├── ThemesController.php
│   │   │   ├── MusicTracksController.php
│   │   │   ├── MoviesController.php
│   │   │   ├── QuizController.php
│   │   │   ├── LottoController.php
│   │   │   ├── MelodyController.php
│   │   │   ├── JeopardyController.php
│   │   │   ├── VoiceShowController.php
│   │   │   ├── GameController.php
│   │   │   ├── MediaController.php
│   │   │   └── ExportController.php
│   │   │
│   │   ├── Models/
│   │   │   ├── Theme.php
│   │   │   ├── MusicTrack.php
│   │   │   ├── Movie.php
│   │   │   ├── QuizQuestion.php
│   │   │   ├── JeopardyPack.php
│   │   │   ├── JeopardyTopic.php
│   │   │   ├── JeopardyQuestion.php
│   │   │   ├── LottoSession.php
│   │   │   ├── LottoCard.php
│   │   │   ├── VoiceSession.php
│   │   │   └── GameSession.php
│   │   │
│   │   └── Services/
│   │       ├── ThemeService.php
│   │       ├── MusicTrackService.php
│   │       ├── MovieService.php
│   │       ├── QuizService.php
│   │       ├── LottoService.php
│   │       ├── MelodyService.php
│   │       ├── JeopardyService.php
│   │       ├── VoiceShowService.php
│   │       ├── GameSessionService.php
│   │       ├── MidiCutService.php
│   │       ├── MediaService.php
│   │       └── ExportService.php
│   │
│   └── routes/
│       └── api.php                 # Определение всех маршрутов API
│
├── workers/                        # Python CLI-скрипты
│   ├── requirements.txt            # mido, librosa, numpy, scipy, pretty_midi
│   ├── cut_midi.py                 # Нарезка MIDI по количеству нот
│   ├── score_vocal.py              # Оценка вокала (F0 extraction + scoring)
│   └── README.md                   # Документация по воркерам
│
├── src/                            # Frontend исходники (React/Vue + TypeScript)
│   ├── main.ts                     # Точка входа SPA
│   ├── App.tsx                     # Корневой компонент с роутингом
│   │
│   ├── admin/                      # Модуль Админ-панели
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
│   │   │   └── SettingsPage.tsx
│   │   ├── components/
│   │   │   ├── Layout/
│   │   │   │   ├── Sidebar.tsx
│   │   │   │   └── Header.tsx
│   │   │   ├── MusicTrackForm.tsx
│   │   │   ├── MovieForm.tsx
│   │   │   ├── QuizQuestionEditor.tsx
│   │   │   ├── MidiPlayer.tsx
│   │   │   ├── MidiCutter.tsx       # UI для MIDI-нарезки
│   │   │   ├── JeopardyGrid.tsx
│   │   │   ├── LottoCardPreview.tsx
│   │   │   ├── PrintQuizBlanks.tsx
│   │   │   ├── PrintLottoCards.tsx
│   │   │   └── FileUpload.tsx
│   │   └── hooks/
│   │       ├── useApi.ts
│   │       └── useFileUpload.ts
│   │
│   ├── game/                       # Модуль Игрового экрана (Проектор)
│   │   ├── pages/
│   │   │   ├── GameSelect.tsx       # Выбор режима игры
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
│   │   │   ├── LottoBoard.tsx       # Табло 90 номеров
│   │   │   ├── LottoBall.tsx        # Анимация бочонка
│   │   │   ├── MelodyCategory.tsx
│   │   │   ├── MelodyPlayer.tsx     # MIDI-плеер для «Угадай мелодию»
│   │   │   ├── JeopardyBoard.tsx    # Игровое табло
│   │   │   ├── JeopardyCell.tsx
│   │   │   ├── AuctionModal.tsx
│   │   │   ├── CatInBagModal.tsx
│   │   │   ├── KaraokeSubtitles.tsx # Караоке-субтитры
│   │   │   ├── VideoPlayer.tsx
│   │   │   ├── AudioPlayer.tsx
│   │   │   ├── VoiceRecorder.tsx    # Захват микрофона
│   │   │   └── JuryPanel.tsx        # Панель жюри
│   │   └── hooks/
│   │       ├── useMidiPlayer.ts     # Tone.js MIDI-воспроизведение
│   │       ├── useKaraokeSync.ts    # Синхронизация субтитров
│   │       ├── useVoiceRecorder.ts  # Web Audio API захват
│   │       └── useGameTimer.ts
│   │
│   ├── shared/                     # Общие компоненты и утилиты
│   │   ├── components/
│   │   │   ├── Button.tsx
│   │   │   ├── Modal.tsx
│   │   │   ├── Toast.tsx
│   │   │   ├── Spinner.tsx
│   │   │   └── ConfirmDialog.tsx
│   │   ├── hooks/
│   │   │   └── useWebSocket.ts     # WebSocket для синхронизации экранов
│   │   ├── utils/
│   │   │   ├── api.ts              # Fetch-обёртка с относительными путями
│   │   │   ├── format.ts           # Форматирование времени, чисел
│   │   │   └── storage.ts          # LocalStorage helpers
│   │   └── types/
│   │       ├── theme.ts
│   │       ├── music.ts
│   │       ├── movie.ts
│   │       ├── quiz.ts
│   │       ├── lotto.ts
│   │       ├── jeopardy.ts
│   │       ├── voice.ts
│   │       └── game.ts
│   │
│   └── styles/
│       ├── globals.css             # Tailwind base + кастомные стили
│       ├── print.css               # @media print стили для бланков и билетов
│       └── animations.css          # CSS-анимации для игровых экранов
│
├── database/
│   ├── schema.sql                  # Полный дамп структуры БД
│   ├── seed.sql                    # Начальные данные (темы, дефолтные настройки)
│   └── migrations/                 # Миграции для будущих обновлений
│       └── 001_initial.sql
│
└── docs/
    ├── deployment.md               # Инструкция по развёртыванию на IIS
    ├── api-examples.md             # Примеры запросов к API
    └── python-setup.md             # Установка Python-окружения
```

### 1.2. Принципы организации

| Принцип | Описание |
|---------|----------|
| **Единая точка входа API** | Все запросы `/api/*` маршрутизируются через `api/index.php` |
| **SPA Frontend** | Все не-API маршруты отдают `public/index.html` (history API) |
| **Относительные пути** | Frontend обращается к API строго через `/api/...` (без домена) |
| **Медиа через IIS напрямую** | Файлы из `/uploads/` отдаются IIS-ом напрямую (статика), не через PHP |
| **Безопасность загрузки** | PHP сохраняет файлы во временную папку, затем перемещает в `/uploads/` с корректными правами IIS |

---

## 2. Конфигурация окружения

### 2.1. web.config (IIS)

```xml
<?xml version="1.0" encoding="UTF-8"?>
<configuration>
  <system.webServer>
    <!-- URL Rewrite -->
    <rewrite>
      <rules>
        <!-- API маршруты → PHP Front Controller -->
        <rule name="API Routes" stopProcessing="true">
          <match url="^api/(.*)" />
          <action type="Rewrite" url="api/index.php" />
        </rule>

        <!-- Прямой доступ к загруженным файлам -->
        <rule name="Uploads Direct Access" stopProcessing="true">
          <match url="^uploads/(.*)" />
          <action type="None" />
        </rule>

        <!-- Прямой доступ к статическим ассетам сборки -->
        <rule name="Static Assets" stopProcessing="true">
          <match url="^assets/(.*)" />
          <action type="None" />
        </rule>

        <!-- SPA Fallback: всё остальное → index.html -->
        <rule name="SPA Fallback" stopProcessing="true">
          <match url=".*" />
          <conditions logicalGrouping="MatchAll">
            <add input="{REQUEST_FILENAME}" matchType="IsFile" negate="true" />
            <add input="{REQUEST_FILENAME}" matchType="IsDirectory" negate="true" />
            <add input="{REQUEST_URI}" pattern="^/api/" negate="true" />
            <add input="{REQUEST_URI}" pattern="^/uploads/" negate="true" />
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
    </staticContent>

    <!-- Кэширование статики -->
    <caching>
      <profile extension=".js" policy="CacheUntilChange" duration="01:00:00" />
      <profile extension=".css" policy="CacheUntilChange" duration="01:00:00" />
      <profile extension=".mp4" policy="CacheUntilChange" duration="24:00:00" />
      <profile extension=".mp3" policy="CacheUntilChange" duration="24:00:00" />
    </caching>

    <!-- Обработка ошибок -->
    <httpErrors errorMode="Custom" existingResponse="Replace">
      <remove statusCode="404" />
      <error statusCode="404" path="/index.html" responseMode="ExecuteURL" />
    </httpErrors>
  </system.webServer>
</configuration>
```

### 2.2. Требования к php.ini

```ini
[PHP]
; Загрузка файлов
upload_max_filesize = 500M
post_max_size = 512M
max_file_uploads = 20
file_uploads = On

; Временная папка (должна быть доступна для записи IUSR / IIS_IUSRS)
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

### 2.3. Права доступа (IIS)

| Путь | Пользователь | Права |
|------|-------------|-------|
| `/uploads/` и все подпапки | `IUSR`, `IIS_IUSRS` | Read, Write, Modify |
| `upload_tmp_dir` | `IUSR`, `IIS_IUSRS` | Read, Write |
| `/api/` | `IUSR` | Read & Execute |
| `/workers/` | Пользователь пула приложений | Read & Execute |
| `C:\inetpub\logs\` | `IUSR` | Write (для логов PHP) |

### 2.4. Требования к MySQL 8.0

```sql
-- Создание БД
CREATE DATABASE IF NOT EXISTS music_kino_games
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- Рекомендуемые настройки my.ini / my.cnf
-- [mysqld]
-- innodb_buffer_pool_size = 1G
-- max_allowed_packet = 512M
-- character-set-server = utf8mb4
-- collation-server = utf8mb4_unicode_ci
-- innodb_file_per_table = 1
```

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

# Python
PYTHON_PATH=C:\Python311\python.exe
WORKERS_PATH=C:\inetpub\wwwroot\music-kino-games\workers

# Uploads
UPLOAD_PATH=C:\inetpub\wwwroot\music-kino-games\public\uploads
UPLOAD_MAX_SIZE=524288000

# Default Media
DEFAULT_VIDEO=/uploads/default/default_video.mp4
DEFAULT_BG=/uploads/default/default_bg.jpg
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
voice_sessions → voice_performances → voice_jury_scores
game_sessions (общая таблица сессий)
```

### 3.2. Полный перечень таблиц

---

#### Таблица: `themes`

Справочник тематик/категорий.

```sql
CREATE TABLE themes (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(255) NOT NULL,
    slug            VARCHAR(255) NOT NULL UNIQUE,
    description     TEXT NULL,
    color           VARCHAR(7) DEFAULT '#3B82F6',   -- HEX-цвет для UI
    icon            VARCHAR(100) NULL,               -- emoji или icon class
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

Музыкальные треки с метаданными и путями к медиафайлам.

```sql
CREATE TABLE music_tracks (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title               VARCHAR(500) NOT NULL,
    artist              VARCHAR(500) NOT NULL,
    album               VARCHAR(500) NULL,
    release_year        SMALLINT UNSIGNED NULL,
    genre               VARCHAR(200) NULL,
    duration_seconds    INT UNSIGNED NULL,

    -- Медиафайлы
    full_track_path     VARCHAR(1000) NULL,          -- /uploads/music/xxx.mp3
    video_clip_path     VARCHAR(1000) NULL,          -- /uploads/video/xxx.mp4 (для лото)
    midi_full_path      VARCHAR(1000) NULL,          -- /uploads/midi/full/xxx.mid
    minus_path          VARCHAR(1000) NULL,          -- /uploads/music/minus_xxx.mp3 (для шоу голос)
    subtitle_path       VARCHAR(1000) NULL,          -- /uploads/subtitles/xxx.lrc или .srt

    -- Флаги доступности режимов
    has_quiz_questions  TINYINT(1) DEFAULT 0,
    has_lotto_entry     TINYINT(1) DEFAULT 0,
    has_melody_midi     TINYINT(1) DEFAULT 0,
    has_voice_show      TINYINT(1) DEFAULT 0,

    -- Мета
    notes               TEXT NULL,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_artist_title (artist, title),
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

Связующая таблица M:N треки ↔ тематики.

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

Вопросы для музыкального квиза, привязанные к треку.

```sql
CREATE TABLE music_track_questions (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    music_track_id      INT UNSIGNED NOT NULL,
    question_text       TEXT NOT NULL,
    answer_text         VARCHAR(1000) NOT NULL,
    answer_options      JSON NULL,                   -- ["Вариант 1", "Вариант 2", ...] для тестов
    answer_type         ENUM('text', 'multiple_choice') DEFAULT 'text',
    timecode_start      DECIMAL(10,2) NULL,          -- секунды, начало фрагмента
    timecode_end        DECIMAL(10,2) NULL,          -- секунды, конец фрагмента
    host_comment        TEXT NULL,                   -- комментарий ведущего
    difficulty          TINYINT UNSIGNED DEFAULT 1,  -- 1-5
    sort_order          INT UNSIGNED DEFAULT 0,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (music_track_id) REFERENCES music_tracks(id) ON DELETE CASCADE,
    INDEX idx_track (music_track_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `music_track_midi_cuts`

Пути к нарезанным MIDI-файлам для «Угадай мелодию».

```sql
CREATE TABLE music_track_midi_cuts (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    music_track_id      INT UNSIGNED NOT NULL,
    note_count          TINYINT UNSIGNED NOT NULL,   -- 3, 4, 5, 6, 7
    file_path           VARCHAR(1000) NOT NULL,      -- /uploads/midi/cuts/xxx_5notes.mid
    start_note_offset   INT UNSIGNED DEFAULT 0,      -- сдвиг стартовой ноты (если вступление)
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (music_track_id) REFERENCES music_tracks(id) ON DELETE CASCADE,
    UNIQUE KEY uk_track_notes (music_track_id, note_count),
    INDEX idx_note_count (note_count)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `movies`

Фильмы с метаданными и медиафайлами.

```sql
CREATE TABLE movies (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title               VARCHAR(500) NOT NULL,
    director            VARCHAR(500) NULL,
    main_cast           TEXT NULL,                   -- JSON-массив или текст
    release_year        SMALLINT UNSIGNED NULL,
    genre               VARCHAR(200) NULL,
    imdb_url            VARCHAR(1000) NULL,
    kinopoisk_url       VARCHAR(1000) NULL,
    duration_seconds    INT UNSIGNED NULL,

    -- Медиафайлы
    video_clip_path     VARCHAR(1000) NULL,          -- /uploads/video/xxx.mp4 (до 5 мин)
    screenshot_path     VARCHAR(1000) NULL,          -- /uploads/screenshots/xxx.jpg

    -- Флаги
    has_quiz_questions  TINYINT(1) DEFAULT 0,
    has_lotto_entry     TINYINT(1) DEFAULT 0,

    notes               TEXT NULL,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_title (title),
    INDEX idx_year (release_year),
    INDEX idx_genre (genre),
    INDEX idx_has_quiz (has_quiz_questions),
    INDEX idx_has_lotto (has_lotto_entry)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `movie_themes`

Связующая таблица M:N фильмы ↔ тематики.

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

Вопросы для кино-квиза.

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
    screenshot_path     VARCHAR(1000) NULL,          -- скриншот-подсказка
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

Пакеты для «Своей игры».

```sql
CREATE TABLE jeopardy_packs (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(500) NOT NULL,
    type            ENUM('music', 'movie') NOT NULL,
    description     TEXT NULL,
    round_number    TINYINT UNSIGNED DEFAULT 1,      -- 1, 2, 3 (финал)
    is_active       TINYINT(1) DEFAULT 1,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_type (type),
    INDEX idx_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `jeopardy_topics`

Темы (категории) в пакете «Своей игры».

```sql
CREATE TABLE jeopardy_topics (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    jeopardy_pack_id    INT UNSIGNED NOT NULL,
    name                VARCHAR(500) NOT NULL,
    sort_order          TINYINT UNSIGNED DEFAULT 0,  -- позиция по горизонтали (1-6)
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (jeopardy_pack_id) REFERENCES jeopardy_packs(id) ON DELETE CASCADE,
    INDEX idx_pack_sort (jeopardy_pack_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `jeopardy_questions`

Вопросы в ячейках «Своей игры».

```sql
CREATE TABLE jeopardy_questions (
    id                      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    jeopardy_topic_id       INT UNSIGNED NOT NULL,
    value                   SMALLINT UNSIGNED NOT NULL,       -- 100, 200, ..., 1000
    question_text           TEXT NOT NULL,
    answer_text             VARCHAR(1000) NOT NULL,
    special_type            ENUM('normal', 'cat_in_bag', 'auction') DEFAULT 'normal',
    media_type              ENUM('none', 'audio', 'video', 'image') DEFAULT 'none',
    media_path              VARCHAR(1000) NULL,
    -- Для cat_in_bag: кому передаётся
    linked_music_track_id   INT UNSIGNED NULL,
    linked_movie_id         INT UNSIGNED NULL,
    sort_order              TINYINT UNSIGNED DEFAULT 0,       -- позиция по вертикали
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

Сохранённые сессии квиза.

```sql
CREATE TABLE quiz_sessions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(500) NOT NULL,
    type            ENUM('music', 'movie') NOT NULL,
    config          JSON NOT NULL,               -- {rounds: [...], team_count: N, ...}
    status          ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_type_status (type, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `quiz_session_rounds`

Раунды в сохранённой сессии квиза.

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

Вопросы в раундах сессии квиза (связь с конкретными вопросами из БД).

```sql
CREATE TABLE quiz_session_questions (
    id                          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    quiz_session_round_id       INT UNSIGNED NOT NULL,
    question_type               ENUM('music', 'movie') NOT NULL,
    source_question_id          INT UNSIGNED NOT NULL,   -- ID из music_track_questions или movie_questions
    sort_order                  INT UNSIGNED DEFAULT 0,

    FOREIGN KEY (quiz_session_round_id) REFERENCES quiz_session_rounds(id) ON DELETE CASCADE,
    INDEX idx_round (quiz_session_round_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `lotto_sessions`

Сохранённые сессии лото.

```sql
CREATE TABLE lotto_sessions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(500) NOT NULL,
    type            ENUM('music', 'movie') NOT NULL,
    total_numbers   SMALLINT UNSIGNED DEFAULT 90,
    item_ids        JSON NOT NULL,               -- массив ID треков/фильмов для 90 номеров
    status          ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_type_status (type, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `lotto_cards`

Сгенерированные лотерейные билеты.

```sql
CREATE TABLE lotto_cards (
    id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    lotto_session_id    INT UNSIGNED NOT NULL,
    card_number         SMALLINT UNSIGNED NOT NULL,     -- номер билета
    numbers_grid        JSON NOT NULL,                  -- 6x5 массив чисел (30 уникальных от 1 до 90)
    is_printed          TINYINT(1) DEFAULT 0,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (lotto_session_id) REFERENCES lotto_sessions(id) ON DELETE CASCADE,
    INDEX idx_session (lotto_session_id),
    UNIQUE KEY uk_session_card (lotto_session_id, card_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `voice_sessions`

Сессии «Шоу Голос».

```sql
CREATE TABLE voice_sessions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(500) NOT NULL,
    config          JSON NOT NULL,               -- {track_ids: [...], jury_count: N, ...}
    status          ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

#### Таблица: `voice_performances`

Выступления участников в «Шоу Голос».

```sql
CREATE TABLE voice_performances (
    id                      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    voice_session_id        INT UNSIGNED NOT NULL,
    participant_name        VARCHAR(255) NOT NULL,
    music_track_id          INT UNSIGNED NOT NULL,
    performance_order       TINYINT UNSIGNED DEFAULT 0,
    ai_score                DECIMAL(4,2) NULL,          -- оценка ИИ (1.00 - 10.00)
    ai_score_details        JSON NULL,                   -- детали: {pitch_accuracy: X, timing: Y, ...}
    jury_total_score        DECIMAL(6,2) DEFAULT 0,
    total_score             DECIMAL(6,2) DEFAULT 0,      -- ai_score + jury_total_score
    recorded_audio_path     VARCHAR(1000) NULL,          -- записанный вокал участника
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

Оценки от членов жюри.

```sql
CREATE TABLE voice_jury_scores (
    id                      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    voice_performance_id    INT UNSIGNED NOT NULL,
    juror_name              VARCHAR(255) NOT NULL,
    juror_number            TINYINT UNSIGNED NOT NULL,   -- 1, 2, 3...
    score                   DECIMAL(4,2) NOT NULL,       -- 1.00 - 10.00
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

Общая таблица активных игровых сессий (для синхронизации состояния).

```sql
CREATE TABLE game_sessions (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    session_key     VARCHAR(64) NOT NULL UNIQUE,         -- уникальный ключ сессии
    game_type       ENUM('quiz', 'lotto', 'melody', 'jeopardy', 'voice_show') NOT NULL,
    source_id       INT UNSIGNED NOT NULL,               -- ID соответствующей сессии (quiz_sessions, lotto_sessions, etc.)
    state           JSON NOT NULL,                       -- текущее состояние игры
    teams           JSON NULL,                           -- [{name: "...", score: N}, ...]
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

Глобальные настройки приложения.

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

#### Тематики (`/api/v1/themes`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/themes` | Список всех тематик | `?active=1&sort=name` | Массив тем |
| GET | `/api/v1/themes/{id}` | Одна тематика | — | Объект темы |
| POST | `/api/v1/themes` | Создать тематику | JSON: `{name, slug, description, color, icon}` | Созданный объект |
| PUT | `/api/v1/themes/{id}` | Обновить тематику | JSON: `{name, description, color, icon, is_active}` | Обновлённый объект |
| DELETE | `/api/v1/themes/{id}` | Удалить тематику | — | 204 No Content |

---

#### Музыкальные треки (`/api/v1/music-tracks`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/music-tracks` | Список треков (пагинация, фильтры) | `?page=1&per_page=20&theme_id=1&has_quiz=1&search=...` | Массив треков + meta |
| GET | `/api/v1/music-tracks/{id}` | Детали трека (все вопросы, MIDI-нарезки) | — | Полный объект трека |
| POST | `/api/v1/music-tracks` | Создать трек | `multipart/form-data` + JSON metadata | Созданный объект |
| PUT | `/api/v1/music-tracks/{id}` | Обновить трек | `multipart/form-data` + JSON metadata | Обновлённый объект |
| DELETE | `/api/v1/music-tracks/{id}` | Удалить трек (и медиафайлы) | — | 204 No Content |
| POST | `/api/v1/music-tracks/{id}/upload/track` | Загрузить полный трек (.mp3) | `multipart/form-data: file` | `{path: "/uploads/music/..."}` |
| POST | `/api/v1/music-tracks/{id}/upload/video` | Загрузить видеоклип (.mp4) | `multipart/form-data: file` | `{path: "/uploads/video/..."}` |
| POST | `/api/v1/music-tracks/{id}/upload/midi` | Загрузить MIDI + автонарезка | `multipart/form-data: file` | `{full_path, cuts: [{note_count, path}]}` |
| POST | `/api/v1/music-tracks/{id}/upload/minus` | Загрузить минусовку | `multipart/form-data: file` | `{path: "/uploads/music/..."}` |
| POST | `/api/v1/music-tracks/{id}/upload/subtitles` | Загрузить субтитры (.lrc/.srt) | `multipart/form-data: file` | `{path: "/uploads/subtitles/..."}` |
| POST | `/api/v1/music-tracks/{id}/midi/recut` | Перенарезать MIDI (сдвиг стартовой ноты) | JSON: `{start_note_offset: N}` | `{cuts: [{note_count, path}]}` |
| GET | `/api/v1/music-tracks/{id}/midi-cuts` | Получить список нарезок | — | Массив нарезок |

---

#### Фильмы (`/api/v1/movies`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/movies` | Список фильмов | `?page=1&per_page=20&theme_id=1&search=...` | Массив фильмов + meta |
| GET | `/api/v1/movies/{id}` | Детали фильма | — | Полный объект фильма |
| POST | `/api/v1/movies` | Создать фильм | `multipart/form-data` + JSON | Созданный объект |
| PUT | `/api/v1/movies/{id}` | Обновить фильм | `multipart/form-data` + JSON | Обновлённый объект |
| DELETE | `/api/v1/movies/{id}` | Удалить фильм | — | 204 No Content |
| POST | `/api/v1/movies/{id}/upload/video` | Загрузить видеоотрывок (.mp4) | `multipart/form-data: file` | `{path: "/uploads/video/..."}` |
| POST | `/api/v1/movies/{id}/upload/screenshot` | Загрузить скриншот | `multipart/form-data: file` | `{path: "/uploads/screenshots/..."}` |

---

#### Вопросы квиза (`/api/v1/quiz-questions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/quiz-questions` | Список вопросов | `?type=music&track_id=1&theme_id=2` | Массив вопросов |
| POST | `/api/v1/quiz-questions/music` | Создать вопрос к треку | JSON: `{music_track_id, question_text, answer_text, ...}` | Созданный вопрос |
| POST | `/api/v1/quiz-questions/movie` | Создать вопрос к фильму | JSON: `{movie_id, question_text, answer_text, ...}` | Созданный вопрос |
| PUT | `/api/v1/quiz-questions/{id}` | Обновить вопрос | JSON | Обновлённый вопрос |
| DELETE | `/api/v1/quiz-questions/{id}` | Удалить вопрос | — | 204 No Content |

---

#### Сборка квиза (`/api/v1/quiz-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/quiz-sessions` | Список сессий квиза | `?type=music&status=draft` | Массив сессий |
| GET | `/api/v1/quiz-sessions/{id}` | Детали сессии | — | Полная сессия с раундами |
| POST | `/api/v1/quiz-sessions` | Создать сессию | JSON: `{name, type, config}` | Созданная сессия |
| PUT | `/api/v1/quiz-sessions/{id}` | Обновить сессию | JSON | Обновлённая сессия |
| DELETE | `/api/v1/quiz-sessions/{id}` | Удалить сессию | — | 204 |
| POST | `/api/v1/quiz-sessions/{id}/auto-generate` | Автогенерация из тематик | JSON: `{theme_ids: [...], rounds: N, questions_per_round: N}` | Сгенерированная сессия |
| GET | `/api/v1/quiz-sessions/{id}/print-blanks` | Данные для печати бланков | `?format=a6` | JSON с данными для печати |

---

#### Лото (`/api/v1/lotto-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/lotto-sessions` | Список сессий лото | `?type=music&status=draft` | Массив сессий |
| GET | `/api/v1/lotto-sessions/{id}` | Детали сессии | — | Полная сессия |
| POST | `/api/v1/lotto-sessions` | Создать сессию | JSON: `{name, type, item_ids}` | Созданная сессия |
| PUT | `/api/v1/lotto-sessions/{id}` | Обновить сессию | JSON | Обновлённая сессия |
| DELETE | `/api/v1/lotto-sessions/{id}` | Удалить сессию | — | 204 |
| POST | `/api/v1/lotto-sessions/{id}/generate-cards` | Генерация билетов | JSON: `{count: N}` | Массив сгенерированных карточек |
| GET | `/api/v1/lotto-sessions/{id}/cards` | Получить все билеты | `?page=1&per_page=50` | Массив билетов |
| GET | `/api/v1/lotto-sessions/{id}/print-cards` | Данные для печати билетов | — | JSON с данными для печати |

---

#### Угадай мелодию (`/api/v1/melody-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/melody-sessions` | Список сессий | — | Массив сессий |
| GET | `/api/v1/melody-sessions/{id}` | Детали сессии | — | Полная сессия |
| POST | `/api/v1/melody-sessions` | Создать сессию | JSON: `{name, config}` | Созданная сессия |
| PUT | `/api/v1/melody-sessions/{id}` | Обновить сессию | JSON | Обновлённая сессия |
| DELETE | `/api/v1/melody-sessions/{id}` | Удалить сессию | — | 204 |
| POST | `/api/v1/melody-sessions/{id}/auto-generate` | Автогенерация раундов | JSON: `{theme_ids, categories_per_round}` | Сгенерированная сессия |

---

#### Своя игра (`/api/v1/jeopardy-packs`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/jeopardy-packs` | Список пакетов | `?type=music` | Массив пакетов |
| GET | `/api/v1/jeopardy-packs/{id}` | Детали пакета (темы + вопросы) | — | Полный пакет |
| POST | `/api/v1/jeopardy-packs` | Создать пакет | JSON: `{name, type, round_number}` | Созданный пакет |
| PUT | `/api/v1/jeopardy-packs/{id}` | Обновить пакет | JSON | Обновлённый пакет |
| DELETE | `/api/v1/jeopardy-packs/{id}` | Удалить пакет | — | 204 |
| POST | `/api/v1/jeopardy-packs/{id}/topics` | Добавить тему | JSON: `{name, sort_order}` | Созданная тема |
| PUT | `/api/v1/jeopardy-topics/{id}` | Обновить тему | JSON | Обновлённая тема |
| DELETE | `/api/v1/jeopardy-topics/{id}` | Удалить тему | — | 204 |
| POST | `/api/v1/jeopardy-topics/{id}/questions` | Добавить вопрос | JSON: `{value, question_text, answer_text, special_type, ...}` | Созданный вопрос |
| PUT | `/api/v1/jeopardy-questions/{id}` | Обновить вопрос | JSON | Обновлённый вопрос |
| DELETE | `/api/v1/jeopardy-questions/{id}` | Удалить вопрос | — | 204 |
| POST | `/api/v1/jeopardy-packs/{id}/auto-generate` | Автогенерация из треков/фильмов | JSON: `{theme_ids, topics_count, questions_per_topic}` | Сгенерированный пакет |

---

#### Шоу Голос (`/api/v1/voice-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/voice-sessions` | Список сессий | — | Массив сессий |
| GET | `/api/v1/voice-sessions/{id}` | Детали сессии | — | Полная сессия |
| POST | `/api/v1/voice-sessions` | Создать сессию | JSON: `{name, config}` | Созданная сессия |
| PUT | `/api/v1/voice-sessions/{id}` | Обновить сессию | JSON | Обновлённая сессия |
| DELETE | `/api/v1/voice-sessions/{id}` | Удалить сессию | — | 204 |
| POST | `/api/v1/voice-sessions/{id}/performances` | Добавить выступление | JSON: `{participant_name, music_track_id}` | Созданное выступление |
| PUT | `/api/v1/voice-performances/{id}` | Обновить выступление | JSON | Обновлённое выступление |
| DELETE | `/api/v1/voice-performances/{id}` | Удалить выступление | — | 204 |
| POST | `/api/v1/voice-performances/{id}/upload-audio` | Записать вокал участника | `multipart/form-data: audio_blob` | `{path, ai_score, ai_details}` |
| POST | `/api/v1/voice-performances/{id}/jury-score` | Добавить оценку жюри | JSON: `{juror_name, juror_number, score, comment}` | Обновлённые итоги |
| GET | `/api/v1/voice-sessions/{id}/leaderboard` | Таблица результатов | — | Отсортированный массив участников |

---

#### Игровые сессии (`/api/v1/game-sessions`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| POST | `/api/v1/game-sessions` | Создать игровую сессию | JSON: `{game_type, source_id, teams}` | Созданная сессия + `session_key` |
| GET | `/api/v1/game-sessions/{session_key}` | Получить текущее состояние | — | Полное состояние игры |
| PUT | `/api/v1/game-sessions/{session_key}/state` | Обновить состояние | JSON: `{state, current_step}` | Обновлённое состояние |
| PUT | `/api/v1/game-sessions/{session_key}/teams` | Обновить команды/счёт | JSON: `{teams: [{name, score}]}` | Обновлённые команды |
| PUT | `/api/v1/game-sessions/{session_key}/status` | Сменить статус | JSON: `{status: "active"|"paused"|"finished"}` | Новый статус |
| POST | `/api/v1/game-sessions/{session_key}/jeopardy/answer` | Ответ в Своей игре | JSON: `{question_id, correct: bool, team_id, bid: N}` | Обновлённый вопрос + счёт |

---

#### Медиа и экспорт (`/api/v1/media`, `/api/v1/export`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/media/default-video` | Получить путь к дефолтному видео | — | `{path: "/uploads/default/..."}` |
| DELETE | `/api/v1/media/{type}/{filename}` | Удалить медиафайл | — | 204 |
| GET | `/api/v1/export/quiz-blanks/{session_id}` | Экспорт бланков квиза (PDF/HTML) | `?format=html` | HTML для печати |
| GET | `/api/v1/export/lotto-cards/{session_id}` | Экспорт билетов лото (HTML) | `?format=html` | HTML для печати |
| GET | `/api/v1/export/jeopardy/{pack_id}` | Экспорт пакета Своей игры | — | JSON/HTML |

---

#### Настройки (`/api/v1/settings`)

| Метод | Путь | Описание | Вход | Выход |
|-------|------|----------|------|-------|
| GET | `/api/v1/settings` | Получить все настройки | — | Объект настроек |
| PUT | `/api/v1/settings` | Обновить настройки | JSON: `{key: value, ...}` | Обновлённые настройки |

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
| 2 | Файл не найден / недоступен |
| 3 | Ошибка обработки (некорректный формат, нет нот и т.д.) |
| 10 | Зависимость не установлена |

**Формат stdout (JSON):**
```json
{
    "success": true,
    "data": { ... },
    "error": null
}
```

При ошибке:
```json
{
    "success": false,
    "data": null,
    "error": "Описание ошибки"
}
```

---

### 5.2. `workers/cut_midi.py` — Нарезка MIDI

**Зависимости:** `mido`, `pretty_midi`

**Аргументы командной строки:**
```
--input         Путь к полному MIDI-файлу
--output-dir    Директория для сохранения нарезок
--track-index   (опционально) Индекс дорожки (по умолчанию: автовыбор)
--offset        (опционально) Сдвиг стартовой ноты в событиях note_on (default: 0)
--notes         (опционально) Список количеств нот через запятую (default: "3,4,5,6,7")
```

**Алгоритм работы:**

1. **Загрузка MIDI:** Открыть файл через `mido.MidiFile`.

2. **Выбор мелодической дорожки:**
   - Перебрать все треки (`midi.tracks`).
   - Для каждого трека подсчитать количество событий `note_on` с `velocity > 0`.
   - Исключить канал 10 (General MIDI percussion).
   - Выбрать трек с наибольшим количеством мелодических нот.
   - Если `--track-index` указан — использовать его принудительно.

3. **Извлечение мелодических нот:**
   - Пройтись по событиям выбранного трека последовательно.
   - Собирать только `note_on` с `velocity > 0` и `channel != 9`.
   - **Фильтрация аккордов:** если несколько `note_on` происходят в один и тот же тик (одновременное звучание), считать это аккордом и брать только **самую высокую ноту** (или самую низкую — настраивается). Это обеспечивает «одноголосную» мелодию.
   - Применить `--offset`: пропустить первые N событий `note_on` (для компенсации вступления).

4. **Генерация нарезок:**
   - Для каждого количества нот (3, 4, 5, 6, 7):
     - Взять первые N мелодических нот из отфильтрованного списка.
     - Создать новый MIDI-файл с одним треком, содержащим только эти N нот.
     - Сохранить временную структуру (delta times) оригинала до N-й ноты.
     - Добавить завершающее `note_off` для последней ноты.
     - Сохранить в `{output-dir}/{original_name}_{N}notes.mid`.

5. **Вывод результата:**
```json
{
    "success": true,
    "data": {
        "selected_track": 1,
        "total_melodic_notes": 342,
        "offset_applied": 0,
        "cuts": [
            {"note_count": 3, "file": "song_3notes.mid", "path": "/uploads/midi/cuts/song_3notes.mid"},
            {"note_count": 4, "file": "song_4notes.mid", "path": "/uploads/midi/cuts/song_4notes.mid"},
            {"note_count": 5, "file": "song_5notes.mid", "path": "/uploads/midi/cuts/song_5notes.mid"},
            {"note_count": 6, "file": "song_6notes.mid", "path": "/uploads/midi/cuts/song_6notes.mid"},
            {"note_count": 7, "file": "song_7notes.mid", "path": "/uploads/midi/cuts/song_7notes.mid"}
        ]
    },
    "error": null
}
```

---

### 5.3. `workers/score_vocal.py` — Оценка вокала

**Зависимости:** `librosa`, `numpy`, `scipy`, `mido`, `pretty_midi`

**Аргументы командной строки:**
```
--reference     Путь к эталонному MIDI-файлу (полный трек)
--vocal         Путь к записанному вокалу (.wav)
--sample-rate   (опционально) Sample rate для анализа (default: 22050)
--output-json   (флаг) Вывести результат в stdout как JSON
```

**Алгоритм работы:**

1. **Загрузка и предобработка вокала:**
   - Загрузить WAV через `librosa.load(vocal_path, sr=sample_rate, mono=True)`.
   - Нормализовать амплитуду.
   - Применить highpass-фильтр (отсечь шум ниже 80 Гц).

2. **Извлечение F0 (основной тон) вокала:**
   - Использовать `librosa.pyin(y, fmin=80, fmax=1000, sr=sample_rate)`.
   - Получить массив частот (Hz) и массив вероятностей (voicing probability).
   - Отфильтровать кадры с низкой вероятностью вокализации (< 0.3).
   - Конвертировать частоты в MIDI-ноты: `midi_note = 69 + 12 * log2(freq / 440)`.

3. **Извлечение эталонной мелодии из MIDI:**
   - Загрузить MIDI через `pretty_midi.PrettyMIDI(reference_path)`.
   - Получить мелодическую дорожку (аналогично cut_midi.py).
   - Извлечь массив `(start_time, end_time, midi_note)` для каждой ноты.
   - Создать «эталонный питч-контур» с дискретизацией по времени (каждые ~23 мс = hop_length).

4. **Выравнивание по времени (Dynamic Time Warping):**
   - Использовать `librosa.sequence.dtw` или упрощённое линейное выравнивание.
   - Цель: сопоставить каждый кадр вокала с ближайшей нотой эталона по времени.
   - Учесть, что вокал может начинаться позже/раньше.

5. **Подсчёт оценки (формула 1–10):**

```python
# Компоненты оценки:
pitch_accuracy = 0.0    # Точность попадания в ноту (0-1)
timing_accuracy = 0.0   # Точность тайминга (0-1)
coverage = 0.0          # Покрытие (сколько эталонных нот покрыто вокалом) (0-1)

# Pitch accuracy: доля кадров, где разница <= 1 полутона
for each aligned frame:
    semitone_diff = abs(vocal_midi - reference_midi)
    if semitone_diff <= 0.5:
        pitch_accuracy += 1.0
    elif semitone_diff <= 1.0:
        pitch_accuracy += 0.5
pitch_accuracy /= total_frames

# Timing accuracy: средняя временная ошибка (нормализованная)
avg_time_error = mean(abs(vocal_onset - reference_onset))
timing_accuracy = max(0, 1 - avg_time_error / 0.5)  # 0.5 сек = 0 баллов

# Coverage: доля эталонных нот, которые были «спеты»
coverage = covered_notes / total_reference_notes

# Итоговая формула:
raw_score = (pitch_accuracy * 0.5 + timing_accuracy * 0.3 + coverage * 0.2)
final_score = round(1 + raw_score * 9, 2)  # Масштабирование в диапазон 1-10
final_score = max(1.0, min(10.0, final_score))
```

6. **Вывод результата:**
```json
{
    "success": true,
    "data": {
        "score": 7.45,
        "details": {
            "pitch_accuracy": 0.78,
            "timing_accuracy": 0.82,
            "coverage": 0.91,
            "avg_semitone_error": 0.67,
            "avg_time_error_ms": 120,
            "total_frames": 342,
            "voiced_frames": 298
        }
    },
    "error": null
}
```

**Требования к производительности:**
- Обработка 30-секундного вокала: ~3-5 секунд на CPU (без GPU).
- `librosa.pyin` — самый тяжёлый этап; при необходимости можно использовать `librosa.yin` (быстрее, но менее точный).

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

**Роутинг:**

| Маршрут | Модуль | Описание |
|---------|--------|----------|
| `/admin/*` | Админ-панель | Управление базой, сборка игр, печать |
| `/admin/dashboard` | Dashboard | Обзор: количество треков, фильмов, сессий |
| `/admin/themes` | Тематики | CRUD тематик |
| `/admin/music` | Треки | Список и редактирование треков |
| `/admin/music/:id` | Трек (детали) | Вопросы, MIDI-нарезка, медиа |
| `/admin/movies` | Фильмы | Список и редактирование фильмов |
| `/admin/movies/:id` | Фильм (детали) | Вопросы, видео, медиа |
| `/admin/quiz` | Квиз | Сборка квиз-сессий |
| `/admin/lotto` | Лото | Сборка лото-сессий, генерация билетов |
| `/admin/melody` | Мелодия | Сборка «Угадай мелодию» |
| `/admin/jeopardy` | Своя игра | Создание пакетов |
| `/admin/voice` | Шоу Голос | Сборка сессий |
| `/game` | Выбор игры | Стартовый экран проектора |
| `/game/quiz/:key` | Квиз (игра) | Игровой экран квиза |
| `/game/lotto/:key` | Лото (игра) | Игровой экран лото |
| `/game/melody/:key` | Мелодия (игра) | Игровой экран «Угадай мелодию» |
| `/game/jeopardy/:key` | Своя игра (игра) | Игровое табло |
| `/game/voice/:key` | Шоу Голос (игра) | Экран караоке + запись |
| `/jury/:sessionKey` | Панель жюри | Мобильная панель для жюри |

### 6.2. State-менеджмент

**Подход:** React Context + useReducer (или Zustand для простоты)

```
GameState (для игровых экранов):
├── sessionKey: string
├── gameType: 'quiz' | 'lotto' | 'melody' | 'jeopardy' | 'voice_show'
├── status: 'waiting' | 'active' | 'paused' | 'finished'
├── currentStep: number
├── teams: Team[]
├── data: {
│   ├── quiz?: { currentQuestion, currentRound, totalRounds }
│   ├── lotto?: { drawnNumbers: number[], currentNumber: number }
│   ├── melody?: { currentRound, currentCategory, currentTrack }
│   ├── jeopardy?: { openedCells: string[], currentQuestion }
│   └── voice?: { currentPerformance, karaokeTime }
│ }
└── settings: { timerDuration, showHints, ... }
```

**Синхронизация:**
- Админ-панель (ведущий) управляет состоянием через API.
- Игровой экран (проектор) поллит состояние через `GET /api/v1/game-sessions/{key}` каждые 500мс (или WebSocket при наличии).
- Панель жюри отправляет оценки через API.

### 6.3. MIDI-плеер в браузере

**Библиотека:** Tone.js + `@tonejs/midi`

**Логика работы:**
1. Загрузить MIDI-файл через `@tonejs/midi` (парсинг в браузере).
2. Создать `Tone.Synth` или `Tone.PolySynth` для воспроизведения.
3. Проитерировать по нотам MIDI и запланировать воспроизведение через `Tone.Transport`.
4. Для нарезанных MIDI (3-7 нот) — загрузить соответствующий файл.
5. Визуализация: подсветка текущей ноты на виртуальном пианино (опционально).

```typescript
// useMidiPlayer.ts (упрощённо)
import { Midi } from '@tonejs/midi';
import * as Tone from 'tone';

async function playMidi(url: string) {
    const midi = await Midi.fromUrl(url);
    const synth = new Tone.PolySynth(Tone.Synth).toDestination();
    
    midi.tracks[0].notes.forEach(note => {
        synth.triggerAttackRelease(
            note.name, 
            note.duration, 
            note.time
        );
    });
    
    Tone.Transport.start();
}
```

### 6.4. Караоке-субтитры

**Формат LRC:**
```
[00:12.50]Первый текст строки
[00:15.80]Второй текст строки
```

**Логика синхронизации (`useKaraokeSync.ts`):**
1. Запарсить `.lrc` файл в массив `{time: number, text: string}[]`.
2. При воспроизведении аудио/видео отслеживать текущее время (`HTMLMediaElement.currentTime`).
3. Подсвечивать текущую строку, предыдущие — серые, будущие — белые.
4. Плавная анимация прокрутки (CSS `transition` или `requestAnimationFrame`).

### 6.5. Захват голоса (Web Audio API)

```typescript
// useVoiceRecorder.ts (упрощённо)
async function startRecording() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    const chunks: Blob[] = [];
    
    mediaRecorder.ondataavailable = (e) => chunks.push(e.data);
    mediaRecorder.onstop = async () => {
        const blob = new Blob(chunks, { type: 'audio/webm' });
        // Отправить на /api/v1/voice-performances/{id}/upload-audio
        await uploadVocal(blob);
    };
    
    mediaRecorder.start();
    return mediaRecorder;
}
```

### 6.6. Печатные формы (CSS @media print)

#### 6.6.1. Бланки ответов для Квиза (А6, 4 на А4)

**Параметры:**
- Формат листа: **A4** (210 × 297 мм)
- Формат карточки: **A6** (105 × 148 мм) → 4 карточки на лист (2×2)
- Отступы под резку: **5 мм** с каждой стороны карточки
- Поля страницы: **10 мм**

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
        width: 190mm;   /* 210 - 2*10 */
        height: 277mm;  /* 297 - 2*10 */
    }
    
    .quiz-blank-card {
        width: 95mm;     /* 105 - 2*5 (отступы под резку) */
        height: 138mm;   /* 148 - 2*5 */
        padding: 5mm;
        border: 1px dashed #ccc;  /* Линия отреза */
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
    
    .quiz-blank-card .round-section {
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
    
    /* Скрываем всё лишнее при печати */
    body * { visibility: hidden; }
    .print-quiz-blanks, .print-quiz-blanks * { visibility: visible; }
    .print-quiz-blanks { 
        position: absolute; 
        left: 0; 
        top: 0; 
    }
}
```

**Структура HTML бланка:**
```
┌─────────────────────────────────────────────────────────┐
│  Команда: ___________________   №: _____               │
│─────────────────────────────────────────────────────────│
│  Раунд 1: «Название раунда»                             │
│  1. ________________________________                    │
│  2. ________________________________                    │
│  3. ________________________________                    │
│  4. ________________________________                    │
│  5. ________________________________                    │
│─────────────────────────────────────────────────────────│
│  Раунд 2: «Название раунда»                             │
│  1. ________________________________                    │
│  2. ________________________________                    │
│  ...                                                    │
└─────────────────────────────────────────────────────────┘
```

---

#### 6.6.2. Билеты Лото (А5, 2 на А4, сетка 6×5)

**Параметры:**
- Формат листа: **A4** (210 × 297 мм)
- Формат билета: **A5** (148 × 210 мм) → 2 билета на лист (1×2, вертикально)
- Поля страницы: **10 мм**
- Сетка билета: **6 столбцов × 5 строк = 30 ячеек**
- Размер ячейки: примерно **22 × 36 мм** (с учётом полей билета)

```css
@media print {
    @page {
        size: A4 portrait;
        margin: 10mm;
    }
    
    .print-lotto-cards {
        display: flex;
        flex-direction: column;
        gap: 5mm;
        width: 190mm;
    }
    
    .lotto-card {
        width: 148mm;    /* A5 ширина */
        height: 120mm;   /* высота с запасом */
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
        height: 95mm;
    }
    
    .lotto-card .grid-cell {
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1.5px solid #333;
        font-size: 16pt;
        font-weight: bold;
        font-family: 'Arial', sans-serif;
        border-radius: 2mm;
        background: #fff;
    }
    
    /* Линия отреза между билетами */
    .lotto-card + .lotto-card {
        border-top: 1px dashed #ccc;
    }
    
    /* Скрываем UI */
    body * { visibility: hidden; }
    .print-lotto-cards, .print-lotto-cards * { visibility: visible; }
    .print-lotto-cards { 
        position: absolute; 
        left: 0; 
        top: 0; 
    }
}
```

**Визуальный вид билета:**
```
┌──────────────────────────────────────────┐
│         🎵 МУЗЫКАЛЬНОЕ ЛОТО 🎵          │
│         Билет № 007                      │
│┌────┬────┬────┬────┬────┬────┐          │
││ 03 │ 17 │ 28 │ 45 │ 61 │ 78 │          │
│├────┼────┼────┼────┼────┼────┤          │
││ 07 │ 22 │ 34 │ 51 │ 66 │ 83 │          │
│├────┼────┼────┼────┼────┼────┤          │
││ 11 │ 25 │ 39 │ 55 │ 70 │ 85 │          │
│├────┼────┼────┼────┼────┼────┤          │
││ 14 │ 30 │ 42 │ 58 │ 73 │ 88 │          │
│├────┼────┼────┼────┼────┼────┤          │
││ 19 │ 33 │ 48 │ 63 │ 76 │ 90 │          │
│└────┴────┴────┴────┴────┴────┘          │
└──────────────────────────────────────────┘
```

**Алгоритм генерации уникальных билетов:**
- Каждый билет содержит 30 уникальных чисел из диапазона 1-90.
- Числа размещаются в сетке 6×5.
- Опционально: в каждом столбце числа из определённой декады (как в классическом лото: 1-9, 10-19, ..., 80-90).
- Проверка уникальности: два билета не должны иметь одинаковый набор чисел.

---

### 6.7. Игровые экраны (Проектор) — общие принципы

| Характеристика | Значение |
|----------------|----------|
| Разрешение | Адаптивное (Full HD / 4K) |
| Ориентация | Landscape (альбомная) |
| Фон | Тёмный (для проектора) |
| Шрифты | Крупные (минимум 24pt для текста, 72pt+ для номеров/счёта) |
| Анимации | CSS transitions + keyframes (без тяжёлых JS-библиотек) |
| Звуки | Web Audio API (звуки бочонка, правильного ответа, таймера) |
| Управление | Клавиатура (пробел = следующий шаг, стрелки = навигация) |

---

## 7. Дорожная карта (Этапы разработки)

### Этап 2: SQL-дамп и конфигурации IIS

**Задача:** Подготовить фундамент — базу данных и серверную конфигурацию.

| # | Задача | Результат |
|---|--------|-----------|
| 2.1 | Создать `database/schema.sql` со всеми таблицами | Готовый дамп для импорта в MySQL |
| 2.2 | Создать `database/seed.sql` с начальными данными | 5-10 тематик, настройки по умолчанию |
| 2.3 | Создать `web.config` для IIS | URL Rewrite, MIME, лимиты |
| 2.4 | Создать `.env.example` и `api/config/*.php` | Конфигурация приложения |
| 2.5 | Создать `api/bootstrap.php` | Автозагрузка, PDO, инициализация |
| 2.6 | Создать `api/src/Core/` (Router, Request, Response, Database) | Базовые классы ядра |

**Критерий готовности:** MySQL-дамп импортируется без ошибок, `web.config` корректно маршрутизирует запросы, PHP-ядро отвечает на `/api/v1/settings`.

---

### Этап 3: PHP API и загрузка файлов

**Задача:** Реализовать полный REST API для CRUD операций и загрузки медиа.

| # | Задача | Результат |
|---|--------|-----------|
| 3.1 | Models: Theme, MusicTrack, Movie, JeopardyPack + связующие | Все модели с CRUD |
| 3.2 | Controllers + Routes: Themes, MusicTracks, Movies | CRUD эндпоинты работают |
| 3.3 | FileUploader: безопасная загрузка с IIS-совместимостью | Загрузка mp3, mp4, mid, lrc |
| 3.4 | Controllers: QuizQuestions, QuizSessions | Вопросы и сборка квиза |
| 3.5 | Controllers: LottoSessions, LottoCards | Лото + генерация билетов |
| 3.6 | Controllers: JeopardyPacks, Topics, Questions | Своя игра |
| 3.7 | Controllers: VoiceSessions, Performances, JuryScores | Шоу Голос |
| 3.8 | Controllers: GameSessions (управление состоянием) | Игровые сессии |
| 3.9 | Controllers: Media, Export, Settings | Медиа и экспорт |
| 3.10 | Валидация, обработка ошибок, middleware | Надёжность API |

**Критерий готовности:** Все эндпоинты из раздела 4 работают через Postman/cURL. Файлы загружаются и корректно отдаются через IIS.

---

### Этап 4: Python-воркеры

**Задача:** Реализовать и протестировать CLI-скрипты.

| # | Задача | Результат |
|---|--------|-----------|
| 4.1 | `workers/requirements.txt` + настройка окружения | Python-окружение готово |
| 4.2 | `cut_midi.py`: базовая нарезка (без offset) | Нарезка работает |
| 4.3 | `cut_midi.py`: выбор дорожки, фильтрация аккордов | Корректный выбор мелодии |
| 4.4 | `cut_midi.py`: параметр `--offset` (сдвиг стартовой ноты) | Ручная корректировка |
| 4.5 | Интеграция: PHP `WorkerRunner` → `cut_midi.py` | PHP вызывает скрипт, сохраняет пути в БД |
| 4.6 | `score_vocal.py`: извлечение F0 через pyin | Питч-контур вокала |
| 4.7 | `score_vocal.py`: выравнивание с эталоном (DTW) | Сопоставление с MIDI |
| 4.8 | `score_vocal.py`: формула оценки 1-10 | Скоринг работает |
| 4.9 | Интеграция: PHP → `score_vocal.py` (при загрузке аудио) | Полный цикл Шоу Голос |
| 4.10 | Тестирование на реальных MIDI и вокальных записях | Стабильность |

**Критерий готовности:** Загрузка MIDI в админке автоматически создаёт 5 нарезок. Загрузка вокала возвращает оценку 1-10.

---

### Этап 5: Админ-панель и печатные формы

**Задача:** Реализовать UI для управления базой и подготовки игр.

| # | Задача | Результат |
|---|--------|-----------|
| 5.1 | Настройка проекта: Vite + React/Vue + Tailwind + TypeScript | Сборка работает |
| 5.2 | Layout админки: Sidebar + Header + роутинг | Навигация готова |
| 5.3 | Страница тематик (CRUD) | Управление темами |
| 5.4 | Страница треков: список + фильтры + поиск | Каталог музыки |
| 5.5 | Страница редактирования трека: метаданные + загрузка файлов | Полное редактирование |
| 5.6 | MIDI-нарезчик UI: загрузка, предпрослушка, сдвиг ноты | Интерактивная нарезка |
| 5.7 | Редактор вопросов квиза (для треков и фильмов) | Вопросы привязаны |
| 5.8 | Страница фильмов: CRUD + загрузка видео | Каталог фильмов |
| 5.9 | Сборщик квиза: выбор тем → раунды → авто/ручной подбор | Готовые сессии |
| 5.10 | Печать бланков квиза (А6, 4 на А4) | Бланки печатаются |
| 5.11 | Сборщик лото: выбор треков → сетка 90 номеров | Сессии лото |
| 5.12 | Генерация и печать билетов лото (А5, 2 на А4) | Билеты печатаются |
| 5.13 | Сборщик «Угадай мелодию» | Сессии melody |
| 5.14 | Конструктор «Своя игра»: темы, вопросы, спец-ячейки | Пакеты готовы |
| 5.15 | Сборщик «Шоу Голос»: выбор треков, участники | Сессии voice |
| 5.16 | Запуск игры: создание game_session → переход на экран | Связка админка→проектор |

**Критерий готовности:** Полная админка позволяет наполнить базу, собрать любую игру, распечатать материалы и запустить игровой экран.

---

### Этап 6: Игровые экраны (Режим Ведущего / Проектора)

**Задача:** Реализовать все игровые режимы на большом экране.

| # | Задача | Результат |
|---|--------|-----------|
| 6.1 | Экран выбора игры + ввод session_key | Стартовый экран |
| 6.2 | **Музыкальный/Кино-квиз:** вопрос → медиа → таймер → ответ → счёт | Полная механика квиза |
| 6.3 | **Музыкальное/Кино-лото:** табло 90 номеров + ввод бочонка + автоплей | Полная механика лото |
| 6.4 | **Угадай мелодию:** 4 тура + суперигра + MIDI-плеер + категории | Полная механика melody |
| 6.5 | **Своя игра:** табло + открытие ячеек + кот в мешке + аукцион | Полная механика jeopardy |
| 6.6 | **Шоу Голос:** караоке + запись + оценка ИИ + жюри + итог | Полная механика voice |
| 6.7 | Панель жюри (мобильная версия) | Оценки с телефонов |
| 6.8 | Управление с клавиатуры (пробел, стрелки, цифры) | Удобство ведущего |
| 6.9 | Звуковые эффекты (бочонок, таймер, фанфары) | Атмосфера |
| 6.10 | Финальная интеграция, тестирование, оптимизация | Готовый продукт |

**Критерий готовности:** Все 5 игровых режимов работают на проекторе, управляются с админки, ведут счёт, воспроизводят медиа.

---

### Сводная таблица этапов

| Этап | Название | Примерный объём | Зависимости |
|------|----------|-----------------|-------------|
| **2** | SQL + IIS конфиги | ~15 файлов | — |
| **3** | PHP API + загрузка | ~40 файлов | Этап 2 |
| **4** | Python воркеры | ~5 файлов + интеграция | Этап 3 |
| **5** | Админ-панель + печать | ~50 файлов | Этап 3 |
| **6** | Игровые экраны | ~40 файлов | Этапы 3, 4, 5 |

---

## Приложение A: Глоссарий терминов

| Термин | Определение |
|--------|-------------|
| **Квиз** | Викторина с вопросами по музыке или кино, с проигрыванием фрагментов |
| **Лото** | Игра с бочонками (1-90), каждому номеру соответствует трек/фильм |
| **Угадай мелодию** | Угадывание песни по MIDI-фрагменту (от 3 до 7 нот) |
| **Своя игра** | Формат «Jeopardy» с темами и номиналами 100-1000 |
| **Кот в мешке** | Спец-вопрос, который можно передать другому игроку |
| **Аукцион** | Спец-вопрос, где игроки торгуются ставками |
| **Шоу Голос** | Караоке-конкурс с ИИ-оценкой вокала |
| **MIDI-нарезка** | Автоматическое создание фрагментов MIDI с 3-7 нотами |
| **F0 (основной тон)** | Базовая частота голосового сигнала (питч) |
| **DTW** | Dynamic Time Warping — алгоритм выравнивания временных рядов |

---

## Приложение B: Контрольный чеклист развёртывания

- [ ] IIS установлен с модулем URL Rewrite
- [ ] PHP 8.1+ установлен и настроен (php.ini)
- [ ] MySQL 8.0+ установлен, БД создана, схема импортирована
- [ ] Python 3.9+ установлен, зависимости из `requirements.txt` установлены
- [ ] Директория `/uploads/` создана с правами IUSR/IIS_IUSRS
- [ ] `web.config` скопирован в корень проекта
- [ ] `.env` заполнен реальными значениями
- [ ] Frontend собран (`npm run build` → `public/`)
- [ ] Дефолтные медиафайлы размещены в `/uploads/default/`
- [ ] API отвечает на `GET /api/v1/settings`
- [ ] Тестовая загрузка файла работает

---

*Конец документа. Данный план является опорной спецификацией и может дополняться по мере разработки.*
