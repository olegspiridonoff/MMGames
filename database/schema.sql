CREATE DATABASE IF NOT EXISTS `music_kino_games`
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `music_kino_games`;

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS `users` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `login` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `display_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `password_hash` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('admin','host') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'host',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `reset_token` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reset_expires_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `login` (`login`),
  UNIQUE KEY `email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `settings` (
  `setting_key` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `setting_value` text COLLATE utf8mb4_unicode_ci,
  `setting_type` enum('string','number','boolean','json') COLLATE utf8mb4_unicode_ci DEFAULT 'string',
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `themes` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `slug` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `category` enum('music','movie') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'music',
  `description` text COLLATE utf8mb4_unicode_ci,
  `color` varchar(7) COLLATE utf8mb4_unicode_ci DEFAULT '#3B82F6',
  `icon` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sort_order` int unsigned DEFAULT '0',
  `is_active` tinyint(1) DEFAULT '1',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_slug` (`slug`),
  KEY `idx_active_sort` (`is_active`,`sort_order`),
  KEY `idx_category_active` (`category`,`is_active`,`sort_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `movies` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `created_by_user_id` int unsigned DEFAULT NULL,
  `is_public` tinyint(1) NOT NULL DEFAULT '1',
  `title` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `director` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `main_cast` text COLLATE utf8mb4_unicode_ci,
  `release_year` smallint unsigned DEFAULT NULL,
  `genre` varchar(200) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `imdb_url` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `kinopoisk_url` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `duration_seconds` int unsigned DEFAULT NULL,
  `video_clip_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `screenshot_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lotto_start_sec` decimal(10,2) NOT NULL DEFAULT '0.00',
  `has_quiz_questions` tinyint(1) DEFAULT '0',
  `has_lotto_entry` tinyint(1) DEFAULT '0',
  `notes` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_title` (`title`(191)),
  KEY `idx_year` (`release_year`),
  KEY `idx_genre` (`genre`),
  KEY `idx_has_quiz` (`has_quiz_questions`),
  KEY `idx_has_lotto` (`has_lotto_entry`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `movie_questions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `movie_id` int unsigned NOT NULL,
  `question_text` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `answer_text` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  `answer_options` json DEFAULT NULL,
  `answer_type` enum('text','single_choice','multiple_choice') COLLATE utf8mb4_unicode_ci DEFAULT 'text',
  `timecode_start` decimal(10,2) DEFAULT NULL,
  `timecode_end` decimal(10,2) DEFAULT NULL,
  `screenshot_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `media_type` enum('none','image','video') COLLATE utf8mb4_unicode_ci DEFAULT 'none',
  `media_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `host_comment` text COLLATE utf8mb4_unicode_ci,
  `auto_play_clip` tinyint(1) DEFAULT '1',
  `difficulty` tinyint unsigned DEFAULT '1',
  `sort_order` int unsigned DEFAULT '0',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_movie` (`movie_id`),
  CONSTRAINT `fk_mq_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `movie_themes` (
  `movie_id` int unsigned NOT NULL,
  `theme_id` int unsigned NOT NULL,
  PRIMARY KEY (`movie_id`,`theme_id`),
  KEY `idx_theme` (`theme_id`),
  CONSTRAINT `fk_mt_movie` FOREIGN KEY (`movie_id`) REFERENCES `movies` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mt_theme` FOREIGN KEY (`theme_id`) REFERENCES `themes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `music_tracks` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `created_by_user_id` int unsigned DEFAULT NULL,
  `is_public` tinyint(1) NOT NULL DEFAULT '1',
  `title` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `artist` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `album` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `release_year` smallint unsigned DEFAULT NULL,
  `genre` varchar(200) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `duration_seconds` int unsigned DEFAULT NULL,
  `full_track_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `video_clip_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `vk_video_url` varchar(2048) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `midi_full_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `minus_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `vocals_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `subtitle_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lotto_start_sec` decimal(10,2) NOT NULL DEFAULT '0.00',
  `lotto_use_subtitles` tinyint(1) NOT NULL DEFAULT '1',
  `has_quiz_questions` tinyint(1) DEFAULT '0',
  `has_lotto_entry` tinyint(1) DEFAULT '0',
  `has_melody_midi` tinyint(1) DEFAULT '0',
  `has_voice_show` tinyint(1) DEFAULT '0',
  `notes` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_artist_title` (`artist`(191),`title`(191)),
  KEY `idx_genre` (`genre`),
  KEY `idx_year` (`release_year`),
  KEY `idx_has_quiz` (`has_quiz_questions`),
  KEY `idx_has_lotto` (`has_lotto_entry`),
  KEY `idx_has_melody` (`has_melody_midi`),
  KEY `idx_has_voice` (`has_voice_show`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `music_track_midi_cuts` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `music_track_id` int unsigned NOT NULL,
  `note_count` tinyint unsigned NOT NULL,
  `file_path` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  `start_note_offset` int unsigned DEFAULT '0',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_track_notes` (`music_track_id`,`note_count`),
  KEY `idx_note_count` (`note_count`),
  CONSTRAINT `fk_mmc_track` FOREIGN KEY (`music_track_id`) REFERENCES `music_tracks` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `music_track_questions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `music_track_id` int unsigned NOT NULL,
  `question_text` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `answer_text` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  `answer_options` json DEFAULT NULL,
  `answer_type` enum('text','single_choice','multiple_choice') COLLATE utf8mb4_unicode_ci NOT NULL,
  `timecode_start` decimal(10,2) DEFAULT NULL,
  `timecode_end` decimal(10,2) DEFAULT NULL,
  `host_comment` text COLLATE utf8mb4_unicode_ci,
  `media_type` enum('none','image','video') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'none',
  `media_path` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `auto_play_track` tinyint(1) NOT NULL DEFAULT '1',
  `difficulty` tinyint unsigned DEFAULT '1',
  `sort_order` int unsigned DEFAULT '0',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_track` (`music_track_id`),
  CONSTRAINT `fk_mtq_track` FOREIGN KEY (`music_track_id`) REFERENCES `music_tracks` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `music_track_themes` (
  `music_track_id` int unsigned NOT NULL,
  `theme_id` int unsigned NOT NULL,
  PRIMARY KEY (`music_track_id`,`theme_id`),
  KEY `idx_theme` (`theme_id`),
  CONSTRAINT `fk_mtt_theme` FOREIGN KEY (`theme_id`) REFERENCES `themes` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mtt_track` FOREIGN KEY (`music_track_id`) REFERENCES `music_tracks` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `game_sessions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `session_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `game_type` enum('quiz','lotto','melody','jeopardy','voice_show') COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_id` int unsigned NOT NULL,
  `state` json NOT NULL,
  `teams` json DEFAULT NULL,
CREATE TABLE IF NOT EXISTS `game_sessions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `session_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `game_type` enum('quiz','lotto','melody','jeopardy','voice_show') COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_id` int unsigned NOT NULL,
  `state` json NOT NULL,
  `teams` json DEFAULT NULL,
  `current_step` int unsigned DEFAULT '0',
  `status` enum('waiting','active','paused','finished') COLLATE utf8mb4_unicode_ci DEFAULT 'waiting',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_session_key` (`session_key`),
  KEY `idx_type_status` (`game_type`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `quiz_sessions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `created_by_user_id` int unsigned DEFAULT NULL,
  `is_public` tinyint(1) NOT NULL DEFAULT '1',
  `name` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` enum('music','movie') COLLATE utf8mb4_unicode_ci NOT NULL,
  `config` json NOT NULL,
  `status` enum('draft','ready','in_progress','finished') COLLATE utf8mb4_unicode_ci DEFAULT 'draft',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_type_status` (`type`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `quiz_session_rounds` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `quiz_session_id` int unsigned NOT NULL,
  `round_number` tinyint unsigned NOT NULL,
  `round_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sort_order` int unsigned DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `idx_session` (`quiz_session_id`),
  CONSTRAINT `fk_qsr_session` FOREIGN KEY (`quiz_session_id`) REFERENCES `quiz_sessions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `quiz_session_questions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `quiz_session_round_id` int unsigned NOT NULL,
  `question_type` enum('music','movie') COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_question_id` int unsigned NOT NULL,
  `sort_order` int unsigned DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `idx_round` (`quiz_session_round_id`),
  CONSTRAINT `fk_qsq_round` FOREIGN KEY (`quiz_session_round_id`) REFERENCES `quiz_session_rounds` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lotto_sessions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `created_by_user_id` int unsigned DEFAULT NULL,
  `is_public` tinyint(1) NOT NULL DEFAULT '1',
  `name` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` enum('music','movie') COLLATE utf8mb4_unicode_ci NOT NULL,
  `total_numbers` smallint unsigned DEFAULT '90',
  `item_ids` json NOT NULL,
  `config` json DEFAULT NULL,
  `status` enum('draft','ready','in_progress','finished') COLLATE utf8mb4_unicode_ci DEFAULT 'draft',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_type_status` (`type`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lotto_cards` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `lotto_session_id` int unsigned NOT NULL,
  `card_number` smallint unsigned NOT NULL,
  `numbers_grid` json NOT NULL,
  `is_printed` tinyint(1) DEFAULT '0',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_session_card` (`lotto_session_id`,`card_number`),
  KEY `idx_session` (`lotto_session_id`),
  CONSTRAINT `fk_lc_session` FOREIGN KEY (`lotto_session_id`) REFERENCES `lotto_sessions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `melody_sessions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `config` json NOT NULL,
  `status` enum('draft','ready','in_progress','finished') COLLATE utf8mb4_unicode_ci DEFAULT 'draft',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `jeopardy_packs` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` enum('music','movie') COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` text COLLATE utf8mb4_unicode_ci,
  `round_number` tinyint unsigned DEFAULT '1',
  `is_active` tinyint(1) DEFAULT '1',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_type` (`type`),
  KEY `idx_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `jeopardy_topics` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `jeopardy_pack_id` int unsigned NOT NULL,
  `name` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sort_order` tinyint unsigned DEFAULT '0',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pack_sort` (`jeopardy_pack_id`,`sort_order`),
  CONSTRAINT `fk_jt_pack` FOREIGN KEY (`jeopardy_pack_id`) REFERENCES `jeopardy_packs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `jeopardy_questions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `jeopardy_topic_id` int unsigned NOT NULL,
  `value` smallint unsigned NOT NULL,
  `question_text` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `answer_text` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  `special_type` enum('normal','cat_in_bag','auction') COLLATE utf8mb4_unicode_ci DEFAULT 'normal',
  `media_type` enum('none','audio','video','image') COLLATE utf8mb4_unicode_ci DEFAULT 'none',
  `media_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `linked_music_track_id` int unsigned DEFAULT NULL,
  `linked_movie_id` int unsigned DEFAULT NULL,
  `sort_order` tinyint unsigned DEFAULT '0',
  `is_answered` tinyint(1) DEFAULT '0',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_topic_value` (`jeopardy_topic_id`,`value`),
  KEY `idx_special` (`special_type`),
  KEY `fk_jq_music` (`linked_music_track_id`),
  KEY `fk_jq_movie` (`linked_movie_id`),
  CONSTRAINT `fk_jq_movie` FOREIGN KEY (`linked_movie_id`) REFERENCES `movies` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_jq_music` FOREIGN KEY (`linked_music_track_id`) REFERENCES `music_tracks` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_jq_topic` FOREIGN KEY (`jeopardy_topic_id`) REFERENCES `jeopardy_topics` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `voice_sessions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `created_by_user_id` int unsigned DEFAULT NULL,
  `is_public` tinyint(1) NOT NULL DEFAULT '1',
  `name` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `config` json NOT NULL,
  `jury_pin` char(4) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `jury_count` tinyint unsigned NOT NULL DEFAULT '3',
  `status` enum('draft','ready','in_progress','finished') COLLATE utf8mb4_unicode_ci DEFAULT 'draft',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_status` (`status`),
  KEY `idx_voice_creator` (`created_by_user_id`,`is_public`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `voice_performances` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `voice_session_id` int unsigned NOT NULL,
  `participant_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `music_track_id` int unsigned NOT NULL,
  `lyrics_text` mediumtext COLLATE utf8mb4_unicode_ci,
  `performance_order` tinyint unsigned DEFAULT '0',
  `ai_score` decimal(4,2) DEFAULT NULL,
  `ai_score_details` json DEFAULT NULL,
  `jury_total_score` decimal(6,2) DEFAULT '0.00',
  `total_score` decimal(6,2) DEFAULT '0.00',
  `recorded_audio_path` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('pending','recording','scoring','scored','error') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_session` (`voice_session_id`),
  KEY `idx_participant` (`participant_name`),
  KEY `fk_vp_track` (`music_track_id`),
  CONSTRAINT `fk_vp_session` FOREIGN KEY (`voice_session_id`) REFERENCES `voice_sessions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vp_track` FOREIGN KEY (`music_track_id`) REFERENCES `music_tracks` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `voice_jury_scores` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `voice_performance_id` int unsigned NOT NULL,
  `juror_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `juror_number` tinyint unsigned NOT NULL,
  `score` decimal(4,2) NOT NULL,
  `comment` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_performance_juror` (`voice_performance_id`,`juror_number`),
  KEY `idx_performance` (`voice_performance_id`),
  CONSTRAINT fk_vjs_performance FOREIGN KEY (voice_performance_id) REFERENCES voice_performances (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SET FOREIGN_KEY_CHECKS = 1;