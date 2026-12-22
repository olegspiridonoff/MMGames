#!/usr/bin/env python3
"""
separate_and_midi.py — Разделение MP3 на минусовку (Instrumental) и а-капеллу (Vocals)
через python-audio-separator + генерация очищенного эталонного MIDI из а-капеллы.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import wave
from typing import Tuple

try:
    import librosa
    import numpy as np
    import pretty_midi
    from audio_separator.separator import Separator
except ImportError as e:
    print(json.dumps({
        'success': False,
        'data': None,
        'error': f'Dependency not installed: {e}. Python={sys.executable}'
    }), file=sys.stdout)
    sys.exit(10)


def vocals_wav_to_midi(wav_path: str, midi_out_path: str) -> int:
    """Конвертировать а-капеллу WAV в чистый вокальный MIDI (Polysynth, без коротких выбросов)."""
    y, sr = librosa.load(wav_path, sr=22050, mono=True)
    if len(y) < 2048:
        raise RuntimeError('Аудиофайл слишком короткий для анализа')

    hop_length = 256  # ~11.6 мс
    frame_sec = float(hop_length) / float(sr)

    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=hop_length)[0]
    peak_rms = float(np.max(rms)) if len(rms) > 0 else 0.0
    if peak_rms <= 1e-6:
        raise RuntimeError('В а-капелле отсутствует полезный сигнал')

    silence_thresh = peak_rms * 0.03

    f0, voiced_flag, voiced_probs = librosa.pyin(
        y,
        fmin=librosa.note_to_hz('E2'),
        fmax=librosa.note_to_hz('A5'),
        sr=sr,
        frame_length=2048,
        hop_length=hop_length,
        fill_na=0.0,
    )

    n_frames = min(len(f0), len(rms), len(voiced_probs))
    midi_notes = np.zeros(n_frames, dtype=np.int32)

    for i in range(n_frames):
        if f0[i] > 0 and rms[i] >= silence_thresh and (voiced_flag[i] or voiced_probs[i] >= 0.45):
            midi_notes[i] = int(round(69.0 + 12.0 * np.log2(float(f0[i]) / 440.0)))

    # 1. Широкое медианное сглаживание (19 кадров ~220 мс) — полностью гасит вибрато и глиссандо
    smoothed = np.zeros_like(midi_notes)
    half_win = 9
    for i in range(n_frames):
        lo = max(0, i - half_win)
        hi = min(n_frames, i + half_win + 1)
        win = midi_notes[lo:hi]
        non_zero = win[win > 0]
        if len(non_zero) >= 10:
            smoothed[i] = int(np.median(non_zero))

    # 2. Поглощаем любые промежуточные вставки короче ~220 мс (19 кадров) между одинаковыми нотами
    i = 0
    while i < n_frames:
        p = smoothed[i]
        j = i
        while j < n_frames and smoothed[j] == p:
            j += 1
        if p > 0 and (j - i) < 19 and i > 0 and j < n_frames and smoothed[i - 1] == smoothed[j]:
            smoothed[i:j] = smoothed[i - 1]
        i = j

    # 3. Сборка нот (отсекаем всё, что короче ~0.24 сек = 21 кадр)
    raw_notes = []
    min_note_frames = 21
    cur_pitch = 0
    start_idx = 0

    for idx, pitch in enumerate(smoothed):
        if pitch != cur_pitch:
            if cur_pitch > 0 and (idx - start_idx) >= min_note_frames:
                seg_rms = float(np.percentile(rms[start_idx:idx], 75))
                vel = int(np.clip(55 + (seg_rms / peak_rms) * 60, 55, 115))
                raw_notes.append([
                    float(start_idx) * frame_sec,
                    float(idx) * frame_sec,
                    int(max(36, min(96, cur_pitch))),
                    vel,
                ])
            cur_pitch = int(pitch)
            start_idx = idx

    if cur_pitch > 0 and (n_frames - start_idx) >= min_note_frames:
        seg_rms = float(np.percentile(rms[start_idx:n_frames], 75))
        vel = int(np.clip(55 + (seg_rms / peak_rms) * 60, 55, 115))
        raw_notes.append([
            float(start_idx) * frame_sec,
            float(n_frames) * frame_sec,
            int(max(36, min(96, cur_pitch))),
            vel,
        ])

    # 4. Мелкое квантование (1/64 = 0.03125 с) + склейка только одинаковых нот с паузой < 0.15 с
    grid = 0.03125
    clean_notes = []
    for st, en, pitch, vel in raw_notes:
        q_st = round(st / grid) * grid
        q_en = max(q_st + 0.22, round(en / grid) * grid)
        if clean_notes:
            prev = clean_notes[-1]
            if q_st < prev[1]:
                prev[1] = q_st
            gap = q_st - prev[1]
            if prev[2] == pitch and gap <= 0.15:
                prev[1] = q_en
                prev[3] = max(prev[3], vel)
                continue
        clean_notes.append([q_st, q_en, pitch, vel])

    # 5. Запись в MIDI с тембром Pad 3 (polysynth) — GM program 90
    pm = pretty_midi.PrettyMIDI(initial_tempo=120.0)
    inst = pretty_midi.Instrument(program=90, name='Polysynth Vocal')
    for st, en, pitch, vel in clean_notes:
        if en - st >= 0.20:
            inst.notes.append(pretty_midi.Note(
                velocity=int(vel),
                pitch=int(pitch),
                start=round(st, 4),
                end=round(en, 4),
            ))

    pm.instruments.append(inst)
    os.makedirs(os.path.dirname(midi_out_path), exist_ok=True)
    pm.write(midi_out_path)
    return len(inst.notes)


def convert_wav_to_mp3(ffmpeg_bin: str, wav_path: str, mp3_path: str, bitrate: str) -> None:
    """Конвертировать WAV в MP3 через FFmpeg и удалить исходный WAV."""
    cmd = [
        ffmpeg_bin, '-y', '-hide_banner', '-loglevel', 'error',
        '-i', wav_path, '-vn', '-codec:a', 'libmp3lame', '-b:a', bitrate, mp3_path,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0 or not os.path.exists(mp3_path) or os.path.getsize(mp3_path) == 0:
        raise RuntimeError(f'FFmpeg MP3 conversion failed ({bitrate}): {res.stderr.strip()}')
    os.remove(wav_path)


def main() -> None:
    parser = argparse.ArgumentParser(description='Separate MP3 to minus + vocals and generate MIDI')
    parser.add_argument('--input', required=True, help='Path to source MP3 or vocals file')
    parser.add_argument('--music-dir', required=True, help='Directory for minus and vocals')
    parser.add_argument('--midi-path', required=True, help='Output path for generated .mid file')
    parser.add_argument('--prefix', required=True, help='Filename prefix')
    parser.add_argument('--model-dir', default='', help='Directory to cache ONNX models')
    parser.add_argument('--ffmpeg', default='ffmpeg', help='Path to ffmpeg binary')
    parser.add_argument('--minus-bitrate', default='192k', help='MP3 bitrate for minus')
    parser.add_argument('--vocals-bitrate', default='128k', help='MP3 bitrate for vocals')
    parser.add_argument('--vocals-only', action='store_true', help='Generate MIDI directly from vocals file')
    args = parser.parse_args()

    if not os.path.exists(args.input):
        print(json.dumps({'success': False, 'data': None, 'error': f'Input file not found: {args.input}'}))
        sys.exit(2)

    if args.vocals_only:
        try:
            note_count = vocals_wav_to_midi(args.input, args.midi_path)
            print(json.dumps({
                'success': True,
                'data': {
                    'midi_path': args.midi_path,
                    'note_count': note_count,
                },
                'error': None,
            }, ensure_ascii=False))
            return
        except Exception as exc:
            print(json.dumps({'success': False, 'data': None, 'error': str(exc)}, ensure_ascii=False))
            sys.exit(1)

    os.makedirs(args.music_dir, exist_ok=True)
    work_tmp = os.path.join(args.music_dir, f'_tmp_{args.prefix}')
    os.makedirs(work_tmp, exist_ok=True)

    try:
        model_dir = args.model_dir or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models_cache')
        os.makedirs(model_dir, exist_ok=True)

        sep = Separator(output_dir=work_tmp, output_format='WAV', model_file_dir=model_dir)
        sep.load_model(model_filename='UVR-MDX-NET-Inst_HQ_3.onnx')
        output_files = sep.separate(args.input)

        vocal_src = None
        inst_src = None
        for fname in output_files:
            full_p = fname if os.path.isabs(fname) else os.path.join(work_tmp, fname)
            lower_n = os.path.basename(full_p).lower()
            if '(vocals)' in lower_n or 'vocal' in lower_n:
                vocal_src = full_p
            elif '(instrumental)' in lower_n or 'inst' in lower_n or 'no_vocals' in lower_n:
                inst_src = full_p

        if not vocal_src or not inst_src:
            raise RuntimeError(f'Не удалось определить дорожки в результате разделения: {output_files}')

        minus_wav = os.path.join(work_tmp, f'minus_{args.prefix}.wav')
        vocals_wav = os.path.join(work_tmp, f'vocals_{args.prefix}.wav')
        shutil.move(inst_src, minus_wav)
        shutil.move(vocal_src, vocals_wav)

        note_count = vocals_wav_to_midi(vocals_wav, args.midi_path)

        minus_filename = f'minus_{args.prefix}.mp3'
        vocals_filename = f'vocals_{args.prefix}.mp3'
        convert_wav_to_mp3(args.ffmpeg, minus_wav, os.path.join(args.music_dir, minus_filename), args.minus_bitrate)
        convert_wav_to_mp3(args.ffmpeg, vocals_wav, os.path.join(args.music_dir, vocals_filename), args.vocals_bitrate)

        print(json.dumps({
            'success': True,
            'data': {
                'minus_file': minus_filename,
                'vocals_file': vocals_filename,
                'midi_path': args.midi_path,
                'note_count': note_count,
            },
            'error': None,
        }, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({'success': False, 'data': None, 'error': str(exc)}, ensure_ascii=False))
        sys.exit(1)
    finally:
        shutil.rmtree(work_tmp, ignore_errors=True)



if __name__ == '__main__':
    main()