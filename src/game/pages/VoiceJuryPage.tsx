/**
 * VoiceJuryPage — мобильный экран оценки для члена жюри (/jury/:sessionKey).
 */

import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import {
  VoiceSession,
  VoicePerformance,
  VoiceGameState,
} from '../../shared/types/voice';

interface PublicVoicePayload {
  game_session: {
    session_key: string;
    state: VoiceGameState;
    status: string;
  };
  voice_session: VoiceSession;
}

export default function VoiceJuryPage() {
  const { sessionKey = '' } = useParams<{ sessionKey: string }>();

  const [data, setData] = useState<PublicVoicePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Авторизация жюри
  const storageKey = `voice_jury_${sessionKey}`;
  const [juryToken, setJuryToken] = useState<string>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) || '{}').token || '';
    } catch {
      return '';
    }
  });
  const [jurorNumber, setJurorNumber] = useState<number>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) || '{}').jurorNumber || 1;
    } catch {
      return 1;
    }
  });
  const [jurorName, setJurorName] = useState<string>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) || '{}').jurorName || '';
    } catch {
      return '';
    }
  });

  const [pinInput, setPinInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Оценка выбранного выступления
  const [selectedPerfId, setSelectedPerfId] = useState<number | null>(null);
  const [followStage, setFollowStage] = useState(true);
  const [score, setScore] = useState<number>(10);
  const [comment, setComment] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);

  const fetchGameData = useCallback(async (signal?: AbortSignal) => {
    if (!sessionKey) return;
    try {
      const res = await fetch(`/api/v1/game/voice/${encodeURIComponent(sessionKey)}`, { signal });
      const json = await res.json();
      if (signal?.aborted) return;
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Сессия не найдена');
      }
      setData(json.data);
      setLoadError(null);
    } catch (e: unknown) {
      if (signal?.aborted || (e instanceof DOMException && e.name === 'AbortError')) return;
      setLoadError(e instanceof Error ? e.message : 'Ошибка загрузки');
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
    const timer = window.setInterval(poll, 2500);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [fetchGameData]);

  // Автопереключение на активного участника на сцене
  useEffect(() => {
    if (!data || !followStage) return;
    const stagePerfId = data.game_session.state?.current_performance_id;
    const perfs = data.voice_session.performances || [];
    const targetId = stagePerfId || (perfs.length > 0 ? perfs[0].id : null);
    if (targetId && targetId !== selectedPerfId) {
      setSelectedPerfId(targetId);
      const perf = perfs.find((p) => p.id === targetId);
      const myScore = perf?.jury_scores?.find((s) => s.juror_number === jurorNumber);
      setScore(myScore ? Number(myScore.score) : 10);
      setComment(myScore?.comment || '');
      setSubmitNotice(null);
    }
  }, [data, followStage, selectedPerfId, jurorNumber]);

  const handleSelectPerformance = (perf: VoicePerformance) => {
    setFollowStage(false);
    setSelectedPerfId(perf.id);
    const myScore = perf.jury_scores?.find((s) => s.juror_number === jurorNumber);
    setScore(myScore ? Number(myScore.score) : 10);
    setComment(myScore?.comment || '');
    setSubmitNotice(null);
  };

  const handleJuryLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    if (!jurorName.trim()) {
      setAuthError('Введите ваше имя');
      return;
    }
    try {
      setAuthLoading(true);
      setAuthError(null);
      const res = await fetch('/api/v1/auth/jury', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: data.voice_session.id,
          pin: pinInput.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Неверный PIN-код');
      }
      const token = json.data.token as string;
      setJuryToken(token);
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          token,
          jurorNumber,
          jurorName: jurorName.trim(),
        })
      );
    } catch (e: unknown) {
      setAuthError(e instanceof Error ? e.message : 'Ошибка входа');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSendScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPerfId || !juryToken) return;
    try {
      setSubmitting(true);
      setAuthError(null);
      const res = await fetch(
        `/api/v1/game/voice/${encodeURIComponent(sessionKey)}/jury-score`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${juryToken}`,
            'X-Auth-Token': juryToken,
          },
          body: JSON.stringify({
            performance_id: selectedPerfId,
            juror_name: jurorName.trim() || `Жюри №${jurorNumber}`,
            juror_number: jurorNumber,
            score,
            comment: comment.trim() || null,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        if (res.status === 401 || res.status === 403) {
          setJuryToken('');
          sessionStorage.removeItem(storageKey);
        }
        throw new Error(json.message || json.error || 'Не удалось сохранить оценку');
      }
      setSubmitNotice(`Оценка ${score} баллов принята!`);
      await fetchGameData();
    } catch (e: unknown) {
      setAuthError(e instanceof Error ? e.message : 'Ошибка отправки оценки');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
        Подключение к пульту жюри...
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6 text-center">
        <div>
          <div className="text-4xl mb-3">⚠️</div>
          <p className="text-red-400 font-medium">{loadError || 'Сессия не найдена'}</p>
        </div>
      </div>
    );
  }

  const { voice_session, game_session } = data;
  const performances = voice_session.performances || [];
  const activePerf = performances.find((p) => p.id === selectedPerfId) || null;
  const juryCount = voice_session.jury_count || 3;

  // Экран авторизации члена жюри с телефона
  if (!juryToken) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-slate-950 via-indigo-950 to-slate-950 text-white flex items-center justify-center p-4">
        <form
          onSubmit={handleJuryLogin}
          className="w-full max-w-md bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-6 space-y-5 shadow-2xl"
        >
          <div className="text-center">
            <div className="text-4xl mb-2">👨‍⚖️</div>
            <h1 className="text-xl font-bold">{voice_session.name}</h1>
            <p className="text-xs text-indigo-200 mt-1">Пульт члена жюри (смартфон / планшет)</p>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-red-500/20 border border-red-400/40 text-red-200 text-sm">
              {authError}
            </div>
          )}

          <div>
            <label className="block text-xs text-indigo-200 mb-1">Ваше кресло (номер жюри)</label>
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: juryCount }, (_, i) => i + 1).map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setJurorNumber(num)}
                  className={`py-2 rounded-lg font-bold text-sm border transition ${
                    jurorNumber === num
                      ? 'bg-amber-500 border-amber-400 text-slate-950'
                      : 'bg-white/5 border-white/15 text-white hover:bg-white/15'
                  }`}
                >
                  №{num}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-indigo-200 mb-1">Ваше имя</label>
            <input
              type="text"
              placeholder="Например: Алексей"
              value={jurorName}
              onChange={(e) => setJurorName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/40 focus:outline-none focus:border-amber-400"
              required
            />
          </div>

          <div>
            <label className="block text-xs text-indigo-200 mb-1">PIN-код с экрана проектора</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              placeholder="0000"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
              className="w-full px-3.5 py-3 rounded-xl bg-white/10 border border-white/20 text-white text-center text-2xl font-mono tracking-[0.4em] focus:outline-none focus:border-amber-400"
              required
            />
          </div>

          <button
            type="submit"
            disabled={authLoading || pinInput.length !== 4}
            className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-base transition"
          >
            {authLoading ? 'Вход...' : 'Войти в жюри'}
          </button>
        </form>
      </div>
    );
  }

  // Основной экран выставления оценок
  return (
    <div className="min-h-screen bg-slate-950 text-white pb-10">
      <header className="bg-slate-900/90 border-b border-white/10 px-4 py-3 flex items-center justify-between sticky top-0 z-10">
        <div>
          <div className="text-xs text-amber-400 font-semibold">
            Кресло №{jurorNumber} • {jurorName}
          </div>
          <div className="text-sm font-bold truncate max-w-[230px]">{voice_session.name}</div>
        </div>
        <button
          type="button"
          onClick={() => setFollowStage(true)}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
            followStage ? 'bg-emerald-600 text-white' : 'bg-white/10 text-gray-300'
          }`}
        >
          {followStage ? '● На сцене' : 'К сцене'}
        </button>
      </header>

      <main className="max-w-lg mx-auto p-4 space-y-5">
        {/* Переключатель участников */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {performances.map((p, idx) => {
            const isStage = p.id === game_session.state?.current_performance_id;
            const myRated = p.jury_scores?.some((s) => s.juror_number === jurorNumber);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPerformance(p)}
                className={`px-3 py-2 rounded-xl text-left shrink-0 border transition ${
                  selectedPerfId === p.id
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-900 border-white/10 text-gray-300'
                }`}
              >
                <div className="text-xs opacity-75">
                  #{idx + 1} {isStage ? '🎤' : ''} {myRated ? '✅' : ''}
                </div>
                <div className="text-sm font-semibold truncate max-w-[130px]">
                  {p.participant_name}
                </div>
              </button>
            );
          })}
        </div>

        {activePerf && (
          <form
            onSubmit={handleSendScore}
            className="bg-slate-900 border border-white/10 rounded-2xl p-5 space-y-5"
          >
            <div>
              <div className="text-xs uppercase tracking-wider text-indigo-400 font-semibold">
                Участник
              </div>
              <h2 className="text-2xl font-bold mt-0.5">{activePerf.participant_name}</h2>
              <p className="text-sm text-gray-400 mt-1">
                {activePerf.track
                  ? `${activePerf.track.artist} — ${activePerf.track.title}`
                  : ''}
              </p>
            </div>

            {authError && (
              <div className="p-3 rounded-lg bg-red-500/20 border border-red-400/40 text-red-200 text-sm">
                {authError}
              </div>
            )}
            {submitNotice && (
              <div className="p-3 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-sm font-medium">
                ✅ {submitNotice}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-gray-300">Ваша оценка:</span>
                <span className="text-4xl font-extrabold text-amber-400">{score.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                step={0.5}
                value={score}
                onChange={(e) => setScore(parseFloat(e.target.value))}
                className="w-full accent-amber-400 h-3 bg-slate-800 rounded-lg cursor-pointer"
              />
              <div className="grid grid-cols-5 gap-1.5 pt-1">
                {[6, 7, 8, 9, 10].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setScore(preset)}
                    className={`py-2 rounded-lg text-sm font-bold border ${
                      score === preset
                        ? 'bg-amber-500 border-amber-400 text-slate-950'
                        : 'bg-slate-800 border-white/10 text-gray-200'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Комментарий (необязательно)
              </label>
              <input
                type="text"
                placeholder="Браво! Отличное попадание в ноты..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-white/10 text-white text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-base shadow-lg transition"
            >
              {submitting ? 'Отправка...' : `Поставить ${score.toFixed(1)} балла`}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
