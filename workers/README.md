# Python CLI-воркеры для «Музыкальные и Киноигры»

Два консольных скрипта для обработки MIDI и оценки вокала.

## Воркеры

| Скрипт | Назначение |
|--------|-----------|
| `cut_midi.py` | Нарезка MIDI-файла на фрагменты по количеству нот (3, 4, 5, 6, 7) |
| `score_vocal.py` | Оценка вокального исполнения (сравнение с эталонным MIDI) |

---

## Установка на Windows Server

### 1. Установка Python

Скачайте и установите Python 3.11+ с [python.org](https://www.python.org/downloads/).

При установке **обязательно** отметьте:
- ✅ Add Python to PATH
- ✅ Install pip

Проверьте установку:
```cmd
python --version
```

### 2. Создание виртуального окружения

```cmd
cd C:\inetpub\wwwroot\music-kino-games\workers
python -m venv venv
```

### 3. Активация venv и установка зависимостей

```cmd
venv\Scripts\activate
pip install -r requirements.txt
```

Зависимости:
- `mido` — работа с MIDI-файлами
- `pretty_midi` — высокоуровневый анализ MIDI
- `librosa` — анализ аудио (F0 extraction через pyin)
- `numpy` — числовые вычисления
- `scipy` — научные вычисления (DTW)
- `soundfile` — чтение/запись WAV

### 4. Проверка установки

```cmd
python -c "import mido, pretty_midi, librosa, numpy, scipy, soundfile; print('All dependencies OK')"
```

---

## Настройка .env

Укажите путь к Python в `.env`:

```env
PYTHON_PATH=C:\inetpub\wwwroot\music-kino-games\workers\venv\Scripts\python.exe
WORKERS_PATH=C:\inetpub\wwwroot\music-kino-games\workers
```

---

## cut_midi.py — Нарезка MIDI

### Использование

```cmd
python cut_midi.py --input "D:\MediaStorage\uploads\midi\full\song.mid" --output-dir "D:\MediaStorage\uploads\midi\cuts"
```

### Аргументы

| Аргумент | Обязательный | Описание | По умолчанию |
|----------|-------------|----------|-------------|
| `--input` | ✅ | Путь к полному MIDI-файлу | — |
| `--output-dir` | ✅ | Директория для сохранения нарезок | — |
| `--track-index` | ❌ | Принудительный номер дорожки (0-based) | Автовыбор |
| `--offset` | ❌ | Пропустить первые N нот (сдвиг от вступления) | 0 |
| `--notes` | ❌ | Количество нот через запятую | `3,4,5,6,7` |

### Примеры

**Базовая нарезка:**
```cmd
python cut_midi.py --input song.mid --output-dir ./cuts
```

**С пропуском вступления (16 нот):**
```cmd
python cut_midi.py --input song.mid --output-dir ./cuts --offset 16
```

**Только 3 и 5 нот:**
```cmd
python cut_midi.py --input song.mid --output-dir ./cuts --notes "3,5"
```

### Алгоритм

1. Загрузка MIDI через `mido.MidiFile`
2. Поиск мелодической дорожки (максимум `note_on` с `velocity > 0`, исключая канал 9 — ударные)
3. Схлопывание аккордов: одновременные `note_on` на одном тике → берём самую высокую ноту
4. Применение `--offset`: пропуск первых N событий `note_on`
5. Генерация файлов: для каждого количества нот создаётся отдельный `.mid`
6. Вывод JSON в `stdout`

### Формат вывода (stdout)

```json
{
    "success": true,
    "data": {
        "selected_track": 1,
        "total_melodic_notes": 342,
        "offset_applied": 0,
        "cuts": [
            {"note_count": 3, "file": "song_3notes.mid", "path": "D:\\...\\song_3notes.mid"},
            {"note_count": 4, "file": "song_4notes.mid", "path": "D:\\...\\song_4notes.mid"},
            {"note_count": 5, "file": "song_5notes.mid", "path": "D:\\...\\song_5notes.mid"},
            {"note_count": 6, "file": "song_6notes.mid", "path": "D:\\...\\song_6notes.mid"},
            {"note_count": 7, "file": "song_7notes.mid", "path": "D:\\...\\song_7notes.mid"}
        ]
    },
    "error": null
}
```

### Коды возврата

| Код | Значение |
|-----|----------|
| 0 | Успех |
| 1 | Ошибка параметров |
| 2 | Файл не найден |
| 3 | Ошибка обработки |
| 10 | Зависимость не установлена |

---

## score_vocal.py — Оценка вокала

### Использование

```cmd
python score_vocal.py --reference "D:\MediaStorage\uploads\midi\full\song.mid" --vocal "D:\MediaStorage\uploads\recordings\performance.wav"
```

### Аргументы

| Аргумент | Обязательный | Описание | По умолчанию |
|----------|-------------|----------|-------------|
| `--reference` | ✅ | Путь к эталонному MIDI | — |
| `--vocal` | ✅ | Путь к записанному вокалу (.wav, PCM 16-bit) | — |
| `--sample-rate` | ❌ | Sample rate для анализа | 22050 |
| `--output-json` | ❌ | Флаг вывода JSON в stdout | false |

### Пример

```cmd
python score_vocal.py --reference song.mid --vocal recording.wav --output-json
```

### Алгоритм

1. **Загрузка WAV** через `librosa.load` (моно, нормализация, highpass-фильтр)
2. **Извлечение F0** через `librosa.pyin` (fmin=C2, fmax=C7)
3. **Конвертация в MIDI-ноты**: `69 + 12 * log2(freq / 440)`
4. **Эталон из MIDI**: `pretty_midi` → массив `(start_time, end_time, midi_note)`
5. **Выравнивание по времени**: для каждого вокализованного кадра находим ближайшую эталонную ноту
6. **Октавная инвариантность**: при сравнении питча учитываем сдвиг ±12 полутонов (мужской/женский вокал)
7. **Расчёт метрик**:
   - `pitch_accuracy` — доля кадров с ошибкой ≤ 1 полутон
   - `timing_accuracy` — нормализованная временная точность
   - `coverage` — доля эталонных нот, покрытых вокалом
8. **Итоговый балл**: `1 + (pitch * 0.5 + timing * 0.3 + coverage * 0.2) * 9` → диапазон 1.0–10.0

### Формула оценки

```python
raw_score = pitch_accuracy * 0.5 + timing_accuracy * 0.3 + coverage * 0.2
final_score = 1.0 + raw_score * 9.0  # диапазон 1.0–10.0
```

### Формат вывода (stdout)

```json
{
    "success": true,
    "data": {
        "score": 7.45,
        "details": {
            "pitch_accuracy": 0.78,
            "timing_accuracy": 0.82,
            "coverage": 0.91,
            "avg_semitone_error": 0.67,
            "avg_time_error_ms": 120,
            "total_frames": 342,
            "voiced_frames": 298
        }
    },
    "error": null
}
```

### Коды возврата

| Код | Значение |
|-----|----------|
| 0 | Успех |
| 1 | Ошибка параметров |
| 2 | Файл не найден |
| 3 | Ошибка обработки |
| 10 | Зависимость не установлена |

---

## Ручное тестирование

### Тест cut_midi.py

1. Положите тестовый MIDI-файл в рабочую директорию:
```cmd
copy C:\test\song.mid .
```

2. Запустите нарезку:
```cmd
venv\Scripts\python.exe cut_midi.py --input song.mid --output-dir .\test_cuts
```

3. Проверьте результат:
```cmd
dir .\test_cuts
```
Должны появиться файлы: `song_3notes.mid`, `song_4notes.mid`, ..., `song_7notes.mid`

4. Проверьте JSON-вывод:
```cmd
venv\Scripts\python.exe cut_midi.py --input song.mid --output-dir .\test_cuts 2>&1
```

### Тест score_vocal.py

1. Подготовьте тестовые файлы:
```cmd
copy C:\test\reference.mid .
copy C:\test\vocal.wav .
```

2. Запустите оценку:
```cmd
venv\Scripts\python.exe score_vocal.py --reference reference.mid --vocal vocal.wav
```

3. Проверьте JSON-вывод — должен содержать `score` от 1.0 до 10.0.

---

## Производительность

| Операция | Время (CPU) |
|----------|-------------|
| Нарезка MIDI (5 файлов) | < 1 сек |
| Оценка 30-сек вокала | 3–5 сек |
| Оценка 60-сек вокала | 5–8 сек |

**Требования:**
- CPU: любой современный (без GPU)
- RAM: минимум 2 GB свободных
- Диск: SSD рекомендуется для `librosa` операций

---

## Устранение неполадок

### Ошибка: `mido is not installed`
```cmd
venv\Scripts\activate
pip install mido
```

### Ошибка: `librosa` не может прочитать WAV
Убедитесь, что файл в формате PCM WAV (16-bit, mono). Браузерный `audio/webm` не поддерживается — фронтенд должен кодировать в WAV.

### Ошибка: `No melodic notes found`
MIDI-файл не содержит мелодических нот (только ударные или пустой). Проверьте файл в MIDI-редакторе.

### Медленная работа `librosa.pyin`
Уменьшите `--sample-rate` до 16000 или 11025 (ценой потери точности).

---

## Интеграция с PHP

PHP вызывает воркеры через `WorkerRunner::execute()`:

```php
$runner = new WorkerRunner();

// Нарезка MIDI
$result = $runner->cutMidi(
    'D:\MediaStorage\uploads\midi\full\song.mid',
    'D:\MediaStorage\uploads\midi\cuts'
);

// Оценка вокала
$result = $runner->scoreVocal(
    'D:\MediaStorage\uploads\midi\full\song.mid',
    'D:\MediaStorage\uploads\recordings\performance.wav'
);
```

Передача аргументов в `proc_open` идёт **массивом** (не строкой), что решает проблемы с экранированием кириллицы и пробелов на Windows.

---

*Версия 1.0 | 2026*
