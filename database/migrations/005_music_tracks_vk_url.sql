-- 005_music_tracks_vk_url.sql
-- Ссылка на караоке-ролик в VK Видео.
-- Пока фоновый импорт (yt-dlp) не сохранил локальный video_clip_path, ролик
-- воспроизводится через фирменный встроенный плеер VK (video_ext.php).

ALTER TABLE `music_tracks`
  ADD COLUMN `vk_video_url` VARCHAR(2048) NULL DEFAULT NULL AFTER `video_clip_path`;
