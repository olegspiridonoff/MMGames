#!/usr/bin/env python3
"""
align_lyrics.py — Пословная синхронизация текста песни по а-капелле через stable-ts.
Поддерживает жёсткую привязку к строчным таймкодам [mm:ss.xx] (например, из LRCLIB),
автоматический сдвиг для клиповых версий и глобальное выравнивание/транскрибацию.
"""

import argparse
import contextlib
import json
import os
import re
import sys
from typing import Dict, List, Optional, Tuple

os.environ.setdefault('OMP_NUM_THREADS', '4')
os.environ.setdefault('MKL_NUM_THREADS', '4')
os.environ['TQDM_DISABLE'] = '1'

try:
    import numpy as np
    import librosa
    import torch
    torch.set_num_threads(4)
    import stable_whisper
except ImportError as e:
    print(json.dumps({
        'success': False,
        'data': None,
        'error': f'Missing Python dependency: {e}. Python={sys.executable}'
    }, ensure_ascii=False))
    sys.exit(10)


HALLUCINATION_PATTERNS = [
    r'субтитры\s+(?:делал|создавал|подготовил|предоставлены)',
    r'редактор\s+субтитров',
    r'корректор\s+[а-яёa-z]+',
    r'продолжение\s+следует',
    r'подписывайтесь\s+на\s+канал',
    r'спасибо\s+за\s+просмотр',
    r'amara\.org',
    r'subtitles\s+by',
]


def is_hallucination_line(text: str) -> bool:
    low = text.strip().lower()
    if not low:
        return True
    for pat in HALLUCINATION_PATTERNS:
        if re.search(pat, low, flags=re.IGNORECASE):
            return True
    return False


def format_lrc_time(sec: float) -> str:
    """Форматировать секунды в mm:ss.xx (сотые доли секунды)."""
    total_cs = max(0, int(round(sec * 100.0)))
    minutes = total_cs // 6000
    seconds = (total_cs % 6000) // 100
    centis = total_cs % 100
    return f'{minutes:02d}:{seconds:02d}.{centis:02d}'


def parse_lrc_tag_seconds(min_s: str, sec_s: str, frac_s: Optional[str]) -> float:
    mins = int(min_s)
    secs = int(sec_s)
    ms_str = (frac_s or '0').ljust(3, '0')[:3]
    return mins * 60.0 + secs + int(ms_str) / 1000.0
def parse_input_lines(raw_text: str) -> List[Dict]:
    """
    Разобрать входной текст, сохраняя строчные таймкоды [mm:ss.xx], если они есть.
    Возвращает список словарей: {'time_sec': Optional[float], 'text': str}.
    """
    parsed: List[Dict] = []
    for raw_line in raw_text.replace('\r\n', '\n').split('\n'):
        stripped = raw_line.strip()
        if not stripped:
            continue
        if re.match(r'^\d+$', stripped):
            continue
        if re.match(r'^\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->', stripped):
            continue
        if re.match(r'^\[[a-zA-Z]+:[^\]]*\]$', stripped):
            continue

        m = re.match(r'^\[(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?\]\s*(.*)$', stripped)
        time_sec: Optional[float] = None
        body = stripped
        if m:
            time_sec = parse_lrc_tag_seconds(m.group(1), m.group(2), m.group(3))
            body = m.group(4).strip()

        cleaned = re.sub(r'\[\d{1,3}:\d{2}(?:[.,]\d{1,3})?\]', '', body)
        cleaned = re.sub(r'<\d{1,3}:\d{2}(?:[.,]\d{1,3})?>', '', cleaned)
        cleaned = re.sub(r'\s+', ' ', cleaned).strip()
        if cleaned:
            parsed.append({'time_sec': time_sec, 'text': cleaned})

    return parsed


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


def detect_first_vocal_onset(vocals_path: str) -> Optional[float]:
    """Определить первую секунду уверенного вступления вокала в а-капелле."""
    sr = 16000
    audio, _ = librosa.load(vocals_path, sr=sr, mono=True)
    if len(audio) < sr:
        return None
    rms = librosa.feature.rms(y=audio, frame_length=2048, hop_length=512)[0]
    peak = float(np.max(rms)) if len(rms) > 0 else 0.0
    if peak < 1e-4:
        return None
    thresh = peak * 0.14
    sustained_frames = int(0.35 * sr / 512)
    run = 0
    for idx, val in enumerate(rms):
        if val >= thresh:
            run += 1
            if run >= sustained_frames:
                onset_frame = max(0, idx - sustained_frames + 1)
                return round((onset_frame * 512) / float(sr), 2)
        else:
            run = 0
    return None


def distribute_words_evenly(tokens: List[str], start_sec: float, end_sec: float) -> List[Tuple[str, float]]:
    """Резервное пропорциональное распределение слов внутри [start_sec, end_sec]."""
    span = max(0.25, end_sec - start_sec)
    weights = [max(1, len(re.sub(r'[^\wа-яА-ЯёЁ]', '', t))) for t in tokens]
    total_w = float(sum(weights))
    cur = start_sec
    items: List[Tuple[str, float]] = []
    for idx, tok in enumerate(tokens):
        items.append((tok, round(cur, 2)))
        cur += span * (weights[idx] / total_w)
    return items
