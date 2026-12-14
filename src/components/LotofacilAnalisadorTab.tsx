import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookmarkPlus,
  Check,
  ClipboardCheck,
  Clock,
  Copy,
  Eye,
  Flame,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { ToastKind } from '../types/lotomania';
import type { HistoricalDraw } from '../utils/analyzer';
import { syncSaveLotofacilGamesToCloud } from '../utils/cloudSync';
import { isCachedHistoryStale } from '../utils/historyCache';
import {
  LOTINHA_FIBONACCI,
  LOTINHA_MOLDURA,
  LOTINHA_PRIMOS,
  LOTINHA_TOTAL_NUMBERS,
  formatLotinhaGameList,
  formatLotinhaNum,
  readCachedLotofacilHistory,
  writeCachedLotofacilHistory,
  type CachedLotofacilHistory,
} from '../utils/lotinha';
import {
  CAIXA_LOTOFACIL_PRICES,
  readStoredLotofacilSavedGames,
  writeStoredLotofacilSavedGames,
  type LotofacilSavedGame,
  type LotofacilGameOrigin,
} from '../utils/lotofacilSalvos';
import {
  DEFAULT_LOTOFACIL_FILTERS,
  LOTOFACIL_ANALYSIS_WINDOWS,
  LOTOFACIL_SMART_STRATEGIES,
  analyzeLotofacilPeriod,
  buildLotofacilRepeatMap,
  calcLotofacilQuickMetrics,
  computeLotofacilCycleAndPatterns,
  evaluateLotofacilGameOnDraws,
  generateLotofacilLineColSample,
  generateLotofacilSmartGames,
  getLotofacilCol,
  getLotofacilRow,
  type LotofacilAnalysisWindow,
  type LotofacilGeneratedGame,
  type LotofacilGeneratorFilters,
  type LotofacilSmartStrategyId,
} from '../utils/lotofacilAnalyzer';
import { LotofacilCyclePatternsSection } from './LotofacilCyclePatternsSection';
import { LotofacilDrawRepeatsSection } from './LotofacilDrawRepeatsSection';
import { LotofacilPoolAnalyzerSection } from './LotofacilPoolAnalyzerSection';

type GridViewMode = 'freq' | 'atraso' | 'frias';
type SidebarListTab = 'concursos' | 'jogos';

interface LotofacilAnalisadorTabProps {
  onSendToVolante: (
    nums: number[],
    label: string,
    scrollToFechamento?: boolean
  ) => void;
  onOpenDrawInConferidor: (draw: HistoricalDraw) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: ToastKind) => void;
  onSavedCountChange?: (count: number) => void;
}

function formatPtDec(n: number, digits = 1): string {
  return n.toFixed(digits).replace('.', ',');
}

function interpolateHex(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): string {
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * clamped);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * clamped);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * clamped);
  return `rgb(${r}, ${g}, ${b})`;
}

