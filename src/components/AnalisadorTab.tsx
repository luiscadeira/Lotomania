import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  ClipboardCheck,
  Clock,
  Copy,
  Dices,
  Eye,
  Flame,
  History,
  Loader2,
  RefreshCw,
  Search,
  Snowflake,
  Target,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type {
  DrawRecord,
  FechamentoPresetId,
  FechamentoResult,
  GeneratorFilters,
  GradeMode,
  SavedGame,
  SavedGameOrigin,
  TicketFillItem,
  VolanteLoadMeta,
} from '../types/lotomania';
import type {
  AnalysisWindow,
  GeneratedPatternGame,
  HistoricalDraw,
  QuadrantStat,
  SmartStrategyId,
} from '../utils/analyzer';
import {
  ANALYSIS_WINDOWS,
  SMART_STRATEGIES,
  analyzeDraws,
  computeCycleAndPatterns,
  evaluateGameOnDraws,
  generateQuadrantSample,
  generateSmartGames,
} from '../utils/analyzer';
import type { CachedOfficialHistory } from '../utils/historyCache';
import {
  isCachedHistoryStale,
  mergeOfficialWithLocalDraws,
  readCachedOfficialHistory,
  writeCachedOfficialHistory,
} from '../utils/historyCache';
import {
  BET_SIZE,
  GRADE_OPTIONS,
  TOTAL_NUMBERS,
  formatGameList,
  formatNum,
  getBorderEnds,
  getEspelho,
  getQuadrantePadrao,
  isMoldura,
  isPrimo,
} from '../utils/lotomania';
import { CustomPoolAnalyzerSection } from './CustomPoolAnalyzerSection';
import { CyclePatternsSection } from './CyclePatternsSection';
import type { ConsecutiveRepeatInfo } from './DrawRepeatsSection';
import { DrawRepeatsSection } from './DrawRepeatsSection';
import { GeneratorFiltersPanel } from './GeneratorFiltersPanel';
import { NumberMatrix } from './NumberMatrix';
import { QuadrantHeatmapSection } from './QuadrantHeatmapSection';

type GridViewMode = 'freq' | 'atraso' | 'zero';
type PickerListTab = 'concursos' | 'jogos';

interface OverlayGame {
  id: string;
  titulo: string;
  origemLabel?: string;
  nums: number[];
  isMirror?: boolean;
  isZeroTarget?: boolean;
}

interface AnalisadorTabProps {
  volanteSelected: Set<number>;
  volanteFixed: Set<number>;
  volanteExcluded: Set<number>;
  fechamento: FechamentoResult | null;
  savedGames: SavedGame[];
  latestDraw?: DrawRecord | null;
  localDrawHistory: DrawRecord[];
  generatorFilters: GeneratorFilters;
  onChangeGeneratorFilters: (next: GeneratorFilters) => void;
  onLoadInVolante: (nums: number[], label: string, meta?: VolanteLoadMeta) => void;
  onSendPoolToFechamento: (nums: number[], presetId: FechamentoPresetId) => void;
  onSaveGame: (titulo: string, nums: number[], origem: SavedGameOrigin, nota?: string) => void;
  onSaveManyGames: (
    games: { titulo: string; nums: number[]; origem: SavedGameOrigin; nota?: string }[]
  ) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
  onSendDrawToConferidor: (draw: HistoricalDraw) => void;
  onOpenTicketGuide: (items: TicketFillItem[], initialIndex?: number) => void;
}

