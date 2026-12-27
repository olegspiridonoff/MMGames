import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../shared/utils/api';
import { LottoCard, LottoConfig, LottoItem, LottoSession } from '../../shared/types/lotto';

interface ThemeOption {
  id: number;
  name: string;
}

export default function LottoBuilderPage() {
  const navigate = useNavigate();
  const [lottoType, setLottoType] = useState<'music' | 'movie'>('music');
  const [sessions, setSessions] = useState<LottoSession[]>([]);
  const [themes, setThemes] = useState<ThemeOption[]>([]);
  const [libraryItems, setLibraryItems] = useState<LottoItem[]>([]);
  const [activeSession, setActiveSession] = useState<LottoSession | null>(null);
  const [loading, setLoading] = useState(true);

  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  const [selectedThemeIds, setSelectedThemeIds] = useState<number[]>([]);
  const [generatingItems, setGeneratingItems] = useState(false);

  const [cardsCountInput, setCardsCountInput] = useState(20);
  const [generatingCards, setGeneratingCards] = useState(false);
  const [printableCards, setPrintableCards] = useState<LottoCard[]>([]);

  const [replaceSlotIdx, setReplaceSlotIdx] = useState<number | null>(null);
  const [bankSearch, setBankSearch] = useState('');

  const [uploadingBg, setUploadingBg] = useState(false);
  const [uploadingBgMusic, setUploadingBgMusic] = useState(false);
  const [uploadingVictory, setUploadingVictory] = useState(false);

  const loadInitial = async (targetType: 'music' | 'movie' = lottoType) => {
    setLoading(true);
    try {
      const [sessRes, themesRes] = await Promise.all([
        api.get<LottoSession[]>(`/lotto-sessions?type=${targetType}`),
        api.get<ThemeOption[]>(`/themes?category=${targetType}`),
      ]);
      setSessions(sessRes.data || []);
      setThemes(themesRes.data || []);
    } catch {
      alert('Ошибка загрузки данных лото');
    } finally {
      setLoading(false);
    }
  };

  const openReplaceModal = async (slotIdx: number) => {
    setReplaceSlotIdx(slotIdx);
    setBankSearch('');
    if (libraryItems.length > 0) return;

    try {
      const itemsEndpoint =
        lottoType === 'music'
          ? '/music-tracks?per_page=500'
          : '/movies?per_page=500';
      const itemsRes = await api.get<LottoItem[]>(itemsEndpoint);
      const valid = (itemsRes.data || []).filter((it) =>
        lottoType === 'music'
          ? Boolean(it.full_track_path || it.video_clip_path)
          : Boolean(it.video_clip_path || it.screenshot_path)
      );
      setLibraryItems(valid);
    } catch {
      // Тихое уведомление при ошибке подгрузки списка
    }
  };


  useEffect(() => {
    setActiveSession(null);
    setSelectedThemeIds([]);
    setPrintableCards([]);
    setReplaceSlotIdx(null);
	setLibraryItems([]);
    loadInitial(lottoType);
  }, [lottoType]);

  const loadSessionDetails = async (id: number) => {
    try {
      const [sessRes, cardsRes] = await Promise.all([
        api.get<LottoSession>(`/lotto-sessions/${id}`),
        api.get<{ cards: LottoCard[] }>(`/lotto-sessions/${id}/print-cards`),
      ]);
      setActiveSession(sessRes.data);
      setPrintableCards(cardsRes.data?.cards || []);
    } catch {
      alert('Ошибка загрузки пакета лото');
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await api.post<LottoSession>('/lotto-sessions', {
        name: newName.trim(),
        type: lottoType,
        item_ids: [],
        config: { bg_effect: 'none' },
      });
      setNewName('');
      await loadInitial(lottoType);
      if (res.data?.id) {
        await loadSessionDetails(res.data.id);
      }
    } catch (err: any) {
      alert(err.message || 'Ошибка создания сессии лото');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteSession = async (id: number) => {
    if (!confirm('Удалить этот пакет лото и все его билеты?')) return;
    try {
      await api.delete(`/lotto-sessions/${id}`);
      if (activeSession?.id === id) {
        setActiveSession(null);
        setPrintableCards([]);
      }
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления');
    }
  };
  const toggleTheme = (themeId: number) => {
    setSelectedThemeIds((prev) =>
      prev.includes(themeId) ? prev.filter((x) => x !== themeId) : [...prev, themeId]
    );
  };

  const handleAutoGenerateItems = async () => {
    if (!activeSession) return;
    setGeneratingItems(true);
    try {
      const res = await api.post<LottoSession>(`/lotto-sessions/${activeSession.id}/auto-generate`, {
        theme_ids: selectedThemeIds,
      });
      setActiveSession(res.data);
      await loadInitial(lottoType);
    } catch (err: any) {
      alert(err.message || 'Ошибка автоподбора бочонков');
    } finally {
      setGeneratingItems(false);
    }
  };

  const handleSelectReplacementItem = async (newItemId: number) => {
    if (!activeSession || replaceSlotIdx === null) return;
    const nextIds = [...(activeSession.item_ids || [])];
    if (replaceSlotIdx < nextIds.length) {
      nextIds[replaceSlotIdx] = newItemId;
    } else {
      nextIds.push(newItemId);
    }
    try {
      const res = await api.put<LottoSession>(`/lotto-sessions/${activeSession.id}`, {
        item_ids: nextIds,
        status: nextIds.length === 90 ? 'ready' : 'draft',
      });
      setActiveSession((prev) => (prev ? { ...res.data, card_count: prev.card_count } : res.data));
      setReplaceSlotIdx(null);
      setBankSearch('');
    } catch (err: any) {
      alert(err.message || 'Ошибка обновления бочонка');
    }
  };

  const handleGenerateCards = async () => {
    if (!activeSession) return;
    setGeneratingCards(true);
    try {
      const res = await api.post<{ generated_count: number; cards: LottoCard[] }>(
        `/lotto-sessions/${activeSession.id}/generate-cards`,
        { count: cardsCountInput }
      );
      setPrintableCards(res.data?.cards || []);
      setActiveSession((prev) =>
        prev ? { ...prev, card_count: res.data?.generated_count || cardsCountInput } : prev
      );
      alert(`Сгенерировано ${res.data?.generated_count || cardsCountInput} уникальных билетов!`);
    } catch (err: any) {
      alert(err.message || 'Ошибка генерации билетов');
    } finally {
      setGeneratingCards(false);
    }
  };

  const handleUploadBg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeSession) return;
    setUploadingBg(true);
    try {
      const res = await api.upload<{ config: LottoConfig }>(
        `/lotto-sessions/${activeSession.id}/upload-bg`,
        file
      );
      setActiveSession((prev) => (prev ? { ...prev, config: res.data.config } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки фона');
    } finally {
      setUploadingBg(false);
    }
  };

  const handleChangeEffect = async (effect: LottoConfig['bg_effect']) => {
    if (!activeSession) return;
    const newConfig: LottoConfig = { ...(activeSession.config || {}), bg_effect: effect };
    try {
      await api.put(`/lotto-sessions/${activeSession.id}`, { config: newConfig });
      setActiveSession((prev) => (prev ? { ...prev, config: newConfig } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка сохранения эффекта');
    }
  };

  const handleUploadVictory = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeSession) return;
    setUploadingVictory(true);
    try {
      const res = await api.upload<{ config: LottoConfig }>(
        `/lotto-sessions/${activeSession.id}/upload-victory`,
        file
      );
      setActiveSession((prev) => (prev ? { ...prev, config: res.data.config } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки файла победы');
    } finally {
      setUploadingVictory(false);
    }
  };

  const handleUploadBgMusic = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeSession) return;
    setUploadingBgMusic(true);
    try {
      const res = await api.upload<{ config: LottoConfig }>(
        `/lotto-sessions/${activeSession.id}/upload-bg-music`,
        file
      );
      setActiveSession((prev) => (prev ? { ...prev, config: res.data.config } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка загрузки фоновой музыки');
    } finally {
      setUploadingBgMusic(false);
    }
  };

  const handleRemoveBgMusic = async () => {
    if (!activeSession) return;
    try {
      const res = await api.delete<{ config: LottoConfig }>(
        `/lotto-sessions/${activeSession.id}/bg-music`
      );
      setActiveSession((prev) => (prev ? { ...prev, config: res.data.config } : prev));
    } catch (err: any) {
      alert(err.message || 'Ошибка удаления музыки');
    }
  };

  const handleStartGame = async () => {
    if (!activeSession) return;
    try {
      const res = await api.post<{ session_key: string }>('/game-sessions', {
        game_type: 'lotto',
        source_id: activeSession.id,
        teams: [],
      });
      const key = res.data?.session_key;
      if (key) {
        navigate(`/game/lotto/${key}`);
      }
    } catch (err: any) {
      alert(err.message || 'Не удалось создать игровую комнату лото');
    }
  };
  const cfg = activeSession?.config || {};
  const usedIds = new Set<number>(activeSession?.item_ids || []);
  const filteredBank = libraryItems.filter((item) => {
    if (usedIds.has(item.id)) return false;
    if (!bankSearch.trim()) return true;
    const s = bankSearch.toLowerCase();
    return `${item.title} ${item.artist || ''} ${item.director || ''}`.toLowerCase().includes(s);
  });

  return (
    <div className="space-y-6">
      {/* Скрытая область печати билетов (2 билета А5 на лист А4, сетка 6 столбцов × 5 строк) */}
      {activeSession && printableCards.length > 0 && (
        <div className="hidden print-lotto-cards">
          {printableCards.map((card) => (
            <div key={card.card_number} className="lotto-card-sheet">
              <div className="lotto-card-header">
                <span>
                  {activeSession.type === 'movie' ? '🎬 КИНОЛОТО' : '🎵 МУЗЫКАЛЬНОЕ ЛОТО'}: {activeSession.name}
                </span>
                <span className="lotto-card-num">Билет № {card.card_number}</span>
              </div>
              <table className="lotto-grid-table">
                <tbody>
                  {[0, 1, 2, 3, 4].map((rowIdx) => (
                    <tr key={rowIdx}>
                      {[0, 1, 2, 3, 4, 5].map((colIdx) => {
                        const num = card.numbers_grid?.[colIdx]?.[rowIdx] ?? '';
                        const itemId = num ? activeSession.item_ids?.[num - 1] : undefined;
                        const item = itemId ? activeSession.items?.[itemId] : undefined;
                        return (
                          <td key={colIdx}>
                            <div className="cell-num">{num}</div>
                            {item && (
                              <div className="cell-label">
                                {activeSession.type === 'movie'
                                  ? item.title
                                  : `${item.artist ? item.artist + ' — ' : ''}${item.title}`}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {/* Модальное окно замены бочонка */}
      {replaceSlotIdx !== null && activeSession && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl shadow-xl max-w-2xl w-full max-h-[80vh] flex flex-col">
            <div className="p-4 border-b flex items-center justify-between">
              <h3 className="font-bold text-gray-900">
                Выбор {lottoType === 'movie' ? 'фильма' : 'трека'} для бочонка №{replaceSlotIdx + 1}
              </h3>
              <button
                type="button"
                onClick={() => setReplaceSlotIdx(null)}
                className="text-gray-500 hover:text-gray-800 px-2"
              >
                ✕
              </button>
            </div>
            <div className="p-3 border-b bg-gray-50">
              <input
                type="text"
                className="input bg-white"
                placeholder="Поиск по названию или исполнителю/режиссёру..."
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
              />
            </div>
            <div className="p-3 overflow-y-auto flex-1 divide-y">
              {filteredBank.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500">Нет доступных вариантов</div>
              ) : (
                filteredBank.slice(0, 100).map((item) => (
                  <div
                    key={item.id}
                    className="py-2.5 px-2 flex items-center justify-between gap-3 hover:bg-blue-50/50"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-gray-900 truncate">
                        {lottoType === 'movie'
                          ? item.title
                          : `${item.artist ? item.artist + ' — ' : ''}${item.title}`}
                      </div>
                      <div className="text-xs text-gray-500">
                        {item.video_clip_path ? '🎬 Видеоклип' : item.full_track_path ? '🎵 Аудио' : '🖼 Кадр'}
                        {Number(item.lotto_start_sec) > 0 ? ` • старт ${item.lotto_start_sec}с` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectReplacementItem(item.id)}
                      className="btn-primary btn-sm shrink-0"
                    >
                      Выбрать
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <div className="print:hidden space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {lottoType === 'movie' ? '🎬 Кинолото — Сборщик' : '🎵 Музыкальное лото — Сборщик'}
            </h1>
            <p className="text-sm text-gray-500">
              Подбор 90 бочонков по темам, генерация билетов 6×5, печать А5 и запуск
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-gray-200 p-1">
            <button
              type="button"
              onClick={() => setLottoType('music')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${
                lottoType === 'music'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              🎵 Музыкальное лото
            </button>
            <button
              type="button"
              onClick={() => setLottoType('movie')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${
                lottoType === 'movie'
                  ? 'bg-white text-purple-700 shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              🎬 Кинолото
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Левая колонка: список сессий лото */}
          <div className="card p-4 space-y-4 self-start">
            <h2 className="font-semibold text-gray-800">
              {lottoType === 'movie' ? 'Пакеты кинолото' : 'Пакеты музыкального лото'}
            </h2>
            <form onSubmit={handleCreateSession} className="flex gap-2">
              <input
                type="text"
                className="input"
                placeholder="Название нового лото..."
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
              <button type="submit" disabled={creating} className="btn-primary shrink-0">
                +
              </button>
            </form>

            {loading ? (
              <div className="text-sm text-gray-500">Загрузка...</div>
            ) : sessions.length === 0 ? (
              <div className="text-sm text-gray-500">Нет созданных пакетов</div>
            ) : (
              <div className="space-y-2">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    onClick={() => loadSessionDetails(s.id)}
                    className={`p-3 rounded-lg border cursor-pointer flex justify-between items-center transition ${
                      activeSession?.id === s.id
                        ? 'bg-blue-50 border-blue-500'
                        : 'hover:bg-gray-50 border-gray-200'
                    }`}
                  >
                    <div>
                      <div className="font-medium text-gray-900">{s.name}</div>
                      <div className="text-xs text-gray-500">
                        Бочонков: {s.item_ids?.length || 0} / 90
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSession(s.id);
                      }}
                      className="text-red-500 hover:text-red-700 text-sm px-2"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Правая колонка */}
          <div className="lg:col-span-2 space-y-6">
            {!activeSession ? (
              <div className="card p-8 text-center text-gray-500">
                Выберите пакет лото слева или создайте новый.
              </div>
            ) : (
              <>
                <div className="card p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
                    <div>
                      <h2 className="text-xl font-bold text-gray-900">{activeSession.name}</h2>
                      <div className="text-xs text-gray-500 mt-0.5">
                        Заполнено бочонков: {activeSession.item_ids?.length || 0} из 90 • Билетов:{' '}
                        {printableCards.length}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => window.print()}
                        disabled={printableCards.length === 0}
                        className="btn-secondary"
                      >
                        🖨 Печать билетов ({printableCards.length})
                      </button>
                      <button
                        type="button"
                        onClick={handleStartGame}
                        disabled={(activeSession.item_ids?.length || 0) === 0}
                        className="btn-success"
                      >
                        ▶ Запустить лото
                      </button>
                    </div>
                  </div>

                  {/* 1. Автоподбор по тематикам */}
                  <div className="space-y-3">
                    <h3 className="font-semibold text-gray-800">
                      1. Подбор 90 {lottoType === 'movie' ? 'фильмов' : 'треков'} по тематикам
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {themes.map((th) => {
                        const active = selectedThemeIds.includes(th.id);
                        return (
                          <button
                            key={th.id}
                            type="button"
                            onClick={() => toggleTheme(th.id)}
                            className={`px-3 py-1 rounded-full text-xs font-medium border ${
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-gray-700 border-gray-300'
                            }`}
                          >
                            {th.name}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={handleAutoGenerateItems}
                      disabled={generatingItems}
                      className="btn-primary"
                    >
                      {generatingItems
                        ? 'Подбор...'
                        : '🎲 Собрать / перемешать до 90 бочонков'}
                    </button>
                  </div>

                  {/* 2. Генерация билетов 6×5 */}
                  <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3">
                    <h3 className="font-semibold text-blue-950">
                      2. Генерация уникальных билетов (6×5)
                    </h3>
                    <div className="flex flex-wrap items-end gap-3">
                      <div>
                        <label className="label text-xs">Количество билетов</label>
                        <input
                          type="number"
                          min={1}
                          max={500}
                          className="input w-32 bg-white"
                          value={cardsCountInput}
                          onChange={(e) => setCardsCountInput(Number(e.target.value) || 20)}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleGenerateCards}
                        disabled={generatingCards || (activeSession.item_ids?.length || 0) === 0}
                        className="btn-primary"
                      >
                        {generatingCards ? 'Генерация...' : '🎟 Сгенерировать билеты'}
                      </button>
                    </div>
                  </div>
                  {/* 3. Оформление экрана */}
                  <div className="bg-gray-50 p-4 rounded-xl border space-y-4">
                    <h3 className="font-semibold text-gray-800">3. Оформление экрана и финала</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="label">Фон экрана (16:9)</label>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="input text-sm bg-white"
                          disabled={uploadingBg}
                          onChange={handleUploadBg}
                        />
                        {cfg.bg_image && (
                          <img src={cfg.bg_image} alt="Фон" className="mt-2 h-16 rounded border object-cover" />
                        )}
                      </div>

                      <div>
                        <label className="label">Анимированный эффект</label>
                        <select
                          className="select"
                          value={cfg.bg_effect || 'none'}
                          onChange={(e) => handleChangeEffect(e.target.value as LottoConfig['bg_effect'])}
                        >
                          <option value="none">Без анимации</option>
                          <option value="snow">❄️ Падающие снежинки</option>
                          <option value="confetti">🎉 Разноцветное конфетти</option>
                          <option value="stars">✨ Мерцающие звёзды</option>
                          <option value="notes">🎵 Летающие ноты</option>
                        </select>
                      </div>

                      <div>
                        <label className="label">Фоновая музыка лобби (.mp3 / .wav)</label>
                        <input
                          type="file"
                          accept=".mp3,.wav,.ogg,audio/*"
                          className="input text-sm bg-white"
                          disabled={uploadingBgMusic}
                          onChange={handleUploadBgMusic}
                        />
                        {cfg.bg_music && (
                          <div className="mt-1 flex items-center justify-between text-xs text-blue-700">
                            <span className="truncate">{cfg.bg_music_title || 'Загружено'}</span>
                            <button type="button" onClick={handleRemoveBgMusic} className="text-red-600 ml-2">
                              ✕
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="label">Фанфары / гифка победы</label>
                        <input
                          type="file"
                          accept=".mp3,.wav,.ogg,.gif,.mp4,.webm,.webp"
                          className="input text-sm bg-white"
                          disabled={uploadingVictory}
                          onChange={handleUploadVictory}
                        />
                        {(cfg.victory_fanfare || cfg.victory_media) && (
                          <div className="mt-1 text-xs text-green-700 font-medium">✓ Медиа финала загружено</div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Список бочонков 1–90 */}
                <div className="card p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-gray-800">
                      Сетка бочонков (1–90) — кликните для замены
                    </h3>
                    <button
                      type="button"
                      onClick={() => openReplaceModal(activeSession.item_ids?.length || 0)}
                      disabled={(activeSession.item_ids?.length || 0) >= 90}
                      className="btn-secondary btn-sm"
                    >
                      + Добавить вручную
                    </button>
                  </div>


                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[480px] overflow-y-auto pr-1">
                    {(activeSession.item_ids || []).map((itemId, idx) => {
                      const item = activeSession.items?.[itemId];
                      return (
                        <div
                          key={`${idx}_${itemId}`}
                          onClick={() => openReplaceModal(idx)}
                          className="p-2.5 rounded-lg border hover:border-blue-500 hover:bg-blue-50/40 cursor-pointer flex items-center gap-3"
                        >
                          <div className="w-8 h-8 rounded-full bg-amber-500 text-white font-bold text-sm flex items-center justify-center shrink-0">
                            {idx + 1}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-gray-900 truncate">
                              {item
                                ? lottoType === 'movie'
                                  ? item.title
                                  : `${item.artist ? item.artist + ' — ' : ''}${item.title}`
                                : `ID #${itemId}`}
                            </div>
                            {item && (
                              <div className="text-xs text-gray-500">
                                {item.video_clip_path ? '🎬 Клип' : item.full_track_path ? '🎵 MP3' : '🖼 Кадр'}
                                {Number(item.lotto_start_sec) > 0 ? ` • с ${item.lotto_start_sec}с` : ''}
                              </div>
                            )}
                          </div>
                          <span className="text-xs text-blue-600 shrink-0">Заменить</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
