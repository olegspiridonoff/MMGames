import React, { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { api } from '../../shared/utils/api';
import BackgroundEffects, { BgEffectType } from '../components/BackgroundEffects';

interface PlayerTeam {
  id: string;
  name: string;
  score: number;
}

interface RoundQuestion {
  id: number;
  questionType: 'music' | 'movie';
  questionNumber: number;
  questionText: string;
  answerText: string;
  hostComment?: string | null;
  artist: string;
  director?: string;
  releaseYear?: number | null;
  title: string;
  trackUrl?: string | null;
  timecodeStart?: number | null;
  timecodeEnd?: number | null;
  mediaType?: 'none' | 'image' | 'video';
  mediaPath?: string | null;
  autoPlayTrack: boolean;
  answerType?: 'text' | 'single_choice' | 'multiple_choice';
  answerOptions?: Array<{ label: string; text: string; is_correct: boolean }> | null;
}

/** answer_options приходит либо массивом, либо JSON-строкой; битый JSON не должен ронять загрузку. */
function parseAnswerOptions(raw: unknown): RoundQuestion['answerOptions'] {
  if (Array.isArray(raw)) return raw as RoundQuestion['answerOptions'];
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RoundQuestion['answerOptions']) : null;
  } catch {
    return null;
  }
}

interface QuizRound {
  id: number;
  roundNumber: number;
  roundName: string;
  questions: RoundQuestion[];
}

interface QuizConfig {
  bg_image?: string;
  bg_effect?: BgEffectType;
  bg_music?: string;
  bg_music_title?: string;
  bg_music_volume?: number;
  victory_fanfare?: string;
  victory_media?: string;
  victory_media_type?: 'image' | 'video';
}


type Phase = 'lobby' | 'question' | 'round_review' | 'finished';