export function AnalisadorTab({
  volanteSelected,
  volanteFixed,
  volanteExcluded,
  fechamento,
  savedGames,
  latestDraw: appLatestDraw = null,
  localDrawHistory,
  generatorFilters,
  onChangeGeneratorFilters,
  onLoadInVolante,
  onSendPoolToFechamento,
  onSaveGame,
  onSaveManyGames,
  onCopyText,
  onNotify,
  onSendDrawToConferidor,
  onOpenTicketGuide,
}: AnalisadorTabProps) {
  const isOnline = useOnlineStatus();
  const gridRef = useRef<HTMLDivElement | null>(null);

  const [cachedInit] = useState<CachedOfficialHistory | null>(() =>
    readCachedOfficialHistory()
  );
  const [allOfficialDraws, setAllOfficialDraws] = useState<HistoricalDraw[]>(
    () => cachedInit?.draws ?? []
  );
  const [sourceLabel, setSourceLabel] = useState<string>(
    () => cachedInit?.fonte ?? ''
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [windowSize, setWindowSize] = useState<AnalysisWindow>(30);
  const [gridView, setGridView] = useState<GridViewMode>('freq');
  const [gradeMode, setGradeMode] = useState<GradeMode>(2);
  const [pickerTab, setPickerTab] = useState<PickerListTab>('concursos');
  const [drawSearch, setDrawSearch] = useState('');

  // Selected overlays on the 10×10 grid
  const [selectedDraw, setSelectedDraw] = useState<HistoricalDraw | null>(null);
  const [selectedGame, setSelectedGame] = useState<OverlayGame | null>(null);
  const [highlightedGroupNums, setHighlightedGroupNums] = useState<Set<number> | null>(
    null
  );
  const [highlightedGroupLabel, setHighlightedGroupLabel] = useState<string | null>(null);
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);

  // Smart pattern generator state
  const [strategyId, setStrategyId] = useState<SmartStrategyId>('equilibrado-tendencia');
  const [genCount, setGenCount] = useState<number>(3);
  const [useVolanteLocks, setUseVolanteLocks] = useState<boolean>(false);
  const [avoidLatestDraw, setAvoidLatestDraw] = useState<boolean>(false);
  const [generatedGames, setGeneratedGames] = useState<GeneratedPatternGame[]>([]);

  const didAutoRefreshRef = useRef<boolean>(false);

  const fetchHistory = useCallback(
    async (forceToast = false) => {
      if (!isOnline) {
        if (forceToast) {
          onNotify('Você está offline. Exibindo dados em cache local.', 'warning');
        }
        return;
      }
      setIsLoading(true);
      setLoadError(null);
      try {
        const url = forceToast
          ? `/api/lotomania/historico?limit=all&refresh=1&_t=${Date.now()}`
          : '/api/lotomania/historico?limit=all';
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json || !Array.isArray(json.concursos)) {
          const msg =
            (json && typeof json.error === 'string' && json.error) ||
            'Não foi possível carregar o histórico oficial agora.';
          setLoadError(msg);
          if (forceToast) onNotify(msg, 'warning');
          return;
        }
        const draws: HistoricalDraw[] = json.concursos;
        const fonte =
          typeof json.fonte === 'string' ? json.fonte : 'Histórico oficial Caixa';
        const atualizadoEm =
          typeof json.atualizadoEm === 'string'
            ? json.atualizadoEm
            : new Date().toISOString();

        const prevLatest = allOfficialDraws[0]?.concurso ?? 0;
        const nextLatest = draws[0];

        setAllOfficialDraws(draws);
        setSourceLabel(fonte);
        writeCachedOfficialHistory(draws, fonte, atualizadoEm);

        if (forceToast) {
          if (nextLatest && prevLatest > 0 && nextLatest.concurso > prevLatest) {
            const added = nextLatest.concurso - prevLatest;
            onNotify(
              `Base atualizada (+${added} ${added === 1 ? 'novo' : 'novos'}): até o conc. ${nextLatest.concurso}${nextLatest.data ? ` (${nextLatest.data})` : ''}.`,
              'success'
            );
          } else if (nextLatest) {
            onNotify(
              `Base já está atualizada: ${draws.length.toLocaleString('pt-BR')} concursos (último: ${nextLatest.concurso}${nextLatest.data ? ` em ${nextLatest.data}` : ''}).`,
              'success'
            );
          } else {
            onNotify(
              `Base atualizada: ${draws.length.toLocaleString('pt-BR')} concursos carregados.`,
              'success'
            );
          }
        }
      } catch {
        const msg = 'Falha de conexão ao buscar histórico oficial.';
        setLoadError(msg);
        if (forceToast) onNotify(msg, 'warning');
      } finally {
        setIsLoading(false);
      }
    },
    [isOnline, onNotify, allOfficialDraws]
  );

  // Auto-load on first open or silently refresh when cached history is older than 5 min
  useEffect(() => {
    if (!isOnline || didAutoRefreshRef.current) return;
    if (allOfficialDraws.length === 0 || isCachedHistoryStale(cachedInit)) {
      didAutoRefreshRef.current = true;
      void fetchHistory(false);
    }
  }, [allOfficialDraws.length, cachedInit, isOnline, fetchHistory]);

  // Merge non-simulated local Conferidor draws and latest official draw so newly checked contests appear immediately
  const effectiveAllDraws = useMemo<HistoricalDraw[]>(() => {
    const extraLocal =
      appLatestDraw && appLatestDraw.origem !== 'simulado' && appLatestDraw.dezenas.length === 20
        ? [appLatestDraw, ...localDrawHistory]
        : localDrawHistory;
    return mergeOfficialWithLocalDraws(allOfficialDraws, extraLocal);
  }, [allOfficialDraws, localDrawHistory, appLatestDraw]);

  const activeDraws = useMemo<HistoricalDraw[]>(() => {
    if (windowSize === 'all') return effectiveAllDraws;
    return effectiveAllDraws.slice(0, windowSize);
  }, [effectiveAllDraws, windowSize]);

  const analysis = useMemo(() => analyzeDraws(activeDraws), [activeDraws]);
  const cyclePatterns = useMemo(
    () => computeCycleAndPatterns(effectiveAllDraws, activeDraws),
    [effectiveAllDraws, activeDraws]
  );
  const borderEnds = useMemo(() => getBorderEnds(gradeMode), [gradeMode]);

  const latestDraw = effectiveAllDraws.length > 0 ? effectiveAllDraws[0] : null;
  const isLatestDrawSelected = Boolean(
    latestDraw && selectedDraw && selectedDraw.concurso === latestDraw.concurso
  );

  const repeatFromPrevMap = useMemo(() => {
    const map = new Map<number, ConsecutiveRepeatInfo>();
    for (let i = 0; i < effectiveAllDraws.length - 1; i++) {
      const current = effectiveAllDraws[i];
      const prev = effectiveAllDraws[i + 1];
      const prevSet = new Set(prev.dezenas);
      const repeated: number[] = [];
      for (let k = 0; k < current.dezenas.length; k++) {
        if (prevSet.has(current.dezenas[k])) {
          repeated.push(current.dezenas[k]);
        }
      }
      repeated.sort((a, b) => a - b);
      map.set(current.concurso, { current, prev, repeated });
    }
    return map;
  }, [effectiveAllDraws]);

  const selectedDrawRepeat = selectedDraw
    ? repeatFromPrevMap.get(selectedDraw.concurso) ?? null
    : null;

  const selectedDrawSet = useMemo(
    () => (selectedDraw ? new Set(selectedDraw.dezenas) : null),
    [selectedDraw]
  );
  const selectedGameSet = useMemo(
    () => (selectedGame ? new Set(selectedGame.nums) : null),
    [selectedGame]
  );

  const overlapHits = useMemo(() => {
    if (!selectedDrawSet || !selectedGame) return null;
    let hits = 0;
    for (const n of selectedGame.nums) {
      if (selectedDrawSet.has(n)) hits++;
    }
    return hits;
  }, [selectedDrawSet, selectedGame]);

  // Filter contest selector list
  const filteredDrawsList = useMemo(() => {
    const q = drawSearch.trim().toLowerCase();
    const base = q
      ? activeDraws.filter(
          (d) =>
            String(d.concurso).includes(q) ||
            d.data.toLowerCase().includes(q) ||
            (/^\d{1,2}$/.test(q) && d.dezenas.includes(Number.parseInt(q, 10)))
        )
      : activeDraws;
    return base.slice(0, 120);
  }, [activeDraws, drawSearch]);

  // User games selectable for plotting on the 10×10 grid
  const selectableUserGames = useMemo<
    (OverlayGame & { origemLabel: string; perf: ReturnType<typeof evaluateGameOnDraws> })[]
  >(() => {
    const list: (OverlayGame & { origemLabel: string })[] = [];

    if (volanteSelected.size === BET_SIZE) {
      const p = Array.from(volanteSelected).sort((a, b) => a - b);
      list.push({
        id: 'vol-principal',
        titulo: 'Volante atual — Principal',
        origemLabel: 'Volante',
        nums: p,
      });
      list.push({
        id: 'vol-espelho',
        titulo: 'Volante atual — Espelho',
        origemLabel: 'Volante',
        nums: getEspelho(volanteSelected),
        isMirror: true,
      });
    }

    if (fechamento) {
      fechamento.jogos.forEach((j) => {
        list.push({
          id: `fech-${j.id}`,
          titulo: `Fechamento — ${j.titulo}`,
          origemLabel: 'Fechamento',
          nums: j.nums,
        });
      });
    }

    generatedGames.forEach((g) => {
      list.push({
        id: g.id,
        titulo: g.titulo,
        origemLabel: 'Gerador inteligente',
        nums: g.nums,
        isMirror: g.isMirror,
        isZeroTarget: g.isZeroTarget,
      });
    });

    savedGames.forEach((sg) => {
      list.push({
        id: `saved-${sg.id}`,
        titulo: sg.titulo,
        origemLabel: 'Meus Jogos',
        nums: sg.nums,
        isMirror: sg.origem === 'espelho',
      });
    });

    return list.map((item) => ({
      ...item,
      perf: evaluateGameOnDraws(item.nums, activeDraws),
    }));
  }, [volanteSelected, fechamento, generatedGames, savedGames, activeDraws]);

  function handleHighlightGroup(nums: number[] | null, label: string | null) {
    if (!nums || !label) {
      setHighlightedGroupNums(null);
      setHighlightedGroupLabel(null);
      return;
    }
    setHighlightedGroupNums(new Set(nums));
    setHighlightedGroupLabel(label);
    gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function handleGenerateSmart() {
    if (activeDraws.length === 0) {
      onNotify('Carregue os concursos primeiro para gerar por padrões.', 'warning');
      return;
    }
    const items = generateSmartGames({
      strategyId,
      count: genCount,
      analysis,
      draws: activeDraws,
      fixed: useVolanteLocks ? volanteFixed : new Set(),
      excluded: useVolanteLocks ? volanteExcluded : new Set(),
      avoidLatestDraw,
      filters: generatorFilters,
    });
    setGeneratedGames(items);
    if (items.length > 0) {
      setSelectedGame({
        id: items[0].id,
        titulo: items[0].titulo,
        origemLabel: 'Analisador',
        nums: items[0].nums,
        isMirror: items[0].isMirror,
        isZeroTarget: items[0].isZeroTarget,
      });
    }
    const unmatched = generatorFilters.enabled
      ? items.filter((g) => !g.matchedFilters).length
      : 0;
    const filterNote = generatorFilters.enabled
      ? unmatched === 0
        ? ' (todos dentro dos filtros)'
        : ` (${items.length - unmatched}/${items.length} exatos no filtro)`
      : '';
    onNotify(
      `${items.length} jogo(s) gerado(s) com base nos últimos ${activeDraws.length} concursos${filterNote}.`,
      'success'
    );
  }

  function handleGenerateQuadSample(
    quadStats: QuadrantStat[],
    direction: 'hot' | 'cold'
  ) {
    const sample = generateQuadrantSample(quadStats, direction);
    const isCold = direction === 'cold';
    const titulo = isCold
      ? `Amostra fria ${gradeMode}×${gradeMode} (${sample.usedLabels.slice(0, 4).join(', ')}${
          sample.usedLabels.length > 4 ? '…' : ''
        })`
      : `Amostra quente ${gradeMode}×${gradeMode} (${sample.usedLabels.slice(0, 4).join(', ')}${
          sample.usedLabels.length > 4 ? '…' : ''
        })`;

    const item: GeneratedPatternGame = {
      id: `quad-${Date.now()}`,
      titulo,
      strategyId: isCold ? 'zero-frias' : 'quentes',
      isMirror: isCold,
      isZeroTarget: isCold,
      nums: sample.nums,
      perf: evaluateGameOnDraws(sample.nums, activeDraws),
      matchedFilters: true,
    };
    setGeneratedGames((prev) => [item, ...prev.slice(0, 11)]);
    setSelectedGame({
      id: item.id,
      titulo: item.titulo,
      origemLabel: 'Analisador',
      nums: item.nums,
      isMirror: item.isMirror,
      isZeroTarget: item.isZeroTarget,
    });
    setHighlightedGroupNums(null);
    setHighlightedGroupLabel(null);
    gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    onNotify(`"${titulo}" exibida na grade e adicionada às sugestões.`, 'success');
  }

  function handleSelectTop50(kind: 'hot' | 'cold') {
    const list =
      kind === 'hot'
        ? analysis.hottest.slice(0, BET_SIZE).map((s) => s.num).sort((a, b) => a - b)
        : analysis.coldest.slice(0, BET_SIZE).map((s) => s.num).sort((a, b) => a - b);
    const titulo =
      kind === 'hot'
        ? `Top 50 mais quentes (${activeDraws.length} conc.)`
        : `Top 50 mais frias — 0 pts (${activeDraws.length} conc.)`;
    setSelectedGame({
      id: `top50-${kind}-${activeDraws.length}`,
      titulo,
      origemLabel: 'Analisador',
      nums: list,
      isMirror: kind === 'cold',
      isZeroTarget: kind === 'cold',
    });
    onNotify(`${titulo} exibido na grade.`, 'info');
  }

  function getHeatmapVisualClass(n: number): string {
    const stat = analysis.numberStats[n];

    if (gridView === 'freq') {
      const range = Math.max(1, analysis.maxFreq - analysis.minFreq);
      const ratio = (stat.freq - analysis.minFreq) / range;
      if (ratio >= 0.78) return 'bg-[#EA6A00] text-white border-[#C95800]';
      if (ratio >= 0.56) return 'bg-[#FDBA74] dark:bg-orange-800/80 text-[#431407] dark:text-orange-100 border-[#FB923C] dark:border-orange-600';
      if (ratio >= 0.34) return 'bg-[#FFF4EB] dark:bg-orange-950/35 text-[#7C2D00] dark:text-orange-200 border-[#FED7AA] dark:border-orange-800/70';
      if (ratio >= 0.16) return 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1E40AF] dark:text-blue-300 border-[#BFDBFE] dark:border-blue-800/70';
      return 'bg-[#1D4ED8] text-white border-[#1E40AF]';
    }

    if (gridView === 'atraso') {
      const maxA = Math.max(1, analysis.maxAtrasoAtual);
      const ratio = stat.atraso / maxA;
      if (stat.atraso === 0) {
        return 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#15803D] dark:text-emerald-400 border-[#86EFAC] dark:border-emerald-700/70';
      }
      if (ratio >= 0.7) return 'bg-[#9A3412] text-white border-[#7C2D12]';
      if (ratio >= 0.42) return 'bg-[#FDBA74] dark:bg-orange-800/80 text-[#431407] dark:text-orange-100 border-[#FB923C] dark:border-orange-600';
      return 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800';
    }

    // gridView === 'zero' (target 0 points)
    if (stat.zeroScore >= 75) return 'bg-[#1D4ED8] text-white border-[#1E40AF]';
    if (stat.zeroScore >= 56) return 'bg-[#93C5FD] dark:bg-blue-800/80 text-[#1E3A8A] dark:text-blue-100 border-[#60A5FA] dark:border-blue-600';
    if (stat.zeroScore >= 38) return 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1E40AF] dark:text-blue-300 border-[#BFDBFE] dark:border-blue-800/70';
    return 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200 dark:border-slate-800';
  }

  function getCellVisualClass(n: number): { bg: string; sub: string } {
    const stat = analysis.numberStats[n];
    const inDraw = selectedDrawSet?.has(n) ?? false;
    const inGame = selectedGameSet?.has(n) ?? false;
    const inGroup = highlightedGroupNums?.has(n) ?? false;
    const hasGroupFilter = highlightedGroupNums !== null;

    const sub =
      gridView === 'freq'
        ? `${stat.freq}×`
        : gridView === 'atraso'
          ? stat.atraso === 0
            ? 'últ.'
            : `${stat.atraso}a`
          : `${stat.zeroScore}`;

    // When both a 50-num game AND a 20-num contest are selected simultaneously
    if (selectedDrawSet && selectedGameSet) {
      if (inDraw && inGame) {
        return {
          bg: 'bg-[#15803D] text-white border-[#166534] ring-1 ring-inset ring-emerald-200 font-extrabold',
          sub,
        };
      }
      if (inDraw) {
        return {
          bg: 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#14532D] dark:text-emerald-200 border-[#22C55E]',
          sub,
        };
      }
      if (inGame) {
        return {
          bg: selectedGame?.isZeroTarget
            ? 'bg-[#1D4ED8] text-white border-[#1E40AF]'
            : 'bg-[#EA6A00] text-white border-[#C95800]',
          sub,
        };
      }
      return { bg: 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200/80 dark:border-slate-800/80', sub };
    }

    // Only game selected (50 numbers)
    if (selectedGameSet) {
      if (inGame) {
        return {
          bg: selectedGame?.isZeroTarget
            ? 'bg-[#1D4ED8] text-white border-[#1E40AF]'
            : 'bg-[#EA6A00] text-white border-[#C95800]',
          sub,
        };
      }
      return { bg: 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200/80 dark:border-slate-800/80', sub };
    }

    // Contest selected (including "Último concurso"): keep its 20 numbers in vivid green
    // while keeping the active Frequência / Atraso / Alvo 0 pts heatmap on the remaining 80
    if (selectedDrawSet) {
      if (hasGroupFilter && !inGroup) {
        return {
          bg: inDraw
            ? 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 border-[#86EFAC] dark:border-emerald-700/70 opacity-60'
            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-300 border-slate-200/60 dark:border-slate-800/60',
          sub,
        };
      }
      if (inDraw) {
        return {
          bg: 'bg-[#15803D] text-white border-[#166534] ring-1 ring-inset ring-emerald-200 shadow-2xs font-extrabold',
          sub,
        };
      }
      return { bg: getHeatmapVisualClass(n), sub };
    }

    // Group highlight active (quadrant, row, or final)
    if (hasGroupFilter && !inGroup) {
      return { bg: 'bg-slate-50 dark:bg-slate-800/70 text-slate-300 border-slate-200/60 dark:border-slate-800/60', sub };
    }

    // Base heatmap coloring
    return { bg: getHeatmapVisualClass(n), sub };
  }

  function handleSelectGridView(next: GridViewMode) {
    setGridView(next);
    // If a standalone 50-number game overlay was hiding the heatmap, clear it so the selected view shows immediately
    if (selectedGame && !selectedDraw) {
      setSelectedGame(null);
    }
  }

  const inspectedStat =
    inspectedNum !== null ? analysis.numberStats[inspectedNum] : null;
  const hasLocks = volanteFixed.size > 0 || volanteExcluded.size > 0;
  const currentStrategy = SMART_STRATEGIES.find((s) => s.id === strategyId)!;

  return (
    <div className="space-y-6">
      {/* TOP CONTROL BAR + WINDOW KPI STRIP */}
      <section
        aria-labelledby="analisador-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1
              id="analisador-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Analisador de concursos
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {effectiveAllDraws.length > 0 ? (
                <>
                  Analisando <strong className="text-[#141923] dark:text-slate-100">{analysis.drawCount.toLocaleString('pt-BR')}</strong>{' '}
                  de {effectiveAllDraws.length.toLocaleString('pt-BR')} concursos
                  {analysis.firstConcurso !== null && analysis.lastConcurso !== null && (
                    <>
                      <span aria-hidden="true"> · </span>
                      Conc. {analysis.firstConcurso} ({analysis.firstDate}) até{' '}
                      {analysis.lastConcurso} ({analysis.lastDate})
                    </>
                  )}
                  {allOfficialDraws.length === 0 && (
                    <>
                      <span aria-hidden="true"> · </span>
                      Histórico local do Conferidor
                    </>
                  )}
                </>
              ) : isLoading ? (
                'Carregando histórico oficial da Lotomania…'
              ) : (
                'Carregue o histórico oficial para identificar padrões e gerar jogos.'
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={isLoading || !isOnline}
            onClick={() => void fetchHistory(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {allOfficialDraws.length > 0 ? 'Atualizar base' : 'Carregar histórico oficial'}
          </button>
        </div>

        {/* Window Selector: 10, 20, 30, 40, 50, 100, Todos */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Últimos concursos:
            </span>
            <div
              role="radiogroup"
              aria-label="Quantidade de concursos para análise"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 overflow-x-auto max-w-full"
            >
              {ANALYSIS_WINDOWS.map((opt) => {
                const active = windowSize === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setWindowSize(opt.value);
                      setSelectedDraw(null);
                    }}
                    className={`px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-[#EA6A00] text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {!isOnline ? (
            <span className="inline-flex items-center gap-1 text-xs text-[#92400E] dark:text-amber-300">
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              Modo offline
            </span>
          ) : (
            sourceLabel && (
              <span className="text-[11px] text-slate-400 hidden md:inline">
                Fonte: {sourceLabel}
              </span>
            )
          )}
        </div>

        {loadError && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#B45309] dark:text-amber-400">
            {loadError}
          </p>
        )}

        {/* 4-column KPI strip (2 columns on mobile, 4 on desktop) */}
        {analysis.drawCount > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 pt-1">
            <div className="py-3 pr-3 sm:pr-4 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                Pares / Ímpares (média)
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                {analysis.avgPares.toFixed(1).replace('.', ',')}{' '}
                <span className="text-slate-300 font-normal">/</span>{' '}
                {analysis.avgImpares.toFixed(1).replace('.', ',')}
              </div>
              <div className="text-[11px] text-slate-400">por sorteio (20 nº)</div>
            </div>

            <div className="py-3 pl-3 sm:pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                Baixas / Altas (média)
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                {analysis.avgBaixas.toFixed(1).replace('.', ',')}{' '}
                <span className="text-slate-300 font-normal">/</span>{' '}
                {analysis.avgAltas.toFixed(1).replace('.', ',')}
              </div>
              <div className="text-[11px] text-slate-400">00–49 / 50–99</div>
            </div>

            <div className="py-3 pr-3 sm:pr-4 lg:px-4 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                Moldura / Miolo
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                {analysis.avgMoldura.toFixed(1).replace('.', ',')}{' '}
                <span className="text-slate-300 font-normal">/</span>{' '}
                {analysis.avgMiolo.toFixed(1).replace('.', ',')}
              </div>
              <div className="text-[11px] text-slate-400">
                Soma méd.: {Math.round(analysis.avgSoma)}
              </div>
            </div>

            <div className="py-3 pl-3 sm:pl-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                Repetidas / Primos
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                {analysis.avgRepetidas !== null
                  ? analysis.avgRepetidas.toFixed(1).replace('.', ',')
                  : '—'}{' '}
                <span className="text-slate-300 font-normal">·</span>{' '}
                {analysis.avgPrimos.toFixed(1).replace('.', ',')}
              </div>
              <div className="text-[11px] text-slate-400">
                Seq. máx. méd.: {analysis.avgMaxSequencia.toFixed(1).replace('.', ',')}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* LOADING / EMPTY GUARD */}
      {isLoading && effectiveAllDraws.length === 0 ? (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
          <Loader2
            className="h-6 w-6 animate-spin text-[#EA6A00] dark:text-orange-400 mx-auto"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-[#141923] dark:text-slate-100">
            Carregando todos os concursos oficiais da Lotomania…
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Os dados ficam salvos em cache no navegador para uso rápido e offline.
          </p>
        </section>
      ) : effectiveAllDraws.length === 0 ? (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <h2 className="text-base font-bold text-[#141923] dark:text-slate-100">
            Nenhum concurso carregado ainda
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Conecte-se à internet e clique em &ldquo;Carregar histórico oficial&rdquo; para analisar todos os concursos da Lotomania.
          </p>
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => void fetchHistory(true)}
            className="mt-4 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] disabled:opacity-45 rounded-lg"
          >
            Carregar histórico oficial
          </button>
        </section>
      ) : (
        <>
          {/* MAIN 2-COLUMN SPLIT: 10×10 INTERACTIVE GRID + CONTEST/GAME SELECTOR */}
          <div
            ref={gridRef}
            className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-6 items-start"
          >
            {/* LEFT: 10×10 HEATMAP & OVERLAY VIEWER */}
            <section
              aria-labelledby="grade-analise-heading"
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2
                  id="grade-analise-heading"
                  className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100"
                >
                  Grade das dezenas (00–99)
                </h2>

                <div className="flex flex-wrap items-center gap-1.5">
                  {/* View mode switch */}
                  <div
                    role="radiogroup"
                    aria-label="Modo de visualização da grade"
                    className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'freq'}
                      onClick={() => handleSelectGridView('freq')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'freq'
                          ? 'bg-[#EA6A00] text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#B04A00]'
                      }`}
                    >
                      <Flame className="h-3 w-3" aria-hidden="true" />
                      Frequência
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'atraso'}
                      onClick={() => handleSelectGridView('atraso')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'atraso'
                          ? 'bg-[#9A3412] text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#9A3412]'
                      }`}
                    >
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      Atraso
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'zero'}
                      onClick={() => handleSelectGridView('zero')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'zero'
                          ? 'bg-[#1D4ED8] text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#1D4ED8]'
                      }`}
                    >
                      <Target className="h-3 w-3" aria-hidden="true" />
                      Alvo 0 pts
                    </button>
                  </div>

                  {/* Latest contest quick toggle (green) */}
                  <button
                    type="button"
                    aria-pressed={isLatestDrawSelected}
                    disabled={!latestDraw && isLoading}
                    onClick={() => {
                      if (!latestDraw) {
                        void fetchHistory(true);
                        return;
                      }
                      setSelectedDraw((curr) =>
                        curr && curr.concurso === latestDraw.concurso ? null : latestDraw
                      );
                    }}
                    title={
                      latestDraw
                        ? `Destacar em verde as 20 dezenas do concurso ${latestDraw.concurso} (${latestDraw.data})`
                        : 'Carregar e destacar o último concurso oficial'
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-[#15803D] ${
                      isLatestDrawSelected
                        ? 'bg-[#15803D] border-[#166534] text-white shadow-2xs hover:bg-[#166534]'
                        : 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-700/70 text-[#15803D] dark:text-emerald-400 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50'
                    }`}
                  >
                    {!latestDraw && isLoading ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <History className="h-3 w-3" aria-hidden="true" />
                    )}
                    Último concurso
                  </button>

                  {/* Compact grade divider selector */}
                  <div
                    role="radiogroup"
                    aria-label="Divisão de quadrantes na grade"
                    className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80"
                  >
                    {GRADE_OPTIONS.map((opt) => (
                      <button
                        key={opt.mode}
                        type="button"
                        role="radio"
                        aria-checked={gradeMode === opt.mode}
                        onClick={() => setGradeMode(opt.mode)}
                        className={`px-1.5 py-1 text-[11px] font-mono font-semibold rounded-md ${
                          gradeMode === opt.mode
                            ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white'
                        }`}
                      >
                        {opt.mode}×{opt.mode}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Active Overlay Readout (Contest and/or Game and/or Group) */}
              {(selectedDraw || selectedGame || highlightedGroupLabel) && (
                <div className="mt-3 p-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1.5 text-xs">
                  {selectedDraw && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#14532D] dark:text-emerald-200 font-semibold truncate">
                        Concurso {selectedDraw.concurso} ({selectedDraw.data}) · 20 dezenas
                        {selectedDrawRepeat && (
                          <span className="font-mono tabular-nums font-normal text-slate-600 dark:text-slate-300">
                            {' '}
                            ·{' '}
                            <strong className="text-[#15803D] dark:text-emerald-400 font-semibold">
                              {selectedDrawRepeat.repeated.length} rep.
                            </strong>{' '}
                            do {selectedDrawRepeat.prev.concurso}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {selectedDrawRepeat && selectedDrawRepeat.repeated.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedGame(null);
                              handleHighlightGroup(
                                selectedDrawRepeat.repeated,
                                `Repetidas ${selectedDrawRepeat.prev.concurso} × ${selectedDraw.concurso} (${selectedDrawRepeat.repeated.length} nº)`
                              );
                            }}
                            className="text-[#15803D] dark:text-emerald-400 font-semibold hover:underline underline-offset-2 whitespace-nowrap"
                          >
                            Ver rep.
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSendDrawToConferidor(selectedDraw)}
                          className="text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white underline underline-offset-2 whitespace-nowrap"
                        >
                          Conferir
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedDraw(null)}
                          aria-label="Remover concurso da grade"
                          className="p-0.5 text-slate-400 hover:text-[#141923] dark:hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}

                  {selectedGame && (
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-semibold truncate ${
                          selectedGame.isZeroTarget ? 'text-[#1D4ED8] dark:text-blue-400' : 'text-[#B04A00] dark:text-orange-300'
                        }`}
                      >
                        {selectedGame.titulo} · {selectedGame.nums.length} dezenas
                        {overlapHits !== null && (
                          <span className="ml-1.5 font-mono tabular-nums text-[#15803D] dark:text-emerald-400">
                            ({overlapHits} {overlapHits === 1 ? 'acerto' : 'acertos'}
                            {selectedGame.nums.length === BET_SIZE &&
                            (overlapHits === 0 || overlapHits >= 15)
                              ? ' — PREMIADO!'
                              : ''}
                            )
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {selectedGame.nums.length === BET_SIZE && (
                          <button
                            type="button"
                            onClick={() =>
                              onLoadInVolante(selectedGame.nums, selectedGame.titulo, {
                                origemLabel: selectedGame.origemLabel ?? 'Analisador',
                                saveOrigin: selectedGame.isMirror ? 'espelho' : 'principal',
                                nota: `Analisador (${activeDraws.length} concursos)`,
                              })
                            }
                            className="inline-flex items-center gap-0.5 font-semibold text-[#141923] dark:text-slate-100 hover:text-[#EA6A00] whitespace-nowrap"
                          >
                            Volante
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedGame(null)}
                          aria-label="Remover jogo da grade"
                          className="p-0.5 text-slate-400 hover:text-[#141923] dark:hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}

                  {highlightedGroupLabel && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#141923] dark:text-slate-100 truncate">
                        Destaque: {highlightedGroupLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleHighlightGroup(null, null)}
                        className="text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white underline underline-offset-2 shrink-0"
                      >
                        Limpar
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 10×10 GRID */}
              <div className="mt-3 grid grid-cols-10 gap-[2px] sm:gap-[3px] p-1 sm:p-1.5 bg-slate-200/75 dark:bg-slate-700/75 rounded-lg border border-slate-300 dark:border-slate-700">
                {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                  const r = Math.floor(n / 10);
                  const c = n % 10;
                  const divR = borderEnds.has(c)
                    ? 'border-r-[2.5px] border-r-slate-700 dark:border-r-slate-500'
                    : '';
                  const divB = borderEnds.has(r)
                    ? 'border-b-[2.5px] border-b-slate-700 dark:border-b-slate-500'
                    : '';
                  const { bg, sub } = getCellVisualClass(n);
                  const isInspected = inspectedNum === n;

                  return (
                    <button
                      key={n}
                      type="button"
                      onMouseEnter={() => setInspectedNum(n)}
                      onClick={() =>
                        setInspectedNum((curr) => (curr === n ? null : n))
                      }
                      aria-label={`Dezena ${formatNum(n)}, saiu ${analysis.numberStats[n].freq} vezes, atraso ${analysis.numberStats[n].atraso}`}
                      className={`rounded-[4px] border py-1 sm:py-1.5 min-h-[34px] sm:min-h-[44px] flex flex-col items-center justify-center font-mono tabular-nums leading-none transition-colors select-none ${bg} ${divR} ${divB} ${
                        isInspected ? 'ring-2 ring-[#141923] dark:ring-slate-100 z-10' : ''
                      }`}
                    >
                      <span className="text-[11px] sm:text-[13px] font-bold">
                        {formatNum(n)}
                      </span>
                      <span className="text-[8.5px] sm:text-[10px] mt-0.5 opacity-85 font-medium">
                        {sub}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Quiet legend */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                {selectedDrawSet && selectedGameSet ? (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#15803D]" />
                      Acerto ({overlapHits})
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#DCFCE7] dark:bg-emerald-900/40 border border-[#22C55E]" />
                      Só no concurso
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className={`h-2.5 w-2.5 rounded-[2px] ${
                          selectedGame?.isZeroTarget ? 'bg-[#1D4ED8]' : 'bg-[#EA6A00]'
                        }`}
                      />
                      Só no jogo
                    </span>
                  </>
                ) : selectedGameSet ? (
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={`h-2.5 w-2.5 rounded-[2px] ${
                        selectedGame?.isZeroTarget ? 'bg-[#1D4ED8]' : 'bg-[#EA6A00]'
                      }`}
                    />
                    {selectedGame?.nums.length ?? BET_SIZE} dezenas selecionadas (clique em um concurso ao lado ou em Último concurso para cruzar acertos)
                  </span>
                ) : (
                  <>
                    {selectedDraw && (
                      <span className="inline-flex items-center gap-1 font-medium text-[#15803D] dark:text-emerald-400">
                        <span className="h-2.5 w-2.5 rounded-[2px] bg-[#15803D]" />
                        Conc. {selectedDraw.concurso} (20 nº)
                      </span>
                    )}
                    {gridView === 'freq' ? (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#EA6A00]" />
                          Mais quente ({analysis.maxFreq}×)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#FFF4EB] dark:bg-orange-950/35 border border-[#FED7AA] dark:border-orange-800/70" />
                          Intermediária
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#1D4ED8]" />
                          Mais fria ({analysis.minFreq}×)
                        </span>
                      </>
                    ) : gridView === 'atraso' ? (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#9A3412]" />
                          Mais atrasada ({analysis.maxAtrasoAtual} conc.)
                        </span>
                        {!isLatestDrawSelected && (
                          <span className="inline-flex items-center gap-1">
                            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#F0FDF4] dark:bg-emerald-950/40 border border-[#86EFAC] dark:border-emerald-700/70" />
                            Saiu no último
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-[2px] bg-[#1D4ED8]" />
                          Índice alto p/ 0 pts (fria ou saiu agora)
                        </span>
                        <span>Subtítulo: índice 0–100</span>
                      </>
                    )}
                  </>
                )}
              </div>

              {/* Inspected number detail bar */}
              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-300 tabular-nums min-h-[20px]">
                {inspectedStat ? (
                  <span>
                    <strong className="font-mono text-[#141923] dark:text-slate-100">
                      Dezena {formatNum(inspectedStat.num)}
                    </strong>
                    <span aria-hidden="true"> · </span>
                    Saiu <strong>{inspectedStat.freq}×</strong> (
                    {inspectedStat.pct.toFixed(1).replace('.', ',')}%)
                    <span aria-hidden="true"> · </span>
                    Atraso atual:{' '}
                    <strong>
                      {inspectedStat.atraso === 0
                        ? 'saiu no último'
                        : `${inspectedStat.atraso} conc.`}
                    </strong>
                    <span aria-hidden="true"> · </span>
                    Maior atraso: {inspectedStat.maxAtraso}
                    <span aria-hidden="true"> · </span>Q
                    {getQuadrantePadrao(inspectedStat.num) + 1}
                    {isMoldura(inspectedStat.num) ? ' · Moldura' : ' · Miolo'}
                    {isPrimo(inspectedStat.num) ? ' · Primo' : ''}
                  </span>
                ) : (
                  <span className="text-slate-400">
                    Toque ou passe o mouse em qualquer dezena para ver frequência, atraso e posição.
                  </span>
                )}
              </div>

              {/* Quick 2-column Top 15 Hot vs Cold Ranking (always 2 cols) */}
              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2">
                <div className="pr-3 sm:pr-4 border-r border-slate-200 dark:border-slate-800 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-2">
                    <span className="text-[11px] sm:text-xs font-bold text-[#B04A00] dark:text-orange-300 inline-flex items-center gap-1">
                      <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Top 15 quentes
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-2 gap-y-1 font-mono tabular-nums text-[11px] sm:text-xs">
                    {analysis.hottest.slice(0, 15).map((s) => (
                      <button
                        key={s.num}
                        type="button"
                        onClick={() => setInspectedNum(s.num)}
                        className="text-[#141923] dark:text-slate-100 hover:text-[#EA6A00]"
                      >
                        <strong className="font-bold">{formatNum(s.num)}</strong>
                        <span className="text-slate-400 text-[10px]">({s.freq})</span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectTop50('hot')}
                    className="mt-2.5 text-[11px] font-semibold text-[#B04A00] dark:text-orange-300 hover:underline"
                  >
                    Ver 50 mais quentes →
                  </button>
                </div>

                <div className="pl-3 sm:pl-4 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-2">
                    <span className="text-[11px] sm:text-xs font-bold text-[#1D4ED8] dark:text-blue-400 inline-flex items-center gap-1">
                      <Snowflake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {gridView === 'atraso' ? 'Top 15 atrasadas' : 'Top 15 frias'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-2 gap-y-1 font-mono tabular-nums text-[11px] sm:text-xs">
                    {(gridView === 'atraso'
                      ? analysis.mostOverdue
                      : analysis.coldest
                    )
                      .slice(0, 15)
                      .map((s) => (
                        <button
                          key={s.num}
                          type="button"
                          onClick={() => setInspectedNum(s.num)}
                          className="text-[#141923] dark:text-slate-100 hover:text-[#1D4ED8]"
                        >
                          <strong className="font-bold">{formatNum(s.num)}</strong>
                          <span className="text-slate-400 text-[10px]">
                            ({gridView === 'atraso' ? `${s.atraso}a` : s.freq})
                          </span>
                        </button>
                      ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectTop50('cold')}
                    className="mt-2.5 text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline"
                  >
                    Ver 50 mais frias →
                  </button>
                </div>
              </div>
            </section>

            {/* RIGHT: CONTEST & GAME SELECTOR TO MAP ON GRID */}
            <section
              aria-labelledby="seletor-grade-heading"
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 flex flex-col"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2
                    id="seletor-grade-heading"
                    className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100"
                  >
                    Visualizar na grade
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Selecione um concurso e/ou um jogo para ver onde caem as dezenas.
                  </p>
                </div>
              </div>

              <div
                role="tablist"
                aria-label="Tipo de item para plotar na grade"
                className="grid grid-cols-2 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 mt-3"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={pickerTab === 'concursos'}
                  onClick={() => setPickerTab('concursos')}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors tabular-nums ${
                    pickerTab === 'concursos'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Concursos ({activeDraws.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={pickerTab === 'jogos'}
                  onClick={() => setPickerTab('jogos')}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors tabular-nums ${
                    pickerTab === 'jogos'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Jogos ({selectableUserGames.length})
                </button>
              </div>

              {pickerTab === 'concursos' ? (
                <div className="mt-3 flex flex-col">
                  <div className="relative mb-2.5">
                    <Search
                      className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={drawSearch}
                      onChange={(e) => setDrawSearch(e.target.value)}
                      placeholder="Filtrar concurso, data ou dezena (ex: 07)"
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
                    />
                  </div>

                  <div className="max-h-[470px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800/80 pr-1">
                    {filteredDrawsList.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        Nenhum concurso encontrado neste filtro.
                      </p>
                    ) : (
                      filteredDrawsList.map((draw) => {
                        const isSelected = selectedDraw?.concurso === draw.concurso;
                        const pares = draw.dezenas.filter((n) => n % 2 === 0).length;
                        const repInfo = repeatFromPrevMap.get(draw.concurso);
                        const hitsWithGame = selectedGameSet
                          ? draw.dezenas.filter((n) => selectedGameSet.has(n)).length
                          : null;
                        const isPrizeHit =
                          hitsWithGame !== null &&
                          (hitsWithGame === 0 || hitsWithGame >= 15);

                        return (
                          <button
                            key={draw.concurso}
                            type="button"
                            onClick={() =>
                              setSelectedDraw((curr) =>
                                curr?.concurso === draw.concurso ? null : draw
                              )
                            }
                            aria-pressed={isSelected}
                            className={`w-full text-left py-2.5 px-2.5 transition-colors rounded-md ${
                              isSelected
                                ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 ring-1 ring-inset ring-[#15803D]/50'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-[#141923] dark:text-slate-100 font-mono tabular-nums">
                                Conc. {draw.concurso}
                                {draw.data && (
                                  <span className="font-sans font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                                    {draw.data}
                                  </span>
                                )}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] shrink-0">
                                {hitsWithGame !== null ? (
                                  <strong
                                    className={
                                      isPrizeHit ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200'
                                    }
                                  >
                                    {hitsWithGame} pts
                                  </strong>
                                ) : (
                                  <span className="text-slate-400">
                                    {repInfo && (
                                      <span
                                        className="text-[#15803D] dark:text-emerald-400 font-semibold mr-1.5"
                                        title={`${repInfo.repeated.length} repetida(s) do concurso ${repInfo.prev.concurso}`}
                                      >
                                        {repInfo.repeated.length} rep.
                                      </span>
                                    )}
                                    {pares}P/{20 - pares}I
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="mt-1 font-mono tabular-nums text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug truncate">
                              {formatGameList(draw.dezenas)}
                            </div>
                          </button>
                        );
                      })
                    )}
                    {activeDraws.length > 120 && !drawSearch.trim() && (
                      <p className="py-2.5 text-center text-[11px] text-slate-400">
                        Exibindo os 120 mais recentes — use a busca para localizar qualquer concurso.
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-3 max-h-[510px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800/80 pr-1">
                  {selectableUserGames.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      Gere jogos abaixo ou salve apostas para compará-las diretamente na grade.
                    </p>
                  ) : (
                    selectableUserGames.map((g) => {
                      const active = selectedGame?.id === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() =>
                            setSelectedGame((curr) => (curr?.id === g.id ? null : g))
                          }
                          aria-pressed={active}
                          className={`w-full text-left py-2.5 px-2.5 transition-colors rounded-md ${
                            active
                              ? g.isZeroTarget
                                ? 'bg-[#EFF6FF] dark:bg-blue-950/40 ring-1 ring-inset ring-[#1D4ED8]/50'
                                : 'bg-[#FFF4EB] dark:bg-orange-950/35 ring-1 ring-inset ring-[#EA6A00]/60'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span
                                className={`font-bold truncate ${
                                  g.isMirror ? 'text-[#1D4ED8] dark:text-blue-400' : 'text-[#141923] dark:text-slate-100'
                                }`}
                              >
                                {g.titulo}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] font-bold text-[#15803D] dark:text-emerald-400 whitespace-nowrap shrink-0">
                                {g.nums.length} nº
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {active ? 'Na grade' : g.origemLabel}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            Méd. {g.perf.avgHits.toFixed(1).replace('.', ',')} · Mín.{' '}
                            {g.perf.minHits} · Máx. {g.perf.maxHits}
                            {g.perf.premiados > 0 && (
                              <span className="text-[#15803D] dark:text-emerald-400 font-semibold">
                                {' '}
                                · {g.perf.premiados} prem.
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </section>
          </div>

          {/* DRAW-TO-DRAW REPEATS COMPARATOR & SEQUENTIAL HISTORY */}
          <DrawRepeatsSection
            allDraws={effectiveAllDraws}
            activeDraws={activeDraws}
            windowSize={windowSize}
            repeatFromPrevMap={repeatFromPrevMap}
            onHighlightGroup={(nums, label) => {
              if (nums && label) setSelectedGame(null);
              handleHighlightGroup(nums, label);
            }}
            onCopyText={onCopyText}
          />

          {/* CUSTOM POOL SIZE ANALYZER (50, 55, 60, 65, 70, 75, 80 or any 10–95) */}
          <CustomPoolAnalyzerSection
            analysis={analysis}
            activeDraws={activeDraws}
            windowSize={windowSize}
            volanteSelected={volanteSelected}
            volanteFixed={volanteFixed}
            volanteExcluded={volanteExcluded}
            fechamento={fechamento}
            plottedOverlayId={selectedGame?.id ?? null}
            onPlotOnGrid={(id, nums, label, isCold) => {
              setSelectedGame({
                id,
                titulo: label,
                origemLabel: 'Analisador',
                nums,
                isZeroTarget: Boolean(isCold),
              });
              setHighlightedGroupNums(null);
              setHighlightedGroupLabel(null);
              gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            onClearPlot={() => setSelectedGame(null)}
            onLoadInVolante={onLoadInVolante}
            onSendToFechamento={onSendPoolToFechamento}
            onCopyText={onCopyText}
            savedGames={savedGames}
            onSaveGame={onSaveGame}
            onSaveManyGames={onSaveManyGames}
            onNotify={onNotify}
          />

          {/* SMART PATTERN GENERATOR */}
          <section
            aria-labelledby="gerador-inteligente-heading"
            className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2
                  id="gerador-inteligente-heading"
                  className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
                >
                  Gerador inteligente por padrões
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  Cria jogos ponderados pelos últimos {analysis.drawCount.toLocaleString('pt-BR')}{' '}
                  concursos — para buscar alta pontuação ou <strong className="text-[#141923] dark:text-slate-100">0 pontos</strong>.
                </p>
              </div>
              <span className="text-xs text-slate-400">
                Base: janela de {windowSize === 'all' ? 'todos os' : windowSize} concursos
              </span>
            </div>

            {/* Strategy Cards (2 cols on mobile, 3 on desktop) */}
            <div
              role="radiogroup"
              aria-label="Estratégia do gerador inteligente"
              className="grid grid-cols-2 lg:grid-cols-3 gap-2.5"
            >
              {SMART_STRATEGIES.map((st) => {
                const active = strategyId === st.id;
                const isZero = st.objetivo === 'zero' || st.objetivo === 'par';
                return (
                  <button
                    key={st.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setStrategyId(st.id)}
                    className={`text-left p-3 sm:p-3.5 rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-[#EA6A00] ${
                      active
                        ? isZero
                          ? 'bg-[#EFF6FF] dark:bg-blue-950/40 border-[#1D4ED8] text-[#141923] dark:text-slate-100'
                          : 'bg-[#FFF4EB] dark:bg-orange-950/35 border-[#EA6A00] text-[#141923] dark:text-slate-100'
                        : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {st.objetivoLabel}
                    </div>
                    <div
                      className={`font-display text-xs sm:text-sm font-bold mt-0.5 ${
                        active
                          ? isZero
                            ? 'text-[#1D4ED8] dark:text-blue-400'
                            : 'text-[#B04A00] dark:text-orange-300'
                          : 'text-[#141923] dark:text-slate-100'
                      }`}
                    >
                      {st.label}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug hidden sm:block">
                      {st.descricao}
                    </p>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 sm:hidden leading-relaxed">
              {currentStrategy.descricao}
            </p>

            {/* Automatic statistical filters */}
            <GeneratorFiltersPanel
              filters={generatorFilters}
              hasLatestDraw={activeDraws.length > 0}
              onChange={onChangeGeneratorFilters}
            />

            {/* Controls bar */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="inline-flex items-center gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {strategyId === 'zero-espelho' ? 'Pares:' : 'Jogos:'}
                </span>
                <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80">
                  {[1, 3, 5, 6].map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      onClick={() => setGenCount(qty)}
                      className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md tabular-nums ${
                        genCount === qty
                          ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                      }`}
                    >
                      {qty}
                    </button>
                  ))}
                </div>
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-200 select-none">
                <input
                  type="checkbox"
                  checked={avoidLatestDraw}
                  onChange={(e) => setAvoidLatestDraw(e.target.checked)}
                  className="h-4 w-4 accent-[#EA6A00] rounded"
                />
                Evitar 20 do último concurso
              </label>

              {hasLocks && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-200 select-none">
                  <input
                    type="checkbox"
                    checked={useVolanteLocks}
                    onChange={(e) => setUseVolanteLocks(e.target.checked)}
                    className="h-4 w-4 accent-[#9A3412] rounded"
                  />
                  Respeitar travas ({volanteFixed.size} fix. / {volanteExcluded.size} excl.)
                </label>
              )}

              <button
                type="button"
                onClick={handleGenerateSmart}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white rounded-lg transition-colors whitespace-nowrap shrink-0 sm:ml-auto ${
                  strategyId === 'zero-frias' || strategyId === 'zero-espelho'
                    ? 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                    : 'bg-[#EA6A00] hover:bg-[#C95800]'
                }`}
              >
                <Dices className="h-4 w-4" aria-hidden="true" />
                Gerar jogos por padrão
              </button>
            </div>

            {/* Generated Pattern Games */}
            {generatedGames.length > 0 && (
              <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100 tabular-nums">
                    Sugestões geradas ({generatedGames.length}) · Toque em &ldquo;Grade&rdquo; para visualizar
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onSaveManyGames(
                          generatedGames.map((g) => ({
                            titulo: g.titulo,
                            nums: g.nums,
                            origem: g.isMirror ? 'espelho' : 'principal',
                            nota: `Analisador (${activeDraws.length} conc.)`,
                          }))
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded-md whitespace-nowrap shrink-0"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Salvar todos
                    </button>
                    <button
                      type="button"
                      onClick={() => setGeneratedGames([])}
                      className="text-xs text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white"
                    >
                      Limpar
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-6">
                  {generatedGames.map((g) => {
                    const isPlotted = selectedGame?.id === g.id;
                    return (
                      <article
                        key={g.id}
                        className="pt-4 border-t border-slate-200 dark:border-slate-800 first:border-t-0 first:pt-0 lg:[&:nth-child(2)]:border-t-0 lg:[&:nth-child(2)]:pt-0"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                          <div className="min-w-0">
                            <h4
                              className={`text-sm font-bold truncate ${
                                g.isZeroTarget ? 'text-[#1D4ED8] dark:text-blue-400' : 'text-[#141923] dark:text-slate-100'
                              }`}
                            >
                              {g.titulo}
                            </h4>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                              Méd. {g.perf.avgHits.toFixed(2).replace('.', ',')} pts
                              <span aria-hidden="true"> · </span>
                              Mín.{' '}
                              <strong
                                className={
                                  g.perf.minHits === 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                                }
                              >
                                {g.perf.minHits}
                              </strong>
                              <span aria-hidden="true"> · </span>
                              Máx.{' '}
                              <strong
                                className={
                                  g.perf.maxHits >= 15 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                                }
                              >
                                {g.perf.maxHits}
                              </strong>
                              {g.perf.premiados > 0 && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className="text-[#15803D] dark:text-emerald-400 font-semibold">
                                    {g.perf.premiados} prem.
                                  </span>
                                </>
                              )}
                              {generatorFilters.enabled && !g.matchedFilters && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className="text-[#B45309] dark:text-amber-400 font-sans font-medium">
                                    aprox. do filtro
                                  </span>
                                </>
                              )}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isPlotted) {
                                  setSelectedGame(null);
                                } else {
                                  setSelectedGame({
                                    id: g.id,
                                    titulo: g.titulo,
                                    origemLabel: 'Analisador',
                                    nums: g.nums,
                                    isMirror: g.isMirror,
                                    isZeroTarget: g.isZeroTarget,
                                  });
                                  gridRef.current?.scrollIntoView({
                                    behavior: 'smooth',
                                    block: 'start',
                                  });
                                }
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                isPlotted
                                  ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923]'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                              }`}
                            >
                              <Eye className="h-3 w-3" aria-hidden="true" />
                              {isPlotted ? 'Na grade' : 'Grade'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenTicketGuide(
                                  generatedGames.map((item) => ({
                                    id: item.id,
                                    titulo: item.titulo,
                                    subtitulo: `Analisador (${activeDraws.length} conc.)`,
                                    nums: item.nums,
                                    isMirror: item.isZeroTarget,
                                  })),
                                  generatedGames.findIndex((item) => item.id === g.id)
                                )
                              }
                              title="Guia linha por linha para preencher o volante"
                              aria-label={`Preencher volante de ${g.titulo}`}
                              className="p-1.5 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onLoadInVolante(g.nums, g.titulo, {
                                  origemLabel: 'Analisador',
                                  saveOrigin: g.isMirror ? 'espelho' : 'principal',
                                  nota: `Analisador (${activeDraws.length} conc.)`,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap shrink-0"
                            >
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                              Volante
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onCopyText(formatGameList(g.nums), `${g.titulo} copiado.`)
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap shrink-0"
                            >
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              Copiar
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSaveGame(
                                  g.titulo,
                                  g.nums,
                                  g.isMirror ? 'espelho' : 'principal'
                                )
                              }
                              aria-label={`Salvar ${g.titulo}`}
                              className="p-1.5 text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 rounded-md"
                            >
                              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <NumberMatrix
                          nums={g.nums}
                          variant={g.isZeroTarget ? 'mirror' : 'default'}
                          highlights={selectedDrawSet ?? undefined}
                          dense
                        />
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* QUADRANT, LINE & COLUMN DENSITY HEATMAP + SAMPLES */}
          <QuadrantHeatmapSection
            analysis={analysis}
            gradeMode={gradeMode}
            highlightedGroupNums={highlightedGroupNums}
            highlightedGroupLabel={highlightedGroupLabel}
            onChangeGrade={setGradeMode}
            onHighlightGroup={handleHighlightGroup}
            onGenerateQuadSample={handleGenerateQuadSample}
          />

          {/* CYCLE, CONSECUTIVE STREAKS & CO-OCCURRING PAIRS */}
          <CyclePatternsSection
            data={cyclePatterns}
            onHighlightGroup={handleHighlightGroup}
            onInspectNum={(n) => {
              setInspectedNum(n);
              gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }}
            onLoadMissingInVolante={(missing) =>
              onLoadInVolante(
                missing.slice(0, BET_SIZE),
                `Faltantes do ciclo #${cyclePatterns.cycleNumber} (${Math.min(missing.length, BET_SIZE)} nº)`,
                {
                  origemLabel: 'Analisador',
                  saveOrigin: 'manual',
                  nota: `${Math.min(missing.length, BET_SIZE)} dezenas faltantes do ciclo #${cyclePatterns.cycleNumber}`,
                }
              )
            }
          />
        </>
      )}
    </div>
  );
}