def find_vocal_end_sec(audio: np.ndarray, sr: int, start_sec: float, max_end_sec: float) -> float:
    """Найти реальный момент затухания голоса в окне [start_sec, max_end_sec] по RMS-энергии."""
    s_i = int(max(0.0, start_sec) * sr)
    e_i = int(min(len(audio) / float(sr), max_end_sec) * sr)
    if e_i - s_i < int(0.25 * sr):
        return round(max_end_sec, 2)

    seg = audio[s_i:e_i]
    peak = float(np.max(np.abs(seg))) if len(seg) > 0 else 0.0
    if peak < 1e-4:
        return round(min(max_end_sec, start_sec + 0.4), 2)

    hop = int(0.02 * sr)
    frame = int(0.05 * sr)
    thresh = peak * 0.08

    last_active_idx = 0
    for pos in range(0, len(seg) - frame, hop):
        rms = float(np.sqrt(np.mean(seg[pos:pos + frame] ** 2)))
        if rms >= thresh:
            last_active_idx = pos + frame

    detected_end = start_sec + (last_active_idx / float(sr)) + 0.12
    return round(max(start_sec + 0.2, min(max_end_sec, detected_end)), 2)


def align_with_locked_lines(
    model,
    vocals_path: str,
    timed_lines: List[Dict],
    lang: str,
) -> Tuple[str, int]:
    """
    Жёстко привязывает начало каждой строки к таймкоду [mm:ss.xx] (LRCLIB),
    выравнивает слова через Whisper внутри окна строки и фиксирует реальное
    окончание последнего слова <mm:ss.xx> по затуханию голоса.
    """
    sr = 16000
    audio, _ = librosa.load(vocals_path, sr=sr, mono=True)
    total_audio_sec = len(audio) / float(sr)

    for idx, item in enumerate(timed_lines):
        if item['time_sec'] is None:
            prev_t = timed_lines[idx - 1]['time_sec'] if idx > 0 else 0.0
            item['time_sec'] = round(prev_t + 2.0, 2)

    out_lines: List[str] = []
    total_words = 0

    for idx, item in enumerate(timed_lines):
        line_start = max(0.0, min(float(item['time_sec']), max(0.0, total_audio_sec - 0.1)))
        tokens = item['text'].split(' ')
        if not tokens:
            continue

        estimated_dur = max(2.2, len(tokens) * 0.65)
        if idx + 1 < len(timed_lines):
            next_start = float(timed_lines[idx + 1]['time_sec'])
            window_limit = min(next_start, line_start + max(6.0, len(tokens) * 1.1))
        else:
            next_start = total_audio_sec
            window_limit = min(total_audio_sec, line_start + estimated_dur)

        window_limit = max(line_start + 0.3, min(total_audio_sec, window_limit))

        win_start = max(0.0, line_start - 0.15)
        win_end = min(total_audio_sec, window_limit + 0.15)
        s_idx = int(win_start * sr)
        e_idx = int(win_end * sr)
        chunk = audio[s_idx:e_idx]

        extracted_words: List[Tuple[float, float]] = []
        if len(chunk) >= int(0.25 * sr):
            try:
                res = model.align(chunk, item['text'], language=lang, vad=False)
                for seg in res.segments:
                    for w in getattr(seg, 'words', []) or []:
                        w_txt = (getattr(w, 'word', '') or '').strip()
                        if w_txt:
                            abs_s = win_start + float(getattr(w, 'start', 0.0) or 0.0)
                            abs_e = win_start + float(getattr(w, 'end', 0.0) or 0.0)
                            extracted_words.append((abs_s, max(abs_s + 0.05, abs_e)))
            except Exception:
                extracted_words = []

        line_items: List[Tuple[str, float]] = []
        if extracted_words:
            max_word_t = max(line_start, window_limit - 0.08)
            prev_t = line_start
            for w_i, tok in enumerate(tokens):
                if w_i == 0:
                    t = line_start
                elif w_i < len(extracted_words):
                    raw_t = extracted_words[w_i][0]
                    t = max(prev_t + 0.02, min(max_word_t, raw_t))
                else:
                    rem = max(1, len(tokens) - w_i)
                    t = min(max_word_t, prev_t + (max_word_t - prev_t) / (rem + 1))
                t = round(t, 2)
                line_items.append((tok, t))
                prev_t = t

            last_start = line_items[-1][1]
            line_end = find_vocal_end_sec(audio, sr, last_start, min(next_start, window_limit))
        else:
            fallback_end = min(window_limit, line_start + estimated_dur)
            line_items = distribute_words_evenly(tokens, line_start, fallback_end)
            line_end = find_vocal_end_sec(audio, sr, line_items[-1][1], min(next_start, window_limit))

        total_words += len(line_items)
        words_str = ' '.join(f'<{format_lrc_time(t)}>{tok}' for tok, t in line_items)
        out_lines.append(f'[{format_lrc_time(line_start)}] {words_str} <{format_lrc_time(line_end)}>')

    return '\n'.join(out_lines).strip(), total_words
