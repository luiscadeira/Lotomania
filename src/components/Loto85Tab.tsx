import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Ban,
  BarChart3,
  BookmarkPlus,
  Check,
  Clock,
  Copy,
  Dices,
  Download,
  Eye,
  Flame,
  GitCompare,
  History,
  Info,
  Layers,
  Loader2,
  Lock,
  MessageCircle,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Wand2,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type {
  DrawRecord,
  Loto85Criterion,
  Loto85SavedAnalysis,
} from '../types/lotomania';
import {
  ALTERNATIVA_PRIZES,
  getAlternativaPrize,
} from '../utils/alternativaSimulator';
import type { HistoricalDraw } from '../utils/analyzer';
import type { CachedOfficialHistory } from '../utils/historyCache';
import {
  isCachedHistoryStale,
  mergeOfficialWithLocalDraws,
  readCachedOfficialHistory,
  writeCachedOfficialHistory,
} from '../utils/historyCache';
import {
  LOTO85_DEFAULT_OVERDUE_COUNT,
  LOTO85_DEFAULT_RECENT_COUNT,
  LOTO85_DEFAULT_RECENT_DRAWS,
  LOTO85_ELIMINATED_TOTAL,
  LOTO85_MATHEMATICAL_COVERAGE,
  LOTO85_TARGET_TOTAL,
  compareLoto85Analyses,
  computeLoto85Analysis,
  evaluateSavedAnalysisPostPerformance,
  generateLoto85GamesBatch,
  optimizeLoto85Config,
  runLoto85Backtest,
  validateLoto85Config,
  type Loto85BacktestResult,
  type Loto85Config,
  type Loto85GeneratedGame,
  type Loto85NumberStat,
  type Loto85OptimizerCandidate,
  type Loto85PostAnalysisPerformance,
} from '../utils/loto85';
import {
  TOTAL_NUMBERS,
  buildGamesExportText,
  downloadTextFile,
  formatCurrencyBRL,
  formatGameList,
  formatNum,
} from '../utils/lotomania';

interface Loto85TabProps {
  latestDraw?: DrawRecord | null;
  localDrawHistory: DrawRecord[];
  savedAnalyses: Loto85SavedAnalysis[];
  onSaveAnalysis: (analysis: Omit<Loto85SavedAnalysis, 'id' | 'createdAt'>) => void;
  onDeleteAnalysis: (id: string) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
  onSendPoolToAlternativa?: (nums: number[]) => void;
}

type BacktestPeriodOption = 20 | 50 | 100 | 200 | 500 | 'all';

const BACKTEST_PERIODS: { value: BacktestPeriodOption; label: string }[] = [
  { value: 20, label: '20 conc.' },
  { value: 50, label: '50 conc.' },
  { value: 100, label: '100 conc.' },
  { value: 200, label: '200 conc.' },
  { value: 500, label: '500 conc.' },
  { value: 'all', label: 'Todos' },
];

const PROPORTION_PRESETS: { recent: number; overdue: number; label: string }[] = [
  { recent: 70, overdue: 15, label: '70 + 15 (Padrão)' },
  { recent: 72, overdue: 13, label: '72 + 13' },
  { recent: 74, overdue: 11, label: '74 + 11' },
  { recent: 75, overdue: 10, label: '75 + 10' },
];

