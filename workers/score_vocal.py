import argparse
import json
import os
import sys
import wave
from typing import List, Tuple

try:
    import numpy as np
    import librosa
    import pretty_midi
except ImportError as e:
    print(json.dumps({
        'success': False,
        'data': None,
        'error': f'Dependency not installed: {e}. Python={sys.executable}'
    }), file=sys.stdout)
    sys.exit(10)


def load_mono_audio(audio_path: str, sample_rate: int = 22050) -> np.ndarray:
    """Загрузить аудиофайл (.wav, .mp3 и др.) в моно float32 с заданной частотой."""
    ext = os.path.splitext(audio_path)[1].lower()
    if ext == '.wav':
        with wave.open(audio_path, 'rb') as wf:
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

        y = np.mean(data.reshape(-1, num_channels), axis=1) if num_channels > 1 else data
        if sr != sample_rate and len(y) > 1:
            new_len = int(round(len(y) * float(sample_rate) / float(sr)))
            x_old = np.linspace(0.0, 1.0, len(y), endpoint=False)
            x_new = np.linspace(0.0, 1.0, new_len, endpoint=False)
            y = np.interp(x_new, x_old, y).astype(np.float32)
        return y.astype(np.float32)

    y, _ = librosa.load(audio_path, sr=sample_rate, mono=True)
    return y.astype(np.float32)



