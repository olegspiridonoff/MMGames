#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
score_vocal.py — Оценка вокала (F0 extraction + scoring).

Использование:
    python score_vocal.py --reference <midi_path> --vocal <wav_path> [--sample-rate 22050] [--output-json]

Алгоритм:
1. Загрузка WAV через librosa.
2. Извлечение F0 через librosa.pyin.
3. Конвертация в MIDI-ноты.
4. Извлечение эталонной мелодии из MIDI.
5. Выравнивание по времени (линейное).
6. Расчёт метрик: pitch_accuracy, timing_accuracy, coverage.
7. Итоговый балл 1.0–10.0.
8. Вывод JSON в stdout.

Октавная инвариантность: при сравнении питча учитываем сдвиг ±12 полутонов,
чтобы мужской и женский вокал оценивались одинаково справедливо.
"""

import argparse
import json
import os
import sys
from typing import List, Tuple, Optional

try:
    import librosa
    import numpy as np
    import pretty_midi
except ImportError as e:
    print(json.dumps({
        'success': False,
        'data': None,
        'error': f'Dependency not installed: {e}. Run: pip install librosa pretty_midi numpy scipy'
    }), file=sys.stdout)
    sys.exit(10)


def extract_vocal_pitch(wav_path: str, sample_rate: int = 22050) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Извлечь F0 (основной тон) из вокальной записи.
    
    Returns:
        (f0, voiced_flags, times) — частоты, флаги вокализации, временные метки
    """
    # Загрузка аудио
    y, sr = librosa.load(wav_path, sr=sample_rate, mono=True)
    
    # Нормализация
    y = librosa.util.normalize(y)
    
    # Highpass фильтр (отсекаем шум ниже 80 Hz)
    y = librosa.effects.preemphasis(y)
    
    # Извлечение F0 через pyin
    f0, voiced_flags, voicing_probs = librosa.pyin(
        y,
        fmin=librosa.note_to_hz('C2'),  # ~65 Hz
        fmax=librosa.note_to_hz('C7'),  # ~2093 Hz
        sr=sr,
        frame_length=2048,
        hop_length=512
    )
    
    # Временные метки
    times = librosa.times_like(f0, sr=sr, hop_length=512)
    
    return f0, voiced_flags, times


def hz_to_midi_note(frequency: float) -> float:
    """Конвертировать частоту в MIDI-ноту (с дробной частью)."""
    if frequency <= 0 or np.isnan(frequency):
        return 0.0
    return 69 + 12 * np.log2(frequency / 440.0)


def extract_reference_melody(midi_path: str) -> List[Tuple[float, float, float]]:
    """
    Извлечь эталонную мелодию из MIDI.
    
    Returns:
        Список (start_time, end_time, midi_note)
    """
    pm = pretty_midi.PrettyMIDI(midi_path)
    
    # Находим инструмент с наибольшим количеством нот (исключая ударные)
    best_instrument = None
    max_notes = 0
    
    for instrument in pm.instruments:
        if instrument.is_drum:
            continue
        if len(instrument.notes) > max_notes:
            max_notes = len(instrument.notes)
            best_instrument = instrument
    
    if best_instrument is None or max_notes == 0:
        raise ValueError("No melodic notes found in MIDI")
    
    # Сортируем ноты по времени начала
    notes = sorted(best_instrument.notes, key=lambda n: n.start)
    
    # Извлекаем (start, end, midi_note)
    melody = []
    for note in notes:
        melody.append((note.start, note.end, note.pitch))
    
    return melody