function clampInt(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function getCriterionLabel(criterion: Loto85Criterion): string {
  switch (criterion) {
    case 'recente':
      return 'Recente';
    case 'atrasada':
      return 'Atrasada';
    case 'ambos':
      return 'Ambos critérios';
    case 'eliminada':
      return 'Eliminada';
  }
}

export function Loto85Tab({
  latestDraw = null,
  localDrawHistory,
  savedAnalyses,
  onSaveAnalysis,
  onDeleteAnalysis,
  onCopyText,
  onNotify,
  onSendPoolToAlternativa,
}: Loto85TabProps) {
  const isOnline = useOnlineStatus();
  const didAutoRefreshRef = useRef<boolean>(false);

  const [cachedInit] = useState<CachedOfficialHistory | null>(() =>
    readCachedOfficialHistory()
  );
  const [allOfficialDraws, setAllOfficialDraws] = useState<HistoricalDraw[]>(
    () => cachedInit?.draws ?? []
  );
  const [sourceLabel, setSourceLabel] = useState<string>(
    () => cachedInit?.fonte ?? ''
  );
  const [isLoadingDraws, setIsLoadingDraws] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Draft controls (editable freely; auto-validated to sum 85)
  const [draftRecentDraws, setDraftRecentDraws] = useState<number>(
    LOTO85_DEFAULT_RECENT_DRAWS
  );
  const [draftRecentTarget, setDraftRecentTarget] = useState<number>(
    LOTO85_DEFAULT_RECENT_COUNT
  );
  const [draftOverdueTarget, setDraftOverdueTarget] = useState<number>(
    LOTO85_DEFAULT_OVERDUE_COUNT
  );

  // Active applied config (used by results panel)
  const [activeConfig, setActiveConfig] = useState<Loto85Config>({
    recentDrawsCount: LOTO85_DEFAULT_RECENT_DRAWS,
    recentTargetCount: LOTO85_DEFAULT_RECENT_COUNT,
    overdueTargetCount: LOTO85_DEFAULT_OVERDUE_COUNT,
  });
  const [analysisNonce, setAnalysisNonce] = useState<number>(0);

  // Grid & inspection state
  const [showLatestHits, setShowLatestHits] = useState<boolean>(true);
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);
  const [loadedSnapshot, setLoadedSnapshot] = useState<Loto85SavedAnalysis | null>(
    null
  );
  const [gridBrush, setGridBrush] = useState<'inspect' | 'include' | 'exclude'>('inspect');
  const [forcedInclude, setForcedInclude] = useState<number[]>([]);
  const [forcedExclude, setForcedExclude] = useState<number[]>([]);

  // Quick generator within 85
  const [genGameSize, setGenGameSize] = useState<number>(65);
  const [genGameCount, setGenGameCount] = useState<number>(5);
  const [genSeed, setGenSeed] = useState<number>(1);
  const [generatedGames, setGeneratedGames] = useState<Loto85GeneratedGame[]>([]);

  // Backtesting & optimizer state
  const [backtestPeriod, setBacktestPeriod] = useState<BacktestPeriodOption>(100);
  const [backtestResult, setBacktestResult] = useState<Loto85BacktestResult | null>(
    null
  );
  const [isRunningBacktest, setIsRunningBacktest] = useState<boolean>(false);
  const [optimizerResults, setOptimizerResults] = useState<Loto85OptimizerCandidate[]>(
    []
  );
  const [isRunningOptimizer, setIsRunningOptimizer] = useState<boolean>(false);

  // Save & compare state
  const [saveTitle, setSaveTitle] = useState<string>('');
  const [compareIdA, setCompareIdA] = useState<string>('');
  const [compareIdB, setCompareIdB] = useState<string>('');

  const fetchHistory = useCallback(
    async (forceToast = false) => {
      if (!isOnline) {
        if (forceToast) {
          onNotify('Você está offline. Exibindo concursos em cache local.', 'warning');
        }
        return;
      }
      setIsLoadingDraws(true);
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
            'Não foi possível carregar o histórico oficial da Lotomania.';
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
              `Resultados atualizados (+${added} ${added === 1 ? 'novo' : 'novos'}): até o concurso ${nextLatest.concurso}${nextLatest.data ? ` (${nextLatest.data})` : ''}.`,
              'success'
            );
          } else if (nextLatest) {
            onNotify(
              `Base oficial atualizada: ${draws.length.toLocaleString('pt-BR')} concursos (último: ${nextLatest.concurso}${nextLatest.data ? ` em ${nextLatest.data}` : ''}).`,
              'success'
            );
          }
        }
      } catch {
        const msg = 'Falha de conexão ao buscar resultados oficiais.';
        setLoadError(msg);
        if (forceToast) onNotify(msg, 'warning');
      } finally {
        setIsLoadingDraws(false);
      }
    },
    [allOfficialDraws, isOnline, onNotify]
  );

  useEffect(() => {
    if (!didAutoRefreshRef.current && isOnline) {
      if (isCachedHistoryStale(cachedInit) || allOfficialDraws.length < 30) {
        didAutoRefreshRef.current = true;
        void fetchHistory(false);
      }
    }
  }, [allOfficialDraws.length, cachedInit, fetchHistory, isOnline]);

  // Only real / non-simulated draws enter LOTO 85
  const realDraws = useMemo(() => {
    const nonSimulated = localDrawHistory.filter(
      (d) => d.origem !== 'simulado' && d.concurso !== null && d.dezenas.length === 20
    );
    if (
      latestDraw &&
      latestDraw.origem !== 'simulado' &&
      latestDraw.concurso !== null &&
      latestDraw.dezenas.length === 20 &&
      !nonSimulated.some((d) => d.concurso === latestDraw.concurso)
    ) {
      nonSimulated.unshift(latestDraw);
    }
    return mergeOfficialWithLocalDraws(allOfficialDraws, nonSimulated);
  }, [allOfficialDraws, latestDraw, localDrawHistory]);

  const draftValidation = useMemo(
    () =>
      validateLoto85Config({
        recentDrawsCount: draftRecentDraws,
        recentTargetCount: draftRecentTarget,
        overdueTargetCount: draftOverdueTarget,
      }),
    [draftOverdueTarget, draftRecentDraws, draftRecentTarget]
  );

  const liveAnalysis = useMemo(() => {
    void analysisNonce;
    return computeLoto85Analysis(realDraws, {
      ...activeConfig,
      forcedInclude,
      forcedExclude,
    });
  }, [activeConfig, analysisNonce, forcedExclude, forcedInclude, realDraws]);

  // Active display numbers (can reflect a loaded historical snapshot or live calculation)
  const displaySelection = useMemo(() => {
    if (loadedSnapshot) {
      const selSet = new Set(loadedSnapshot.selected85);
      const recSet = new Set(loadedSnapshot.recentOnlyNums);
      const ovdSet = new Set(loadedSnapshot.overdueOnlyNums);
      const bothSet = new Set(loadedSnapshot.bothCriteriaNums);
      const statsMap = new Map<number, Loto85NumberStat>();
      if (liveAnalysis) {
        for (const s of liveAnalysis.numberStats) statsMap.set(s.num, s);
      }
      const gridStats: Loto85NumberStat[] = Array.from(
        { length: TOTAL_NUMBERS },
        (_, n) => {
          const live = statsMap.get(n);
          const criterion: Loto85Criterion = !selSet.has(n)
            ? 'eliminada'
            : bothSet.has(n)
              ? 'ambos'
              : recSet.has(n)
                ? 'recente'
                : 'atrasada';
          return {
            num: n,
            recentFreq: live?.recentFreq ?? 0,
            recentPct: live?.recentPct ?? 0,
            atraso: live?.atraso ?? 0,
            historicalFreq: live?.historicalFreq ?? 0,
            appearedInLatest: live?.appearedInLatest ?? false,
            appearedConcursos: live?.appearedConcursos ?? [],
            criterion,
            selected: selSet.has(n),
            manualIncluded: false,
            manualExcluded: false,
            eliminationReason: selSet.has(n)
              ? null
              : 'Eliminada na análise salva',
          };
        }
      );
      return {
        isSnapshot: true,
        snapshot: loadedSnapshot,
        selected85: loadedSnapshot.selected85,
        eliminated15: loadedSnapshot.eliminated15,
        recentOnlyNums: loadedSnapshot.recentOnlyNums,
        overdueOnlyNums: loadedSnapshot.overdueOnlyNums,
        bothCriteriaNums: loadedSnapshot.bothCriteriaNums,
        avgDelaySelected: loadedSnapshot.avgDelaySelected,
        avgDelayEliminated: loadedSnapshot.avgDelayEliminated,
        repeatsFromLastDraw: loadedSnapshot.repeatsFromLastDraw,
        numberStats: gridStats,
      };
    }
    if (!liveAnalysis) return null;
    return {
      isSnapshot: false,
      snapshot: null,
      selected85: liveAnalysis.selected85,
      eliminated15: liveAnalysis.eliminated15,
      recentOnlyNums: liveAnalysis.recentOnlyNums,
      overdueOnlyNums: liveAnalysis.overdueOnlyNums,
      bothCriteriaNums: liveAnalysis.bothCriteriaNums,
      avgDelaySelected: liveAnalysis.avgDelaySelected,
      avgDelayEliminated: liveAnalysis.avgDelayEliminated,
      repeatsFromLastDraw: liveAnalysis.repeatsFromLastDrawIn85,
      numberStats: liveAnalysis.numberStats,
    };
  }, [liveAnalysis, loadedSnapshot]);

  const latestDrawNumsSet = useMemo(() => {
    const ref = liveAnalysis?.referenceDraw;
    return new Set<number>(ref ? ref.dezenas : []);
  }, [liveAnalysis]);

  const inspectedStat = useMemo(() => {
    if (inspectedNum === null || !displaySelection) return null;
    return displaySelection.numberStats[inspectedNum] ?? null;
  }, [displaySelection, inspectedNum]);

  const alternativaPrizePer20 = useMemo(() => getAlternativaPrize(85, 20), []);

  // Handlers
  const handleGenerateLoto85 = useCallback(() => {
    if (!draftValidation.valid) {
      onNotify(
        draftValidation.error ?? 'A soma de dezenas recentes e atrasadas deve ser 85.',
        'warning'
      );
      return;
    }
    if (realDraws.length === 0) {
      onNotify('Carregue os resultados oficiais antes de gerar a seleção.', 'warning');
      return;
    }
    setLoadedSnapshot(null);
    setActiveConfig({
      recentDrawsCount: clampInt(draftRecentDraws, 1, 30, 5),
      recentTargetCount: clampInt(draftRecentTarget, 50, 85, 70),
      overdueTargetCount: clampInt(draftOverdueTarget, 0, 35, 15),
    });
    setAnalysisNonce((n) => n + 1);
    onNotify(
      `Loto 85 gerada: ${draftRecentTarget} recentes (últimos ${draftRecentDraws} conc.) + ${draftOverdueTarget} atrasadas = 85 selecionadas e 15 eliminadas.`,
      'success'
    );
  }, [
    draftOverdueTarget,
    draftRecentDraws,
    draftRecentTarget,
    draftValidation,
    onNotify,
    realDraws.length,
  ]);

  const handleReprocessAnalysis = useCallback(() => {
    if (realDraws.length === 0) {
      onNotify('Nenhum concurso oficial carregado para reprocessar.', 'warning');
      return;
    }
    setLoadedSnapshot(null);
    setInspectedNum(null);
    setAnalysisNonce((n) => n + 1);
    onNotify(
      `Análise reprocessada com ${realDraws.length.toLocaleString('pt-BR')} concursos oficiais.`,
      'info'
    );
  }, [onNotify, realDraws.length]);

  const handleGridCellAction = useCallback(
    (num: number) => {
      if (gridBrush === 'inspect') {
        setInspectedNum((curr) => (curr === num ? null : num));
        return;
      }
      setLoadedSnapshot(null);
      setInspectedNum(num);

      if (gridBrush === 'include') {
        setForcedExclude((prev) => prev.filter((x) => x !== num));
        setForcedInclude((prev) => {
          if (prev.includes(num)) {
            onNotify(`Trava de inclusão removida da dezena ${formatNum(num)}.`, 'info');
            return prev.filter((x) => x !== num);
          }
          if (prev.length >= LOTO85_TARGET_TOTAL) {
            onNotify('Limite máximo de 85 travas de inclusão atingido.', 'warning');
            return prev;
          }
          onNotify(`Dezena ${formatNum(num)} fixada nas 85 selecionadas.`, 'success');
          return [...prev, num].sort((a, b) => a - b);
        });
        return;
      }

      if (gridBrush === 'exclude') {
        setForcedInclude((prev) => prev.filter((x) => x !== num));
        setForcedExclude((prev) => {
          if (prev.includes(num)) {
            onNotify(`Trava de exclusão removida da dezena ${formatNum(num)}.`, 'info');
            return prev.filter((x) => x !== num);
          }
          if (prev.length >= LOTO85_ELIMINATED_TOTAL) {
            onNotify('Limite máximo de 15 exclusões manuais atingido.', 'warning');
            return prev;
          }
          onNotify(
            `Dezena ${formatNum(num)} movida para as 15 eliminadas manualmente.`,
            'info'
          );
          return [...prev, num].sort((a, b) => a - b);
        });
      }
    },
    [gridBrush, onNotify]
  );

  const handleClearManualLocks = useCallback(() => {
    setForcedInclude([]);
    setForcedExclude([]);
    onNotify('Travas manuais removidas. Seleção 100% automática restaurada.', 'info');
  }, [onNotify]);

  const handleGenerateGamesIn85 = useCallback(() => {
    if (!displaySelection) return;
    const nextSeed = genSeed + 1;
    setGenSeed(nextSeed);
    const batch = generateLoto85GamesBatch(
      displaySelection.selected85,
      genGameSize,
      genGameCount,
      nextSeed
    );
    setGeneratedGames(batch);
    onNotify(
      `${batch.length} jogos de ${genGameSize} dezenas gerados dentro do universo de 85.`,
      'success'
    );
  }, [displaySelection, genGameCount, genGameSize, genSeed, onNotify]);

  const handleRunOptimizer = useCallback(() => {
    if (realDraws.length < 20) {
      onNotify(
        'São necessários pelo menos 20 concursos oficiais para otimizar parâmetros.',
        'warning'
      );
      return;
    }
    setIsRunningOptimizer(true);
    window.setTimeout(() => {
      const ranked = optimizeLoto85Config(realDraws, backtestPeriod);
      setOptimizerResults(ranked);
      setIsRunningOptimizer(false);
      if (ranked.length > 0) {
        const best = ranked[0];
        onNotify(
          `Melhor combinação encontrada: Últ. ${best.config.recentDrawsCount} conc. · ${best.config.recentTargetCount}+${best.config.overdueTargetCount} (${best.summary.hits20Count}x 20/20).`,
          'success'
        );
      }
    }, 10);
  }, [backtestPeriod, onNotify, realDraws]);

  const handleApplyOptimizerConfig = useCallback(
    (cfg: Loto85Config) => {
      setLoadedSnapshot(null);
      setDraftRecentDraws(cfg.recentDrawsCount);
      setDraftRecentTarget(cfg.recentTargetCount);
      setDraftOverdueTarget(cfg.overdueTargetCount);
      setActiveConfig(cfg);
      setAnalysisNonce((n) => n + 1);
      const bt = runLoto85Backtest(realDraws, cfg, backtestPeriod);
      if (bt) setBacktestResult(bt);
      onNotify(
        `Configuração aplicada: Últ. ${cfg.recentDrawsCount} conc. (${cfg.recentTargetCount}+${cfg.overdueTargetCount}).`,
        'success'
      );
    },
    [backtestPeriod, onNotify, realDraws]
  );

  const handleRunBacktest = useCallback(() => {
    const configToTest: Loto85Config = draftValidation.valid
      ? {
          recentDrawsCount: draftRecentDraws,
          recentTargetCount: draftRecentTarget,
          overdueTargetCount: draftOverdueTarget,
        }
      : activeConfig;

    if (realDraws.length <= Math.max(configToTest.recentDrawsCount, 10)) {
      onNotify(
        'São necessários pelo menos 15 concursos oficiais carregados para rodar o backtesting.',
        'warning'
      );
      return;
    }
    setIsRunningBacktest(true);
    window.setTimeout(() => {
      const res = runLoto85Backtest(realDraws, configToTest, backtestPeriod);
      setBacktestResult(res);
      setIsRunningBacktest(false);
      if (res) {
        onNotify(
          `Backtesting concluído em ${res.summary.testedCount} concursos sem vazamento futuro (${res.summary.hits20Count}x 20/20).`,
          'success'
        );
      }
    }, 10);
  }, [
    activeConfig,
    backtestPeriod,
    draftOverdueTarget,
    draftRecentDraws,
    draftRecentTarget,
    draftValidation.valid,
    onNotify,
    realDraws,
  ]);

  const handleSaveCurrentAnalysis = useCallback(() => {
    if (!liveAnalysis) {
      onNotify('Gere uma análise Loto 85 antes de salvar.', 'warning');
      return;
    }
    const refConc = liveAnalysis.referenceDraw?.concurso ?? null;
    const refDate = liveAnalysis.referenceDraw?.data ?? '';
    const autoTitle =
      saveTitle.trim() ||
      `Loto 85 · Conc. ${refConc ?? 'Atual'} (${activeConfig.recentTargetCount}+${activeConfig.overdueTargetCount})`;

    const attachBacktest =
      backtestResult &&
      backtestResult.config.recentDrawsCount === activeConfig.recentDrawsCount &&
      backtestResult.config.recentTargetCount === activeConfig.recentTargetCount &&
      backtestResult.config.overdueTargetCount === activeConfig.overdueTargetCount
        ? backtestResult.summary
        : null;

    const locksNote =
      forcedInclude.length + forcedExclude.length > 0
        ? ` · ${forcedInclude.length} fixas / ${forcedExclude.length} excl. manuais`
        : '';

    onSaveAnalysis({
      titulo: autoTitle.slice(0, 120),
      referenceConcurso: refConc,
      referenceDate: refDate,
      recentDrawsCount: activeConfig.recentDrawsCount,
      recentTargetCount: activeConfig.recentTargetCount,
      overdueTargetCount: activeConfig.overdueTargetCount,
      selected85: liveAnalysis.selected85,
      eliminated15: liveAnalysis.eliminated15,
      recentOnlyNums: liveAnalysis.recentOnlyNums,
      overdueOnlyNums: liveAnalysis.overdueOnlyNums,
      bothCriteriaNums: liveAnalysis.bothCriteriaNums,
      criteriaSummary: `Últimos ${activeConfig.recentDrawsCount} conc. (${activeConfig.recentTargetCount} rec. + ${activeConfig.overdueTargetCount} atr.) · ${liveAnalysis.bothCriteriaNums.length} em ambos${locksNote}`.slice(
        0,
        250
      ),
      avgDelaySelected: Math.round(liveAnalysis.avgDelaySelected * 100) / 100,
      avgDelayEliminated: Math.round(liveAnalysis.avgDelayEliminated * 100) / 100,
      repeatsFromLastDraw: liveAnalysis.repeatsFromLastDrawIn85,
      backtestSummary: attachBacktest,
    });
    setSaveTitle('');
  }, [
    activeConfig,
    backtestResult,
    forcedExclude.length,
    forcedInclude.length,
    liveAnalysis,
    onNotify,
    onSaveAnalysis,
    saveTitle,
  ]);

  const handleLoadSnapshot = useCallback(
    (item: Loto85SavedAnalysis) => {
      setLoadedSnapshot(item);
      setDraftRecentDraws(item.recentDrawsCount);
      setDraftRecentTarget(item.recentTargetCount);
      setDraftOverdueTarget(item.overdueTargetCount);
      setActiveConfig({
        recentDrawsCount: item.recentDrawsCount,
        recentTargetCount: item.recentTargetCount,
        overdueTargetCount: item.overdueTargetCount,
      });
      setInspectedNum(null);
      onNotify(`Análise "${item.titulo}" carregada na grade para consulta.`, 'info');
    },
    [onNotify]
  );

  // Saved analyses comparison
  useEffect(() => {
    if (savedAnalyses.length >= 2) {
      if (!compareIdA || !savedAnalyses.some((a) => a.id === compareIdA)) {
        setCompareIdA(savedAnalyses[0].id);
      }
      if (!compareIdB || !savedAnalyses.some((a) => a.id === compareIdB)) {
        setCompareIdB(savedAnalyses[1].id);
      }
    }
  }, [compareIdA, compareIdB, savedAnalyses]);

  const comparison = useMemo(() => {
    if (!compareIdA || !compareIdB || compareIdA === compareIdB) return null;
    const a = savedAnalyses.find((x) => x.id === compareIdA);
    const b = savedAnalyses.find((x) => x.id === compareIdB);
    if (!a || !b) return null;
    return { a, b, report: compareLoto85Analyses(a, b) };
  }, [compareIdA, compareIdB, savedAnalyses]);

  const savedWithBacktest = useMemo(
    () => savedAnalyses.filter((a) => Boolean(a.backtestSummary)),
    [savedAnalyses]
  );

  const postPerformanceMap = useMemo(() => {
    const map = new Map<string, Loto85PostAnalysisPerformance>();
    if (realDraws.length === 0) return map;
    for (const item of savedAnalyses) {
      const perf = evaluateSavedAnalysisPostPerformance(item, realDraws);
      if (perf) map.set(item.id, perf);
    }
    return map;
  }, [realDraws, savedAnalyses]);

  const genSizePrizes = useMemo(() => {
    const tiers = ALTERNATIVA_PRIZES[genGameSize] ?? {};
    return Object.entries(tiers)
      .map(([hits, prize]) => ({ hits: Number(hits), prize }))
      .sort((a, b) => b.hits - a.hits);
  }, [genGameSize]);

  const maxRecentFreq = useMemo(() => {
    if (!liveAnalysis || liveAnalysis.topFrequent.length === 0) return 1;
    return Math.max(1, liveAnalysis.topFrequent[0].recentFreq);
  }, [liveAnalysis]);

  const maxOverdueDelay = useMemo(() => {
    if (!liveAnalysis || liveAnalysis.topOverdue.length === 0) return 1;
    return Math.max(1, liveAnalysis.topOverdue[0].atraso);
  }, [liveAnalysis]);

  const backtestHistogram = useMemo(() => {
    if (!backtestResult) return [];
    const buckets: { label: string; count: number; isPrize: boolean }[] = [
      { label: '≤13', count: 0, isPrize: false },
      { label: '14', count: backtestResult.hitsDistribution[14] ?? 0, isPrize: false },
      { label: '15', count: backtestResult.hitsDistribution[15] ?? 0, isPrize: false },
      { label: '16', count: backtestResult.hitsDistribution[16] ?? 0, isPrize: false },
      { label: '17', count: backtestResult.hitsDistribution[17] ?? 0, isPrize: false },
      { label: '18', count: backtestResult.hitsDistribution[18] ?? 0, isPrize: false },
      { label: '19', count: backtestResult.hitsDistribution[19] ?? 0, isPrize: false },
      { label: '20', count: backtestResult.hitsDistribution[20] ?? 0, isPrize: true },
    ];
    for (let h = 0; h <= 13; h++) {
      buckets[0].count += backtestResult.hitsDistribution[h] ?? 0;
    }
    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    return buckets.map((b) => ({
      ...b,
      pctHeight: Math.max(4, Math.round((b.count / maxCount) * 100)),
    }));
  }, [backtestResult]);

  return (
    <div className="space-y-6">
      {/* HEADER + GLOBAL STATUS */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0F766E] dark:text-teal-400">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Módulo Independente · Mesma premiação da Alternativa (85 dez.)</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#141923] dark:text-white">
              LOTO 85 — ELIMINADOR INTELIGENTE DE 15 DEZENAS
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Combina dezenas dos últimos concursos oficiais da Lotomania com dezenas mais
              atrasadas do histórico para formar um universo estratégico de{' '}
              <strong className="font-semibold text-[#141923] dark:text-white">
                85 dezenas selecionadas
              </strong>{' '}
              e isolar as{' '}
              <strong className="font-semibold text-[#141923] dark:text-white">
                15 dezenas eliminadas
              </strong>
              . Na regra Alternativa, acertar os 20 pontos dentro das 85 paga{' '}
              <span className="font-mono font-semibold text-[#0F766E] dark:text-teal-400 tabular-nums">
                {formatCurrencyBRL(alternativaPrizePer20)}
              </span>{' '}
              para cada R$ 1,00 apostado.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void fetchHistory(true)}
              disabled={isLoadingDraws}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#141923] dark:text-slate-100 hover:border-[#EA6A00] dark:hover:border-orange-500 transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {isLoadingDraws ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#EA6A00]" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-[#EA6A00]" aria-hidden="true" />
              )}
              <span>ATUALIZAR RESULTADOS</span>
            </button>

            <button
              type="button"
              onClick={handleReprocessAnalysis}
              disabled={realDraws.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>REPROCESSAR ANÁLISE</span>
            </button>

            {onSendPoolToAlternativa && displaySelection && (
              <button
                type="button"
                onClick={() => onSendPoolToAlternativa(displaySelection.selected85)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white transition-colors whitespace-nowrap"
              >
                <span>Desdobrar 85 na Alternativa</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Status Bar */}
        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 tabular-nums">
            <span>
              Base oficial:{' '}
              <strong className="text-[#141923] dark:text-slate-200 font-semibold">
                {realDraws.length.toLocaleString('pt-BR')} concursos
              </strong>
            </span>
            {liveAnalysis?.referenceDraw && (
              <span>
                Último concurso:{' '}
                <strong className="text-[#141923] dark:text-slate-200 font-semibold">
                  nº {liveAnalysis.referenceDraw.concurso}
                </strong>
                {liveAnalysis.referenceDraw.data ? ` (${liveAnalysis.referenceDraw.data})` : ''}
              </span>
            )}
            {sourceLabel && <span>Fonte: {sourceLabel}</span>}
          </div>

          {!isOnline && (
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              Modo offline (usando cache oficial)
            </span>
          )}
        </div>

        {loadError && (
          <div className="mt-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void fetchHistory(true)}
              className="font-semibold underline shrink-0"
            >
              Tentar novamente
            </button>
          </div>
        )}
      </section>

      {/* CONFIGURAÇÕES DO USUÁRIO */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#141923] dark:text-white">
              Configurações de Seleção (00 a 99)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Ajuste a janela de concursos e a proporção entre dezenas recentes e atrasadas. A soma deve fechar exatamente 85 dezenas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {PROPORTION_PRESETS.map((preset) => {
              const isSelected =
                draftRecentTarget === preset.recent &&
                draftOverdueTarget === preset.overdue;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setDraftRecentTarget(preset.recent);
                    setDraftOverdueTarget(preset.overdue);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors tabular-nums ${
                    isSelected
                      ? 'bg-[#EA6A00] text-white border-[#EA6A00]'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#EA6A00]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Concursos analisados */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-2">
            <label
              htmlFor="loto85-recent-draws"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Concursos analisados (padrão 5)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="loto85-recent-draws"
                type="number"
                min={1}
                max={30}
                value={draftRecentDraws}
                onChange={(e) =>
                  setDraftRecentDraws(clampInt(Number(e.target.value), 1, 30, 5))
                }
                className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono font-bold text-[#141923] dark:text-white tabular-nums"
              />
              <div className="flex items-center gap-1">
                {[3, 5, 8, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setDraftRecentDraws(n)}
                    className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors tabular-nums ${
                      draftRecentDraws === n
                        ? 'bg-[#141923] dark:bg-white text-white dark:text-[#141923]'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Dezenas recentes */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-2">
            <label
              htmlFor="loto85-recent-target"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Dezenas recentes (padrão 70)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="loto85-recent-target"
                type="number"
                min={50}
                max={85}
                value={draftRecentTarget}
                onChange={(e) => {
                  const val = clampInt(Number(e.target.value), 50, 85, 70);
                  setDraftRecentTarget(val);
                }}
                className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono font-bold text-[#EA6A00] dark:text-orange-400 tabular-nums"
              />
              <input
                type="range"
                aria-label="Ajustar quantidade de dezenas recentes"
                min={50}
                max={85}
                value={draftRecentTarget}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDraftRecentTarget(val);
                  setDraftOverdueTarget(LOTO85_TARGET_TOTAL - val);
                }}
                className="flex-1 accent-[#EA6A00]"
              />
            </div>
          </div>

          {/* Dezenas atrasadas */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-2">
            <label
              htmlFor="loto85-overdue-target"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Dezenas atrasadas (10 a 15 ideal)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="loto85-overdue-target"
                type="number"
                min={0}
                max={35}
                value={draftOverdueTarget}
                onChange={(e) => {
                  const val = clampInt(Number(e.target.value), 0, 35, 15);
                  setDraftOverdueTarget(val);
                }}
                className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono font-bold text-sky-700 dark:text-sky-400 tabular-nums"
              />
              <input
                type="range"
                aria-label="Ajustar quantidade de dezenas atrasadas"
                min={0}
                max={35}
                value={draftOverdueTarget}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDraftOverdueTarget(val);
                  setDraftRecentTarget(LOTO85_TARGET_TOTAL - val);
                }}
                className="flex-1 accent-sky-600"
              />
            </div>
          </div>

          {/* Total selecionado + Ação */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Total selecionado
              </span>
              <span
                className={`font-mono text-base font-extrabold tabular-nums ${
                  draftValidation.valid
                    ? 'text-[#15803D] dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {draftValidation.sum} / 85
              </span>
            </div>

            <button
              type="button"
              onClick={handleGenerateLoto85}
              disabled={!draftValidation.valid || realDraws.length === 0}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#EA6A00] hover:bg-[#C95800] text-white text-xs font-bold tracking-wide transition-colors disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>GERAR LOTO 85</span>
            </button>
          </div>
        </div>

        {/* Validação automática */}
        {!draftValidation.valid && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span>{draftValidation.error}</span>
            <button
              type="button"
              onClick={() => setDraftRecentTarget(LOTO85_TARGET_TOTAL - draftOverdueTarget)}
              className="font-semibold underline text-left sm:text-right shrink-0"
            >
              Ajustar recentes para {LOTO85_TARGET_TOTAL - draftOverdueTarget}
            </button>
          </div>
        )}
      </section>

      {/* EMPTY STATE IF NO DRAWS YET */}
      {!displaySelection || !liveAnalysis ? (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
          {isLoadingDraws ? (
            <>
              <Loader2 className="h-8 w-8 animate-spin text-[#EA6A00] mx-auto" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Carregando resultados oficiais da Lotomania para montar a análise Loto 85...
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-[#141923] dark:text-white">
                Nenhum resultado oficial disponível ainda.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Clique em ATUALIZAR RESULTADOS para buscar o histórico oficial da Lotomania.
              </p>
              <button
                type="button"
                onClick={() => void fetchHistory(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#EA6A00] text-white text-xs font-semibold"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Atualizar resultados agora
              </button>
            </>
          )}
        </section>
      ) : (
        <>
          {/* BANNER WHEN VIEWING A LOADED SAVED SNAPSHOT */}
          {displaySelection.isSnapshot && displaySelection.snapshot && (
            <div className="rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-teal-900 dark:text-teal-200">
              <div>
                Visualizando análise salva:{' '}
                <strong>{displaySelection.snapshot.titulo}</strong> (Ref. concurso{' '}
                {displaySelection.snapshot.referenceConcurso ?? '—'} ·{' '}
                {new Date(displaySelection.snapshot.createdAt).toLocaleString('pt-BR')})
              </div>
              <button
                type="button"
                onClick={() => setLoadedSnapshot(null)}
                className="inline-flex items-center gap-1 font-semibold underline shrink-0"
              >
                <X className="h-3.5 w-3.5" />
                Voltar para análise ao vivo
              </button>
            </div>
          )}

          {/* KPI STRIP */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Selecionadas / Eliminadas
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                <span className="font-display text-2xl font-extrabold text-[#141923] dark:text-white">
                  {displaySelection.selected85.length}
                </span>
                <span className="text-xs font-semibold text-slate-400">/</span>
                <span className="font-display text-xl font-bold text-rose-600 dark:text-rose-400">
                  {displaySelection.eliminated15.length} fora
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {displaySelection.recentOnlyNums.length} recentes ·{' '}
                {displaySelection.overdueOnlyNums.length} atrasadas ·{' '}
                {displaySelection.bothCriteriaNums.length} ambos
              </div>
            </div>

            <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Média de atraso (85 vs 15)
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                <span className="font-display text-2xl font-extrabold text-[#141923] dark:text-white">
                  {displaySelection.avgDelaySelected.toFixed(1)}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  conc. nas 85
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Eliminadas (15): média de {displaySelection.avgDelayEliminated.toFixed(1)} conc.
              </div>
            </div>

            <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Dezenas do último concurso nas 85
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                <span className="font-display text-2xl font-extrabold text-[#15803D] dark:text-emerald-400">
                  {displaySelection.repeatsFromLastDraw} / 20
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  ({20 - displaySelection.repeatsFromLastDraw} nas 15)
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Janela recente: {liveAnalysis.distinctInRecentWindow} distintas em{' '}
                {activeConfig.recentDrawsCount} conc.
              </div>
            </div>

            <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Premiação Alternativa (85 dez.)
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                <span className="font-display text-2xl font-extrabold text-[#0F766E] dark:text-teal-400">
                  {formatCurrencyBRL(alternativaPrizePer20)}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  p/ R$ 1,00
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Cobertura 20/20: ~1 em 38 (2,62%)
              </div>
            </div>
          </section>

          {/* PAINEL DE RESULTADOS: GRADE 00–99 (85) + ELIMINADAS (15) */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* 00–99 Matrix */}
            <div className="lg:col-span-8 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#141923] dark:text-white">
                    DEZENAS SELECIONADAS — 85
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Grade completa de 00 a 99. Toque em qualquer dezena para ver frequência e atraso.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {liveAnalysis.referenceDraw && (
                    <button
                      type="button"
                      onClick={() => setShowLatestHits((v) => !v)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                        showLatestHits
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {showLatestHits ? 'Ocultar' : 'Marcar'} conc.{' '}
                      {liveAnalysis.referenceDraw.concurso}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        displaySelection.selected85.map(formatNum).join(' '),
                        '85 dezenas selecionadas'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#141923] dark:text-slate-100 hover:border-[#EA6A00] transition-colors"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copiar 85</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const waText = [
                        `*LOTO 85 INTELIGENTE*`,
                        `Selecionadas (85): ${formatGameList(displaySelection.selected85)}`,
                        `Eliminadas (15): ${formatGameList(displaySelection.eliminated15)}`,
                      ].join('\n');
                      onCopyText(waText, 'Loto 85 (85 + 15) copiada para WhatsApp.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#15803D] hover:bg-[#166534] text-white transition-colors"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>WhatsApp</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const content = buildGamesExportText('LOTO 85 INTELIGENTE', [
                        {
                          titulo: '85 Dezenas Selecionadas',
                          nums: displaySelection.selected85,
                          nota: `Ref. Conc. ${liveAnalysis.referenceDraw?.concurso ?? '—'}`,
                        },
                        {
                          titulo: '15 Dezenas Eliminadas',
                          nums: displaySelection.eliminated15,
                          nota: 'Dezenas fora da seleção',
                        },
                      ]);
                      downloadTextFile('loto85-selecao.txt', content);
                      onNotify('Arquivo loto85-selecao.txt baixado.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#EA6A00] transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>.txt</span>
                  </button>
                </div>
              </div>

              {/* Manual Grid Lock Brush Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300 mr-1">
                    Modo de clique:
                  </span>
                  <button
                    type="button"
                    onClick={() => setGridBrush('inspect')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                      gridBrush === 'inspect'
                        ? 'bg-[#141923] dark:bg-white text-white dark:text-[#141923]'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    <span>Inspecionar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGridBrush('include')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                      gridBrush === 'include'
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>Fixar nas 85 ({forcedInclude.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGridBrush('exclude')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                      gridBrush === 'exclude'
                        ? 'bg-rose-600 text-white'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Ban className="h-3 w-3" aria-hidden="true" />
                    <span>Forçar Eliminação ({forcedExclude.length}/15)</span>
                  </button>
                </div>

                {(forcedInclude.length > 0 || forcedExclude.length > 0) && (
                  <button
                    type="button"
                    onClick={handleClearManualLocks}
                    className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    Limpar travas ({forcedInclude.length + forcedExclude.length})
                  </button>
                )}
              </div>

              {/* Accessible Color + Text Legend */}
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                  <span className="h-3 w-3 rounded bg-[#EA6A00] inline-block" aria-hidden="true" />
                  Recentes ({displaySelection.recentOnlyNums.length})
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                  <span className="h-3 w-3 rounded bg-sky-600 inline-block" aria-hidden="true" />
                  Atrasadas ({displaySelection.overdueOnlyNums.length})
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                  <span className="h-3 w-3 rounded bg-[#0F766E] inline-block" aria-hidden="true" />
                  Ambos os critérios ({displaySelection.bothCriteriaNums.length})
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
                  <span
                    className="h-3 w-3 rounded border border-dashed border-rose-400 bg-rose-50 dark:bg-rose-950/50 inline-block"
                    aria-hidden="true"
                  />
                  Eliminadas ({displaySelection.eliminated15.length})
                </span>
                {showLatestHits && liveAnalysis.referenceDraw && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-emerald-700 dark:ring-emerald-300 inline-block" />
                    Saiu no conc. {liveAnalysis.referenceDraw.concurso}
                  </span>
                )}
              </div>

              {/* 10x10 Grid */}
              <div className="grid grid-cols-10 gap-1 sm:gap-1.5 select-none">
                {displaySelection.numberStats.map((stat) => {
                  const isHitLatest = showLatestHits && latestDrawNumsSet.has(stat.num);
                  const isInspected = inspectedNum === stat.num;

                  let cellClasses = '';
                  if (stat.criterion === 'recente') {
                    cellClasses =
                      'bg-[#EA6A00] text-white border border-[#C95800] hover:bg-[#D95F00]';
                  } else if (stat.criterion === 'atrasada') {
                    cellClasses =
                      'bg-sky-600 text-white border border-sky-700 hover:bg-sky-700';
                  } else if (stat.criterion === 'ambos') {
                    cellClasses =
                      'bg-[#0F766E] text-white border border-[#0D655E] hover:bg-[#0D655E]';
                  } else {
                    cellClasses =
                      'bg-rose-50/70 dark:bg-rose-950/30 text-rose-700/75 dark:text-rose-300/70 border border-dashed border-rose-300 dark:border-rose-800/70 line-through';
                  }

                  return (
                    <button
                      key={stat.num}
                      type="button"
                      onClick={() => handleGridCellAction(stat.num)}
                      title={`Dezena ${formatNum(stat.num)} · ${getCriterionLabel(stat.criterion)} · Freq: ${stat.recentFreq}x · Atraso: ${stat.atraso}${
                        stat.manualIncluded
                          ? ' · Fixada manualmente'
                          : stat.manualExcluded
                            ? ' · Eliminada manualmente'
                            : ''
                      }`}
                      className={`relative aspect-square rounded-lg font-mono text-xs sm:text-sm font-bold tabular-nums flex flex-col items-center justify-center transition-transform ${cellClasses} ${
                        isInspected
                          ? 'ring-2 ring-offset-2 ring-[#141923] dark:ring-white dark:ring-offset-[#131924] scale-[1.04] z-10'
                          : ''
                      }`}
                    >
                      <span>{formatNum(stat.num)}</span>
                      <span
                        className={`text-[9px] leading-none font-normal opacity-80 hidden sm:block ${
                          stat.criterion === 'eliminada' ? 'no-underline' : ''
                        }`}
                      >
                        {stat.manualIncluded
                          ? 'fixa'
                          : stat.manualExcluded
                            ? 'man.'
                            : stat.criterion === 'ambos'
                              ? 'R+A'
                              : stat.criterion === 'recente'
                                ? `${stat.recentFreq}x`
                                : stat.criterion === 'atrasada'
                                  ? `${stat.atraso}a`
                                  : 'fora'}
                      </span>
                      {isHitLatest && (
                        <span
                          aria-label="Sorteada no último concurso"
                          className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-emerald-300 ring-1 ring-emerald-950"
                        />
                      )}
                      {(stat.manualIncluded || stat.manualExcluded) && (
                        <span
                          aria-label={
                            stat.manualIncluded
                              ? 'Fixada manualmente'
                              : 'Eliminada manualmente'
                          }
                          className="absolute top-0.5 left-0.5 h-1.5 w-1.5 rounded-full bg-white ring-1 ring-black/40"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Number Inspector Strip */}
              {inspectedStat && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-base font-extrabold text-[#141923] dark:text-white px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      {formatNum(inspectedStat.num)}
                    </span>
                    <div className="space-y-0.5">
                      <div className="font-semibold text-[#141923] dark:text-white">
                        Critério: {getCriterionLabel(inspectedStat.criterion)}
                        {latestDrawNumsSet.has(inspectedStat.num)
                          ? ' · Sorteada no último concurso'
                          : ''}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                        Últimos {activeConfig.recentDrawsCount} conc.:{' '}
                        <strong>{inspectedStat.recentFreq}x</strong> · Atraso atual:{' '}
                        <strong>{inspectedStat.atraso} conc.</strong> · Histórico total:{' '}
                        <strong>{inspectedStat.historicalFreq}x</strong>
                      </div>
                      {inspectedStat.appearedConcursos.length > 0 && (
                        <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                          Saiu nos concursos: {inspectedStat.appearedConcursos.join(', ')}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedNum(null)}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label="Fechar detalhes da dezena"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            {/* DEZENAS ELIMINADAS — 15 */}
            <div className="lg:col-span-4 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#141923] dark:text-white">
                      DEZENAS ELIMINADAS — 15
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      As 15 dezenas que ficaram fora do universo de 85.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        displaySelection.eliminated15.map(formatNum).join(' '),
                        '15 dezenas eliminadas'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:border-rose-400 transition-colors shrink-0"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copiar 15</span>
                  </button>
                </div>

                <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                  {displaySelection.eliminated15.map((n) => {
                    const st = displaySelection.numberStats[n];
                    const hitLatest = showLatestHits && latestDrawNumsSet.has(n);
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setInspectedNum(n)}
                        className="w-full rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 px-3 py-2 text-left hover:border-rose-400 transition-colors flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono text-sm font-extrabold text-rose-800 dark:text-rose-200 tabular-nums shrink-0">
                            {formatNum(n)}
                          </span>
                          <span className="text-[11px] text-rose-800/80 dark:text-rose-200/80 truncate">
                            {st?.eliminationReason ?? 'Eliminada pelo corte'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {hitLatest && (
                            <span
                              title="Saiu no último concurso"
                              className="h-2 w-2 rounded-full bg-emerald-500"
                            />
                          )}
                          <span className="font-mono text-[11px] font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                            {st ? `${st.atraso}a` : ''}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                <div className="font-semibold text-[#141923] dark:text-white">
                  Resumo da exclusão
                </div>
                <p className="tabular-nums">
                  Atraso médio das 15 eliminadas:{' '}
                  <strong>{displaySelection.avgDelayEliminated.toFixed(1)} concursos</strong>
                  .
                </p>
                {liveAnalysis.referenceDraw && (
                  <p className="tabular-nums">
                    No último concurso ({liveAnalysis.referenceDraw.concurso}),{' '}
                    <strong>{20 - displaySelection.repeatsFromLastDraw}</strong> das 20
                    sorteadas estavam entre estas 15 eliminadas.
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* GERADOR RÁPIDO DENTRO DAS 85 + EXPORTAÇÃO TXT / WHATSAPP */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#141923] dark:text-white">
                  Gerador Rápido dentro das 85 (Regra Alternativa)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Gere combinações equilibradas diretamente dentro das 85 selecionadas para apostar
                  com 50 a 80 dezenas e exportar em TXT ou WhatsApp.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Dezenas:
                  </span>
                  {[50, 55, 60, 65, 70, 75, 80].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setGenGameSize(sz)}
                      className={`px-2.5 py-1.5 rounded-lg font-mono font-bold transition-colors tabular-nums ${
                        genGameSize === sz
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <span>Jogos:</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={genGameCount}
                    onChange={(e) =>
                      setGenGameCount(clampInt(Number(e.target.value), 1, 20, 5))
                    }
                    className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold text-[#141923] dark:text-white tabular-nums"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleGenerateGamesIn85}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#EA6A00] hover:bg-[#C95800] text-white text-xs font-bold transition-colors"
                >
                  <Dices className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Gerar {genGameCount} Jogos</span>
                </button>
              </div>
            </div>

            {genSizePrizes.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/60 rounded-xl px-3.5 py-2.5 tabular-nums">
                <span className="font-semibold text-[#0F766E] dark:text-teal-400">
                  Premiação Alternativa ({genGameSize} dez. · R$ 1,00):
                </span>
                {genSizePrizes.map((tier) => (
                  <span key={tier.hits}>
                    {tier.hits} pts:{' '}
                    <strong className="font-mono text-[#141923] dark:text-white">
                      {formatCurrencyBRL(tier.prize)}
                    </strong>
                  </span>
                ))}
              </div>
            )}

            {generatedGames.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#141923] dark:text-white tabular-nums">
                    {generatedGames.length} jogos gerados ({genGameSize} dezenas cada ·
                    custo total: {formatCurrencyBRL(generatedGames.length)})
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const txt = generatedGames
                          .map((g) => `${g.titulo}: ${formatGameList(g.nums)}`)
                          .join('\n\n');
                        onCopyText(txt, 'Todos os jogos gerados copiados.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#EA6A00] transition-colors"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copiar Todos</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const wa = [
                          `*LOTO 85 · ${generatedGames.length} JOGOS (${genGameSize} DEZ.)*`,
                          ...generatedGames.map(
                            (g) => `\n*${g.titulo}*\n${formatGameList(g.nums)}`
                          ),
                        ].join('\n');
                        onCopyText(wa, 'Jogos formatados para WhatsApp copiados.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#15803D] hover:bg-[#166534] text-white transition-colors"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>WhatsApp</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const content = buildGamesExportText(
                          `LOTO 85 INTELIGENTE — JOGOS DE ${genGameSize} DEZENAS`,
                          generatedGames.map((g) => ({
                            titulo: g.titulo,
                            nums: g.nums,
                            nota: `${g.pares} pares / ${g.nums.length - g.pares} ímpares · ${g.baixas} baixas`,
                          }))
                        );
                        const file = `loto85-jogos-${genGameSize}n.txt`;
                        downloadTextFile(file, content);
                        onNotify(`Arquivo ${file} baixado.`, 'success');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-[#EA6A00] transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Baixar .txt</span>
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl max-h-80 overflow-y-auto">
                  {generatedGames.map((g) => (
                    <div
                      key={g.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-[#141923] dark:text-white">
                            {g.titulo}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                            {g.pares}P/{g.nums.length - g.pares}I · {g.baixas}B/
                            {g.nums.length - g.baixas}A
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed tabular-nums">
                          {formatGameList(g.nums)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(formatGameList(g.nums), `${g.titulo} copiado.`)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#EA6A00] shrink-0 self-start sm:self-center"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copiar</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* ANÁLISE ESTATÍSTICA + GRÁFICOS */}
          <section className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Gráfico + Ranking Mais Frequentes (últimos N concursos) */}
              <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Flame className="h-4 w-4 text-[#EA6A00]" aria-hidden="true" />
                    <h2 className="font-display text-base font-bold text-[#141923] dark:text-white">
                      Mais Frequentes (Últimos {activeConfig.recentDrawsCount} conc.)
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Top 15</span>
                </div>

                <div className="space-y-2">
                  {liveAnalysis.topFrequent.slice(0, 15).map((item, idx) => {
                    const widthPct = Math.max(
                      8,
                      Math.round((item.recentFreq / maxRecentFreq) * 100)
                    );
                    return (
                      <div key={item.num} className="flex items-center gap-2.5 text-xs">
                        <span className="w-5 text-slate-400 font-mono tabular-nums text-right">
                          {idx + 1}.
                        </span>
                        <span className="w-7 font-mono font-bold text-[#141923] dark:text-white tabular-nums">
                          {formatNum(item.num)}
                        </span>
                        <div className="flex-1 h-4 bg-slate-100 dark:bg-slate-800 rounded-md overflow-hidden">
                          <div
                            className="h-full bg-[#EA6A00] rounded-md transition-all"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <span className="w-12 text-right font-mono font-semibold text-[#141923] dark:text-slate-200 tabular-nums">
                          {item.recentFreq}x
                        </span>
                        <span className="w-20 text-right text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {getCriterionLabel(item.criterion)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Gráfico + Ranking Mais Atrasadas */}
              <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    <h2 className="font-display text-base font-bold text-[#141923] dark:text-white">
                      Mais Atrasadas (Histórico Oficial)
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Top 15</span>
                </div>

                <div className="space-y-2">
                  {liveAnalysis.topOverdue.slice(0, 15).map((item, idx) => {
                    const widthPct = Math.max(
                      8,
                      Math.round((item.atraso / maxOverdueDelay) * 100)
                    );
                    return (
                      <div key={item.num} className="flex items-center gap-2.5 text-xs">
                        <span className="w-5 text-slate-400 font-mono tabular-nums text-right">
                          {idx + 1}.
                        </span>
                        <span className="w-7 font-mono font-bold text-[#141923] dark:text-white tabular-nums">
                          {formatNum(item.num)}
                        </span>
                        <div className="flex-1 h-4 bg-slate-100 dark:bg-slate-800 rounded-md overflow-hidden">
                          <div
                            className="h-full bg-sky-600 rounded-md transition-all"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <span className="w-16 text-right font-mono font-semibold text-[#141923] dark:text-slate-200 tabular-nums">
                          {item.atraso} conc.
                        </span>
                        <span className="w-20 text-right text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {getCriterionLabel(item.criterion)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Distribuição nos últimos N concursos + Repetições + Cobertura Matemática */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Aparições nos últimos N concursos + Repetições consecutivas */}
              <div className="lg:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
                <div>
                  <h2 className="font-display text-base font-bold text-[#141923] dark:text-white">
                    Frequência e Repetições nos Últimos {liveAnalysis.recentDrawsUsed.length}{' '}
                    Concursos
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Distribuição de dezenas que apareceram em 1, 2, 3, 4 ou mais concursos e
                    repetições diretas entre concursos seguidos.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {liveAnalysis.freqBuckets.map((bucket) => (
                    <div
                      key={bucket.appearances}
                      className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#141923] dark:text-white tabular-nums">
                          Apareceu em {bucket.appearances}{' '}
                          {bucket.appearances === 1 ? 'concurso' : 'concursos'}
                        </span>
                        <span className="font-mono font-bold text-[#EA6A00] dark:text-orange-400 tabular-nums">
                          {bucket.count} dezenas
                        </span>
                      </div>
                      {bucket.nums.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {bucket.nums.map((n) => (
                            <span
                              key={n}
                              className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums"
                            >
                              {formatNum(n)}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400">
                          Nenhuma dezena com exatamente {bucket.appearances} aparições.
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {liveAnalysis.consecutiveRepeats.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-semibold text-[#141923] dark:text-white">
                      Repetições entre concursos consecutivos
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {liveAnalysis.consecutiveRepeats.map((rep) => (
                        <div
                          key={rep.concurso}
                          className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                        >
                          <span className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">
                            Conc. {rep.anteriorConcurso} → {rep.concurso}:{' '}
                            <strong className="text-[#EA6A00] dark:text-orange-400">
                              {rep.repeatedCount} repetidas
                            </strong>
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {rep.repeatedNums.map(formatNum).join(' · ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Cobertura Matemática + Histórico de Desempenho da Estratégia */}
              <div className="lg:col-span-5 space-y-6">
                <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Info className="h-4 w-4 text-[#0F766E] dark:text-teal-400" aria-hidden="true" />
                    <h2 className="font-display text-base font-bold text-[#141923] dark:text-white">
                      Cobertura Matemática Estimada
                    </h2>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 text-left font-semibold">Seleção</th>
                          <th className="py-2 text-right font-semibold">
                            Probabilidade de conter as 20 sorteadas
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                        {LOTO85_MATHEMATICAL_COVERAGE.map((row) => (
                          <tr
                            key={row.selectionSize}
                            className={
                              row.isCurrent
                                ? 'bg-teal-50/70 dark:bg-teal-950/30 font-bold text-[#0F766E] dark:text-teal-300'
                                : 'text-[#141923] dark:text-slate-200'
                            }
                          >
                            <td className="py-2.5 px-2">{row.label}</td>
                            <td className="py-2.5 px-2 text-right">{row.oddsText}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60 rounded-xl p-3">
                    Importante: esses valores representam apenas a probabilidade matemática de
                    o conjunto selecionado conter as 20 dezenas sorteadas (cobertura do
                    conjunto), e não garantia de premiação.
                  </p>
                </div>

                {/* Histórico de desempenho da estratégia */}
                <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <TrendingUp
                      className="h-4 w-4 text-[#EA6A00]"
                      aria-hidden="true"
                    />
                    <h2 className="font-display text-base font-bold text-[#141923] dark:text-white">
                      Histórico de Desempenho da Estratégia
                    </h2>
                  </div>

                  {savedWithBacktest.length === 0 && !backtestResult ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Execute o backtesting abaixo e salve análises para acompanhar o histórico
                      de desempenho das suas configurações.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs tabular-nums">
                      {backtestResult && (
                        <div className="py-2 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-[#141923] dark:text-white">
                              Execução atual ({backtestResult.config.recentTargetCount}+
                              {backtestResult.config.overdueTargetCount})
                            </div>
                            <div className="text-slate-500 dark:text-slate-400">
                              {backtestResult.summary.testedCount} conc. · média{' '}
                              {backtestResult.summary.avgHitsIn85.toFixed(2)}
                            </div>
                          </div>
                          <div className="text-right font-mono font-bold text-[#0F766E] dark:text-teal-400">
                            {backtestResult.summary.hits20Count}x 20/20 (
                            {backtestResult.summary.coverage20Pct.toFixed(2)}%)
                          </div>
                        </div>
                      )}
                      {savedWithBacktest.slice(0, 5).map((item) => (
                        <div
                          key={item.id}
                          className="py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#141923] dark:text-white truncate">
                              {item.titulo}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400">
                              {item.backtestSummary!.testedCount} conc. · média{' '}
                              {item.backtestSummary!.avgHitsIn85.toFixed(2)}
                            </div>
                          </div>
                          <div className="text-right font-mono font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                            {item.backtestSummary!.hits20Count}x 20/20
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* TESTE RETROSPECTIVO — BACKTESTING */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D] dark:text-emerald-400">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Simulação estritamente cronológica · Sem vazamento futuro</span>
                </div>
                <h2 className="font-display text-lg font-bold text-[#141923] dark:text-white">
                  Teste Retrospectivo — Backtesting
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Para cada concurso testado, o sistema gera as 85 dezenas usando somente
                  concursos anteriores e confere o resultado oficial seguinte.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl">
                  {BACKTEST_PERIODS.map((p) => (
                    <button
                      key={String(p.value)}
                      type="button"
                      onClick={() => setBacktestPeriod(p.value)}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors tabular-nums ${
                        backtestPeriod === p.value
                          ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleRunBacktest}
                  disabled={isRunningBacktest || realDraws.length < 15}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#141923] dark:bg-white text-white dark:text-[#141923] text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {isRunningBacktest ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Executar Backtesting</span>
                </button>

                <button
                  type="button"
                  onClick={handleRunOptimizer}
                  disabled={isRunningOptimizer || realDraws.length < 20}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold transition-colors disabled:opacity-50"
                >
                  {isRunningOptimizer ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Otimizar Janela + Proporção</span>
                </button>
              </div>
            </div>

            {optimizerResults.length > 0 && (
              <div className="rounded-xl bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-900 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#0F766E] dark:text-teal-300">
                    Ranking do Otimizador ({optimizerResults[0].summary.testedCount} conc.
                    sem vazamento futuro)
                  </span>
                  <button
                    type="button"
                    onClick={() => setOptimizerResults([])}
                    className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    Fechar
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-teal-200/70 dark:border-teal-800 text-slate-600 dark:text-slate-300">
                        <th className="py-1.5 text-left font-semibold">#</th>
                        <th className="py-1.5 text-left font-semibold">Janela</th>
                        <th className="py-1.5 text-left font-semibold">Proporção</th>
                        <th className="py-1.5 text-right font-semibold">20/20</th>
                        <th className="py-1.5 text-right font-semibold">Média /85</th>
                        <th className="py-1.5 text-right font-semibold">Saldo Alt.</th>
                        <th className="py-1.5 text-right font-semibold">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-teal-100 dark:divide-teal-900/50">
                      {optimizerResults.slice(0, 6).map((cand, idx) => (
                        <tr
                          key={`${cand.config.recentDrawsCount}-${cand.config.recentTargetCount}`}
                        >
                          <td className="py-2 font-mono font-bold">{idx + 1}.</td>
                          <td className="py-2">Últ. {cand.config.recentDrawsCount} conc.</td>
                          <td className="py-2 font-mono font-semibold">
                            {cand.config.recentTargetCount} + {cand.config.overdueTargetCount}
                          </td>
                          <td className="py-2 text-right font-mono font-bold text-[#15803D] dark:text-emerald-400">
                            {cand.summary.hits20Count}x ({cand.summary.coverage20Pct.toFixed(2)}%)
                          </td>
                          <td className="py-2 text-right font-mono">
                            {cand.summary.avgHitsIn85.toFixed(2)}
                          </td>
                          <td
                            className={`py-2 text-right font-mono font-semibold ${
                              cand.summary.netProfitAlt >= 0
                                ? 'text-[#15803D] dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {cand.summary.netProfitAlt >= 0 ? '+' : ''}
                            {formatCurrencyBRL(cand.summary.netProfitAlt)}
                          </td>
                          <td className="py-2 text-right">
                            <button
                              type="button"
                              onClick={() => handleApplyOptimizerConfig(cand.config)}
                              className="px-2.5 py-1 rounded-md bg-[#0F766E] hover:bg-[#0D655E] text-white font-semibold"
                            >
                              Aplicar
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {backtestResult ? (
              <div className="space-y-5">
                {/* Backtest KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Concursos testados
                    </div>
                    <div className="font-display text-xl font-extrabold text-[#141923] dark:text-white mt-0.5">
                      {backtestResult.summary.testedCount}
                    </div>
                  </div>

                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 p-3">
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      20 dezenas nas 85
                    </div>
                    <div className="font-display text-xl font-extrabold text-[#15803D] dark:text-emerald-400 mt-0.5">
                      {backtestResult.summary.hits20Count}x (
                      {backtestResult.summary.coverage20Pct.toFixed(2)}%)
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Faixas 18 / 19 / 20
                    </div>
                    <div className="font-mono text-base font-extrabold text-[#141923] dark:text-white mt-1">
                      {backtestResult.summary.hits18Count} /{' '}
                      {backtestResult.summary.hits19Count} /{' '}
                      {backtestResult.summary.hits20Count}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Média nas 85 vs 15
                    </div>
                    <div className="font-mono text-base font-extrabold text-[#141923] dark:text-white mt-1">
                      {backtestResult.summary.avgHitsIn85.toFixed(2)} /{' '}
                      {backtestResult.summary.avgHitsIn15.toFixed(2)}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      vs Aleatória (85 dez.)
                    </div>
                    <div className="font-mono text-sm font-bold text-[#141923] dark:text-white mt-1">
                      {backtestResult.summary.randomHits20Count}x 20/20 (méd.{' '}
                      {backtestResult.summary.randomAvgHits.toFixed(2)})
                    </div>
                  </div>

                  <div className="rounded-xl bg-teal-50 dark:bg-teal-950/30 p-3">
                    <div className="text-[11px] text-teal-800 dark:text-teal-300">
                      Alternativa (R$ 19 / 20)
                    </div>
                    <div
                      className={`font-mono text-base font-extrabold mt-1 ${
                        backtestResult.summary.netProfitAlt >= 0
                          ? 'text-[#15803D] dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {backtestResult.summary.netProfitAlt >= 0 ? '+' : ''}
                      {formatCurrencyBRL(backtestResult.summary.netProfitAlt)}
                    </div>
                  </div>
                </div>

                {/* Hit Distribution Chart */}
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#141923] dark:text-white flex items-center gap-1.5">
                      <BarChart3 className="h-3.5 w-3.5 text-[#EA6A00]" />
                      Distribuição de acertos dentro das 85 dezenas
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      Cobertura 18+ acertos:{' '}
                      <strong>
                        {backtestResult.summary.coverage18PlusPct.toFixed(1)}%
                      </strong>{' '}
                      · Retorno Alternativa:{' '}
                      <strong>
                        {formatCurrencyBRL(backtestResult.totalReturnedAlt)}
                      </strong>{' '}
                      em{' '}
                      <strong>
                        {formatCurrencyBRL(backtestResult.totalInvestedAlt)}
                      </strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-8 gap-2 items-end h-28 pt-3">
                    {backtestHistogram.map((b) => (
                      <div
                        key={b.label}
                        className="flex flex-col items-center justify-end h-full gap-1"
                      >
                        <span className="text-[10px] font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                          {b.count}
                        </span>
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className={`w-full rounded-t-md transition-all ${
                              b.isPrize
                                ? 'bg-[#0F766E]'
                                : 'bg-[#EA6A00]/85 dark:bg-orange-500/80'
                            }`}
                            style={{ height: `${b.pctHeight}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                          {b.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Detailed Steps Table */}
                <div className="overflow-x-auto max-h-72 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 text-left font-semibold">Concurso</th>
                        <th className="py-2.5 px-3 text-left font-semibold">Data</th>
                        <th className="py-2.5 px-3 text-right font-semibold">
                          Nas 85 selec.
                        </th>
                        <th className="py-2.5 px-3 text-right font-semibold">
                          Nas 15 elim.
                        </th>
                        <th className="py-2.5 px-3 text-right font-semibold">
                          Aleatória 85
                        </th>
                        <th className="py-2.5 px-3 text-right font-semibold">
                          Prêmio Alternativa
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {backtestResult.stepsDesc.slice(0, 60).map((step) => (
                        <tr
                          key={step.concurso}
                          className={
                            step.hitsIn85 === 20
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 font-semibold'
                              : ''
                          }
                        >
                          <td className="py-2 px-3 font-mono font-bold text-[#141923] dark:text-white">
                            {step.concurso}
                          </td>
                          <td className="py-2 px-3 text-slate-500 dark:text-slate-400">
                            {step.data || '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-[#141923] dark:text-white">
                            {step.hitsIn85} / 20
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-rose-600 dark:text-rose-400">
                            {step.hitsIn15}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-slate-600 dark:text-slate-300">
                            {step.randomHitsIn85} / 20
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-[#0F766E] dark:text-teal-400">
                            {step.altPrize > 0 ? formatCurrencyBRL(step.altPrize) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4 text-xs text-slate-600 dark:text-slate-300">
                Selecione o período acima e clique em <strong>Executar Backtesting</strong>{' '}
                para avaliar o comportamento histórico da seleção atual sem vazamento de
                resultados futuros.
              </div>
            )}
          </section>

          {/* SALVAR, CONSULTAR E COMPARAR ANÁLISES */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#141923] dark:text-white">
                  Análises Salvas — Loto 85 (Armazenamento Próprio)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Salve diferentes estratégias e resultados de backtesting em histórico próprio,
                  totalmente separado dos jogos oficiais cadastrados em Meus Jogos.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  maxLength={120}
                  value={saveTitle}
                  onChange={(e) => setSaveTitle(e.target.value)}
                  placeholder={`Ex.: Loto 85 Conc. ${liveAnalysis.referenceDraw?.concurso ?? ''} (${activeConfig.recentTargetCount}+${activeConfig.overdueTargetCount})`}
                  className="sm:w-72 px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#141923] dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleSaveCurrentAnalysis}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#EA6A00] hover:bg-[#C95800] text-white text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Salvar Análise Loto 85</span>
                </button>
              </div>
            </div>

            {savedAnalyses.length === 0 ? (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <History className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Nenhuma análise Loto 85 salva ainda. Salve a seleção atual para consultar ou
                  comparar estratégias depois.
                </span>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  {savedAnalyses.map((item) => {
                    const isLoaded = loadedSnapshot?.id === item.id;
                    const postPerf = postPerformanceMap.get(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3 ${
                          isLoaded ? 'bg-teal-50/50 dark:bg-teal-950/20' : ''
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-sm font-bold text-[#141923] dark:text-white truncate">
                              {item.titulo}
                            </span>
                            {isLoaded && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                                <Check className="h-3 w-3" />
                                Em exibição
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {new Date(item.createdAt).toLocaleString('pt-BR')} · Ref. Conc.{' '}
                            {item.referenceConcurso ?? '—'} · {item.criteriaSummary}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            Eliminadas (15):{' '}
                            <span className="font-mono text-rose-700 dark:text-rose-300">
                              {item.eliminated15.map(formatNum).join(' ')}
                            </span>
                          </div>
                          {item.backtestSummary && (
                            <div className="text-[11px] font-medium text-[#0F766E] dark:text-teal-400 tabular-nums">
                              Backtest ({item.backtestSummary.testedCount} conc.):{' '}
                              {item.backtestSummary.hits20Count}x 20/20 (
                              {item.backtestSummary.coverage20Pct.toFixed(2)}%) · Média{' '}
                              {item.backtestSummary.avgHitsIn85.toFixed(2)} · Saldo{' '}
                              {formatCurrencyBRL(item.backtestSummary.netProfitAlt)}
                            </div>
                          )}
                          {postPerf && (
                            <div className="text-[11px] font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
                              Pós-análise ({postPerf.testedAfterCount}{' '}
                              {postPerf.testedAfterCount === 1 ? 'concurso' : 'concursos'}{' '}
                              depois): melhor {postPerf.bestHitIn85}/20
                              {postPerf.hits20Count > 0
                                ? ` (${postPerf.hits20Count}x 20/20!)`
                                : ''}{' '}
                              · média {postPerf.avgHitsIn85.toFixed(2)} nas 85 · conc.{' '}
                              {postPerf.latestAfterConcurso}: {postPerf.latestAfterHits85}/20
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleLoadSnapshot(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] transition-colors"
                          >
                            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Consultar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onCopyText(
                                item.selected85.map(formatNum).join(' '),
                                item.titulo
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#EA6A00] transition-colors"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>85 dez.</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (loadedSnapshot?.id === item.id) setLoadedSnapshot(null);
                              onDeleteAnalysis(item.id);
                            }}
                            aria-label={`Excluir análise ${item.titulo}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Comparar 2 Análises */}
                {savedAnalyses.length >= 2 && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex items-center gap-2 font-display text-sm font-bold text-[#141923] dark:text-white">
                        <GitCompare className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                        <span>Comparar Análises Salvas</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          aria-label="Primeira análise para comparar"
                          value={compareIdA}
                          onChange={(e) => setCompareIdA(e.target.value)}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#141923] dark:text-white"
                        >
                          {savedAnalyses.map((a) => (
                            <option key={a.id} value={a.id}>
                              A: {a.titulo}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Segunda análise para comparar"
                          value={compareIdB}
                          onChange={(e) => setCompareIdB(e.target.value)}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#141923] dark:text-white"
                        >
                          {savedAnalyses.map((a) => (
                            <option key={a.id} value={a.id}>
                              B: {a.titulo}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {comparison ? (
                      <div className="space-y-3 text-xs">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                          <div className="rounded-lg bg-white dark:bg-[#131924] p-3">
                            <div className="text-slate-500 dark:text-slate-400">
                              Similaridade nas 85
                            </div>
                            <div className="font-mono text-base font-extrabold text-[#0F766E] dark:text-teal-400 mt-0.5">
                              {comparison.report.commonSelected.length}/85 (
                              {comparison.report.similarityPct.toFixed(1)}%)
                            </div>
                          </div>
                          <div className="rounded-lg bg-white dark:bg-[#131924] p-3">
                            <div className="text-slate-500 dark:text-slate-400">
                              Exclusivas de A / B
                            </div>
                            <div className="font-mono text-base font-extrabold text-[#141923] dark:text-white mt-0.5">
                              {comparison.report.onlyInA.length} /{' '}
                              {comparison.report.onlyInB.length}
                            </div>
                          </div>
                          <div className="rounded-lg bg-white dark:bg-[#131924] p-3">
                            <div className="text-slate-500 dark:text-slate-400">
                              Eliminadas em comum
                            </div>
                            <div className="font-mono text-base font-extrabold text-rose-600 dark:text-rose-400 mt-0.5">
                              {comparison.report.commonEliminated.length} / 15
                            </div>
                          </div>
                          <div className="rounded-lg bg-white dark:bg-[#131924] p-3">
                            <div className="text-slate-500 dark:text-slate-400">
                              Backtest (A vs B)
                            </div>
                            <div className="font-mono text-xs font-bold text-[#141923] dark:text-white mt-1">
                              {comparison.a.backtestSummary
                                ? `${comparison.a.backtestSummary.hits20Count}x`
                                : '—'}{' '}
                              vs{' '}
                              {comparison.b.backtestSummary
                                ? `${comparison.b.backtestSummary.hits20Count}x`
                                : '—'}
                            </div>
                          </div>
                        </div>

                        {comparison.report.onlyInA.length > 0 && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="rounded-lg bg-white dark:bg-[#131924] p-3">
                              <div className="font-semibold text-[#141923] dark:text-white mb-1">
                                Só em A ({comparison.report.onlyInA.length}):
                              </div>
                              <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                                {comparison.report.onlyInA.map(formatNum).join(' ')}
                              </div>
                            </div>
                            <div className="rounded-lg bg-white dark:bg-[#131924] p-3">
                              <div className="font-semibold text-[#141923] dark:text-white mb-1">
                                Só em B ({comparison.report.onlyInB.length}):
                              </div>
                              <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                                {comparison.report.onlyInB.map(formatNum).join(' ')}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Escolha duas análises diferentes para comparar sobreposição e
                        desempenho.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