def build_enhanced_lrc_from_aligned(result, original_lines: List[str]) -> Tuple[str, int]:
    """Собрать Enhanced LRC при глобальном выравнивании текста без строчных таймкодов."""
    all_words = []
    for seg in result.segments:
        for w in getattr(seg, 'words', []) or []:
            word_txt = (getattr(w, 'word', '') or '').strip()
            if word_txt:
                s_t = float(getattr(w, 'start', 0.0) or 0.0)
                e_t = float(getattr(w, 'end', 0.0) or 0.0)
                all_words.append({
                    'start': s_t,
                    'end': max(s_t + 0.08, e_t),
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
        last_end = all_words[-1]['end']
        for tok in tokens:
            if word_idx < total_words:
                line_items.append((tok, all_words[word_idx]['start']))
                last_end = all_words[word_idx]['end']
                word_idx += 1
            else:
                line_items.append((tok, all_words[-1]['end']))
                last_end = all_words[-1]['end'] + 0.3

        line_start = line_items[0][1]
        line_end = max(line_items[-1][1] + 0.1, min(line_items[-1][1] + 2.0, last_end))
        words_str = ' '.join(f'<{format_lrc_time(t)}>{tok}' for tok, t in line_items)
        out_lines.append(f'[{format_lrc_time(line_start)}] {words_str} <{format_lrc_time(line_end)}>')

    return '\n'.join(out_lines).strip(), total_words


def build_enhanced_lrc_from_transcribe(result) -> Tuple[str, int]:
    """Собрать Enhanced LRC при автоматической транскрибации без исходного текста."""
    out_lines: List[str] = []
    total_words = 0
    for seg in result.segments:
        seg_text = (getattr(seg, 'text', '') or '').strip()
        if is_hallucination_line(seg_text):
            continue
        items = []
        last_end = 0.0
        for w in getattr(seg, 'words', []) or []:
            tok = (getattr(w, 'word', '') or '').strip()
            if tok:
                s_t = float(getattr(w, 'start', 0.0) or 0.0)
                e_t = float(getattr(w, 'end', 0.0) or 0.0)
                items.append((tok, s_t))
                last_end = max(s_t + 0.08, e_t)
                total_words += 1
        if items:
            line_start = items[0][1]
            line_end = max(items[-1][1] + 0.1, min(items[-1][1] + 2.0, last_end))
            words_str = ' '.join(f'<{format_lrc_time(t)}>{tok}' for tok, t in items)
            out_lines.append(f'[{format_lrc_time(line_start)}] {words_str} <{format_lrc_time(line_end)}>')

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
    parser.add_argument('--first-line-start', default='', help='Optional explicit start time (sec) of the first line')
    parser.add_argument('--auto-shift', action='store_true', help='Auto-shift LRC timestamps to vocal onset if needed')
    parser.add_argument('--initial-prompt', default='', help='Optional prompt with artist/title for Whisper')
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

        parsed_lines = parse_input_lines(raw_lyrics) if raw_lyrics.strip() else []
        timed_count = sum(1 for item in parsed_lines if item['time_sec'] is not None)

        first_timed = next((item['time_sec'] for item in parsed_lines if item['time_sec'] is not None), None)
        if first_timed is not None:
            target_first: Optional[float] = None
            if args.first_line_start.strip() != '':
                try:
                    target_first = max(0.0, float(args.first_line_start))
                except ValueError:
                    target_first = None
            elif args.auto_shift:
                onset = detect_first_vocal_onset(args.vocals)
                if onset is not None and abs(onset - first_timed) >= 1.5:
                    target_first = onset

            if target_first is not None:
                delta = target_first - first_timed
                for item in parsed_lines:
                    if item['time_sec'] is not None:
                        item['time_sec'] = round(max(0.0, item['time_sec'] + delta), 2)

        with contextlib.redirect_stdout(sys.stderr):
            device = 'cuda' if torch.cuda.is_available() else 'cpu'
            model = stable_whisper.load_model(args.model, device=device, download_root=download_root)


            if parsed_lines and timed_count >= 2:
                lang = detect_language('\n'.join(x['text'] for x in parsed_lines), args.language)
                lrc_content, word_count = align_with_locked_lines(model, args.vocals, parsed_lines, lang)
                mode_used = 'hybrid_line_locked'
            elif parsed_lines:
                plain_lines = [x['text'] for x in parsed_lines]
                lang = detect_language('\n'.join(plain_lines), args.language)
                aligned = model.align(args.vocals, '\n'.join(plain_lines), language=lang, vad=False)
                lrc_content, word_count = build_enhanced_lrc_from_aligned(aligned, plain_lines)
                mode_used = 'align'
            else:
                lang = None if args.language == 'auto' else args.language
                transcribe_kwargs = {'language': lang, 'vad': False, 'word_timestamps': True}
                if args.initial_prompt.strip():
                    transcribe_kwargs['initial_prompt'] = args.initial_prompt.strip()
                transcribed = model.transcribe(args.vocals, **transcribe_kwargs)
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