export function LotofacilAnalisadorTab({
  onSendToVolante,
  onOpenDrawInConferidor,
  onCopyText,
  onNotify,
  onSavedCountChange,
}: LotofacilAnalisadorTabProps) {
  const isOnline = useOnlineStatus();
  const [cachedInit] = useState<CachedLotofacilHistory | null>(() =>
    readCachedLotofacilHistory()
  );

  const [allDraws, setAllDraws] = useState<HistoricalDraw[]>(
    () => cachedInit?.draws ?? []
  );
  const [sourceLabel, setSourceLabel] = useState<string>(
    () => cachedInit?.fonte ?? ''
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [windowSize, setWindowSize] = useState<LotofacilAnalysisWindow>(100);
  const [gridView, setGridView] = useState<GridViewMode>('freq');
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);

  // Interactive grid overlays
  const [sidebarTab, setSidebarTab] = useState<SidebarListTab>('concursos');
  const [contestSearch, setContestSearch] = useState<string>('');
  const [plottedContest, setPlottedContest] = useState<HistoricalDraw | null>(null);
  const [plottedGameOverlay, setPlottedGameOverlay] = useState<{
    id: string;
    label: string;
    nums: number[];
    isCold?: boolean;
  } | null>(null);
  const [highlightedGroup, setHighlightedGroup] = useState<{
    label: string;
    nums: Set<number>;
    isCold?: boolean;
  } | null>(null);

  // Saved games from storage
  const [savedGames, setSavedGames] = useState<LotofacilSavedGame[]>(() =>
    readStoredLotofacilSavedGames()
  );

  // Smart Pattern Generator state
  const [strategyId, setStrategyId] = useState<LotofacilSmartStrategyId>(
    'equilibrado-tendencia'
  );
  const [genGameSize, setGenGameSize] = useState<number>(15);
  const [genCount, setGenCount] = useState<number>(3);
  const [avoidFullLatestRepeat, setAvoidFullLatestRepeat] = useState<boolean>(true);
  const [showFiltersPanel, setShowFiltersPanel] = useState<boolean>(false);
  const [filters, setFilters] = useState<LotofacilGeneratorFilters>(
    DEFAULT_LOTOFACIL_FILTERS
  );
  const [generatedGames, setGeneratedGames] = useState<LotofacilGeneratedGame[]>([]);

  const didAutoRefreshRef = useRef<boolean>(false);

  useEffect(() => {
    const syncSaved = () => {
      const next = readStoredLotofacilSavedGames();
      setSavedGames(next);
      onSavedCountChange?.(next.length);
    };
    window.addEventListener('loterias-storage-updated', syncSaved);
    return () => {
      window.removeEventListener('loterias-storage-updated', syncSaved);
    };
  }, [onSavedCountChange]);

  const fetchHistory = useCallback(
    async (forceRefresh = false) => {
      if (!isOnline) {
        if (forceRefresh) {
          onNotify('Você está offline. Exibindo concursos da Lotofácil em cache local.', 'warning');
        }
        return;
      }
      setIsLoading(true);
      setLoadError(null);
      try {
        const url = forceRefresh
          ? `/api/lotofacil/historico?limit=all&refresh=1&_t=${Date.now()}`
          : '/api/lotofacil/historico?limit=all';
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json || !Array.isArray(json.concursos)) {
          const msg =
            (json && typeof json.error === 'string' && json.error) ||
            'Não foi possível carregar o histórico oficial da Lotofácil agora.';
          setLoadError(msg);
          if (forceRefresh) onNotify(msg, 'warning');
          return;
        }
        const draws: HistoricalDraw[] = json.concursos;
        setAllDraws(draws);
        const fonte = typeof json.fonte === 'string' ? json.fonte : 'Base Caixa';
        const atualizadoEm =
          typeof json.atualizadoEm === 'string'
            ? json.atualizadoEm
            : new Date().toISOString();
        setSourceLabel(fonte);
        writeCachedLotofacilHistory(draws, fonte, atualizadoEm);
        if (forceRefresh) {
          onNotify(
            `Base da Lotofácil atualizada: ${draws.length.toLocaleString('pt-BR')} concursos.`,
            'success'
          );
        }
      } catch {
        const msg = 'Erro de conexão ao consultar o histórico oficial da Lotofácil.';
        setLoadError(msg);
        if (forceRefresh) onNotify(msg, 'warning');
      } finally {
        setIsLoading(false);
      }
    },
    [isOnline, onNotify]
  );

  useEffect(() => {
    if (didAutoRefreshRef.current) return;
    didAutoRefreshRef.current = true;
    const stale = isCachedHistoryStale(cachedInit);
    if ((!cachedInit || cachedInit.draws.length === 0 || stale) && isOnline) {
      void fetchHistory(false);
    }
  }, [cachedInit, fetchHistory, isOnline]);

  const activeDraws = useMemo(() => {
    if (windowSize === 'all') return allDraws;
    return allDraws.slice(0, windowSize);
  }, [allDraws, windowSize]);

  const analysis = useMemo(() => analyzeLotofacilPeriod(activeDraws), [activeDraws]);

  const repeatFromPrevMap = useMemo(
    () => buildLotofacilRepeatMap(allDraws),
    [allDraws]
  );

  const cyclePatterns = useMemo(
    () => computeLotofacilCycleAndPatterns(allDraws, activeDraws),
    [allDraws, activeDraws]
  );

  // Unified list of games for Sidebar ("Jogos")
  const sidebarGames = useMemo(() => {
    const items: {
      id: string;
      titulo: string;
      nums: number[];
      isGenerated: boolean;
    }[] = [];
    for (const g of generatedGames) {
      items.push({
        id: g.id,
        titulo: g.titulo,
        nums: g.nums,
        isGenerated: true,
      });
    }
    for (const s of savedGames) {
      items.push({
        id: s.id,
        titulo: s.titulo,
        nums: s.nums,
        isGenerated: false,
      });
    }
    return items;
  }, [generatedGames, savedGames]);

  const filteredContests = useMemo(() => {
    const q = contestSearch.trim().toLowerCase();
    const source = activeDraws;
    if (!q) return source.slice(0, 120);
    const numTokens = q.match(/\d{1,2}/g)?.map((t) => Number.parseInt(t, 10)) ?? [];
    return source
      .filter((d) => {
        if (String(d.concurso).includes(q)) return true;
        if (d.data.toLowerCase().includes(q)) return true;
        if (numTokens.length > 0 && q.includes(' ')) {
          return numTokens.every((n) => d.dezenas.includes(n));
        }
        return false;
      })
      .slice(0, 120);
  }, [activeDraws, contestSearch]);

  const contestOverlaySet = useMemo(
    () => (plottedContest ? new Set(plottedContest.dezenas) : null),
    [plottedContest]
  );

  const gameOverlaySet = useMemo(() => {
    if (plottedGameOverlay) return new Set(plottedGameOverlay.nums);
    if (highlightedGroup) return highlightedGroup.nums;
    return null;
  }, [plottedGameOverlay, highlightedGroup]);

  const overlapHitsCount = useMemo(() => {
    if (!contestOverlaySet || !gameOverlaySet) return null;
    let hits = 0;
    contestOverlaySet.forEach((n) => {
      if (gameOverlaySet.has(n)) hits++;
    });
    return hits;
  }, [contestOverlaySet, gameOverlaySet]);

  const activeGameOverlayLabel =
    plottedGameOverlay?.label ?? highlightedGroup?.label ?? null;
  const isColdOverlay =
    plottedGameOverlay?.isCold ?? highlightedGroup?.isCold ?? false;

  const latestDraw = allDraws[0] ?? null;
  const isLatestContestPlotted =
    latestDraw !== null && plottedContest?.concurso === latestDraw.concurso;

  const handleSaveOneGame = useCallback(
    (
      titulo: string,
      nums: number[],
      stake: number,
      origin: LotofacilGameOrigin,
      nota?: string
    ) => {
      const sorted = [...nums].sort((a, b) => a - b);
      const existing = readStoredLotofacilSavedGames();
      const sig = `${sorted.join(',')}|${stake}`;
      if (existing.some((g) => `${[...g.nums].sort((a, b) => a - b).join(',')}|${g.stake}` === sig)) {
        onNotify('Este jogo já está salvo em Meus Jogos.', 'info');
        return;
      }
      const created: LotofacilSavedGame = {
        id: `lf-ana-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        titulo,
        nums: sorted,
        stake,
        origin,
        nota,
        createdAt: new Date().toISOString(),
      };
      const next = [created, ...existing];
      writeStoredLotofacilSavedGames(next);
      syncSaveLotofacilGamesToCloud([created]);
      setSavedGames(next);
      onSavedCountChange?.(next.length);
      onNotify(`"${titulo}" salvo em Meus Jogos.`, 'success');
    },
    [onNotify, onSavedCountChange]
  );

  const handleSaveManyGames = useCallback(
    (
      games: {
        titulo: string;
        nums: number[];
        stake: number;
        origin: LotofacilGameOrigin;
        nota?: string;
      }[]
    ) => {
      if (games.length === 0) return;
      const existing = readStoredLotofacilSavedGames();
      const existingSigs = new Set(
        existing.map(
          (g) => `${[...g.nums].sort((a, b) => a - b).join(',')}|${g.stake}`
        )
      );
      const now = new Date().toISOString();
      const toAdd: LotofacilSavedGame[] = [];

      for (let i = 0; i < games.length; i++) {
        const g = games[i];
        const sorted = [...g.nums].sort((a, b) => a - b);
        const sig = `${sorted.join(',')}|${g.stake}`;
        if (existingSigs.has(sig)) continue;
        existingSigs.add(sig);
        toAdd.push({
          id: `lf-ana-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${i}`,
          titulo: g.titulo,
          nums: sorted,
          stake: g.stake,
          origin: g.origin,
          nota: g.nota,
          createdAt: now,
        });
      }

      if (toAdd.length === 0) {
        onNotify('Todos os jogos desta lista já estão salvos em Meus Jogos.', 'info');
        return;
      }

      const next = [...toAdd, ...existing];
      writeStoredLotofacilSavedGames(next);
      syncSaveLotofacilGamesToCloud(toAdd);
      setSavedGames(next);
      onSavedCountChange?.(next.length);
      onNotify(`${toAdd.length} jogo(s) salvo(s) em Meus Jogos.`, 'success');
    },
    [onNotify, onSavedCountChange]
  );

  const handleGenerateSmart = () => {
    if (allDraws.length === 0) {
      onNotify('Carregue o histórico oficial primeiro para gerar por padrões.', 'warning');
      return;
    }
    const games = generateLotofacilSmartGames({
      strategyId,
      count: genCount,
      gameSize: genGameSize,
      analysis,
      draws: activeDraws,
      avoidFullLatestRepeat,
      filters,
    });
    setGeneratedGames(games);
    const meta = LOTOFACIL_SMART_STRATEGIES.find((s) => s.id === strategyId);
    onNotify(
      `${games.length} jogo(s) gerado(s) com "${meta?.label ?? strategyId}".`,
      'success'
    );
  };

  const inspectedStat =
    inspectedNum !== null ? analysis.numberStats[inspectedNum - 1] ?? null : null;

  const latestDrawSet = useMemo(
    () => (latestDraw ? new Set(latestDraw.dezenas) : null),
    [latestDraw]
  );

  // Max deviation for Row/Col density bars
  const maxRowColDev = useMemo(() => {
    let m = 5;
    for (const r of analysis.rowStats) m = Math.max(m, Math.abs(r.deviationPct));
    for (const c of analysis.colStats) m = Math.max(m, Math.abs(c.deviationPct));
    return m;
  }, [analysis.rowStats, analysis.colStats]);

  return (
    <div className="space-y-6">
      {/* TOP CONTROL BAR + KPI STRIP */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <BarChart3 className="h-5 w-5 text-[#7E22CE] dark:text-purple-400" aria-hidden="true" />
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100">
                Analisador Estatístico Lotofácil
              </h1>
              {!isOnline && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800/70">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  Offline
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
              {allDraws.length > 0 ? (
                <>
                  Base ativa:{' '}
                  <strong className="font-mono text-[#141923] dark:text-slate-100">
                    {allDraws.length.toLocaleString('pt-BR')}
                  </strong>{' '}
                  concursos (conc.{' '}
                  <span className="font-mono">
                    {allDraws[allDraws.length - 1].concurso}–{allDraws[0].concurso}
                  </span>
                  {sourceLabel ? ` · ${sourceLabel}` : ''})
                </>
              ) : (
                'Carregue o histórico oficial da Lotofácil para analisar frequências, atrasos, ciclos e padrões.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Window selector */}
            <div
              role="group"
              aria-label="Janela de concursos"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-0.5 overflow-x-auto max-w-full"
            >
              {LOTOFACIL_ANALYSIS_WINDOWS.map((opt) => {
                const active = windowSize === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => setWindowSize(opt.value)}
                    className={`px-2.5 py-1.5 text-xs font-mono font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#7E22CE] text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void fetchHistory(true)}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{allDraws.length > 0 ? 'Atualizar base' : 'Carregar histórico oficial'}</span>
            </button>
          </div>
        </div>

        {loadError && allDraws.length === 0 && (
          <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg px-3.5 py-2.5">
            {loadError}
          </div>
        )}

        {/* 4-column hairline KPI strip */}
        {analysis.drawCount > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="pr-3 sm:pr-4 pb-3 lg:pb-0 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Média Pares / Ímpares
              </div>
              <div className="mt-1 font-mono tabular-nums text-lg sm:text-xl font-bold text-[#141923] dark:text-slate-100">
                {formatPtDec(analysis.avgPares)} / {formatPtDec(analysis.avgImpares)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                Top: {analysis.topParitySplits[0]?.label ?? '—'} ({analysis.topParitySplits[0] ? `${formatPtDec(analysis.topParitySplits[0].pct, 0)}%` : '—'})
              </div>
            </div>

            <div className="pl-3 sm:pl-4 lg:px-4 pb-3 lg:pb-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Moldura / Miolo
              </div>
              <div className="mt-1 font-mono tabular-nums text-lg sm:text-xl font-bold text-[#141923] dark:text-slate-100">
                {formatPtDec(analysis.avgMoldura)} / {formatPtDec(analysis.avgMiolo)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                16 borda · 9 centro (ref. 9,6 / 5,4)
              </div>
            </div>

            <div className="pr-3 sm:pr-4 lg:px-4 pt-3 lg:pt-0 border-r border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Primos / Fibonacci
              </div>
              <div className="mt-1 font-mono tabular-nums text-lg sm:text-xl font-bold text-[#141923] dark:text-slate-100">
                {formatPtDec(analysis.avgPrimos)} / {formatPtDec(analysis.avgFibonacci)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                9 primos · 7 fibonacci no volante
              </div>
            </div>

            <div className="pl-3 sm:pl-4 pt-3 lg:pt-0">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Repetidas / Soma média
              </div>
              <div className="mt-1 font-mono tabular-nums text-lg sm:text-xl font-bold text-[#141923] dark:text-slate-100">
                {analysis.avgRepetidas !== null ? formatPtDec(analysis.avgRepetidas) : '—'}
                <span className="text-slate-300 mx-1.5">·</span>
                {Math.round(analysis.avgSoma)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                Seq. máx. média: {formatPtDec(analysis.avgMaxSequencia)} nº seguidos
              </div>
            </div>
          </div>
        )}
      </section>

      {analysis.drawCount === 0 ? (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
          <BarChart3 className="h-9 w-9 text-[#7E22CE] mx-auto" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#141923] dark:text-slate-100">
            Nenhum concurso carregado ainda
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Clique em &ldquo;Carregar histórico oficial&rdquo; acima para baixar todos os concursos da Lotofácil e liberar o mapa de calor, ciclos, repetidas e gerador inteligente.
          </p>
        </section>
      ) : (
        <>
          {/* MAIN 2-COLUMN SPLIT: 5x5 MATRIX + OVERLAY SIDEBAR */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT: 5x5 INTERACTIVE HEATMAP MATRIX */}
            <section className="lg:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <h2 className="text-base font-bold text-[#141923] dark:text-slate-100">
                    Grade das dezenas (01–25)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Toque em qualquer dezena para inspecionar estatísticas detalhadas.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-0.5">
                    {(
                      [
                        { id: 'freq', label: 'Frequência' },
                        { id: 'atraso', label: 'Atraso' },
                        { id: 'frias', label: 'Frias' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setGridView(m.id)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                          gridView === m.id
                            ? 'bg-[#7E22CE] text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {latestDraw && (
                    <button
                      type="button"
                      onClick={() =>
                        setPlottedContest((prev) =>
                          prev?.concurso === latestDraw.concurso ? null : latestDraw
                        )
                      }
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                        isLatestContestPlotted
                          ? 'bg-[#15803D] text-white border-[#166534]'
                          : 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#15803D] dark:text-emerald-400 border-[#86EFAC] dark:border-emerald-700/70'
                      }`}
                    >
                      Último ({latestDraw.concurso})
                    </button>
                  )}

                  {(plottedContest || plottedGameOverlay || highlightedGroup) && (
                    <button
                      type="button"
                      onClick={() => {
                        setPlottedContest(null);
                        setPlottedGameOverlay(null);
                        setHighlightedGroup(null);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400"
                      title="Limpar sobreposição da grade"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Limpar
                    </button>
                  )}
                </div>
              </div>

              {/* Active overlay banner */}
              {(plottedContest || activeGameOverlayLabel) && (
                <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {plottedContest && (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D] dark:text-emerald-400">
                        <span className="h-2 w-2 rounded-full bg-[#15803D]" />
                        Conc. {plottedContest.concurso} ({plottedContest.data})
                      </span>
                    )}
                    {activeGameOverlayLabel && (
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          isColdOverlay
                            ? 'text-[#1D4ED8] dark:text-blue-400'
                            : 'text-[#7E22CE] dark:text-purple-400'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            isColdOverlay ? 'bg-[#1D4ED8]' : 'bg-[#7E22CE]'
                          }`}
                        />
                        {activeGameOverlayLabel}
                      </span>
                    )}
                  </div>
                  {overlapHitsCount !== null && (
                    <span
                      className={`font-mono font-bold tabular-nums px-2 py-0.5 rounded ${
                        overlapHitsCount >= 11
                          ? 'bg-[#15803D] text-white'
                          : 'bg-slate-200 dark:bg-slate-700 text-[#141923] dark:text-slate-100'
                      }`}
                    >
                      {overlapHitsCount} acerto(s)
                      {overlapHitsCount >= 11 ? ' · Premiado!' : ''}
                    </span>
                  )}
                </div>
              )}

              {/* 5x5 Interactive Grid (01..25) */}
              <div className="grid grid-cols-5 gap-1.5 sm:gap-2 max-w-[440px] mx-auto">
                {analysis.numberStats.map((stat) => {
                  const n = stat.num;
                  const inContest = contestOverlaySet?.has(n) ?? false;
                  const inGame = gameOverlaySet?.has(n) ?? false;
                  const isBoth = inContest && inGame;
                  const isInspected = inspectedNum === n;

                  const freqRange = Math.max(1, analysis.maxFreq - analysis.minFreq);
                  const atrasoRange = Math.max(1, analysis.maxAtrasoAtual);
                  const freqNorm = (stat.freq - analysis.minFreq) / freqRange;
                  const atrasoNorm = stat.atraso / atrasoRange;
                  const coldNorm = stat.coldScore / 100;

                  let bgColor: string | undefined;
                  let textClass = 'text-[#141923] dark:text-slate-100';

                  if (isBoth) {
                    bgColor = undefined;
                    textClass = 'bg-[#15803D] text-white border-[#166534] ring-2 ring-[#7E22CE]/60';
                  } else if (inContest) {
                    bgColor = undefined;
                    textClass = 'bg-[#15803D] text-white border-[#166534]';
                  } else if (inGame) {
                    bgColor = undefined;
                    textClass = isColdOverlay
                      ? 'bg-[#1D4ED8] text-white border-[#1E40AF]'
                      : 'bg-[#7E22CE] text-white border-[#6B21A8]';
                  } else if (gridView === 'freq') {
                    bgColor = interpolateHex([243, 232, 255], [126, 34, 206], freqNorm);
                    textClass =
                      freqNorm >= 0.58
                        ? 'text-white border-purple-700/40'
                        : 'text-[#3B0764] border-purple-200/80';
                  } else if (gridView === 'atraso') {
                    bgColor = interpolateHex([241, 245, 249], [180, 83, 9], atrasoNorm);
                    textClass =
                      atrasoNorm >= 0.55
                        ? 'text-white border-amber-700/40'
                        : 'text-slate-800 border-slate-200';
                  } else {
                    bgColor = interpolateHex([239, 246, 255], [29, 78, 216], coldNorm);
                    textClass =
                      coldNorm >= 0.58
                        ? 'text-white border-blue-800/40'
                        : 'text-blue-950 border-blue-200/80';
                  }

                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setInspectedNum((prev) => (prev === n ? null : n))}
                      style={bgColor ? { backgroundColor: bgColor } : undefined}
                      className={`relative flex flex-col items-center justify-center rounded-lg border py-2 sm:py-2.5 transition-all select-none ${textClass} ${
                        isInspected
                          ? 'ring-2 ring-offset-1 ring-[#141923] dark:ring-white scale-[1.03] z-10'
                          : 'hover:scale-[1.02]'
                      }`}
                    >
                      <span className="font-mono text-sm sm:text-base font-extrabold tabular-nums leading-none">
                        {formatLotinhaNum(n)}
                      </span>
                      <span className="mt-1 font-mono text-[10px] tabular-nums opacity-90 leading-none">
                        {gridView === 'atraso'
                          ? `${stat.atraso}a`
                          : gridView === 'frias'
                            ? `${stat.coldScore}%`
                            : `${stat.freq}×`}
                      </span>
                      {stat.saiuUltimo && !inContest && !inGame && (
                        <span
                          title="Saiu no último concurso"
                          className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-[#15803D]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Quiet legend */}
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#15803D]" />
                  Saiu no último concurso / Sorteio marcado
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#7E22CE]" />
                  Jogo ou grupo destacado
                </span>
              </div>

              {/* Inspected number bar */}
              {inspectedStat && (
                <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#7E22CE] text-white font-mono text-base font-extrabold tabular-nums">
                        {formatLotinhaNum(inspectedStat.num)}
                      </span>
                      <div className="text-xs space-y-0.5">
                        <div className="font-bold text-[#141923] dark:text-slate-100 tabular-nums">
                          {inspectedStat.freq} aparições ({formatPtDec(inspectedStat.pct)}%) ·{' '}
                          {inspectedStat.atraso === 0
                            ? 'Saiu no último concurso'
                            : `Atraso atual: ${inspectedStat.atraso} conc.`}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Maior atraso na janela: {inspectedStat.maxAtraso} conc. · L
                          {getLotofacilRow(inspectedStat.num) + 1} C
                          {getLotofacilCol(inspectedStat.num) + 1} ·{' '}
                          {LOTINHA_MOLDURA.has(inspectedStat.num) ? 'Moldura' : 'Miolo'}
                          {LOTINHA_PRIMOS.has(inspectedStat.num) ? ' · Primo' : ''}
                          {LOTINHA_FIBONACCI.has(inspectedStat.num) ? ' · Fibonacci' : ''}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setInspectedNum(null)}
                      className="p-1 text-slate-400 hover:text-[#141923] dark:hover:text-white"
                      aria-label="Fechar detalhes da dezena"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {/* Top Hot vs Top Overdue */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#141923] dark:text-slate-100 inline-flex items-center gap-1.5">
                      <Flame className="h-3.5 w-3.5 text-[#7E22CE]" aria-hidden="true" />
                      Mais quentes
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const top15 = analysis.hottest.slice(0, 15).map((s) => s.num);
                        setPlottedGameOverlay(null);
                        setHighlightedGroup({
                          label: 'Top 15 mais quentes',
                          nums: new Set(top15),
                          isCold: false,
                        });
                      }}
                      className="text-[11px] font-semibold text-[#7E22CE] dark:text-purple-400 hover:underline inline-flex items-center gap-0.5"
                    >
                      Ver 15 na grade
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono tabular-nums">
                    {analysis.hottest.slice(0, 8).map((s) => (
                      <button
                        key={s.num}
                        type="button"
                        onClick={() => setInspectedNum(s.num)}
                        className="px-2 py-1 rounded-md bg-purple-50 dark:bg-purple-950/40 text-[#6B21A8] dark:text-purple-200 border border-purple-200 dark:border-purple-800/70 text-[11px] font-bold"
                      >
                        {formatLotinhaNum(s.num)}{' '}
                        <span className="font-normal opacity-75">{s.freq}×</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#141923] dark:text-slate-100 inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                      Mais atrasadas / Frias
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const cold10 = analysis.coldest.slice(0, 10).map((s) => s.num);
                        setPlottedGameOverlay(null);
                        setHighlightedGroup({
                          label: '10 dezenas mais frias (ausência)',
                          nums: new Set(cold10),
                          isCold: true,
                        });
                      }}
                      className="text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                    >
                      Ver 10 frias
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono tabular-nums">
                    {analysis.mostOverdue.slice(0, 8).map((s) => (
                      <button
                        key={s.num}
                        type="button"
                        onClick={() => setInspectedNum(s.num)}
                        className="px-2 py-1 rounded-md bg-blue-50 dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-300 border border-blue-200 dark:border-blue-800/70 text-[11px] font-bold"
                      >
                        {formatLotinhaNum(s.num)}{' '}
                        <span className="font-normal opacity-75">{s.atraso}a</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* RIGHT SIDEBAR: VISUALIZAR NA GRADE (CONCURSOS & JOGOS) */}
            <aside className="lg:col-span-5 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100">
                  Visualizar na grade
                </h2>

                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-0.5">
                  <button
                    type="button"
                    onClick={() => setSidebarTab('concursos')}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                      sidebarTab === 'concursos'
                        ? 'bg-[#7E22CE] text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Concursos ({activeDraws.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarTab('jogos')}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                      sidebarTab === 'jogos'
                        ? 'bg-[#7E22CE] text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Jogos ({sidebarGames.length})
                  </button>
                </div>
              </div>

              {sidebarTab === 'concursos' ? (
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search
                      className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={contestSearch}
                      onChange={(e) => setContestSearch(e.target.value)}
                      placeholder="Buscar concurso, data ou dezenas (ex: 01 05)..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#7E22CE]"
                    />
                  </div>

                  <div className="max-h-[430px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 border-y border-slate-200 dark:border-slate-800">
                    {filteredContests.map((draw) => {
                      const isPlotted = plottedContest?.concurso === draw.concurso;
                      const repInfo = repeatFromPrevMap.get(draw.concurso);
                      const pares = draw.dezenas.filter((n) => n % 2 === 0).length;
                      let hitsVsOverlay: number | null = null;
                      if (gameOverlaySet) {
                        hitsVsOverlay = draw.dezenas.filter((n) => gameOverlaySet.has(n)).length;
                      }

                      return (
                        <div
                          key={draw.concurso}
                          className={`py-2.5 px-2 transition-colors ${
                            isPlotted
                              ? 'bg-[#F0FDF4] dark:bg-emerald-950/35'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setPlottedContest((prev) =>
                                  prev?.concurso === draw.concurso ? null : draw
                                )
                              }
                              className="text-left flex-1 min-w-0"
                            >
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-mono font-bold text-[#141923] dark:text-slate-100">
                                  Conc. {draw.concurso}
                                </span>
                                <span className="text-[11px] text-slate-400">{draw.data}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5 truncate">
                                {pares}P / {15 - pares}I
                                {repInfo ? ` · ${repInfo.repeated.length} rep.` : ''}
                                {hitsVsOverlay !== null && (
                                  <strong
                                    className={`ml-1.5 ${
                                      hitsVsOverlay >= 11
                                        ? 'text-[#15803D] dark:text-emerald-400'
                                        : 'text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    · {hitsVsOverlay} acertos
                                  </strong>
                                )}
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => onOpenDrawInConferidor(draw)}
                              title="Abrir no Conferidor Oficial"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#7E22CE] dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/50 rounded-md shrink-0"
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Conferir
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : sidebarGames.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
                  Nenhum jogo salvo ou gerado ainda. Gere um jogo por padrões abaixo ou salve um no Volante Oficial.
                </div>
              ) : (
                <div className="max-h-[465px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 border-y border-slate-200 dark:border-slate-800">
                  {sidebarGames.map((item) => {
                    const isPlotted = plottedGameOverlay?.id === item.id;
                    const perf = evaluateLotofacilGameOnDraws(item.nums, activeDraws);
                    return (
                      <div
                        key={item.id}
                        className={`py-2.5 px-2 space-y-1.5 transition-colors ${
                          isPlotted
                            ? 'bg-purple-50/70 dark:bg-purple-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setHighlightedGroup(null);
                              setPlottedGameOverlay((prev) =>
                                prev?.id === item.id
                                  ? null
                                  : { id: item.id, label: item.titulo, nums: item.nums }
                              );
                            }}
                            className="text-left flex-1 min-w-0"
                          >
                            <div className="text-xs font-bold text-[#141923] dark:text-slate-100 truncate">
                              {item.titulo}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                              Média {formatPtDec(perf.avgHits, 2)} · Máx. {perf.maxHits} ·{' '}
                              <span
                                className={
                                  perf.premiados > 0
                                    ? 'text-[#15803D] dark:text-emerald-400 font-semibold'
                                    : ''
                                }
                              >
                                {perf.premiados}× 11+
                              </span>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onSendToVolante(
                                item.nums,
                                item.titulo,
                                item.nums.length > 15
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#7E22CE] dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/50 rounded-md shrink-0"
                          >
                            Volante
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>
          </div>

          {/* DRAW-TO-DRAW REPEATS */}
          <LotofacilDrawRepeatsSection
            allDraws={allDraws}
            activeDraws={activeDraws}
            windowSize={windowSize}
            repeatFromPrevMap={repeatFromPrevMap}
            onHighlightGroup={(nums, label) => {
              setPlottedGameOverlay(null);
              if (!nums || !label) {
                setHighlightedGroup(null);
              } else {
                setHighlightedGroup({ label, nums: new Set(nums) });
              }
            }}
            onCopyText={onCopyText}
          />

          {/* CUSTOM POOL ANALYZER (15..22 DEZENAS) */}
          <LotofacilPoolAnalyzerSection
            analysis={analysis}
            activeDraws={activeDraws}
            windowSize={windowSize}
            plottedOverlayId={plottedGameOverlay?.id ?? null}
            onPlotOnGrid={(id, nums, label, isCold) => {
              setHighlightedGroup(null);
              setPlottedGameOverlay({ id, label, nums, isCold });
            }}
            onClearPlot={() => setPlottedGameOverlay(null)}
            onSendToVolante={onSendToVolante}
            onCopyText={onCopyText}
            onSaveGame={handleSaveOneGame}
            onSaveManyGames={handleSaveManyGames}
            onNotify={onNotify}
          />

          {/* SMART PATTERN GENERATOR */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100 inline-flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#7E22CE] dark:text-purple-400" aria-hidden="true" />
                  Gerador inteligente por padrões
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  Combina estatísticas da janela ativa com equilíbrio de pares, moldura, primos e ciclo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFiltersPanel((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  filters.enabled || showFiltersPanel
                    ? 'bg-purple-50 dark:bg-purple-950/40 text-[#7E22CE] dark:text-purple-300 border-purple-300 dark:border-purple-700'
                    : 'bg-white dark:bg-[#131924] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Filtros estatísticos {filters.enabled ? '(Ativo)' : ''}
              </button>
            </div>

            {/* Strategy picker */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {LOTOFACIL_SMART_STRATEGIES.map((st) => {
                const active = strategyId === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStrategyId(st.id)}
                    className={`text-left p-3 rounded-xl border transition-colors flex flex-col justify-between gap-1.5 ${
                      active
                        ? 'bg-purple-50/70 dark:bg-purple-950/35 border-[#7E22CE]'
                        : 'bg-slate-50/60 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-[#141923] dark:text-slate-100">
                        {st.label}
                      </span>
                      <span className="text-[10px] font-semibold text-[#7E22CE] dark:text-purple-400">
                        {st.badgeLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {st.descricao}
                    </p>
                  </button>
                );
              })}
            </div>

            {showFiltersPanel && (
              <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#141923] dark:text-slate-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={filters.enabled}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-[#7E22CE] focus:ring-[#7E22CE]"
                    />
                    Aplicar filtros estatísticos na geração
                  </label>
                  <button
                    type="button"
                    onClick={() => setFilters(DEFAULT_LOTOFACIL_FILTERS)}
                    className="text-[11px] text-slate-500 hover:text-[#7E22CE] underline"
                  >
                    Restaurar padrão
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  <div>
                    <span className="block text-[11px] text-slate-500 mb-1">Pares (mín–máx)</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        value={filters.paresMin}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            paresMin: Number.parseInt(e.target.value, 10) || 0,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                      <span>–</span>
                      <input
                        type="number"
                        value={filters.paresMax}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            paresMax: Number.parseInt(e.target.value, 10) || 15,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                    </div>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 mb-1">Moldura (mín–máx)</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        value={filters.molduraMin}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            molduraMin: Number.parseInt(e.target.value, 10) || 0,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                      <span>–</span>
                      <input
                        type="number"
                        value={filters.molduraMax}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            molduraMax: Number.parseInt(e.target.value, 10) || 16,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                    </div>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 mb-1">Primos (mín–máx)</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        value={filters.primosMin}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            primosMin: Number.parseInt(e.target.value, 10) || 0,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                      <span>–</span>
                      <input
                        type="number"
                        value={filters.primosMax}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            primosMax: Number.parseInt(e.target.value, 10) || 9,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                    </div>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 mb-1">Soma (mín–máx)</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        value={filters.somaMin}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            somaMin: Number.parseInt(e.target.value, 10) || 120,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                      <span>–</span>
                      <input
                        type="number"
                        value={filters.somaMax}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            somaMax: Number.parseInt(e.target.value, 10) || 300,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                    </div>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 mb-1">Repetidas último</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        value={filters.repetidasMin}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            repetidasMin: Number.parseInt(e.target.value, 10) || 5,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                      <span>–</span>
                      <input
                        type="number"
                        value={filters.repetidasMax}
                        onChange={(e) =>
                          setFilters((p) => ({
                            ...p,
                            repetidasMax: Number.parseInt(e.target.value, 10) || 13,
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] font-mono text-center"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Controls bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Dezenas:
                  </span>
                  {[15, 16, 17, 18, 19, 20].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setGenGameSize(sz)}
                      className={`px-2.5 py-1 text-xs font-mono font-bold rounded-md border transition-colors ${
                        genGameSize === sz
                          ? 'bg-[#7E22CE] text-white border-[#7E22CE]'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Jogos:
                  </span>
                  {[1, 3, 5, 6].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setGenCount(cnt)}
                      className={`px-2.5 py-1 text-xs font-mono font-bold rounded-md border transition-colors ${
                        genCount === cnt
                          ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] border-transparent'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={avoidFullLatestRepeat}
                    onChange={(e) => setAvoidFullLatestRepeat(e.target.checked)}
                    className="rounded border-slate-300 text-[#7E22CE] focus:ring-[#7E22CE]"
                  />
                  Evitar repetir resultado completo
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerateSmart}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] rounded-lg transition-colors whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Gerar {genCount} {genCount === 1 ? 'jogo' : 'jogos'}
                </button>

                {generatedGames.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveManyGames(
                        generatedGames.map((g) => ({
                          titulo: g.titulo,
                          nums: g.nums,
                          stake: CAIXA_LOTOFACIL_PRICES[g.nums.length] ?? 3,
                          origin: 'manual',
                          nota: `Analisador Lotofácil (${g.nums.length} dezenas)`,
                        }))
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Salvar todos ({generatedGames.length})
                  </button>
                )}
              </div>
            </div>

            {/* Generated cards */}
            {generatedGames.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                {generatedGames.map((g) => {
                  const metrics = calcLotofacilQuickMetrics(g.nums, latestDrawSet);
                  const isPlotted = plottedGameOverlay?.id === g.id;
                  const cost = CAIXA_LOTOFACIL_PRICES[g.nums.length] ?? 3;
                  return (
                    <div
                      key={g.id}
                      className="bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 rounded-xl p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#141923] dark:text-slate-100">
                          {g.titulo}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          Média {formatPtDec(g.perf.avgHits, 2)} · Máx. {g.perf.maxHits} ·{' '}
                          <strong
                            className={
                              g.perf.premiados > 0
                                ? 'text-[#15803D] dark:text-emerald-400'
                                : ''
                            }
                          >
                            {g.perf.premiados}× 11+
                          </strong>
                        </span>
                      </div>

                      <div className="font-mono text-xs font-semibold text-[#141923] dark:text-slate-100 tabular-nums break-words">
                        {formatLotinhaGameList(g.nums)}
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {metrics.pares}P/{metrics.impares}I · Mold: {metrics.moldura} · Prim:{' '}
                        {metrics.primos} · Soma: {metrics.soma}
                        {latestDrawSet ? ` · Rep. últ.: ${metrics.repetidas}` : ''}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setHighlightedGroup(null);
                            setPlottedGameOverlay((prev) =>
                              prev?.id === g.id
                                ? null
                                : { id: g.id, label: g.titulo, nums: g.nums }
                            );
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                            isPlotted
                              ? 'bg-[#7E22CE] text-white border-[#7E22CE]'
                              : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {isPlotted ? <Check className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                          Grade
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSendToVolante(g.nums, g.titulo, g.nums.length > 15)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white dark:bg-[#131924] text-[#7E22CE] dark:text-purple-400 border border-slate-200 dark:border-slate-700 rounded-md hover:border-[#7E22CE]"
                        >
                          Volante Oficial
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onCopyText(formatLotinhaGameList(g.nums), g.titulo)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md"
                        >
                          <Copy className="h-3 w-3" />
                          Copiar
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleSaveOneGame(
                              g.titulo,
                              g.nums,
                              cost,
                              'manual',
                              `Gerador inteligente (${g.nums.length} nº)`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md ml-auto"
                        >
                          <BookmarkPlus className="h-3 w-3" />
                          Salvar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* LINE & COLUMN DENSITY HEATMAP (L1..L5 & C1..C5) */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100">
                  Densidade por Linhas e Colunas (5×5)
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  Média esperada por linha ou coluna é 3,0 dezenas por concurso. Toque em qualquer faixa para destacá-la na grade.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const sample = generateLotofacilLineColSample(analysis.rowStats, 'hot');
                    setPlottedGameOverlay({
                      id: `lf-hot-rows-${sample.usedLabels.join('-')}`,
                      label: `Linhas quentes (${sample.usedLabels.join(', ')})`,
                      nums: sample.nums,
                      isCold: false,
                    });
                    setHighlightedGroup(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-purple-50 dark:bg-purple-950/40 text-[#7E22CE] dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-lg"
                >
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  Amostra 3 linhas quentes (15 nº)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sample = generateLotofacilLineColSample(analysis.rowStats, 'cold');
                    setPlottedGameOverlay({
                      id: `lf-cold-rows-${sample.usedLabels.join('-')}`,
                      label: `Linhas frias (${sample.usedLabels.join(', ')})`,
                      nums: sample.nums,
                      isCold: true,
                    });
                    setHighlightedGroup(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-blue-50 dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-lg"
                >
                  <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
                  Amostra 3 linhas frias (15 nº)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[
                { title: 'Linhas (01–05 a 21–25)', items: analysis.rowStats },
                { title: 'Colunas (C1 a C5)', items: analysis.colStats },
              ].map((group) => (
                <div key={group.title} className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    {group.title}
                  </h3>
                  <div className="space-y-2">
                    {group.items.map((item) => {
                      const isHot = item.deviationPct >= 0;
                      const relWidth = Math.min(
                        100,
                        (Math.abs(item.deviationPct) / maxRowColDev) * 100
                      );
                      return (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => {
                            setPlottedGameOverlay(null);
                            setHighlightedGroup({
                              label: item.label,
                              nums: new Set(item.numbers),
                              isCold: !isHot,
                            });
                          }}
                          className="w-full grid grid-cols-[105px_1fr_92px] items-center gap-2 text-xs font-mono tabular-nums hover:bg-slate-50 dark:hover:bg-slate-800/60 p-1 rounded-md transition-colors text-left"
                        >
                          <span className="font-semibold text-[#141923] dark:text-slate-100 truncate">
                            {item.label}
                          </span>
                          <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                isHot ? 'bg-[#7E22CE]' : 'bg-[#1D4ED8]'
                              }`}
                              style={{ width: `${Math.max(8, relWidth)}%` }}
                            />
                          </div>
                          <span className="text-right text-[11px] text-slate-600 dark:text-slate-300">
                            {formatPtDec(item.avgPerDraw, 2)}{' '}
                            <span
                              className={
                                isHot
                                  ? 'text-[#7E22CE] dark:text-purple-400 font-semibold'
                                  : 'text-[#1D4ED8] dark:text-blue-400 font-semibold'
                              }
                            >
                              ({isHot ? '+' : ''}
                              {formatPtDec(item.deviationPct, 1)}%)
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* CYCLE, STREAKS & PAIRS */}
          <LotofacilCyclePatternsSection
            data={cyclePatterns}
            onHighlightGroup={(nums, label) => {
              setPlottedGameOverlay(null);
              if (!nums || !label) {
                setHighlightedGroup(null);
              } else {
                setHighlightedGroup({ label, nums: new Set(nums) });
              }
            }}
            onInspectNum={(n) => setInspectedNum(n)}
            onLoadMissingInVolante={(missing) => {
              onSendToVolante(missing, `Faltantes do ciclo #${cyclePatterns.cycleNumber}`, false);
            }}
          />
        </>
      )}
    </div>
  );
}
