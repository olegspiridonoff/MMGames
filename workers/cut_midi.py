#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
cut_midi.py — Нарезка MIDI-файла на фрагменты по количеству нот.

Использование:
    python cut_midi.py --input <path> --output-dir <dir> [--track-index N] [--offset N] [--notes "3,4,5,6,7"]

Алгоритм:
1. Загрузка MIDI через mido.
2. Поиск основной мелодической дорожки (максимум note_on с velocity > 0, исключая канал 9).
3. Схлопывание аккордов (одновременные note_on -> берём самую высокую ноту).
4. Применение --offset (пропуск первых N нот).
5. Генерация файлов с 3, 4, 5, 6, 7 нотами.
6. Вывод JSON в stdout.
"""

import argparse
import json
import os
import sys
from typing import List, Tuple, Optional

try:
    import mido
except ImportError:
    print(json.dumps({
        'success': False,
        'data': None,
        'error': 'mido is not installed. Run: pip install mido'
    }), file=sys.stdout)
    sys.exit(10)


def find_melodic_track(midi: mido.MidiFile, track_index: Optional[int] = None) -> Tuple[int, List]:
    """
    Найти основную мелодическую дорожку.
    
    Args:
        midi: Объект MidiFile
        track_index: Принудительный индекс дорожки (если указан)
    
    Returns:
        (track_index, track)
    """
    if track_index is not None:
        if 0 <= track_index < len(midi.tracks):
            return track_index, midi.tracks[track_index]
        else:
            raise ValueError(f"Track index {track_index} is out of range (0-{len(midi.tracks)-1})")
    
    # Автоматический выбор: ищем дорожку с максимумом note_on (velocity > 0, channel != 9)
    best_track_idx = 0
    max_notes = 0
    
    for idx, track in enumerate(midi.tracks):
        note_count = 0
        for msg in track:
            if msg.type == 'note_on' and msg.velocity > 0 and msg.channel != 9:
                note_count += 1
        
        if note_count > max_notes:
            max_notes = note_count
            best_track_idx = idx
    
    if max_notes == 0:
        raise ValueError("No melodic notes found in any track")
    
    return best_track_idx, midi.tracks[best_track_idx]


def extract_melodic_notes(track, collapse_chords: bool = True) -> List[Tuple[int, int, int, int]]:
    """
    Извлечь мелодические ноты из дорожки с реальной длительностью.
    
    Args:
        track: MIDI-дорожка
        collapse_chords: Схлопывать аккорды (одновременные ноты -> самая высокая)
    
    Returns:
        Список (tick, note, velocity, duration_ticks)
    """
    notes = []
    current_tick = 0
    
    # Отслеживаем активные ноты для расчёта длительности
    active_notes = {}  # note -> (start_tick, velocity)
    
    # Собираем все события с группировкой по тику
    events_by_tick = {}
    
    for msg in track:
        current_tick += msg.time
        
        if msg.is_meta or getattr(msg, 'channel', None) == 9:  # Пропускаем мета-сообщения и ударные
            continue

        
        if msg.type == 'note_on' and msg.velocity > 0:
            if current_tick not in events_by_tick:
                events_by_tick[current_tick] = []
            events_by_tick[current_tick].append(('on', msg.note, msg.velocity))
        elif msg.type == 'note_off' or (msg.type == 'note_on' and msg.velocity == 0):
            if current_tick not in events_by_tick:
                events_by_tick[current_tick] = []
            events_by_tick[current_tick].append(('off', msg.note, 0))
    
    # Обрабатываем события по порядку
    for tick in sorted(events_by_tick.keys()):
        events = events_by_tick[tick]
        
        # Сначала обрабатываем note_off (завершаем активные ноты)
        for event_type, note, velocity in events:
            if event_type == 'off' and note in active_notes:
                start_tick, vel = active_notes[note]
                duration = tick - start_tick
                notes.append((start_tick, note, vel, duration))
                del active_notes[note]
        
        # Затем обрабатываем note_on
        note_on_events = [e for e in events if e[0] == 'on']
        
        if collapse_chords and len(note_on_events) > 1:
            # Берём самую высокую ноту
            highest_note = max(note_on_events, key=lambda x: x[1])
            active_notes[highest_note[1]] = (tick, highest_note[2])
        elif note_on_events:
            # Берём первую ноту (или единственную)
            active_notes[note_on_events[0][1]] = (tick, note_on_events[0][2])
    
    # Закрываем оставшиеся активные ноты (если трек оборвался)
    if active_notes:
        max_tick = max(tick for tick in events_by_tick.keys()) if events_by_tick else 0
        for note, (start_tick, vel) in active_notes.items():
            duration = max(100, max_tick - start_tick)  # Минимум 100 тиков
            notes.append((start_tick, note, vel, duration))
    
    # Сортируем по времени начала
    notes.sort(key=lambda x: x[0])
    
    return notes


def create_midi_with_notes(original_midi: mido.MidiFile, notes: List[Tuple[int, int, int, int]], output_path: str):
    """
    Создать новый MIDI-файл с указанными нотами.
    
    Args:
        original_midi: Оригинальный MIDI (для копирования темпа)
        notes: Список (tick, note, velocity, duration_ticks)
        output_path: Путь для сохранения
    """
    if not notes:
        raise ValueError("No notes to create MIDI from")
    
    # Создаём новый MIDI
    new_midi = mido.MidiFile(ticks_per_beat=original_midi.ticks_per_beat)
    new_track = mido.MidiTrack()
    new_midi.tracks.append(new_track)
    
    # Копируем темп из оригинала (если есть)
    for track in original_midi.tracks:
        for msg in track:
            if msg.type == 'set_tempo':
                new_track.append(mido.MetaMessage('set_tempo', tempo=msg.tempo, time=0))
                break
        else:
            continue
        break
    
    # Собираем все события (note_on и note_off) с их тиками
    events = []
    for tick, note, velocity, duration in notes:
        events.append((tick, 'on', note, velocity))
        events.append((tick + duration, 'off', note, 0))
    
    # Сортируем по времени
    events.sort(key=lambda x: x[0])
    
    # Добавляем события в трек
    prev_tick = 0
    for tick, event_type, note, velocity in events:
        delta_tick = tick - prev_tick
        if event_type == 'on':
            new_track.append(mido.Message('note_on', note=note, velocity=velocity, time=delta_tick))
        else:
            new_track.append(mido.Message('note_off', note=note, velocity=0, time=delta_tick))
        prev_tick = tick
    
    # Сохраняем
    new_midi.save(output_path)


def main():
    parser = argparse.ArgumentParser(description='Cut MIDI file into segments by note count')
    parser.add_argument('--input', required=True, help='Path to input MIDI file')
    parser.add_argument('--output-dir', required=True, help='Output directory for cut files')
    parser.add_argument('--track-index', type=int, default=None, help='Force specific track index')
    parser.add_argument('--offset', type=int, default=0, help='Skip first N notes')
    parser.add_argument('--notes', default='3,4,5,6,7', help='Comma-separated note counts (default: 3,4,5,6,7)')
    
    args = parser.parse_args()
    
    # Проверяем входной файл
    if not os.path.exists(args.input):
        print(json.dumps({
            'success': False,
            'data': None,
            'error': f'Input file not found: {args.input}'
        }), file=sys.stdout)
        sys.exit(2)
    
    # Создаём выходную директорию
    os.makedirs(args.output_dir, exist_ok=True)
    
    # Парсим количества нот
    try:
        note_counts = [int(x.strip()) for x in args.notes.split(',')]
    except ValueError:
        print(json.dumps({
            'success': False,
            'data': None,
            'error': f'Invalid --notes format: {args.notes}'
        }), file=sys.stdout)
        sys.exit(1)
    
    try:
        # Загружаем MIDI
        midi = mido.MidiFile(args.input)
        
        # Находим мелодическую дорожку
        track_idx, track = find_melodic_track(midi, args.track_index)
        
        # Извлекаем ноты
        all_notes = extract_melodic_notes(track, collapse_chords=True)
        
        if len(all_notes) == 0:
            raise ValueError("No melodic notes found in the selected track")
        
        # Применяем offset
        if args.offset > 0:
            if args.offset >= len(all_notes):
                raise ValueError(f"Offset {args.offset} is greater than total notes {len(all_notes)}")
            all_notes = all_notes[args.offset:]
        
        # Генерируем нарезки
        base_name = os.path.splitext(os.path.basename(args.input))[0]
        cuts = []
        
        for count in note_counts:
            if count > len(all_notes):
                # Если нот меньше, чем запрошено — берём все доступные
                selected_notes = all_notes
            else:
                selected_notes = all_notes[:count]
            
            # Нормализуем тики (начинаем с 0)
            if selected_notes:
                first_tick = selected_notes[0][0]
                # Формат: (tick, note, velocity, duration)
                normalized_notes = [(tick - first_tick, note, vel, dur) for tick, note, vel, dur in selected_notes]
            else:
                normalized_notes = []
            
            # Создаём файл
            output_filename = f"{base_name}_{count}notes.mid"
            output_path = os.path.join(args.output_dir, output_filename)
            
            create_midi_with_notes(midi, normalized_notes, output_path)
            
            cuts.append({
                'note_count': count,
                'file': output_filename,
                'path': output_path
            })
        
        # Выводим результат
        result = {
            'success': True,
            'data': {
                'selected_track': track_idx,
                'total_melodic_notes': len(all_notes),
                'offset_applied': args.offset,
                'cuts': cuts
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
