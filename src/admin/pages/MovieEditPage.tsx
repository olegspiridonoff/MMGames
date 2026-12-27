import React, { useEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, getToken } from '../../shared/utils/api';
import { useAuth } from '../hooks/useAuth';

interface Theme {
  id: number;
  name: string;
}

interface QuizOption {
  label: string;
  text: string;
  is_correct: boolean;
}

interface MovieQuestion {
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
  auto_play_clip?: number | boolean;
  created_by_user_id?: number | null;
  is_public?: number;
  author_name?: string | null;
}

function secondsToHms(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function hmsToSeconds(value: string): number {
  const clean = value.trim();
  if (!clean) return 0;
  const parts = clean.split(':').map((p) => Number(p.replace(',', '.')));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0];
}

export default function MovieEditPage() {
  const { id } = useParams<{ id: string }>();
  const { isHost } = useAuth();
  const [canEdit, setCanEdit] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [director, setDirector] = useState('');
  const [mainCast, setMainCast] = useState('');
  const [releaseYear, setReleaseYear] = useState('');
  const [genre, setGenre] = useState('');
  const [videoClipPath, setVideoClipPath] = useState<string | null>(null);
  const [screenshotPath, setScreenshotPath] = useState<string | null>(null);

  const [allThemes, setAllThemes] = useState<Theme[]>([]);
  const [selectedThemeIds, setSelectedThemeIds] = useState<number[]>([]);
  const [questions, setQuestions] = useState<MovieQuestion[]>([]);

  // Встроенный видеоредактор
  const [cutterMode, setCutterMode] = useState<'browser' | 'ffmpeg'>('browser');
  const [sourceVideoUrl, setSourceVideoUrl] = useState<string | null>(null);
  const [sourceFileName, setSourceFileName] = useState<string>('');
  const [serverSourcePath, setServerSourcePath] = useState<string>('');
  const [libCurrentDir, setLibCurrentDir] = useState<string>('');
  const [libFolders, setLibFolders] = useState<Array<{ name: string; rel_path: string }>>([]);
  const [libFiles, setLibFiles] = useState<Array<{ name: string; full_path: string; ext: string; size_mb: number }>>([]);
  const [libLoading, setLibLoading] = useState<boolean>(false);
  const [libError, setLibError] = useState<string | null>(null);

  const loadServerLibrary = async (dir: string = '') => {
    setLibLoading(true);
    setLibError(null);
    try {
      const res = await api.get<any>('/movies/library/browse', { dir });
      setLibCurrentDir(res.data.current_dir || '');
      setLibFolders(res.data.folders || []);
      setLibFiles(res.data.files || []);
    } catch (err: any) {
      setLibError(err.message || 'Не удалось открыть папку фильмов на сервере');
    } finally {
      setLibLoading(false);
    }
  };

  const handleOpenFfmpegTab = () => {
    setCutterMode('ffmpeg');
    if (libFolders.length === 0 && libFiles.length === 0 && !libError) {
      loadServerLibrary('');
    }
  };

  const handleLibGoUp = () => {
    if (!libCurrentDir) return;
    const parts = libCurrentDir.split('/');
    parts.pop();
    loadServerLibrary(parts.join('/'));
  };

  const serverVideoRef = useRef<HTMLVideoElement | null>(null);
  const [serverDuration, setServerDuration] = useState<number>(0);
  const [serverStreamOffset, setServerStreamOffset] = useState<number>(0);
  const [serverCurrentTime, setServerCurrentTime] = useState<number>(0);

  const handleSelectServerFile = async (fullPath: string) => {
    setServerSourcePath(fullPath);
    setServerStreamOffset(0);
    setServerCurrentTime(0);
    setServerDuration(0);
    try {
      const res = await api.get<any>('/movies/library/probe', { path: fullPath });
      setServerDuration(Number(res.data.duration) || 0);
    } catch {
      // Длительность не определилась
    }
  };
  const handleServerSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const targetSec = Number(e.target.value);
    setServerStreamOffset(targetSec);
    setServerCurrentTime(targetSec);
  };

  const markServerCutStart = () => {
    setCutStartStr(secondsToHms(serverCurrentTime));
    if (hmsToSeconds(cutEndStr) <= serverCurrentTime) {
      setCutEndStr(secondsToHms(serverCurrentTime + 15));
    }
  };

  const markServerCutEnd = () => {
    if (serverCurrentTime <= hmsToSeconds(cutStartStr)) {
      alert('Время конца должно быть больше времени старта');
      return;
    }
    setCutEndStr(secondsToHms(serverCurrentTime));
  };

  const cutterVideoRef = useRef<HTMLVideoElement | null>(null);
  const [cutStartStr, setCutStartStr] = useState<string>('00:00:00');
  const [cutEndStr, setCutEndStr] = useState<string>('00:00:15');
  const [isCutting, setIsCutting] = useState(false);
  const [cutProgress, setCutProgress] = useState(0);

  // Форма нового вопроса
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

  const [addingQ, setAddingQ] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingPoster, setUploadingPoster] = useState(false);
  const [uploadingQMediaId, setUploadingQMediaId] = useState<number | null>(null);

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
    auto_play_clip: true,
  });
  const [savingEditQ, setSavingEditQ] = useState(false);

  const loadMovie = async () => {
    setLoading(true);
    try {
      const [movieRes, themesRes] = await Promise.all([
        api.get<any>(`/movies/${id}`),
        api.get<any>('/themes?category=movie'),
      ]);
      const m = movieRes.data;
      setCanEdit(m.can_edit === undefined ? true : Boolean(m.can_edit));
      setTitle(m.title || '');
      setDirector(m.director || '');
      setMainCast(m.main_cast || '');
      setReleaseYear(m.release_year ? String(m.release_year) : '');
      setGenre(m.genre || '');
      setVideoClipPath(m.video_clip_path || null);
      setScreenshotPath(m.screenshot_path || null);
      setSelectedThemeIds((m.themes || []).map((th: Theme) => th.id));
      setQuestions(m.questions || []);
      setAllThemes(themesRes.data || []);
    } catch {
      alert('Не удалось загрузить фильм');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMovie();
    return () => {
      if (sourceVideoUrl) URL.revokeObjectURL(sourceVideoUrl);
    };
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
      await api.put<any>(`/movies/${id}`, {
        title: title.trim(),
        director: director.trim() || '',
        main_cast: mainCast.trim() || '',
        release_year: releaseYear ? Number(releaseYear) : '',
        genre: genre.trim() || '',
        theme_ids: selectedThemeIds,
      });
      alert('Данные фильма сохранены');
    } catch (err: any) {
      alert(err.message || 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };
  const handleSelectSourceMovie = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (sourceVideoUrl) URL.revokeObjectURL(sourceVideoUrl);
    const url = URL.createObjectURL(file);
    setSourceVideoUrl(url);
    setSourceFileName(file.name);
    setCutStartStr('00:00:00');
    setCutEndStr('00:00:15');
  };

  const markCutStart = () => {
    if (!cutterVideoRef.current) return;
    const cur = cutterVideoRef.current.currentTime;
    setCutStartStr(secondsToHms(cur));
    if (hmsToSeconds(cutEndStr) <= cur) {
      setCutEndStr(secondsToHms(cur + 15));
    }
  };

  const markCutEnd = () => {
    if (!cutterVideoRef.current) return;
    const cur = cutterVideoRef.current.currentTime;
    if (cur <= hmsToSeconds(cutStartStr)) {
      alert('Время конца должно быть больше времени старта');
      return;
    }
    setCutEndStr(secondsToHms(cur));
  };

  const handleCutViaServerFfmpeg = async () => {
    if (!serverSourcePath.trim()) {
      alert('Выберите видеофайл из списка папок выше');
      return;
    }
    const startSec = hmsToSeconds(cutStartStr);
    const endSec = hmsToSeconds(cutEndStr);
    if (endSec <= startSec) {
      alert('Время окончания должно быть больше времени начала');
      return;
    }
    setIsCutting(true);
    try {
      const startRes = await api.post<any>(`/movies/${id}/cut-video`, {
        source_path: serverSourcePath.trim(),
        start_sec: startSec,
        end_sec: endSec,
      });

      const jobId = startRes.data?.job_id;
      if (!jobId) {
        throw new Error('Сервер не вернул идентификатор задачи');
      }

      await new Promise<void>((resolve, reject) => {
        const pollTimer = setInterval(async () => {
          try {
            const statusRes = await api.get<any>(`/movies/${id}/cut-status`, { job_id: jobId });
            const st = statusRes.data?.status;
            if (st === 'done') {
              clearInterval(pollTimer);
              setVideoClipPath(statusRes.data.path);
              resolve();
            } else if (st === 'error') {
              clearInterval(pollTimer);
              reject(new Error(statusRes.data.error || 'Ошибка нарезки видео'));
            }
          } catch (pollErr: any) {
            clearInterval(pollTimer);
            reject(pollErr);
          }
        }, 2000);
      });

      alert('Фрагмент успешно нарезан в фоне и прикреплён к фильму!');
    } catch (err: any) {
      alert(err.message || 'Ошибка нарезки через FFmpeg');
    } finally {
      setIsCutting(false);
    }
  };

  const handleCutAndUpload = async (targetQuestionId: number | null = null) => {
    const video = cutterVideoRef.current;
    if (!video || !sourceVideoUrl) return;
    const cutStart = hmsToSeconds(cutStartStr);
    const cutEnd = hmsToSeconds(cutEndStr);
    const duration = cutEnd - cutStart;
    if (duration <= 0.5) {
      alert('Длительность фрагмента должна быть больше 0.5 секунды');
      return;
    }

    const captureFn = (video as any).captureStream || (video as any).mozCaptureStream;
    if (!captureFn) {
      alert('Ваш браузер не поддерживает захват видеопотока. Используйте Chrome или Edge.');
      return;
    }

    setIsCutting(true);
    setCutProgress(0);

    try {
      video.pause();
      video.muted = false;
      video.volume = 1;
      video.currentTime = cutStart;

      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
      });

      const stream: MediaStream = captureFn.call(video);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';

      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 2_500_000,
      });
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      const recordingDone = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: 'video/webm' }));
        };
      });

      recorder.start(200);
      await video.play();

      const progressTimer = setInterval(() => {
        const elapsed = Math.max(0, video.currentTime - cutStart);
        setCutProgress(Math.min(100, Math.round((elapsed / duration) * 100)));
        if (video.currentTime >= cutEnd || video.ended) {
          clearInterval(progressTimer);
          video.pause();
          if (recorder.state !== 'inactive') recorder.stop();
        }
      }, 100);

      const blob = await recordingDone;
      const cutFile = new File([blob], `clip_${Date.now()}.webm`, { type: 'video/webm' });

      if (targetQuestionId !== null) {
        const res = await api.upload<any>(
          `/quiz-questions/${targetQuestionId}/upload-media?type=movie`,
          cutFile
        );
        setQuestions((prev) =>
          prev.map((q) =>
            q.id === targetQuestionId
              ? { ...q, media_type: res.data.media_type, media_path: res.data.media_path }
              : q
          )
        );
        alert('Отрезанный фрагмент прикреплён к вопросу!');
      } else {
        const res = await api.upload<any>(`/movies/${id}/upload/video`, cutFile);
        setVideoClipPath(res.data.path);
        alert('Отрезанный фрагмент сохранён как основной отрывок фильма!');
      }
    } catch (err: any) {
      alert(err.message || 'Ошибка при нарезке или загрузке фрагмента');
    } finally {
      setIsCutting(false);
      setCutProgress(0);
    }
  };

  const handleUploadVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingVideo(true);
    try {
      const res = await api.upload<any>(`/movies/${id}/upload/video`, file);
      setVideoClipPath(res.data.path);
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки видео');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleDeleteMovieVideo = async () => {
    if (!confirm('Удалить сохранённый видеофрагмент фильма?')) return;
    setUploadingVideo(true);
    try {
      await api.delete(`/movies/${id}/video`);
      setVideoClipPath(null);
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления видеофрагмента');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleUploadPoster = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPoster(true);
    try {
      const res = await api.upload<any>(`/movies/${id}/upload/screenshot`, file);
      setScreenshotPath(res.data.path);
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки кадра');
    } finally {
      setUploadingPoster(false);
    }
  };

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
      const res = await api.post<any>('/quiz-questions/movie', {
        movie_id: Number(id),
        question_text: qText.trim(),
        answer_text: finalAnswerText,
        answer_type: qType,
        answer_options: validOptions,
        timecode_start: qStart !== '' ? Number(qStart) : null,
        timecode_end: qEnd !== '' ? Number(qEnd) : null,
        host_comment: qComment.trim() || null,
        auto_play_clip: qAutoPlay ? 1 : 0,
      });

      let createdQuestion: MovieQuestion = res.data;

      if (qMediaFile && createdQuestion?.id) {
        const mediaRes = await api.upload<any>(
          `/quiz-questions/${createdQuestion.id}/upload-media?type=movie`,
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
      const res = await api.upload<any>(
        `/quiz-questions/${questionId}/upload-media?type=movie`,
        file
      );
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

  const handleDeleteExistingQMedia = async (questionId: number) => {
    if (!confirm('Удалить прикреплённое медиа у этого вопроса?')) return;
    setUploadingQMediaId(questionId);
    try {
      await api.delete(`/quiz-questions/${questionId}/media?type=movie`);
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === questionId ? { ...q, media_type: 'none', media_path: null } : q
        )
      );
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления медиа');
    } finally {
      setUploadingQMediaId(null);
    }
  };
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

  const startEditQuestion = (q: MovieQuestion) => {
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
      auto_play_clip: q.auto_play_clip === undefined ? true : Boolean(Number(q.auto_play_clip)),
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
        question_type: 'movie',
        question_text: editQData.question_text.trim(),
        answer_text: finalAnswerText,
        answer_type: editQData.answer_type,
        answer_options: validOptions,
        timecode_start: editQData.timecode_start !== '' ? Number(editQData.timecode_start) : '',
        timecode_end: editQData.timecode_end !== '' ? Number(editQData.timecode_end) : '',
        host_comment: editQData.host_comment.trim() || '',
        auto_play_clip: editQData.auto_play_clip ? 1 : 0,
      };
      const res = await api.put<any>(`/quiz-questions/${qId}?type=movie`, payload);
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
      await api.delete(`/quiz-questions/${qId}?type=movie`);
      setQuestions((prev) => prev.filter((q) => q.id !== qId));
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления вопроса');
    }
  };

  if (loading) return <div className="p-8 text-gray-500">Загрузка...</div>;

  const cutDurationSec = Math.max(0, hmsToSeconds(cutEndStr) - hmsToSeconds(cutStartStr));
  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/admin/movies" className="text-sm text-blue-600 hover:underline">
            ← Назад к списку фильмов
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">
            {title} {releaseYear ? `(${releaseYear})` : ''}
          </h1>
        </div>
        {questions.length > 0 && (
          <a
            href={`/game/quiz/preview?movieId=${id}`}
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
          🔒 Этот фильм находится в общем пуле и открыт в режиме только для просмотра. Вы можете использовать его вопросы в своих играх.
        </div>
      )}

      {/* 1. Метаданные и тематики */}
      <form onSubmit={handleSaveMeta} className="card p-6 space-y-4">
        <h2 className="text-lg font-semibold">1. Основная информация и тематики</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="label">Название фильма *</label>
            <input type="text" className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>
          <div>
            <label className="label">Режиссёр</label>
            <input type="text" className="input" value={director} onChange={(e) => setDirector(e.target.value)} />
          </div>
          <div>
            <label className="label">Год выпуска</label>
            <input type="number" className="input" value={releaseYear} onChange={(e) => setReleaseYear(e.target.value)} />
          </div>
          <div>
            <label className="label">Жанр</label>
            <input type="text" className="input" value={genre} onChange={(e) => setGenre(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <label className="label">В главных ролях</label>
            <input type="text" className="input" value={mainCast} onChange={(e) => setMainCast(e.target.value)} />
          </div>
        </div>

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
          <div className="pt-2">
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Сохранение...' : 'Сохранить информацию'}
            </button>
          </div>
        )}
      </form>

      {/* 2. Видеоотрывок, встроенный обрезчик и кадр фильма */}
      <div className="card p-6 space-y-5">
        <h2 className="text-lg font-semibold">
          {isHost ? '2. Кадр / постер фильма' : '2. Видеоотрывок и кадр фильма'}
        </h2>

        {isHost && (
          <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
            ℹ️ Для учётной записи ведущего загрузка и нарезка видеофайлов отключены. Вы можете загрузить кадр/постер фильма.
          </div>
        )}

        {/* Встроенный обрезчик видео — только для администратора */}
        {!isHost && canEdit && (
          <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-indigo-950">✂️ Встроенный обрезчик фрагмента из целого фильма</h3>
                <p className="text-xs text-indigo-700">
                  Формат таймкодов: ЧЧ:ММ:СС (например, 00:42:15)
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-indigo-200/70 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setCutterMode('browser')}
                  className={`px-3 py-1.5 rounded-md ${cutterMode === 'browser' ? 'bg-white text-indigo-900 shadow-sm' : 'text-indigo-800'}`}
                >
                  В браузере (MP4/WebM)
                </button>
                <button
                  type="button"
                  onClick={handleOpenFfmpegTab}
                  className={`px-3 py-1.5 rounded-md ${cutterMode === 'ffmpeg' ? 'bg-white text-indigo-900 shadow-sm' : 'text-indigo-800'}`}
                >
                  FFmpeg на сервере (AVI/MKV)
                </button>
              </div>
            </div>
            {cutterMode === 'browser' ? (
              <div className="space-y-3">
                <label className="btn-primary btn-sm cursor-pointer inline-block">
                  📂 Открыть файл фильма с компьютера
                  <input
                    type="file"
                    accept="video/*"
                    className="hidden"
                    disabled={isCutting}
                    onChange={handleSelectSourceMovie}
                  />
                </label>

                {sourceVideoUrl && (
                  <div className="space-y-3 pt-1">
                    <div className="text-xs font-medium text-gray-700">Файл: {sourceFileName}</div>
                    <video
                      ref={cutterVideoRef}
                      src={sourceVideoUrl}
                      controls
                      className="w-full max-h-72 rounded-lg bg-black border"
                    />

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                      <div>
                        <label className="label text-xs">Начало (ЧЧ:ММ:СС)</label>
                        <div className="flex gap-1">
                          <input
                            type="text"
                            className="input py-1.5 text-sm font-mono bg-white"
                            placeholder="00:00:00"
                            value={cutStartStr}
                            onChange={(e) => setCutStartStr(e.target.value)}
                          />
                          <button type="button" onClick={markCutStart} className="btn-secondary btn-sm shrink-0">
                            [ Старт
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="label text-xs">Конец (ЧЧ:ММ:СС)</label>
                        <div className="flex gap-1">
                          <input
                            type="text"
                            className="input py-1.5 text-sm font-mono bg-white"
                            placeholder="00:00:15"
                            value={cutEndStr}
                            onChange={(e) => setCutEndStr(e.target.value)}
                          />
                          <button type="button" onClick={markCutEnd} className="btn-secondary btn-sm shrink-0">
                            Конец ]
                          </button>
                        </div>
                      </div>

                      <div className="md:col-span-2">
                        <button
                          type="button"
                          disabled={isCutting}
                          onClick={() => handleCutAndUpload(null)}
                          className="btn-success w-full py-2 text-sm"
                        >
                          {isCutting
                            ? `Запись фрагмента... ${cutProgress}%`
                            : `✂️ Отрезать (${secondsToHms(cutDurationSec)}) и сохранить`}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 pt-1">
                <div className="bg-white rounded-lg border p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                    <div className="text-xs font-mono text-gray-600 flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => loadServerLibrary('')}
                        className="text-blue-600 hover:underline font-semibold"
                      >
                        📁 Корень
                      </button>
                      {libCurrentDir &&
                        libCurrentDir.split('/').map((seg, i, arr) => {
                          const sub = arr.slice(0, i + 1).join('/');
                          return (
                            <React.Fragment key={sub}>
                              <span>/</span>
                              <button
                                type="button"
                                onClick={() => loadServerLibrary(sub)}
                                className="text-blue-600 hover:underline"
                              >
                                {seg}
                              </button>
                            </React.Fragment>
                          );
                        })}
                    </div>
                    <div className="flex gap-1.5">
                      {libCurrentDir && (
                        <button type="button" onClick={handleLibGoUp} className="btn-secondary btn-sm text-xs">
                          ⬆ Наверх
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => loadServerLibrary(libCurrentDir)}
                        className="btn-secondary btn-sm text-xs"
                      >
                        ↻ Обновить
                      </button>
                    </div>
                  </div>

                  {libLoading ? (
                    <div className="py-4 text-center text-xs text-gray-500">Чтение папки...</div>
                  ) : libError ? (
                    <div className="py-3 text-xs text-red-600">{libError}</div>
                  ) : (
                    <div className="max-h-52 overflow-y-auto divide-y text-sm">
                      {libFolders.map((f) => (
                        <div
                          key={f.rel_path}
                          onClick={() => loadServerLibrary(f.rel_path)}
                          className="py-1.5 px-2 hover:bg-indigo-50 cursor-pointer flex items-center gap-2 font-medium text-gray-800"
                        >
                          <span>📁</span>
                          <span>{f.name}</span>
                        </div>
                      ))}
                      {libFiles.map((file) => {
                        const selected = serverSourcePath === file.full_path;
                        return (
                          <div
                            key={file.full_path}
                            onClick={() => handleSelectServerFile(file.full_path)}
                            className={`py-1.5 px-2 cursor-pointer flex items-center justify-between gap-2 ${
                              selected ? 'bg-green-100 text-green-900 font-semibold' : 'hover:bg-gray-50 text-gray-700'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span>🎬</span>
                              <span className="truncate">{file.name}</span>
                            </div>
                            <span className="text-xs text-gray-400 shrink-0">{file.size_mb} МБ</span>
                          </div>
                        );
                      })}
                      {libFolders.length === 0 && libFiles.length === 0 && (
                        <div className="py-4 text-center text-xs text-gray-400">В этой папке нет видеофайлов</div>
                      )}
                    </div>
                  )}
                </div>
                {serverSourcePath && (
                  <div className="bg-gray-900 text-white p-3.5 rounded-xl space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono text-green-400 truncate">
                        🎬 {serverSourcePath}
                      </span>
                      <span className="text-xs text-gray-400 shrink-0">
                        Клик по видео — пауза/пуск
                      </span>
                    </div>

                    <div className="w-full h-72 bg-black rounded-lg overflow-hidden flex items-center justify-center">
                      <video
                        ref={serverVideoRef}
                        key={`${serverSourcePath}_${serverStreamOffset}`}
                        src={`/api/v1/movies/library/stream?path=${encodeURIComponent(serverSourcePath)}&start=${serverStreamOffset}&token=${encodeURIComponent(getToken() || '')}`}
                        autoPlay
                        onClick={() => {
                          const v = serverVideoRef.current;
                          if (!v) return;
                          if (v.paused) v.play();
                          else v.pause();
                        }}
                        onTimeUpdate={() => {
                          const localSec = serverVideoRef.current?.currentTime || 0;
                          setServerCurrentTime(serverStreamOffset + localSec);
                        }}
                        className="w-full h-full object-contain cursor-pointer"
                      />
                    </div>

                    <div className="space-y-2 bg-black/40 p-2.5 rounded-lg">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="text-amber-300 font-bold">
                          Позиция: {secondsToHms(serverCurrentTime)}
                        </span>
                        <span className="text-gray-300">
                          Всего: {serverDuration > 0 ? secondsToHms(serverDuration) : '—'}
                        </span>
                      </div>

                      <input
                        type="range"
                        min={0}
                        max={serverDuration > 0 ? Math.floor(serverDuration) : 10800}
                        value={Math.min(
                          serverDuration > 0 ? Math.floor(serverDuration) : 10800,
                          Math.floor(serverCurrentTime)
                        )}
                        onChange={handleServerSeek}
                        className="w-full accent-indigo-500 cursor-pointer h-2"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap gap-1.5">
                          {[-60, -10, 10, 60, 300].map((delta) => (
                            <button
                              key={delta}
                              type="button"
                              onClick={() => {
                                const maxSec = serverDuration > 0 ? serverDuration : 36000;
                                const next = Math.max(0, Math.min(maxSec, Math.floor(serverCurrentTime + delta)));
                                setServerStreamOffset(next);
                                setServerCurrentTime(next);
                              }}
                              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-xs font-mono"
                            >
                              {delta > 0 ? `+${delta >= 60 ? `${delta / 60}м` : `${delta}с`}` : `${delta <= -60 ? `${delta / 60}м` : `${delta}с`}`}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button type="button" onClick={markServerCutStart} className="btn-secondary btn-sm text-xs">
                            [ Старт ({secondsToHms(serverCurrentTime)})
                          </button>
                          <button type="button" onClick={markServerCutEnd} className="btn-secondary btn-sm text-xs">
                            Конец ({secondsToHms(serverCurrentTime)}) ]
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                  <div>
                    <label className="label text-xs">Начало (ЧЧ:ММ:СС)</label>
                    <input
                      type="text"
                      className="input py-1.5 text-sm font-mono bg-white"
                      placeholder="00:15:20"
                      value={cutStartStr}
                      onChange={(e) => setCutStartStr(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="label text-xs">Конец (ЧЧ:ММ:СС)</label>
                    <input
                      type="text"
                      className="input py-1.5 text-sm font-mono bg-white"
                      placeholder="00:15:45"
                      value={cutEndStr}
                      onChange={(e) => setCutEndStr(e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      disabled={isCutting || !serverSourcePath}
                      onClick={handleCutViaServerFfmpeg}
                      className="btn-success w-full py-2 text-sm"
                    >
                      {isCutting ? 'Нарезка в фоне...' : `✂️ Отрезать (${secondsToHms(cutDurationSec)}) на сервере`}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
          {(videoClipPath || (!isHost && canEdit)) && (
            <div className="space-y-3">
              <div className="text-sm font-medium text-gray-700">Сохранённый видеофрагмент фильма</div>
              {videoClipPath && (
                <video controls src={videoClipPath} className="w-full max-h-48 rounded-lg border bg-black" />
              )}
              {!isHost && canEdit && (
                <div className="flex flex-wrap gap-2">
                  <label className="btn-secondary cursor-pointer inline-block">
                    {uploadingVideo ? 'Загрузка...' : videoClipPath ? 'Заменить файл' : 'Загрузить MP4/WebM'}
                    <input
                      type="file"
                      accept=".mp4,.webm,video/mp4,video/webm"
                      className="hidden"
                      onChange={handleUploadVideo}
                      disabled={uploadingVideo}
                    />
                  </label>
                  {videoClipPath && (
                    <button
                      type="button"
                      onClick={handleDeleteMovieVideo}
                      disabled={uploadingVideo}
                      className="btn-danger"
                    >
                      🗑 Удалить видеофрагмент
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-3">
            <div className="text-sm font-medium text-gray-700">Кадр / постер фильма (.jpg/.png/.webp)</div>
            {screenshotPath ? (
              <img src={screenshotPath} alt="Кадр" className="max-h-48 rounded-lg border object-contain bg-gray-50" />
            ) : (
              <div className="text-xs text-gray-400">Кадр пока не загружен</div>
            )}
            {canEdit && (
              <label className="btn-secondary cursor-pointer inline-block">
                {uploadingPoster ? 'Загрузка...' : screenshotPath ? 'Заменить кадр' : 'Загрузить кадр'}
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleUploadPoster}
                  disabled={uploadingPoster}
                />
              </label>
            )}
          </div>
        </div>
      </div>
      {/* 3. Вопросы для Киноквиза */}
      <div className="card p-6 space-y-4">
        <h2 className="text-lg font-semibold">3. Вопросы для Киноквиза ({questions.length})</h2>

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
                              name={`edit_movie_correct_option_${q.id}`}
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
                        <label className="label">Старт видео (сек)</label>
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
                        <label className="label">Конец видео (сек)</label>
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
                          checked={editQData.auto_play_clip}
                          onChange={(e) => setEditQData({ ...editQData, auto_play_clip: e.target.checked })}
                        />
                        <span className="text-sm font-medium text-gray-800">Показывать видеоотрывок фильма</span>
                      </label>
                    </div>

                    <div className="p-3 rounded-lg bg-gray-50 border space-y-2">
                      <div className="text-xs font-semibold text-gray-700">
                        Отдельный кадр/ребус или видео к этому вопросу
                      </div>
                      {q.media_path && q.media_type === 'image' && (
                        <img src={q.media_path} alt="Медиа вопроса" className="max-h-36 rounded border bg-white" />
                      )}
                      {q.media_path && q.media_type === 'video' && (
                        <video src={q.media_path} controls className="max-h-40 rounded border bg-black" />
                      )}
                      <div className="flex flex-wrap gap-2">
                        <label className="btn-secondary btn-sm cursor-pointer">
                          {uploadingQMediaId === q.id
                            ? 'Загрузка...'
                            : q.media_path
                            ? 'Заменить кадр/видео'
                            : '+ Загрузить кадр/видео'}
                          <input
                            type="file"
                            accept="image/*,video/mp4,video/webm"
                            className="hidden"
                            disabled={uploadingQMediaId === q.id}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUploadExistingQMedia(q.id, f);
                            }}
                          />
                        </label>
                        {sourceVideoUrl && (
                          <button
                            type="button"
                            disabled={isCutting}
                            onClick={() => handleCutAndUpload(q.id)}
                            className="btn-secondary btn-sm"
                          >
                            {isCutting ? `${cutProgress}%` : '✂️ Вставить отрез из плеера'}
                          </button>
                        )}
                        {q.media_path && (
                          <button
                            type="button"
                            disabled={uploadingQMediaId === q.id}
                            onClick={() => handleDeleteExistingQMedia(q.id)}
                            className="btn-danger btn-sm"
                          >
                            Удалить медиа
                          </button>
                        )}
                      </div>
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
                        <span className={Number(q.auto_play_clip ?? 1) ? 'badge-info' : 'badge-warning'}>
                          {Number(q.auto_play_clip ?? 1) ? '🎬 Показ видеоотрывка фильма' : '🖼 Без видеоотрывка фильма'}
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
                          {uploadingQMediaId === q.id ? 'Загрузка...' : q.media_path ? 'Заменить медиа' : '+ Кадр/Видео'}
                          <input
                            type="file"
                            accept="image/*,video/mp4,video/webm"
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
            <h3 className="font-medium text-gray-800">Добавить вопрос к этому фильму</h3>
            <div>
              <label className="label">Текст вопроса *</label>
              <textarea
                className="textarea"
                rows={2}
                placeholder="Например: Из какого фильма этот эпизод?"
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
                      name="movie_correct_option"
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
                  placeholder="Брат (1997)"
                  value={qAnswer}
                  onChange={(e) => setQAnswer(e.target.value)}
                  required={qType === 'text'}
                />
              </div>
              <div>
                <label className="label">Старт видео (сек)</label>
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
                <label className="label">Конец видео (сек)</label>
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
                <label className="label">Отдельный кадр/ребус или видео к вопросу</label>
                <input
                  type="file"
                  accept="image/*,video/mp4,video/webm"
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
                  Показывать видеоотрывок фильма автоматически
                </span>
              </label>
            </div>

            <div>
              <label className="label">Комментарий для ведущего (необязательно)</label>
              <input
                type="text"
                className="input"
                placeholder="Интересный факт о фильме"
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
