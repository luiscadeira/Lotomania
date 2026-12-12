import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  BookmarkPlus,
  CheckSquare,
  ClipboardCheck,
  Copy,
  Dices,
  Download,
  Flame,
  Grid3x3,
  Layers,
  Loader2,
  Lock,
  MessageCircle,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { BolaoRecord, ToastKind } from '../types/lotomania';
import type { MegaSenaSavedGame, MegaSenaTabId } from '../types/megasena';
import type { HistoricalDraw } from '../utils/analyzer';
import {
  syncClearMegaSenaGamesFromCloud,
  syncDeleteMegaSenaGameFromCloud,
  syncSaveMegaSenaGamesToCloud,
} from '../utils/cloudSync';
import { isCachedHistoryStale } from '../utils/historyCache';
import { downloadTextFile, formatCurrencyBRL } from '../utils/lotomania';
import {
  MEGASENA_MAX_BET,
  MEGASENA_MIN_BET,
  MEGASENA_SIMPLE_BET_PRICE,
  MEGASENA_TOTAL_NUMBERS,
  calcMegaSenaOfficialStats,
  evalMegaSenaOfficialGame,
  formatMegaSenaGameList,
  formatMegaSenaNum,
  generateMegaSenaFechamento,
  generateMegaSenaOfficialGame,
  getMegaSenaBetCount,
  getMegaSenaOfficialPrice,
  readStoredMegaSenaSavedGames,
  writeStoredMegaSenaSavedGames,
  type MegaSenaOfficialGenMode,
} from '../utils/megasena';
import {
  analyzeMegaSenaDraws,
  evalMegaSenaAltGameAgainstDraw,
  formatMegaSenaAltGameList,
  formatMegaSenaAltNum,
  readCachedMegaSenaHistory,
  readStoredMegaSenaAltSavedGames,
  writeCachedMegaSenaHistory,
  writeStoredMegaSenaAltSavedGames,
  type MegaSenaAltSavedGame,
} from '../utils/megasenaAlternativa';

type BrushMode = 'normal' | 'fixar' | 'excluir';
type StatsPeriod = 10 | 20 | 50 | 100 | 'all';
type StatsGridView = 'freq' | 'atraso' | 'ultimo';
type SavedFilter = 'todos' | 'oficial' | 'alternativa';

interface MegaSenaOfficialToolsProps {
  activeTab: Exclude<MegaSenaTabId, 'alternativa' | 'visao-geral'>;
  onChangeTab: (tab: MegaSenaTabId) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: ToastKind) => void;
  onAddBolao?: (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => void;
  onOpenBoloes?: () => void;
  onSavedCountChange?: (totalCount: number) => void;
}

function parseMegaSenaManualDraw(raw: string): number[] | null {
  const tokens = raw.match(/\d{1,2}/g);
  if (!tokens) return null;
  const set = new Set<number>();
  for (const t of tokens) {
    const n = Number.parseInt(t, 10);
    if (n >= 1 && n <= MEGASENA_TOTAL_NUMBERS) set.add(n);
  }
  if (set.size !== 6) return null;
  return Array.from(set).sort((a, b) => a - b);
}