def extract_vocal_pitch(audio_path: str, sample_rate: int = 22050) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Извлечь F0 (основной тон) из вокальной записи (.wav/.mp3) с помощью алгоритма YIN.
    """
    y = load_mono_audio(audio_path, sample_rate)
    sr = sample_rate

    if len(y) < 2048:
        return np.array([]), np.array([]), np.array([])

    y = y - float(np.mean(y))
    max_val = float(np.max(np.abs(y)))
    if max_val > 1e-6:
        y = y / max_val

    kernel = np.ones(5, dtype=np.float32) / 5.0
    y = np.convolve(y, kernel, mode='same').astype(np.float32)

    frame_length = 2048
    hop_length = 512
    fmin = 65.41
    fmax = 1046.50

    min_lag = max(2, int(sr / fmax))
    max_lag = min(frame_length // 2, int(sr / fmin))

    num_frames = 1 + (len(y) - frame_length) // hop_length
    f0 = np.zeros(num_frames, dtype=np.float32)
    voiced_flags = np.zeros(num_frames, dtype=np.float32)

    rms_all = float(np.sqrt(np.mean(y ** 2)))
    energy_threshold = max(0.015, rms_all * 0.25)

    for i in range(num_frames):
        start = i * hop_length
        frame = y[start:start + frame_length]
        rms = float(np.sqrt(np.mean(frame ** 2)))
        if rms < energy_threshold:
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
        below = np.where(search < 0.20)[0]
        if len(below) > 0:
            tau = int(below[0]) + min_lag
            while tau + 1 < max_lag and cmnd[tau + 1] < cmnd[tau]:
                tau += 1
            if 1 <= tau < len(cmnd) - 1:
                s0, s1, s2 = cmnd[tau - 1], cmnd[tau], cmnd[tau + 1]
                denom = 2.0 * (s0 - 2.0 * s1 + s2)
                delta = (s0 - s2) / denom if abs(denom) > 1e-8 else 0.0
                tau_refined = tau + max(-0.5, min(0.5, delta))
            else:
                tau_refined = float(tau)

            f0[i] = float(sr) / tau_refined
            voiced_flags[i] = float(max(0.0, min(1.0, 1.0 - cmnd[tau])))

    times = (np.arange(num_frames) * hop_length + frame_length / 2.0) / float(sr)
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

def extract_reference_from_acappella(acappella_path: str, sample_rate: int = 22050) -> List[Tuple[float, float, float]]:
    """
    Извлечь эталонную вокальную мелодию напрямую из а-капеллы (.mp3/.wav).
    Возвращает список (start_time, end_time, midi_note) по вокализованным сегментам.
    """
    ref_f0, ref_voiced, ref_times = extract_vocal_pitch(acappella_path, sample_rate)
    if len(ref_f0) == 0:
        raise ValueError("Не удалось извлечь вокальную линию из эталонной а-капеллы")

    hop_sec = 512.0 / float(sample_rate)
    melody: List[Tuple[float, float, float]] = []

    for f_hz, v_prob, t_sec in zip(ref_f0, ref_voiced, ref_times):
        if v_prob > 0.45 and f_hz > 0:
            note = hz_to_midi_note(float(f_hz))
            if note > 0:
                s_t = max(0.0, float(t_sec) - hop_sec * 0.5)
                e_t = float(t_sec) + hop_sec * 0.5
                melody.append((s_t, e_t, note))

    if len(melody) < 5:
        raise ValueError("В эталонной а-капелле слишком мало вокализованных участков")

    return melody


def align_vocal_to_reference(
    vocal_f0: np.ndarray,
    vocal_voiced: np.ndarray,
    vocal_times: np.ndarray,
    reference_melody: List[Tuple[float, float, float]],
    octave_invariant: bool = True
) -> dict:
    """
    Выровнять вокал с эталоном и рассчитать метрики с автоподбором сдвига WebRTC.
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

    vocal_midi_notes = np.array([hz_to_midi_note(f) if f > 0 else 0.0 for f in vocal_f0])
    voiced_mask = (vocal_voiced > 0.40) & (vocal_midi_notes > 0)
    voiced_indices = np.where(voiced_mask)[0]

    total_frames = len(vocal_f0)
    voiced_frames = len(voiced_indices)

    if voiced_frames < 5:
        return {
            'pitch_accuracy': 0.0,
            'timing_accuracy': 0.0,
            'coverage': 0.0,
            'avg_semitone_error': 0.0,
            'avg_time_error_ms': 0,
            'total_frames': int(total_frames),
            'voiced_frames': int(voiced_frames)
        }

    ref_starts = np.array([r[0] for r in reference_melody], dtype=np.float32)
    ref_ends = np.array([r[1] for r in reference_melody], dtype=np.float32)
    ref_pitches = np.array([r[2] for r in reference_melody], dtype=np.float32)

    raw_times = vocal_times[voiced_indices]
    raw_notes = vocal_midi_notes[voiced_indices]

    # Подбираем оптимальный сдвиг задержки в диапазоне [-2.0, +2.0] сек с шагом 0.1 сек
    best_offset = 0.0
    best_score_hint = -1
    sample_step = max(1, len(raw_times) // 250)
    sub_times = raw_times[::sample_step]
    sub_notes = raw_notes[::sample_step]
    ref_mids = (ref_starts + ref_ends) * 0.5

    for cand_offset in np.arange(-2.0, 2.05, 0.1):
        shifted = sub_times + cand_offset
        idxs = np.clip(np.searchsorted(ref_mids, shifted), 0, len(ref_mids) - 1)
        prev_idxs = np.clip(idxs - 1, 0, len(ref_mids) - 1)

        d_cur = np.maximum(0.0, np.maximum(ref_starts[idxs] - shifted, shifted - ref_ends[idxs]))
        d_prev = np.maximum(0.0, np.maximum(ref_starts[prev_idxs] - shifted, shifted - ref_ends[prev_idxs]))
        use_prev = d_prev < d_cur
        best_idx = np.where(use_prev, prev_idxs, idxs)
        min_d = np.where(use_prev, d_prev, d_cur)

        valid_mask = min_d <= 0.25
        if not np.any(valid_mask):
            continue

        diffs = np.abs(sub_notes[valid_mask] - ref_pitches[best_idx[valid_mask]])
        if octave_invariant:
            diffs = np.minimum(diffs, np.minimum(
                np.abs(sub_notes[valid_mask] - (ref_pitches[best_idx[valid_mask]] + 12.0)),
                np.abs(sub_notes[valid_mask] - (ref_pitches[best_idx[valid_mask]] - 12.0)),
            ))
        hits = int(np.sum(diffs <= 1.5))
        if hits > best_score_hint:
            best_score_hint = hits
            best_offset = float(cand_offset)


    aligned_times = raw_times + best_offset

    pitch_scores = []
    pitch_errors = []
    time_errors = []
    covered_notes = set()

    for t, note in zip(aligned_times, raw_notes):
        # Расстояние от точки t до каждого интервала [ref_start, ref_end]
        dist_before = np.maximum(0.0, ref_starts - t)
        dist_after = np.maximum(0.0, t - ref_ends)
        dists = np.maximum(dist_before, dist_after)

        min_idx = int(np.argmin(dists))
        min_dist = float(dists[min_idx])

        # Игнорируем случайные звуки в длинных инструментальных проигрышах (> 2.0 сек от нот)
        if min_dist > 2.0:
            continue

        ref_pitch = float(ref_pitches[min_idx])
        semitone_diff = abs(float(note) - ref_pitch)
        if octave_invariant:
            semitone_diff = min(
                semitone_diff,
                abs(float(note) - (ref_pitch + 12.0)),
                abs(float(note) - (ref_pitch - 12.0)),
            )

        # Плавная оценка точности ноты (1.0 при <= 1.0 полутона, линейно до 0 при 3.2 полутона)
        if semitone_diff <= 1.0:
            p_score = 1.0
        elif semitone_diff >= 3.2:
            p_score = 0.0
        else:
            p_score = 1.0 - (semitone_diff - 1.0) / 2.2

        pitch_scores.append(p_score)
        pitch_errors.append(semitone_diff)
        time_errors.append(min_dist)
        if min_dist <= 0.45:
            covered_notes.add(min_idx)

    if len(pitch_scores) == 0:
        return {
            'pitch_accuracy': 0.0,
            'timing_accuracy': 0.0,
            'coverage': 0.0,
            'avg_semitone_error': 0.0,
            'avg_time_error_ms': 0,
            'total_frames': int(total_frames),
            'voiced_frames': int(voiced_frames)
        }

    pitch_accuracy = float(np.mean(pitch_scores))
    avg_time_error = float(np.mean(time_errors))
    timing_accuracy = max(0.0, min(1.0, 1.0 - avg_time_error / 1.2))
    coverage = min(1.0, len(covered_notes) / max(1, len(reference_melody)))
    avg_semitone_error = float(np.mean(pitch_errors))
    avg_time_error_ms = int(round(avg_time_error * 1000))

    return {
        'pitch_accuracy': round(pitch_accuracy, 4),
        'timing_accuracy': round(timing_accuracy, 4),
        'coverage': round(coverage, 4),
        'avg_semitone_error': round(avg_semitone_error, 2),
        'avg_time_error_ms': avg_time_error_ms,
        'total_frames': int(total_frames),
        'voiced_frames': int(voiced_frames)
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
        # Извлекаем питч вокала участника
        vocal_f0, vocal_voiced, vocal_times = extract_vocal_pitch(args.vocal, args.sample_rate)

        # Извлекаем эталонную мелодию из а-капеллы (.mp3/.wav) или из MIDI (.mid/.midi)
        ref_ext = os.path.splitext(args.reference)[1].lower()
        if ref_ext in ('.mid', '.midi', '.kar'):
            reference_melody = extract_reference_melody(args.reference)
        else:
            reference_melody = extract_reference_from_acappella(args.reference, args.sample_rate)

        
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
