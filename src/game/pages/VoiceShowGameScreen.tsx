/**
 * VoiceShowGameScreen — главный экран проектора и пульт ведущего «Шоу Голос» (/game/voice/:sessionKey).
 */

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../shared/utils/api';
import { encodeWav } from '../../shared/utils/wavEncoder';
import QrCodeBox from '../components/QrCodeBox';
import {
  VoiceSession,
  VoicePerformance,
  VoiceGameState,
  VoiceGamePhase,
  WebRtcIceCandidatePayload,
} from '../../shared/types/voice';
import { parseEnhancedLrc } from '../../shared/utils/lrcParser';
import { getKaraokeCountdown } from '../../shared/utils/karaokeCountdown';
import { buildVkEmbedUrl, parseVkVideoRef } from '../../shared/utils/vkVideo';

/**
 * Источник ролика для выступления фиксируется на момент старта/выбора: локальный клип
 * или встроенный плеер VK. Докачанный в фоне клип не подменяет VK во время игры.
 */
interface LockedVideoSource {
  perfId: number;
  useLocalClip: boolean;
  vkEmbedUrl: string | null;
}

interface PublicVoicePayload {
  game_session: {
    id: number;
    session_key: string;
    state: VoiceGameState;
    status: string;
  };
  voice_session: VoiceSession & { jury_pin?: string };
}