def align_vocal_to_reference(
    vocal_f0: np.ndarray,
    vocal_voiced: np.ndarray,
    vocal_times: np.ndarray,
    reference_melody: List[Tuple[float, float, float]],
    octave_invariant: bool = True
) -> dict:
    """
    Выровнять вокал с эталоном и рассчитать метрики.
    
    Октавная инвариантность: при сравнении питча учитываем сдвиг ±12 полутонов,
    чтобы мужской и женский вокал оценивались одинаково.
    
    Компенсация задержки микрофона: вычисляем сдвиг между началом первой ноты
    эталона и первым вокализованным кадром вокала (если в пределах ±3 сек).
    
    Returns:
        Словарь с метриками
    """
    if len(reference_melody) == 0:
        return {
            'pitch_accuracy': 0.0,
            'timing_accuracy': 0.0,
            'coverage': 0.0,
            'avg_semitone_error': 0.0,
            'avg_time_error_ms': 0,
            'total_frames': 0,
            'voiced_frames': 0
        }
    
    # Конвертируем вокальные частоты в MIDI-ноты
    vocal_midi_notes = np.array([hz_to_midi_note(f) if f > 0 else 0 for f in vocal_f0])
    
    # Фильтруем только вокализованные кадры
    voiced_mask = vocal_voiced > 0.3  # Порог вокализации
    voiced_indices = np.where(voiced_mask)[0]
    
    if len(voiced_indices) == 0:
        return {
            'pitch_accuracy': 0.0,
            'timing_accuracy': 0.0,
            'coverage': 0.0,
            'avg_semitone_error': 0.0,
            'avg_time_error_ms': 0,
            'total_frames': len(vocal_f0),
            'voiced_frames': 0
        }
    
    # Компенсация задержки микрофона
    # Вычисляем сдвиг между началом первой ноты эталона и первым вокализованным кадром
    first_ref_start = reference_melody[0][0]
    first_vocal_time = vocal_times[voiced_indices[0]]
    time_offset = first_ref_start - first_vocal_time
    
    # Применяем сдвиг только если он в пределах ±3 секунд
    if abs(time_offset) <= 3.0:
        vocal_times = vocal_times + time_offset
    
    # Для каждого вокализованного кадра находим ближайшую эталонную ноту по времени
    total_frames = len(vocal_f0)
    voiced_frames = len(voiced_indices)
    
    pitch_errors = []
    time_errors = []
    covered_notes = set()
    
    for idx in voiced_indices:
        vocal_time = vocal_times[idx]
        vocal_note = vocal_midi_notes[idx]
        
        if vocal_note <= 0:
            continue
        
        # Находим ближайшую эталонную ноту по времени
        best_ref_note = None
        best_time_diff = float('inf')
        
        for ref_idx, (ref_start, ref_end, ref_pitch) in enumerate(reference_melody):
            # Проверяем, попадает ли вокальный кадр в диапазон ноты
            if ref_start <= vocal_time <= ref_end:
                # Попадание в длительность ноты — идеальный тайминг
                time_diff = 0.0
                if time_diff < best_time_diff:
                    best_time_diff = time_diff
                    best_ref_note = (ref_idx, ref_start, ref_end, ref_pitch)
            else:
                # Кадр попал в паузу — считаем расстояние до ближайшей границы ноты
                if vocal_time < ref_start:
                    # Вокал раньше ноты
                    time_diff = ref_start - vocal_time
                else:
                    # Вокал позже ноты
                    time_diff = vocal_time - ref_end
                
                if time_diff < best_time_diff:
                    best_time_diff = time_diff
                    best_ref_note = (ref_idx, ref_start, ref_end, ref_pitch)
                
                # Оптимизация: если вокал уже прошёл ноту, дальше ноты будут ещё дальше
                if vocal_time > ref_end:
                    continue
        
        if best_ref_note is None:
            continue
        
        ref_idx, ref_start, ref_end, ref_pitch = best_ref_note
        
        # Расчёт ошибки питча
        semitone_diff = abs(vocal_note - ref_pitch)
        
        # Октавная инвариантность: учитываем сдвиг ±12 полутонов
        if octave_invariant:
            # Проверяем сдвиг на октаву вверх/вниз
            diff_octave_up = abs(vocal_note - (ref_pitch + 12))
            diff_octave_down = abs(vocal_note - (ref_pitch - 12))
            semitone_diff = min(semitone_diff, diff_octave_up, diff_octave_down)
        
        pitch_errors.append(semitone_diff)
        time_errors.append(best_time_diff)
        covered_notes.add(ref_idx)
    
    # Расчёт метрик
    if len(pitch_errors) == 0:
        return {
            'pitch_accuracy': 0.0,
            'timing_accuracy': 0.0,
            'coverage': 0.0,
            'avg_semitone_error': 0.0,
            'avg_time_error_ms': 0,
            'total_frames': total_frames,
            'voiced_frames': voiced_frames
        }
    
    # Pitch accuracy: доля кадров с ошибкой <= 1 полутон
    pitch_accuracy = sum(1 for e in pitch_errors if e <= 1.0) / len(pitch_errors)
    
    # Timing accuracy: средняя временная ошибка (нормализованная)
    avg_time_error = np.mean(time_errors)
    timing_accuracy = max(0, 1 - avg_time_error / 0.5)  # 0.5 сек = 0 баллов
    
    # Coverage: доля эталонных нот, которые были "спеты"
    coverage = len(covered_notes) / len(reference_melody)
    
    # Средняя ошибка в полутонах
    avg_semitone_error = np.mean(pitch_errors)
    
    # Средняя временная ошибка в миллисекундах
    avg_time_error_ms = int(avg_time_error * 1000)
    
    return {
        'pitch_accuracy': round(float(pitch_accuracy), 4),
        'timing_accuracy': round(float(timing_accuracy), 4),
        'coverage': round(float(coverage), 4),
        'avg_semitone_error': round(float(avg_semitone_error), 2),
        'avg_time_error_ms': avg_time_error_ms,
        'total_frames': int(total_frames),
        'voiced_frames': int(voiced_frames)
    }


