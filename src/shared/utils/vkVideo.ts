/**
 * VK Видео: разбор ссылки на ролик и сборка URL фирменного встроенного плеера.
 * Каталог vkvideo.ru закрыт от фреймов (X-Frame-Options / CSP frame-ancestors),
 * поэтому предпросмотр и воспроизведение идут через video_ext.php.
 */

export interface VkVideoRef {
  oid: string;
  id: string;
}

const VK_HOST_PATTERN = /^(?:www\.|m\.|clips\.)?(?:vk\.com|vkvideo\.ru|vk\.ru)$/i;

/** Форматы ссылок: video-12345_67890, video12345_67890, clip-12345_67890. */
const VK_REF_PATTERN = /(?:video|clip)(-?\d+)_(\d+)/;

export function parseVkVideoRef(rawUrl: string): VkVideoRef | null {
  const url = rawUrl.trim();
  if (!url) return null;

  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  if (!VK_HOST_PATTERN.test(host)) return null;

  const match = VK_REF_PATTERN.exec(url);
  if (!match) return null;

  return { oid: match[1], id: match[2] };
}

export function buildVkEmbedUrl(ref: VkVideoRef, options: { autoplay?: boolean } = {}): string {
  const params = new URLSearchParams({ oid: ref.oid, id: ref.id, hd: '2' });
  if (options.autoplay) params.set('autoplay', '1');

  return `https://vk.com/video_ext.php?${params.toString()}`;
}

/** Ссылка на поиск VK Видео в новой вкладке (каталог нельзя открыть внутри iframe). */
export function buildVkSearchUrl(query: string): string {
  const trimmed = query.trim();
  const searchQuery = trimmed ? `${trimmed} караоке` : 'караоке';

  return `https://vkvideo.ru/search?q=${encodeURIComponent(searchQuery)}`;
}
