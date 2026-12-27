# MMGames
🎵🎬 Музыкальные и Киноигры - веб-приложение для проведения интерактивных офлайн/онлайн вечеринок и корпоративов.
**На текущий момент доступны**
* **Музыкальные квизы
* **Киноквизы
* **Музыкальное лото
* **Кинолото
* **Шоу "Голос"

**В разработке**

* **Своя игра
* **Угадай мелодию


## Что уже реализовано и работает
* **Ролевая модель (`admin` / `host`):** `UsersController`, `AuthController`, `UsersPage.tsx`, `LoginPage.tsx`.
* **Настройки админки (`SettingsPage.tsx`):** управление битрейтом сжатия MP3 (`mp3_minus_bitrate`, `mp3_vocals_bitrate`) и моделью распознавания речи Whisper (`whisper_model`).
* **Режим 1 — Музыкальный квиз:** `ThemesPage.tsx`, `MusicTracksPage.tsx`, `MusicTrackEditPage.tsx`.
* **Режим 2 — Киноквиз:** `MoviesPage.tsx`, `MovieEditPage.tsx` (серверная нарезка `AVI/MKV` через FFmpeg, варианты ответа `answer_options`).
* **Общий сборщик и игровой экран Квиза:** `QuizBuilderPage.tsx`, `QuizGameScreen.tsx`.
* **Режим 3 — «Шоу Голос» и ИИ-обработка вокала:**
  * `separate_and_midi.py` + `run_separate.php`: разделение MP3 на минусовку и а-капеллу с автоматическим сжатием в `.mp3` через FFmpeg, сохранением `vocals_path` и генерацией MIDI через `librosa.pyin` (`--vocals-only` с ползунками настройки).
  * **Поиск субтитров LRCLIB:** `workers/fetch_lrclib.py` (`syncedlyrics`) + `POST /api/v1/music-tracks/{id}/search-lrclib` + панель поиска в `VoiceKaraokeEditor.tsx`.
  * **Гибридная пословная синхронизация (`align_lyrics.py` + `run_align.php` + `lrcParser.ts`):** при наличии строчных таймкодов `[mm:ss.xx]` из LRCLIB работает режим `hybrid_line_locked` — начало каждой строки жёстко фиксируется по LRCLIB, слова выравниваются через `stable-ts` строго внутри окна строки, а реальное окончание последнего слова определяется по затуханию голоса (`find_vocal_end_sec`) и сохраняется завершающим тегом `<mm:ss.xx>`.
  * **Визуальный редактор (`VoiceKaraokeEditor.tsx` + `LineWordTimeline.tsx`):** воспроизведение оригинала/минуса, скорость `0.25x`–`2x`, пауза по `Space`, автопереключение и прогресс-заливка строк, перетягивание и растягивание слов с автоподжатием соседей, ручной ввод старта/конца строки, отрезание по курсору, удаление слов по `Delete`, отмена изменений.
  * **ИИ-оценка вокала напрямую по а-капелле (`score_vocal.py` + `run_score_vocal.php`):** сравнение F₀ (YIN) участника напрямую с эталонной а-капеллой `vocals_path` (с векторизованным подбором сдвига задержки WebRTC через `np.searchsorted` и fallback на `midi_full_path`).
  * **Игровой экран, микрофон и жюри (`VoiceShowGameScreen.tsx`, `VoiceMicMobilePage.tsx`, `VoiceJuryPage.tsx`):** караоке-заливка 60 FPS, WebRTC-микрофон со смартфона, локальный «Микрофон ПК» с выводом звука в акустику ТВ (`🔊 В зал`) и отключением `echoCancellation`, пульт жюри по PIN.