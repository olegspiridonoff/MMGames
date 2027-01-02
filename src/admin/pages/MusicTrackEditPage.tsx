import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../../shared/utils/api';
import { useAuth } from '../hooks/useAuth';
import VoiceKaraokeEditor from '../components/Music/VoiceKaraokeEditor';

interface Theme {
  id: number;
  name: string;
}

interface QuizOption {
  label: string;
  text: string;
  is_correct: boolean;
}

interface QuizQuestion {
  id: number;
  question_text: string;
  answer_text: string;
  answer_type?: 'text' | 'single_choice' | 'multiple_choice';
  answer_options?: QuizOption[] | null;
  timecode_start?: number | null;
  timecode_end?: number | null;
  host_comment?: string | null;
  media_type?: 'none' | 'image' | 'video';
  media_path?: string | null;
  auto_play_track?: number | boolean;
}

/** Кандидат релиза из iTunes / Last.fm. */
interface MetaCandidate {
  artist: string;
  title: string;
  album: string;
  release_year: number | null;
  genre?: string;
  artwork_url?: string;
  source: string;
}

export default function MusicTrackEditPage() {
  const { id } = useParams<{ id: string }>();
  const { isHost } = useAuth();
  const [canEdit, setCanEdit] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [artist, setArtist] = useState('');
  const [title, setTitle] = useState('');
  const [album, setAlbum] = useState('');
  const [releaseYear, setReleaseYear] = useState('');
  const [fullTrackPath, setFullTrackPath] = useState<string | null>(null);
  const [minusPath, setMinusPath] = useState<string | null>(null);
  const [vocalsPath, setVocalsPath] = useState<string | null>(null);
  const [videoClipPath, setVideoClipPath] = useState<string | null>(null);
  const [lottoStartSec, setLottoStartSec] = useState<string>('0');
  const [lottoUseSubtitles, setLottoUseSubtitles] = useState<boolean>(true);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [vkUrl, setVkUrl] = useState('');
  const [ytdlpSort, setYtdlpSort] = useState('+res:720');
  const [ytdlpOutput, setYtdlpOutput] = useState('%(title)s.%(ext)s');
  const [vkFullPipeline, setVkFullPipeline] = useState(true);
  const [importingVk, setImportingVk] = useState(false);
  const [vkStatusText, setVkStatusText] = useState('');
  const [lookingUpMeta, setLookingUpMeta] = useState(false);
  const [metaCandidates, setMetaCandidates] = useState<MetaCandidate[]>([]);
  const audioPreviewRef = React.useRef<HTMLAudioElement | null>(null);
  const videoPreviewRef = React.useRef<HTMLVideoElement | null>(null);

  const [midiFullPath, setMidiFullPath] = useState<string | null>(null);
  const [subtitlePath, setSubtitlePath] = useState<string | null>(null);
  const [subtitleContent, setSubtitleContent] = useState<string | null>(null);

  const [allThemes, setAllThemes] = useState<Theme[]>([]);
  const [selectedThemeIds, setSelectedThemeIds] = useState<number[]>([]);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);

  // Форма нового вопроса квиза
  const [qText, setQText] = useState('');
  const [qAnswer, setQAnswer] = useState('');
  const [qStart, setQStart] = useState('');
  const [qEnd, setQEnd] = useState('');
  const [qComment, setQComment] = useState('');
  const [qAutoPlay, setQAutoPlay] = useState(true);
  const [qMediaFile, setQMediaFile] = useState<File | null>(null);
  const [qType, setQType] = useState<'text' | 'single_choice' | 'multiple_choice'>('text');
  const [qOptions, setQOptions] = useState<QuizOption[]>([
    { label: 'A', text: '', is_correct: true },
    { label: 'B', text: '', is_correct: false },
    { label: 'C', text: '', is_correct: false },
    { label: 'D', text: '', is_correct: false },
  ]);

  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

  const handleOptionChange = (idx: number, text: string) => {
    setQOptions((prev) => prev.map((opt, i) => (i === idx ? { ...opt, text } : opt)));
  };

  const handleOptionCorrectToggle = (idx: number) => {
    setQOptions((prev) =>
      prev.map((opt, i) => {
        if (qType === 'single_choice') {
          return { ...opt, is_correct: i === idx };
        }
        return i === idx ? { ...opt, is_correct: !opt.is_correct } : opt;
      })
    );
  };
  const handleImportVk = async () => {
    if (!vkUrl.trim()) {
      alert('Вставьте ссылку на видео из VK');
      return;
    }
    setImportingVk(true);
    setVkStatusText('Запуск скачивания из VK...');
    try {
      const startRes = await api.post<{ job_id: string }>(`/music-tracks/${id}/import-vk`, {
        vk_url: vkUrl.trim(),
        ytdlp_sort: ytdlpSort.trim(),
        ytdlp_output: ytdlpOutput.trim(),
        full_pipeline: vkFullPipeline,
      });
      const jobId = startRes.data?.job_id;
      if (!jobId) throw new Error('Не получен ID задачи');

      await new Promise<void>((resolve, reject) => {
        const timer = setInterval(async () => {
          try {
            const stRes = await api.get<{
              status: string;
              step_label?: string;
              error?: string;
            }>(`/music-tracks/${id}/import-vk-status?job_id=${encodeURIComponent(jobId)}`);
            const st = stRes.data;
            if (st.step_label) setVkStatusText(st.step_label);
            if (st.status === 'done') {
              clearInterval(timer);
              resolve();
            } else if (st.status === 'error') {
              clearInterval(timer);
              reject(new Error(st.error || 'Ошибка импорта из VK'));
            }
          } catch (pollErr) {
            clearInterval(timer);
            reject(pollErr);
          }
        }, 2500);
      });

      setVkUrl('');
      await loadTrack();
      alert('Клип из VK успешно импортирован и обработан!');
    } catch (err: any) {
      alert(err.message || 'Ошибка импорта из VK');
    } finally {
      setImportingVk(false);
      setVkStatusText('');
    }
  };

  const [addingQ, setAddingQ] = useState(false);
  const [uploadingMp3, setUploadingMp3] = useState(false);
  const [uploadingQMediaId, setUploadingQMediaId] = useState<number | null>(null);

  const loadTrack = async () => {
    setLoading(true);
    try {
      const [trackRes, themesRes] = await Promise.all([
        api.get<any>(`/music-tracks/${id}`),
        api.get<any>('/themes?category=music'),
      ]);
      const t = trackRes.data;
      setCanEdit(t.can_edit === undefined ? true : Boolean(t.can_edit));
      setArtist(t.artist || '');
      setTitle(t.title || '');
      setAlbum(t.album || '');
      setReleaseYear(t.release_year ? String(t.release_year) : '');
      setFullTrackPath(t.full_track_path || null);
      setMinusPath(t.minus_path || null);
      setVocalsPath(t.vocals_path || null);
      setVideoClipPath(t.video_clip_path || null);
      setMidiFullPath(t.midi_full_path || null);
      setSubtitlePath(t.subtitle_path || null);
      setSubtitleContent(t.subtitle_content || null);
      setLottoStartSec(
        t.lotto_start_sec !== undefined && t.lotto_start_sec !== null
          ? String(t.lotto_start_sec)
          : '0'
      );
      setLottoUseSubtitles(
        t.lotto_use_subtitles === undefined ? true : Boolean(Number(t.lotto_use_subtitles))
      );
      setSelectedThemeIds((t.themes || []).map((th: Theme) => th.id));
      setQuestions(t.questions || []);
      setAllThemes(themesRes.data || []);
    } catch {
      alert('Не удалось загрузить трек');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrack();
  }, [id]);


  const toggleTheme = (themeId: number) => {
    setSelectedThemeIds((prev) =>
      prev.includes(themeId) ? prev.filter((x) => x !== themeId) : [...prev, themeId]
    );
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put<any>(`/music-tracks/${id}`, {
        artist: artist.trim(),
        title: title.trim(),
        album: album.trim() || null,
        release_year: releaseYear ? Number(releaseYear) : null,
        theme_ids: selectedThemeIds,
        lotto_start_sec: lottoStartSec !== '' ? Math.max(0, Number(lottoStartSec)) : 0,
        lotto_use_subtitles: lottoUseSubtitles ? 1 : 0,
      });
      alert('Данные трека сохранены');
    } catch (err: any) {
      alert(err.message || 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  /** Поиск альбома и года во внешних базах (iTunes + Last.fm). */
  const handleLookupMetadata = async () => {
    if (!artist.trim() && !title.trim()) {
      alert('Сначала укажите исполнителя или название трека');
      return;
    }

    setLookingUpMeta(true);
    try {
      const res = await api.post<{ items: typeof metaCandidates }>('/music-tracks/lookup-metadata', {
        artist: artist.trim(),
        title: title.trim(),
      });
      const items = res.data?.items ?? [];

      if (items.length === 0) {
        setMetaCandidates([]);
        alert('По этому запросу релизы в iTunes / Last.fm не найдены');
        return;
      }

      if (items.length === 1) {
        if (items[0].album) setAlbum(items[0].album);
        if (items[0].release_year) setReleaseYear(String(items[0].release_year));
        setMetaCandidates([]);
        return;
      }

      setMetaCandidates(items);
    } catch (err: any) {
      alert(err.message || 'Ошибка поиска метаданных');
    } finally {
      setLookingUpMeta(false);
    }
  };

  const applyMetaCandidate = (candidate: MetaCandidate) => {
    if (candidate.album) setAlbum(candidate.album);
    if (candidate.release_year) setReleaseYear(String(candidate.release_year));
    setMetaCandidates([]);
  };

  const handleUploadMp3 = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (isHost && file.size > 2 * 1024 * 1024) {
      alert('Для ведущего максимальный размер аудиофайла — 2 МБ');
      return;
    }
    setUploadingMp3(true);
    try {
      const res = await api.upload<any>(`/music-tracks/${id}/upload/track`, file);
      setFullTrackPath(res.data.path);
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки MP3');
    } finally {
      setUploadingMp3(false);
    }
  };

  const handleUploadVideoClip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingVideo(true);
    try {
      const res = await api.upload<any>(`/music-tracks/${id}/upload/video`, file);
      setVideoClipPath(res.data.path);
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки видеоклипа');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleDeleteVideoClip = async () => {
    if (!confirm('Удалить видеоклип трека?')) return;
    setUploadingVideo(true);
    try {
      await api.delete(`/music-tracks/${id}/video`);
      setVideoClipPath(null);
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления видеоклипа');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleCaptureLottoStart = (source: 'audio' | 'video') => {
    const cur =
      source === 'video'
        ? videoPreviewRef.current?.currentTime ?? 0
        : audioPreviewRef.current?.currentTime ?? 0;
    setLottoStartSec(cur.toFixed(1));
  };


  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qText.trim()) return;

    let finalAnswerText = qAnswer.trim();
    let validOptions: QuizOption[] | null = null;

    if (qType !== 'text') {
      validOptions = qOptions
        .filter((o) => o.text.trim() !== '')
        .map((o, idx) => ({ ...o, label: letters[idx] || String(idx + 1), text: o.text.trim() }));

      if (validOptions.length < 2) {
        alert('Добавьте минимум 2 заполненных варианта ответа');
        return;
      }
      const correctOpts = validOptions.filter((o) => o.is_correct);
      if (correctOpts.length === 0) {
        alert('Отметьте хотя бы один правильный вариант ответа');
        return;
      }
      finalAnswerText = correctOpts.map((o) => `${o.label}) ${o.text}`).join(', ');
    } else if (!finalAnswerText) {
      alert('Укажите правильный ответ');
      return;
    }

    setAddingQ(true);
    try {
      const res = await api.post<any>('/quiz-questions/music', {
        music_track_id: Number(id),
        question_text: qText.trim(),
        answer_text: finalAnswerText,
        answer_type: qType,
        answer_options: validOptions,
        timecode_start: qStart !== '' ? Number(qStart) : null,
        timecode_end: qEnd !== '' ? Number(qEnd) : null,
        host_comment: qComment.trim() || null,
        auto_play_track: qAutoPlay ? 1 : 0,
      });

      let createdQuestion: QuizQuestion = res.data;

      if (qMediaFile && createdQuestion?.id) {
        const mediaRes = await api.upload<any>(
          `/quiz-questions/${createdQuestion.id}/upload-media`,
          qMediaFile
        );
        createdQuestion = {
          ...createdQuestion,
          media_type: mediaRes.data.media_type,
          media_path: mediaRes.data.media_path,
        };
      }

      setQuestions((prev) => [...prev, createdQuestion]);
      setQText('');
      setQAnswer('');
      setQType('text');
      setQOptions([
        { label: 'A', text: '', is_correct: true },
        { label: 'B', text: '', is_correct: false },
        { label: 'C', text: '', is_correct: false },
        { label: 'D', text: '', is_correct: false },
      ]);
      setQStart('');
      setQEnd('');
      setQComment('');
      setQAutoPlay(true);
      setQMediaFile(null);
    } catch (err: any) {
      alert(err.message || 'Ошибка добавления вопроса');
    } finally {
      setAddingQ(false);
    }
  };
  const handleUploadExistingQMedia = async (questionId: number, file: File) => {
    setUploadingQMediaId(questionId);
    try {
      const res = await api.upload<any>(`/quiz-questions/${questionId}/upload-media`, file);
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === questionId
            ? { ...q, media_type: res.data.media_type, media_path: res.data.media_path }
            : q
        )
      );
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки медиа к вопросу');
    } finally {
      setUploadingQMediaId(null);
    }
  };

  // Редактирование существующего вопроса
  const [editingQId, setEditingQId] = useState<number | null>(null);
  const [editQData, setEditQData] = useState({
    question_text: '',
    answer_text: '',
    answer_type: 'text' as 'text' | 'single_choice' | 'multiple_choice',
    answer_options: [
      { label: 'A', text: '', is_correct: true },
      { label: 'B', text: '', is_correct: false },
      { label: 'C', text: '', is_correct: false },
      { label: 'D', text: '', is_correct: false },
    ] as QuizOption[],
    timecode_start: '',
    timecode_end: '',
    host_comment: '',
    auto_play_track: true,
  });
  const [savingEditQ, setSavingEditQ] = useState(false);

  const normalizeOptionsForEdit = (raw: unknown): QuizOption[] => {
    let parsed: unknown = raw;
    if (typeof raw === 'string' && raw.trim() !== '') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
    }
    const existing = Array.isArray(parsed) ? parsed : [];
    return [0, 1, 2, 3].map((idx) => {
      const item = existing[idx] as Partial<QuizOption> | undefined;
      return {
        label: letters[idx],
        text: item?.text ? String(item.text) : '',
        is_correct: Boolean(item?.is_correct),
      };
    });
  };

  const startEditQuestion = (q: QuizQuestion) => {
    const qAnswerType = (q.answer_type || 'text') as 'text' | 'single_choice' | 'multiple_choice';
    setEditingQId(q.id);
    setEditQData({
      question_text: q.question_text || '',
      answer_text: q.answer_text || '',
      answer_type: qAnswerType,
      answer_options: normalizeOptionsForEdit(q.answer_options),
      timecode_start: q.timecode_start !== null && q.timecode_start !== undefined ? String(q.timecode_start) : '',
      timecode_end: q.timecode_end !== null && q.timecode_end !== undefined ? String(q.timecode_end) : '',
      host_comment: q.host_comment || '',
      auto_play_track: Boolean(Number(q.auto_play_track ?? 1)),
    });
  };

  const handleEditOptionTextChange = (idx: number, text: string) => {
    setEditQData((prev) => ({
      ...prev,
      answer_options: prev.answer_options.map((opt, i) => (i === idx ? { ...opt, text } : opt)),
    }));
  };

  const handleEditOptionCorrectToggle = (idx: number) => {
    setEditQData((prev) => ({
      ...prev,
      answer_options: prev.answer_options.map((opt, i) => {
        if (prev.answer_type === 'single_choice') {
          return { ...opt, is_correct: i === idx };
        }
        return i === idx ? { ...opt, is_correct: !opt.is_correct } : opt;
      }),
    }));
  };

  const handleSaveEditQuestion = async (qId: number) => {
    if (!editQData.question_text.trim()) return;

    let finalAnswerText = editQData.answer_text.trim();
    let validOptions: QuizOption[] | null = null;

    if (editQData.answer_type !== 'text') {
      validOptions = editQData.answer_options
        .filter((o) => o.text.trim() !== '')
        .map((o, idx) => ({ ...o, label: letters[idx] || String(idx + 1), text: o.text.trim() }));

      if (validOptions.length < 2) {
        alert('Добавьте минимум 2 заполненных варианта ответа');
        return;
      }
      const correctOpts = validOptions.filter((o) => o.is_correct);
      if (correctOpts.length === 0) {
        alert('Отметьте хотя бы один правильный вариант ответа');
        return;
      }
      finalAnswerText = correctOpts.map((o) => `${o.label}) ${o.text}`).join(', ');
    } else if (!finalAnswerText) {
      alert('Укажите правильный ответ');
      return;
    }
    setSavingEditQ(true);
    try {
      const payload = {
        question_type: 'music',
        question_text: editQData.question_text.trim(),
        answer_text: finalAnswerText,
        answer_type: editQData.answer_type,
        answer_options: validOptions,
        timecode_start: editQData.timecode_start !== '' ? Number(editQData.timecode_start) : '',
        timecode_end: editQData.timecode_end !== '' ? Number(editQData.timecode_end) : '',
        host_comment: editQData.host_comment.trim() || '',
        auto_play_track: editQData.auto_play_track ? 1 : 0,
      };
      const res = await api.put<any>(`/quiz-questions/${qId}?type=music`, payload);
      setQuestions((prev) =>
        prev.map((q) => (q.id === qId ? { ...q, ...res.data } : q))
      );
      setEditingQId(null);
    } catch (err: any) {
      alert(err.message || 'Ошибка сохранения вопроса');
    } finally {
      setSavingEditQ(false);
    }
  };

  const handleDeleteQuestion = async (qId: number) => {
    if (!confirm('Удалить этот вопрос?')) return;
    try {
      await api.delete(`/quiz-questions/${qId}`);
      setQuestions((prev) => prev.filter((q) => q.id !== qId));
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления вопроса');
    }
  };

  if (loading) return <div className="p-8 text-gray-500">Загрузка...</div>;

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/admin/music" className="text-sm text-blue-600 hover:underline">
            ← Назад к списку треков
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">
            {artist} — {title}
          </h1>
        </div>
        {questions.length > 0 && (
          <a
            href={`/game/quiz/preview?trackId=${id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary btn-sm"
          >
            🎮 Игровой экран ({questions.length} вопр.) ↗
          </a>
        )}
      </div>

      {!canEdit && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-sm">
          🔒 Этот трек находится в общем пуле и открыт в режиме только для просмотра. Вы можете использовать его при сборке своих квизов.
        </div>
      )}

      {/* 1. Метаданные и тематики */}
      <form onSubmit={handleSaveMeta} className="card p-6 space-y-4">
        <h2 className="text-lg font-semibold">1. Основная информация и тематики</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="label">Исполнитель *</label>
            <input
              type="text"
              className="input"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label">Название *</label>
            <input
              type="text"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label">Альбом</label>
            <input
              type="text"
              className="input"
              value={album}
              onChange={(e) => setAlbum(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Год выпуска</label>
            <input
              type="number"
              className="input"
              value={releaseYear}
              onChange={(e) => setReleaseYear(e.target.value)}
            />
          </div>
        </div>

        {metaCandidates.length > 0 && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium text-indigo-900">
                Найдено релизов: {metaCandidates.length} — выберите вариант
              </div>
              <button
                type="button"
                onClick={() => setMetaCandidates([])}
                className="text-xs text-indigo-700 hover:text-indigo-900"
                aria-label="Закрыть список найденных релизов"
              >
                ✕
              </button>
            </div>
            <div className="space-y-1.5">
              {metaCandidates.map((candidate, idx) => (
                <button
                  key={`${candidate.source}-${candidate.album}-${candidate.release_year ?? ''}-${idx}`}
                  type="button"
                  onClick={() => applyMetaCandidate(candidate)}
                  className="w-full flex items-center gap-3 rounded-lg border border-indigo-200 bg-white p-2 text-left hover:bg-indigo-100"
                >
                  {candidate.artwork_url ? (
                    <img
                      src={candidate.artwork_url}
                      alt=""
                      className="w-10 h-10 shrink-0 rounded-md object-cover"
                    />
                  ) : (
                    <div className="w-10 h-10 shrink-0 rounded-md bg-indigo-100" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-gray-600 truncate">
                      {candidate.artist} — {candidate.title}
                    </div>
                    <div className="text-sm font-semibold text-gray-900 truncate">
                      {candidate.album || 'Альбом не указан'}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <span className="text-xs text-gray-700">
                        Год: {candidate.release_year ?? '—'}
                      </span>
                      <span className="px-1.5 py-0.5 rounded border border-indigo-200 bg-indigo-100 text-[10px] font-medium text-indigo-700">
                        {candidate.source}
                      </span>
                      {candidate.genre ? (
                        <span className="text-xs text-gray-500 truncate">{candidate.genre}</span>
                      ) : null}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <label className="label">Тематики</label>
          <div className="flex flex-wrap gap-2 mt-1">
            {allThemes.map((th) => {
              const active = selectedThemeIds.includes(th.id);
              return (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => toggleTheme(th.id)}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium border transition ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  {th.name}
                </button>
              );
            })}
          </div>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Сохранение...' : 'Сохранить информацию'}
            </button>
            <button
              type="button"
              onClick={handleLookupMetadata}
              disabled={lookingUpMeta}
              className="px-3 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50 text-sm font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
            >
              {lookingUpMeta ? 'Поиск...' : '✨ Автозаполнить альбом и год'}
            </button>
          </div>
        )}
      </form>
      {/* 2. Аудиофайл */}
      <div className="card p-6 space-y-4">
        <h2 className="text-lg font-semibold">
          2. Аудиофайл трека (.mp3){isHost ? ' — не более 2 МБ' : ''}
        </h2>
        {fullTrackPath ? (
          <div className="p-3 bg-gray-50 rounded-lg border space-y-2">
            <div className="text-xs text-gray-500">Текущий файл: {fullTrackPath}</div>
            <audio controls src={fullTrackPath} className="w-full" />
          </div>
        ) : (
          <div className="text-xs text-gray-400">Аудиофайл пока не загружен</div>
        )}
        {canEdit && (
          <div>
            <label className="btn-secondary cursor-pointer inline-block">
              {uploadingMp3 ? 'Загрузка...' : fullTrackPath ? 'Заменить MP3' : 'Загрузить MP3'}
              <input
                type="file"
                accept=".mp3,audio/mpeg"
                className="hidden"
                onChange={handleUploadMp3}
                disabled={uploadingMp3}
              />
            </label>
          </div>
        )}
      </div>

      <VoiceKaraokeEditor
        trackId={Number(id)}
        trackTitle={title}
        trackArtist={artist}
        canEdit={canEdit}
        isHost={isHost}
        fullTrackPath={fullTrackPath}
        minusPath={minusPath}
        vocalsPath={vocalsPath}
        videoClipPath={videoClipPath}
        midiFullPath={midiFullPath}
        subtitlePath={subtitlePath}
        initialSubtitleContent={subtitleContent}
        onUpdated={loadTrack}
      />

      {/* 2.1. Видеоклип и настройки для Музыкального лото */}
      <div className="card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">2.1. Видеоклип и воспроизведение в «Музыкальном лото»</h2>
            <p className="text-xs text-gray-500">
              Если загружен видеоклип, в лото будет показан он; иначе — воспроизведётся MP3 с обложкой и субтитрами.
            </p>
          </div>
          {subtitlePath && (
            <span className="badge badge-info">📝 Есть субтитры для караоке-строки</span>
          )}
        </div>

        {videoClipPath ? (
          <div className="p-3 bg-gray-900 rounded-lg border space-y-2">
            <div className="text-xs text-gray-400">Текущий видеоклип: {videoClipPath}</div>
            <video
              ref={videoPreviewRef}
              controls
              src={videoClipPath}
              className="w-full max-h-64 rounded bg-black"
            />
          </div>
        ) : (
          <div className="text-xs text-gray-400">Видеоклип не загружен (в лото будет играть MP3)</div>
        )}

        {!isHost && canEdit && (
          <div className="flex flex-wrap gap-2">
            <label className="btn-secondary cursor-pointer inline-block">
              {uploadingVideo ? 'Загрузка видео...' : videoClipPath ? 'Заменить видеоклип' : '🎬 Загрузить видеоклип (.mp4/.webm)'}
              <input
                type="file"
                accept=".mp4,.webm,video/mp4,video/webm"
                className="hidden"
                onChange={handleUploadVideoClip}
                disabled={uploadingVideo}
              />
            </label>
            {videoClipPath && (
              <button
                type="button"
                onClick={handleDeleteVideoClip}
                disabled={uploadingVideo}
                className="btn-danger"
              >
                🗑 Удалить клип
              </button>
            )}
          </div>
        )}
        {!isHost && canEdit && (
          <div className="p-4 rounded-xl bg-indigo-50/80 border border-indigo-200 space-y-3">
            <div className="font-semibold text-sm text-indigo-950">
              📥 Автоимпорт видеоклипа из VK (yt-dlp + MP3 + Минус/А-капелла + eLRC караоке)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-3">
                <label className="label text-xs">Ссылка на видео VK *</label>
                <input
                  type="url"
                  className="input bg-white text-sm"
                  placeholder="https://vkvideo.ru или https://vk.com..."
                  value={vkUrl}
                  onChange={(e) => setVkUrl(e.target.value)}
                  disabled={importingVk}
                />
              </div>
              <div>
                <label className="label text-xs">Параметр -S (качество)</label>
                <input
                  type="text"
                  className="input bg-white text-sm font-mono"
                  placeholder="+res:720"
                  value={ytdlpSort}
                  onChange={(e) => setYtdlpSort(e.target.value)}
                  disabled={importingVk}
                />
              </div>
              <div>
                <label className="label text-xs">Параметр -o (имя файла)</label>
                <input
                  type="text"
                  className="input bg-white text-sm font-mono"
                  placeholder="%(title)s.%(ext)s"
                  value={ytdlpOutput}
                  onChange={(e) => setYtdlpOutput(e.target.value)}
                  disabled={importingVk}
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleImportVk}
                  disabled={importingVk || !vkUrl.trim()}
                  className="btn-primary w-full"
                >
                  {importingVk ? '⏳ Импорт...' : '🚀 Скачать и обработать'}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 rounded text-indigo-600"
                checked={vkFullPipeline}
                onChange={(e) => setVkFullPipeline(e.target.checked)}
                disabled={importingVk}
              />
              <span className="text-xs text-gray-800">
                Полный конвейер: вырезать MP3 → разделить на минус и а-капеллу + MIDI → найти текст в LRCLIB → разбить на слова (eLRC)
              </span>
            </label>

            {importingVk && vkStatusText && (
              <div className="p-2.5 rounded-lg bg-white border border-indigo-300 text-xs font-medium text-indigo-900 flex items-center gap-2">
                <span className="animate-spin">⚙️</span>
                <span>{vkStatusText}</span>
              </div>
            )}
          </div>
        )}

        <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3">
          <div className="font-semibold text-sm text-blue-950">
            🎱 Настройки старта трека/клипа при выпадении бочонка в Лото
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="label text-xs">Точка начала (секунды, напр. припев)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                className="input w-40 bg-white font-mono"
                value={lottoStartSec}
                onChange={(e) => setLottoStartSec(e.target.value)}
                disabled={!canEdit}
              />
            </div>
            {canEdit && fullTrackPath && (
              <button
                type="button"
                onClick={() => handleCaptureLottoStart('audio')}
                className="btn-secondary btn-sm"
              >
                ⏱ Взять из MP3-плеера
              </button>
            )}
            {canEdit && videoClipPath && (
              <button
                type="button"
                onClick={() => handleCaptureLottoStart('video')}
                className="btn-secondary btn-sm"
              >
                ⏱ Взять из Видеоплеера
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={handleSaveMeta}
                disabled={saving}
                className="btn-primary btn-sm"
              >
                {saving ? 'Сохранение...' : 'Сохранить метку'}
              </button>
            )}
          </div>

          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input
              type="checkbox"
              className="w-4 h-4 rounded text-blue-600"
              checked={lottoUseSubtitles}
              onChange={(e) => setLottoUseSubtitles(e.target.checked)}
              disabled={!canEdit}
            />
            <span className="text-sm text-gray-800">
              Накладывать бегущие субтитры (текст песни) при открытии в Музыкальном лото
            </span>
          </label>
        </div>
      </div>

      {/* 3. Вопросы для Квиза */}
      <div className="card p-6 space-y-4">
        <h2 className="text-lg font-semibold">3. Вопросы для Музыкального квиза ({questions.length})</h2>

        {questions.length > 0 && (
          <div className="space-y-3">
            {questions.map((q, idx) => (
              <div key={q.id} className="p-4 border rounded-lg bg-gray-50">
                {editingQId === q.id ? (
                  <div className="space-y-3 bg-white p-4 rounded border border-blue-300">
                    <div className="font-semibold text-blue-700 text-sm">Редактирование вопроса #{idx + 1}</div>
                    <div>
                      <label className="label">Текст вопроса *</label>
                      <textarea
                        className="textarea"
                        rows={2}
                        value={editQData.question_text}
                        onChange={(e) => setEditQData({ ...editQData, question_text: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label">Тип вопроса</label>
                      <select
                        className="select"
                        value={editQData.answer_type}
                        onChange={(e) => {
                          const nextType = e.target.value as 'text' | 'single_choice' | 'multiple_choice';
                          setEditQData((prev) => ({
                            ...prev,
                            answer_type: nextType,
                            answer_options:
                              nextType === 'single_choice' && !prev.answer_options.some((o) => o.is_correct)
                                ? prev.answer_options.map((o, i) => ({ ...o, is_correct: i === 0 }))
                                : prev.answer_options,
                          }));
                        }}
                      >
                        <option value="text">Текстовый ответ (пишут на бланке)</option>
                        <option value="single_choice">Тест: выбор ОДНОГО варианта (A, B, C, D)</option>
                        <option value="multiple_choice">Тест: выбор НЕСКОЛЬКИХ вариантов</option>
                      </select>
                    </div>
                    {editQData.answer_type !== 'text' && (
                      <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-lg space-y-2">
                        <div className="text-xs font-semibold text-blue-800">
                          Варианты ответа (отметьте правильный{editQData.answer_type === 'multiple_choice' ? 'е' : ''}):
                        </div>
                        {editQData.answer_options.map((opt, oIdx) => (
                          <div key={oIdx} className="flex items-center gap-2">
                            <input
                              type={editQData.answer_type === 'single_choice' ? 'radio' : 'checkbox'}
                              name={`edit_correct_option_${q.id}`}
                              checked={opt.is_correct}
                              onChange={() => handleEditOptionCorrectToggle(oIdx)}
                              className="w-4 h-4 text-green-600 cursor-pointer"
                            />
                            <span className="font-bold text-sm w-5">{letters[oIdx]})</span>
                            <input
                              type="text"
                              className="input py-1.5 text-sm bg-white"
                              placeholder={`Вариант ${letters[oIdx]}`}
                              value={opt.text}
                              onChange={(e) => handleEditOptionTextChange(oIdx, e.target.value)}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="label">Правильный ответ *</label>
                        <input
                          type="text"
                          className="input"
                          value={editQData.answer_text}
                          onChange={(e) => setEditQData({ ...editQData, answer_text: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="label">Старт (сек)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          className="input"
                          value={editQData.timecode_start}
                          onChange={(e) => setEditQData({ ...editQData, timecode_start: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="label">Конец (сек)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          className="input"
                          value={editQData.timecode_end}
                          onChange={(e) => setEditQData({ ...editQData, timecode_end: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                      <div>
                        <label className="label">Комментарий ведущего</label>
                        <input
                          type="text"
                          className="input"
                          value={editQData.host_comment}
                          onChange={(e) => setEditQData({ ...editQData, host_comment: e.target.value })}
                        />
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer pt-5">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded text-blue-600"
                          checked={editQData.auto_play_track}
                          onChange={(e) => setEditQData({ ...editQData, auto_play_track: e.target.checked })}
                        />
                        <span className="text-sm font-medium text-gray-800">Автостарт трека</span>
                      </label>
                    </div>
                    <div className="flex gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => handleSaveEditQuestion(q.id)}
                        disabled={savingEditQ}
                        className="btn-primary btn-sm"
                      >
                        {savingEditQ ? 'Сохранение...' : 'Сохранить'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingQId(null)}
                        className="btn-secondary btn-sm"
                      >
                        Отмена
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col md:flex-row justify-between gap-4">
                    <div className="space-y-1.5 flex-1">
                      <div className="font-medium text-gray-900">#{idx + 1}. {q.question_text}</div>
                      <div className="text-sm text-green-700 font-semibold">Ответ: {q.answer_text}</div>
                      <div className="flex flex-wrap gap-2 text-xs">
                        <span className={Number(q.auto_play_track ?? 1) ? 'badge-info' : 'badge-warning'}>
                          {Number(q.auto_play_track ?? 1) ? '▶ Автостарт трека' : '⏸ Без автостарта трека'}
                        </span>
                        {(q.timecode_start !== null || q.timecode_end !== null) && (
                          <span className="badge bg-gray-200 text-gray-700">
                            Таймкод: {q.timecode_start ?? 0}с — {q.timecode_end ?? 'конец'}с
                          </span>
                        )}
                      </div>
                      {q.host_comment && (
                        <div className="text-xs text-gray-500 italic">Комментарий: {q.host_comment}</div>
                      )}
                      {q.media_path && q.media_type === 'image' && (
                        <img src={q.media_path} alt="Медиа вопроса" className="mt-2 max-h-36 rounded border bg-white" />
                      )}
                      {q.media_path && q.media_type === 'video' && (
                        <video src={q.media_path} controls className="mt-2 max-h-40 rounded border bg-black" />
                      )}
                    </div>

                    {canEdit && (
                      <div className="flex md:flex-col gap-2 self-start shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditQuestion(q)}
                          className="btn-secondary btn-sm"
                        >
                          Редактировать
                        </button>
                        <label className="btn-secondary btn-sm cursor-pointer text-center">
                          {uploadingQMediaId === q.id
                            ? 'Загрузка...'
                            : q.media_path
                            ? 'Заменить медиа'
                            : isHost
                            ? '+ Картинка'
                            : '+ Картинка/Видео'}
                          <input
                            type="file"
                            accept={isHost ? 'image/*' : 'image/*,video/mp4,video/webm'}
                            className="hidden"
                            disabled={uploadingQMediaId === q.id}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUploadExistingQMedia(q.id, f);
                            }}
                          />
                        </label>
                        <button onClick={() => handleDeleteQuestion(q.id)} className="btn-danger btn-sm">
                          Удалить
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {canEdit && (
          <form onSubmit={handleAddQuestion} className="border-t pt-4 space-y-3">
            <h3 className="font-medium text-gray-800">Добавить вопрос к этому треку</h3>
            <div>
              <label className="label">Текст вопроса *</label>
              <textarea
                className="textarea"
                rows={2}
                placeholder="Например: Угадайте песню по ребусу на экране"
                value={qText}
                onChange={(e) => setQText(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label">Тип вопроса</label>
              <select
                className="select"
                value={qType}
                onChange={(e) => {
                  const nextType = e.target.value as any;
                  setQType(nextType);
                  if (nextType === 'single_choice') {
                    setQOptions((prev) => prev.map((o, i) => ({ ...o, is_correct: i === 0 })));
                  }
                }}
              >
                <option value="text">Текстовый ответ (пишут на бланке)</option>
                <option value="single_choice">Тест: выбор ОДНОГО варианта (A, B, C, D)</option>
                <option value="multiple_choice">Тест: выбор НЕСКОЛЬКИХ вариантов</option>
              </select>
            </div>

            {qType !== 'text' && (
              <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-lg space-y-2">
                <div className="text-xs font-semibold text-blue-800">
                  Варианты ответа (отметьте правильный{qType === 'multiple_choice' ? 'е' : ''}):
                </div>
                {qOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type={qType === 'single_choice' ? 'radio' : 'checkbox'}
                      name="correct_option"
                      checked={opt.is_correct}
                      onChange={() => handleOptionCorrectToggle(idx)}
                      className="w-4 h-4 text-green-600 cursor-pointer"
                    />
                    <span className="font-bold text-sm w-5">{letters[idx]})</span>
                    <input
                      type="text"
                      className="input py-1.5 text-sm bg-white"
                      placeholder={`Вариант ${letters[idx]}`}
                      value={opt.text}
                      onChange={(e) => handleOptionChange(idx, e.target.value)}
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="label">Правильный ответ *</label>
                <input
                  type="text"
                  className="input"
                  placeholder="Кино — Группа крови"
                  value={qAnswer}
                  onChange={(e) => setQAnswer(e.target.value)}
                  required={qType === 'text'}
                />
              </div>
              <div>
                <label className="label">Старт фрагмента (сек)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  className="input"
                  placeholder="0"
                  value={qStart}
                  onChange={(e) => setQStart(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Конец фрагмента (сек)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  className="input"
                  placeholder="30"
                  value={qEnd}
                  onChange={(e) => setQEnd(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center pt-1">
              <div>
                <label className="label">
                  {isHost ? 'Картинка / ребус к вопросу (видео недоступно)' : 'Картинка (ребус) или видео к вопросу'}
                </label>
                <input
                  type="file"
                  accept={isHost ? 'image/*' : 'image/*,video/mp4,video/webm'}
                  className="input text-sm"
                  onChange={(e) => setQMediaFile(e.target.files?.[0] || null)}
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer pt-5">
                <input
                  type="checkbox"
                  className="w-4 h-4 rounded text-blue-600"
                  checked={qAutoPlay}
                  onChange={(e) => setQAutoPlay(e.target.checked)}
                />
                <span className="text-sm font-medium text-gray-800">
                  Воспроизводить трек автоматически на вопросе
                </span>
              </label>
            </div>

            <div>
              <label className="label">Комментарий для ведущего (необязательно)</label>
              <input
                type="text"
                className="input"
                placeholder="Интересный факт о песне"
                value={qComment}
                onChange={(e) => setQComment(e.target.value)}
              />
            </div>

            <button type="submit" disabled={addingQ} className="btn-primary">
              {addingQ ? 'Добавление...' : '+ Добавить вопрос'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
