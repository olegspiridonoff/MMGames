-- ============================================================
-- Музыкальные и Киноигры — Начальные данные (seed)
-- ============================================================

SET NAMES utf8mb4;

-- ============================================================
-- Тематики
-- ============================================================

INSERT INTO `themes` (`name`, `slug`, `description`, `color`, `icon`, `sort_order`, `is_active`) VALUES
('Let''s Rock!', 'lets-rock', 'Рок-музыка всех времён и народов', '#DC2626', '🎸', 1, 1),
('Дискотека 80-х', 'disco-80s', 'Хиты дискотечной эпохи 80-х', '#EC4899', '🕺', 2, 1),
('Поп-хиты', 'pop-hits', 'Популярная музыка разных лет', '#8B5CF6', '🎤', 3, 1),
('Советская эстрада', 'soviet-pop', 'Классика советской эстрады', '#EF4444', '⭐', 4, 1),
('Российский рок', 'russian-rock', 'Легенды русского рока', '#F97316', '🎶', 5, 1),
('Классика отечественного кино', 'classic-soviet-cinema', 'Золотой фонд советского кинематографа', '#2563EB', '🎬', 6, 1),
('Это комедия!', 'comedy-movies', 'Лучшие кинокомедии', '#10B981', '😂', 7, 1),
('Боевики и приключения', 'action-adventure', 'Фильмы, от которых захватывает дух', '#F59E0B', '💥', 8, 1),
('Кино 90-х', 'movies-90s', 'Культовое кино девяностых', '#6366F1', '📼', 9, 1),
('Музыка из кино', 'cinema-soundtracks', 'Саундтреки из любимых фильмов', '#14B8A6', '🎵', 10, 1),
('Новогоднее', 'new-year', 'Песни и фильмы для новогодней вечеринки', '#059669', '🎄', 11, 1),
('Для самых маленьких', 'for-kids', 'Детские песни и добрые мультфильмы', '#F472B6', '🧸', 12, 1);

-- ============================================================
-- Настройки по умолчанию
-- ============================================================

INSERT INTO `settings` (`setting_key`, `setting_value`, `setting_type`) VALUES
('app_name', 'Музыкальные и Киноигры', 'string'),
('app_version', '1.0.0', 'string'),
('quiz_default_timer', '30', 'number'),
('quiz_default_rounds', '3', 'number'),
('lotto_total_numbers', '90', 'number'),
('lotto_cards_per_session', '20', 'number'),
('melody_round1_categories', '4', 'number'),
('melody_round1_tracks_per_category', '4', 'number'),
('melody_supergame_time_limit', '30', 'number'),
('melody_supergame_tracks', '7', 'number'),
('jeopardy_min_topics', '5', 'number'),
('jeopardy_max_topics', '6', 'number'),
('jeopardy_questions_per_topic', '5', 'number'),
('voice_show_ai_weight', '0.3', 'number'),
('voice_show_jury_weight', '0.7', 'number'),
('default_video_url', '/uploads/default/default_video.mp4', 'string'),
('default_bg_url', '/uploads/default/default_bg.jpg', 'string');
