import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Ban,
  BarChart3,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Copy,
  Dices,
  Download,
  Eye,
  GitCompare,
  History,
  LayoutGrid,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Snowflake,
  Sparkles,
  Square,
  Target,
  Trash2,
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
import type { AnalysisWindow, HistoricalDraw } from '../utils/analyzer';
import { ANALYSIS_WINDOWS, analyzeDraws } from '../utils/analyzer';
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
  getQuadrantePadrao,
  isMoldura,
  isPrimo,
} from '../utils/lotomania';
import {
  ZERO_ADVANCED_STRATEGIES,
  appendZeroExecutionHistory,
  buildComplement,
  clearZeroExecutionHistory,
  computePairwiseOverlapStats,
  computeZeroDetailedStats,
  exportGamesAsCsv,
  exportGamesAsTxt,
  generateExclusionEngineSets,
  generateZeroStrategyGames,
  optimizeZeroPortfolio,
  readZeroExecutionHistory,
  runWalkForwardSimulation,
  runZeroGeneticAlgorithm,
  type GAProgress,
  type GAWeights,
  type PortfolioResult,
  type WalkForwardProgress,
  type WalkForwardReport,
  type ZeroAdvancedStrategyId,
  type ZeroEngineGame,
  type ZeroExecutionRecord,
} from '../utils/zeroPontosEngine';
import { NumberMatrix } from './NumberMatrix';
import { ZeroPoolAnalyzerSection } from './ZeroPoolAnalyzerSection';

type ZeroGridView = 'zero' | 'frias' | 'atraso';
type ZeroWorkspaceTab = 'estatisticas' | 'genetico' | 'simulacao' | 'historico';
type StatSortKey =
  | 'num'
  | 'freqTotal'
  | 'freq10'
  | 'freq20'
  | 'freq50'
  | 'freq100'
  | 'atrasoAtual'
  | 'intervaloMedioAusencia'
  | 'repeticoesConsecutivas'
  | 'zeroScore';

interface ZeroPontosTabProps {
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

const DEFAULT_GA_WEIGHTS: GAWeights = {
  zeroHits: 0.3,
  lowHits: 0.2,
  diversity: 0.2,
  outOfSample: 0.2,
  stability: 0.1,
};

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ZeroPontosTab({
  volanteSelected,
  latestDraw: appLatestDraw = null,
  localDrawHistory,
  onLoadInVolante,
  onSaveGame,
  onSaveManyGames,
  onCopyText,
  onNotify,
  onSendDrawToConferidor,
  onOpenTicketGuide,
}: ZeroPontosTabProps) {
  const isOnline = useOnlineStatus();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const gamesRef = useRef<HTMLDivElement | null>(null);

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

  // Core UI state
  const [windowSize, setWindowSize] = useState<AnalysisWindow>(50);
  const [gridView, setGridView] = useState<ZeroGridView>('zero');
  const [gradeMode, setGradeMode] = useState<GradeMode>(2);
  const [showLatestDraw, setShowLatestDraw] = useState<boolean>(false);
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);
  const [excludeRecentDraws, setExcludeRecentDraws] = useState<0 | 1 | 2>(1);
  const [balanceQuadrants, setBalanceQuadrants] = useState<boolean>(true);
  const [selectedNums, setSelectedNums] = useState<Set<number>>(() => new Set());
  const [plottedNums, setPlottedNums] = useState<{ label: string; nums: number[] } | null>(null);

  // Strategy & Generator state
  const [strategyId, setStrategyId] = useState<ZeroAdvancedStrategyId>('combinada');
  const [gameQty, setGameQty] = useState<number>(6);
  const [customPortfolioInput, setCustomPortfolioInput] = useState<string>('10');
  const [generatedGames, setGeneratedGames] = useState<ZeroEngineGame[]>([]);
  const [expandedComplementIds, setExpandedComplementIds] = useState<Set<string>>(() => new Set());
  const [compareIds, setCompareIds] = useState<string[]>([]);

  // Workspace tab
  const [workspaceTab, setWorkspaceTab] = useState<ZeroWorkspaceTab>('estatisticas');

  // Detailed Stats table state
  const [statSearch, setStatSearch] = useState<string>('');
  const [statSortKey, setStatSortKey] = useState<StatSortKey>('zeroScore');
  const [statSortAsc, setStatSortAsc] = useState<boolean>(false);
  const [showAllStatsRows, setShowAllStatsRows] = useState<boolean>(false);

  // Manual Exclusion builder state
  const [manualExcludedSet, setManualExcludedSet] = useState<Set<number>>(() => new Set());
  const [showExclusionPicker, setShowExclusionPicker] = useState<boolean>(false);

  // Genetic Algorithm state (async chunked)
  const [gaPopSize, setGaPopSize] = useState<number>(40);
  const [gaGenerations, setGaGenerations] = useState<number>(25);
  const [gaMutationRate, setGaMutationRate] = useState<number>(0.15);
  const [gaCrossoverRate, setGaCrossoverRate] = useState<number>(0.75);
  const [gaSelection, setGaSelection] = useState<'torneio' | 'roleta'>('torneio');
  const [gaElitism, setGaElitism] = useState<number>(4);
  const [gaDiversityTarget, setGaDiversityTarget] = useState<number>(0.35);
  const [gaWeights, setGaWeights] = useState<GAWeights>(DEFAULT_GA_WEIGHTS);
  const [isRunningGA, setIsRunningGA] = useState<boolean>(false);
  const [gaProgress, setGaProgress] = useState<GAProgress | null>(null);
  const gaAbortRef = useRef<AbortController | null>(null);

  // Portfolio optimization result
  const [portfolioResult, setPortfolioResult] = useState<PortfolioResult | null>(null);

  // Walk-Forward simulation state (async chunked)
  const [wfTestDraws, setWfTestDraws] = useState<number>(50);
  const [wfTrainWindow, setWfTrainWindow] = useState<number>(50);
  const [wfGamesPerStep, setWfGamesPerStep] = useState<number>(2);
  const [wfStrategies, setWfStrategies] = useState<ZeroAdvancedStrategyId[]>([
    'estatistica',
    'exclusao',
    'genetico',
    'diversificacao',
    'combinada',
  ]);
  const [isRunningWF, setIsRunningWF] = useState<boolean>(false);
  const [wfProgress, setWfProgress] = useState<WalkForwardProgress | null>(null);
  const [wfReport, setWfReport] = useState<WalkForwardReport | null>(null);
  const wfAbortRef = useRef<AbortController | null>(null);

  // Execution history
  const [executionHistory, setExecutionHistory] = useState<ZeroExecutionRecord[]>(() =>
    readZeroExecutionHistory()
  );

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

  useEffect(() => {
    if (!isOnline || didAutoRefreshRef.current) return;
    if (allOfficialDraws.length === 0 || isCachedHistoryStale(cachedInit)) {
      didAutoRefreshRef.current = true;
      void fetchHistory(false);
    }
  }, [allOfficialDraws.length, cachedInit, isOnline, fetchHistory]);

  // Cancel background runs on unmount
  useEffect(() => {
    return () => {
      gaAbortRef.current?.abort();
      wfAbortRef.current?.abort();
    };
  }, []);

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
  const detailedStats = useMemo(
    () => computeZeroDetailedStats(effectiveAllDraws, activeDraws),
    [effectiveAllDraws, activeDraws]
  );
  const borderEnds = useMemo(() => getBorderEnds(gradeMode), [gradeMode]);

  const latestDraw = effectiveAllDraws.length > 0 ? effectiveAllDraws[0] : null;
  const secondLatestDraw = effectiveAllDraws.length > 1 ? effectiveAllDraws[1] : null;
  const latestDrawSet = useMemo(
    () => new Set<number>(latestDraw ? latestDraw.dezenas : []),
    [latestDraw]
  );

  const ultimoCount = latestDraw ? latestDraw.dezenas.length : 20;
  const naoUltimoCount = latestDraw ? TOTAL_NUMBERS - latestDraw.dezenas.length : 80;
  const unionLast2 = useMemo(() => {
    const s = new Set<number>();
    latestDraw?.dezenas.forEach((n) => s.add(n));
    secondLatestDraw?.dezenas.forEach((n) => s.add(n));
    return s;
  }, [latestDraw, secondLatestDraw]);
  const naoUltimos2Count = TOTAL_NUMBERS - unionLast2.size;
  const friasCount = 50;
  const atrasoCount = useMemo(() => analysis.numberStats.filter((s) => s.atraso > 0).length, [analysis]);
  const alvoZeroCount = TOTAL_NUMBERS;

  const excludedRecentSet = useMemo(() => {
    const set = new Set<number>();
    if (excludeRecentDraws >= 1 && latestDraw) {
      latestDraw.dezenas.forEach((n) => set.add(n));
    }
    if (excludeRecentDraws >= 2 && secondLatestDraw) {
      secondLatestDraw.dezenas.forEach((n) => set.add(n));
    }
    return set;
  }, [excludeRecentDraws, latestDraw, secondLatestDraw]);

  // Exclusion engine sets
  const exclusionEngineOutput = useMemo(() => {
    if (activeDraws.length === 0) return { sets: [], pairwiseStats: { avgOverlap: 0, maxOverlap: 0, minOverlap: 0, avgDiversityPct: 100 } };
    return generateExclusionEngineSets({
      draws: activeDraws,
      fixedNums: Array.from(selectedNums),
      blockedNums: Array.from(excludedRecentSet),
      manualExcludedSet:
        manualExcludedSet.size === BET_SIZE ? Array.from(manualExcludedSet) : undefined,
    });
  }, [activeDraws, selectedNums, excludedRecentSet, manualExcludedSet]);

  // KPI metrics
  const kpiMetrics = useMemo(() => {
    const simsCount = executionHistory.filter(
      (r) => r.tipo === 'simulacao' || r.tipo === 'comparativo'
    ).length;
    const totalHistoricalZerosGames = generatedGames.reduce(
      (acc, g) => acc + g.eval.zeroHits,
      0
    );
    const totalOosZeros = generatedGames.reduce(
      (acc, g) => acc + g.outOfSampleEval.zeroHits,
      0
    );
    const totalOosDraws = generatedGames.reduce(
      (acc, g) => acc + g.outOfSampleEval.drawCount,
      0
    );
    const wfBest = wfReport?.results.reduce(
      (acc, r) => acc + r.zeroHits,
      0
    ) ?? 0;
    const wfGamesTotal = wfReport?.results.reduce(
      (acc, r) => acc + r.gamesTested,
      0
    ) ?? 0;

    const testZeroRate =
      wfGamesTotal > 0
        ? (wfBest / wfGamesTotal) * 100
        : totalOosDraws > 0
          ? (totalOosZeros / totalOosDraws) * 100
          : 0;

    return {
      simulationsCount: simsCount + (wfReport ? 1 : 0),
      totalHistoricalZeros: totalHistoricalZerosGames + wfBest,
      testZeroRate,
    };
  }, [executionHistory, generatedGames, wfReport]);

  function handleSetExcludeRecentDraws(mode: 0 | 1 | 2) {
    if (mode > 0 && !latestDraw) {
      void fetchHistory(true);
      return;
    }
    const nextMode: 0 | 1 | 2 = excludeRecentDraws === mode ? 0 : mode;
    setExcludeRecentDraws(nextMode);
    if (nextMode > 0) {
      setShowLatestDraw(false);
      const nextBlocked = new Set<number>();
      if (nextMode >= 1 && latestDraw) latestDraw.dezenas.forEach((n) => nextBlocked.add(n));
      if (nextMode >= 2 && secondLatestDraw) {
        secondLatestDraw.dezenas.forEach((n) => nextBlocked.add(n));
      }
      setSelectedNums((prev) => {
        let removed = 0;
        const cleaned = new Set<number>();
        prev.forEach((n) => {
          if (nextBlocked.has(n)) removed++;
          else cleaned.add(n);
        });
        if (removed > 0) {
          onNotify(
            `${nextMode === 2 ? 'Não últimos 2 concursos' : 'Não último concurso'} ativo: ${removed} dezena(s) removida(s) da grade.`,
            'info'
          );
        }
        return cleaned;
      });
    }
  }

