-- ============================================================
-- Музыкальные и Киноигры — Схема базы данных (MySQL 8.0+)
-- Движок: InnoDB | Кодировка: utf8mb4 | Collation: utf8mb4_unicode_ci
-- Версия: 1.2 (актуализировано под продакшн + Шоу Голос)
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ============================================================
-- 0. ПОЛЬЗОВАТЕЛИ (Администратор и Ведущие)
-- ============================================================

DROP TABLE IF EXISTS `users`;
CREATE TABLE `users` (
    `id`                INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `login`             VARCHAR(100) NOT NULL,
    `email`             VARCHAR(255) NOT NULL,
    `display_name`      VARCHAR(255) NOT NULL,
    `password_hash`     VARCHAR(255) NOT NULL,
    `role`              ENUM('admin', 'host') NOT NULL DEFAULT 'host',
    `is_active`         TINYINT(1) NOT NULL DEFAULT 1,
    `reset_token`       VARCHAR(128) NULL,
    `reset_expires_at`  DATETIME NULL,
    `created_at`        TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_login` (`login`),
    UNIQUE KEY `uk_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 1. СПРАВОЧНИК ТЕМ
-- ============================================================

DROP TABLE IF EXISTS `themes`;
CREATE TABLE `themes` (
    `id`            INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name`          VARCHAR(255) NOT NULL,
    `slug`          VARCHAR(255) NOT NULL,
    `description`   TEXT NULL,
    `color`         VARCHAR(7) DEFAULT '#3B82F6',
    `icon`          VARCHAR(100) NULL,
    `sort_order`    INT UNSIGNED DEFAULT 0,
    `is_active`     TINYINT(1) DEFAULT 1,
    `created_at`    DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`    DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_slug` (`slug`),
    INDEX `idx_active_sort` (`is_active`, `sort_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 2. МУЗЫКАЛЬНЫЕ ТРЕКИ
-- ============================================================

DROP TABLE IF EXISTS `music_tracks`;
CREATE TABLE `music_tracks` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `created_by_user_id`  INT UNSIGNED NULL,
    `is_public`           TINYINT(1) NOT NULL DEFAULT 1,
    `title`               VARCHAR(500) NOT NULL,
    `artist`              VARCHAR(500) NOT NULL,
    `album`               VARCHAR(500) NULL,
    `release_year`        SMALLINT UNSIGNED NULL,
    `genre`               VARCHAR(200) NULL,
    `duration_seconds`    INT UNSIGNED NULL,

    -- Медиафайлы (относительные URL: /uploads/...)
    `full_track_path`     VARCHAR(1000) NULL,
    `video_clip_path`     VARCHAR(1000) NULL,
    `midi_full_path`      VARCHAR(1000) NULL,
    `minus_path`          VARCHAR(1000) NULL,
    `subtitle_path`       VARCHAR(1000) NULL,

    -- Флаги доступности режимов
    `has_quiz_questions`  TINYINT(1) DEFAULT 0,
    `has_lotto_entry`     TINYINT(1) DEFAULT 0,
    `has_melody_midi`     TINYINT(1) DEFAULT 0,
    `has_voice_show`      TINYINT(1) DEFAULT 0,

    `notes`               TEXT NULL,
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_artist_title` (`artist`(191), `title`(191)),
    INDEX `idx_genre` (`genre`),
    INDEX `idx_year` (`release_year`),
    INDEX `idx_has_quiz` (`has_quiz_questions`),
    INDEX `idx_has_lotto` (`has_lotto_entry`),
    INDEX `idx_has_melody` (`has_melody_midi`),
    INDEX `idx_has_voice` (`has_voice_show`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- ============================================================
-- 3. СВЯЗЬ ТРЕКОВ И ТЕМ (M:N)
-- ============================================================

DROP TABLE IF EXISTS `music_track_themes`;
CREATE TABLE `music_track_themes` (
    `music_track_id`  INT UNSIGNED NOT NULL,
    `theme_id`        INT UNSIGNED NOT NULL,
    PRIMARY KEY (`music_track_id`, `theme_id`),
    INDEX `idx_theme` (`theme_id`),
    CONSTRAINT `fk_mtt_track` FOREIGN KEY (`music_track_id`) REFERENCES `music_tracks`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_mtt_theme` FOREIGN KEY (`theme_id`) REFERENCES `themes`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 4. ВОПРОСЫ К МУЗЫКАЛЬНЫМ ТРЕКАМ (Квиз)
-- ============================================================

DROP TABLE IF EXISTS `music_track_questions`;
CREATE TABLE `music_track_questions` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `music_track_id`      INT UNSIGNED NOT NULL,
    `question_text`       TEXT NOT NULL,
    `answer_text`         VARCHAR(1000) NOT NULL,
    `answer_options`      JSON NULL,
    `answer_type`         ENUM('text', 'single_choice', 'multiple_choice') NOT NULL DEFAULT 'text',
    `timecode_start`      DECIMAL(10,2) NULL,
    `timecode_end`        DECIMAL(10,2) NULL,
    `host_comment`        TEXT NULL,
    `media_type`          ENUM('none', 'image', 'video') NOT NULL DEFAULT 'none',
    `media_path`          VARCHAR(500) NULL,
    `auto_play_track`     TINYINT(1) NOT NULL DEFAULT 1,
    `difficulty`          TINYINT UNSIGNED DEFAULT 1,
    `sort_order`          INT UNSIGNED DEFAULT 0,
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_track` (`music_track_id`),
    CONSTRAINT `fk_mtq_track` FOREIGN KEY (`music_track_id`) REFERENCES `music_tracks`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 5. НАРЕЗКИ MIDI (Угадай мелодию)
-- ============================================================

DROP TABLE IF EXISTS `music_track_midi_cuts`;
CREATE TABLE `music_track_midi_cuts` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `music_track_id`      INT UNSIGNED NOT NULL,
    `note_count`          TINYINT UNSIGNED NOT NULL,
    `file_path`           VARCHAR(1000) NOT NULL,
    `start_note_offset`   INT UNSIGNED DEFAULT 0,
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_track_notes` (`music_track_id`, `note_count`),
    INDEX `idx_note_count` (`note_count`),
    CONSTRAINT `fk_mmc_track` FOREIGN KEY (`music_track_id`) REFERENCES `music_tracks`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 6. ФИЛЬМЫ
-- ============================================================

DROP TABLE IF EXISTS `movies`;
CREATE TABLE `movies` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `created_by_user_id`  INT UNSIGNED NULL,
    `is_public`           TINYINT(1) NOT NULL DEFAULT 1,
    `title`               VARCHAR(500) NOT NULL,
    `director`            VARCHAR(500) NULL,
    `main_cast`           TEXT NULL,
    `release_year`        SMALLINT UNSIGNED NULL,
    `genre`               VARCHAR(200) NULL,
    `imdb_url`            VARCHAR(1000) NULL,
    `kinopoisk_url`       VARCHAR(1000) NULL,
    `duration_seconds`    INT UNSIGNED NULL,

    `video_clip_path`     VARCHAR(1000) NULL,
    `screenshot_path`     VARCHAR(1000) NULL,

    `has_quiz_questions`  TINYINT(1) DEFAULT 0,
    `has_lotto_entry`     TINYINT(1) DEFAULT 0,

    `notes`               TEXT NULL,
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_title` (`title`(191)),
    INDEX `idx_year` (`release_year`),
    INDEX `idx_genre` (`genre`),
    INDEX `idx_has_quiz` (`has_quiz_questions`),
    INDEX `idx_has_lotto` (`has_lotto_entry`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- ============================================================
-- 7. СВЯЗЬ ФИЛЬМОВ И ТЕМ (M:N)
-- ============================================================

DROP TABLE IF EXISTS `movie_themes`;
CREATE TABLE `movie_themes` (
    `movie_id`    INT UNSIGNED NOT NULL,
    `theme_id`    INT UNSIGNED NOT NULL,
    PRIMARY KEY (`movie_id`, `theme_id`),
    INDEX `idx_theme` (`theme_id`),
    CONSTRAINT `fk_mt_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_mt_theme` FOREIGN KEY (`theme_id`) REFERENCES `themes`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 8. ВОПРОСЫ К ФИЛЬМАМ (Кино-квиз)
-- ============================================================

DROP TABLE IF EXISTS `movie_questions`;
CREATE TABLE `movie_questions` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `movie_id`            INT UNSIGNED NOT NULL,
    `question_text`       TEXT NOT NULL,
    `answer_text`         VARCHAR(1000) NOT NULL,
    `answer_options`      JSON NULL,
    `answer_type`         ENUM('text', 'single_choice', 'multiple_choice') DEFAULT 'text',
    `timecode_start`      DECIMAL(10,2) NULL,
    `timecode_end`        DECIMAL(10,2) NULL,
    `screenshot_path`     VARCHAR(1000) NULL,
    `media_type`          ENUM('none', 'image', 'video') DEFAULT 'none',
    `media_path`          VARCHAR(1000) NULL,
    `host_comment`        TEXT NULL,
    `auto_play_clip`      TINYINT(1) DEFAULT 1,
    `difficulty`          TINYINT UNSIGNED DEFAULT 1,
    `sort_order`          INT UNSIGNED DEFAULT 0,
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_movie` (`movie_id`),
    CONSTRAINT `fk_mq_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 9. ПАКЕТЫ СВОЕЙ ИГРЫ
-- ============================================================

DROP TABLE IF EXISTS `jeopardy_packs`;
CREATE TABLE `jeopardy_packs` (
    `id`              INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name`            VARCHAR(500) NOT NULL,
    `type`            ENUM('music', 'movie') NOT NULL,
    `description`     TEXT NULL,
    `round_number`    TINYINT UNSIGNED DEFAULT 1,
    `is_active`       TINYINT(1) DEFAULT 1,
    `created_at`      DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_type` (`type`),
    INDEX `idx_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 10. ТЕМЫ СВОЕЙ ИГРЫ
-- ============================================================

DROP TABLE IF EXISTS `jeopardy_topics`;
CREATE TABLE `jeopardy_topics` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `jeopardy_pack_id`    INT UNSIGNED NOT NULL,
    `name`                VARCHAR(500) NOT NULL,
    `sort_order`          TINYINT UNSIGNED DEFAULT 0,
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_pack_sort` (`jeopardy_pack_id`, `sort_order`),
    CONSTRAINT `fk_jt_pack` FOREIGN KEY (`jeopardy_pack_id`) REFERENCES `jeopardy_packs`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 11. ВОПРОСЫ СВОЕЙ ИГРЫ
-- ============================================================

DROP TABLE IF EXISTS `jeopardy_questions`;
CREATE TABLE `jeopardy_questions` (
    `id`                      INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `jeopardy_topic_id`       INT UNSIGNED NOT NULL,
    `value`                   SMALLINT UNSIGNED NOT NULL,
    `question_text`           TEXT NOT NULL,
    `answer_text`             VARCHAR(1000) NOT NULL,
    `special_type`            ENUM('normal', 'cat_in_bag', 'auction') DEFAULT 'normal',
    `media_type`              ENUM('none', 'audio', 'video', 'image') DEFAULT 'none',
    `media_path`              VARCHAR(1000) NULL,
    `linked_music_track_id`   INT UNSIGNED NULL,
    `linked_movie_id`         INT UNSIGNED NULL,
    `sort_order`              TINYINT UNSIGNED DEFAULT 0,
    `is_answered`             TINYINT(1) DEFAULT 0,
    `created_at`              DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_topic_value` (`jeopardy_topic_id`, `value`),
    INDEX `idx_special` (`special_type`),
    CONSTRAINT `fk_jq_topic` FOREIGN KEY (`jeopardy_topic_id`) REFERENCES `jeopardy_topics`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_jq_music` FOREIGN KEY (`linked_music_track_id`) REFERENCES `music_tracks`(`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_jq_movie` FOREIGN KEY (`linked_movie_id`) REFERENCES `movies`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 12. СЕССИИ КВИЗА
-- ============================================================

DROP TABLE IF EXISTS `quiz_sessions`;
CREATE TABLE `quiz_sessions` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `created_by_user_id`  INT UNSIGNED NULL,
    `is_public`           TINYINT(1) NOT NULL DEFAULT 1,
    `name`                VARCHAR(500) NOT NULL,
    `type`                ENUM('music', 'movie') NOT NULL,
    `config`              JSON NOT NULL,
    `status`              ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_type_status` (`type`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- ============================================================
-- 13. РАУНДЫ СЕССИИ КВИЗА
-- ============================================================

DROP TABLE IF EXISTS `quiz_session_rounds`;
CREATE TABLE `quiz_session_rounds` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `quiz_session_id`     INT UNSIGNED NOT NULL,
    `round_number`        TINYINT UNSIGNED NOT NULL,
    `round_name`          VARCHAR(255) NULL,
    `sort_order`          INT UNSIGNED DEFAULT 0,
    PRIMARY KEY (`id`),
    INDEX `idx_session` (`quiz_session_id`),
    CONSTRAINT `fk_qsr_session` FOREIGN KEY (`quiz_session_id`) REFERENCES `quiz_sessions`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 14. ВОПРОСЫ В РАУНДАХ КВИЗА
-- ============================================================

DROP TABLE IF EXISTS `quiz_session_questions`;
CREATE TABLE `quiz_session_questions` (
    `id`                          INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `quiz_session_round_id`       INT UNSIGNED NOT NULL,
    `question_type`               ENUM('music', 'movie') NOT NULL,
    `source_question_id`          INT UNSIGNED NOT NULL,
    `sort_order`                  INT UNSIGNED DEFAULT 0,
    PRIMARY KEY (`id`),
    INDEX `idx_round` (`quiz_session_round_id`),
    CONSTRAINT `fk_qsq_round` FOREIGN KEY (`quiz_session_round_id`) REFERENCES `quiz_session_rounds`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 15. СЕССИИ ЛОТО
-- ============================================================

DROP TABLE IF EXISTS `lotto_sessions`;
CREATE TABLE `lotto_sessions` (
    `id`              INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name`            VARCHAR(500) NOT NULL,
    `type`            ENUM('music', 'movie') NOT NULL,
    `total_numbers`   SMALLINT UNSIGNED DEFAULT 90,
    `item_ids`        JSON NOT NULL,
    `status`          ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    `created_at`      DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_type_status` (`type`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 16. БИЛЕТЫ ЛОТО
-- ============================================================

DROP TABLE IF EXISTS `lotto_cards`;
CREATE TABLE `lotto_cards` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `lotto_session_id`    INT UNSIGNED NOT NULL,
    `card_number`         SMALLINT UNSIGNED NOT NULL,
    `numbers_grid`        JSON NOT NULL,
    `is_printed`          TINYINT(1) DEFAULT 0,
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_session` (`lotto_session_id`),
    UNIQUE KEY `uk_session_card` (`lotto_session_id`, `card_number`),
    CONSTRAINT `fk_lc_session` FOREIGN KEY (`lotto_session_id`) REFERENCES `lotto_sessions`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 17. СЕССИИ «УГАДАЙ МЕЛОДИЮ»
-- ============================================================

DROP TABLE IF EXISTS `melody_sessions`;
CREATE TABLE `melody_sessions` (
    `id`              INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name`            VARCHAR(500) NOT NULL,
    `config`          JSON NOT NULL,
    `status`          ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    `created_at`      DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 18. СЕССИИ «ШОУ ГОЛОС»
-- ============================================================

DROP TABLE IF EXISTS `voice_sessions`;
CREATE TABLE `voice_sessions` (
    `id`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `created_by_user_id`  INT UNSIGNED NULL,
    `is_public`           TINYINT(1) NOT NULL DEFAULT 1,
    `name`                VARCHAR(500) NOT NULL,
    `config`              JSON NOT NULL,
    `jury_pin`            CHAR(4) NULL,
    `jury_count`          TINYINT UNSIGNED NOT NULL DEFAULT 3,
    `status`              ENUM('draft', 'ready', 'in_progress', 'finished') DEFAULT 'draft',
    `created_at`          DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`          DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_status` (`status`),
    INDEX `idx_voice_creator` (`created_by_user_id`, `is_public`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 19. ВЫСТУПЛЕНИЯ В «ШОУ ГОЛОС»
-- ============================================================

DROP TABLE IF EXISTS `voice_performances`;
CREATE TABLE `voice_performances` (
    `id`                      INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `voice_session_id`        INT UNSIGNED NOT NULL,
    `participant_name`        VARCHAR(255) NOT NULL,
    `music_track_id`          INT UNSIGNED NOT NULL,
    `lyrics_text`             MEDIUMTEXT NULL,
    `performance_order`       TINYINT UNSIGNED DEFAULT 0,
    `ai_score`                DECIMAL(4,2) NULL,
    `ai_score_details`        JSON NULL,
    `jury_total_score`        DECIMAL(6,2) DEFAULT 0.00,
    `total_score`             DECIMAL(6,2) DEFAULT 0.00,
    `recorded_audio_path`     VARCHAR(1000) NULL,
    `status`                  ENUM('pending', 'recording', 'scoring', 'scored', 'error') NOT NULL DEFAULT 'pending',
    `created_at`              DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`              DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_session` (`voice_session_id`),
    INDEX `idx_participant` (`participant_name`),
    CONSTRAINT `fk_vp_session` FOREIGN KEY (`voice_session_id`) REFERENCES `voice_sessions`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vp_track` FOREIGN KEY (`music_track_id`) REFERENCES `music_tracks`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 20. ОЦЕНКИ ЖЮРИ
-- ============================================================

DROP TABLE IF EXISTS `voice_jury_scores`;
CREATE TABLE `voice_jury_scores` (
    `id`                      INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `voice_performance_id`    INT UNSIGNED NOT NULL,
    `juror_name`              VARCHAR(255) NOT NULL,
    `juror_number`            TINYINT UNSIGNED NOT NULL,
    `score`                   DECIMAL(4,2) NOT NULL,
    `comment`                 TEXT NULL,
    `created_at`              DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`              DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_performance` (`voice_performance_id`),
    UNIQUE KEY `uk_performance_juror` (`voice_performance_id`, `juror_number`),
    CONSTRAINT `fk_vjs_performance` FOREIGN KEY (`voice_performance_id`) REFERENCES `voice_performances`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 21. ИГРОВЫЕ СЕССИИ (общая таблица состояния)
-- ============================================================

DROP TABLE IF EXISTS `game_sessions`;
CREATE TABLE `game_sessions` (
    `id`              INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `session_key`     VARCHAR(64) NOT NULL,
    `game_type`       ENUM('quiz', 'lotto', 'melody', 'jeopardy', 'voice_show') NOT NULL,
    `source_id`       INT UNSIGNED NOT NULL,
    `state`           JSON NOT NULL,
    `teams`           JSON NULL,
    `current_step`    INT UNSIGNED DEFAULT 0,
    `status`          ENUM('waiting', 'active', 'paused', 'finished') DEFAULT 'waiting',
    `created_at`      DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at`      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_session_key` (`session_key`),
    INDEX `idx_type_status` (`game_type`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 22. НАСТРОЙКИ ПРИЛОЖЕНИЯ
-- ============================================================

DROP TABLE IF EXISTS `settings`;
CREATE TABLE `settings` (
    `setting_key`     VARCHAR(255) NOT NULL,
    `setting_value`   TEXT NULL,
    `setting_type`    ENUM('string', 'number', 'boolean', 'json') DEFAULT 'string',
    `updated_at`      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
