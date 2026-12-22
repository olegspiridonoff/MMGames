#!/usr/bin/env python3
"""
separate_and_midi.py — Разделение MP3 на минусовку (Instrumental) и а-капеллу (Vocals)
через python-audio-separator + генерация эталонного MIDI из а-капеллы.
"""

import argparse
import json
import os
import shutil
import sys
import wave
from typing import List, Tuple

try:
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


def extract_f0_yin(wav_path: str, sample_rate: int = 22050) -> Tuple[np.ndarray, np.ndarray, float]:
    """Извлечь основной тон F0 (Гц) и уверенность из моно/стерео WAV через YIN."""
    with wave.open(wav_path, 'rb') as wf:
        num_channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        sr = wf.getframerate()
        raw_bytes = wf.readframes(wf.getnframes())

    if sampwidth == 2:
        data = np.frombuffer(raw_bytes, dtype=np.int16).astype(np.float32) / 32768.0
    elif sampwidth == 4:
        data = np.frombuffer(raw_bytes, dtype=np.int32).astype(np.float32) / 2147483648.0
    elif sampwidth == 1:
        data = (np.frombuffer(raw_bytes, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        raise ValueError(f'Unsupported WAV sample width: {sampwidth}')

    if num_channels > 1:
        y = np.mean(data.reshape(-1, num_channels), axis=1)
    else:
        y = data

    if sr != sample_rate and len(y) > 1:
        new_len = int(round(len(y) * float(sample_rate) / float(sr)))
        x_old = np.linspace(0.0, 1.0, len(y), endpoint=False)
        x_new = np.linspace(0.0, 1.0, new_len, endpoint=False)
        y = np.interp(x_new, x_old, y).astype(np.float32)
        sr = sample_rate

    if len(y) < 2048:
        return np.array([]), np.array([]), 512.0 / float(sr)

    y = y - float(np.mean(y))
    max_val = float(np.max(np.abs(y)))
    if max_val > 1e-6:
        y = y / max_val

    kernel = np.ones(5, dtype=np.float32) / 5.0
    y = np.convolve(y, kernel, mode='same').astype(np.float32)

    frame_length = 2048
    hop_length = 512
    fmin = 73.42    # D2
    fmax = 987.77   # B5

    min_lag = max(2, int(sr / fmax))
    max_lag = min(frame_length // 2, int(sr / fmin))

    num_frames = 1 + (len(y) - frame_length) // hop_length
    f0 = np.zeros(num_frames, dtype=np.float32)
    voiced = np.zeros(num_frames, dtype=np.float32)

    rms_all = float(np.sqrt(np.mean(y ** 2)))
    energy_threshold = max(0.02, rms_all * 0.30)

    for i in range(num_frames):
        start = i * hop_length
        frame = y[start:start + frame_length]
        if float(np.sqrt(np.mean(frame ** 2))) < energy_threshold:
            continue

        w = frame[:frame_length // 2]
        n = len(w)
        fft_size = 1 << (2 * n - 1).bit_length()
        fft_frame = np.fft.rfft(frame, n=fft_size)
        fft_w = np.fft.rfft(w, n=fft_size)
        acf = np.fft.irfft(fft_frame * np.conj(fft_w), n=fft_size)[:max_lag + 1]

        energy_w = float(np.sum(w ** 2))
        cum_sq = np.concatenate(([0.0], np.cumsum(frame ** 2)))
        energy_shifted = cum_sq[n:n + max_lag + 1] - cum_sq[:max_lag + 1]

        d = energy_w + energy_shifted - 2.0 * acf
        d[0] = 0.0

        cmnd = np.ones_like(d)
        running_sum = np.cumsum(d[1:])
        lags = np.arange(1, len(d), dtype=np.float32)
        valid = running_sum > 1e-8
        cmnd[1:][valid] = d[1:][valid] * lags[valid] / running_sum[valid]

        search = cmnd[min_lag:max_lag]
        below = np.where(search < 0.18)[0]
        if len(below) > 0:
            tau = int(below[0]) + min_lag
            while tau + 1 < max_lag and cmnd[tau + 1] < cmnd[tau]:
                tau += 1
            f0[i] = float(sr) / float(tau)
            voiced[i] = float(max(0.0, min(1.0, 1.0 - cmnd[tau])))

    return f0, voiced, float(hop_length) / float(sr)
def vocals_wav_to_midi(wav_path: str, midi_out_path: str) -> int:
    """Конвертировать а-капеллу WAV в MIDI-файл с вокальной мелодией. Возвращает число нот."""
    f0, voiced, frame_sec = extract_f0_yin(wav_path, sample_rate=22050)
    if len(f0) == 0:
        raise RuntimeError('Аудиофайл слишком короткий для анализа')

    # Переводим Гц в целые MIDI-ноты (0 = пауза)
    midi_notes = np.zeros(len(f0), dtype=np.int32)
    valid_mask = (f0 > 0) & (voiced >= 0.45)
    midi_notes[valid_mask] = np.round(69.0 + 12.0 * np.log2(f0[valid_mask] / 440.0)).astype(np.int32)

    # Медианное сглаживание по 5 кадрам (~115 мс), чтобы убрать вибрато и случайные выбросы
    smoothed = np.copy(midi_notes)
    for i in range(2, len(midi_notes) - 2):
        win = midi_notes[i - 2:i + 3]
        non_zero = win[win > 0]
        if len(non_zero) >= 3:
            smoothed[i] = int(np.median(non_zero))
        else:
            smoothed[i] = 0

    # Группируем последовательные одинаковые ноты в события Note(start, end, pitch)
    pm = pretty_midi.PrettyMIDI(initial_tempo=120.0)
    inst = pretty_midi.Instrument(program=0, name='Lead Vocal')

    min_note_frames = 3  # минимум ~70 мс на ноту
    cur_pitch = 0
    start_idx = 0

    for i, pitch in enumerate(smoothed):
        if pitch != cur_pitch:
            if cur_pitch > 0 and (i - start_idx) >= min_note_frames:
                start_t = float(start_idx) * frame_sec
                end_t = float(i) * frame_sec
                inst.notes.append(pretty_midi.Note(
                    velocity=100,
                    pitch=int(max(24, min(108, cur_pitch))),
                    start=round(start_t, 4),
                    end=round(end_t, 4),
                ))
            cur_pitch = int(pitch)
            start_idx = i

    if cur_pitch > 0 and (len(smoothed) - start_idx) >= min_note_frames:
        inst.notes.append(pretty_midi.Note(
            velocity=100,
            pitch=int(max(24, min(108, cur_pitch))),
            start=round(float(start_idx) * frame_sec, 4),
            end=round(float(len(smoothed)) * frame_sec, 4),
        ))

    pm.instruments.append(inst)
    os.makedirs(os.path.dirname(midi_out_path), exist_ok=True)
    pm.write(midi_out_path)
    return len(inst.notes)


def main() -> None:
    parser = argparse.ArgumentParser(description='Separate MP3 to minus + vocals and generate MIDI')
    parser.add_argument('--input', required=True, help='Path to source MP3 file')
    parser.add_argument('--music-dir', required=True, help='Directory for minus and vocals')
    parser.add_argument('--midi-path', required=True, help='Output path for generated .mid file')
    parser.add_argument('--prefix', required=True, help='Filename prefix')
    parser.add_argument('--model-dir', default='', help='Directory to cache ONNX models')
    args = parser.parse_args()

    if not os.path.exists(args.input):
        print(json.dumps({'success': False, 'data': None, 'error': f'Input file not found: {args.input}'}))
        sys.exit(2)

    os.makedirs(args.music_dir, exist_ok=True)
    work_tmp = os.path.join(args.music_dir, f'_tmp_{args.prefix}')
    os.makedirs(work_tmp, exist_ok=True)

    try:
        model_dir = args.model_dir or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models_cache')
        os.makedirs(model_dir, exist_ok=True)

        sep = Separator(
            output_dir=work_tmp,
            output_format='WAV',
            model_file_dir=model_dir,
        )
        # Быстрая и точная модель для разделения вокала и минусовки на CPU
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

        minus_filename = f'minus_{args.prefix}.wav'
        vocals_filename = f'vocals_{args.prefix}.wav'
        minus_dest = os.path.join(args.music_dir, minus_filename)
        vocals_dest = os.path.join(args.music_dir, vocals_filename)

        shutil.move(inst_src, minus_dest)
        shutil.move(vocal_src, vocals_dest)

        note_count = vocals_wav_to_midi(vocals_dest, args.midi_path)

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
        print(json.dumps({
            'success': False,
            'data': None,
            'error': str(exc),
        }, ensure_ascii=False))
        sys.exit(1)
    finally:
        shutil.rmtree(work_tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