def calculate_final_score(metrics: dict) -> float:
    """
    Рассчитать итоговый балл 1.0–10.0 на основе метрик.
    
    Формула:
        raw_score = pitch_accuracy * 0.5 + timing_accuracy * 0.3 + coverage * 0.2
        final_score = 1 + raw_score * 9
    """
    pitch_accuracy = metrics['pitch_accuracy']
    timing_accuracy = metrics['timing_accuracy']
    coverage = metrics['coverage']
    
    raw_score = pitch_accuracy * 0.5 + timing_accuracy * 0.3 + coverage * 0.2
    final_score = 1.0 + raw_score * 9.0
    
    # Ограничиваем диапазон 1.0–10.0
    final_score = max(1.0, min(10.0, final_score))
    
    return round(final_score, 2)


def main():
    parser = argparse.ArgumentParser(description='Score vocal performance against reference MIDI')
    parser.add_argument('--reference', required=True, help='Path to reference MIDI file')
    parser.add_argument('--vocal', required=True, help='Path to vocal WAV file')
    parser.add_argument('--sample-rate', type=int, default=22050, help='Sample rate (default: 22050)')
    parser.add_argument('--output-json', action='store_true', help='Output JSON to stdout')
    
    args = parser.parse_args()
    
    # Проверяем файлы
    if not os.path.exists(args.reference):
        print(json.dumps({
            'success': False,
            'data': None,
            'error': f'Reference MIDI not found: {args.reference}'
        }), file=sys.stdout)
        sys.exit(2)
    
    if not os.path.exists(args.vocal):
        print(json.dumps({
            'success': False,
            'data': None,
            'error': f'Vocal WAV not found: {args.vocal}'
        }), file=sys.stdout)
        sys.exit(2)
    
    try:
        # Извлекаем питч вокала
        vocal_f0, vocal_voiced, vocal_times = extract_vocal_pitch(args.vocal, args.sample_rate)
        
        # Извлекаем эталонную мелодию
        reference_melody = extract_reference_melody(args.reference)
        
        # Выравниваем и рассчитываем метрики
        metrics = align_vocal_to_reference(
            vocal_f0, vocal_voiced, vocal_times, reference_melody,
            octave_invariant=True
        )
        
        # Рассчитываем итоговый балл
        final_score = calculate_final_score(metrics)
        
        # Выводим результат
        result = {
            'success': True,
            'data': {
                'score': final_score,
                'details': metrics
            },
            'error': None
        }
        
        print(json.dumps(result, ensure_ascii=False), file=sys.stdout)
        sys.exit(0)
        
    except Exception as e:
        print(json.dumps({
            'success': False,
            'data': None,
            'error': str(e)
        }), file=sys.stdout)
        sys.exit(3)


if __name__ == '__main__':
    main()