export default function VoiceShowGameScreen() {
  const { sessionKey = '' } = useParams<{ sessionKey: string }>();

  const [data, setData] = useState<PublicVoicePayload | null>(null);
  const [adminSessionDetail, setAdminSessionDetail] = useState<VoiceSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [phase, setPhase] = useState<VoiceGamePhase>('lobby');
  const [currentPerfId, setCurrentPerfId] = useState<number | null>(null);
  const [backingMode, setBackingMode] = useState<'minus' | 'full' | 'video'>('minus');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [micVolume, setMicVolume] = useState(1);
  const [micConnected, setMicConnected] = useState(false);
  const [micLabel, setMicLabel] = useState('');
  const [monitorInSpeakers, setMonitorInSpeakers] = useState(true);
  const [isRecordingVocal, setIsRecordingVocal] = useState(false);
  const [uploadingWav, setUploadingWav] = useState(false);
  const [backingVolume, setBackingVolume] = useState<number>(1);
  const [isBackingMuted, setIsBackingMuted] = useState<boolean>(false);
  const [isVideoFullscreen, setIsVideoFullscreen] = useState<boolean>(false);
  const [lockedVideoSource, setLockedVideoSource] = useState<LockedVideoSource | null>(null);

  const backingAudioRef = useRef<HTMLAudioElement | null>(null);
  const backingVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveMicAudioRef = useRef<HTMLAudioElement | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const handledOfferConnIdRef = useRef<string>('');
  const appliedMicCandidatesRef = useRef<number>(0);
  const activeVocalStreamRef = useRef<MediaStream | null>(null);
  const localMicStreamRef = useRef<MediaStream | null>(null);

  const liveAudioCtxRef = useRef<AudioContext | null>(null);
  const liveGainNodeRef = useRef<GainNode | null>(null);
  const micVolumeRef = useRef<number>(1);
  const monitorInSpeakersRef = useRef<boolean>(true);
  const isRecordingRef = useRef<boolean>(false);
  const recChunksRef = useRef<Float32Array[]>([]);
  const recSampleRateRef = useRef<number>(48000);
  const meterRafRef = useRef<number | null>(null);
  const micMeterRef = useRef<HTMLDivElement | null>(null);

  const fetchGameData = useCallback(async (signal?: AbortSignal) => {
    if (!sessionKey) return;
    try {
      const res = await fetch(`/api/v1/game/voice/${encodeURIComponent(sessionKey)}`, { signal });
      const json = await res.json();
      if (signal?.aborted) return;
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Игровая сессия не найдена');
      }
      const payload = json.data as PublicVoicePayload;
      setData(payload);

      if (loading) {
        const st = payload.game_session.state || {};
        const perfs = payload.voice_session.performances || [];
        setPhase(st.phase || 'lobby');
        setCurrentPerfId(st.current_performance_id || (perfs[0]?.id ?? null));

        const initialPerf = perfs.find((p) => p.id === st.current_performance_id) || perfs[0];
        const defaultMode =
          st.backing_mode ||
          (initialPerf?.track?.video_clip_path || initialPerf?.track?.vk_video_url
            ? 'video'
            : payload.voice_session.config?.backing_mode || 'minus');
        setBackingMode(defaultMode);

        api
          .get<VoiceSession>(`/voice-sessions/${payload.voice_session.id}`)
          .then((adm) => {
            if (adm.data) setAdminSessionDetail(adm.data);
          })
          .catch(() => {});
      }
      setError(null);
    } catch (e: unknown) {
      if (signal?.aborted || (e instanceof DOMException && e.name === 'AbortError')) return;
      setError(e instanceof Error ? e.message : 'Ошибка загрузки');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [sessionKey, loading]);
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const poll = () => {
      if (cancelled) return;
      void fetchGameData(controller.signal);
    };
    poll();
    const timer = window.setInterval(poll, 1000);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [fetchGameData]);

  useEffect(() => {
    const unlockAudio = () => {
      if (liveAudioCtxRef.current && liveAudioCtxRef.current.state === 'suspended') {
        liveAudioCtxRef.current.resume().catch(() => {});
      }
      if (liveMicAudioRef.current && liveMicAudioRef.current.srcObject && liveMicAudioRef.current.paused) {
        liveMicAudioRef.current.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlockAudio);
    return () => window.removeEventListener('pointerdown', unlockAudio);
  }, []);

  const resetAudioGraph = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (liveAudioCtxRef.current) {
      liveAudioCtxRef.current.close().catch(() => {});
      liveAudioCtxRef.current = null;
    }
    liveGainNodeRef.current = null;
    if (micMeterRef.current) micMeterRef.current.style.width = '0%';
  }, []);

  /** Единая разборка аудио-графа: метр, AudioContext, треки микрофона и PeerConnection. */
  const cleanupAudioGraph = useCallback(() => {
    resetAudioGraph();
    localMicStreamRef.current?.getTracks().forEach((t) => t.stop());
    localMicStreamRef.current = null;
    activeVocalStreamRef.current?.getTracks().forEach((t) => t.stop());
    activeVocalStreamRef.current = null;
    if (liveMicAudioRef.current) liveMicAudioRef.current.srcObject = null;
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setMicConnected(false);
  }, [resetAudioGraph]);

  useEffect(() => () => cleanupAudioGraph(), [cleanupAudioGraph]);

  const attachVocalStreamToAudioGraph = useCallback(
    (stream: MediaStream, routeToSpeakers: boolean) => {
      resetAudioGraph();

      if (liveMicAudioRef.current) {
        liveMicAudioRef.current.srcObject = stream;
        liveMicAudioRef.current.muted = false;
        liveMicAudioRef.current.volume = 0;
        liveMicAudioRef.current.play().catch(() => {});
      }

      const ctx = new AudioContext({ latencyHint: 'interactive' });
      liveAudioCtxRef.current = ctx;
      recSampleRateRef.current = ctx.sampleRate;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const src = ctx.createMediaStreamSource(stream);

      const speakerGain = ctx.createGain();
      speakerGain.gain.value = routeToSpeakers ? micVolumeRef.current : 0;
      liveGainNodeRef.current = speakerGain;
      src.connect(speakerGain);
      speakerGain.connect(ctx.destination);

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        const level = Math.min(100, Math.round(Math.sqrt(sum / buf.length) * 320));
        if (micMeterRef.current) micMeterRef.current.style.width = `${level}%`;
        meterRafRef.current = requestAnimationFrame(tick);
      };
      tick();

      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const silentRecGain = ctx.createGain();
      silentRecGain.gain.value = 0;

      processor.onaudioprocess = (e) => {
        if (!isRecordingRef.current) return;
        const input = e.inputBuffer.getChannelData(0);
        recChunksRef.current.push(new Float32Array(input));
      };

      src.connect(processor);
      processor.connect(silentRecGain);
      silentRecGain.connect(ctx.destination);
    },
    [resetAudioGraph]
  );
  useEffect(() => {
    const signal = data?.game_session.state?.mic_signal;
    if (!signal || !signal.offer || !signal.connection_id) return;

    if (signal.mic_status === 'disconnected') {
      cleanupAudioGraph();
      return;
    }

    if (handledOfferConnIdRef.current !== signal.connection_id) {
      handledOfferConnIdRef.current = signal.connection_id;
      appliedMicCandidatesRef.current = 0;
      setMicLabel(signal.participant_label || 'Смартфон');

      if (pcRef.current) {
        pcRef.current.close();
      }

      const stunHost = ['stun', 'l', 'google', 'com'].join('.');
      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: `stun:${stunHost}:19302` },
          { urls: `stun:stun1.${stunHost.slice(5)}:19302` },
        ],
      });
      pcRef.current = pc;

      pc.ontrack = (ev) => {
        const receiver = ev.receiver as RTCRtpReceiver & {
          playoutDelayHint?: number;
          jitterBufferTarget?: number | null;
        };
        if (receiver) {
          if ('jitterBufferTarget' in receiver) {
            receiver.jitterBufferTarget = 0;
          }
          if ('playoutDelayHint' in receiver) {
            receiver.playoutDelayHint = 0;
          }
        }

        const remoteStream = ev.streams[0] || new MediaStream([ev.track]);
        activeVocalStreamRef.current = remoteStream;
        setMicConnected(true);
        attachVocalStreamToAudioGraph(remoteStream, true);
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          const cand: WebRtcIceCandidatePayload = {
            candidate: ev.candidate.candidate,
            sdpMid: ev.candidate.sdpMid,
            sdpMLineIndex: ev.candidate.sdpMLineIndex,
          };
          fetch(`/api/v1/game/voice/${encodeURIComponent(sessionKey)}/mic-signal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              role: 'host',
              action: 'candidate',
              connection_id: signal.connection_id,
              candidate: cand,
            }),
          }).catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') setMicConnected(true);
        if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
          setMicConnected(false);
        }
      };

      pc.setRemoteDescription(new RTCSessionDescription(signal.offer))
        .then(() => pc.createAnswer())
        .then((answer) =>
          pc.setLocalDescription(answer).then(() =>
            fetch(`/api/v1/game/voice/${encodeURIComponent(sessionKey)}/mic-signal`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                role: 'host',
                action: 'answer',
                connection_id: signal.connection_id,
                answer: { type: answer.type, sdp: answer.sdp },
              }),
            })
          )
        )
        .catch(() => {});
    }

    const pc = pcRef.current;
    const micCandidates = signal.mic_candidates || [];
    if (pc && pc.remoteDescription && micCandidates.length > appliedMicCandidatesRef.current) {
      for (let i = appliedMicCandidatesRef.current; i < micCandidates.length; i++) {
        pc.addIceCandidate(new RTCIceCandidate(micCandidates[i])).catch(() => {});
      }
      appliedMicCandidatesRef.current = micCandidates.length;
    }
  }, [
    data?.game_session.state?.mic_signal,
    sessionKey,
    attachVocalStreamToAudioGraph,
    cleanupAudioGraph,
  ]);
  useEffect(() => {
    micVolumeRef.current = micVolume;
    monitorInSpeakersRef.current = monitorInSpeakers;
    if (liveGainNodeRef.current) {
      liveGainNodeRef.current.gain.value = monitorInSpeakers ? micVolume : 0;
    }
  }, [micVolume, monitorInSpeakers]);

  const enableLocalPcMic = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      localMicStreamRef.current = stream;
      activeVocalStreamRef.current = stream;
      setMicConnected(true);
      setMicLabel('Микрофон ПК');
      attachVocalStreamToAudioGraph(stream, monitorInSpeakersRef.current);
    } catch {
      alert('Не удалось получить доступ к локальному микрофону ПК');
    }
  };

  const startVocalWavRecording = () => {
    if (!activeVocalStreamRef.current) return;
    if (liveAudioCtxRef.current && liveAudioCtxRef.current.state === 'suspended') {
      liveAudioCtxRef.current.resume().catch(() => {});
    }
    recChunksRef.current = [];
    isRecordingRef.current = true;
    setIsRecordingVocal(true);
  };

  const stopAndUploadVocalWav = async (perfId: number) => {
    isRecordingRef.current = false;
    setIsRecordingVocal(false);

    const chunks = recChunksRef.current;
    recChunksRef.current = [];
    if (chunks.length === 0) return;

    const srcRate = recSampleRateRef.current || 48000;
    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    if (totalLen < srcRate * 1.5) return;

    const targetRate = 22050;
    const ratio = srcRate / targetRate;
    const outLen = Math.floor(totalLen / ratio);
    const downsampled = new Float32Array(outLen);

    let chunkIdx = 0;
    let chunkOffset = 0;
    let globalPos = 0;

    for (let i = 0; i < outLen; i++) {
      const targetPos = Math.floor(i * ratio);
      while (chunkIdx < chunks.length && globalPos + chunks[chunkIdx].length <= targetPos) {
        globalPos += chunks[chunkIdx].length;
        chunkIdx++;
        chunkOffset = 0;
      }
      if (chunkIdx < chunks.length) {
        chunkOffset = targetPos - globalPos;
        downsampled[i] = chunks[chunkIdx][chunkOffset];
      }
    }

    const wavBlob = encodeWav(downsampled, targetRate, 1);
    const wavFile = new File([wavBlob], `vocal_${perfId}_${Date.now()}.wav`, {
      type: 'audio/wav',
    });

    try {
      setUploadingWav(true);
      const formData = new FormData();
      formData.append('file', wavFile);
      const res = await fetch(
        `/api/v1/game/voice/${encodeURIComponent(sessionKey)}/performances/${perfId}/upload-mic-audio`,
        { method: 'POST', body: formData }
      );
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(detail || `Загрузка вокала не выполнена (HTTP ${res.status})`);
      }
      await fetchGameData();
    } catch (e: unknown) {
      // Ошибка загрузки не роняет экран
      console.warn('Не удалось загрузить запись вокала:', e instanceof Error ? e.message : e);
    } finally {
      setUploadingWav(false);
    }
  };
  const syncStateToServer = useCallback(
    async (
      nextPhase: VoiceGamePhase,
      nextPerfId: number | null,
      playing: boolean,
      posSec: number,
      mode: 'minus' | 'full' | 'video'
    ) => {
      if (!sessionKey) return;
      const prevSignal = data?.game_session.state?.mic_signal ?? null;
      const nextState: VoiceGameState = {
        phase: nextPhase,
        current_performance_id: nextPerfId,
        is_playing: playing,
        playback_started_at: playing ? Date.now() : null,
        playback_position_sec: posSec,
        backing_mode: mode,
        mic_signal: prevSignal,
      };
      await fetch(`/api/v1/game/voice/${encodeURIComponent(sessionKey)}/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: nextState }),
      }).catch(() => {});
    },
    [sessionKey, data?.game_session.state?.mic_signal]
  );

  const stopPlayback = useCallback(() => {
    if (backingAudioRef.current) {
      backingAudioRef.current.pause();
    }
    if (backingVideoRef.current) {
      backingVideoRef.current.pause();
    }
    setIsPlaying(false);
  }, []);

  const performances = data?.voice_session.performances || [];
  const currentPerf = useMemo(
    () => performances.find((p) => p.id === currentPerfId) || performances[0] || null,
    [performances, currentPerfId]
  );

  const isClipWithMinus = Boolean(
    backingMode === 'video' &&
      currentPerf?.track?.video_clip_path &&
      currentPerf?.track?.minus_path
  );

  /** Фиксация действительна только для текущего выступления. */
  const lockedSource =
    currentPerf && lockedVideoSource && lockedVideoSource.perfId === currentPerf.id
      ? lockedVideoSource
      : null;
  const useLocalClip = lockedSource
    ? lockedSource.useLocalClip
    : Boolean(currentPerf?.track?.video_clip_path);
  const vkEmbedUrl = lockedSource?.vkEmbedUrl ?? null;
  const usingVkEmbed = !useLocalClip && Boolean(vkEmbedUrl);

  /** Фиксация источника на выборе/старте выступления; выход из фазы снимает фиксацию. */
  useEffect(() => {
    if (!currentPerf) {
      setLockedVideoSource(null);
      return;
    }
    if (phase !== 'performing' && phase !== 'ready_to_sing') {
      setLockedVideoSource(null);
      return;
    }
    if (lockedVideoSource?.perfId === currentPerf.id) return;

    const vkRef = currentPerf.track?.vk_video_url
      ? parseVkVideoRef(currentPerf.track.vk_video_url)
      : null;

    setLockedVideoSource({
      perfId: currentPerf.id,
      useLocalClip: Boolean(currentPerf.track?.video_clip_path),
      vkEmbedUrl: vkRef ? buildVkEmbedUrl(vkRef, { autoplay: true }) : null,
    });
  }, [phase, currentPerf, lockedVideoSource]);

  const handleStartPerformance = async () => {
    if (!currentPerfId) return;
    setPhase('performing');
    setCurrentSec(0);
    setIsPlaying(true);

    if (backingMode === 'video' && backingVideoRef.current) {
      backingVideoRef.current.currentTime = 0;
      backingVideoRef.current.play().catch(() => {});
      if (isClipWithMinus && backingAudioRef.current) {
        backingAudioRef.current.currentTime = 0;
        backingAudioRef.current.play().catch(() => {});
      }
    } else if (backingAudioRef.current) {
      backingAudioRef.current.currentTime = 0;
      backingAudioRef.current.play().catch(() => {});
    }

    startVocalWavRecording();
    await syncStateToServer('performing', currentPerfId, true, 0, backingMode);
  };

  const handleFinishPerformance = async () => {
    stopPlayback();
    setPhase('scoring');
    if (currentPerfId) {
      await syncStateToServer('scoring', currentPerfId, false, currentSec, backingMode);
      await stopAndUploadVocalWav(currentPerfId);
    }
  };

  const handleSelectParticipant = async (perf: VoicePerformance) => {
    stopPlayback();
    const nextMode: 'minus' | 'full' | 'video' =
      perf.track?.video_clip_path || perf.track?.vk_video_url
        ? 'video'
        : perf.track?.minus_path
          ? 'minus'
          : perf.track?.full_track_path
            ? 'full'
            : backingMode;

    setCurrentPerfId(perf.id);
    setBackingMode(nextMode);
    setCurrentSec(0);
    setPhase('ready_to_sing');
    await syncStateToServer('ready_to_sing', perf.id, false, 0, nextMode);
  };

  const changePhase = async (nextPhase: VoiceGamePhase) => {
    if (nextPhase !== 'performing') {
      stopPlayback();
    }
    setPhase(nextPhase);
    await syncStateToServer(nextPhase, currentPerfId, false, currentSec, backingMode);
  };
  useEffect(() => {
    if (!currentPerf?.track || isPlaying || usingVkEmbed) return;
    if (currentPerf.track.video_clip_path || currentPerf.track.vk_video_url) {
      setBackingMode('video');
    } else if (currentPerf.track.minus_path) {
      setBackingMode('minus');
    } else if (currentPerf.track.full_track_path) {
      setBackingMode('full');
    }
  }, [
    currentPerf?.id,
    currentPerf?.track?.video_clip_path,
    currentPerf?.track?.vk_video_url,
    isPlaying,
    usingVkEmbed,
  ]);

  useEffect(() => {
    if (!isPlaying) return;

    if (backingMode === 'video' && currentPerf?.track?.video_clip_path) {
      const vid = backingVideoRef.current;
      if (vid) {
        vid.currentTime = currentSec;
        vid.play().catch(() => {});
      }
      if (isClipWithMinus && backingAudioRef.current) {
        backingAudioRef.current.currentTime = currentSec;
        backingAudioRef.current.play().catch(() => {});
      } else if (backingAudioRef.current) {
        backingAudioRef.current.pause();
      }
    } else {
      if (backingVideoRef.current) {
        backingVideoRef.current.pause();
      }
      const aud = backingAudioRef.current;
      if (aud) {
        aud.currentTime = currentSec;
        aud.play().catch(() => {});
      }
    }
  }, [isPlaying, backingMode, currentPerf?.id, isClipWithMinus]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const media = backingMode === 'video' ? backingVideoRef.current : backingAudioRef.current;
      if (media && !media.paused) {
        setCurrentSec(media.currentTime);
        if (isClipWithMinus && backingAudioRef.current && !backingAudioRef.current.paused) {
          if (Math.abs(backingAudioRef.current.currentTime - media.currentTime) > 0.25) {
            backingAudioRef.current.currentTime = media.currentTime;
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, backingMode, isClipWithMinus]);

  /** Громкость фонограммы из кастомной панели: для клипа с минусом звук идёт через <audio>, иначе через <video>. */
  useEffect(() => {
    const effectiveVol = isBackingMuted ? 0 : backingVolume;
    if (isClipWithMinus) {
      if (backingVideoRef.current) backingVideoRef.current.muted = true;
      if (backingAudioRef.current) {
        backingAudioRef.current.muted = isBackingMuted;
        backingAudioRef.current.volume = effectiveVol;
      }
    } else if (backingVideoRef.current) {
      backingVideoRef.current.muted = isBackingMuted;
      backingVideoRef.current.volume = effectiveVol;
    }
  }, [backingVolume, isBackingMuted, isClipWithMinus, backingMode, currentPerf?.id]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsVideoFullscreen(document.fullscreenElement === videoContainerRef.current);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  /** Пауза/продолжение фонограммы с синхронизацией позиции на суфлёр смартфона. */
  const handleTogglePlayPause = async () => {
    // Встроенный плеер VK (cross-origin iframe) не управляется из backingVideoRef —
    // пауза handled пользователем в самом плеере, позиция не читается.
    if (usingVkEmbed) return;

    if (isPlaying) {
      backingVideoRef.current?.pause();
      backingAudioRef.current?.pause();
      const pos =
        backingVideoRef.current?.currentTime ??
        backingAudioRef.current?.currentTime ??
        currentSec;
      setCurrentSec(pos);
      setIsPlaying(false);
      await syncStateToServer('performing', currentPerfId, false, pos, backingMode);
    } else {
      setIsPlaying(true);
      await syncStateToServer('performing', currentPerfId, true, currentSec, backingMode);
    }
  };

  /** Fullscreen для контейнера видео вместе с оверлеем субтитров и обратного отсчёта. */
  const handleToggleVideoFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (videoContainerRef.current) {
      videoContainerRef.current.requestFullscreen().catch(() => {});
    }
  };

  const backingSrc = useMemo(() => {
    const t = currentPerf?.track;
    if (!t) return null;
    if (backingMode === 'video') return t.video_clip_path || t.minus_path || t.full_track_path;
    if (backingMode === 'full') return t.full_track_path || t.minus_path;
    return t.minus_path || t.full_track_path;
  }, [currentPerf, backingMode]);

  const lyricsLines = useMemo(() => {
    return parseEnhancedLrc(currentPerf?.lyrics_text || currentPerf?.subtitle_content || '');
  }, [currentPerf]);

  const activeLineIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lyricsLines.length; i++) {
      const t = lyricsLines[i].timeSec;
      if (t !== null && t <= currentSec) idx = i;
    }
    return idx;
  }, [lyricsLines, currentSec]);

  /** Обратный отсчёт 3-2-1 перед вступлением вокала — только во время выступления. */
  const countdown = useMemo(
    () =>
      phase === 'performing' && isPlaying
        ? getKaraokeCountdown(lyricsLines, currentSec)
        : null,
    [phase, isPlaying, lyricsLines, currentSec]
  );

  const teleprompterRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLParagraphElement | null)[]>([]);

  useEffect(() => {
    const container = teleprompterRef.current;
    if (!container || phase !== 'performing') return;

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
  }, [activeLineIndex, phase, currentPerfId]);

  const leaderboard = useMemo(() => {
    return [...performances].sort((a, b) => Number(b.total_score) - Number(a.total_score));
  }, [performances]);
  if (loading) {
    return (
      <div className="h-screen bg-slate-950 text-white flex items-center justify-center text-2xl">
        Загрузка шоу «Голос»...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="h-screen bg-slate-950 text-white flex items-center justify-center p-6 text-center">
        <div>
          <div className="text-6xl mb-4">⚠️</div>
          <p className="text-xl text-red-400">{error || 'Игровая сессия не найдена'}</p>
        </div>
      </div>
    );
  }

  const origin = window.location.origin;
  const micUrl = `${origin}/game/voice/${sessionKey}/mic`;
  const juryUrl = `${origin}/jury/${sessionKey}`;
  const juryPin = adminSessionDetail?.jury_pin || data.voice_session.jury_pin || '••••';

  return (
    <div className="h-screen bg-gradient-to-br from-slate-950 via-purple-950 to-slate-900 text-white flex flex-col overflow-hidden select-none">
      <audio ref={liveMicAudioRef} autoPlay playsInline className="hidden" />

      {!usingVkEmbed && ((backingSrc && backingMode !== 'video') || isClipWithMinus) && (
        <audio
          ref={backingAudioRef}
          src={isClipWithMinus ? currentPerf?.track?.minus_path || '' : backingSrc || ''}
          onTimeUpdate={(e) => {
            if (!isClipWithMinus) {
              setCurrentSec(e.currentTarget.currentTime);
            }
          }}
          onEnded={handleFinishPerformance}
        />
      )}

      {/* Верхняя панель шоу */}
      <header className="px-6 py-3 bg-black/40 border-b border-white/10 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-2xl">🎤</span>
          <div>
            <h1 className="text-lg font-extrabold tracking-wide">{data.voice_session.name}</h1>
            <div className="text-xs text-purple-300">
              {currentPerf
                ? `На сцене: ${currentPerf.participant_name}`
                : 'Подготовка выступлений'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 bg-white/10 px-3 py-1.5 rounded-xl border border-white/10">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                micConnected ? 'bg-emerald-400 animate-pulse' : 'bg-gray-500'
              }`}
            />
            <span className="text-xs font-semibold">
              {micConnected ? `Микрофон: ${micLabel}` : 'Микрофон не подключён'}
            </span>
            <div className="w-20 h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                ref={micMeterRef}
                className="h-full bg-emerald-400 transition-all duration-75"
                style={{ width: '0%' }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={micVolume}
              onChange={(e) => setMicVolume(parseFloat(e.target.value))}
              className="w-16 accent-emerald-400"
              title="Громкость микрофона в зале"
            />
            {micConnected && (
              <button
                type="button"
                onClick={() => setMonitorInSpeakers((v) => !v)}
                className={`text-[11px] px-2 py-0.5 rounded font-semibold transition ${
                  monitorInSpeakers
                    ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                    : 'bg-white/10 text-gray-400 hover:bg-white/20'
                }`}
                title="Вывод голоса в колонки / ТВ"
              >
                {monitorInSpeakers ? '🔊 В зал' : '🔇 Без вывода'}
              </button>
            )}
            {!micConnected && (
              <button
                type="button"
                onClick={enableLocalPcMic}
                className="text-[11px] px-2 py-0.5 rounded bg-white/15 hover:bg-white/25"
              >
                Микр. ПК
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Центральная сцена проектора */}
      <main className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center">
        {phase === 'lobby' && (
          <div className="max-w-5xl w-full space-y-6 text-center">
            <div>
              <div className="text-sm uppercase tracking-[0.25em] text-amber-300 font-bold">
                Вокальный баттл
              </div>
              <h2 className="text-4xl md:text-5xl font-black mt-2">{data.voice_session.name}</h2>
              <p className="text-purple-200 mt-2">
                Отсканируйте QR-коды телефонами для подключения микрофона и пульта жюри
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-2xl mx-auto">
              {(data.voice_session.config?.enable_live_mic ?? true) && (
                <QrCodeBox
                  url={micUrl}
                  title="📱 Live-микрофон"
                  subtitle="Для участника на сцене (голос + суфлёр)"
                  badge={micConnected ? '● Подключён' : 'Ожидание подключения'}
                />
              )}
              <QrCodeBox
                url={juryUrl}
                title="👨‍⚖️ Пульт жюри"
                subtitle="Для судей в зале (с любого телефона)"
                badge={`PIN: ${juryPin}`}
              />
            </div>
          </div>
        )}
        {phase === 'ready_to_sing' && currentPerf && (
          <div className="max-w-3xl w-full text-center space-y-6">
            <div className="inline-block px-4 py-1.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 font-bold text-sm">
              Участник №{currentPerf.performance_order || 1}
            </div>
            <h2 className="text-5xl md:text-6xl font-black text-white">
              {currentPerf.participant_name}
            </h2>
            {currentPerf.track && (
              <div className="bg-white/10 border border-white/15 rounded-2xl p-6 max-w-xl mx-auto">
                <div className="text-xs uppercase tracking-widest text-purple-300">Композиция</div>
                <div className="text-2xl font-bold mt-1">{currentPerf.track.title}</div>
                <div className="text-lg text-purple-200">{currentPerf.track.artist}</div>
              </div>
            )}
            <button
              type="button"
              onClick={handleStartPerformance}
              className="px-8 py-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xl shadow-2xl transition"
            >
              ▶️ Начать выступление и запись
            </button>
          </div>
        )}

        {phase === 'performing' && currentPerf && (
          <div className="max-w-5xl w-full h-full flex flex-col items-center justify-center gap-4">
            <div className="flex items-center gap-3">
              {isRecordingVocal && (
                <span className="px-3 py-1 rounded-full bg-rose-600/30 border border-rose-400 text-rose-200 text-xs font-bold animate-pulse">
                  ● ИДЁТ ЗАПИСЬ ВОКАЛА ДЛЯ ИИ
                </span>
              )}
              <span className="text-sm text-purple-200 font-semibold">
                {currentPerf.participant_name} — {currentPerf.track?.title}
              </span>
            </div>

            {backingSrc && backingMode === 'video' && useLocalClip ? (
              <div
                ref={videoContainerRef}
                className={`group relative flex items-center justify-center min-h-0 ${
                  isVideoFullscreen ? 'bg-black w-screen h-screen' : 'flex-1 w-full'
                }`}
              >
                <video
                  ref={backingVideoRef}
                  src={backingSrc}
                  muted={isClipWithMinus}
                  autoPlay
                  playsInline
                  onClick={handleTogglePlayPause}
                  className={`w-full h-full object-contain bg-black cursor-pointer${
                    isVideoFullscreen
                      ? ' max-h-screen'
                      : ' max-h-[72vh] rounded-3xl shadow-2xl border border-white/15'
                  }`}
                  onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
                  onEnded={handleFinishPerformance}
                />

                {/* Кастомная панель управления: работает и для клипов с отдельной минусовкой, и в Fullscreen */}
                <div className="absolute top-3 right-3 z-20 bg-black/70 backdrop-blur-md border border-white/15 rounded-xl px-3 py-1.5 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleTogglePlayPause}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs md:text-sm font-bold text-white transition"
                  >
                    {isPlaying ? '⏸ Пауза' : '▶ Играть'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsBackingMuted((m) => !m)}
                    className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-sm transition"
                    title={isBackingMuted ? 'Включить звук фонограммы' : 'Выключить звук фонограммы'}
                  >
                    {isBackingMuted || backingVolume === 0 ? '🔇' : '🔊'}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isBackingMuted ? 0 : backingVolume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setBackingVolume(v);
                      if (v > 0) setIsBackingMuted(false);
                    }}
                    className="w-20 accent-amber-400"
                    aria-label="Громкость фонограммы"
                  />
                  <button
                    type="button"
                    onClick={handleToggleVideoFullscreen}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs md:text-sm font-bold text-white transition"
                  >
                    {isVideoFullscreen ? '🗗 Свернуть' : '⛶ На весь экран'}
                  </button>
                </div>

                {lyricsLines.length > 0 && (
                  <div className="absolute bottom-5 inset-x-4 md:inset-x-10 bg-black/75 backdrop-blur-md border border-white/15 rounded-2xl px-6 py-4 text-center shadow-2xl pointer-events-none">
                    {countdown !== null && (
                      <div className="mb-2 flex items-center justify-center gap-3">
                        <span className="px-4 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-black text-3xl md:text-4xl tabular-nums leading-none animate-pulse shadow-[0_0_22px_rgba(251,191,36,0.75)]">
                          {countdown.count}
                        </span>
                        <div>
                          <div className="text-xs md:text-sm uppercase tracking-[0.2em] font-bold text-amber-200">
                            Приготовьтесь...
                          </div>
                          <div className="mt-1 h-1.5 w-24 md:w-32 bg-white/15 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-amber-400 rounded-full"
                              style={{ width: `${Math.round(countdown.progress * 100)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                    {activeLineIndex >= 0 && lyricsLines[activeLineIndex] ? (
                      <div className="space-y-1.5">
                        <p className="text-2xl md:text-4xl font-black drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                          {lyricsLines[activeLineIndex].words.length > 0 ? (
                            <span className="inline-flex flex-wrap justify-center gap-x-2.5 gap-y-1">
                              {lyricsLines[activeLineIndex].words.map((w, wIdx) => {
                                const nextLineTime =
                                  activeLineIndex + 1 < lyricsLines.length
                                    ? lyricsLines[activeLineIndex + 1].timeSec
                                    : null;
                                const nextWordTime =
                                  wIdx + 1 < lyricsLines[activeLineIndex].words.length
                                    ? lyricsLines[activeLineIndex].words[wIdx + 1].timeSec
                                    : (lyricsLines[activeLineIndex].endSec ?? nextLineTime ?? w.timeSec + 1.5);
                                const wordEnd = Math.max(w.timeSec + 0.05, nextWordTime);

                                let fillPct = 0;
                                if (currentSec >= wordEnd) {
                                  fillPct = 100;
                                } else if (currentSec > w.timeSec) {
                                  fillPct = ((currentSec - w.timeSec) / (wordEnd - w.timeSec)) * 100;
                                }

                                return (
                                  <span
                                    key={wIdx}
                                    style={{
                                      backgroundImage: `linear-gradient(90deg, #fcd34d ${fillPct}%, rgba(255, 255, 255, 0.5) ${fillPct}%)`,
                                      WebkitBackgroundClip: 'text',
                                      backgroundClip: 'text',
                                      color: 'transparent',
                                    }}
                                  >
                                    {w.text}
                                  </span>
                                );
                              })}
                            </span>
                          ) : (
                            <span className="text-amber-300">{lyricsLines[activeLineIndex].text}</span>
                          )}
                        </p>
                        {activeLineIndex + 1 < lyricsLines.length && (
                          <p
                            className={`text-base md:text-xl font-semibold ${
                              countdown !== null &&
                              countdown.targetLineIndex === activeLineIndex + 1
                                ? 'text-amber-300'
                                : 'text-white/70'
                            }`}
                          >
                            {lyricsLines[activeLineIndex + 1].text}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p
                        className={`text-lg md:text-2xl font-bold ${
                          countdown !== null ? 'text-amber-300' : 'text-white/80'
                        }`}
                      >
                        {lyricsLines[countdown?.targetLineIndex ?? 0]?.text}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : usingVkEmbed ? (
              <div
                ref={videoContainerRef}
                className={`group relative flex flex-col items-center justify-center gap-3 min-h-0 ${
                  isVideoFullscreen ? 'bg-black w-screen h-screen' : 'flex-1 w-full'
                }`}
              >
                <iframe
                  src={vkEmbedUrl ?? undefined}
                  title={`VK Видео: ${currentPerf.track?.artist ?? ''} — ${currentPerf.track?.title ?? ''}`}
                  allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                  allowFullScreen
                  className={`w-full flex-1 min-h-[320px] bg-black${
                    isVideoFullscreen
                      ? ''
                      : ' max-h-[72vh] rounded-3xl border border-white/15'
                  }`}
                />
                <div className="flex flex-wrap items-center justify-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleVideoFullscreen}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs md:text-sm font-bold text-white transition"
                  >
                    {isVideoFullscreen ? '🗗 Свернуть' : '⛶ На весь экран'}
                  </button>
                  <span className="px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-400/50 text-amber-200 text-sm font-semibold">
                    Караоке-видео воспроизводится из VK Видео; после завершения выступления
                    нажмите «Стоп и оценка»
                  </span>
                  <span className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/15 text-white/70 text-xs font-semibold">
                    ⏸ Пауза и громкость — в плеере VK Видео
                  </span>
                </div>
              </div>
            ) : (

              <div
                ref={teleprompterRef}
                className="relative flex-1 w-full bg-black/40 border border-white/10 rounded-3xl px-6 py-8 overflow-y-auto scroll-smooth text-center"
              >
                {countdown !== null && (
                  <div className="sticky top-3 z-10 mb-4 flex justify-center pointer-events-none">
                    <div className="flex items-center gap-4 px-5 py-3 rounded-2xl bg-black/70 border border-amber-400/60 backdrop-blur-md shadow-[0_0_30px_rgba(251,191,36,0.45)]">
                      <span className="px-5 py-2 rounded-xl bg-amber-400 text-slate-950 font-black text-5xl md:text-6xl tabular-nums leading-none animate-pulse">
                        {countdown.count}
                      </span>
                      <div>
                        <div className="text-sm uppercase tracking-[0.25em] font-bold text-amber-200">
                          Приготовьтесь...
                        </div>
                        <div className="mt-1 text-base md:text-lg text-white/85 font-semibold max-w-md">
                          {lyricsLines[countdown.targetLineIndex]?.text}
                        </div>
                        <div className="mt-2 h-1.5 w-40 bg-white/15 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-amber-400 rounded-full"
                            style={{ width: `${Math.round(countdown.progress * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                {lyricsLines.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-2xl font-bold text-purple-200">
                    🎶 {currentPerf.track?.artist} — {currentPerf.track?.title}
                  </div>
                ) : (
                  <div className="space-y-5 max-w-3xl mx-auto pt-6 pb-36">
                    {lyricsLines.map((line, idx) => {
                      const isCur = idx === activeLineIndex;
                      const isNext = idx === activeLineIndex + 1;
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
                          className={`transition-all duration-300 ease-out transform ${
                            isCur
                              ? 'text-4xl md:text-5xl font-black scale-105 translate-y-0 drop-shadow-[0_0_20px_rgba(251,191,36,0.35)]'
                              : isTarget
                                ? 'text-3xl md:text-4xl text-amber-300 font-black translate-y-0 opacity-100 drop-shadow-[0_0_14px_rgba(251,191,36,0.3)]'
                                : isNext
                                  ? 'text-2xl md:text-3xl text-white font-bold translate-y-0 opacity-95'
                                  : isPast
                                    ? 'text-xl text-white/30 -translate-y-0.5'
                                    : 'text-2xl text-white/60 font-medium translate-y-1'
                          }`}
                        >
                          {isCur && line.words.length > 0 ? (
                            <span className="inline-flex flex-wrap justify-center gap-x-3 gap-y-1">
                              {line.words.map((w, wIdx) => {
                                const nextWordTime =
                                  wIdx + 1 < line.words.length
                                    ? line.words[wIdx + 1].timeSec
                                    : (line.endSec ?? nextLineTime ?? w.timeSec + 1.5);
                                const wordEnd = Math.max(w.timeSec + 0.05, nextWordTime);

                                let fillPct = 0;
                                if (currentSec >= wordEnd) {
                                  fillPct = 100;
                                } else if (currentSec > w.timeSec) {
                                  fillPct = ((currentSec - w.timeSec) / (wordEnd - w.timeSec)) * 100;
                                }

                                const isNow = currentSec >= w.timeSec && currentSec < wordEnd;

                                return (
                                  <span
                                    key={wIdx}
                                    style={{
                                      backgroundImage: `linear-gradient(90deg, #fcd34d ${fillPct}%, rgba(255, 255, 255, 0.42) ${fillPct}%)`,
                                      WebkitBackgroundClip: 'text',
                                      backgroundClip: 'text',
                                      color: 'transparent',
                                    }}
                                    className={`inline-block transition-transform duration-100 ${
                                      isNow ? 'scale-105' : ''
                                    }`}
                                  >
                                    {w.text}
                                  </span>
                                );
                              })}
                            </span>
                          ) : (
                            <span className={isCur ? 'text-amber-300' : undefined}>
                              {line.text}
                            </span>
                          )}
                        </p>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {(phase === 'scoring' || phase === 'performance_result') && currentPerf && (
          <div className="max-w-4xl w-full space-y-6 text-center">
            <h2 className="text-3xl md:text-4xl font-black">{currentPerf.participant_name}</h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-purple-900/40 border border-purple-400/30 rounded-2xl p-6">
                <div className="text-sm text-purple-200 font-semibold">🤖 ИИ-вокальный эксперт</div>
                {uploadingWav || currentPerf.status === 'scoring' ? (
                  <div className="text-xl font-bold text-amber-300 mt-4 animate-pulse">
                    Анализ нот и ритма...
                  </div>
                ) : currentPerf.status === 'error' ? (
                  <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded-xl p-3 mt-3 text-left">
                    <div className="font-bold mb-1">Ошибка оценки ИИ:</div>
                    <div>{currentPerf.ai_score_details?.error || 'Неизвестная ошибка воркера'}</div>
                  </div>
                ) : currentPerf.ai_score !== null ? (
                  <>
                    <div className="text-5xl font-black text-purple-300 mt-2">
                      {Number(currentPerf.ai_score).toFixed(2)}
                    </div>
                    {currentPerf.ai_score_details && !currentPerf.ai_score_details.error && (
                      <div className="text-xs text-purple-200 mt-3 space-y-1">
                        <div>
                          Попадание в ноты:{' '}
                          {Math.round((currentPerf.ai_score_details.pitch_accuracy || 0) * 100)}%
                        </div>
                        <div>
                          Ритм:{' '}
                          {Math.round((currentPerf.ai_score_details.timing_accuracy || 0) * 100)}%
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-sm text-gray-400 mt-4">Нет записи или MIDI-эталона</div>
                )}
              </div>

              <div className="bg-blue-900/40 border border-blue-400/30 rounded-2xl p-6">
                <div className="text-sm text-blue-200 font-semibold">
                  👨‍⚖️ Оценки жюри ({currentPerf.jury_scores?.length || 0}/
                  {data.voice_session.jury_count || 3})
                </div>
                <div className="text-5xl font-black text-blue-300 mt-2">
                  {Number(currentPerf.jury_total_score).toFixed(1)}
                </div>
                <div className="mt-3 space-y-1 text-xs text-left">
                  {(currentPerf.jury_scores || []).map((js) => (
                    <div key={js.id} className="flex justify-between bg-black/25 px-2.5 py-1 rounded">
                      <span>
                        №{js.juror_number} {js.juror_name}
                      </span>
                      <span className="font-bold text-amber-300">
                        {Number(js.score).toFixed(1)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-emerald-900/40 border border-emerald-400/30 rounded-2xl p-6 flex flex-col justify-center">
                <div className="text-sm text-emerald-200 font-semibold">🏆 Итоговый балл</div>
                <div className="text-6xl font-black text-emerald-300 mt-2">
                  {Number(currentPerf.total_score).toFixed(2)}
                </div>
              </div>
            </div>
          </div>
        )}

        {phase === 'leaderboard' && (
          <div className="max-w-3xl w-full space-y-4">
            <h2 className="text-4xl font-black text-center mb-4">🏆 Итоговая таблица лидеров</h2>
            {leaderboard.map((item, idx) => (
              <div
                key={item.id}
                className={`p-4 rounded-2xl border flex items-center justify-between ${
                  idx === 0
                    ? 'bg-amber-500/20 border-amber-400 shadow-lg'
                    : 'bg-white/10 border-white/15'
                }`}
              >
                <div className="flex items-center gap-4">
                  <span className="text-2xl font-black w-10 text-center">
                    {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                  </span>
                  <div>
                    <div className="text-xl font-bold">{item.participant_name}</div>
                    <div className="text-xs text-purple-200">
                      {item.track ? `${item.track.artist} — ${item.track.title}` : ''}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-black text-amber-300">
                    {Number(item.total_score).toFixed(2)}
                  </div>
                  <div className="text-xs text-gray-300">
                    ИИ: {item.ai_score !== null ? Number(item.ai_score).toFixed(1) : '—'} • Жюри:{' '}
                    {Number(item.jury_total_score).toFixed(1)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Нижний пульт управления ведущего */}
      <footer className="px-6 py-3 bg-black/50 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 overflow-x-auto max-w-xl">
          {performances.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSelectParticipant(p)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 transition ${
                currentPerf?.id === p.id
                  ? 'bg-purple-600 text-white'
                  : 'bg-white/10 text-gray-300 hover:bg-white/20'
              }`}
            >
              {idx + 1}. {p.participant_name}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={backingMode}
            onChange={(e) => setBackingMode(e.target.value as 'minus' | 'full' | 'video')}
            disabled={usingVkEmbed}
            title={
              usingVkEmbed
                ? 'Во время воспроизведения из VK Видео источник фонограммы зафиксирован'
                : undefined
            }
            className="bg-slate-800 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white disabled:opacity-50"
          >
            <option value="minus">Минусовка</option>
            <option value="full">Оригинал</option>
            <option value="video">Видеоклип</option>
          </select>

          <button
            type="button"
            onClick={() => changePhase('lobby')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              phase === 'lobby' ? 'bg-blue-600' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            QR-коды
          </button>

          {!isPlaying ? (
            <button
              type="button"
              onClick={handleStartPerformance}
              disabled={!currentPerf}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold"
            >
              ▶️ Старт песни
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinishPerformance}
              className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold"
            >
              ⏹️ Стоп и оценка
            </button>
          )}

          <button
            type="button"
            onClick={() => changePhase('scoring')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              phase === 'scoring' ? 'bg-amber-600' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            Оценки
          </button>

          <button
            type="button"
            onClick={() => changePhase('leaderboard')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              phase === 'leaderboard' ? 'bg-amber-500 text-slate-950' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            🏆 Финал
          </button>
        </div>
      </footer>
    </div>
  );
}