export default function QuizGameScreen() {
  const { sessionKey } = useParams<{ sessionKey: string }>();
  const [searchParams] = useSearchParams();
  const quizId = searchParams.get('quizId');
  const previewTrackId = searchParams.get('trackId');
  const previewMovieId = searchParams.get('movieId');
  const isPreviewMode = Boolean(previewTrackId || previewMovieId);

  const [quizType, setQuizType] = useState<'music' | 'movie'>('music');
  const [quizName, setQuizName] = useState('Музыкальный квиз');
  const [quizConfig, setQuizConfig] = useState<QuizConfig>({ bg_effect: 'none' });
  const [rounds, setRounds] = useState<QuizRound[]>([]);
  const [loading, setLoading] = useState(true);

  const [teams, setTeams] = useState<PlayerTeam[]>([]);
  const [newTeamName, setNewTeamName] = useState('');
  const [questionDuration, setQuestionDuration] = useState(30);

  const [phase, setPhase] = useState<Phase>('lobby');
  const [roundIdx, setRoundIdx] = useState(0);
  const [questionIdx, setQuestionIdx] = useState(0);

  const [timer, setTimer] = useState(30);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timeUpOverlay, setTimeUpOverlay] = useState(false);
  // Отсчёт считается от Date.now(), а не decrement'ом — интервал не пересоздаётся и не дрейфует
  const timerAnchorRef = useRef<{ startedAt: number; remaining: number }>({ startedAt: 0, remaining: 30 });

  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});
  const [playingReviewQId, setPlayingReviewQId] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fanfareRef = useRef<HTMLAudioElement | null>(null);
  const bgAudioRef = useRef<HTMLAudioElement | null>(null);
  const [bgMusicEnabled, setBgMusicEnabled] = useState(true);
  const [bgMusicVolume, setBgMusicVolume] = useState(0.35);

  const [isPlaying, setIsPlaying] = useState(false);
  const [audioCurrent, setAudioCurrent] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoCurrent, setVideoCurrent] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoMuted, setVideoMuted] = useState(false);

  useEffect(() => {
    const init = async () => {
      try {
        // Режим предпросмотра вопросов конкретного музыкального трека
        if (previewTrackId) {
          const res = await api.get<any>(`/music-tracks/${previewTrackId}`);
          const t = res.data;
          setQuizType('music');
          setQuizName(`Предпросмотр: ${t.artist} — ${t.title}`);
          setQuizConfig({ bg_effect: 'none' });

          const previewQuestions: RoundQuestion[] = (t.questions || []).map((q: any, idx: number) => ({
            id: q.id || idx + 1,
            questionType: 'music',
            questionNumber: idx + 1,
            questionText: q.question_text || '',
            answerText: q.answer_text || '',
            answerType: q.answer_type || 'text',
            answerOptions: parseAnswerOptions(q.answer_options),
            hostComment: q.host_comment || null,
            artist: t.artist || '',
            title: t.title || '',
            trackUrl: t.full_track_path || null,
            timecodeStart: q.timecode_start !== null && q.timecode_start !== undefined ? Number(q.timecode_start) : null,
            timecodeEnd: q.timecode_end !== null && q.timecode_end !== undefined ? Number(q.timecode_end) : null,
            mediaType: q.media_type || 'none',
            mediaPath: q.media_path || null,
            autoPlayTrack: q.auto_play_track === undefined ? true : Boolean(Number(q.auto_play_track)),
          }));

          setRounds([
            {
              id: 1,
              roundNumber: 1,
              roundName: `${t.artist} — ${t.title}`,
              questions: previewQuestions,
            },
          ]);
          if (previewQuestions.length > 0) {
            setPhase('question');
          }
          return;
        }

        // Режим предпросмотра вопросов конкретного фильма
        if (previewMovieId) {
          const res = await api.get<any>(`/movies/${previewMovieId}`);
          const m = res.data;
          setQuizType('movie');
          setQuizName(`Предпросмотр: ${m.title}${m.release_year ? ` (${m.release_year})` : ''}`);
          setQuizConfig({ bg_effect: 'none' });

          const previewQuestions: RoundQuestion[] = (m.questions || []).map((q: any, idx: number) => {
            let resolvedMediaType: 'none' | 'image' | 'video' = q.media_type || 'none';
            let resolvedMediaPath: string | null = q.media_path || null;

            if (!resolvedMediaPath || resolvedMediaType === 'none') {
              const autoClip = q.auto_play_clip === undefined ? true : Boolean(Number(q.auto_play_clip));
              if (autoClip && m.video_clip_path) {
                resolvedMediaType = 'video';
                resolvedMediaPath = m.video_clip_path;
              } else if (q.screenshot_path || m.screenshot_path) {
                resolvedMediaType = 'image';
                resolvedMediaPath = q.screenshot_path || m.screenshot_path;
              }
            }

            return {
              id: q.id || idx + 1,
              questionType: 'movie',
              questionNumber: idx + 1,
              questionText: q.question_text || '',
              answerText: q.answer_text || '',
              answerType: q.answer_type || 'text',
              answerOptions: parseAnswerOptions(q.answer_options),
              hostComment: q.host_comment || null,
              artist: '',
              director: m.director || '',
              releaseYear: m.release_year || null,
              title: m.title || '',
              trackUrl: null,
              timecodeStart: q.timecode_start !== null && q.timecode_start !== undefined ? Number(q.timecode_start) : null,
              timecodeEnd: q.timecode_end !== null && q.timecode_end !== undefined ? Number(q.timecode_end) : null,
              mediaType: resolvedMediaType,
              mediaPath: resolvedMediaPath,
              autoPlayTrack: true,
            };
          });

          setRounds([
            {
              id: 1,
              roundNumber: 1,
              roundName: m.title || 'Предпросмотр фильма',
              questions: previewQuestions,
            },
          ]);
          if (previewQuestions.length > 0) {
            setPhase('question');
          }
          return;
        }

        // Обычный режим игровой сессии квиза
        if (!quizId) return;
        const res = await api.get<any>(`/quiz-sessions/${quizId}`);
        const data = res.data;
        const detectedType: 'music' | 'movie' = data.type === 'movie' ? 'movie' : 'music';
        setQuizType(detectedType);
        setQuizName(data.name || (detectedType === 'movie' ? 'Киноквиз' : 'Музыкальный квиз'));
        setQuizConfig(data.config || { bg_effect: 'none' });
        if (typeof data.config?.bg_music_volume === 'number') {
          setBgMusicVolume(data.config.bg_music_volume);
        }

        const parsedRounds: QuizRound[] = (data.rounds || []).map((r: any) => ({
          id: r.id,
          roundNumber: r.round_number,
          roundName: r.round_name,
          questions: (r.questions || []).map((q: any, idx: number) => {
            const d = q.details || {};
            const qType: 'music' | 'movie' = q.question_type === 'movie' ? 'movie' : 'music';

            let resolvedMediaType: 'none' | 'image' | 'video' = d.media_type || 'none';
            let resolvedMediaPath: string | null = d.media_path || null;

            if (qType === 'movie' && (!resolvedMediaPath || resolvedMediaType === 'none')) {
              const autoClip = d.auto_play_clip === undefined ? true : Boolean(Number(d.auto_play_clip));
              if (autoClip && d.video_clip_path) {
                resolvedMediaType = 'video';
                resolvedMediaPath = d.video_clip_path;
              } else if (d.screenshot_path || d.movie_screenshot_path) {
                resolvedMediaType = 'image';
                resolvedMediaPath = d.screenshot_path || d.movie_screenshot_path;
              }
            }

            return {
              id: q.id || idx + 1,
              questionType: qType,
              questionNumber: idx + 1,
              questionText: d.question_text || '',
              answerText: d.answer_text || '',
              answerType: d.answer_type || 'text',
              answerOptions: Array.isArray(d.answer_options) ? d.answer_options : null,
              hostComment: d.host_comment || null,
              artist: d.artist || '',
              director: d.director || '',
              releaseYear: d.release_year || null,
              title: d.title || '',
              trackUrl: qType === 'music' ? (d.full_track_path || null) : null,
              timecodeStart: d.timecode_start !== null && d.timecode_start !== undefined ? Number(d.timecode_start) : null,
              timecodeEnd: d.timecode_end !== null && d.timecode_end !== undefined ? Number(d.timecode_end) : null,
              mediaType: resolvedMediaType,
              mediaPath: resolvedMediaPath,
              autoPlayTrack: d.auto_play_track === undefined ? true : Boolean(Number(d.auto_play_track)),
            };
          }),
        }));
        setRounds(parsedRounds);
      } catch {
        alert('Не удалось загрузить квиз');
      } finally {
        setLoading(false);
      }
    };
    init();
  }, [quizId, previewTrackId, previewMovieId]);

  const currentRound = rounds[roundIdx];
  const currentQ = currentRound?.questions[questionIdx];

  useEffect(() => {
    stopAudio();
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
    setVideoPlaying(false);
    setVideoCurrent(0);
    setTimeUpOverlay(false);

    if (phase === 'question' && currentQ) {
      timerAnchorRef.current = { startedAt: Date.now(), remaining: questionDuration };
      setTimer(questionDuration);
      setTimerRunning(true);

      if (currentQ.mediaType === 'video' && currentQ.mediaPath && videoRef.current) {
        const v = videoRef.current;
        const startAt = currentQ.timecodeStart ?? 0;
        const tVid = setTimeout(() => {
          v.currentTime = startAt;
          v.play().then(() => setVideoPlaying(true)).catch(() => setVideoPlaying(false));
        }, 200);
        return () => clearTimeout(tVid);
      }

      if (currentQ.autoPlayTrack && currentQ.trackUrl) {
        const tId = setTimeout(() => {
          playTrack(currentQ.trackUrl!, currentQ.timecodeStart ?? 0);
        }, 250);
        return () => clearTimeout(tId);
      }
    } else {
      setTimerRunning(false);
    }

    if (phase === 'finished' && quizConfig.victory_fanfare && fanfareRef.current) {
      fanfareRef.current.src = quizConfig.victory_fanfare;
      fanfareRef.current.currentTime = 0;
      fanfareRef.current.play().catch(() => {});
    } else if (fanfareRef.current) {
      fanfareRef.current.pause();
    }
  }, [phase, roundIdx, questionIdx]);

  useEffect(() => {
    if (!timerRunning) return;
    const anchor = timerAnchorRef.current;
    if (anchor.remaining <= 0) {
      setTimer(0);
      setTimerRunning(false);
      setTimeUpOverlay(true);
      stopAudio();
      videoRef.current?.pause();
      setVideoPlaying(false);
      return;
    }
    const id = setInterval(() => {
      const remaining = Math.max(
        0,
        anchor.remaining - Math.floor((Date.now() - anchor.startedAt) / 1000)
      );
      setTimer(remaining);
      if (remaining > 0) return;
      clearInterval(id);
      setTimerRunning(false);
      setTimeUpOverlay(true);
      stopAudio();
      videoRef.current?.pause();
      setVideoPlaying(false);
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    const bg = bgAudioRef.current;
    if (!bg || !quizConfig.bg_music) return;

    if (!bgMusicEnabled || phase === 'finished') {
      bg.pause();
      return;
    }

    if (bg.src !== new URL(quizConfig.bg_music, window.location.origin).href) {
      bg.src = quizConfig.bg_music;
      bg.loop = true;
    }

    const isQuestionMediaActive =
      (phase === 'question' && Boolean(currentQ?.trackUrl || currentQ?.mediaType === 'video')) ||
      isPlaying ||
      videoPlaying;

    bg.volume = isQuestionMediaActive ? Math.min(0.08, bgMusicVolume * 0.25) : bgMusicVolume;

    if (bg.paused) {
      bg.play().catch(() => {
        // Браузер может заблокировать автозапуск до первого клика
      });
    }
  }, [
    quizConfig.bg_music,
    bgMusicEnabled,
    bgMusicVolume,
    phase,
    roundIdx,
    questionIdx,
    isPlaying,
    videoPlaying,
    currentQ?.trackUrl,
    currentQ?.mediaType,
  ]);

  const playTrack = (url: string, startSec = 0, reviewQId: number | null = null) => {
    if (!audioRef.current) return;
    const audio = audioRef.current;
    audio.src = url;
    audio.currentTime = startSec;
    setPlayingReviewQId(reviewQId);
    audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  };

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
    setPlayingReviewQId(null);
  };

  const handleAudioTimeUpdate = () => {
    if (!audioRef.current) return;
    const cur = audioRef.current.currentTime;
    setAudioCurrent(cur);
    if (phase === 'question' && currentQ?.timecodeEnd && cur >= currentQ.timecodeEnd) {
      stopAudio();
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!audioRef.current || !audioDuration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    audioRef.current.currentTime = ratio * audioDuration;
    setAudioCurrent(audioRef.current.currentTime);
  };

  const toggleVideo = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (currentQ?.timecodeEnd && v.currentTime >= currentQ.timecodeEnd) {
        v.currentTime = currentQ.timecodeStart ?? 0;
      }
      v.play().then(() => setVideoPlaying(true)).catch(() => setVideoPlaying(false));
    } else {
      v.pause();
      setVideoPlaying(false);
    }
  };

  const handleVideoTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const cur = v.currentTime;
    setVideoCurrent(cur);
    if (phase === 'question' && currentQ?.timecodeEnd && cur >= currentQ.timecodeEnd) {
      v.pause();
      setVideoPlaying(false);
    }
  };

  const handleVideoSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const v = videoRef.current;
    if (!v || !videoDuration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    v.currentTime = ratio * videoDuration;
    setVideoCurrent(v.currentTime);
  };

  const formatSec = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = Math.floor(s % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const syncTeams = async (updated: PlayerTeam[]) => {
    setTeams(updated);
    if (!sessionKey) return;
    try {
      await api.put(`/game-sessions/${sessionKey}/teams`, { teams: updated });
    } catch {
      // Фоновая синхронизация
    }
  };

  const handleAddTeam = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTeamName.trim();
    if (!trimmed) return;
    if (teams.some((t) => t.name.toLowerCase() === trimmed.toLowerCase())) {
      alert(`Команда «${trimmed}» уже добавлена!`);
      return;
    }
    syncTeams([...teams, { id: String(Date.now()), name: trimmed, score: 0 }]);
    setNewTeamName('');
  };

  const handleRemoveTeam = (teamId: string) => {
    syncTeams(teams.filter((t) => t.id !== teamId));
  };

  const changeScore = (teamId: string, delta: number) => {
    syncTeams(
      teams.map((t) => (t.id === teamId ? { ...t, score: Math.max(0, t.score + delta) } : t))
    );
  };

  const handleNextStep = () => {
    if (!currentRound) return;
    if (questionIdx + 1 < currentRound.questions.length) {
      setQuestionIdx((i) => i + 1);
    } else {
      setRevealedIds({});
      setPhase('round_review');
    }
  };

  const handleNextRound = () => {
    if (roundIdx + 1 < rounds.length) {
      setRoundIdx((r) => r + 1);
      setQuestionIdx(0);
      setPhase('question');
    } else {
      setPhase('finished');
    }
  };
  if (loading) {
    return <div className="game-screen h-screen flex items-center justify-center text-2xl">Загрузка игры...</div>;
  }

  const sortedTeams = [...teams].sort((a, b) => b.score - a.score);
  const progressPct = audioDuration > 0 ? Math.min(100, (audioCurrent / audioDuration) * 100) : 0;

  return (
    <div
      className="game-screen h-screen overflow-hidden flex flex-col justify-between p-4 md:p-6 relative select-none bg-cover bg-center"
      style={
        quizConfig.bg_image
          ? { backgroundImage: `linear-gradient(rgba(10, 14, 30, 0.72), rgba(10, 14, 30, 0.82)), url(${quizConfig.bg_image})` }
          : undefined
      }
    >
      <BackgroundEffects effect={quizConfig.bg_effect || 'none'} />

      <audio
        ref={audioRef}
        onTimeUpdate={handleAudioTimeUpdate}
        onLoadedMetadata={() => setAudioDuration(audioRef.current?.duration || 0)}
        onEnded={() => {
          setIsPlaying(false);
          setPlayingReviewQId(null);
        }}
      />
      <audio ref={fanfareRef} />
      <audio ref={bgAudioRef} loop />


      {timeUpOverlay && phase === 'question' && (
        <div
          onClick={() => setTimeUpOverlay(false)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center text-center p-6 cursor-pointer"
        >
          <div className="text-6xl md:text-8xl font-extrabold text-red-500 tracking-wider animate-bounce">
            ВРЕМЯ ВЫШЛО!
          </div>
          <p className="text-white/70 text-xl mt-4">Нажмите в любое место экрана, чтобы продолжить</p>
        </div>
      )}

      {/* Фиксированная шапка */}
      <header className="relative z-10 shrink-0 flex items-center justify-between border-b border-white/15 pb-3">
        <div>
          <span className="text-xs uppercase tracking-widest text-blue-300">
            {quizType === 'movie' ? 'Киноквиз' : 'Музыкальный квиз'}
          </span>
          <h1 className="text-xl md:text-2xl font-bold leading-tight">{quizName}</h1>
        </div>
        <div className="flex items-center gap-3">
          {currentRound && phase !== 'lobby' && phase !== 'finished' && (
            <span className="px-4 py-1 rounded-full bg-white/10 text-sm font-semibold">
              Раунд {currentRound.roundNumber} / {rounds.length}
              {phase === 'question' && ` • Вопрос ${questionIdx + 1} / ${currentRound.questions.length}`}
            </span>
          )}
		    {quizConfig.bg_music && (
            <div className="flex items-center gap-2 bg-white/10 px-2.5 py-1 rounded-lg border border-white/15">
              <button
                type="button"
                onClick={() => setBgMusicEnabled((prev) => !prev)}
                className="text-xs font-semibold hover:text-blue-200"
                title={quizConfig.bg_music_title || 'Фоновая музыка'}
              >
                {bgMusicEnabled ? '🎶 Фон: ВКЛ' : '🔇 Фон: ВЫКЛ'}
              </button>
              {bgMusicEnabled && (
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={bgMusicVolume}
                  onChange={(e) => setBgMusicVolume(Number(e.target.value))}
                  className="w-16 accent-blue-400 cursor-pointer"
                  title="Громкость фоновой музыки"
                />
              )}
            </div>
          )}
          <Link to={previewTrackId ? `/admin/music/${previewTrackId}` : previewMovieId ? `/admin/movies/${previewMovieId}` : '/admin/quiz'}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm"
          >
            {isPreviewMode ? '← К редактированию' : 'В админку'}
          </Link>
		  
        </div>
      </header>

      {/* Центральная рабочая зона */}
      <main className="relative z-10 flex-1 min-h-0 flex items-center justify-center py-3">
        {phase === 'lobby' && (
          <div className="game-card w-full max-w-3xl h-full max-h-[640px] flex flex-col justify-between p-6 text-center">
            <div>
              <h2 className="game-title">Регистрация команд</h2>
              <form onSubmit={handleAddTeam} className="flex max-w-md mx-auto gap-2 mt-4">
                <input
                  type="text"
                  className="flex-1 px-4 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/40 focus:outline-none"
                  placeholder="Название команды или имя..."
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                />
                <button type="submit" className="btn-primary">Добавить</button>
              </form>
            </div>

            <div className="flex-1 overflow-y-auto py-3 flex flex-wrap content-center justify-center gap-2">
              {teams.length === 0 ? (
                <span className="text-white/40 text-sm">Пока не добавлено ни одной команды</span>
              ) : (
                teams.map((t) => (
                  <span
                    key={t.id}
                    className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-blue-500/25 border border-blue-400/40 font-semibold"
                  >
                    <span>{t.name}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTeam(t.id)}
                      className="text-red-300 hover:text-red-100 font-bold leading-none ml-1"
                    >
                      ✕
                    </button>
                  </span>
                ))
              )}
            </div>

            <div className="space-y-4">
              <div className="max-w-xs mx-auto">
                <label className="block text-xs text-white/70 mb-1">Время на вопрос (сек)</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  className="w-full px-3 py-1.5 rounded-lg bg-white/10 border border-white/20 text-center text-white font-bold"
                  value={questionDuration}
                  onChange={(e) => setQuestionDuration(Number(e.target.value) || 30)}
                />
              </div>
              <button
                onClick={() => setPhase('question')}
                disabled={rounds.length === 0 || !rounds[0]?.questions?.length}
                className="btn-success btn-lg text-lg px-10 py-3"
              >
                Начать Раунд 1 →
              </button>
            </div>
          </div>
        )}
        {phase === 'question' && currentRound && currentQ && (
          <div className="game-card w-full max-w-5xl h-full flex flex-col justify-between p-5 md:p-7 text-center">
            <div className="shrink-0 flex items-center justify-between">
              <span className="text-sm uppercase tracking-wider text-pink-300 font-semibold">
                Раунд {currentRound.roundNumber}: {currentRound.roundName} — Вопрос #{currentQ.questionNumber}
              </span>
              <div className="flex items-center gap-2 bg-black/40 px-4 py-1.5 rounded-xl border border-white/15">
                <span className={`text-2xl md:text-3xl font-mono font-bold ${timer <= 5 ? 'text-red-400 animate-pulse' : 'text-amber-300'}`}>
                  {timer}с
                </span>
                <button
                  onClick={() => {
                    if (timerRunning) {
                      setTimerRunning(false);
                    } else {
                      timerAnchorRef.current = { startedAt: Date.now(), remaining: timer };
                      setTimerRunning(true);
                    }
                  }}
                  className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-xs"
                >
                  {timerRunning ? 'Пауза' : 'Пуск'}
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 overflow-y-auto py-2">
              <div className="text-2xl md:text-4xl font-bold leading-snug text-shadow-lg max-w-4xl">
                {currentQ.questionText}
              </div>

              {currentQ.answerOptions && currentQ.answerOptions.length > 0 && (
                <div className="w-full max-w-4xl space-y-2 pt-1">
                  <div className="text-xs uppercase tracking-wider text-blue-300 font-semibold">
                    {currentQ.answerType === 'multiple_choice'
                      ? 'Выберите несколько правильных вариантов'
                      : 'Выберите один правильный вариант'}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-left">
                    {currentQ.answerOptions.map((opt) => (
                      <div
                        key={opt.label}
                        className="flex items-center gap-3 px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-lg md:text-xl font-medium"
                      >
                        <span className="w-8 h-8 rounded-lg bg-blue-500/40 border border-blue-400/50 flex items-center justify-center font-bold text-base shrink-0">
                          {opt.label}
                        </span>
                        <span>{opt.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {currentQ.mediaPath && currentQ.mediaType === 'image' && (
                <img
                  src={currentQ.mediaPath}
                  alt="Кадр"
                  className="max-h-[38vh] rounded-xl border border-white/20 shadow-xl bg-black/40 object-contain"
                />
              )}

              {currentQ.mediaPath && currentQ.mediaType === 'video' && (
                <div className="w-full max-w-2xl bg-black/40 p-2.5 rounded-2xl border border-white/15 space-y-2">
                  <video
                    ref={videoRef}
                    src={currentQ.mediaPath}
                    muted={videoMuted}
                    onClick={toggleVideo}
                    onPlay={() => setVideoPlaying(true)}
                    onPause={() => setVideoPlaying(false)}
                    onEnded={() => setVideoPlaying(false)}
                    onTimeUpdate={handleVideoTimeUpdate}
                    onLoadedMetadata={() => setVideoDuration(videoRef.current?.duration || 0)}
                    className="w-full max-h-[36vh] rounded-xl bg-black cursor-pointer object-contain"
                  />
                  <div className="flex items-center gap-3 px-1">
                    <button
                      type="button"
                      onClick={toggleVideo}
                      className={`px-3 py-1 rounded-lg font-bold text-xs shrink-0 ${
                        videoPlaying ? 'bg-red-600' : 'bg-blue-600'
                      }`}
                    >
                      {videoPlaying ? '⏸ Пауза' : '▶ Пуск'}
                    </button>
                    <div
                      onClick={handleVideoSeek}
                      className="flex-1 h-2 bg-white/15 rounded-full overflow-hidden cursor-pointer"
                    >
                      <div
                        className="h-full bg-gradient-to-r from-blue-400 to-pink-500"
                        style={{
                          width: `${videoDuration > 0 ? Math.min(100, (videoCurrent / videoDuration) * 100) : 0}%`,
                        }}
                      />
                    </div>
                    <span className="text-xs font-mono text-white/70 shrink-0">
                      {formatSec(videoCurrent)} / {formatSec(videoDuration)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setVideoMuted(!videoMuted)}
                      className="px-2 py-1 rounded-lg bg-white/10 text-xs shrink-0"
                    >
                      {videoMuted ? '🔇' : '🔊'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 space-y-3 pt-2">
              {currentQ.trackUrl && (
                <div className="max-w-xl mx-auto bg-black/30 p-3 rounded-2xl border border-white/15">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        isPlaying
                          ? stopAudio()
                          : playTrack(currentQ.trackUrl!, currentQ.timecodeStart ?? 0)
                      }
                      className={
                        isPlaying
                          ? 'px-4 py-1.5 rounded-xl font-bold text-sm shrink-0 bg-red-600 hover:bg-red-700'
                          : 'px-4 py-1.5 rounded-xl font-bold text-sm shrink-0 bg-blue-600 hover:bg-blue-700'
                      }
                    >
                      {isPlaying ? '⏹ Стоп' : '▶ Играть'}
                    </button>
                    <div
                      onClick={handleSeek}
                      className="flex-1 h-2.5 bg-white/15 rounded-full overflow-hidden cursor-pointer"
                    >
                      <div
                        className="h-full bg-gradient-to-r from-blue-400 to-pink-500"
                        style={{ width: progressPct + '%' }}
                      />
                    </div>
                    <span className="text-xs font-mono text-white/70 shrink-0">
                      {formatSec(audioCurrent)} / {formatSec(audioDuration)}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <button onClick={handleNextStep} className="btn-primary btn-lg px-8">
                  {questionIdx + 1 < currentRound.questions.length
                    ? 'Следующий вопрос →'
                    : 'Завершить раунд и проверить ответы →'}
                </button>
              </div>
            </div>
          </div>
        )}
        {phase === 'round_review' && currentRound && (
          <div className="w-full max-w-6xl h-full flex flex-col gap-4">
            <div className="shrink-0 text-center">
              <h2 className="text-2xl md:text-3xl font-bold text-amber-300">
                Проверка ответов — Раунд {currentRound.roundNumber} ({currentRound.roundName})
              </h2>
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 overflow-y-auto pr-1 space-y-2.5">
                {currentRound.questions.map((q) => {
                  const isRevealed = Boolean(revealedIds[q.id]);
                  const isThisPlaying = playingReviewQId === q.id && isPlaying;
                  const metaLabel =
                    q.questionType === 'movie'
                      ? `«${q.title}»${q.director ? `, реж. ${q.director}` : ''}${q.releaseYear ? ` (${q.releaseYear})` : ''}`
                      : `${q.artist} — «${q.title}»`;

                  return (
                    <div
                      key={q.id}
                      onClick={() => setRevealedIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                      className="game-card p-3.5 cursor-pointer hover:border-white/40 transition flex items-center justify-between gap-4"
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs text-white/60">
                          #{q.questionNumber}. {q.questionText}
                        </div>
                        {isRevealed ? (
                          <div className="space-y-1.5">
                            <div className="text-lg font-bold text-green-400">
                              {q.answerText}{' '}
                              <span className="text-xs font-normal text-white/70">
                                ({metaLabel})
                              </span>
                            </div>
                            {q.answerOptions && q.answerOptions.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {q.answerOptions.map((opt) => (
                                  <span
                                    key={opt.label}
                                    className={
                                      opt.is_correct
                                        ? 'px-2.5 py-0.5 rounded bg-green-500/30 border border-green-400 text-green-200 text-xs font-bold'
                                        : 'px-2.5 py-0.5 rounded bg-white/5 border border-white/10 text-white/40 text-xs'
                                    }
                                  >
                                    {opt.label}) {opt.text}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-sm font-semibold text-blue-300">
                            [ Нажмите, чтобы показать ответ ]
                          </div>
                        )}
                      </div>

                      {q.trackUrl && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isThisPlaying) stopAudio();
                            else playTrack(q.trackUrl!, q.timecodeStart ?? 0, q.id);
                          }}
                          className={
                            isThisPlaying
                              ? 'px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 bg-red-600'
                              : 'px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 bg-white/15 hover:bg-white/25'
                          }
                        >
                          {isThisPlaying ? '⏹ Стоп' : '🎵 Трек'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="game-card p-4 flex flex-col justify-between min-h-0">
                <h3 className="text-base font-bold border-b border-white/15 pb-2 shrink-0">
                  Подсчёт баллов команд
                </h3>
                <div className="flex-1 overflow-y-auto py-2 space-y-2">
                  {teams.length === 0 ? (
                    <p className="text-sm text-white/60">Команды не добавлены</p>
                  ) : (
                    teams.map((t) => (
                      <div key={t.id} className="flex items-center justify-between bg-white/5 p-2.5 rounded-xl">
                        <span className="font-semibold text-sm truncate pr-2">{t.name}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => changeScore(t.id, -1)}
                            className="w-7 h-7 rounded-lg bg-red-500/30 hover:bg-red-500/50 font-bold"
                          >
                            -
                          </button>
                          <span className="w-7 text-center font-bold">{t.score}</span>
                          <button
                            onClick={() => changeScore(t.id, 1)}
                            className="w-7 h-7 rounded-lg bg-green-500/30 hover:bg-green-500/50 font-bold"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <button onClick={handleNextRound} className="btn-primary w-full py-2.5 shrink-0">
                  {roundIdx + 1 < rounds.length
                    ? 'Перейти к следующему раунду →'
                    : 'Подвести итоги игры 🏆'}
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === 'finished' && (
          <div className="game-card w-full max-w-4xl h-full max-h-[680px] flex flex-col justify-between p-6 text-center">
            <h2 className="game-title shrink-0">🏆 Итоги игры 🏆</h2>

            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-6 items-center py-3 overflow-y-auto">
              {quizConfig.victory_media && (
                <div className="flex items-center justify-center">
                  {quizConfig.victory_media_type === 'video' ? (
                    <video
                      src={quizConfig.victory_media}
                      autoPlay
                      loop
                      muted
                      className="max-h-72 rounded-2xl border border-amber-400/40 shadow-2xl object-contain"
                    />
                  ) : (
                    <img
                      src={quizConfig.victory_media}
                      alt="Победа"
                      className="max-h-72 rounded-2xl border border-amber-400/40 shadow-2xl object-contain"
                    />
                  )}
                </div>
              )}

              <div className={quizConfig.victory_media ? 'space-y-2.5 overflow-y-auto max-h-full' : 'space-y-2.5 overflow-y-auto max-h-full md:col-span-2 max-w-xl mx-auto w-full'}>
                {sortedTeams.length === 0 ? (
                  <p className="text-white/70">Игра завершена!</p>
                ) : (
                  sortedTeams.map((t, idx) => (
                    <div
                      key={t.id}
                      className={
                        idx === 0
                          ? 'p-3.5 rounded-2xl flex justify-between items-center border bg-amber-500/25 border-amber-400 text-amber-200 text-xl font-extrabold shadow-lg'
                          : 'p-3.5 rounded-2xl flex justify-between items-center border bg-white/10 border-white/15 text-base font-semibold'
                      }
                    >
                      <span>{idx === 0 ? '👑 ' : '#' + (idx + 1) + ' '}{t.name}</span>
                      <span>{t.score} б.</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="shrink-0 pt-2">
              <Link to="/admin/quiz" className="btn-primary px-8 py-2.5 inline-block">
                Вернуться в админ-панель
              </Link>
            </div>
          </div>
        )}
      </main>

      <footer className="relative z-10 shrink-0 h-10 flex items-center justify-center border-t border-white/10 pt-2">
        {teams.length > 0 && phase === 'question' ? (
          <div className="flex flex-wrap justify-center gap-3 overflow-hidden">
            {sortedTeams.map((t) => (
              <div
                key={t.id}
                className="px-3 py-1 rounded-lg bg-white/5 border border-white/10 text-xs text-white/80"
              >
                {t.name}: <span className="font-bold text-white">{t.score}</span>
              </div>
            ))}
          </div>
        ) : (
          <span className="text-xs text-white/30">МузКиноИгры</span>
        )}
      </footer>
    </div>
  );
}
