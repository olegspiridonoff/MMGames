#!/usr/bin/env python3
"""
align_lyrics.py — Пословная синхронизация текста песни по а-капелле через stable-ts.
Формирует Enhanced LRC: [mm:ss.xx] <mm:ss.xx>Слово1 <mm:ss.xx>слово2 ...
"""

import argparse
import contextlib
import json
import os
import re
import sys
from typing import List, Tuple

os.environ.setdefault('OMP_NUM_THREADS', '4')
os.environ.setdefault('MKL_NUM_THREADS', '4')
os.environ['TQDM_DISABLE'] = '1'


try:
    import torch
    torch.set_num_threads(4)
    import stable_whisper
except ImportError as e:
    print(json.dumps({
        'success': False,
        'data': None,
        'error': f'stable-ts not installed: {e}. Python={sys.executable}'
    }, ensure_ascii=False))
    sys.exit(10)


def format_lrc_time(sec: float) -> str:
    """Форматировать секунды в mm:ss.xx (сотые доли секунды)."""
    total_cs = max(0, int(round(sec * 100.0)))
    minutes = total_cs // 6000
    seconds = (total_cs % 6000) // 100
    centis = total_cs % 100
    return f'{minutes:02d}:{seconds:02d}.{centis:02d}'


def clean_lyrics_lines(raw_text: str) -> List[str]:
    """Очистить текст от старых таймкодов LRC/SRT, сохраняя структуру строк."""
    lines: List[str] = []
    for raw_line in raw_text.replace('\r\n', '\n').split('\n'):
        # Пропускаем номера субтитров SRT и диапазоны SRT 00:00:01,000 --> 00:00:04,000
        if re.match(r'^\d+$', raw_line.strip()):
            continue
        if re.match(r'^\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->', raw_line.strip()):
            continue
        # Убираем построчные [mm:ss.xx] и пословные <mm:ss.xx> теги
        cleaned = re.sub(r'\[\d{1,3}:\d{2}(?:[.,]\d{1,3})?\]', '', raw_line)
        cleaned = re.sub(r'<\d{1,3}:\d{2}(?:[.,]\d{1,3})?>', '', cleaned)
        cleaned = re.sub(r'\s+', ' ', cleaned).strip()
        lines.append(cleaned)
    return lines


def detect_language(text: str, requested_lang: str) -> str:
    """Определить язык (ru/en) по тексту, если задан auto."""
    if requested_lang and requested_lang != 'auto':
        return requested_lang
    cyrillic_count = len(re.findall(r'[а-яА-ЯёЁ]', text))
    latin_count = len(re.findall(r'[a-zA-Z]', text))
    if cyrillic_count >= latin_count and cyrillic_count > 0:
        return 'ru'
    if latin_count > 0:
        return 'en'
    return 'ru'
def build_enhanced_lrc_from_aligned(result, original_lines: List[str]) -> Tuple[str, int]:
    """Собрать Enhanced LRC, сопоставляя распознанные слова со строками исходного текста."""
    all_words = []
    for seg in result.segments:
        for w in getattr(seg, 'words', []) or []:
            word_txt = (getattr(w, 'word', '') or '').strip()
            if word_txt:
                all_words.append({
                    'word': word_txt,
                    'start': float(getattr(w, 'start', 0.0) or 0.0),
                    'end': float(getattr(w, 'end', 0.0) or 0.0),
                })

    if not all_words:
        raise RuntimeError('Не удалось извлечь временные метки слов из аудио')

    out_lines: List[str] = []
    word_idx = 0
    total_words = len(all_words)

    for line in original_lines:
        if not line:
            out_lines.append('')
            continue

        tokens = line.split(' ')
        line_items = []
        for tok in tokens:
            if word_idx < total_words:
                w_obj = all_words[word_idx]
                line_items.append((tok, w_obj['start']))
                word_idx += 1
            else:
                last_t = all_words[-1]['end']
                line_items.append((tok, last_t))

        line_start = line_items[0][1]
        words_str = ' '.join(f'<{format_lrc_time(t)}>{tok}' for tok, t in line_items)
        out_lines.append(f'[{format_lrc_time(line_start)}] {words_str}')

    return '\n'.join(out_lines).strip(), total_words


