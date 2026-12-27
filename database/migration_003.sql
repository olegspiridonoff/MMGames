-- ============================================================
-- Миграция 003: Разделение тематик на Музыку и Кино
-- ============================================================

SET NAMES utf8mb4;

-- 1. Добавляем колонку category в справочник тем
ALTER TABLE `themes`
    ADD COLUMN `category` ENUM('music', 'movie') NOT NULL DEFAULT 'music' AFTER `slug`,
    ADD INDEX `idx_category_active` (`category`, `is_active`, `sort_order`);

-- 2. Темы, привязанные ТОЛЬКО к фильмам -> переводим в 'movie'
UPDATE `themes` t
SET t.`category` = 'movie'
WHERE EXISTS (SELECT 1 FROM `movie_themes` mt WHERE mt.`theme_id` = t.`id`)
  AND NOT EXISTS (SELECT 1 FROM `music_track_themes` mtt WHERE mtt.`theme_id` = t.`id`);

-- 3. Темы, привязанные И к трекам, И к фильмам:
-- исходная запись остаётся в 'music', а для 'movie' создаём копию
CREATE TEMPORARY TABLE `tmp_dual_themes` AS
SELECT t.`id` AS `old_id`, t.`name`, t.`slug`, t.`description`, t.`color`, t.`icon`, t.`sort_order`, t.`is_active`
FROM `themes` t
WHERE EXISTS (SELECT 1 FROM `movie_themes` mt WHERE mt.`theme_id` = t.`id`)
  AND EXISTS (SELECT 1 FROM `music_track_themes` mtt WHERE mtt.`theme_id` = t.`id`);

INSERT INTO `themes` (`name`, `slug`, `category`, `description`, `color`, `icon`, `sort_order`, `is_active`)
SELECT
    `name`,
    CONCAT(LEFT(`slug`, 240), '-movie'),
    'movie',
    `description`,
    `color`,
    `icon`,
    `sort_order`,
    `is_active`
FROM `tmp_dual_themes`;

-- Перепривязываем фильмы на новые кино-дубликаты тем
UPDATE `movie_themes` mt
JOIN `tmp_dual_themes` d ON mt.`theme_id` = d.`old_id`
JOIN `themes` t_new ON t_new.`slug` = CONCAT(LEFT(d.`slug`, 240), '-movie') AND t_new.`category` = 'movie'
SET mt.`theme_id` = t_new.`id`;

DROP TEMPORARY TABLE `tmp_dual_themes`;
