-- ============================================================
-- Миграция 001: Доработка таблиц «Шоу Голос» (роли, суфлёр, async scoring)
-- ============================================================

SET NAMES utf8mb4;

-- 1. Привязка сессий «Шоу Голос» к ведущим и настройка числа жюри
ALTER TABLE `voice_sessions`
    ADD COLUMN `created_by_user_id` INT UNSIGNED NULL AFTER `id`,
    ADD COLUMN `is_public` TINYINT(1) NOT NULL DEFAULT 1 AFTER `created_by_user_id`,
    ADD COLUMN `jury_count` TINYINT UNSIGNED NOT NULL DEFAULT 3 AFTER `jury_pin`,
    ADD INDEX `idx_voice_creator` (`created_by_user_id`, `is_public`);

-- 2. Текст песни / суфлёр и статус фоновой оценки вокала в выступлениях
ALTER TABLE `voice_performances`
    ADD COLUMN `lyrics_text` MEDIUMTEXT NULL AFTER `music_track_id`,
    MODIFY COLUMN `status` ENUM('pending', 'recording', 'scoring', 'scored', 'error') NOT NULL DEFAULT 'pending';