export function MegaSenaOfficialTools({
  activeTab,
  onChangeTab,
  onCopyText,
  onNotify,
  onAddBolao,
  onOpenBoloes,
  onSavedCountChange,
}: MegaSenaOfficialToolsProps) {
  const isOnline = useOnlineStatus();

  // Official history (shared cache with Alternativa)
  const [cachedHistory, setCachedHistory] = useState(() => readCachedMegaSenaHistory());
  const [draws, setDraws] = useState<HistoricalDraw[]>(() => cachedHistory?.draws ?? []);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Saved games state (Official 6-20 + Alternativa 7-45)
  const [officialGames, setOfficialGames] = useState<MegaSenaSavedGame[]>(() =>
    readStoredMegaSenaSavedGames()
  );
  const [altGames, setAltGames] = useState<MegaSenaAltSavedGame[]>(() =>
    readStoredMegaSenaAltSavedGames()
  );

  // Volante state
  const [selected, setSelected] = useState<number[]>([]);
  const [fixed, setFixed] = useState<number[]>([]);
  const [excluded, setExcluded] = useState<number[]>([]);
  const [brushMode, setBrushMode] = useState<BrushMode>('normal');
  const [targetSize, setTargetSize] = useState<number>(6);
  const [genMode, setGenMode] = useState<MegaSenaOfficialGenMode>('equilibrado');
  const [fechamentoGames, setFechamentoGames] = useState<number[][]>([]);
  const [fechamentoCount, setFechamentoCount] = useState<number>(8);

  // Stats state
  const [statsWindow, setStatsWindow] = useState<StatsPeriod>(100);
  const [statsView, setStatsView] = useState<StatsGridView>('freq');

  // Conferidor state
  const [contestInput, setContestInput] = useState<string>(() =>
    draws[0]?.concurso ? String(draws[0].concurso) : ''
  );
  const [manualDrawInput, setManualDrawInput] = useState('');
  const [checkedDraw, setCheckedDraw] = useState<HistoricalDraw | null>(() => draws[0] ?? null);
  const [isLookingUpContest, setIsLookingUpContest] = useState(false);

  // Meus Jogos filter
  const [savedSearch, setSavedSearch] = useState('');
  const [savedFilter, setSavedFilter] = useState<SavedFilter>('todos');
  const [confirmClearSaved, setConfirmClearSaved] = useState(false);

  // Listen to cloud storage updates
  useEffect(() => {
    const handleStorageUpdate = () => {
      const nextOff = readStoredMegaSenaSavedGames();
      const nextAlt = readStoredMegaSenaAltSavedGames();
      setOfficialGames(nextOff);
      setAltGames(nextAlt);
      onSavedCountChange?.(nextOff.length + nextAlt.length);
    };
    window.addEventListener('loterias-storage-updated', handleStorageUpdate);
    return () => window.removeEventListener('loterias-storage-updated', handleStorageUpdate);
  }, [onSavedCountChange]);

  const syncTotalCount = useCallback(
    (nextOff: MegaSenaSavedGame[], nextAlt: MegaSenaAltSavedGame[]) => {
      onSavedCountChange?.(nextOff.length + nextAlt.length);
    },
    [onSavedCountChange]
  );

  const fetchOfficialHistory = useCallback(
    async (forceToast = false) => {
      if (!isOnline) {
        if (forceToast) onNotify('Você está offline. Exibindo cache local.', 'warning');
        return;
      }
      setIsLoadingHistory(true);
      try {
        const url = forceToast
          ? `/api/megasena/historico?limit=all&refresh=1&_t=${Date.now()}`
          : '/api/megasena/historico?limit=all';
        const res = await fetch(url, { cache: 'no-store' });
        const json = (await res.json().catch(() => null)) as {
          concursos?: HistoricalDraw[];
          fonte?: string;
          atualizadoEm?: string;
          error?: string;
        } | null;
        if (!res.ok || !json || !Array.isArray(json.concursos)) {
          if (forceToast) onNotify(json?.error ?? 'Erro ao carregar histórico.', 'warning');
          return;
        }
        const fonte = json.fonte ?? 'Histórico oficial Mega-Sena (Caixa)';
        const updatedAt = json.atualizadoEm ?? new Date().toISOString();
        const nextCache = { draws: json.concursos, fonte, fetchedAt: updatedAt };
        setDraws(json.concursos);
        setCachedHistory(nextCache);
        writeCachedMegaSenaHistory(nextCache);
        if (!checkedDraw && json.concursos[0]) {
          setCheckedDraw(json.concursos[0]);
          setContestInput(String(json.concursos[0].concurso));
        }
        if (forceToast) {
          onNotify(
            `Mega-Sena sincronizada (${json.concursos.length.toLocaleString('pt-BR')} sorteios).`,
            'success'
          );
        }
      } catch {
        if (forceToast) onNotify('Falha ao buscar histórico da Mega-Sena.', 'warning');
      } finally {
        setIsLoadingHistory(false);
      }
    },
    [checkedDraw, isOnline, onNotify]
  );

  useEffect(() => {
    if (!isOnline) return;
    const staleCheck = cachedHistory
      ? isCachedHistoryStale({
          draws: cachedHistory.draws,
          fonte: cachedHistory.fonte,
          atualizadoEm: cachedHistory.fetchedAt,
        })
      : true;
    if (draws.length === 0 || staleCheck) {
      void fetchOfficialHistory(false);
    }
  }, [cachedHistory, draws.length, fetchOfficialHistory, isOnline]);

  // Derived volante stats
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const fixedSet = useMemo(() => new Set(fixed), [fixed]);
  const excludedSet = useMemo(() => new Set(excluded), [excluded]);
  const volanteStats = useMemo(() => calcMegaSenaOfficialStats(selected), [selected]);

  const officialBetPrice = useMemo(
    () =>
      selected.length >= MEGASENA_MIN_BET && selected.length <= MEGASENA_MAX_BET
        ? getMegaSenaOfficialPrice(selected.length, MEGASENA_SIMPLE_BET_PRICE)
        : null,
    [selected.length]
  );

  const handleCellClick = (n: number) => {
    if (brushMode === 'normal') {
      if (excludedSet.has(n)) {
        onNotify(`Dezena ${formatMegaSenaNum(n)} está excluída.`, 'warning');
        return;
      }
      if (fixedSet.has(n)) {
        onNotify(`Dezena ${formatMegaSenaNum(n)} está fixada.`, 'info');
        return;
      }
      setSelected((prev) => {
        if (prev.includes(n)) return prev.filter((x) => x !== n);
        if (prev.length >= MEGASENA_MAX_BET) {
          onNotify('Aposta oficial permite no máximo 20 dezenas.', 'warning');
          return prev;
        }
        return [...prev, n].sort((a, b) => a - b);
      });
      return;
    }

    if (brushMode === 'fixar') {
      if (fixedSet.has(n)) {
        setFixed((prev) => prev.filter((x) => x !== n));
        return;
      }
      setExcluded((prev) => prev.filter((x) => x !== n));
      setFixed((prev) => [...prev, n].sort((a, b) => a - b));
      setSelected((prev) => (prev.includes(n) ? prev : [...prev, n].sort((a, b) => a - b)));
      return;
    }

    // Excluir
    if (excludedSet.has(n)) {
      setExcluded((prev) => prev.filter((x) => x !== n));
      return;
    }
    setFixed((prev) => prev.filter((x) => x !== n));
    setSelected((prev) => prev.filter((x) => x !== n));
    setExcluded((prev) => [...prev, n].sort((a, b) => a - b));
  };

  const handleGenerateVolante = (modeOverride?: MegaSenaOfficialGenMode) => {
    const mode = modeOverride ?? genMode;
    const nums = generateMegaSenaOfficialGame(targetSize, mode, fixed, excluded, draws);
    setSelected(nums);
    setFechamentoGames([]);
    onNotify(`Jogo de ${nums.length} dezenas gerado (${mode}).`, 'success');
  };

  const handleGenerateFechamento = () => {
    if (selected.length < 7) {
      onNotify('Selecione ao menos 7 dezenas no volante para desdobrar em jogos de 6 nº.', 'warning');
      return;
    }
    const tickets = generateMegaSenaFechamento(selected, fechamentoCount);
    setFechamentoGames(tickets);
    onNotify(
      `Fechamento econômico gerado: ${tickets.length} jogo(s) de 6 dezenas a partir das ${selected.length} escolhidas.`,
      'success'
    );
  };

  const saveOfficialGameList = (
    items: { titulo: string; nums: number[]; origin: MegaSenaSavedGame['origin']; nota?: string }[]
  ) => {
    const existingSigs = new Set(
      officialGames.map((g) => [...g.nums].sort((a, b) => a - b).join(','))
    );
    const toAdd: MegaSenaSavedGame[] = [];
    const now = new Date().toISOString();

    for (const item of items) {
      const sorted = [...item.nums].sort((a, b) => a - b);
      if (sorted.length < MEGASENA_MIN_BET || sorted.length > MEGASENA_MAX_BET) continue;
      const sig = sorted.join(',');
      if (existingSigs.has(sig)) continue;
      existingSigs.add(sig);
      toAdd.push({
        id: `ms-of-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${toAdd.length}`,
        titulo: item.titulo,
        nums: sorted,
        stake: getMegaSenaOfficialPrice(sorted.length, MEGASENA_SIMPLE_BET_PRICE),
        origin: item.origin,
        nota: item.nota,
        createdAt: now,
      });
    }

    if (toAdd.length === 0) {
      onNotify('Este(s) jogo(s) já está(ão) salvo(s) em Meus Jogos.', 'info');
      return;
    }

    const next = [...toAdd, ...officialGames];
    setOfficialGames(next);
    writeStoredMegaSenaSavedGames(next);
    syncTotalCount(next, altGames);
    syncSaveMegaSenaGamesToCloud(
      toAdd.map((g) => ({
        id: g.id,
        titulo: g.titulo,
        nums: g.nums,
        stake: g.stake ?? getMegaSenaOfficialPrice(g.nums.length),
        kind: 'oficial' as const,
        origin: g.origin,
        nota: g.nota,
        createdAt: g.createdAt,
      }))
    );
    onNotify(
      toAdd.length === 1
        ? `"${toAdd[0].titulo}" salvo em Meus Jogos.`
        : `${toAdd.length} jogo(s) oficial(is) salvo(s) em Meus Jogos.`,
      'success'
    );
  };

  const handleSaveCurrentVolante = () => {
    if (selected.length < MEGASENA_MIN_BET || selected.length > MEGASENA_MAX_BET) {
      onNotify('Selecione entre 6 e 20 dezenas para salvar como jogo oficial.', 'warning');
      return;
    }
    saveOfficialGameList([
      {
        titulo: `Mega-Sena Caixa (${selected.length} nº)`,
        nums: selected,
        origin: genMode === 'surpresinha' ? 'surpresinha' : genMode === 'equilibrado' ? 'equilibrado' : 'manual',
        nota: `Aposta oficial ${getMegaSenaBetCount(selected.length)} combinação(ões) · ${formatCurrencyBRL(
          getMegaSenaOfficialPrice(selected.length)
        )}`,
      },
    ]);
  };

  const handleDeleteOfficialGame = (id: string) => {
    const next = officialGames.filter((g) => g.id !== id);
    setOfficialGames(next);
    writeStoredMegaSenaSavedGames(next);
    syncTotalCount(next, altGames);
    syncDeleteMegaSenaGameFromCloud(id);
    onNotify('Jogo oficial removido.', 'info');
  };

  const handleDeleteAltGame = (id: string) => {
    const next = altGames.filter((g) => g.id !== id);
    setAltGames(next);
    writeStoredMegaSenaAltSavedGames(next);
    syncTotalCount(officialGames, next);
    syncDeleteMegaSenaGameFromCloud(id);
    onNotify('Jogo Alternativa removido.', 'info');
  };

  const handleClearAllSaved = () => {
    const allIds = [...officialGames.map((g) => g.id), ...altGames.map((g) => g.id)];
    setOfficialGames([]);
    setAltGames([]);
    writeStoredMegaSenaSavedGames([]);
    writeStoredMegaSenaAltSavedGames([]);
    syncTotalCount([], []);
    syncClearMegaSenaGamesFromCloud(allIds);
    setConfirmClearSaved(false);
    onNotify('Todos os jogos salvos da Mega-Sena foram removidos.', 'info');
  };

  // Stats calculation
  const analysis = useMemo(
    () => analyzeMegaSenaDraws(draws, statsWindow),
    [draws, statsWindow]
  );

  // Contest lookup for Conferidor
  const handleLookupContest = async (concurso?: number) => {
    if (concurso !== undefined) {
      const local = draws.find((d) => d.concurso === concurso);
      if (local) {
        setCheckedDraw(local);
        setContestInput(String(local.concurso));
        return;
      }
    }
    if (!isOnline) {
      onNotify('Você está offline. Use o cache local ou informe as 6 dezenas manualmente.', 'warning');
      return;
    }
    setIsLookingUpContest(true);
    try {
      const url =
        concurso !== undefined
          ? `/api/megasena/resultado?concurso=${encodeURIComponent(String(concurso))}`
          : '/api/megasena/resultado?refresh=1';
      const res = await fetch(url, { cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as {
        concurso?: number;
        data?: string;
        dezenas?: number[];
        error?: string;
      } | null;
      if (!res.ok || !data || typeof data.concurso !== 'number' || !Array.isArray(data.dezenas)) {
        onNotify(data?.error ?? 'Concurso da Mega-Sena não encontrado.', 'warning');
        return;
      }
      const nextDraw: HistoricalDraw = {
        concurso: data.concurso,
        data: data.data ?? '',
        dezenas: [...data.dezenas].sort((a, b) => a - b),
      };
      setCheckedDraw(nextDraw);
      setContestInput(String(nextDraw.concurso));
      onNotify(`Concurso ${nextDraw.concurso} carregado.`, 'success');
    } catch {
      onNotify('Erro de conexão ao consultar concurso.', 'warning');
    } finally {
      setIsLookingUpContest(false);
    }
  };

  const handleApplyManualDraw = () => {
    const parsed = parseMegaSenaManualDraw(manualDrawInput);
    if (!parsed) {
      onNotify('Informe exatamente 6 dezenas válidas entre 01 e 60.', 'warning');
      return;
    }
    setCheckedDraw({
      concurso: 0,
      data: new Date().toLocaleDateString('pt-BR'),
      dezenas: parsed,
    });
    onNotify('Sorteio manual aplicado no Conferidor.', 'success');
  };

  // Conferidor evaluation across Official & Alternativa saved games (plus current Volante if >= 6)
  const conferidorSummary = useMemo(() => {
    if (!checkedDraw) return null;
    const drawNums = checkedDraw.dezenas;

    const officialEval = officialGames.map((g) => ({
      game: g,
      ev: evalMegaSenaOfficialGame(g.nums, drawNums),
      cost: g.stake ?? getMegaSenaOfficialPrice(g.nums.length),
    }));

    const altEval = altGames.map((g) => ({
      game: g,
      ev: evalMegaSenaAltGameAgainstDraw(g, checkedDraw),
    }));

    const volanteEval =
      selected.length >= MEGASENA_MIN_BET && selected.length <= MEGASENA_MAX_BET
        ? evalMegaSenaOfficialGame(selected, drawNums)
        : null;

    let senaTotal = 0;
    let quinaTotal = 0;
    let quadraTotal = 0;
    let totalCostOfficial = 0;
    let totalCostAlt = 0;
    let totalPrizeAlt = 0;
    let winnersCount = 0;

    for (const r of officialEval) {
      totalCostOfficial += r.cost;
      senaTotal += r.ev.senaTickets;
      quinaTotal += r.ev.quinaTickets;
      quadraTotal += r.ev.quadraTickets;
      if (r.ev.hasPrize) winnersCount++;
    }
    for (const r of altEval) {
      totalCostAlt += r.game.stake;
      totalPrizeAlt += r.ev.prize;
      if (r.ev.hasPrize) winnersCount++;
    }

    return {
      officialEval,
      altEval,
      volanteEval,
      senaTotal,
      quinaTotal,
      quadraTotal,
      totalCostOfficial,
      totalCostAlt,
      totalPrizeAlt,
      winnersCount,
    };
  }, [altGames, checkedDraw, officialGames, selected]);

  // ==================== VIEW: VOLANTE (01–60) ====================
  if (activeTab === 'volante') {
    return (
      <div className="space-y-5">
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#141923] dark:text-white flex items-center gap-2">
                <Grid3x3 className="h-5 w-5 text-[#009E4C] dark:text-emerald-400" aria-hidden="true" />
                <span>Volante Oficial · Mega-Sena (01 a 60)</span>
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {selected.length} selecionada(s) · Meta de {targetSize} dezenas ·{' '}
                {officialBetPrice !== null
                  ? `Custo Caixa: ${formatCurrencyBRL(officialBetPrice)} (${getMegaSenaBetCount(
                      selected.length
                    ).toLocaleString('pt-BR')} aposta${getMegaSenaBetCount(selected.length) === 1 ? '' : 's'})`
                  : 'Escolha de 6 a 20 dezenas'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                {(
                  [
                    { id: 'normal', label: 'Marcar' },
                    { id: 'fixar', label: `Fixar (${fixed.length})` },
                    { id: 'excluir', label: `Excluir (${excluded.length})` },
                  ] as const
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBrushMode(b.id)}
                    className={`px-2.5 py-1.5 font-semibold rounded-md transition-colors whitespace-nowrap ${
                      brushMode === b.id
                        ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={selected.length === 0 && fixed.length === 0 && excluded.length === 0}
                onClick={() => {
                  setSelected([]);
                  setFixed([]);
                  setExcluded([]);
                  setFechamentoGames([]);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:text-rose-600 disabled:opacity-45 rounded-lg whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpar</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Matrix 6x10 */}
            <div className="lg:col-span-7 space-y-3">
              <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 sm:gap-2">
                {Array.from({ length: MEGASENA_TOTAL_NUMBERS }, (_, i) => i + 1).map((n) => {
                  const isFixed = fixedSet.has(n);
                  const isExcluded = excludedSet.has(n);
                  const isSelected = selectedSet.has(n);
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => handleCellClick(n)}
                      className={`relative min-h-[44px] rounded-lg border font-mono text-sm font-bold tabular-nums transition-colors ${
                        isExcluded
                          ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-400 line-through'
                          : isFixed
                            ? 'bg-[#047857] border-[#065F46] text-white ring-2 ring-amber-400/80'
                            : isSelected
                              ? 'bg-[#009E4C] border-[#007D3C] text-white'
                              : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-[#141923] dark:text-slate-100 hover:border-[#009E4C]'
                      }`}
                    >
                      {formatMegaSenaNum(n)}
                      {isFixed && (
                        <Lock
                          className="absolute top-0.5 right-0.5 h-2.5 w-2.5 text-amber-200"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Balance strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs tabular-nums">
                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Par / Ímpar</div>
                  <div className="font-mono font-bold text-[#141923] dark:text-white">
                    {volanteStats.pares} / {volanteStats.impares}
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">01-30 / 31-60</div>
                  <div className="font-mono font-bold text-[#141923] dark:text-white">
                    {volanteStats.baixas} / {volanteStats.altas}
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Soma</div>
                  <div className="font-mono font-bold text-[#141923] dark:text-white">
                    {volanteStats.soma}
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Moldura / Primos</div>
                  <div className="font-mono font-bold text-[#141923] dark:text-white">
                    {volanteStats.moldura} / {volanteStats.primos}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1 bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Quadrantes</div>
                  <div className="font-mono font-bold text-[#141923] dark:text-white">
                    {volanteStats.quadrantes.join('-')}
                  </div>
                </div>
              </div>
            </div>

            {/* Generator & Fechamento Controls */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 space-y-3">
                <div className="text-xs font-bold text-[#141923] dark:text-white">
                  Gerador Oficial Caixa (6 a 20 dezenas)
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="block">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Qtd. dezenas
                    </span>
                    <select
                      value={targetSize}
                      onChange={(e) => setTargetSize(Number(e.target.value))}
                      className="w-full px-2.5 py-2 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-semibold"
                    >
                      {Array.from({ length: 15 }, (_, i) => i + 6).map((sz) => (
                        <option key={sz} value={sz}>
                          {sz} dezenas ({formatCurrencyBRL(getMegaSenaOfficialPrice(sz))})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Estratégia
                    </span>
                    <select
                      value={genMode}
                      onChange={(e) => setGenMode(e.target.value as MegaSenaOfficialGenMode)}
                      className="w-full px-2.5 py-2 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-lg font-semibold"
                    >
                      <option value="equilibrado">Equilibrado</option>
                      <option value="quentes">Mais quentes</option>
                      <option value="atrasadas">Mais atrasadas</option>
                      <option value="surpresinha">Surpresinha</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleGenerateVolante()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#009E4C] hover:bg-[#007D3C] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Dices className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Gerar no Volante</span>
                  </button>
                  <button
                    type="button"
                    disabled={selected.length < MEGASENA_MIN_BET}
                    onClick={handleSaveCurrentVolante}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#009E4C] dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Salvar Jogo</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={selected.length === 0}
                    onClick={() =>
                      onCopyText(
                        formatMegaSenaGameList(selected),
                        'Dezenas da Mega-Sena copiadas'
                      )
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 disabled:opacity-45 rounded-lg"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copiar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTab('conferidor')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Conferir no Concurso</span>
                  </button>
                </div>
              </div>

              {/* Economic Fechamento box */}
              <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#141923] dark:text-white flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-[#009E4C]" aria-hidden="true" />
                    <span>Desdobramento Econômico (6 nº)</span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    Pool: {selected.length} nº
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Marque de 7 a 20 dezenas no volante e gere jogos simples de 6 dezenas (R$ 5,00 cada) distribuindo todas as escolhidas.
                </p>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs">
                    <span className="text-slate-600 dark:text-slate-300">Jogos:</span>
                    <input
                      type="number"
                      min={2}
                      max={30}
                      value={fechamentoCount}
                      onChange={(e) =>
                        setFechamentoCount(Math.max(2, Math.min(30, Number(e.target.value) || 6)))
                      }
                      className="w-16 px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={selected.length < 7}
                    onClick={handleGenerateFechamento}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#141923] dark:bg-emerald-700 hover:opacity-90 disabled:opacity-45 rounded-lg whitespace-nowrap"
                  >
                    <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Desdobrar em 6 nº</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {fechamentoGames.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs sm:text-sm font-bold text-[#141923] dark:text-white tabular-nums">
                  Fechamento Gerado: {fechamentoGames.length} bilhete(s) de 6 nº ·{' '}
                  {formatCurrencyBRL(fechamentoGames.length * MEGASENA_SIMPLE_BET_PRICE)}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    saveOfficialGameList(
                      fechamentoGames.map((nums, idx) => ({
                        titulo: `Desdobr. Mega-Sena #${idx + 1}`,
                        nums,
                        origin: 'fechamento',
                        nota: `Fechamento de ${selected.length} dezenas`,
                      }))
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#009E4C] hover:bg-[#007D3C] rounded-lg"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Salvar Todos em Meus Jogos</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {fechamentoGames.map((nums, idx) => (
                  <div
                    key={nums.join('-')}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Jogo {idx + 1}
                      </div>
                      <div className="font-mono text-xs font-bold text-[#141923] dark:text-white tabular-nums">
                        {formatMegaSenaGameList(nums)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(formatMegaSenaGameList(nums), `Jogo ${idx + 1} copiado`)
                      }
                      className="p-1.5 text-slate-500 hover:text-[#009E4C] rounded"
                      aria-label={`Copiar Jogo ${idx + 1}`}
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    );
  }

  // ==================== VIEW: ESTATÍSTICAS ====================
  if (activeTab === 'analisador') {
    const latestSet = new Set(draws[0]?.dezenas ?? []);
    return (
      <div className="space-y-5">
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#141923] dark:text-white flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#009E4C] dark:text-emerald-400" aria-hidden="true" />
                <span>Estatísticas Oficiais · Mega-Sena (01 a 60)</span>
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {draws.length > 0
                  ? `Base oficial: ${draws.length.toLocaleString('pt-BR')} sorteios (até o conc. ${draws[0].concurso})`
                  : 'Carregando base oficial da Caixa...'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                {([10, 20, 50, 100, 'all'] as const).map((w) => (
                  <button
                    key={String(w)}
                    type="button"
                    onClick={() => setStatsWindow(w)}
                    className={`px-2.5 py-1 font-semibold rounded-md transition-colors ${
                      statsWindow === w
                        ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {w === 'all' ? 'Todos' : `${w} conc.`}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={isLoadingHistory}
                onClick={() => void fetchOfficialHistory(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#009E4C] dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded-lg whitespace-nowrap"
              >
                {isLoadingHistory ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Atualizar</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3">
              <div className="text-slate-500 dark:text-slate-400">Média Pares / Ímpares</div>
              <div className="text-base font-mono font-bold text-[#141923] dark:text-white mt-0.5">
                {analysis.avgPares.toFixed(1)} / {analysis.avgImpares.toFixed(1)}
              </div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3">
              <div className="text-slate-500 dark:text-slate-400">Média Soma (6 nº)</div>
              <div className="text-base font-mono font-bold text-[#141923] dark:text-white mt-0.5">
                {Math.round(analysis.avgSoma)}
              </div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3">
              <div className="text-slate-500 dark:text-slate-400">Mais sorteada</div>
              <div className="text-base font-mono font-bold text-[#009E4C] dark:text-emerald-400 mt-0.5">
                {analysis.hottest[0]
                  ? `${formatMegaSenaNum(analysis.hottest[0].num)} (${analysis.hottest[0].freq}×)`
                  : '—'}
              </div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3">
              <div className="text-slate-500 dark:text-slate-400">Maior atraso atual</div>
              <div className="text-base font-mono font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                {analysis.mostOverdue[0]
                  ? `${formatMegaSenaNum(analysis.mostOverdue[0].num)} (${analysis.mostOverdue[0].atraso} conc.)`
                  : '—'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              {(
                [
                  { id: 'freq', label: 'Frequência' },
                  { id: 'atraso', label: 'Atraso' },
                  { id: 'ultimo', label: 'Último Sorteio' },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setStatsView(v.id)}
                  className={`px-3 py-1 font-semibold rounded-md transition-colors ${
                    statsView === v.id
                      ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={analysis.hottest.length < 6}
                onClick={() => {
                  const top6 = analysis.hottest
                    .slice(0, 6)
                    .map((s) => s.num)
                    .sort((a, b) => a - b);
                  setSelected(top6);
                  onChangeTab('volante');
                  onNotify('6 dezenas mais quentes carregadas no Volante.', 'success');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#009E4C] hover:bg-[#007D3C] disabled:opacity-45 rounded-lg"
              >
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Enviar 6 Quentes ao Volante</span>
              </button>
              <button
                type="button"
                disabled={analysis.mostOverdue.length < 10}
                onClick={() => {
                  const top10 = analysis.mostOverdue
                    .slice(0, 10)
                    .map((s) => s.num)
                    .sort((a, b) => a - b);
                  setSelected(top10);
                  onChangeTab('volante');
                  onNotify('10 dezenas mais atrasadas carregadas no Volante para fechamento.', 'success');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg"
              >
                <span>Enviar 10 Atrasadas ao Volante</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 sm:gap-2">
            {analysis.numberStats.map((stat) => {
              const hotIntensity =
                analysis.maxFreq > analysis.minFreq
                  ? (stat.freq - analysis.minFreq) / (analysis.maxFreq - analysis.minFreq)
                  : 0.5;
              const isLatest = latestSet.has(stat.num);
              const highlight =
                statsView === 'ultimo'
                  ? isLatest
                  : statsView === 'atraso'
                    ? stat.atraso >= 15
                    : hotIntensity >= 0.7;

              return (
                <div
                  key={stat.num}
                  className={`rounded-lg border p-2 text-center tabular-nums ${
                    highlight
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#009E4C]/60 dark:border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/80'
                  }`}
                >
                  <div className="font-mono text-sm font-bold text-[#141923] dark:text-white">
                    {formatMegaSenaNum(stat.num)}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                    {statsView === 'atraso'
                      ? `${stat.atraso} atr`
                      : statsView === 'ultimo'
                        ? isLatest
                          ? 'Saiu'
                          : '—'
                        : `${stat.freq}×`}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Rankings */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { title: 'Top 10 Mais Quentes', list: analysis.hottest.slice(0, 10), unit: 'freq' as const },
            { title: 'Top 10 Mais Atrasadas', list: analysis.mostOverdue.slice(0, 10), unit: 'atraso' as const },
            { title: 'Top 10 Mais Frias', list: analysis.coldest.slice(0, 10), unit: 'freq' as const },
          ].map((col) => (
            <section
              key={col.title}
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5"
            >
              <h2 className="text-xs font-bold text-[#141923] dark:text-white">{col.title}</h2>
              <div className="flex flex-wrap gap-1.5">
                {col.list.map((s) => (
                  <span
                    key={s.num}
                    className="px-2 py-1 text-xs font-mono font-bold rounded bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[#141923] dark:text-slate-100 tabular-nums"
                  >
                    {formatMegaSenaNum(s.num)}{' '}
                    <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                      ({col.unit === 'atraso' ? `${s.atraso}a` : `${s.freq}×`})
                    </span>
                  </span>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    );
  }

  // ==================== VIEW: CONFERIDOR ====================
  if (activeTab === 'conferidor') {
    return (
      <div className="space-y-5">
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#141923] dark:text-white flex items-center gap-2">
                <CheckSquare className="h-5 w-5 text-[#009E4C] dark:text-emerald-400" aria-hidden="true" />
                <span>Conferidor Oficial · Mega-Sena (Sena, Quina e Quadra)</span>
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Apura seus jogos oficiais (6 a 20 dezenas com contagem múltipla de bilhetes) e jogos Alternativa.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={contestInput}
                onChange={(e) => setContestInput(e.target.value)}
                placeholder="Nº concurso"
                className="w-28 px-3 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800"
              />
              <button
                type="button"
                disabled={isLookingUpContest || !contestInput.trim()}
                onClick={() => void handleLookupContest(Number.parseInt(contestInput.trim(), 10))}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#009E4C] hover:bg-[#007D3C] disabled:opacity-45 rounded-lg"
              >
                {isLookingUpContest ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Buscar</span>
              </button>
              <button
                type="button"
                disabled={isLookingUpContest}
                onClick={() => void handleLookupContest(undefined)}
                className="px-3 py-1.5 text-xs font-semibold text-[#009E4C] dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded-lg"
              >
                Último
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <input
              type="text"
              value={manualDrawInput}
              onChange={(e) => setManualDrawInput(e.target.value)}
              placeholder="Ou digite 6 dezenas manualmente (ex: 04 12 23 35 48 59)"
              className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
            <button
              type="button"
              onClick={handleApplyManualDraw}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap"
            >
              Aplicar 6 dezenas
            </button>
          </div>

          {checkedDraw && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="text-xs font-bold text-[#141923] dark:text-white tabular-nums">
                  {checkedDraw.concurso > 0
                    ? `Concurso ${checkedDraw.concurso}${checkedDraw.data ? ` (${checkedDraw.data})` : ''}`
                    : `Sorteio Manual (${checkedDraw.data})`}
                </div>
                {onAddBolao && conferidorSummary && (officialGames.length > 0 || altGames.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      const totalCount = officialGames.length + altGames.length;
                      const totalCost =
                        conferidorSummary.totalCostOfficial + conferidorSummary.totalCostAlt;
                      onAddBolao({
                        titulo:
                          checkedDraw.concurso > 0
                            ? `Mega-Sena · Conc. ${checkedDraw.concurso}`
                            : 'Mega-Sena · Conferência',
                        modalidade: 'megasena',
                        concurso: checkedDraw.concurso > 0 ? String(checkedDraw.concurso) : '',
                        data: checkedDraw.data || new Date().toLocaleDateString('pt-BR'),
                        jogosCount: Math.max(1, totalCount),
                        incluirEspelho: false,
                        valorAposta:
                          totalCount > 0 ? Math.round((totalCost / totalCount) * 100) / 100 : 5,
                        premioRecebido: Math.round(conferidorSummary.totalPrizeAlt * 100) / 100,
                        participantes: [],
                        nota: `Mega-Sena (${officialGames.length} oficiais · ${altGames.length} Alternativa)`,
                      });
                      onOpenBoloes?.();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg whitespace-nowrap self-start sm:self-auto"
                  >
                    <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Lançar em Bolões e saldo</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5 font-mono text-xs tabular-nums">
                {checkedDraw.dezenas.map((n) => (
                  <span
                    key={n}
                    className="px-2.5 py-1 rounded-md bg-[#009E4C] text-white font-bold"
                  >
                    {formatMegaSenaNum(n)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {conferidorSummary && checkedDraw && (
            <div className="space-y-4">
              {conferidorSummary.volanteEval && (
                <div
                  className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    conferidorSummary.volanteEval.hasPrize
                      ? 'bg-[#F0FDF4] dark:bg-emerald-950/35 border-[#86EFAC] dark:border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div>
                    <span className="font-bold text-[#141923] dark:text-white">
                      Volante atual ({selected.length} nº):
                    </span>{' '}
                    <span className="font-mono font-bold text-[#009E4C] dark:text-emerald-400">
                      {conferidorSummary.volanteEval.hits} acerto(s)
                    </span>
                  </div>
                  <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    Sena: {conferidorSummary.volanteEval.senaTickets} · Quina:{' '}
                    {conferidorSummary.volanteEval.quinaTickets} · Quadra:{' '}
                    {conferidorSummary.volanteEval.quadraTickets}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3">
                  <div className="text-slate-500 dark:text-slate-400">Jogos conferidos</div>
                  <div className="text-base font-bold text-[#141923] dark:text-white">
                    {officialGames.length + altGames.length} ({conferidorSummary.winnersCount} premiado
                    {conferidorSummary.winnersCount === 1 ? '' : 's'})
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3">
                  <div className="text-slate-500 dark:text-slate-400">Oficiais (Sena / Quina / Quadra)</div>
                  <div className="text-base font-mono font-bold text-[#141923] dark:text-white">
                    {conferidorSummary.senaTotal} / {conferidorSummary.quinaTotal} /{' '}
                    {conferidorSummary.quadraTotal}
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3">
                  <div className="text-slate-500 dark:text-slate-400">Custo acumulado</div>
                  <div className="text-base font-mono font-bold text-[#141923] dark:text-white">
                    {formatCurrencyBRL(
                      conferidorSummary.totalCostOfficial + conferidorSummary.totalCostAlt
                    )}
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3">
                  <div className="text-slate-500 dark:text-slate-400">Prêmio Alternativa apurado</div>
                  <div className="text-base font-mono font-bold text-[#15803D] dark:text-emerald-400">
                    {formatCurrencyBRL(conferidorSummary.totalPrizeAlt)}
                  </div>
                </div>
              </div>

              {officialGames.length === 0 && altGames.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Salve jogos no Volante ou na Alternativa para conferi-los em lote aqui.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {conferidorSummary.officialEval.map(({ game, ev }) => {
                    const drawSet = new Set(checkedDraw.dezenas);
                    return (
                      <div
                        key={game.id}
                        className={`rounded-xl border p-3.5 space-y-2 ${
                          ev.hasPrize
                            ? 'bg-[#F0FDF4] dark:bg-emerald-950/35 border-[#86EFAC] dark:border-emerald-700'
                            : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[#141923] dark:text-white truncate">
                            {game.titulo}
                          </span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              ev.hasPrize
                                ? 'text-[#15803D] dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {ev.hits} acerto(s)
                            {ev.senaTickets > 0
                              ? ` · ${ev.senaTickets} Sena`
                              : ev.quinaTickets > 0
                                ? ` · ${ev.quinaTickets} Quina`
                                : ev.quadraTickets > 0
                                  ? ` · ${ev.quadraTickets} Quadra`
                                  : ''}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1 font-mono text-xs tabular-nums">
                          {game.nums.map((n) => (
                            <span
                              key={n}
                              className={`px-1.5 py-0.5 rounded border font-bold ${
                                drawSet.has(n)
                                  ? 'bg-[#009E4C] border-[#007D3C] text-white'
                                  : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {formatMegaSenaNum(n)}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {conferidorSummary.altEval.map(({ game, ev }) => {
                    const drawSet = new Set(checkedDraw.dezenas);
                    return (
                      <div
                        key={game.id}
                        className={`rounded-xl border p-3.5 space-y-2 ${
                          ev.hasPrize
                            ? 'bg-[#F0FDF4] dark:bg-emerald-950/35 border-[#86EFAC] dark:border-emerald-700'
                            : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[#141923] dark:text-white truncate">
                            {game.titulo} · Alternativa
                          </span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              ev.hasPrize
                                ? 'text-[#15803D] dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {ev.hits} acerto(s)
                            {ev.hasPrize ? ` · ${formatCurrencyBRL(ev.prize)}` : ''}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1 font-mono text-xs tabular-nums">
                          {game.nums.map((n) => (
                            <span
                              key={n}
                              className={`px-1.5 py-0.5 rounded border font-bold ${
                                drawSet.has(n)
                                  ? 'bg-[#009E4C] border-[#007D3C] text-white'
                                  : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {formatMegaSenaAltNum(n)}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    );
  }

  // ==================== VIEW: MEUS JOGOS ====================
  const combinedSaved = [
    ...officialGames.map((g) => ({
      kind: 'oficial' as const,
      id: g.id,
      titulo: g.titulo,
      nums: g.nums,
      stake: g.stake ?? getMegaSenaOfficialPrice(g.nums.length),
      nota: g.nota,
      createdAt: g.createdAt,
    })),
    ...altGames.map((g) => ({
      kind: 'alternativa' as const,
      id: g.id,
      titulo: g.titulo,
      nums: g.nums,
      stake: g.stake,
      nota: g.nota,
      createdAt: g.createdAt,
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const filteredSaved = combinedSaved.filter((item) => {
    if (savedFilter !== 'todos' && item.kind !== savedFilter) return false;
    if (savedSearch.trim()) {
      const q = savedSearch.trim().toLowerCase();
      return (
        item.titulo.toLowerCase().includes(q) ||
        (item.nota?.toLowerCase().includes(q) ?? false) ||
        item.nums.some((n) => formatMegaSenaNum(n).includes(q))
      );
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#141923] dark:text-white">
              Meus Jogos · Mega-Sena ({combinedSaved.length})
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
              {officialGames.length} jogo(s) oficial(is) Caixa (6 a 20 nº) · {altGames.length} Alternativa (7 a 45 nº)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeTab('conferidor')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#009E4C] hover:bg-[#007D3C] rounded-lg whitespace-nowrap"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Conferir Jogos</span>
            </button>
            <button
              type="button"
              disabled={filteredSaved.length === 0}
              onClick={() => {
                const txt = filteredSaved
                  .map(
                    (g, i) =>
                      `${i + 1}. ${g.titulo} (${formatCurrencyBRL(g.stake)}): ${formatMegaSenaAltGameList(
                        g.nums
                      )}`
                  )
                  .join('\n');
                downloadTextFile(
                  `megasena-meus-jogos-${new Date().toISOString().slice(0, 10)}.txt`,
                  txt
                );
                onNotify('Jogos da Mega-Sena exportados em .txt.', 'success');
              }}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 disabled:opacity-45 rounded-lg"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>.txt</span>
            </button>
            <button
              type="button"
              disabled={filteredSaved.length === 0}
              onClick={() => {
                const txt = filteredSaved
                  .map(
                    (g) =>
                      `*${g.titulo}* (${formatCurrencyBRL(g.stake)}): ${formatMegaSenaAltGameList(
                        g.nums
                      )}`
                  )
                  .join('\n');
                onCopyText(txt, 'Jogos da Mega-Sena copiados para WhatsApp');
              }}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 rounded-lg"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              type="text"
              value={savedSearch}
              onChange={(e) => setSavedSearch(e.target.value)}
              placeholder="Buscar por título ou dezena..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'oficial', label: 'Oficial Caixa' },
                  { id: 'alternativa', label: 'Alternativa' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSavedFilter(f.id)}
                  className={`px-2.5 py-1 font-semibold rounded-md transition-colors whitespace-nowrap ${
                    savedFilter === f.id
                      ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {combinedSaved.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearSaved(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Limpar tudo</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {filteredSaved.length === 0 ? (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <Bookmark className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
          <div className="text-sm font-bold text-[#141923] dark:text-white">
            Nenhum jogo da Mega-Sena encontrado
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            Monte e salve jogos pelo Volante Oficial (6 a 20 nº) ou pelo menu Alternativa (7 a 45 nº).
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onChangeTab('volante')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#009E4C] rounded-lg"
            >
              <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Abrir Volante</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('alternativa')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Abrir Alternativa</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredSaved.map((game) => (
            <div
              key={`${game.kind}-${game.id}`}
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#141923] dark:text-white truncate">
                    {game.titulo}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {game.kind === 'oficial' ? 'Oficial Caixa' : 'Alternativa'} ·{' '}
                    {game.nums.length} dezenas · Aposta {formatCurrencyBRL(game.stake)} ·{' '}
                    {new Date(game.createdAt).toLocaleDateString('pt-BR')}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1 font-mono text-xs tabular-nums">
                {game.nums.map((n) => (
                  <span
                    key={n}
                    className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[#141923] dark:text-slate-200 font-bold"
                  >
                    {formatMegaSenaAltNum(n)}
                  </span>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    onCopyText(formatMegaSenaAltGameList(game.nums), game.titulo)
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md"
                >
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>Copiar</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    game.kind === 'oficial'
                      ? handleDeleteOfficialGame(game.id)
                      : handleDeleteAltGame(game.id)
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>Excluir</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {confirmClearSaved && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-sm bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xl">
            <h4 className="text-base font-bold text-[#141923] dark:text-white">
              Limpar todos os jogos da Mega-Sena?
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Esta ação removerá todos os {combinedSaved.length} jogos salvos (Oficial e Alternativa).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearSaved(false)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleClearAllSaved}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
              >
                Sim, apagar tudo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
