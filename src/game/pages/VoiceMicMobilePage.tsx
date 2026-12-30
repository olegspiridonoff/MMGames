/**
 * VoiceMicMobilePage — смартфон как Live-микрофон по WebRTC + суфлёр (/game/voice/:sessionKey/mic).
 */

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import {
  VoiceSession,
  VoiceGameState,
  WebRtcIceCandidatePayload,
} from '../../shared/types/voice';
import { parseEnhancedLrc } from '../../shared/utils/lrcParser';
import { getKaraokeCountdown } from '../../shared/utils/karaokeCountdown';

interface PublicVoicePayload {
  game_session: {
    session_key: string;
    state: VoiceGameState;
    status: string;
  };
  voice_session: VoiceSession;
}

export default function VoiceMicMobilePage() {

  const { sessionKey = '' } = useParams<{ sessionKey: string }>();

  const [data, setData] = useState<PublicVoicePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Состояние микрофона и WebRTC
  const [micActive, setMicActive] = useState(false);
  const [connState, setConnState] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [currentPlaySec, setCurrentPlaySec] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const connectionIdRef = useRef<string>('');
  const answerAppliedRef = useRef<boolean>(false);
  const appliedHostCandidatesRef = useRef<number>(0);
  const volumeFillRef = useRef<HTMLDivElement | null>(null);
  const volumeTextRef = useRef<HTMLSpanElement | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const teleprompterRef = useRef<HTMLElement | null>(null);
  const lineRefs = useRef<(HTMLParagraphElement | null)[]>([]);

  /** Пишёт уровень сигнала прямо в DOM, чтобы 60 fps метр не ре-рендерил суфлёр. */
  const setVolumeMeter = (level: number) => {
    const value = Math.max(0, Math.min(100, level));
    if (volumeFillRef.current) volumeFillRef.current.style.width = `${value}%`;
    if (volumeTextRef.current) volumeTextRef.current.textContent = `${value}%`;
  };


  const wakeLockRef = useRef<{ released?: boolean; release: () => Promise<void>; addEventListener: (type: string, cb: () => void) => void } | null>(null);
  const [wakeLockHint, setWakeLockHint] = useState<string>('');

  const enableScreenStayAwake = useCallback(async () => {
    try {
      if (!('wakeLock' in navigator)) {
        setWakeLockHint('Браузер не поддерживает WakeLock');
        setWakeLockActive(false);
        return;
      }
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        setWakeLockActive(true);
        return;
      }
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      setWakeLockHint('');

      sentinel.addEventListener('release', () => {
        setWakeLockActive(false);
      });
    } catch (err: unknown) {
      setWakeLockActive(false);
      setWakeLockHint(err instanceof Error ? err.message : 'Отклонено системой');
    }
  }, []);


  const fetchGameData = useCallback(async (signal?: AbortSignal) => {
    if (!sessionKey) return;
    try {
      const res = await fetch(`/api/v1/game/voice/${encodeURIComponent(sessionKey)}`, { signal });
      const json = await res.json();
      if (signal?.aborted) return;
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Игровая сессия не найдена');
      }
      setData(json.data);
    } catch (e: unknown) {
      if (signal?.aborted || (e instanceof DOMException && e.name === 'AbortError')) return;
      setError(e instanceof Error ? e.message : 'Ошибка подключения');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [sessionKey]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const poll = () => {
      if (cancelled) return;
      void fetchGameData(controller.signal);
    };
    poll();
    const timer = window.setInterval(poll, 1500);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [fetchGameData]);

  // Синхронизация таймера песни для подсветки строк суфлёра
  useEffect(() => {
    const st = data?.game_session.state;
    if (!st || !st.is_playing || !st.playback_started_at) {
      setCurrentPlaySec(st?.playback_position_sec || 0);
      return;
    }
    const startedAt = st.playback_started_at;
    const basePos = st.playback_position_sec || 0;
    const tick = window.setInterval(() => {
      setCurrentPlaySec(Math.max(0, basePos + (Date.now() - startedAt) / 1000));
    }, 80);

    return () => window.clearInterval(tick);
    // Примитивные зависимости: поллинг каждые 1.5 с не пересоздаёт таймер и не дёргает суфлёр
  }, [
    data?.game_session.state?.is_playing,
    data?.game_session.state?.playback_started_at,
    data?.game_session.state?.playback_position_sec,
  ]);


  const sendSignal = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!sessionKey) return;
      await fetch(`/api/v1/game/voice/${encodeURIComponent(sessionKey)}/mic-signal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'mic',
          connection_id: connectionIdRef.current,
          ...payload,
        }),
      });
    },
    [sessionKey]
  );

  // Применяем Answer и ICE-кандидатов от проектора, когда они появляются в state
  useEffect(() => {
    const signal = data?.game_session.state?.mic_signal;
    const pc = pcRef.current;
    if (!signal || !pc || signal.connection_id !== connectionIdRef.current) return;

    if (signal.answer && !answerAppliedRef.current) {
      answerAppliedRef.current = true;
      pc.setRemoteDescription(new RTCSessionDescription(signal.answer))
        .then(() => setConnState('connected'))
        .catch(() => setConnState('error'));
    }

    const hostCandidates = signal.host_candidates || [];
    if (hostCandidates.length > appliedHostCandidatesRef.current && pc.remoteDescription) {
      for (let i = appliedHostCandidatesRef.current; i < hostCandidates.length; i++) {
        const c = hostCandidates[i];
        pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      appliedHostCandidatesRef.current = hostCandidates.length;
    }
  }, [data?.game_session.state?.mic_signal]);

  const stopMic = useCallback(async () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setMicActive(false);
    setConnState('idle');
    setVolumeMeter(0);
    if (connectionIdRef.current) {
      await sendSignal({ action: 'status', mic_status: 'disconnected' }).catch(() => {});
    }
  }, [sendSignal]);

  useEffect(() => {
    return () => {
      stopMic();
    };
  }, [stopMic]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && (micActive || wakeLockActive)) {
        enableScreenStayAwake();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [micActive, wakeLockActive, enableScreenStayAwake]);

  // Отпускаем блокировку экрана только при размонтировании страницы
  useEffect(() => {
    return () => {
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        wakeLockRef.current.release().catch(() => {});
      }
    };
  }, []);


  const startMic = async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError(
        'Браузер заблокировал доступ к микрофону по небезопасному HTTP. Откройте страницу по HTTPS или используйте локальный микрофон на компьютере.'
      );
      return;
    }

    try {
      setConnState('connecting');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
          sampleRate: 48000,
        },
        video: false,
      });

      streamRef.current = stream;
      setMicActive(true);

      // Визуализатор громкости микрофона на смартфоне
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const buffer = new Uint8Array(analyser.frequencyBinCount);

      const updateMeter = () => {
        analyser.getByteTimeDomainData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i++) {
          const val = (buffer[i] - 128) / 128;
          sum += val * val;
        }
        const rms = Math.sqrt(sum / buffer.length);
        setVolumeMeter(Math.round(rms * 320));
        rafRef.current = requestAnimationFrame(updateMeter);
      };
      updateMeter();

      // Инициализируем WebRTC PeerConnection
      const connId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      connectionIdRef.current = connId;
      answerAppliedRef.current = false;
      appliedHostCandidatesRef.current = 0;

      const pc = new RTCPeerConnection({
        iceServers: [
			{ urls: "stun:stun.l.google.com:19302" },
			{ urls: "stun:stun1.l.google.com:19302" }
		],
      });
      pcRef.current = pc;

      stream.getAudioTracks().forEach((track) => pc.addTrack(track, stream));

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          const candPayload: WebRtcIceCandidatePayload = {
            candidate: ev.candidate.candidate,
            sdpMid: ev.candidate.sdpMid,
            sdpMLineIndex: ev.candidate.sdpMLineIndex,
          };
          sendSignal({ action: 'candidate', candidate: candPayload }).catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') setConnState('connected');
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          setConnState('error');
        }
      };

      const offer = await pc.createOffer();
      if (offer.sdp) {
        offer.sdp = offer.sdp.replace(
          'useinbandfec=1',
          'useinbandfec=1;minptime=10;ptime=10;stereo=0'
        );
      }
      await pc.setLocalDescription(offer);

      // Ждём завершения сбора локальных ICE-кандидатов (макс. 500 мс),
      // чтобы отправить полный SDP одним запросом без гонки кандидатов
      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === 'complete') {
          resolve();
          return;
        }
        const timeout = window.setTimeout(resolve, 500);
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') {
            window.clearTimeout(timeout);
            resolve();
          }
        };
      });

      const fullOffer = pc.localDescription || offer;
      const currentPerf = data?.voice_session.performances?.find(
        (p) => p.id === data.game_session.state?.current_performance_id
      );

      await sendSignal({
        action: 'offer',
        participant_label: currentPerf?.participant_name || 'Смартфон',
        offer: { type: fullOffer.type, sdp: fullOffer.sdp },
      });

    } catch (e: unknown) {
      setConnState('error');
      setError(e instanceof Error ? e.message : 'Не удалось включить микрофон');
    }
  };


  const currentPerf = useMemo(() => {
    if (!data) return null;
    const perfs = data.voice_session.performances || [];
    const curId = data.game_session.state?.current_performance_id;
    return perfs.find((p) => p.id === curId) || perfs[0] || null;
  }, [data]);

  const lyricsLines = useMemo(() => {
    const raw = currentPerf?.lyrics_text || currentPerf?.subtitle_content || '';
    return parseEnhancedLrc(raw);
  }, [currentPerf]);


  const activeLineIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lyricsLines.length; i++) {
      const t = lyricsLines[i].timeSec;
      if (t !== null && t <= currentPlaySec) {
        idx = i;
      }
    }
    return idx;
  }, [lyricsLines, currentPlaySec]);

  /** Обратный отсчёт 3-2-1 перед вступлением вокала — только во время воспроизведения. */
  const countdown = useMemo(
    () =>
      data?.game_session.state?.is_playing
        ? getKaraokeCountdown(lyricsLines, currentPlaySec)
        : null,
    [data?.game_session.state?.is_playing, lyricsLines, currentPlaySec]
  );

  useEffect(() => {
    const container = teleprompterRef.current;
    if (!container) return;

    if (activeLineIndex < 0) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const activeEl = lineRefs.current[activeLineIndex];
    if (activeEl) {
      const targetTop =
        activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    }
  }, [activeLineIndex, currentPerf?.id]);


  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
        Подключение Live-микрофона...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-purple-950 to-slate-950 text-white flex flex-col">
      {/* Шапка */}
      <header className="px-4 py-3 bg-black/40 border-b border-white/10 flex items-center justify-between">
        <div>
          <div className="text-xs text-purple-300 font-semibold">
            {data?.voice_session.name || 'Шоу Голос'}
          </div>
          <div className="text-sm font-bold">
            {currentPerf ? currentPerf.participant_name : 'Ожидание выхода на сцену'}
          </div>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-xs font-bold ${
            connState === 'connected'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
              : connState === 'connecting'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                : 'bg-white/10 text-gray-300'
          }`}
        >
          {connState === 'connected'
            ? '● В ЭФИРЕ'
            : connState === 'connecting'
              ? 'Соединение...'
              : 'Микрофон выкл.'}
        </span>
		  <button
            type="button"
            onClick={enableScreenStayAwake}
            className={`px-2 py-1 rounded-full text-[11px] font-semibold border transition ${
              wakeLockActive
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                : 'bg-white/10 text-gray-300 border-white/15'
            }`}
            title={wakeLockHint || 'Удерживать экран включённым'}
          >
            {wakeLockActive ? '☀️ Экран вкл.' : wakeLockHint ? `⚠️ ${wakeLockHint}` : '🌙 Не гасить'}
          </button>

      </header>

      {/* Панель управления микрофоном */}
      <div className="p-4 bg-slate-900/80 border-b border-white/10 space-y-3">
        {error && (
          <div className="p-3 rounded-xl bg-red-500/20 border border-red-400/40 text-red-200 text-xs">
            {error}
          </div>
        )}

        <div className="flex items-center gap-3">
          {!micActive ? (
            <button
              type="button"
              onClick={startMic}
              className="flex-1 py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-base shadow-lg shadow-rose-600/30 transition"
            >
              🎙️ Включить Live-микрофон
            </button>
          ) : (
            <button
              type="button"
              onClick={stopMic}
              className="flex-1 py-3.5 rounded-2xl bg-slate-700 hover:bg-slate-600 text-white font-bold text-base transition"
            >
              ⏹️ Выключить микрофон
            </button>
          )}
        </div>

        {/* Индикатор уровня сигнала */}
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] text-gray-400">
            <span>Уровень сигнала</span>
            <span ref={volumeTextRef}>0%</span>
          </div>
          <div className="h-2.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              ref={volumeFillRef}
              className="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 transition-all duration-75"
              style={{ width: '0%' }}
            />
          </div>
        </div>
      </div>

      {/* Суфлёр с текстом песни */}
      <main ref={teleprompterRef} className="relative flex-1 p-4 overflow-y-auto">
        {countdown !== null && (
          <div className="sticky top-2 z-10 mb-3 flex justify-center pointer-events-none">
            <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-black/75 border border-amber-400/60 backdrop-blur-md shadow-[0_0_24px_rgba(251,191,36,0.5)]">
              <span className="px-4 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-black text-4xl tabular-nums leading-none animate-pulse">
                {countdown.count}
              </span>
              <div>
                <div className="text-[11px] uppercase tracking-[0.2em] font-bold text-amber-200">
                  Приготовьтесь...
                </div>
                <div className="mt-0.5 text-sm text-white/85 font-semibold max-w-[240px]">
                  {lyricsLines[countdown.targetLineIndex]?.text}
                </div>
                <div className="mt-1.5 h-1.5 w-28 bg-white/15 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 rounded-full"
                    style={{ width: `${Math.round(countdown.progress * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {currentPerf?.track && (
          <div className="text-center mb-4">
            <div className="text-xs uppercase tracking-wider text-purple-300">Сейчас поём</div>
            <div className="text-lg font-bold">
              {currentPerf.track.artist} — {currentPerf.track.title}
            </div>
          </div>
        )}

        {lyricsLines.length === 0 ? (
          <div className="h-48 flex items-center justify-center text-center text-gray-400 text-sm px-6">
            Текст песни для этой композиции не загружен — пойте по памяти или смотрите на экран!
          </div>
        ) : (
          <div className="max-w-md mx-auto space-y-3 py-4 pb-28 text-center">
            {lyricsLines.map((line, idx) => {
              const isCurrent = idx === activeLineIndex;
              const isPast = activeLineIndex >= 0 && idx < activeLineIndex;
              const isTarget = countdown !== null && countdown.targetLineIndex === idx;
              const nextLineTime =
                idx + 1 < lyricsLines.length ? lyricsLines[idx + 1].timeSec : null;

              return (
                <p
                  key={idx}
                  ref={(el) => {
                    lineRefs.current[idx] = el;
                  }}
                  className={`transition-all duration-200 leading-relaxed ${
                    isCurrent
                      ? 'text-2xl font-extrabold scale-105'
                      : isTarget
                        ? 'text-xl font-extrabold text-amber-300 scale-[1.03]'
                        : isPast
                          ? 'text-base text-gray-500'
                          : 'text-lg text-white/85 font-medium'
                  }`}
                >
                  {isCurrent && line.words.length > 0 ? (
                    <span className="inline-flex flex-wrap justify-center gap-x-2">
                      {line.words.map((w, wIdx) => {
                        const nextWordTime =
                          wIdx + 1 < line.words.length
                            ? line.words[wIdx + 1].timeSec
                            : nextLineTime ?? w.timeSec + 1.5;
                        const isSung = currentPlaySec >= nextWordTime;
                        const isNow =
                          currentPlaySec >= w.timeSec && currentPlaySec < nextWordTime;
                        return (
                          <span
                            key={wIdx}
                            className={`transition-colors duration-75 ${
                              isNow
                                ? 'text-amber-300 underline decoration-amber-400 decoration-2 underline-offset-4'
                                : isSung
                                  ? 'text-amber-300'
                                  : 'text-white/45'
                            }`}
                          >
                            {w.text}
                          </span>
                        );
                      })}
                    </span>
                  ) : (
                    <span className={isCurrent ? 'text-amber-300' : undefined}>
                      {line.text}
                    </span>
                  )}
                </p>
              );
            })}
          </div>
        )}
      </main>

    </div>
  );
}