def build_enhanced_lrc_from_transcribe(result) -> Tuple[str, int]:
    """Собрать Enhanced LRC при автоматической транскрибации без исходного текста."""
    out_lines: List[str] = []
    total_words = 0

    for seg in result.segments:
        words = getattr(seg, 'words', []) or []
        items = []
        for w in words:
            tok = (getattr(w, 'word', '') or '').strip()
            if tok:
                items.append((tok, float(getattr(w, 'start', 0.0) or 0.0)))
                total_words += 1
        if items:
            line_start = items[0][1]
            words_str = ' '.join(f'<{format_lrc_time(t)}>{tok}' for tok, t in items)
            out_lines.append(f'[{format_lrc_time(line_start)}] {words_str}')

    if not out_lines:
        raise RuntimeError('Whisper не распознал слова в а-капелле')

    return '\n'.join(out_lines).strip(), total_words


def main() -> None:
    parser = argparse.ArgumentParser(description='Word-level lyrics alignment using stable-ts')
    parser.add_argument('--vocals', required=True, help='Path to vocals audio file (.mp3/.wav)')
    parser.add_argument('--output-lrc', required=True, help='Output path for Enhanced LRC file')
    parser.add_argument('--lyrics-file', default='', help='Optional path to UTF-8 text file with lyrics')
    parser.add_argument('--model', default='base', help='Whisper model size: tiny, base, small, medium')
    parser.add_argument('--model-dir', default='', help='Directory to cache Whisper models')
    parser.add_argument('--language', default='auto', help='Language code (ru, en, auto)')
    args = parser.parse_args()

    if not os.path.exists(args.vocals):
        print(json.dumps({'success': False, 'data': None, 'error': f'Vocals file not found: {args.vocals}'}))
        sys.exit(2)

    try:
        download_root = args.model_dir or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models_cache')
        os.makedirs(download_root, exist_ok=True)

        raw_lyrics = ''
        if args.lyrics_file and os.path.exists(args.lyrics_file):
            with open(args.lyrics_file, 'r', encoding='utf-8') as f:
                raw_lyrics = f.read()

        lines = clean_lyrics_lines(raw_lyrics) if raw_lyrics.strip() else []
        non_empty_lines = [ln for ln in lines if ln]

        with contextlib.redirect_stdout(sys.stderr):
            model = stable_whisper.load_model(args.model, device='cpu', download_root=download_root)

            if non_empty_lines:
                lang = detect_language('\n'.join(non_empty_lines), args.language)
                plain_text = '\n'.join(non_empty_lines)
                aligned = model.align(args.vocals, plain_text, language=lang, vad=False)
                lrc_content, word_count = build_enhanced_lrc_from_aligned(aligned, lines)
                mode_used = 'align'
            else:
                lang = None if args.language == 'auto' else args.language
                transcribed = model.transcribe(args.vocals, language=lang, vad=False, word_timestamps=True)
                lrc_content, word_count = build_enhanced_lrc_from_transcribe(transcribed)
                mode_used = 'transcribe'


        os.makedirs(os.path.dirname(args.output_lrc), exist_ok=True)
        with open(args.output_lrc, 'w', encoding='utf-8') as out_f:
            out_f.write(lrc_content + '\n')

        print(json.dumps({
            'success': True,
            'data': {
                'lrc_path': args.output_lrc,
                'lrc_content': lrc_content,
                'word_count': word_count,
                'mode': mode_used,
            },
            'error': None,
        }, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({
            'success': False,
            'data': None,
            'error': str(exc),
        }, ensure_ascii=False))
        sys.exit(1)


if __name__ == '__main__':
    main()