  function toggleNumber(n: number) {
    setInspectedNum(n);
    if (excludeRecentDraws > 0 && excludedRecentSet.has(n)) {
      onNotify(
        `Dezena ${formatNum(n)} saiu ${
          excludeRecentDraws === 2 ? 'nos últimos 2 concursos' : 'no último concurso'
        } e está bloqueada da grade.`,
        'warning'
      );
      return;
    }
    setSelectedNums((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n);
      else {
        if (next.size >= BET_SIZE) {
          onNotify('Você pode fixar no máximo 50 dezenas base para o jogo.', 'warning');
          return next;
        }
        next.add(n);
      }
      return next;
    });
  }

  async function handleGenerateGames() {
    if (activeDraws.length === 0) {
      onNotify('Carregue os concursos primeiro para gerar jogos de 0 pontos.', 'warning');
      return;
    }
    if (strategyId === 'genetico') {
      await handleRunGeneticAlgorithm();
      return;
    }

    const games = generateZeroStrategyGames({
      strategyId,
      count: gameQty,
      draws: activeDraws,
      fixedNums: Array.from(selectedNums),
      blockedNums: Array.from(excludedRecentSet),
      balanceQuadrants,
    });

    setGeneratedGames(games);
    setCompareIds([]);
    if (games.length > 0) {
      setPlottedNums({ label: games[0].titulo, nums: games[0].nums });
    }
    const totalZeros = games.reduce((acc, g) => acc + g.eval.zeroHits, 0);
    const avgHits =
      games.reduce((acc, g) => acc + g.eval.avgHits, 0) / Math.max(1, games.length);
    const oosZeros = games.reduce((acc, g) => acc + g.outOfSampleEval.zeroHits, 0);
    const oosDraws = games.reduce((acc, g) => acc + g.outOfSampleEval.drawCount, 0);

    setExecutionHistory(
      appendZeroExecutionHistory({
        tipo: 'geracao',
        strategyLabel: ZERO_ADVANCED_STRATEGIES.find((s) => s.id === strategyId)!.label,
        paramsSummary: `Janela ${windowSize === 'all' ? 'Todos' : windowSize} · ${gameQty} jogos · ${excludeRecentDraws > 0 ? `Bloq. ${excludeRecentDraws} ult.` : 'Sem bloq.'}`,
        gamesCount: games.length,
        drawsAnalyzed: activeDraws.length,
        zeroHitsFound: totalZeros,
        validationRatePct: oosDraws > 0 ? (oosZeros / oosDraws) * 100 : 0,
        avgHits,
        sampleGames: games.slice(0, 3).map((g) => ({ titulo: g.titulo, nums: g.nums })),
      })
    );

    onNotify(
      `${games.length} jogo(s) gerados pela estratégia "${ZERO_ADVANCED_STRATEGIES.find((s) => s.id === strategyId)!.shortLabel}".`,
      'success'
    );
  }

  async function handleRunGeneticAlgorithm() {
    if (activeDraws.length < 5) {
      onNotify('São necessários ao menos 5 concursos na janela para o Algoritmo Genético.', 'warning');
      return;
    }
    if (isRunningGA) return;

    gaAbortRef.current?.abort();
    const controller = new AbortController();
    gaAbortRef.current = controller;

    setIsRunningGA(true);
    setWorkspaceTab('genetico');
    setGaProgress({
      generation: 0,
      totalGenerations: gaGenerations,
      bestFitness: 0,
      bestZeroCount: 0,
      bestOutOfSampleAvg: 10,
      avgDiversityPct: 0,
    });

    try {
      const result = await runZeroGeneticAlgorithm(
        activeDraws,
        {
          populationSize: gaPopSize,
          generations: gaGenerations,
          mutationRate: gaMutationRate,
          crossoverRate: gaCrossoverRate,
          selectionMethod: gaSelection,
          elitismCount: gaElitism,
          diversityTarget: gaDiversityTarget,
          weights: gaWeights,
          outputCount: Math.max(1, Math.min(20, gameQty)),
          fixedNums: Array.from(selectedNums),
          blockedNums: Array.from(excludedRecentSet),
          balanceQuadrants,
        },
        (p) => setGaProgress(p),
        controller.signal
      );

      if (result.games.length > 0) {
        setGeneratedGames(result.games);
        setCompareIds([]);
        setPlottedNums({ label: result.games[0].titulo, nums: result.games[0].nums });
        const totalZeros = result.games.reduce((acc, g) => acc + g.eval.zeroHits, 0);
        const avgHits =
          result.games.reduce((acc, g) => acc + g.eval.avgHits, 0) /
          Math.max(1, result.games.length);
        const oosZeros = result.games.reduce((acc, g) => acc + g.outOfSampleEval.zeroHits, 0);
        const oosDraws = result.games.reduce((acc, g) => acc + g.outOfSampleEval.drawCount, 0);

        setExecutionHistory(
          appendZeroExecutionHistory({
            tipo: 'genetico',
            strategyLabel: 'Algoritmo genético multiobjetivo',
            paramsSummary: `Pop ${gaPopSize} · ${result.generationsCompleted}/${gaGenerations} ger. · Mut ${Math.round(gaMutationRate * 100)}% · Div ${result.avgDiversityPct.toFixed(0)}%`,
            gamesCount: result.games.length,
            drawsAnalyzed: activeDraws.length,
            zeroHitsFound: totalZeros,
            validationRatePct: oosDraws > 0 ? (oosZeros / oosDraws) * 100 : 0,
            avgHits,
            sampleGames: result.games.slice(0, 3).map((g) => ({ titulo: g.titulo, nums: g.nums })),
          })
        );
      }

      onNotify(
        result.cancelled
          ? `Algoritmo genético interrompido na geração ${result.generationsCompleted}. Melhores jogos mantidos.`
          : `Algoritmo genético concluído (${result.generationsCompleted} gerações · diversidade ${result.avgDiversityPct.toFixed(0)}%).`,
        result.cancelled ? 'info' : 'success'
      );
    } finally {
      setIsRunningGA(false);
    }
  }

  async function handleRunWalkForward(compareAll = false) {
    if (effectiveAllDraws.length < 20) {
      onNotify('Carregue ao menos 20 concursos para executar a simulação Walk-Forward.', 'warning');
      return;
    }
    if (isRunningWF) return;

    const strategiesToRun: ZeroAdvancedStrategyId[] = compareAll
      ? ['estatistica', 'exclusao', 'genetico', 'diversificacao', 'combinada']
      : wfStrategies.length > 0
        ? wfStrategies
        : [strategyId];

    if (compareAll) {
      setWfStrategies(strategiesToRun);
    }

    wfAbortRef.current?.abort();
    const controller = new AbortController();
    wfAbortRef.current = controller;

    setIsRunningWF(true);
    setWorkspaceTab('simulacao');
    setWfProgress({
      completedSteps: 0,
      totalSteps: Math.min(
        Math.max(1, effectiveAllDraws.length - wfTrainWindow),
        wfTestDraws
      ) * strategiesToRun.length,
      currentStrategy: strategiesToRun[0],
    });

    try {
      const report = await runWalkForwardSimulation(
        effectiveAllDraws,
        {
          totalTestDraws: wfTestDraws,
          trainWindowSize: wfTrainWindow,
          gamesPerStep: wfGamesPerStep,
          strategies: strategiesToRun,
          excludeRecentDraws,
          balanceQuadrants,
        },
        (p) => setWfProgress(p),
        controller.signal
      );

      setWfReport(report);

      const totalZeros = report.results.reduce((acc, r) => acc + r.zeroHits, 0);
      const totalTested = report.results.reduce((acc, r) => acc + r.gamesTested, 0);
      const avgHits =
        report.results.length > 0
          ? report.results.reduce((acc, r) => acc + r.avgHits, 0) / report.results.length
          : 0;

      if (report.drawsTested > 0) {
        setExecutionHistory(
          appendZeroExecutionHistory({
            tipo: compareAll ? 'comparativo' : 'simulacao',
            strategyLabel: compareAll
              ? 'Comparativo completo (5 estratégias)'
              : `${strategiesToRun.length} estratégia(s) Walk-Forward`,
            paramsSummary: `${report.drawsTested} conc. teste · Janela treino ${wfTrainWindow} · ${wfGamesPerStep} jg/conc.`,
            gamesCount: totalTested,
            drawsAnalyzed: report.drawsTested,
            zeroHitsFound: totalZeros,
            validationRatePct: totalTested > 0 ? (totalZeros / totalTested) * 100 : 0,
            avgHits,
            sampleGames: [],
          })
        );
      }

      onNotify(
        report.cancelled
          ? 'Simulação Walk-Forward interrompida pelo usuário.'
          : `Simulação concluída: ${totalTested.toLocaleString('pt-BR')} jogos testados em ${report.drawsTested} concursos sem vazamento futuro.`,
        report.cancelled ? 'info' : 'success'
      );
    } finally {
      setIsRunningWF(false);
    }
  }

  function handleOptimizePortfolio(customSize?: number) {
    if (activeDraws.length === 0) {
      onNotify('Carregue os concursos primeiro para otimizar um portfólio.', 'warning');
      return;
    }
    const target = Math.max(
      1,
      Math.min(100, Math.round(customSize ?? (Number.parseInt(customPortfolioInput, 10) || gameQty)))
    );
    const result = optimizeZeroPortfolio({
      targetSize: target,
      draws: activeDraws,
      fixedNums: Array.from(selectedNums),
      blockedNums: Array.from(excludedRecentSet),
      balanceQuadrants,
      extraCandidates: generatedGames,
    });

    setPortfolioResult(result);
    setGeneratedGames(result.games);
    setCompareIds([]);
    if (result.games.length > 0) {
      setPlottedNums({ label: result.games[0].titulo, nums: result.games[0].nums });
    }

    const totalZeros = result.games.reduce((acc, g) => acc + g.eval.zeroHits, 0);
    const avgHits =
      result.games.reduce((acc, g) => acc + g.eval.avgHits, 0) /
      Math.max(1, result.games.length);
    const oosZeros = result.games.reduce((acc, g) => acc + g.outOfSampleEval.zeroHits, 0);
    const oosDraws = result.games.reduce((acc, g) => acc + g.outOfSampleEval.drawCount, 0);

    setExecutionHistory(
      appendZeroExecutionHistory({
        tipo: 'portfolio',
        strategyLabel: `Portfólio otimizado (${result.games.length} jogos)`,
        paramsSummary: `Diversidade ${result.diversityPct.toFixed(1)}% · Sobreposição méd. ${result.avgOverlap.toFixed(1)} nº`,
        gamesCount: result.games.length,
        drawsAnalyzed: activeDraws.length,
        zeroHitsFound: totalZeros,
        validationRatePct: oosDraws > 0 ? (oosZeros / oosDraws) * 100 : 0,
        avgHits,
        sampleGames: result.games.slice(0, 3).map((g) => ({ titulo: g.titulo, nums: g.nums })),
      })
    );

    onNotify(
      `Portfólio otimizado com ${result.games.length} jogos (diversidade média ${result.diversityPct.toFixed(1)}%).`,
      'success'
    );
  }

  function handleResetConfigs() {
    gaAbortRef.current?.abort();
    wfAbortRef.current?.abort();
    setWindowSize(50);
    setStrategyId('combinada');
    setGameQty(6);
    setExcludeRecentDraws(1);
    setBalanceQuadrants(true);
    setSelectedNums(new Set());
    setPlottedNums(null);
    setGaPopSize(40);
    setGaGenerations(25);
    setGaMutationRate(0.15);
    setGaCrossoverRate(0.75);
    setGaSelection('torneio');
    setGaElitism(4);
    setGaDiversityTarget(0.35);
    setGaWeights(DEFAULT_GA_WEIGHTS);
    setManualExcludedSet(new Set());
    setCompareIds([]);
    onNotify('Configurações restauradas para o padrão.', 'info');
  }

  function handleAddManual50Game(nums50: number[], label: string) {
    const sorted = [...nums50].sort((a, b) => a - b);
    const complementNums = buildComplement(sorted);
    const splitIdx = Math.max(1, Math.floor(activeDraws.length * 0.3));
    const oosDraws = activeDraws.length >= 10 ? activeDraws.slice(0, splitIdx) : activeDraws;
    const evalFull = evaluateZeroSingle(sorted, activeDraws);
    const evalOos = evaluateZeroSingle(sorted, oosDraws);

    const newEntry: ZeroEngineGame = {
      id: `pool50-${Date.now()}`,
      titulo: label,
      strategyId: 'combinada',
      strategyLabel: 'Analisador 0 Pontos',
      nums: sorted,
      complementNums,
      distribution: computeDistLocal(sorted),
      complementDistribution: computeDistLocal(complementNums),
      eval: evalFull,
      outOfSampleEval: evalOos,
      diversityPct: 100,
    };
    setGeneratedGames((prev) => [newEntry, ...prev]);
    setPlottedNums({ label: newEntry.titulo, nums: newEntry.nums });
    gamesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    onNotify(`"${label}" adicionado aos jogos gerados para 0 pontos.`, 'success');
  }

  function evaluateZeroSingle(nums: number[], draws: HistoricalDraw[]) {
    const res = generateZeroStrategyGames({
      strategyId: 'combinada',
      count: 1,
      draws: draws.length > 0 ? draws : activeDraws,
      fixedNums: nums,
    });
    return res[0].eval;
  }

  function computeDistLocal(nums: number[]) {
    let pares = 0;
    let baixas = 0;
    let moldura = 0;
    let primos = 0;
    let soma = 0;
    const quadrantes: [number, number, number, number] = [0, 0, 0, 0];
    const decis = new Array<number>(10).fill(0);
    for (const n of nums) {
      if (n % 2 === 0) pares++;
      if (n < 50) baixas++;
      if (isMoldura(n)) moldura++;
      if (isPrimo(n)) primos++;
      soma += n;
      quadrantes[getQuadrantePadrao(n)]++;
      decis[Math.floor(n / 10)]++;
    }
    return {
      total: nums.length,
      pares,
      impares: nums.length - pares,
      baixas,
      altas: nums.length - baixas,
      moldura,
      miolo: nums.length - moldura,
      primos,
      soma,
      quadrantes,
      decis,
      maxDecilCount: Math.max(...decis),
      maxQuadrantCount: Math.max(...quadrantes),
    };
  }

  function getHeatmapVisualClass(n: number): string {
    const stat = analysis.numberStats[n];
    if (gridView === 'zero') {
      if (stat.zeroScore >= 75) return 'bg-[#1D4ED8] text-white border-[#1E40AF]';
      if (stat.zeroScore >= 56) return 'bg-[#93C5FD] dark:bg-blue-800/80 text-[#1E3A8A] dark:text-blue-100 border-[#60A5FA] dark:border-blue-600';
      if (stat.zeroScore >= 38) return 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1E40AF] dark:text-blue-300 border-[#BFDBFE] dark:border-blue-800/70';
      return 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200 dark:border-slate-800';
    }
    if (gridView === 'frias') {
      const range = Math.max(1, analysis.maxFreq - analysis.minFreq);
      const coldRatio = 1 - (stat.freq - analysis.minFreq) / range;
      if (coldRatio >= 0.78) return 'bg-[#1D4ED8] text-white border-[#1E40AF]';
      if (coldRatio >= 0.56) return 'bg-[#93C5FD] dark:bg-blue-800/80 text-[#1E3A8A] dark:text-blue-100 border-[#60A5FA] dark:border-blue-600';
      if (coldRatio >= 0.34) return 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1E40AF] dark:text-blue-300 border-[#BFDBFE] dark:border-blue-800/70';
      return 'bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800';
    }
    const maxA = Math.max(1, analysis.maxAtrasoAtual);
    const ratio = stat.atraso / maxA;
    if (stat.atraso === 0) return 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#15803D] dark:text-emerald-400 border-[#86EFAC] dark:border-emerald-700/70';
    if (ratio >= 0.7) return 'bg-[#9A3412] text-white border-[#7C2D12]';
    if (ratio >= 0.42) return 'bg-[#FDBA74] dark:bg-orange-800/80 text-[#431407] dark:text-orange-100 border-[#FB923C] dark:border-orange-600';
    return 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800';
  }

  const plottedSet = useMemo(
    () => (plottedNums ? new Set<number>(plottedNums.nums) : null),
    [plottedNums]
  );

  function getCellVisualClass(n: number): { bg: string; sub: string } {
    const stat = analysis.numberStats[n];
    const sub =
      gridView === 'zero'
        ? `${stat.zeroScore}`
        : gridView === 'frias'
          ? `${stat.freq}×`
          : stat.atraso === 0
            ? 'últ.'
            : `${stat.atraso}a`;

    const inLatestDraw = latestDrawSet.has(n);
    const inLatest = showLatestDraw && inLatestDraw;
    const isBlockedByNotLatest =
      excludeRecentDraws > 0 && !showLatestDraw && excludedRecentSet.has(n);
    const inUserBase = selectedNums.has(n);
    const inPlotted = plottedSet?.has(n) ?? false;

    if (plottedSet) {
      if (inLatest && inPlotted) {
        return {
          bg: 'bg-[#15803D] text-white border-[#166534] ring-1 ring-inset ring-emerald-200 font-extrabold',
          sub,
        };
      }
      if (inLatest) {
        return { bg: 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#14532D] dark:text-emerald-200 border-[#22C55E]', sub };
      }
      if (isBlockedByNotLatest && !inPlotted) {
        return {
          bg: 'bg-red-50/80 dark:bg-rose-950/35 text-red-400 border-red-200/80 dark:border-rose-800/70 line-through opacity-75',
          sub: 'fora',
        };
      }
      if (inPlotted) {
        return { bg: 'bg-[#1D4ED8] text-white border-[#1E40AF]', sub };
      }
      return { bg: 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200/80 dark:border-slate-800/80', sub };
    }

    if (inLatest && inUserBase) {
      return {
        bg: 'bg-[#15803D] text-white border-[#166534] ring-2 ring-[#EA6A00] font-extrabold',
        sub,
      };
    }
    if (inLatest) {
      return {
        bg: 'bg-[#15803D] text-white border-[#166534] font-extrabold',
        sub,
      };
    }
    if (isBlockedByNotLatest) {
      return {
        bg: 'bg-red-50/80 dark:bg-rose-950/35 text-red-400 border-red-200/80 dark:border-rose-800/70 line-through opacity-75',
        sub: 'fora',
      };
    }
    if (inUserBase) {
      return {
        bg: 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] border-[#0F172A] dark:border-slate-200 font-bold',
        sub,
      };
    }
    return { bg: getHeatmapVisualClass(n), sub };
  }

  const sortedDetailedIndicators = useMemo(() => {
    const query = statSearch.trim();
    const list = detailedStats.indicators.filter((ind) => {
      if (!query) return true;
      return formatNum(ind.num).includes(query);
    });
    return [...list].sort((a, b) => {
      const av = a[statSortKey];
      const bv = b[statSortKey];
      const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : 0;
      return statSortAsc ? cmp || a.num - b.num : -cmp || a.num - b.num;
    });
  }, [detailedStats.indicators, statSearch, statSortKey, statSortAsc]);

  const comparedGamesPair = useMemo(() => {
    if (compareIds.length !== 2) return null;
    const g1 = generatedGames.find((g) => g.id === compareIds[0]);
    const g2 = generatedGames.find((g) => g.id === compareIds[1]);
    if (!g1 || !g2) return null;
    const s1 = new Set(g1.nums);
    const sharedA = g2.nums.filter((n) => s1.has(n));
    const sb1 = new Set(g1.complementNums);
    const sharedB = g2.complementNums.filter((n) => sb1.has(n));
    return { g1, g2, sharedA, sharedB };
  }, [compareIds, generatedGames]);

  const inspectedStat = inspectedNum !== null ? analysis.numberStats[inspectedNum] : null;
  const inspectedDetailed = inspectedNum !== null ? detailedStats.indicators[inspectedNum] : null;
  const currentStrategy = ZERO_ADVANCED_STRATEGIES.find((s) => s.id === strategyId)!;

  function toggleSort(key: StatSortKey) {
    if (statSortKey === key) {
      setStatSortAsc((v) => !v);
    } else {
      setStatSortKey(key);
      setStatSortAsc(key === 'num' || key === 'freqTotal');
    }
  }

  const maxRangeAvg = useMemo(
    () => Math.max(2.2, ...detailedStats.rangeDistribution.map((r) => r.avgPerDraw)),
    [detailedStats.rangeDistribution]
  );

  const maxRepeatPct = useMemo(
    () => Math.max(10, ...detailedStats.repeatDistribution.map((r) => r.pct)),
    [detailedStats.repeatDistribution]
  );

  return (
    <div className="space-y-6">
      {/* 1. HEADER + WINDOW + 6 KPI STRIP */}
      <section
        aria-labelledby="zeropontos-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1
              id="zeropontos-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Módulo 0 Pontos — Otimização para Zero Acertos
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {effectiveAllDraws.length > 0 ? (
                <>
                  Analisando{' '}
                  <strong className="text-[#141923] dark:text-slate-100">
                    {analysis.drawCount.toLocaleString('pt-BR')}
                  </strong>{' '}
                  de {effectiveAllDraws.length.toLocaleString('pt-BR')} concursos
                  {analysis.firstConcurso !== null && analysis.lastConcurso !== null && (
                    <>
                      <span aria-hidden="true"> · </span>
                      Conc. {analysis.firstConcurso} ({analysis.firstDate}) até{' '}
                      {analysis.lastConcurso} ({analysis.lastDate})
                    </>
                  )}
                </>
              ) : isLoading ? (
                'Carregando histórico oficial da Lotomania…'
              ) : (
                'Conjuntos complementares (A + B = 100), motor estatístico, algoritmo genético e simulação walk-forward.'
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

        {/* Window Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Período de análise:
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
                    onClick={() => setWindowSize(opt.value)}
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

        {/* 6-KPI Dashboard Strip */}
        {analysis.drawCount > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 pt-1">
            <div className="py-3 pr-3 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Último concurso</div>
              <div className="mt-0.5 font-mono tabular-nums text-base font-bold text-[#141923] dark:text-slate-100">
                {latestDraw ? `#${latestDraw.concurso}` : '—'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {latestDraw?.data || 'sem data'}
              </div>
            </div>

            <div className="py-3 px-3 border-b lg:border-b-0 sm:border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Concursos analisados</div>
              <div className="mt-0.5 font-mono tabular-nums text-base font-bold text-[#141923] dark:text-slate-100">
                {analysis.drawCount.toLocaleString('pt-BR')}
              </div>
              <div className="text-[11px] text-slate-400">
                de {effectiveAllDraws.length.toLocaleString('pt-BR')} totais
              </div>
            </div>

            <div className="py-3 pr-3 sm:px-3 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Jogos gerados</div>
              <div className="mt-0.5 font-mono tabular-nums text-base font-bold text-[#1D4ED8] dark:text-blue-400">
                {generatedGames.length}
              </div>
              <div className="text-[11px] text-slate-400">
                {selectedNums.size}/50 fixadas
              </div>
            </div>

            <div className="py-3 pl-3 sm:px-3 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Simulações realizadas</div>
              <div className="mt-0.5 font-mono tabular-nums text-base font-bold text-[#141923] dark:text-slate-100">
                {kpiMetrics.simulationsCount}
              </div>
              <div className="text-[11px] text-slate-400">walk-forward</div>
            </div>

            <div className="py-3 pr-3 sm:px-3 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Zeros históricos</div>
              <div
                className={`mt-0.5 font-mono tabular-nums text-base font-bold ${
                  kpiMetrics.totalHistoricalZeros > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {kpiMetrics.totalHistoricalZeros}
              </div>
              <div className="text-[11px] text-slate-400">nos conjuntos ativos</div>
            </div>

            <div className="py-3 pl-3 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Taxa de 0 pts (testes)</div>
              <div className="mt-0.5 font-mono tabular-nums text-base font-bold text-[#141923] dark:text-slate-100">
                {kpiMetrics.testZeroRate.toFixed(2).replace('.', ',')}%
              </div>
              <div className="text-[11px] text-slate-400">
                méd. repetições: {detailedStats.avgRepeticoes.toFixed(1).replace('.', ',')}/conc.
              </div>
            </div>
          </div>
        )}
      </section>

      {/* LOADING / EMPTY GUARD */}
      {isLoading && effectiveAllDraws.length === 0 ? (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#1D4ED8] dark:text-blue-400 mx-auto" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-[#141923] dark:text-slate-100">
            Carregando concursos oficiais para o módulo 0 Pontos…
          </p>
        </section>
      ) : effectiveAllDraws.length === 0 ? (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <h2 className="text-base font-bold text-[#141923] dark:text-slate-100">Nenhum concurso carregado ainda</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Clique em &ldquo;Carregar histórico oficial&rdquo; para analisar dezenas e gerar estratégias de 0 pontos.
          </p>
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => void fetchHistory(true)}
            className="mt-4 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-45 rounded-lg"
          >
            Carregar histórico oficial
          </button>
        </section>
      ) : (
        <>
          {/* 2. MAIN 2-COLUMN SPLIT: 10×10 GRID + GENERATOR CONFIGURATION */}
          <div
            ref={gridRef}
            className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-6 items-start"
          >
            {/* LEFT: 10×10 GRADE DEZENAS */}
            <section
              aria-labelledby="zero-grade-heading"
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2
                  id="zero-grade-heading"
                  className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100"
                >
                  Grade das dezenas (00–99)
                </h2>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div
                    role="radiogroup"
                    aria-label="Modo de visualização da grade 0 pontos"
                    className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'zero'}
                      onClick={() => setGridView('zero')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'zero'
                          ? 'bg-[#1D4ED8] text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#1D4ED8]'
                      }`}
                    >
                      <Target className="h-3 w-3" aria-hidden="true" />
                      Alvo 0 pts ({alvoZeroCount})
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'frias'}
                      onClick={() => setGridView('frias')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'frias'
                          ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                      }`}
                    >
                      <Snowflake className="h-3 w-3" aria-hidden="true" />
                      Frias ({friasCount})
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'atraso'}
                      onClick={() => setGridView('atraso')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'atraso'
                          ? 'bg-[#9A3412] text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#9A3412]'
                      }`}
                    >
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      Atraso ({atrasoCount})
                    </button>
                  </div>

                  {/* Preserved Último concurso button */}
                  <button
                    type="button"
                    aria-pressed={showLatestDraw}
                    disabled={!latestDraw && isLoading}
                    onClick={() => {
                      if (!latestDraw) {
                        void fetchHistory(true);
                        return;
                      }
                      setShowLatestDraw((v) => !v);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums disabled:opacity-55 ${
                      showLatestDraw
                        ? 'bg-[#15803D] border-[#166534] text-white shadow-2xs hover:bg-[#166534]'
                        : 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-700/70 text-[#15803D] dark:text-emerald-400 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50'
                    }`}
                  >
                    <History className="h-3 w-3" aria-hidden="true" />
                    Último concurso ({ultimoCount})
                  </button>

                  {/* Preserved Não último concurso button */}
                  <button
                    type="button"
                    aria-pressed={excludeRecentDraws === 1}
                    disabled={!latestDraw && isLoading}
                    onClick={() => handleSetExcludeRecentDraws(1)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums disabled:opacity-55 ${
                      excludeRecentDraws === 1
                        ? 'bg-[#DC2626] border-[#B91C1C] text-white shadow-2xs hover:bg-[#B91C1C]'
                        : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <Ban className="h-3 w-3" aria-hidden="true" />
                    Não último concurso ({naoUltimoCount})
                  </button>

                  {/* Preserved Não últimos 2 button */}
                  <button
                    type="button"
                    aria-pressed={excludeRecentDraws === 2}
                    disabled={!secondLatestDraw && isLoading}
                    onClick={() => handleSetExcludeRecentDraws(2)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums disabled:opacity-55 ${
                      excludeRecentDraws === 2
                        ? 'bg-[#991B1B] border-[#7F1D1D] text-white shadow-2xs hover:bg-[#7F1D1D]'
                        : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <Ban className="h-3 w-3" aria-hidden="true" />
                    Não últimos 2 ({naoUltimos2Count})
                  </button>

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

              {(plottedNums || (showLatestDraw && latestDraw)) && (
                <div className="mt-3 p-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1 text-xs">
                  {showLatestDraw && latestDraw && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#14532D] dark:text-emerald-200 font-semibold">
                        Concurso {latestDraw.concurso} ({latestDraw.data}) · 20 sorteadas
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onSendDrawToConferidor(latestDraw)}
                          className="text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                        >
                          Conferir
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowLatestDraw(false)}
                          aria-label="Remover destaque do último concurso"
                          className="p-0.5 text-slate-400 hover:text-[#141923] dark:hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                  {plottedNums && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1D4ED8] dark:text-blue-400 truncate">
                        Na grade: {plottedNums.label} ({plottedNums.nums.length} nº marcadas ·{' '}
                        {TOTAL_NUMBERS - plottedNums.nums.length} excluídas)
                      </span>
                      <button
                        type="button"
                        onClick={() => setPlottedNums(null)}
                        className="text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white underline underline-offset-2 shrink-0"
                      >
                        Ver mapa térmico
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
                  const divR = borderEnds.has(c) ? 'border-r-[2.5px] border-r-slate-700 dark:border-r-slate-500' : '';
                  const divB = borderEnds.has(r) ? 'border-b-[2.5px] border-b-slate-700 dark:border-b-slate-500' : '';
                  const { bg, sub } = getCellVisualClass(n);
                  const isInspected = inspectedNum === n;

                  return (
                    <button
                      key={n}
                      type="button"
                      onMouseEnter={() => setInspectedNum(n)}
                      onClick={() => toggleNumber(n)}
                      aria-pressed={selectedNums.has(n)}
                      className={`rounded-[4px] border py-1 sm:py-1.5 min-h-[34px] sm:min-h-[44px] flex flex-col items-center justify-center font-mono tabular-nums leading-none transition-colors select-none ${bg} ${divR} ${divB} ${
                        isInspected ? 'ring-2 ring-[#141923] dark:ring-slate-100 z-10' : ''
                      }`}
                    >
                      <span className="text-[11px] sm:text-[13px] font-bold">{formatNum(n)}</span>
                      <span className="text-[8.5px] sm:text-[10px] mt-0.5 opacity-85 font-medium">
                        {sub}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#1D4ED8]" />
                  {plottedNums ? 'Marcadas (Conjunto A)' : 'Índice alto p/ 0 pts'}
                </span>
                {plottedNums && (
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700" />
                    Complementares (Conjunto B)
                  </span>
                )}
                {selectedNums.size > 0 && !plottedNums && (
                  <span className="inline-flex items-center gap-1 text-[#141923] dark:text-slate-100 font-medium">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[#141923] dark:bg-slate-100" />
                    Fixadas ({selectedNums.size})
                  </span>
                )}
                {excludeRecentDraws > 0 && !showLatestDraw && latestDraw && (
                  <span className="inline-flex items-center gap-1 font-medium text-[#DC2626] dark:text-rose-400">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-red-100 dark:bg-rose-900/45 border border-red-300 dark:border-rose-700/70" />
                    Fora da grade ({excludedRecentSet.size} nº)
                  </span>
                )}
              </div>

              {/* Detailed Single-Number Inspector Bar */}
              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-300 tabular-nums min-h-[36px]">
                {inspectedStat && inspectedDetailed ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <strong className="font-mono text-[#141923] dark:text-slate-100">
                      Dezena {formatNum(inspectedStat.num)}
                    </strong>
                    <span>
                      Score 0 pts: <strong>{inspectedStat.zeroScore}</strong>
                    </span>
                    <span>
                      Histórico: <strong>{inspectedDetailed.freqTotal}×</strong>
                    </span>
                    <span>
                      10/20/50/100:{' '}
                      <strong className="font-mono">
                        {inspectedDetailed.freq10}/{inspectedDetailed.freq20}/
                        {inspectedDetailed.freq50}/{inspectedDetailed.freq100}
                      </strong>
                    </span>
                    <span>
                      Atraso:{' '}
                      <strong>
                        {inspectedDetailed.atrasoAtual === 0
                          ? 'último conc.'
                          : `${inspectedDetailed.atrasoAtual} conc.`}
                      </strong>
                    </span>
                    <span>
                      Méd. ausência:{' '}
                      <strong>
                        {inspectedDetailed.intervaloMedioAusencia.toFixed(1).replace('.', ',')}
                      </strong>
                    </span>
                    <span>
                      Repetições seguidas: <strong>{inspectedDetailed.repeticoesConsecutivas}×</strong>
                    </span>
                    <span className="text-slate-400">
                      Q{getQuadrantePadrao(inspectedStat.num) + 1} ·{' '}
                      {isMoldura(inspectedStat.num) ? 'Moldura' : 'Miolo'}
                      {isPrimo(inspectedStat.num) ? ' · Primo' : ''}
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-400">
                    Passe o mouse ou toque em qualquer dezena para consultar frequência (10/20/50/100/total), atraso, intervalo médio e repetições.
                  </span>
                )}
              </div>

              {/* Top 15 Coldest vs Most Overdue */}
              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2">
                <div className="pr-3 sm:pr-4 border-r border-slate-200 dark:border-slate-800 min-w-0">
                  <div className="mb-2">
                    <span className="text-[11px] sm:text-xs font-bold text-[#1D4ED8] dark:text-blue-400 inline-flex items-center gap-1">
                      <Snowflake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Top 15 mais frias
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-2 gap-y-1 font-mono tabular-nums text-[11px] sm:text-xs">
                    {analysis.coldest.slice(0, 15).map((s) => (
                      <button
                        key={s.num}
                        type="button"
                        onClick={() => setInspectedNum(s.num)}
                        className="text-[#141923] dark:text-slate-100 hover:text-[#1D4ED8]"
                      >
                        <strong className="font-bold">{formatNum(s.num)}</strong>
                        <span className="text-slate-400 text-[10px]">({s.freq})</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pl-3 sm:pl-4 min-w-0">
                  <div className="mb-2">
                    <span className="text-[11px] sm:text-xs font-bold text-[#9A3412] dark:text-orange-300 inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Top 15 mais atrasadas
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-2 gap-y-1 font-mono tabular-nums text-[11px] sm:text-xs">
                    {analysis.mostOverdue.slice(0, 15).map((s) => (
                      <button
                        key={s.num}
                        type="button"
                        onClick={() => setInspectedNum(s.num)}
                        className="text-[#141923] dark:text-slate-100 hover:text-[#9A3412]"
                      >
                        <strong className="font-bold">{formatNum(s.num)}</strong>
                        <span className="text-slate-400 text-[10px]">({s.atraso}a)</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* RIGHT: CONFIGURAÇÃO DO GERADOR + AÇÕES PRINCIPAIS */}
            <section
              aria-labelledby="zero-motor-heading"
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
            >
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2
                  id="zero-motor-heading"
                  className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100"
                >
                  Configuração do gerador 0 pontos
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Lógica complementar: Conj. A (50 marcadas) + Conj. B (50 excluídas) = 100.
                </p>
              </div>

              {/* 5 Strategy Selector */}
              <div
                role="radiogroup"
                aria-label="Estratégia de otimização para 0 pontos"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2"
              >
                {ZERO_ADVANCED_STRATEGIES.map((st) => {
                  const active = strategyId === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setStrategyId(st.id)}
                      className={`text-left p-2.5 rounded-lg border transition-colors ${
                        active
                          ? 'bg-[#EFF6FF] dark:bg-blue-950/40 border-[#1D4ED8] text-[#141923] dark:text-slate-100'
                          : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                        {st.objetivo}
                      </div>
                      <div
                        className={`text-xs font-bold mt-0.5 ${
                          active ? 'text-[#1D4ED8] dark:text-blue-400' : 'text-[#141923] dark:text-slate-100'
                        }`}
                      >
                        {st.shortLabel}
                      </div>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug line-clamp-2">
                        {st.descricao}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Quantity & Options */}
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#141923] dark:text-slate-100">Quantidade de jogos:</span>
                  <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80">
                    {[1, 5, 6, 10, 20].map((qty) => (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => setGameQty(qty)}
                        className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md tabular-nums ${
                          gameQty === qty
                            ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                        }`}
                      >
                        {qty}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quick GA Parameters Summary if Genetico selected */}
                {strategyId === 'genetico' && (
                  <div className="grid grid-cols-2 gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
                    <label className="block">
                      <span className="text-[10.5px] text-slate-500 dark:text-slate-400">População ({gaPopSize})</span>
                      <input
                        type="range"
                        min={16}
                        max={120}
                        step={4}
                        value={gaPopSize}
                        onChange={(e) => setGaPopSize(Number(e.target.value))}
                        className="w-full accent-[#1D4ED8]"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10.5px] text-slate-500 dark:text-slate-400">Gerações ({gaGenerations})</span>
                      <input
                        type="range"
                        min={5}
                        max={100}
                        step={5}
                        value={gaGenerations}
                        onChange={(e) => setGaGenerations(Number(e.target.value))}
                        className="w-full accent-[#1D4ED8]"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        Mutação ({Math.round(gaMutationRate * 100)}%)
                      </span>
                      <input
                        type="range"
                        min={0.05}
                        max={0.45}
                        step={0.05}
                        value={gaMutationRate}
                        onChange={(e) => setGaMutationRate(Number(e.target.value))}
                        className="w-full accent-[#1D4ED8]"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        Cruzamento ({Math.round(gaCrossoverRate * 100)}%)
                      </span>
                      <input
                        type="range"
                        min={0.35}
                        max={0.95}
                        step={0.05}
                        value={gaCrossoverRate}
                        onChange={(e) => setGaCrossoverRate(Number(e.target.value))}
                        className="w-full accent-[#1D4ED8]"
                      />
                    </label>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={balanceQuadrants}
                    onClick={() => setBalanceQuadrants((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      balanceQuadrants
                        ? 'bg-[#EFF6FF] dark:bg-blue-950/40 border-[#1D4ED8] text-[#1D4ED8] dark:text-blue-400'
                        : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                    Equilibrar quadrantes (12–13/bloco)
                  </button>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {excludeRecentDraws === 2
                      ? `Bloq. ${excludedRecentSet.size} nº (2 últ.)`
                      : excludeRecentDraws === 1
                        ? `Bloq. ${excludedRecentSet.size} nº (último)`
                        : 'Sem exclusão recente'}
                  </span>
                </div>

                {/* Quick import shortcuts */}
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {volanteSelected.size > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const arr = Array.from(volanteSelected)
                          .filter((n) => !(excludeRecentDraws > 0 && excludedRecentSet.has(n)))
                          .slice(0, BET_SIZE);
                        setSelectedNums(new Set(arr));
                        setPlottedNums(null);
                      }}
                      className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                    >
                      Importar volante ({Math.min(volanteSelected.size, BET_SIZE)})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const topZero = analysis.bestForZero
                        .map((s) => s.num)
                        .filter((n) => !(excludeRecentDraws > 0 && excludedRecentSet.has(n)))
                        .slice(0, BET_SIZE);
                      setSelectedNums(new Set(topZero));
                      setPlottedNums(null);
                    }}
                    className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                  >
                    Fixar Top 50 Alvo 0 pts
                  </button>
                  {selectedNums.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedNums(new Set())}
                      className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                    >
                      Limpar fixadas ({selectedNums.size})
                    </button>
                  )}
                </div>

                {/* Primary & Secondary Action Buttons (Sec 11) */}
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={isRunningGA}
                    onClick={() => void handleGenerateGames()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors"
                  >
                    {isRunningGA ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Dices className="h-4 w-4" aria-hidden="true" />
                    )}
                    Gerar jogos ({currentStrategy.shortLabel})
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isRunningWF}
                      onClick={() => void handleRunWalkForward(false)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5 text-[#15803D] dark:text-emerald-400" aria-hidden="true" />
                      Iniciar simulação
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOptimizePortfolio(gameQty)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
                      Otimizar portfólio
                    </button>
                    <button
                      type="button"
                      disabled={isRunningWF}
                      onClick={() => void handleRunWalkForward(true)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <BarChart3 className="h-3.5 w-3.5 text-[#EA6A00] dark:text-orange-400" aria-hidden="true" />
                      Comparar estratégias
                    </button>
                    <button
                      type="button"
                      onClick={handleResetConfigs}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/80 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Limpar configurações
                    </button>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* 3. ANALISADOR POR TOTAL DE DEZENAS — FOCO 0 PONTOS */}
          <ZeroPoolAnalyzerSection
            analysis={analysis}
            activeDraws={activeDraws}
            windowSize={windowSize}
            gridSelected={selectedNums}
            blockedRecentSet={excludedRecentSet}
            plottedOverlayNums={plottedNums?.nums ?? null}
            onPlotPoolOnGrid={(nums, label) => {
              setPlottedNums({ nums, label });
              gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            onClearPlot={() => setPlottedNums(null)}
            onLoadInVolante={onLoadInVolante}
            onCopyText={onCopyText}
            onSaveGame={onSaveGame}
            onSaveManyGames={onSaveManyGames}
            onApplyAsZeroGames={handleAddManual50Game}
            onNotify={onNotify}
          />

          {/* 4. SPECIALIZED WORKSPACE ENGINES (STATS/EXCLUSION · GA/PORTFOLIO · WALK-FORWARD · HISTORY) */}
          <section
            ref={workspaceRef}
            aria-label="Motores estatísticos, algorítmicos e simuladores 0 pontos"
            className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div
                role="tablist"
                aria-label="Ferramentas avançadas do módulo 0 Pontos"
                className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={workspaceTab === 'estatisticas'}
                  onClick={() => setWorkspaceTab('estatisticas')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    workspaceTab === 'estatisticas'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Estatística 00–99 & Exclusão
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={workspaceTab === 'genetico'}
                  onClick={() => setWorkspaceTab('genetico')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    workspaceTab === 'genetico'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Algoritmo Genético & Portfólio
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={workspaceTab === 'simulacao'}
                  onClick={() => setWorkspaceTab('simulacao')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    workspaceTab === 'simulacao'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Simulação Walk-Forward & Comparador
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={workspaceTab === 'historico'}
                  onClick={() => setWorkspaceTab('historico')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    workspaceTab === 'historico'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Histórico ({executionHistory.length})
                </button>
              </div>
            </div>

            {/* TAB 1: DETAILED STATS + CHARTS + EXCLUSION ENGINE */}
            {workspaceTab === 'estatisticas' && (
              <div className="space-y-6">
                {/* Visual Charts Row: Range distribution + Repetitions & Parity */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        Distribuição por faixas numéricas (00–99)
                      </h3>
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Esperado: 2,00 / concurso
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {detailedStats.rangeDistribution.map((r) => {
                        const widthPct = (r.avgPerDraw / maxRangeAvg) * 100;
                        const isLow = r.avgPerDraw < 1.95;
                        return (
                          <div
                            key={r.index}
                            className="grid grid-cols-[54px_1fr_88px] items-center gap-2 text-[11px] font-mono tabular-nums"
                          >
                            <span className="text-slate-600 dark:text-slate-300 font-semibold">{r.label}</span>
                            <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-[3px] overflow-hidden">
                              <div
                                className={`h-full rounded-[3px] ${
                                  isLow ? 'bg-[#1D4ED8]' : 'bg-[#EA6A00]/80'
                                }`}
                                style={{ width: `${Math.max(4, widthPct)}%` }}
                              />
                            </div>
                            <span className="text-right text-slate-600 dark:text-slate-300">
                              <strong className="text-[#141923] dark:text-slate-100">
                                {r.avgPerDraw.toFixed(2).replace('.', ',')}
                              </strong>{' '}
                              <span className="text-slate-400">
                                ({r.pctOfTotal.toFixed(1).replace('.', ',')}%)
                              </span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="lg:col-span-5 space-y-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6">
                    <div>
                      <div className="flex items-baseline justify-between gap-2 mb-2">
                        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                          Repetições entre concursos seguidos
                        </h3>
                        <span className="text-[11px] text-[#1D4ED8] dark:text-blue-400 font-mono tabular-nums font-semibold">
                          Média: {detailedStats.avgRepeticoes.toFixed(2).replace('.', ',')} / conc.
                        </span>
                      </div>
                      <div className="space-y-1">
                        {detailedStats.repeatDistribution.slice(0, 7).map((rep) => (
                          <div
                            key={rep.repeats}
                            className="grid grid-cols-[56px_1fr_72px] items-center gap-2 text-[11px] font-mono tabular-nums"
                          >
                            <span className="text-slate-600 dark:text-slate-300">{rep.repeats} rep.</span>
                            <div className="h-3.5 bg-slate-100 dark:bg-slate-800 rounded-[3px] overflow-hidden">
                              <div
                                className="h-full bg-[#1D4ED8]/80 rounded-[3px]"
                                style={{
                                  width: `${Math.max(4, (rep.pct / maxRepeatPct) * 100)}%`,
                                }}
                              />
                            </div>
                            <span className="text-right text-slate-600 dark:text-slate-300">
                              {rep.count}× ({rep.pct.toFixed(0)}%)
                            </span>
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1.5">
                        Como em média ~4 dezenas se repetem de um sorteio para o outro, bloquear o último concurso reduz exposição imediata.
                      </p>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
                        Pares e ímpares nos sorteios
                      </h3>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        <span>
                          Média:{' '}
                          <strong className="text-[#141923] dark:text-slate-100">
                            {detailedStats.avgPares.toFixed(1).replace('.', ',')}P /{' '}
                            {detailedStats.avgImpares.toFixed(1).replace('.', ',')}I
                          </strong>
                        </span>
                        {detailedStats.parityDistribution.slice(0, 3).map((p) => (
                          <span key={p.label} className="text-slate-500 dark:text-slate-400">
                            {p.label}: {p.pct.toFixed(0)}%
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Individual 00-99 Statistics Table */}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        Analisador individual das 100 dezenas (00–99)
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Toque em qualquer coluna para ordenar ou na linha para fixar na grade.
                      </p>
                    </div>
                    <div className="relative">
                      <Search
                        className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={statSearch}
                        onChange={(e) => setStatSearch(e.target.value)}
                        placeholder="Filtrar dezena (ex.: 07)"
                        className="pl-8 pr-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                  </div>

                  <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                    <table className="w-full text-xs border-collapse font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                          {(
                            [
                              ['num', 'Dez.'],
                              ['freqTotal', 'Hist.'],
                              ['freq10', 'Ú.10'],
                              ['freq20', 'Ú.20'],
                              ['freq50', 'Ú.50'],
                              ['freq100', 'Ú.100'],
                              ['atrasoAtual', 'Atraso'],
                              ['intervaloMedioAusencia', 'Méd. aus.'],
                              ['repeticoesConsecutivas', 'Rep. seg.'],
                              ['zeroScore', 'Score 0'],
                            ] as [StatSortKey, string][]
                          ).map(([key, label]) => (
                            <th key={key} className="py-2 px-1.5 text-right first:text-left">
                              <button
                                type="button"
                                onClick={() => toggleSort(key)}
                                className={`font-semibold hover:text-[#141923] dark:hover:text-white whitespace-nowrap ${
                                  statSortKey === key ? 'text-[#1D4ED8] dark:text-blue-400' : ''
                                }`}
                              >
                                {label}
                                {statSortKey === key ? (statSortAsc ? ' ↑' : ' ↓') : ''}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {(showAllStatsRows
                          ? sortedDetailedIndicators
                          : sortedDetailedIndicators.slice(0, 20)
                        ).map((ind) => {
                          const pinned = selectedNums.has(ind.num);
                          return (
                            <tr
                              key={ind.num}
                              onClick={() => toggleNumber(ind.num)}
                              className={`cursor-pointer transition-colors ${
                                pinned ? 'bg-[#EFF6FF] dark:bg-blue-950/40 font-semibold' : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                              }`}
                            >
                              <td className="py-1.5 px-1.5 text-left font-bold text-[#141923] dark:text-slate-100">
                                {formatNum(ind.num)}
                                {ind.saiuUltimo && (
                                  <span className="ml-1 text-[10px] font-sans text-[#15803D] dark:text-emerald-400">
                                    últ.
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-1.5 text-right">{ind.freqTotal}</td>
                              <td className="py-1.5 px-1.5 text-right">{ind.freq10}</td>
                              <td className="py-1.5 px-1.5 text-right">{ind.freq20}</td>
                              <td className="py-1.5 px-1.5 text-right">{ind.freq50}</td>
                              <td className="py-1.5 px-1.5 text-right">{ind.freq100}</td>
                              <td className="py-1.5 px-1.5 text-right font-semibold text-[#9A3412] dark:text-orange-300">
                                {ind.atrasoAtual}
                              </td>
                              <td className="py-1.5 px-1.5 text-right text-slate-500 dark:text-slate-400">
                                {ind.intervaloMedioAusencia.toFixed(1).replace('.', ',')}
                              </td>
                              <td className="py-1.5 px-1.5 text-right text-slate-500 dark:text-slate-400">
                                {ind.repeticoesConsecutivas}
                              </td>
                              <td className="py-1.5 px-1.5 text-right font-bold text-[#1D4ED8] dark:text-blue-400">
                                {ind.zeroScore}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {sortedDetailedIndicators.length > 20 && (
                    <button
                      type="button"
                      onClick={() => setShowAllStatsRows((v) => !v)}
                      className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline"
                    >
                      {showAllStatsRows
                        ? 'Mostrar apenas Top 20'
                        : `Mostrar todas as ${sortedDetailedIndicators.length} dezenas`}
                    </button>
                  )}
                </div>

                {/* MOTOR DE EXCLUSÃO COMPLEMENTAR (Sec 7) */}
                <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        Motor de exclusão complementar (Conjunto B → Conjunto A)
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Selecione 50 dezenas para excluir (Conjunto B) e converta automaticamente no jogo complementar de 50 dezenas (Conjunto A). Sobreposição média entre conjuntos:{' '}
                        <strong className="font-mono text-[#141923] dark:text-slate-100">
                          {exclusionEngineOutput.pairwiseStats.avgOverlap.toFixed(1).replace('.', ',')} nº
                        </strong>{' '}
                        (diversidade{' '}
                        <strong className="font-mono text-[#1D4ED8] dark:text-blue-400">
                          {exclusionEngineOutput.pairwiseStats.avgDiversityPct.toFixed(0)}%
                        </strong>
                        ).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowExclusionPicker((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                      {showExclusionPicker
                        ? 'Fechar seleção manual (Conj. B)'
                        : `Montar 50 excluídas manuais (${manualExcludedSet.size}/50)`}
                    </button>
                  </div>

                  {showExclusionPicker && (
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>
                          Excluídas no Conjunto B: <strong>{manualExcludedSet.size} / 50</strong>
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const hot50 = analysis.hottest.slice(0, BET_SIZE).map((s) => s.num);
                              setManualExcludedSet(new Set(hot50));
                            }}
                            className="text-[#1D4ED8] dark:text-blue-400 hover:underline font-medium"
                          >
                            Preencher c/ Top 50 quentes
                          </button>
                          <button
                            type="button"
                            onClick={() => setManualExcludedSet(new Set())}
                            className="text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white underline"
                          >
                            Limpar
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-10 gap-1 max-w-[540px]">
                        {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                          const isExcl = manualExcludedSet.has(n);
                          return (
                            <button
                              key={n}
                              type="button"
                              onClick={() => {
                                setManualExcludedSet((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(n)) next.delete(n);
                                  else if (next.size < BET_SIZE) next.add(n);
                                  return next;
                                });
                              }}
                              className={`py-1 rounded-[4px] text-[11px] font-mono font-bold border ${
                                isExcl
                                  ? 'bg-[#DC2626] text-white border-[#B91C1C]'
                                  : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                              }`}
                            >
                              {formatNum(n)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                    <table className="w-full text-xs border-collapse font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-3 text-left font-medium">Conjunto complementar</th>
                          <th className="py-2 px-2 text-right font-medium">0 pts</th>
                          <th className="py-2 px-2 text-right font-medium">1 pt</th>
                          <th className="py-2 px-2 text-right font-medium">Média A</th>
                          <th className="py-2 px-2 text-right font-medium">Par / Ímpar</th>
                          <th className="py-2 px-2 text-right font-medium">Máx. faixa</th>
                          <th className="py-2 pl-2 text-right font-medium">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {exclusionEngineOutput.sets.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/80">
                            <td className="py-2 pr-3 font-sans font-semibold text-[#141923] dark:text-slate-100">
                              {s.titulo}
                            </td>
                            <td className="py-2 px-2 text-right text-[#15803D] dark:text-emerald-400 font-bold">
                              {s.eval.zeroHits}
                            </td>
                            <td className="py-2 px-2 text-right">{s.eval.hit1}</td>
                            <td className="py-2 px-2 text-right">
                              {s.eval.avgHits.toFixed(2).replace('.', ',')}
                            </td>
                            <td className="py-2 px-2 text-right">
                              {s.distribution.pares}/{s.distribution.impares}
                            </td>
                            <td className="py-2 px-2 text-right">{s.distribution.maxDecilCount} nº</td>
                            <td className="py-2 pl-2 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setGeneratedGames((prev) => [s, ...prev]);
                                  setPlottedNums({ label: s.titulo, nums: s.nums });
                                  onNotify(`${s.titulo} adicionado aos resultados.`, 'success');
                                }}
                                className="px-2.5 py-1 text-[11px] font-sans font-semibold text-[#1D4ED8] dark:text-blue-400 bg-[#EFF6FF] dark:bg-blue-950/40 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/55 rounded-md whitespace-nowrap"
                              >
                                Usar jogo A
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: ALGORITMO GENÉTICO & OTIMIZADOR DE PORTFÓLIO (Sec 8, 10, 14) */}
            {workspaceTab === 'genetico' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* GA Config */}
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100">
                        Motor de Algoritmo Genético (Execução Assíncrona)
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Separa automaticamente treino interno e validação fora da amostra para evitar sobreajuste puro a zeros históricos.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                          População inicial ({gaPopSize})
                        </span>
                        <input
                          type="range"
                          min={16}
                          max={120}
                          step={4}
                          value={gaPopSize}
                          onChange={(e) => setGaPopSize(Number(e.target.value))}
                          className="w-full accent-[#1D4ED8] mt-1"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                          Gerações ({gaGenerations})
                        </span>
                        <input
                          type="range"
                          min={5}
                          max={150}
                          step={5}
                          value={gaGenerations}
                          onChange={(e) => setGaGenerations(Number(e.target.value))}
                          className="w-full accent-[#1D4ED8] mt-1"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                          Taxa de mutação ({Math.round(gaMutationRate * 100)}%)
                        </span>
                        <input
                          type="range"
                          min={0.02}
                          max={0.5}
                          step={0.02}
                          value={gaMutationRate}
                          onChange={(e) => setGaMutationRate(Number(e.target.value))}
                          className="w-full accent-[#1D4ED8] mt-1"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                          Taxa de cruzamento ({Math.round(gaCrossoverRate * 100)}%)
                        </span>
                        <input
                          type="range"
                          min={0.3}
                          max={0.95}
                          step={0.05}
                          value={gaCrossoverRate}
                          onChange={(e) => setGaCrossoverRate(Number(e.target.value))}
                          className="w-full accent-[#1D4ED8] mt-1"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">Elitismo ({gaElitism})</span>
                        <input
                          type="range"
                          min={1}
                          max={10}
                          step={1}
                          value={gaElitism}
                          onChange={(e) => setGaElitism(Number(e.target.value))}
                          className="w-full accent-[#1D4ED8] mt-1"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                          Diversidade alvo ({Math.round(gaDiversityTarget * 100)}%)
                        </span>
                        <input
                          type="range"
                          min={0.15}
                          max={0.6}
                          step={0.05}
                          value={gaDiversityTarget}
                          onChange={(e) => setGaDiversityTarget(Number(e.target.value))}
                          className="w-full accent-[#1D4ED8] mt-1"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span className="font-semibold text-slate-600 dark:text-slate-300">Seleção:</span>
                      {(['torneio', 'roleta'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setGaSelection(m)}
                          className={`px-3 py-1 rounded-md border font-semibold ${
                            gaSelection === m
                              ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                              : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          {m === 'torneio' ? 'Torneio (k=3)' : 'Roleta proporcional'}
                        </button>
                      ))}
                    </div>

                    {/* Adjustable Evaluation Weights */}
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        Pesos da função de avaliação (anti-sobreajuste)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        {(
                          [
                            ['zeroHits', 'Zeros históricos'],
                            ['lowHits', '1, 2 e 3 acertos'],
                            ['diversity', 'Diversidade genética'],
                            ['outOfSample', 'Fora da amostra'],
                            ['stability', 'Estabilidade entre períodos'],
                          ] as [keyof GAWeights, string][]
                        ).map(([k, label]) => (
                          <label key={k} className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">
                              {label} ({Math.round(gaWeights[k] * 100)}%)
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={0.6}
                              step={0.05}
                              value={gaWeights[k]}
                              onChange={(e) =>
                                setGaWeights((prev) => ({
                                  ...prev,
                                  [k]: Number(e.target.value),
                                }))
                              }
                              className="w-24 accent-[#1D4ED8]"
                            />
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isRunningGA}
                        onClick={() => void handleRunGeneticAlgorithm()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg"
                      >
                        {isRunningGA ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Executar Algoritmo Genético
                      </button>

                      {isRunningGA && (
                        <button
                          type="button"
                          onClick={() => gaAbortRef.current?.abort()}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#DC2626] dark:text-rose-400 bg-red-50 dark:bg-rose-950/40 border border-red-200 dark:border-rose-800/70 hover:bg-red-100 dark:hover:bg-rose-900/50 rounded-lg"
                        >
                          <Square className="h-3 w-3" aria-hidden="true" />
                          Cancelar
                        </button>
                      )}
                    </div>

                    {/* Async Progress Bar */}
                    {(isRunningGA || gaProgress) && (
                      <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1.5 text-xs font-mono tabular-nums">
                        <div className="flex items-center justify-between">
                          <span className="font-sans font-semibold text-[#141923] dark:text-slate-100">
                            {isRunningGA
                              ? `Geração ${gaProgress?.generation ?? 0} de ${gaProgress?.totalGenerations ?? gaGenerations}`
                              : `Concluído (${gaProgress?.generation ?? 0} gerações)`}
                          </span>
                          <span className="text-[#1D4ED8] dark:text-blue-400">
                            Diversidade: {(gaProgress?.avgDiversityPct ?? 0).toFixed(1)}%
                          </span>
                        </div>
                        <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#1D4ED8] transition-all"
                            style={{
                              width: `${
                                gaProgress
                                  ? Math.min(
                                      100,
                                      (gaProgress.generation / Math.max(1, gaProgress.totalGenerations)) *
                                        100
                                    )
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap gap-x-4 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>Fitness: {(gaProgress?.bestFitness ?? 0).toFixed(3)}</span>
                          <span>
                            Méd. fora da amostra:{' '}
                            {(gaProgress?.bestOutOfSampleAvg ?? 0).toFixed(2)} pts
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Portfolio Optimizer (Sec 10) */}
                  <div className="space-y-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6">
                    <div>
                      <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100">
                        Motor de Otimização de Portfólio
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Seleciona uma carteira com baixa redundância entre jogos, diversidade complementar e equilíbrio entre estratégias.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                        Tamanho da carteira (presets ou personalizado):
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[1, 5, 10, 20, 50, 100].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => {
                              setCustomPortfolioInput(String(sz));
                              handleOptimizePortfolio(sz);
                            }}
                            className="px-3 py-1.5 text-xs font-mono font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-[#1D4ED8] hover:text-white rounded-lg transition-colors tabular-nums"
                          >
                            {sz} {sz === 1 ? 'jogo' : 'jogos'}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={customPortfolioInput}
                          onChange={(e) => setCustomPortfolioInput(e.target.value)}
                          className="w-24 px-3 py-1.5 text-xs font-mono font-bold bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                        />
                        <button
                          type="button"
                          onClick={() => handleOptimizePortfolio()}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          Otimizar portfólio personalizado
                        </button>
                      </div>
                    </div>

                    {portfolioResult && (
                      <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2 text-xs">
                        <div className="font-bold text-[#141923] dark:text-slate-100">
                          Resumo do portfólio selecionado ({portfolioResult.games.length} jogos)
                        </div>
                        <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-[11px]">
                          <div>
                            Diversidade média:{' '}
                            <strong className="text-[#1D4ED8] dark:text-blue-400">
                              {portfolioResult.diversityPct.toFixed(1)}%
                            </strong>
                          </div>
                          <div>
                            Sobreposição méd. A:{' '}
                            <strong>{portfolioResult.avgOverlap.toFixed(1)} / 50</strong>
                          </div>
                          <div>
                            Sobreposição máx. A: <strong>{portfolioResult.maxOverlap} / 50</strong>
                          </div>
                          <div>
                            Sobreposição méd. B:{' '}
                            <strong>{portfolioResult.avgComplementOverlap.toFixed(1)} / 50</strong>
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200 dark:border-slate-800">
                          Distribuição:{' '}
                          {portfolioResult.strategyBreakdown
                            .map((b) => `${b.label} (${b.count})`)
                            .join(' · ')}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: WALK-FORWARD SIMULATION & STRATEGY COMPARATOR (Sec 9 & 12) */}
            {workspaceTab === 'simulacao' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100">
                      Simulação histórica Walk-Forward (Zero vazamento futuro)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Para cada concurso testado, o algoritmo enxerga exclusivamente concursos anteriores e mede os acertos reais no concurso seguinte.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-300 font-medium block mb-1">
                      Concursos para testar
                    </span>
                    <select
                      value={wfTestDraws}
                      onChange={(e) => setWfTestDraws(Number(e.target.value))}
                      className="w-full px-3 py-1.5 bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg font-mono"
                    >
                      <option value={20}>Últimos 20 concursos</option>
                      <option value={50}>Últimos 50 concursos</option>
                      <option value={100}>Últimos 100 concursos</option>
                      <option value={150}>Últimos 150 concursos</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-300 font-medium block mb-1">
                      Janela de treino anterior
                    </span>
                    <select
                      value={wfTrainWindow}
                      onChange={(e) => setWfTrainWindow(Number(e.target.value))}
                      className="w-full px-3 py-1.5 bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg font-mono"
                    >
                      <option value={30}>30 concursos anteriores</option>
                      <option value={50}>50 concursos anteriores</option>
                      <option value={100}>100 concursos anteriores</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-300 font-medium block mb-1">
                      Jogos gerados por concurso
                    </span>
                    <select
                      value={wfGamesPerStep}
                      onChange={(e) => setWfGamesPerStep(Number(e.target.value))}
                      className="w-full px-3 py-1.5 bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg font-mono"
                    >
                      <option value={1}>1 jogo / concurso</option>
                      <option value={2}>2 jogos / concurso</option>
                      <option value={5}>5 jogos / concurso</option>
                    </select>
                  </label>
                </div>

                {/* Strategy checkboxes */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Estratégias no teste:</span>
                  {ZERO_ADVANCED_STRATEGIES.map((st) => {
                    const checked = wfStrategies.includes(st.id);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          setWfStrategies((prev) =>
                            prev.includes(st.id)
                              ? prev.length > 1
                                ? prev.filter((id) => id !== st.id)
                                : prev
                              : [...prev, st.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-md border font-semibold transition-colors ${
                          checked
                            ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        {st.shortLabel}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunningWF}
                    onClick={() => void handleRunWalkForward(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg"
                  >
                    {isRunningWF ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Iniciar simulação selecionada
                  </button>
                  <button
                    type="button"
                    disabled={isRunningWF}
                    onClick={() => void handleRunWalkForward(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 rounded-lg"
                  >
                    <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Comparar todas as 5 estratégias
                  </button>
                  {isRunningWF && (
                    <button
                      type="button"
                      onClick={() => wfAbortRef.current?.abort()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#DC2626] dark:text-rose-400 bg-red-50 dark:bg-rose-950/40 border border-red-200 dark:border-rose-800/70 rounded-lg"
                    >
                      <Square className="h-3 w-3" aria-hidden="true" />
                      Cancelar
                    </button>
                  )}
                </div>

                {(isRunningWF || wfProgress) && isRunningWF && (
                  <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1.5 text-xs font-mono tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="font-sans font-semibold text-[#141923] dark:text-slate-100">
                        Simulando ({wfProgress?.currentStrategy})…
                      </span>
                      <span>
                        {wfProgress?.completedSteps ?? 0} / {wfProgress?.totalSteps ?? 0} passos
                      </span>
                    </div>
                    <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#15803D] transition-all"
                        style={{
                          width: `${
                            wfProgress && wfProgress.totalSteps > 0
                              ? Math.min(
                                  100,
                                  (wfProgress.completedSteps / wfProgress.totalSteps) * 100
                                )
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {wfReport && wfReport.results.length > 0 && (
                  <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        Resultado Walk-Forward em{' '}
                        <strong className="text-[#141923] dark:text-slate-100">{wfReport.drawsTested}</strong>{' '}
                        concursos futuros (janela treino {wfReport.trainWindowSize} ·{' '}
                        {wfReport.gamesPerStep} jg/conc.)
                      </span>
                      <span className="font-mono text-[11px]">
                        Tempo: {(wfReport.elapsedMs / 1000).toFixed(2)}s
                      </span>
                    </div>

                    <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                      <table className="w-full text-xs border-collapse font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                            <th className="py-2 pr-3 text-left font-medium">Estratégia</th>
                            <th className="py-2 px-1.5 text-right font-medium">Jogos</th>
                            <th className="py-2 px-1.5 text-right font-medium">0 pts</th>
                            <th className="py-2 px-1.5 text-right font-medium">1 pt</th>
                            <th className="py-2 px-1.5 text-right font-medium">2 pts</th>
                            <th className="py-2 px-1.5 text-right font-medium">3 pts</th>
                            <th className="py-2 px-1.5 text-right font-medium">4+ pts</th>
                            <th className="py-2 px-1.5 text-right font-medium">Mín/Máx</th>
                            <th className="py-2 px-1.5 text-right font-medium">Méd. valid.</th>
                            <th className="py-2 pl-1.5 text-right font-medium">Méd. treino</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {wfReport.results.map((r) => (
                            <tr key={r.strategyId} className="hover:bg-slate-50 dark:hover:bg-slate-800/80">
                              <td className="py-2 pr-3 font-sans font-semibold text-[#141923] dark:text-slate-100 whitespace-nowrap">
                                {r.label}
                              </td>
                              <td className="py-2 px-1.5 text-right">{r.gamesTested}</td>
                              <td
                                className={`py-2 px-1.5 text-right font-bold ${
                                  r.zeroHits > 0 ? 'text-[#15803D] dark:text-emerald-400' : ''
                                }`}
                              >
                                {r.zeroHits} ({r.zeroRatePct.toFixed(1)}%)
                              </td>
                              <td className="py-2 px-1.5 text-right">{r.hit1}</td>
                              <td className="py-2 px-1.5 text-right">{r.hit2}</td>
                              <td className="py-2 px-1.5 text-right">{r.hit3}</td>
                              <td className="py-2 px-1.5 text-right text-slate-500 dark:text-slate-400">
                                {r.hit4Plus}
                              </td>
                              <td className="py-2 px-1.5 text-right">
                                {r.bestMinHits} / {r.worstMaxHits}
                              </td>
                              <td className="py-2 px-1.5 text-right font-semibold text-[#1D4ED8] dark:text-blue-400">
                                {r.avgHits.toFixed(2).replace('.', ',')}
                              </td>
                              <td className="py-2 pl-1.5 text-right text-slate-400">
                                {r.trainAvgHits.toFixed(2).replace('.', ',')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: EXECUTION HISTORY (Sec 13) */}
            {workspaceTab === 'historico' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100">
                      Histórico de execuções e simulações
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Registro local das execuções com parâmetros, quantidade de concursos, zeros e taxa fora da amostra.
                    </p>
                  </div>
                  {executionHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setExecutionHistory(clearZeroExecutionHistory());
                        onNotify('Histórico de execuções limpo.', 'info');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Limpar histórico
                    </button>
                  )}
                </div>

                {executionHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                    Nenhuma execução registrada ainda. Gere jogos, execute o Algoritmo Genético ou inicie uma simulação Walk-Forward.
                  </p>
                ) : (
                  <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                    <table className="w-full text-xs border-collapse font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-2 text-left font-medium">Data / Hora</th>
                          <th className="py-2 px-2 text-left font-medium">Estratégia / Tipo</th>
                          <th className="py-2 px-2 text-left font-medium">Parâmetros</th>
                          <th className="py-2 px-2 text-right font-medium">Jogos</th>
                          <th className="py-2 px-2 text-right font-medium">Conc.</th>
                          <th className="py-2 px-2 text-right font-medium">Zeros</th>
                          <th className="py-2 pl-2 text-right font-medium">Méd.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {executionHistory.map((rec) => (
                          <tr key={rec.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/80">
                            <td className="py-2 pr-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {new Date(rec.timestamp).toLocaleString('pt-BR', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </td>
                            <td className="py-2 px-2 font-sans font-semibold text-[#141923] dark:text-slate-100 whitespace-nowrap">
                              {rec.strategyLabel}
                            </td>
                            <td className="py-2 px-2 font-sans text-slate-600 dark:text-slate-300">
                              {rec.paramsSummary}
                            </td>
                            <td className="py-2 px-2 text-right">{rec.gamesCount}</td>
                            <td className="py-2 px-2 text-right">{rec.drawsAnalyzed}</td>
                            <td
                              className={`py-2 px-2 text-right font-bold ${
                                rec.zeroHitsFound > 0 ? 'text-[#15803D] dark:text-emerald-400' : ''
                              }`}
                            >
                              {rec.zeroHitsFound}
                            </td>
                            <td className="py-2 pl-2 text-right">
                              {rec.avgHits.toFixed(2).replace('.', ',')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 5. RESULTADOS DOS JOGOS GERADOS (Sec 11) */}
          {generatedGames.length > 0 && (
            <section
              ref={gamesRef}
              aria-labelledby="zero-jogos-heading"
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2
                    id="zero-jogos-heading"
                    className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100 tabular-nums"
                  >
                    Resultados dos jogos para 0 pontos ({generatedGames.length})
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    Sobreposição média entre jogos:{' '}
                    <strong className="font-mono text-[#141923] dark:text-slate-100">
                      {computePairwiseOverlapStats(generatedGames.map((g) => g.nums))
                        .avgOverlap.toFixed(1)
                        .replace('.', ',')}{' '}
                      dezenas
                    </strong>{' '}
                    (diversidade{' '}
                    <strong className="font-mono text-[#1D4ED8] dark:text-blue-400">
                      {computePairwiseOverlapStats(generatedGames.map((g) => g.nums))
                        .avgDiversityPct.toFixed(0)}
                      %
                    </strong>
                    ). Marque até 2 jogos em &ldquo;Comparar&rdquo; para analisar lado a lado.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const toSave = generatedGames.map((g) => ({
                        titulo: g.titulo,
                        nums: g.nums,
                        origem: (g.isMirror ? 'espelho' : 'principal') as SavedGameOrigin,
                        nota: `${g.strategyLabel} · ${g.eval.zeroHits} zero(s) em ${g.eval.drawCount} conc.`,
                      }));
                      onSaveManyGames(toSave);
                      onNotify(`${toSave.length} jogos salvos em Meus Jogos.`, 'success');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 bg-[#EFF6FF] dark:bg-blue-950/40 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/55 border border-[#BFDBFE] dark:border-blue-800/70 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Salvar todos
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        generatedGames.map((g) => formatGameList(g.nums)).join('\n\n'),
                        `${generatedGames.length} jogos copiados.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copiar todos
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadTextFile(
                        `lotomania-0-pontos-${Date.now()}.txt`,
                        exportGamesAsTxt(generatedGames),
                        'text/plain;charset=utf-8'
                      );
                      onNotify('Arquivo .TXT exportado.', 'success');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    .txt
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadTextFile(
                        `lotomania-0-pontos-${Date.now()}.csv`,
                        exportGamesAsCsv(generatedGames),
                        'text/csv;charset=utf-8'
                      );
                      onNotify('Planilha .CSV exportada.', 'success');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    .csv
                  </button>
                </div>
              </div>

              {/* Side-by-side Game Comparison Strip */}
              {comparedGamesPair && (
                <div className="p-3.5 bg-[#EFF6FF]/60 dark:bg-blue-950/30 border border-[#BFDBFE] dark:border-blue-800/70 rounded-lg space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[#141923] dark:text-slate-100">
                      Comparação: {comparedGamesPair.g1.titulo} × {comparedGamesPair.g2.titulo}
                    </strong>
                    <button
                      type="button"
                      onClick={() => setCompareIds([])}
                      className="text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white underline"
                    >
                      Fechar comparação
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    <span>
                      Em comum (Conj. A):{' '}
                      <strong className="text-[#1D4ED8] dark:text-blue-400">{comparedGamesPair.sharedA.length} / 50</strong>
                    </span>
                    <span>
                      Diferentes:{' '}
                      <strong>{BET_SIZE - comparedGamesPair.sharedA.length} dezenas</strong>
                    </span>
                    <span>
                      Complemento em comum (B): <strong>{comparedGamesPair.sharedB.length} / 50</strong>
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-6">
                {generatedGames.map((g, idx) => {
                  const isPlotted =
                    plottedNums !== null &&
                    plottedNums.nums.length === g.nums.length &&
                    plottedNums.nums.every((n, i) => n === g.nums[i]);
                  const showComplement = expandedComplementIds.has(g.id);
                  const isCompared = compareIds.includes(g.id);

                  return (
                    <article
                      key={g.id}
                      className="pt-4 border-t border-slate-200 dark:border-slate-800 first:border-t-0 first:pt-0 lg:[&:nth-child(2)]:border-t-0 lg:[&:nth-child(2)]:pt-0"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100 truncate">
                            {g.titulo}
                          </h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                            <strong
                              className={
                                g.eval.zeroHits > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                              }
                            >
                              {g.eval.zeroHits} zero(s)
                            </strong>
                            <span aria-hidden="true"> · </span>1 pt: {g.eval.hit1}×
                            <span aria-hidden="true"> · </span>2 pts: {g.eval.hit2}×
                            <span aria-hidden="true"> · </span>Fora amostra:{' '}
                            {g.outOfSampleEval.avgHits.toFixed(2).replace('.', ',')}
                            <span aria-hidden="true"> · </span>Div. {g.diversityPct.toFixed(0)}%
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isPlotted) setPlottedNums(null);
                              else {
                                setPlottedNums({ label: g.titulo, nums: g.nums });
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
                            {isPlotted ? 'Na grade' : 'Visualizar'}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setCompareIds((prev) =>
                                prev.includes(g.id)
                                  ? prev.filter((id) => id !== g.id)
                                  : prev.length >= 2
                                    ? [prev[1], g.id]
                                    : [...prev, g.id]
                              )
                            }
                            aria-pressed={isCompared}
                            title="Comparar este jogo com outro"
                            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                              isCompared
                                ? 'bg-[#1D4ED8] text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            <GitCompare className="h-3 w-3" aria-hidden="true" />
                            Comparar
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onOpenTicketGuide(
                                generatedGames.map((item) => ({
                                  id: item.id,
                                  titulo: item.titulo,
                                  subtitulo: `0 Pontos (${item.strategyLabel})`,
                                  nums: item.nums,
                                  isMirror: true,
                                })),
                                idx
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
                                origemLabel: '0 Pontos',
                                saveOrigin: g.isMirror ? 'espelho' : 'principal',
                                nota: `${g.strategyLabel} (${g.eval.zeroHits} zeros em ${g.eval.drawCount} conc.)`,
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
                            className="p-1.5 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
                            aria-label={`Copiar ${g.titulo}`}
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onSaveGame(
                                g.titulo,
                                g.nums,
                                g.isMirror ? 'espelho' : 'principal',
                                `${g.strategyLabel} (${g.eval.zeroHits} zeros em ${g.eval.drawCount} conc.)`
                              )
                            }
                            aria-label={`Salvar ${g.titulo}`}
                            className="p-1.5 text-[#1D4ED8] dark:text-blue-400 bg-[#EFF6FF] dark:bg-blue-950/40 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/55 rounded-md"
                          >
                            <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setGeneratedGames((prev) => prev.filter((item) => item.id !== g.id));
                              setCompareIds((prev) => prev.filter((id) => id !== g.id));
                            }}
                            aria-label={`Excluir ${g.titulo}`}
                            className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded-md"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <NumberMatrix
                          nums={g.nums}
                          variant="mirror"
                          highlights={showLatestDraw ? latestDrawSet : undefined}
                          dense
                        />

                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono tabular-nums">
                            Conj. A (50 marcadas) · P/I {g.distribution.pares}/
                            {g.distribution.impares} · Q {g.distribution.quadrantes.join('·')}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedComplementIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(g.id)) next.delete(g.id);
                                else next.add(g.id);
                                return next;
                              })
                            }
                            className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline whitespace-nowrap"
                          >
                            {showComplement ? 'Ocultar Conj. B' : 'Ver 50 complementares (Conj. B)'}
                            {showComplement ? (
                              <ChevronUp className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3 w-3" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        {showComplement && (
                          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                              <span>
                                Conjunto B — 50 dezenas não marcadas (exige 20/20 aqui para 0 pts em A)
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  onCopyText(
                                    formatGameList(g.complementNums),
                                    `Complemento B de ${g.titulo} copiado.`
                                  )
                                }
                                className="text-[#1D4ED8] dark:text-blue-400 hover:underline"
                              >
                                Copiar Conj. B
                              </button>
                            </div>
                            <NumberMatrix nums={g.complementNums} variant="default" dense />
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* 6. TRANSPARÊNCIA MATEMÁTICA (Sec 15) */}
          <section
            aria-label="Transparência matemática"
            className="text-xs text-[#1E3A8A] dark:text-blue-100 bg-[#EFF6FF] dark:bg-blue-950/40 border border-[#BFDBFE] dark:border-blue-800/70 rounded-xl px-4 py-3.5 space-y-1.5 leading-relaxed"
          >
            <p className="flex items-center gap-1.5 font-bold">
              <Check className="h-3.5 w-3.5 text-[#1D4ED8] dark:text-blue-400" aria-hidden="true" />
              Transparência matemática (Regra oficial 00–99)
            </p>
            <p>
              Na Lotomania, cada aposta marca <strong>50 dezenas (Conjunto A)</strong> e deixa{' '}
              <strong>50 de fora (Conjunto B)</strong>. O resultado de 0 pontos ocorre exclusivamente quando todas as 20 dezenas sorteadas caem dentro do Conjunto B. A probabilidade teórica exata é{' '}
              <span className="font-mono tabular-nums font-semibold">C(50,20) / C(100,20)</span>{' '}
              (aproximadamente <strong>1 em 11.372.635</strong> por aposta).
            </p>
            <p className="text-[#1E40AF] dark:text-blue-300">
              Separação de métricas: os números <em>históricos</em> refletem o passado dentro da janela analisada; os testes <em>fora da amostra</em> e a simulação <em>Walk-Forward</em> medem desempenho cronológico sem usar resultados futuros; todas as otimizações são estudos estatísticos experimentais e <strong>não garantem</strong> resultados em sorteios futuros.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
