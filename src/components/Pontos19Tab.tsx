import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  Dices,
  History,
  Loader2,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Unlock,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type {
  DrawRecord,
  FechamentoResult,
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
  TOTAL_NUMBERS,
  formatCurrencyBRL,
  formatGameList,
  formatNum,
} from '../utils/lotomania';
import type { BestNumberRankMode } from '../utils/pontos19';
import {
  BEST_NUMBER_RANK_MODES,
  buildDezenas19Plan,
  buildOptimized19Matrix,
  checkExact19Guarantee,
  computePool19Balance,
  estimateMatrix19Prob,
  evaluate19GamesOnHistory,
  maxPoolForExact19,
  pickTopDezenas,
  poolHitProbability,
  rankAllDezenas,
  simulateMatrixCoverage,
  sortRankedDezenas,
  theoreticalMinGamesFor19,
} from '../utils/pontos19';
import { NumberMatrix } from './NumberMatrix';

const QUICK_POOL_SIZES = [50, 51, 52, 55, 58, 60, 65, 70, 75] as const;
const QUICK_GAME_COUNTS = [1, 5, 11, 15, 20, 30, 50, 100] as const;
const BASE_GUIDE_ROWS = [50, 51, 52, 53, 54, 55, 56, 58, 60, 62, 65, 70, 75, 80, 85] as const;
const BASE_MATRIX_ROWS = [50, 51, 52, 55, 58, 60, 65, 70] as const;
const MATRIX_COLS = [1, 5, 11, 15, 20, 30, 50, 100] as const;

const MIN_POOL = 50;
const MAX_POOL = 85;
const MIN_GAMES = 1;
const MAX_GAMES = 100;

type GridHeatMetric = 'combinado' | 'freq' | 'atraso';
type BrushMode = 'escolher' | 'fixar';
type ListFilter = 'todas' | 'selecionadas' | 'fora';
type ReferenceView = 'guia' | 'grade';

function clampInt(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function formatPtDec(n: number, digits = 1): string {
  return n.toFixed(digits).replace('.', ',');
}

function formatOneIn(oneIn: number): string {
  if (!Number.isFinite(oneIn)) return '—';
  if (oneIn < 10) return `1 em ${oneIn.toFixed(1).replace('.', ',')}`;
  if (oneIn < 1000) return `1 em ${Math.round(oneIn).toLocaleString('pt-BR')}`;
  if (oneIn < 1_000_000) return `1 em ${Math.round(oneIn).toLocaleString('pt-BR')}`;
  return `1 em ${(oneIn / 1_000_000).toFixed(2).replace('.', ',')} mi`;
}

function formatCellPct(pct: number, guaranteed: boolean): string {
  if (guaranteed) return '100%';
  if (pct >= 99.5) return '99,5%';
  if (pct >= 10) return `${pct.toFixed(0)}%`;
  if (pct >= 1) return `${pct.toFixed(1).replace('.', ',')}%`;
  if (pct >= 0.1) return `${pct.toFixed(1).replace('.', ',')}%`;
  if (pct > 0) return '<0,1%';
  return '0%';
}

function parsePastedNumbers(raw: string): number[] {
  const matches = raw.match(/\d{1,3}/g);
  if (!matches) return [];
  const seen = new Set<number>();
  for (const token of matches) {
    const val = Number.parseInt(token, 10);
    if (val >= 0 && val <= 99) seen.add(val);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

interface Pontos19TabProps {
  volanteSelected: Set<number>;
  volanteFixed: Set<number>;
  fechamento: FechamentoResult | null;
  latestDraw?: DrawRecord | null;
  localDrawHistory: DrawRecord[];
  betPrice: number;
  onChangeBetPrice: (price: number) => void;
  onLoadInVolante: (nums: number[], label: string, meta?: VolanteLoadMeta) => void;
  onSaveGame: (titulo: string, nums: number[], origem: SavedGameOrigin) => void;
  onSaveManyGames: (
    games: { titulo: string; nums: number[]; origem: SavedGameOrigin; nota?: string }[]
  ) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
  onOpenTicketGuide: (items: TicketFillItem[], initialIndex?: number) => void;
}

export function Pontos19Tab({
  volanteSelected,
  volanteFixed,
  fechamento,
  latestDraw: appLatestDraw = null,
  localDrawHistory,
  betPrice,
  onChangeBetPrice,
  onLoadInVolante,
  onSaveGame,
  onSaveManyGames,
  onCopyText,
  onNotify,
  onOpenTicketGuide,
}: Pontos19TabProps) {
  const isOnline = useOnlineStatus();
  const gamesSectionRef = useRef<HTMLElement | null>(null);

  const [cachedInit] = useState<CachedOfficialHistory | null>(() =>
    readCachedOfficialHistory()
  );
  const [allOfficialDraws, setAllOfficialDraws] = useState<HistoricalDraw[]>(
    () => cachedInit?.draws ?? []
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Analysis window & core (dezenas x jogos) configuration
  const [windowSize, setWindowSize] = useState<AnalysisWindow>(30);
  const [poolSize, setPoolSize] = useState<number>(55);
  const [poolInput, setPoolInput] = useState<string>('55');
  const [gameCount, setGameCount] = useState<number>(11);
  const [gameInput, setGameInput] = useState<string>('11');
  const [conditionHits, setConditionHits] = useState<19 | 20>(20);
  const [referenceView, setReferenceView] = useState<ReferenceView>('guia');
  const [autoSyncGames, setAutoSyncGames] = useState<boolean>(false);
  const [priceText, setPriceText] = useState<string>(() =>
    betPrice.toFixed(2).replace('.', ',')
  );

  // Best-number chooser ("mostrador") state
  const [rankMode, setRankMode] = useState<BestNumberRankMode>('combinado');
  const [isAutoPool, setIsAutoPool] = useState<boolean>(true);
  const [manualPool, setManualPool] = useState<number[]>([]);
  const [fixedSet, setFixedSet] = useState<Set<number>>(() => new Set());
  const [brushMode, setBrushMode] = useState<BrushMode>('escolher');
  const [heatMetric, setHeatMetric] = useState<GridHeatMetric>('combinado');
  const [showLatestDraw, setShowLatestDraw] = useState<boolean>(false);
  const [listFilter, setListFilter] = useState<ListFilter>('todas');
  const [searchText, setSearchText] = useState<string>('');
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);
  const [showPasteBox, setShowPasteBox] = useState<boolean>(false);
  const [pasteText, setPasteText] = useState<string>('');

  // Generation variation & display state
  const [variationSeed, setVariationSeed] = useState<number>(0);
  const [expandedGameIds, setExpandedGameIds] = useState<Set<string>>(() => new Set());
  const [showAllGames, setShowAllGames] = useState<boolean>(false);

  useEffect(() => {
    setPriceText(betPrice.toFixed(2).replace('.', ','));
  }, [betPrice]);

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
              `Base atualizada: ${draws.length.toLocaleString('pt-BR')} concursos (último: ${nextLatest.concurso}${nextLatest.data ? ` em ${nextLatest.data}` : ''}).`,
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

  useEffect(() => {
    if (!isOnline || didAutoRefreshRef.current) return;
    if (allOfficialDraws.length === 0 || isCachedHistoryStale(cachedInit)) {
      didAutoRefreshRef.current = true;
      void fetchHistory(false);
    }
  }, [allOfficialDraws.length, cachedInit, isOnline, fetchHistory]);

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

  const latestDraw = effectiveAllDraws.length > 0 ? effectiveAllDraws[0] : null;
  const latestDrawSet = useMemo(
    () => new Set<number>(latestDraw ? latestDraw.dezenas : []),
    [latestDraw]
  );

  // Ranked numbers (0..99)
  const rankedByNum = useMemo(
    () => rankAllDezenas(analysis, effectiveAllDraws),
    [analysis, effectiveAllDraws]
  );

  const rankedSorted = useMemo(
    () => sortRankedDezenas(rankedByNum, rankMode),
    [rankedByNum, rankMode]
  );

  const rankPositionByNum = useMemo(() => {
    const pos = new Uint8Array(TOTAL_NUMBERS);
    rankedSorted.forEach((item, idx) => {
      pos[item.num] = idx + 1;
    });
    return pos;
  }, [rankedSorted]);

  // Active chosen pool (`v` numbers)
  const activePool = useMemo(() => {
    if (isAutoPool) {
      return pickTopDezenas(rankedByNum, poolSize, rankMode, fixedSet);
    }
    return manualPool;
  }, [isAutoPool, rankedByNum, poolSize, rankMode, fixedSet, manualPool]);

  const activePoolSet = useMemo(() => new Set<number>(activePool), [activePool]);

  const activeFixedSet = useMemo(() => {
    const next = new Set<number>();
    fixedSet.forEach((n) => {
      if (activePoolSet.has(n)) next.add(n);
    });
    return next;
  }, [fixedSet, activePoolSet]);

  const isPoolReady = activePool.length >= BET_SIZE;
  const effectiveV = isPoolReady ? activePool.length : poolSize;

  const balance = useMemo(() => computePool19Balance(activePool), [activePool]);

  const latestHitsInPool = useMemo(() => {
    if (!latestDraw) return null;
    let count = 0;
    for (const n of latestDraw.dezenas) {
      if (activePoolSet.has(n)) count++;
    }
    return count;
  }, [latestDraw, activePoolSet]);

  // Exact combinatorics, dynamic plan & theoretical bounds
  const activePlan = useMemo(
    () => buildDezenas19Plan(effectiveV, conditionHits, activeFixedSet.size),
    [effectiveV, conditionHits, activeFixedSet.size]
  );

  const exactPoolLimits = useMemo(
    () => maxPoolForExact19(conditionHits),
    [conditionHits]
  );

  const exactCheck = useMemo(
    () => checkExact19Guarantee(effectiveV, gameCount, activeFixedSet.size, conditionHits),
    [effectiveV, gameCount, activeFixedSet.size, conditionHits]
  );

  const poolOddsList = useMemo(
    () => [
      { label: '20/20', hits: 20, odds: poolHitProbability(effectiveV, 20) },
      { label: '19+', hits: 19, odds: poolHitProbability(effectiveV, 19) },
      { label: '18+', hits: 18, odds: poolHitProbability(effectiveV, 18) },
      { label: '17+', hits: 17, odds: poolHitProbability(effectiveV, 17) },
      { label: '16+', hits: 16, odds: poolHitProbability(effectiveV, 16) },
      { label: '15+', hits: 15, odds: poolHitProbability(effectiveV, 15) },
    ],
    [effectiveV]
  );

  const guideRows = useMemo(() => {
    const set = new Set<number>(BASE_GUIDE_ROWS);
    set.add(effectiveV);
    return Array.from(set).sort((a, b) => a - b);
  }, [effectiveV]);

  const matrixRows = useMemo(() => {
    const set = new Set<number>(BASE_MATRIX_ROWS);
    set.add(effectiveV);
    return Array.from(set).sort((a, b) => a - b);
  }, [effectiveV]);

  // Quick helper to know if current (v, conditionHits) supports an exact <= MAX_GAMES disjoint guarantee
  const exactGuaranteeButtonGames =
    activePlan.exact100Games !== null && activePlan.exact100Games <= MAX_GAMES
      ? activePlan.exact100Games
      : null;

  function suggestedGamesForPool(v: number, cond: 19 | 20, fixedCount: number): number {
    const plan = buildDezenas19Plan(v, cond, fixedCount);
    if (plan.exact100Games !== null && plan.exact100Games <= MAX_GAMES) {
      return plan.exact100Games;
    }
    if (plan.gamesFor80 <= MAX_GAMES) return plan.gamesFor80;
    if (plan.gamesFor50 <= MAX_GAMES) return plan.gamesFor50;
    return MAX_GAMES;
  }

  // Optimized game matrix (variationSeed re-shuffles order cleanly on user request)
  const matrix = useMemo(() => {
    if (!isPoolReady) {
      return { excludedIndexSets: [] as number[][], sortedPool: activePool, validFixed: [] as number[] };
    }
    // Reference variationSeed inside useMemo body so clicking "Gerar nova variação" creates a fresh spread
    const randomize = variationSeed > 0;
    return buildOptimized19Matrix(activePool, activeFixedSet, gameCount, randomize);
  }, [isPoolReady, activePool, activeFixedSet, gameCount, variationSeed]);

  // Fast 2,500-draw conditional coverage simulation on the ACTUAL generated matrix
  const coverage = useMemo(
    () =>
      simulateMatrixCoverage(
        matrix.sortedPool.length,
        matrix.validFixed.length,
        matrix.excludedIndexSets,
        conditionHits,
        2500
      ),
    [matrix, conditionHits]
  );

  // Real historical backtest on `activeDraws` (up to 3,007 real Caixa contests)
  const backtest = useMemo(
    () =>
      evaluate19GamesOnHistory(
        matrix.sortedPool,
        matrix.excludedIndexSets,
        activeDraws
      ),
    [matrix, activeDraws]
  );

  // Control handlers
  function applyPoolSize(raw: number) {
    const next = clampInt(raw, MIN_POOL, MAX_POOL, 55);
    setPoolSize(next);
    setPoolInput(String(next));
    if (!isAutoPool) {
      if (manualPool.length === 0) {
        setIsAutoPool(true);
      } else if (manualPool.length > next) {
        // Keep fixed first, then highest-ranked in active mode
        const kept = new Set<number>();
        manualPool.forEach((n) => {
          if (fixedSet.has(n) && kept.size < next) kept.add(n);
        });
        for (const r of rankedSorted) {
          if (kept.size >= next) break;
          if (activePoolSet.has(r.num)) kept.add(r.num);
        }
        setManualPool(Array.from(kept).sort((a, b) => a - b));
      } else if (manualPool.length < next) {
        // Top up using current rank mode so the user gets immediate full analysis
        const topped = new Set(manualPool);
        for (const r of rankedSorted) {
          if (topped.size >= next) break;
          topped.add(r.num);
        }
        setManualPool(Array.from(topped).sort((a, b) => a - b));
      }
    }
    if (next === BET_SIZE) {
      setGameCount(1);
      setGameInput('1');
      setShowAllGames(false);
    } else if (autoSyncGames) {
      const nextGames = suggestedGamesForPool(next, conditionHits, activeFixedSet.size);
      setGameCount(nextGames);
      setGameInput(String(nextGames));
      setShowAllGames(false);
    }
    setVariationSeed(0);
  }

  function applyGameCount(raw: number) {
    const next = effectiveV === BET_SIZE ? 1 : clampInt(raw, MIN_GAMES, MAX_GAMES, 11);
    setGameCount(next);
    setGameInput(String(next));
    setVariationSeed(0);
    setShowAllGames(false);
  }

  function handleSelectMatrixCell(v: number, b: number) {
    const clampedV = clampInt(v, MIN_POOL, MAX_POOL, 55);
    const clampedB = clampedV === BET_SIZE ? 1 : clampInt(b, MIN_GAMES, MAX_GAMES, 11);
    setPoolSize(clampedV);
    setPoolInput(String(clampedV));
    if (!isAutoPool) {
      if (manualPool.length === 0) {
        setIsAutoPool(true);
      } else if (manualPool.length > clampedV) {
        const kept = new Set<number>();
        manualPool.forEach((n) => {
          if (fixedSet.has(n) && kept.size < clampedV) kept.add(n);
        });
        for (const r of rankedSorted) {
          if (kept.size >= clampedV) break;
          if (activePoolSet.has(r.num)) kept.add(r.num);
        }
        setManualPool(Array.from(kept).sort((a, b2) => a - b2));
      } else if (manualPool.length < clampedV) {
        const topped = new Set(manualPool);
        for (const r of rankedSorted) {
          if (topped.size >= clampedV) break;
          topped.add(r.num);
        }
        setManualPool(Array.from(topped).sort((a, b2) => a - b2));
      }
    }
    setGameCount(clampedB);
    setGameInput(String(clampedB));
    setVariationSeed(0);
    setShowAllGames(false);
    onNotify(
      `Configuração ajustada para ${clampedV} dezenas × ${clampedB} ${
        clampedB === 1 ? 'jogo' : 'jogos'
      }.`,
      'info'
    );
  }

  function handleSelectRankMode(mode: BestNumberRankMode) {
    setRankMode(mode);
    setIsAutoPool(true);
    setVariationSeed(0);
  }

  function handleTogglePoolNumber(n: number) {
    const nextSet = new Set(activePool);
    if (nextSet.has(n)) {
      if (fixedSet.has(n)) {
        const nextFix = new Set(fixedSet);
        nextFix.delete(n);
        setFixedSet(nextFix);
      }
      nextSet.delete(n);
    } else {
      if (nextSet.size >= MAX_POOL) {
        onNotify(`Limite máximo de ${MAX_POOL} dezenas nesta análise.`, 'warning');
        return;
      }
      nextSet.add(n);
    }
    const sorted = Array.from(nextSet).sort((a, b) => a - b);
    setIsAutoPool(false);
    setManualPool(sorted);
    if (sorted.length >= MIN_POOL && sorted.length <= MAX_POOL) {
      setPoolSize(sorted.length);
      setPoolInput(String(sorted.length));
    }
    setVariationSeed(0);
  }

  function handleToggleFixed(n: number) {
    if (fixedSet.has(n)) {
      setFixedSet((prev) => {
        const next = new Set(prev);
        next.delete(n);
        return next;
      });
      setVariationSeed(0);
      return;
    }

    const maxFixedAllowed = Math.min(BET_SIZE - 1, Math.max(0, effectiveV - (effectiveV - BET_SIZE) - 1));
    if (activeFixedSet.size >= maxFixedAllowed) {
      onNotify(
        `Limite de ${maxFixedAllowed} dezenas fixas para manter combinações distintas.`,
        'warning'
      );
      return;
    }

    const nextFixed = new Set(fixedSet);
    nextFixed.add(n);
    setFixedSet(nextFixed);

    if (!isAutoPool && !activePoolSet.has(n)) {
      const nextPool = new Set(activePool);
      if (nextPool.size >= poolSize) {
        // Swap out the lowest-ranked non-fixed number
        for (let i = rankedSorted.length - 1; i >= 0; i--) {
          const cand = rankedSorted[i].num;
          if (nextPool.has(cand) && !nextFixed.has(cand)) {
            nextPool.delete(cand);
            break;
          }
        }
      }
      nextPool.add(n);
      setManualPool(Array.from(nextPool).sort((a, b) => a - b));
    }
    setVariationSeed(0);
  }

  function handleGridCellClick(n: number) {
    setInspectedNum(n);
    if (brushMode === 'fixar') {
      handleToggleFixed(n);
    } else {
      handleTogglePoolNumber(n);
    }
  }

  function handleCompleteTop() {
    const current = new Set(activePool);
    const target = clampInt(poolSize, MIN_POOL, MAX_POOL, 55);
    for (const r of rankedSorted) {
      if (current.size >= target) break;
      current.add(r.num);
    }
    const sorted = Array.from(current).sort((a, b) => a - b);
    setIsAutoPool(false);
    setManualPool(sorted);
    setVariationSeed(0);
    onNotify(`Completado até ${sorted.length} dezenas com as melhores do ranking atual.`, 'success');
  }

  function handleImportFromVolante() {
    if (volanteSelected.size === 0) {
      onNotify('O volante está vazio.', 'warning');
      return;
    }
    const rawSorted = Array.from(volanteSelected).sort((a, b) => a - b);
    const wasTrimmed = rawSorted.length > MAX_POOL;
    const next = new Set(wasTrimmed ? rawSorted.slice(0, MAX_POOL) : rawSorted);
    const target = clampInt(Math.max(poolSize, next.size), MIN_POOL, MAX_POOL, 55);
    const addedCount = Math.max(0, target - next.size);
    for (const r of rankedSorted) {
      if (next.size >= target) break;
      next.add(r.num);
    }
    const sorted = Array.from(next).sort((a, b) => a - b);
    setIsAutoPool(false);
    setManualPool(sorted);
    setPoolSize(sorted.length);
    setPoolInput(String(sorted.length));
    if (volanteFixed.size > 0) {
      setFixedSet(new Set(Array.from(volanteFixed).filter((x) => next.has(x))));
    }
    setVariationSeed(0);
    if (wasTrimmed) {
      onNotify(
        `Volante tinha ${rawSorted.length} dezenas; importadas as primeiras ${sorted.length} (limite desta página).`,
        'warning'
      );
    } else if (addedCount > 0) {
      onNotify(
        `Volante importado (${rawSorted.length} nº) e completado até ${sorted.length} dezenas.`,
        'success'
      );
    } else {
      onNotify(`${sorted.length} dezenas do volante importadas.`, 'success');
    }
  }

  function handleImportFromFechamento() {
    if (!fechamento) return;
    const nums = [...fechamento.dezenasEscolhidas].sort((a, b) => a - b);
    const clamped = clampInt(nums.length, MIN_POOL, MAX_POOL, 55);
    setIsAutoPool(false);
    setManualPool(nums.slice(0, clamped));
    setPoolSize(clamped);
    setPoolInput(String(clamped));
    setVariationSeed(0);
    onNotify(`${clamped} dezenas do fechamento atual importadas.`, 'success');
  }

  function handleApplyPaste() {
    const parsed = parsePastedNumbers(pasteText);
    if (parsed.length === 0) {
      onNotify('Nenhuma dezena válida (00–99) encontrada no texto.', 'warning');
      return;
    }
    const trimmed = parsed.slice(0, MAX_POOL);
    setIsAutoPool(false);
    setManualPool(trimmed);
    if (trimmed.length >= MIN_POOL) {
      setPoolSize(trimmed.length);
      setPoolInput(String(trimmed.length));
    }
    setPasteText('');
    setShowPasteBox(false);
    setVariationSeed(0);
    onNotify(
      `${trimmed.length} dezenas coladas.${
        trimmed.length < MIN_POOL
          ? ` Clique em "Completar até ${poolSize}" para gerar os jogos.`
          : ''
      }`,
      'success'
    );
  }

  function handleClearPool() {
    setIsAutoPool(false);
    if (fixedSet.size > 0) {
      setManualPool(Array.from(fixedSet).sort((a, b) => a - b));
      onNotify(`Seleção limpa (${fixedSet.size} fixa(s) mantida(s)).`, 'info');
    } else {
      setManualPool([]);
      onNotify('Seleção limpa. Escolha suas dezenas ou toque em um critério automático.', 'info');
    }
  }

  function handleGenerateVariation(scrollToGames = false) {
    if (!isPoolReady) {
      onNotify(
        `Selecione pelo menos ${MIN_POOL} dezenas (atual: ${activePool.length}).`,
        'warning'
      );
      return;
    }
    setVariationSeed((s) => s + 1);
    onNotify(
      `Nova distribuição gerada: ${effectiveV} dezenas em ${gameCount} jogos.`,
      'success'
    );
    if (scrollToGames) {
      window.setTimeout(() => {
        gamesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }

  function handleSaveAll() {
    if (backtest.games.length === 0) return;
    const tag = `19 pts (${effectiveV}×${backtest.games.length})`;
    onSaveManyGames(
      backtest.games.map((g) => ({
        titulo: `${tag} — ${g.titulo}`,
        nums: g.nums,
        origem: 'fechamento',
        nota: `Fora: ${g.excludedFromPool.map(formatNum).join(' ')}`,
      }))
    );
  }

  function handleCopyAll() {
    if (backtest.games.length === 0) return;
    const header = `SISTEMA LOTOMANIA — 19 PONTOS (${effectiveV} dezenas × ${backtest.games.length} jogos)\nDezenas base: ${formatGameList(
      activePool
    )}\n\n`;
    const body = backtest.games
      .map((g) => `${g.titulo}: ${formatGameList(g.nums)}`)
      .join('\n');
    onCopyText(
      header + body,
      `${backtest.games.length} jogos (${effectiveV} dezenas) copiados.`
    );
  }

  function handleOpenGuide(initialIndex = 0) {
    if (backtest.games.length === 0) return;
    const items: TicketFillItem[] = backtest.games.map((g) => ({
      id: g.id,
      titulo: `19 pts (${effectiveV}×${backtest.games.length}) — ${g.titulo}`,
      subtitulo: `Fora do grupo: ${g.excludedFromPool.map(formatNum).join(' ')}`,
      nums: g.nums,
    }));
    onOpenTicketGuide(items, initialIndex);
  }

  function handlePriceBlur() {
    const normalized = priceText.replace(',', '.').trim();
    const parsed = Number.parseFloat(normalized);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1000) {
      const rounded = Math.round(parsed * 100) / 100;
      onChangeBetPrice(rounded);
      setPriceText(rounded.toFixed(2).replace('.', ','));
    } else {
      setPriceText(betPrice.toFixed(2).replace('.', ','));
    }
  }

  function toggleExpandGame(id: string) {
    setExpandedGameIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Filter ranking table list
  const filteredRanking = useMemo(() => {
    const q = searchText.trim();
    return rankedSorted.filter((item) => {
      if (listFilter === 'selecionadas' && !activePoolSet.has(item.num)) return false;
      if (listFilter === 'fora' && activePoolSet.has(item.num)) return false;
      if (q) {
        const formatted = formatNum(item.num);
        if (!formatted.includes(q) && String(item.num) !== q) return false;
      }
      return true;
    });
  }, [rankedSorted, listFilter, activePoolSet, searchText]);

  const activeModeMeta =
    BEST_NUMBER_RANK_MODES.find((m) => m.id === rankMode) ?? BEST_NUMBER_RANK_MODES[0];

  const inspectedItem = inspectedNum !== null ? rankedByNum[inspectedNum] : null;
  const totalCost = backtest.games.length > 0 ? backtest.games.length * betPrice : gameCount * betPrice;
  const visibleGames = showAllGames ? backtest.games : backtest.games.slice(0, 12);

  // Subtle heatmap background for UNSELECTED numbers so the user sees hot/overdue candidates directly in the grid
  function getUnselectedTone(n: number): string {
    const item = rankedByNum[n];
    if (showLatestDraw && latestDrawSet.has(n)) {
      return 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 border-[#4ADE80] hover:bg-[#BBF7D0] dark:hover:bg-emerald-900/60';
    }
    if (heatMetric === 'combinado') {
      if (item.combinedScore >= 70)
        return 'bg-[#FFF4EB] dark:bg-orange-950/35 text-[#9A3412] dark:text-orange-300 border-[#FED7AA] dark:border-orange-800/70 hover:border-[#EA6A00]';
      if (item.combinedScore <= 30)
        return 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1E40AF] dark:text-blue-300 border-[#BFDBFE] dark:border-blue-800/70 hover:border-[#60A5FA]';
      return 'bg-white dark:bg-[#131924] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500';
    }
    if (heatMetric === 'freq') {
      const span = Math.max(1, analysis.maxFreq - analysis.minFreq);
      const t = (item.stat.freq - analysis.minFreq) / span;
      if (t >= 0.72)
        return 'bg-[#FFF4EB] dark:bg-orange-950/35 text-[#9A3412] dark:text-orange-300 border-[#FED7AA] dark:border-orange-800/70 hover:border-[#EA6A00]';
      if (t <= 0.25)
        return 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1E40AF] dark:text-blue-300 border-[#BFDBFE] dark:border-blue-800/70 hover:border-[#60A5FA]';
      return 'bg-white dark:bg-[#131924] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500';
    }
    // atraso
    const maxD = Math.max(1, analysis.maxAtrasoAtual);
    const t = item.stat.atraso / maxD;
    if (t >= 0.65)
      return 'bg-[#FEF3C7] dark:bg-amber-900/45 text-[#92400E] dark:text-amber-300 border-[#FCD34D] dark:border-amber-700/70 hover:border-[#D97706]';
    return 'bg-white dark:bg-[#131924] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500';
  }

  function getCellSublabel(n: number): string {
    const item = rankedByNum[n];
    if (heatMetric === 'freq') return `${item.stat.freq}×`;
    if (heatMetric === 'atraso') return `${item.stat.atraso}a`;
    return `${item.combinedScore}`;
  }

  const coverageBars = [
    { label: '20 pts', value: coverage.rate20, guaranteed: false },
    {
      label: '19+ pts',
      value: coverage.rate19Plus,
      guaranteed: coverage.exact19Guaranteed,
      highlight: true,
    },
    {
      label: '18+ pts',
      value: coverage.rate18Plus,
      guaranteed: coverage.exact19Guaranteed,
    },
    {
      label: '17+ pts',
      value: coverage.rate17Plus,
      guaranteed: coverage.exact19Guaranteed,
    },
    {
      label: '16+ pts',
      value: coverage.rate16Plus,
      guaranteed: coverage.exact19Guaranteed,
    },
    {
      label: '15+ pts',
      value: coverage.rate15Plus,
      guaranteed: coverage.exact19Guaranteed,
    },
  ];

  return (
    <div className="space-y-6">
      {/* SECTION 1: HEADER + DEZENAS x JOGOS CONFIGURATOR + KPI + MATRIX */}
      <section
        aria-labelledby="pontos19-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h1
              id="pontos19-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              19 pontos
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Analise <strong className="text-[#141923] dark:text-slate-100">total de dezenas × total de jogos</strong> para buscar 19 acertos e escolha as melhores dezenas na base real da Caixa
              {effectiveAllDraws.length > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  {analysis.drawCount.toLocaleString('pt-BR')} de{' '}
                  {effectiveAllDraws.length.toLocaleString('pt-BR')} concursos
                </>
              )}
              .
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
            ) : !isOnline ? (
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {allOfficialDraws.length > 0 ? 'Atualizar base' : 'Carregar histórico'}
          </button>
        </div>

        {loadError && effectiveAllDraws.length === 0 && (
          <div className="py-3 px-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg text-xs text-amber-900 dark:text-amber-200">
            {loadError} Você ainda pode analisar probabilidades matemáticas e montar seus jogos normalmente.
          </div>
        )}

        {/* Historical window selector */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Base de análise:</span>
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {ANALYSIS_WINDOWS.map((w) => {
                const active = windowSize === w.value;
                return (
                  <button
                    key={String(w.value)}
                    type="button"
                    onClick={() => setWindowSize(w.value)}
                    className={`px-2.5 py-1 text-xs font-mono font-semibold tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    {w.label}
                  </button>
                );
              })}
            </div>
          </div>

          {analysis.lastConcurso !== null && (
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              Conc. {analysis.firstConcurso}–{analysis.lastConcurso} ({analysis.lastDate})
            </span>
          )}
        </div>

        {/* DEZENAS x JOGOS CONTROLS */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-4 border-t border-slate-200 dark:border-slate-800">
          {/* Total de dezenas */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="p19-pool-input"
                className="text-xs font-semibold text-[#141923] dark:text-slate-100"
              >
                Total de dezenas ({MIN_POOL}–{MAX_POOL})
              </label>
              <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
                <button
                  type="button"
                  onClick={() => applyPoolSize(poolSize - 1)}
                  disabled={poolSize <= MIN_POOL}
                  aria-label="Diminuir dezenas"
                  className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <input
                  id="p19-pool-input"
                  type="number"
                  inputMode="numeric"
                  min={MIN_POOL}
                  max={MAX_POOL}
                  value={poolInput}
                  onChange={(e) => {
                    setPoolInput(e.target.value);
                    const n = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(n) && n >= MIN_POOL && n <= MAX_POOL) {
                      applyPoolSize(n);
                    }
                  }}
                  onBlur={() => applyPoolSize(Number.parseInt(poolInput, 10))}
                  className="w-12 py-1 text-center text-sm font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => applyPoolSize(poolSize + 1)}
                  disabled={poolSize >= MAX_POOL}
                  aria-label="Aumentar dezenas"
                  className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_POOL_SIZES.map((sz) => {
                const active = poolSize === sz;
                const quickPlan = buildDezenas19Plan(sz, conditionHits, 0);
                const exactTag =
                  quickPlan.exact100Games !== null ? `${quickPlan.exact100Games}j` : null;
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => applyPoolSize(sz)}
                    title={
                      exactTag
                        ? `${sz} dezenas: ${quickPlan.exact100Games} ${
                            quickPlan.exact100Games === 1 ? 'jogo garante' : 'jogos garantem'
                          } 100% ≥ 19 pts (${conditionHits}/20 no grupo)`
                        : `${sz} dezenas: 50% com ${quickPlan.gamesFor50.toLocaleString('pt-BR')} jogos`
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold tabular-nums border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#EA6A00] text-white border-[#EA6A00]'
                        : 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                    }`}
                  >
                    {sz} nº
                    {exactTag && (
                      <span
                        className={`ml-1 text-[10px] ${
                          active ? 'text-orange-100' : 'text-[#15803D] dark:text-emerald-400'
                        }`}
                      >
                        {exactTag}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              <strong className="text-[#141923] dark:text-slate-100 font-mono tabular-nums">50 dezenas</strong> por
              jogo (Lotomania) · deixa{' '}
              <strong className="text-[#141923] dark:text-slate-100 font-mono tabular-nums">
                {activePlan.excludedPerGame}
              </strong>{' '}
              fora por cartela · etiqueta verde = jogos p/ 100% (19+ pts).
            </p>
          </div>

          {/* Total de jogos */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="p19-games-input"
                className="text-xs font-semibold text-[#141923] dark:text-slate-100"
              >
                Total de jogos ({MIN_GAMES}–{MAX_GAMES})
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const nextAuto = !autoSyncGames;
                    setAutoSyncGames(nextAuto);
                    if (nextAuto) {
                      applyGameCount(
                        suggestedGamesForPool(effectiveV, conditionHits, activeFixedSet.size)
                      );
                    }
                  }}
                  aria-pressed={autoSyncGames}
                  title="Ajusta automaticamente a quantidade de jogos ao trocar o total de dezenas"
                  className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    autoSyncGames
                      ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] border-[#141923] dark:border-slate-100'
                      : 'bg-white dark:bg-[#131924] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Auto-ajustar
                </button>
                <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
                  <button
                    type="button"
                    onClick={() => applyGameCount(gameCount - 1)}
                    disabled={gameCount <= MIN_GAMES || effectiveV === BET_SIZE}
                    aria-label="Diminuir jogos"
                    className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <input
                    id="p19-games-input"
                    type="number"
                    inputMode="numeric"
                    min={MIN_GAMES}
                    max={MAX_GAMES}
                    disabled={effectiveV === BET_SIZE}
                    value={effectiveV === BET_SIZE ? '1' : gameInput}
                    onChange={(e) => {
                      setGameInput(e.target.value);
                      const n = Number.parseInt(e.target.value, 10);
                      if (Number.isFinite(n) && n >= MIN_GAMES && n <= MAX_GAMES) {
                        applyGameCount(n);
                      }
                    }}
                    onBlur={() => applyGameCount(Number.parseInt(gameInput, 10))}
                    className="w-12 py-1 text-center text-sm font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                  />
                  <button
                    type="button"
                    onClick={() => applyGameCount(gameCount + 1)}
                    disabled={gameCount >= MAX_GAMES || effectiveV === BET_SIZE}
                    aria-label="Aumentar jogos"
                    className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_GAME_COUNTS.map((cnt) => {
                const disabled = effectiveV === BET_SIZE && cnt > 1;
                const active = (effectiveV === BET_SIZE ? 1 : gameCount) === cnt;
                return (
                  <button
                    key={cnt}
                    type="button"
                    disabled={disabled}
                    onClick={() => applyGameCount(cnt)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold tabular-nums border transition-colors whitespace-nowrap shrink-0 disabled:opacity-35 ${
                      active
                        ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] border-[#141923] dark:border-slate-100'
                        : 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                    }`}
                  >
                    {cnt} {cnt === 1 ? 'jogo' : 'jogos'}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                {exactGuaranteeButtonGames !== null && gameCount !== exactGuaranteeButtonGames ? (
                  <button
                    type="button"
                    onClick={() => applyGameCount(exactGuaranteeButtonGames)}
                    className="text-[#15803D] dark:text-emerald-400 font-semibold hover:underline underline-offset-2"
                  >
                    Usar {exactGuaranteeButtonGames}{' '}
                    {exactGuaranteeButtonGames === 1 ? 'jogo' : 'jogos'} (garante 100% 19+ pts)
                  </button>
                ) : exactCheck.guaranteed ? (
                  <span className="text-[#15803D] dark:text-emerald-400 font-semibold">
                    Garantia matemática ativa para ≥ 19 pts
                  </span>
                ) : activePlan.exact100GamesNoFixed !== null && activeFixedSet.size > 0 ? (
                  <span className="text-[#B45309] dark:text-amber-400 font-medium">
                    Sem fixas (ou até {activePlan.maxFixedForExact}):{' '}
                    {activePlan.exact100GamesNoFixed} jogos garantem 100%
                  </span>
                ) : (
                  <span>Matriz otimizada de mínima sobreposição</span>
                )}
              </span>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Valor aposta: R$</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={priceText}
                  onChange={(e) => setPriceText(e.target.value)}
                  onBlur={handlePriceBlur}
                  className="w-14 px-1.5 py-0.5 text-right font-mono tabular-nums text-xs text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-[#131924] focus:outline-none focus:border-[#EA6A00]"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Condition switch + primary CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Condição de acerto:</span>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setConditionHits(20);
                  if (autoSyncGames) {
                    applyGameCount(suggestedGamesForPool(effectiveV, 20, activeFixedSet.size));
                  }
                }}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  conditionHits === 20
                    ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                }`}
              >
                20/20 no grupo
              </button>
              <button
                type="button"
                onClick={() => {
                  setConditionHits(19);
                  if (autoSyncGames) {
                    applyGameCount(suggestedGamesForPool(effectiveV, 19, activeFixedSet.size));
                  }
                }}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  conditionHits === 19
                    ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                }`}
              >
                19/20 no grupo
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleGenerateVariation(true)}
            disabled={!isPoolReady}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Dices className="h-4 w-4" aria-hidden="true" />
            Gerar {effectiveV === BET_SIZE ? 1 : gameCount}{' '}
            {(effectiveV === BET_SIZE ? 1 : gameCount) === 1 ? 'jogo' : 'jogos'} p/ 19 pts
          </button>
        </div>

        {/* DIRECT LIVE CALCULATOR: QUANTAS DEZENAS POR JOGO + QUANTOS JOGOS P/ 19 PTS */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-xs sm:text-sm text-[#141923] dark:text-slate-100 tabular-nums">
              <strong>
                Quantos jogos p/ 19 pontos com {effectiveV} dezenas
              </strong>
              <span className="text-slate-500 dark:text-slate-400">
                {' '}
                · <strong className="font-mono text-[#141923] dark:text-slate-100">50</strong> dezenas/jogo
                {activeFixedSet.size > 0
                  ? ` (${activeFixedSet.size} fixas + ${BET_SIZE - activeFixedSet.size} var.)`
                  : ''}{' '}
                · <strong className="font-mono text-[#141923] dark:text-slate-100">{activePlan.excludedPerGame}</strong>{' '}
                fora/jogo · pode perder até{' '}
                <strong className="font-mono text-[#141923] dark:text-slate-100">{activePlan.maxMissedAllowed}</strong>{' '}
                {activePlan.maxMissedAllowed === 1 ? 'sorteada' : 'sorteadas'}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              100% exato ({conditionHits}/20): 1 jogo até {exactPoolLimits.oneGame} nº ·{' '}
              {exactPoolLimits.multiGameCount} jogos até {exactPoolLimits.multiGame} nº
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 dark:border-slate-800">
            {(
              [
                { label: '50% de 19+ pts', games: activePlan.gamesFor50, kind: 'prob' as const },
                { label: '80% de 19+ pts', games: activePlan.gamesFor80, kind: 'prob' as const },
                { label: '90% de 19+ pts', games: activePlan.gamesFor90, kind: 'prob' as const },
              ] as const
            ).map((goal, idx) => {
              const canApply = Number.isFinite(goal.games) && goal.games >= 1;
              const isCapped = goal.games > MAX_GAMES;
              const targetGames = isCapped ? MAX_GAMES : goal.games;
              const isSelected =
                canApply && (effectiveV === BET_SIZE ? 1 : gameCount) === targetGames;
              const cellBorders =
                idx === 0
                  ? 'border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800 pr-3'
                  : idx === 1
                    ? 'border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 pl-3 lg:px-3'
                    : 'border-r border-slate-200 dark:border-slate-800 pr-3 lg:px-3';

              return (
                <div
                  key={goal.label}
                  className={`py-2.5 flex flex-col justify-between gap-1 ${cellBorders} ${
                    isSelected ? 'bg-[#FFF4EB]/60 dark:bg-orange-950/30 -mx-0 px-2 lg:px-3' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{goal.label}</span>
                    {canApply && !isSelected && (
                      <button
                        type="button"
                        onClick={() => applyGameCount(targetGames)}
                        title={
                          isCapped
                            ? `Cálculo indica ${goal.games.toLocaleString('pt-BR')} jogos. Clique para aplicar o limite de ${MAX_GAMES} jogos.`
                            : `Aplicar ${goal.games} jogos`
                        }
                        className="text-[11px] font-semibold text-[#B04A00] dark:text-orange-300 hover:underline whitespace-nowrap"
                      >
                        Usar{isCapped ? ` (${MAX_GAMES})` : ''}
                      </button>
                    )}
                    {isSelected && (
                      <span className="text-[10.5px] font-semibold text-[#EA6A00] dark:text-orange-400 whitespace-nowrap">
                        Ativo
                      </span>
                    )}
                  </div>
                  <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                    {Number.isFinite(goal.games)
                      ? goal.games.toLocaleString('pt-BR')
                      : '—'}{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      {goal.games === 1 ? 'jogo' : 'jogos'}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {Number.isFinite(goal.games)
                      ? formatCurrencyBRL(goal.games * betPrice)
                      : '—'}
                    {isCapped && (
                      <span className="font-sans text-slate-400"> · máx. tela: {MAX_GAMES}</span>
                    )}
                  </div>
                </div>
              );
            })}

            {/* 4th slot: 100% guaranteed or theoretical min */}
            {(() => {
              const isExact = activePlan.exact100Games !== null;
              const rawTarget = isExact
                ? activePlan.exact100Games!
                : activePlan.minTheoretical100;
              const canApply = Number.isFinite(rawTarget) && rawTarget >= 1;
              const isCapped = rawTarget > MAX_GAMES;
              const target100 = isCapped ? MAX_GAMES : rawTarget;
              const isSelected =
                canApply && (effectiveV === BET_SIZE ? 1 : gameCount) === target100;

              return (
                <div
                  className={`py-2.5 pl-3 flex flex-col justify-between gap-1 ${
                    isSelected ? 'bg-[#DCFCE7]/50 dark:bg-emerald-900/30 pr-2' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[11px] font-medium ${
                        isExact ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isExact ? '100% garantido (19+)' : 'Mín. teórico p/ 100%'}
                    </span>
                    {canApply && !isSelected && (
                      <button
                        type="button"
                        onClick={() => applyGameCount(target100)}
                        title={
                          isCapped
                            ? `Mínimo de ${rawTarget.toLocaleString('pt-BR')} jogos. Clique para aplicar o limite de ${MAX_GAMES} jogos.`
                            : `Aplicar ${target100} jogos para 100%`
                        }
                        className="text-[11px] font-semibold text-[#15803D] dark:text-emerald-400 hover:underline whitespace-nowrap"
                      >
                        Usar{isCapped ? ` (${MAX_GAMES})` : ''}
                      </button>
                    )}
                    {isSelected && (
                      <span className="text-[10.5px] font-semibold text-[#15803D] dark:text-emerald-400 whitespace-nowrap">
                        Ativo
                      </span>
                    )}
                  </div>
                  <div
                    className={`font-mono tabular-nums text-base sm:text-lg font-bold ${
                      isExact ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                    }`}
                  >
                    {!isExact && '≥ '}
                    {Number.isFinite(rawTarget) ? rawTarget.toLocaleString('pt-BR') : '—'}{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      {rawTarget === 1 ? 'jogo' : 'jogos'}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {isExact ? (
                      <>
                        {formatCurrencyBRL(rawTarget * betPrice)}
                        <span className="font-sans text-[#15803D] dark:text-emerald-400"> · exato</span>
                      </>
                    ) : activePlan.exact100GamesNoFixed !== null && activeFixedSet.size > 0 ? (
                      <span className="font-sans text-[#B45309] dark:text-amber-400">
                        {activePlan.exact100GamesNoFixed}j sem fixas (máx.{' '}
                        {activePlan.maxFixedForExact})
                      </span>
                    ) : (
                      <>
                        {Number.isFinite(rawTarget)
                          ? `≥ ${formatCurrencyBRL(rawTarget * betPrice)}`
                          : '—'}
                        <span className="font-sans text-slate-400"> · cota mín.</span>
                      </>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        {/* 4-COLUMN KPI STRIP (2-col on mobile) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-4 pt-1">
          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Dezenas por jogo
            </p>
            <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
              50
              <span className="text-xs font-normal text-slate-400">
                {' '}
                nº / cartela
              </span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              1 jogo faz{' '}
              <strong
                className={
                  activePlan.minHitsPerGame >= 19 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                }
              >
                {activePlan.minHitsPerGame === activePlan.maxHitsPerGame
                  ? `${activePlan.minHitsPerGame}`
                  : `${activePlan.minHitsPerGame}–${activePlan.maxHitsPerGame}`}
              </strong>{' '}
              pts · 19+: {formatPtDec(activePlan.singleGameProb19Pct, 2)}%
            </p>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Chance de 19+ ({backtest.games.length || gameCount}{' '}
              {(backtest.games.length || gameCount) === 1 ? 'jogo' : 'jogos'})
            </p>
            <p
              className={`mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
                coverage.exact19Guaranteed
                  ? 'text-[#15803D] dark:text-emerald-400'
                  : coverage.rate19Plus >= 50
                    ? 'text-[#EA6A00] dark:text-orange-400'
                    : 'text-[#141923] dark:text-slate-100'
              }`}
            >
              {coverage.exact19Guaranteed
                ? '100%'
                : `${formatPtDec(coverage.rate19Plus, 1)}%`}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {coverage.exact19Guaranteed
                ? `Garantia (${conditionHits}/20 no grupo)`
                : `Simulação (${coverage.samples.toLocaleString('pt-BR')} testes)`}
            </p>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {coverage.exact19Guaranteed ? 'Garantia mínima' : 'Menor / média melhor'}
            </p>
            <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
              <span className={coverage.minBestHit >= 19 ? 'text-[#15803D] dark:text-emerald-400' : ''}>
                {isPoolReady ? coverage.minBestHit : '—'}
              </span>
              {!coverage.exact19Guaranteed && isPoolReady && (
                <>
                  <span className="text-slate-300 mx-1">/</span>
                  <span>{formatPtDec(coverage.avgBestHit, 1)}</span>
                </>
              )}
              <span className="text-xs font-normal text-slate-400"> pts</span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              18+ pts: {formatPtDec(coverage.rate18Plus, 1)}% · 20: {formatPtDec(coverage.rate20, 1)}%
            </p>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Custo estimado</p>
            <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
              {formatCurrencyBRL(totalCost)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {backtest.games.length || gameCount}× {formatCurrencyBRL(betPrice)} · c/ espelho{' '}
              {formatCurrencyBRL(totalCost * 2)}
            </p>
          </div>
        </div>

        {exactCheck.guaranteed && exactCheck.reason && (
          <p className="text-xs text-[#166534] dark:text-emerald-300 bg-[#DCFCE7]/60 dark:bg-emerald-900/35 border border-[#86EFAC] dark:border-emerald-700/70 rounded-lg px-3.5 py-2.5 leading-relaxed">
            <strong>Garantia 100% comprovada:</strong> acertando {conditionHits} das 20 sorteadas nas suas{' '}
            {effectiveV} dezenas (50 dezenas por jogo), pelo menos 1 cartela faz{' '}
            <strong>19 ou 20 pontos</strong>. {exactCheck.reason}
          </p>
        )}

        {/* INTERACTIVE REFERENCE: GUIA POR TOTAL DE DEZENAS | GRADE DEZENAS x JOGOS */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-[#141923] dark:text-slate-100">
                {referenceView === 'guia'
                  ? `Tabela de jogos para 19 pontos conforme o total de dezenas (${conditionHits}/20 no grupo)`
                  : `Grade dezenas × jogos: chance de 19+ (${conditionHits}/20 no grupo)`}
              </h2>
              <p className="text-[11px] text-slate-400">
                {referenceView === 'guia'
                  ? 'Clique no total de dezenas ou em qualquer quantidade de jogos (até 100) para aplicar'
                  : 'Clique em qualquer célula para aplicar dezenas e jogos'}
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Modo da tabela de referência"
              className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80"
            >
              <button
                type="button"
                role="tab"
                aria-selected={referenceView === 'guia'}
                onClick={() => setReferenceView('guia')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  referenceView === 'guia'
                    ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                }`}
              >
                Jogos por dezena
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={referenceView === 'grade'}
                onClick={() => setReferenceView('grade')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  referenceView === 'grade'
                    ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                }`}
              >
                Grade % (nº × jogos)
              </button>
            </div>
          </div>

          {referenceView === 'guia' ? (
            <>
              <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                <table className="w-full text-xs border-collapse font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-2 text-left font-medium whitespace-nowrap">
                        Total dezenas
                      </th>
                      <th className="py-2 px-1.5 text-center font-medium whitespace-nowrap">
                        Por jogo
                      </th>
                      <th className="py-2 px-1.5 text-center font-medium whitespace-nowrap">
                        Fora / jogo
                      </th>
                      <th className="py-2 px-1.5 text-center font-medium whitespace-nowrap">
                        1 jogo faz
                      </th>
                      <th className="py-2 px-1.5 text-right font-medium whitespace-nowrap">
                        1 jogo (19+)
                      </th>
                      <th className="py-2 px-1.5 text-center font-medium whitespace-nowrap">
                        50% chance
                      </th>
                      <th className="py-2 px-1.5 text-center font-medium whitespace-nowrap">
                        80% chance
                      </th>
                      <th className="py-2 px-1.5 text-center font-medium whitespace-nowrap">
                        90% chance
                      </th>
                      <th className="py-2 px-1.5 text-center font-medium whitespace-nowrap">
                        100% (19+ pts)
                      </th>
                      <th className="py-2 pl-2 text-right font-medium whitespace-nowrap">
                        Custo (ref.)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {guideRows.map((v) => {
                      const plan = buildDezenas19Plan(v, conditionHits, 0);
                      const isCurrentPool = effectiveV === v;
                      const currentGames = effectiveV === BET_SIZE ? 1 : gameCount;
                      const refGames =
                        plan.exact100Games !== null
                          ? plan.exact100Games
                          : plan.gamesFor80;
                      const renderGoalCell = (games: number, label: string) => {
                        if (!Number.isFinite(games) || games < 1) {
                          return <span className="text-[11px] text-slate-400">—</span>;
                        }
                        const isCapped = games > MAX_GAMES;
                        const targetGames = isCapped ? MAX_GAMES : games;
                        const active = isCurrentPool && currentGames === targetGames;

                        return (
                          <button
                            type="button"
                            onClick={() => handleSelectMatrixCell(v, targetGames)}
                            aria-label={`Aplicar ${v} dezenas em ${targetGames} jogos (${label}${
                              isCapped ? `, cálculo: ${games.toLocaleString('pt-BR')} jogos` : ''
                            })`}
                            title={
                              isCapped
                                ? `Cálculo indica ${games.toLocaleString('pt-BR')} jogos para ${label}. Clique para aplicar o limite de ${MAX_GAMES} jogos.`
                                : `Aplicar ${games} ${games === 1 ? 'jogo' : 'jogos'} (${label})`
                            }
                            className={`px-2 py-1 rounded-[5px] text-[11px] transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-[#EA6A00] text-white font-bold shadow-xs'
                                : 'bg-slate-100 dark:bg-slate-800 text-[#141923] dark:text-slate-100 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 hover:text-[#9A3412]'
                            }`}
                          >
                            {isCapped
                              ? `${games.toLocaleString('pt-BR')} (${MAX_GAMES} j.)`
                              : `${games} ${games === 1 ? 'jogo' : 'jogos'}`}
                          </button>
                        );
                      };

                      return (
                        <tr
                          key={v}
                          className={
                            isCurrentPool ? 'bg-[#FFF4EB]/65 dark:bg-orange-950/30' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/70'
                          }
                        >
                          <td className="py-1.5 pr-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => applyPoolSize(v)}
                              className={`text-left font-semibold hover:text-[#EA6A00] transition-colors ${
                                isCurrentPool ? 'text-[#EA6A00] dark:text-orange-400' : 'text-[#141923] dark:text-slate-100'
                              }`}
                            >
                              {v} dezenas
                            </button>
                            {isCurrentPool && (
                              <span className="ml-1.5 font-sans text-[10px] font-semibold text-[#B04A00] dark:text-orange-300">
                                atual
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-center text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            50 nº
                          </td>
                          <td className="py-1.5 px-1.5 text-center text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {plan.excludedPerGame}
                          </td>
                          <td
                            className={`py-1.5 px-1.5 text-center whitespace-nowrap ${
                              plan.minHitsPerGame >= 19
                                ? 'text-[#15803D] dark:text-emerald-400 font-bold'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {plan.minHitsPerGame === plan.maxHitsPerGame
                              ? `${plan.minHitsPerGame} pts`
                              : `${plan.minHitsPerGame}–${plan.maxHitsPerGame} pts`}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {plan.singleGameProb19Pct >= 10
                              ? `${formatPtDec(plan.singleGameProb19Pct, 1)}%`
                              : plan.singleGameProb19Pct >= 0.01
                                ? `${formatPtDec(plan.singleGameProb19Pct, 2)}%`
                                : '<0,01%'}
                          </td>
                          <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                            {renderGoalCell(plan.gamesFor50, '50% de 19+')}
                          </td>
                          <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                            {renderGoalCell(plan.gamesFor80, '80% de 19+')}
                          </td>
                          <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                            {renderGoalCell(plan.gamesFor90, '90% de 19+')}
                          </td>
                          <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                            {plan.exact100Games !== null ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleSelectMatrixCell(v, plan.exact100Games!)
                                }
                                aria-label={`Aplicar ${v} dezenas em ${plan.exact100Games} jogos (100% garantido)`}
                                title={`Garantia matemática 100% por exclusão disjunta: ${plan.exact100Games} jogos`}
                                className={`px-2 py-1 rounded-[5px] text-[11px] font-bold transition-colors whitespace-nowrap ${
                                  isCurrentPool && currentGames === plan.exact100Games
                                    ? 'bg-[#15803D] text-white shadow-xs'
                                    : 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 hover:bg-[#BBF7D0] dark:hover:bg-emerald-900/60'
                                }`}
                              >
                                {plan.exact100Games}{' '}
                                {plan.exact100Games === 1 ? 'jogo' : 'jogos'} · exato
                              </button>
                            ) : (() => {
                              const theoGames = plan.minTheoretical100;
                              if (!Number.isFinite(theoGames) || theoGames < 1) {
                                return <span className="text-[11px] text-slate-400">—</span>;
                              }
                              const isTheoCapped = theoGames > MAX_GAMES;
                              const targetTheoGames = isTheoCapped ? MAX_GAMES : theoGames;
                              const isTheoActive = isCurrentPool && currentGames === targetTheoGames;

                              return (
                                <button
                                  type="button"
                                  onClick={() => handleSelectMatrixCell(v, targetTheoGames)}
                                  aria-label={`Aplicar ${v} dezenas em ${targetTheoGames} jogos (mínimo teórico para 100%)`}
                                  title={
                                    isTheoCapped
                                      ? `Mínimo teórico de ${theoGames.toLocaleString('pt-BR')} jogos para 100%. Clique para aplicar o limite de ${MAX_GAMES} jogos.`
                                      : `Mínimo teórico de ${theoGames} jogos para 100% de 19+. Clique para aplicar ${targetTheoGames} jogos.`
                                  }
                                  className={`px-2 py-1 rounded-[5px] text-[11px] font-bold transition-colors whitespace-nowrap ${
                                    isTheoActive
                                      ? 'bg-[#15803D] text-white shadow-xs'
                                      : 'bg-[#DCFCE7]/75 dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 hover:bg-[#BBF7D0] dark:hover:bg-emerald-900/60'
                                  }`}
                                >
                                  ≥ {theoGames.toLocaleString('pt-BR')}
                                  {isTheoCapped
                                    ? ` (${MAX_GAMES} j.)`
                                    : ` ${theoGames === 1 ? 'jogo' : 'jogos'}`}
                                </button>
                              );
                            })()}
                          </td>
                          <td className="py-1.5 pl-2 text-right text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {Number.isFinite(refGames)
                              ? formatCurrencyBRL(refGames * betPrice)
                              : '—'}
                            <span className="font-sans text-[10px] text-slate-400">
                              {plan.exact100Games !== null ? ' (100%)' : ' (80%)'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Na Lotomania toda cartela oficial marca <strong>50 dezenas</strong>. Todas as células de chances (50%, 80%, 90%) e 100% estão liberadas para clique e aplicação imediata no gerador. Em{' '}
                <strong className="text-[#15803D] dark:text-emerald-400">verde (exato)</strong>, o fechamento por
                exclusão disjunta garante 100% ≥ 19 pontos (sem dezenas fixas). Nas linhas com{' '}
                <strong>≥</strong>, o número é a cota mínima teórica (valores acima de 100 jogos aplicam o limite prático de 100 jogos no gerador).
              </p>
            </>
          ) : (
            <>
              <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                <table className="w-full text-xs border-collapse font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-2 text-left font-medium whitespace-nowrap">
                        Dezenas \ Jogos
                      </th>
                      {MATRIX_COLS.map((b) => (
                        <th key={b} className="py-2 px-1 text-center font-medium whitespace-nowrap">
                          {b} {b === 1 ? 'jogo' : 'jogos'}
                        </th>
                      ))}
                      <th className="py-2 pl-2 text-right font-medium whitespace-nowrap">
                        Mín. p/ 100%
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {matrixRows.map((v) => {
                      const rowMin = theoreticalMinGamesFor19(v, conditionHits);
                      const isCurrentRow = effectiveV === v;
                      return (
                        <tr key={v} className={isCurrentRow ? 'bg-[#FFF4EB]/45 dark:bg-orange-950/25' : ''}>
                          <td
                            className={`py-1.5 pr-2 font-semibold whitespace-nowrap ${
                              isCurrentRow ? 'text-[#EA6A00] dark:text-orange-400' : 'text-[#141923] dark:text-slate-100'
                            }`}
                          >
                            {v} dezenas
                          </td>
                          {MATRIX_COLS.map((b) => {
                            if (v === BET_SIZE && b > 1) {
                              return (
                                <td
                                  key={b}
                                  className="p-1 text-center text-[11px] text-slate-300"
                                >
                                  —
                                </td>
                              );
                            }
                            const cell = estimateMatrix19Prob(v, b, conditionHits);
                            const selected =
                              effectiveV === v &&
                              (effectiveV === BET_SIZE ? 1 : gameCount) === b;
                            let tone = 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700';
                            if (cell.guaranteed) {
                              tone = 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 font-bold hover:bg-[#BBF7D0] dark:hover:bg-emerald-900/60';
                            } else if (cell.pct >= 70) {
                              tone = 'bg-[#FFF4EB] dark:bg-orange-950/35 text-[#9A3412] dark:text-orange-300 font-semibold hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45';
                            } else if (cell.pct >= 25) {
                              tone = 'bg-orange-50/50 dark:bg-orange-950/30 text-slate-800 dark:text-slate-100 hover:bg-orange-100/60 dark:hover:bg-orange-900/40';
                            }
                            return (
                              <td key={b} className="p-1 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleSelectMatrixCell(v, b)}
                                  aria-label={`Selecionar ${v} dezenas em ${b} ${
                                    b === 1 ? 'jogo' : 'jogos'
                                  } (${formatCellPct(cell.pct, cell.guaranteed)})`}
                                  className={`w-full py-1.5 px-1.5 rounded-[5px] text-[11px] transition-colors whitespace-nowrap ${tone} ${
                                    selected ? 'ring-2 ring-[#EA6A00] text-[#141923] dark:text-slate-100' : ''
                                  }`}
                                >
                                  {formatCellPct(cell.pct, cell.guaranteed)}
                                </button>
                              </td>
                            );
                          })}
                          <td className="py-1.5 pl-2 text-right text-[11px] whitespace-nowrap">
                            {(() => {
                              if (!Number.isFinite(rowMin) || rowMin < 1) {
                                return <span className="text-slate-400">—</span>;
                              }
                              const isRowMinCapped = rowMin > MAX_GAMES;
                              const targetRowMin = isRowMinCapped ? MAX_GAMES : rowMin;
                              const isRowMinActive =
                                isCurrentRow &&
                                (effectiveV === BET_SIZE ? 1 : gameCount) === targetRowMin;
                              return (
                                <button
                                  type="button"
                                  onClick={() => handleSelectMatrixCell(v, targetRowMin)}
                                  aria-label={`Aplicar ${v} dezenas em ${targetRowMin} jogos (mínimo para 100%)`}
                                  title={
                                    isRowMinCapped
                                      ? `Mínimo de ${rowMin.toLocaleString('pt-BR')} jogos para 100%. Clique para aplicar o limite de ${MAX_GAMES} jogos.`
                                      : `Mínimo de ${rowMin} jogos para 100%. Clique para aplicar.`
                                  }
                                  className={`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold transition-colors ${
                                    isRowMinActive
                                      ? 'bg-[#15803D] text-white shadow-xs'
                                      : 'bg-[#DCFCE7]/75 dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 hover:bg-[#BBF7D0] dark:hover:bg-emerald-900/60'
                                  }`}
                                >
                                  {rowMin.toLocaleString('pt-BR')}
                                  {isRowMinCapped ? ` (${MAX_GAMES})` : ''}
                                </button>
                              );
                            })()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-400">
                Células em verde indicam <strong>100% garantido</strong> por exclusão disjunta (sem fixas). As demais mostram referência conservadora — a matriz otimizada abaixo costuma superar cartelas aleatórias.
              </p>
            </>
          )}
        </div>
      </section>

      {/* SECTION 2: MOSTRADOR PARA ESCOLHER AS MELHORES DEZENAS */}
      <section
        aria-labelledby="mostrador-melhores-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="mostrador-melhores-heading"
              className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Mostrador das melhores dezenas
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Escolha um critério automático ou clique na grade e no ranking para montar e fixar suas{' '}
              <strong className="text-[#141923] dark:text-slate-100 font-mono tabular-nums">{poolSize}</strong> dezenas.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
            <strong
              className={
                activePool.length >= MIN_POOL ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#D97706] dark:text-amber-400'
              }
            >
              {activePool.length}
            </strong>{' '}
            / {poolSize} escolhidas
            {activeFixedSet.size > 0 && ` · ${activeFixedSet.size} fixas`}
          </span>
        </div>

        {/* Ranking strategy buttons */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {BEST_NUMBER_RANK_MODES.map((m) => {
              const active = rankMode === m.id && isAutoPool;
              const isSortOnly = rankMode === m.id && !isAutoPool;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectRankMode(m.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#EA6A00] text-white border-[#EA6A00]'
                      : isSortOnly
                        ? 'bg-[#FFF4EB] dark:bg-orange-950/35 text-[#9A3412] dark:text-orange-300 border-[#FDBA74]'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {activeModeMeta.desc}.
            {!isAutoPool && (
              <span className="ml-1.5 text-[#B04A00] dark:text-orange-300 font-medium">
                Seleção personalizada ativa — toque em um critério acima para preencher automaticamente.
              </span>
            )}
          </p>
        </div>

        {/* 2-Column split: 10x10 Visual Grid + Ranking Picker */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: 10x10 Interactive Grid */}
          <div className="lg:col-span-7 space-y-3">
            {/* Toolbar: brush + metric + latest draw green toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setBrushMode('escolher')}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    brushMode === 'escolher'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Escolher
                </button>
                <button
                  type="button"
                  onClick={() => setBrushMode('fixar')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    brushMode === 'fixar'
                      ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  Fixar{activeFixedSet.size > 0 ? ` (${activeFixedSet.size})` : ''}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  {(
                    [
                      { id: 'combinado', label: 'Índice' },
                      { id: 'freq', label: 'Freq.' },
                      { id: 'atraso', label: 'Atraso' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setHeatMetric(opt.id)}
                      className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        heatMetric === opt.id
                          ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!latestDraw) {
                      void fetchHistory(true);
                      return;
                    }
                    setShowLatestDraw((v) => !v);
                  }}
                  disabled={!latestDraw && isLoading}
                  aria-pressed={showLatestDraw}
                  title={
                    latestDraw
                      ? `Destacar em verde as dezenas do concurso ${latestDraw.concurso}${latestDraw.data ? ` (${latestDraw.data})` : ''}`
                      : 'Carregar e destacar o último concurso oficial'
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-55 ${
                    showLatestDraw
                      ? 'bg-[#15803D] text-white border-[#166534]'
                      : 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 border-[#86EFAC] dark:border-emerald-700/70 hover:bg-[#BBF7D0] dark:hover:bg-emerald-900/60'
                  }`}
                >
                  {!latestDraw && isLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <History className="h-3 w-3" aria-hidden="true" />
                  )}
                  Último concurso
                </button>
              </div>
            </div>

            {/* Quick import / edit utilities */}
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              {activePool.length < poolSize && (
                <button
                  type="button"
                  onClick={handleCompleteTop}
                  className="font-semibold text-[#EA6A00] dark:text-orange-400 hover:underline underline-offset-2"
                >
                  Completar até {poolSize}
                </button>
              )}
              {volanteSelected.size > 0 && (
                <button
                  type="button"
                  onClick={handleImportFromVolante}
                  className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                >
                  Do volante ({volanteSelected.size})
                </button>
              )}
              {fechamento && (
                <button
                  type="button"
                  onClick={handleImportFromFechamento}
                  className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                >
                  Do fechamento ({fechamento.dezenasEscolhidas.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPasteBox((v) => !v)}
                className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
              >
                Colar dezenas
              </button>
              {activeFixedSet.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFixedSet(new Set());
                    setVariationSeed(0);
                  }}
                  className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                >
                  Liberar fixas
                </button>
              )}
              <button
                type="button"
                onClick={handleClearPool}
                className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
              >
                Limpar
              </button>
            </div>

            {showPasteBox && (
              <div className="flex flex-col sm:flex-row gap-2 py-2">
                <input
                  type="text"
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Cole dezenas entre 00 e 99 separadas por espaço ou vírgula..."
                  className="flex-1 px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EA6A00]"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleApplyPaste}
                    disabled={!pasteText.trim()}
                    className="px-3 py-1.5 text-xs font-semibold text-white dark:text-[#141923] bg-[#141923] dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 rounded-lg whitespace-nowrap"
                  >
                    Aplicar
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPasteBox(false)}
                    aria-label="Fechar campo de colagem"
                    className="p-1.5 text-slate-400 hover:text-[#141923] dark:hover:text-white"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {/* 10x10 interactive matrix */}
            <div className="grid grid-cols-10 gap-[2px] sm:gap-[3px] p-1 sm:p-1.5 bg-slate-200/75 dark:bg-slate-700/75 rounded-lg border border-slate-300 dark:border-slate-700">
              {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                const r = Math.floor(n / 10);
                const c = n % 10;
                const divR = c === 4 ? 'border-r-[2px] border-r-slate-600 dark:border-r-slate-500' : '';
                const divB = r === 4 ? 'border-b-[2px] border-b-slate-600 dark:border-b-slate-500' : '';
                const inPool = activePoolSet.has(n);
                const isFixed = activeFixedSet.has(n);
                const inLatest = showLatestDraw && latestDrawSet.has(n);

                let cellClass = getUnselectedTone(n);
                if (inPool) {
                  if (inLatest) {
                    cellClass =
                      'bg-[#15803D] text-white border-[#166534] hover:bg-[#166534]';
                  } else if (isFixed) {
                    cellClass =
                      'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] border-[#0F172A] dark:border-slate-200 hover:bg-slate-800 dark:hover:bg-white';
                  } else {
                    cellClass =
                      'bg-[#EA6A00] text-white border-[#C95800] hover:bg-[#C95800]';
                  }
                }

                return (
                  <button
                    key={n}
                    type="button"
                    onMouseEnter={() => setInspectedNum(n)}
                    onClick={() => handleGridCellClick(n)}
                    aria-pressed={inPool}
                    aria-label={`Dezena ${formatNum(n)}, ${
                      isFixed ? 'fixada' : inPool ? 'selecionada' : 'não selecionada'
                    }, saiu ${rankedByNum[n].stat.freq} vezes, atraso ${rankedByNum[n].stat.atraso}`}
                    className={`relative rounded-[4px] border py-1 sm:py-1.5 min-h-[36px] sm:min-h-[44px] flex flex-col items-center justify-center font-mono tabular-nums leading-none transition-colors select-none ${cellClass} ${divR} ${divB} ${
                      isFixed && inLatest ? 'ring-2 ring-[#141923] dark:ring-slate-100 z-10' : ''
                    }`}
                  >
                    <span className="text-[11px] sm:text-[13px] font-bold">
                      {formatNum(n)}
                    </span>
                    <span className="text-[8.5px] sm:text-[9.5px] mt-0.5 opacity-85 font-medium">
                      {isFixed ? 'FIX' : getCellSublabel(n)}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Quiet legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#EA6A00]" />
                No grupo ({activePool.length - activeFixedSet.size})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#141923] dark:bg-slate-100" />
                Fixa em todos os jogos ({activeFixedSet.size})
              </span>
              {showLatestDraw && latestDraw && (
                <>
                  <span className="inline-flex items-center gap-1 text-[#15803D] dark:text-emerald-400 font-medium">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[#15803D]" />
                    Acerto conc. {latestDraw.concurso} ({latestHitsInPool ?? 0})
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[#DCFCE7] dark:bg-emerald-900/40 border border-[#4ADE80]" />
                    Só no último
                  </span>
                </>
              )}
            </div>

            {/* Inspector line */}
            <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono tabular-nums">
              {inspectedItem ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="text-[#141923] dark:text-slate-100">
                      Dez. {formatNum(inspectedItem.num)}
                    </strong>{' '}
                    (#{rankPositionByNum[inspectedItem.num]} no ranking) ·{' '}
                    {inspectedItem.stat.freq}× ({formatPtDec(inspectedItem.stat.pct, 1)}%) · últ. 10:{' '}
                    {inspectedItem.recentHits}× · atraso {inspectedItem.stat.atraso} · índ.{' '}
                    {inspectedItem.combinedScore}
                  </span>
                  <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                    {activeFixedSet.has(inspectedItem.num)
                      ? 'Fixada'
                      : activePoolSet.has(inspectedItem.num)
                        ? 'Selecionada'
                        : 'Fora do grupo'}
                  </span>
                </div>
              ) : (
                <span className="font-sans text-slate-400">
                  Passe o mouse ou toque em uma dezena para ver frequência, ritmo nos últimos 10 concursos e atraso.
                </span>
              )}
            </div>

            {/* Compact 2-column balance summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs font-mono tabular-nums">
              <div>
                <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400">Par / Ímpar</span>
                <strong className="text-[#141923] dark:text-slate-100">
                  {balance.pares} / {balance.impares}
                </strong>
              </div>
              <div>
                <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400">Baixas / Altas</span>
                <strong className="text-[#141923] dark:text-slate-100">
                  {balance.baixas} / {balance.altas}
                </strong>
              </div>
              <div>
                <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400">Mold. / Primos</span>
                <strong className="text-[#141923] dark:text-slate-100">
                  {balance.moldura} / {balance.primos}
                </strong>
              </div>
              <div>
                <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400">Quadrantes</span>
                <strong className="text-[#141923] dark:text-slate-100">
                  {balance.quadrantes.join('·')}
                </strong>
              </div>
            </div>
          </div>

          {/* RIGHT: Interactive Best Numbers Ranking Picker */}
          <div className="lg:col-span-5 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[#141923] dark:text-slate-100">
                Ranking: {activeModeMeta.shortLabel}
              </h3>
              <button
                type="button"
                onClick={() =>
                  onCopyText(
                    formatGameList(activePool),
                    `${activePool.length} dezenas escolhidas copiadas.`
                  )
                }
                disabled={activePool.length === 0}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-[#EA6A00] disabled:opacity-40"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                Copiar {activePool.length} nº
              </button>
            </div>

            {/* Filter tabs */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px] font-semibold">
              {(
                [
                  { id: 'todas', label: 'Todas (100)' },
                  { id: 'selecionadas', label: `No grupo (${activePool.length})` },
                  { id: 'fora', label: `De fora (${TOTAL_NUMBERS - activePool.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setListFilter(tab.id)}
                  className={`py-1 px-1.5 rounded-md transition-colors whitespace-nowrap truncate ${
                    listFilter === tab.id
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Quick search */}
            <div className="relative">
              <Search
                className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                inputMode="numeric"
                maxLength={2}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value.replace(/\D/g, ''))}
                placeholder="Buscar dezena (ex.: 07)"
                className="w-full pl-8 pr-7 py-1.5 text-xs font-mono bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-[#EA6A00]"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText('')}
                  aria-label="Limpar busca"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#141923] dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Scrollable high-density ranking table */}
            <div className="max-h-[430px] overflow-y-auto border-y border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs border-collapse font-mono tabular-nums">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 z-10 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-sans text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-1.5 pl-1 pr-1.5 text-left font-medium">#</th>
                    <th className="py-1.5 px-1 text-left font-medium">Dez.</th>
                    <th className="py-1.5 px-1 text-right font-medium">Freq.</th>
                    <th className="py-1.5 px-1 text-right font-medium">Últ.10</th>
                    <th className="py-1.5 px-1 text-right font-medium">Atr.</th>
                    <th className="py-1.5 px-1 text-right font-medium">Índ.</th>
                    <th className="py-1.5 pl-1 pr-1 text-right font-medium">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredRanking.map((item) => {
                    const pos = rankPositionByNum[item.num];
                    const inPool = activePoolSet.has(item.num);
                    const isFixed = activeFixedSet.has(item.num);
                    const inLatest = latestDrawSet.has(item.num);
                    return (
                      <tr
                        key={item.num}
                        onMouseEnter={() => setInspectedNum(item.num)}
                        className={`transition-colors ${
                          isFixed
                            ? 'bg-slate-100/80 dark:bg-slate-800/80'
                            : inPool
                              ? 'bg-[#FFF4EB]/45 dark:bg-orange-950/25'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                        }`}
                      >
                        <td className="py-1.5 pl-1 pr-1.5 text-[10.5px] text-slate-400">
                          {pos}
                        </td>
                        <td className="py-1.5 px-1 font-bold text-[#141923] dark:text-slate-100">
                          <span className={inLatest ? 'text-[#15803D] dark:text-emerald-400' : ''}>
                            {formatNum(item.num)}
                          </span>
                        </td>
                        <td className="py-1.5 px-1 text-right text-slate-700 dark:text-slate-200">
                          {item.stat.freq}×
                        </td>
                        <td
                          className={`py-1.5 px-1 text-right ${
                            item.momentumPct >= 10
                              ? 'text-[#15803D] dark:text-emerald-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {item.recentHits}×
                        </td>
                        <td className="py-1.5 px-1 text-right text-slate-500 dark:text-slate-400">
                          {item.stat.atraso}
                        </td>
                        <td className="py-1.5 px-1 text-right text-slate-700 dark:text-slate-200">
                          {item.combinedScore}
                        </td>
                        <td className="py-1.5 pl-1 pr-1 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleToggleFixed(item.num)}
                              title={isFixed ? 'Destravar fixa' : 'Fixar em todos os jogos'}
                              aria-label={
                                isFixed
                                  ? `Destravar dezena ${formatNum(item.num)}`
                                  : `Fixar dezena ${formatNum(item.num)}`
                              }
                              className={`p-1 rounded transition-colors ${
                                isFixed
                                  ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923]'
                                  : 'text-slate-400 hover:text-[#141923] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700'
                              }`}
                            >
                              {isFixed ? (
                                <Lock className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Unlock className="h-3 w-3" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePoolNumber(item.num)}
                              aria-label={
                                inPool
                                  ? `Remover dezena ${formatNum(item.num)}`
                                  : `Incluir dezena ${formatNum(item.num)}`
                              }
                              className={`px-1.5 py-0.5 rounded text-[10.5px] font-sans font-semibold transition-colors ${
                                inPool
                                  ? 'bg-[#EA6A00] text-white hover:bg-[#C95800]'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                              }`}
                            >
                              {inPool ? (
                                <Check className="h-3 w-3 inline" aria-hidden="true" />
                              ) : (
                                '+'
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredRanking.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-6 text-center font-sans text-xs text-slate-400"
                      >
                        Nenhuma dezena encontrada para este filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-400">
              Dezenas em <span className="text-[#15803D] dark:text-emerald-400 font-semibold">verde</span> saíram no último concurso. Use o cadeado para fixar as melhores em todos os jogos.
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 3: COVERAGE & REAL HISTORICAL BACKTEST */}
      {isPoolReady && (
        <section
          aria-labelledby="cobertura-historico-heading"
          className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2
                id="cobertura-historico-heading"
                className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
              >
                Análise de cobertura e histórico real
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Desempenho exato dos seus{' '}
                <strong className="text-[#141923] dark:text-slate-100">{backtest.games.length} jogos</strong> montados com{' '}
                <strong className="text-[#141923] dark:text-slate-100">{effectiveV} dezenas</strong>.
              </p>
            </div>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {activeFixedSet.size > 0
                ? `${activeFixedSet.size} fixas · `
                : ''}
              Cada dezena em {backtest.summary.minInclusion}–{backtest.summary.maxInclusion} jogos
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Conditional coverage bars */}
            <div className="lg:col-span-6 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#141923] dark:text-slate-100">
                  Se acertar {conditionHits} das 20 sorteadas nas {effectiveV} dezenas
                </h3>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {coverage.samples.toLocaleString('pt-BR')} sorteios
                </span>
              </div>

              <div className="space-y-2">
                {coverageBars.map((bar) => (
                  <div
                    key={bar.label}
                    className="grid grid-cols-[58px_1fr_76px] items-center gap-2 text-xs font-mono tabular-nums"
                  >
                    <span
                      className={`text-right ${
                        bar.highlight
                          ? 'font-bold text-[#141923] dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {bar.label}
                    </span>
                    <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-[3px] overflow-hidden">
                      <div
                        className={`h-full rounded-[3px] transition-all ${
                          bar.guaranteed
                            ? 'bg-[#15803D]'
                            : bar.highlight
                              ? 'bg-[#EA6A00]'
                              : 'bg-slate-500'
                        }`}
                        style={{
                          width: `${bar.value > 0 ? Math.max(1.5, Math.min(100, bar.value)) : 0}%`,
                        }}
                      />
                    </div>
                    <span
                      className={`text-right whitespace-nowrap ${
                        bar.guaranteed
                          ? 'text-[#15803D] dark:text-emerald-400 font-bold'
                          : bar.highlight
                            ? 'text-[#141923] dark:text-slate-100 font-bold'
                            : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {bar.guaranteed ? '100% gar.' : `${formatPtDec(bar.value, 1)}%`}
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 space-y-1.5">
                <div className="font-sans font-semibold text-slate-700 dark:text-slate-200 text-xs">
                  Chances ao acaso de caírem nas {effectiveV} dezenas:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                  {poolOddsList.map((item) => (
                    <div
                      key={item.label}
                      className="flex items-baseline justify-between py-0.5 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 sm:last:border-b"
                    >
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        Chance de {item.label} caírem nas {effectiveV}:
                      </span>
                      <strong className="text-[#141923] dark:text-slate-100 ml-2 whitespace-nowrap">
                        {formatOneIn(item.odds.oneIn)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Real Caixa historical backtest */}
            <div className="lg:col-span-6 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#141923] dark:text-slate-100">
                  Teste nos concursos reais da Caixa
                </h3>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {backtest.summary.drawCount.toLocaleString('pt-BR')} concursos
                </span>
              </div>

              {backtest.summary.drawCount === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                  Carregue o histórico oficial no topo para testar os jogos em concursos reais.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums pb-3 border-b border-slate-100 dark:border-slate-800/80">
                    <div>
                      <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400">
                        Melhor cartela na janela
                      </span>
                      <strong
                        className={`text-base ${
                          backtest.summary.bestTicketHit >= 15
                            ? 'text-[#15803D] dark:text-emerald-400'
                            : 'text-[#141923] dark:text-slate-100'
                        }`}
                      >
                        {backtest.summary.bestTicketHit} pts
                      </strong>
                      {backtest.summary.bestTicketConcurso !== null && (
                        <span className="block text-[10.5px] text-slate-400">
                          Conc. {backtest.summary.bestTicketConcurso} ({backtest.summary.bestTicketDate})
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400">
                        Bilhetes premiados
                      </span>
                      <strong
                        className={`text-base ${
                          backtest.summary.totalWinningTickets > 0
                            ? 'text-[#15803D] dark:text-emerald-400'
                            : 'text-[#141923] dark:text-slate-100'
                        }`}
                      >
                        {backtest.summary.totalWinningTickets.toLocaleString('pt-BR')}
                      </strong>
                      <span className="block text-[10.5px] text-slate-400 font-sans">
                        em {backtest.summary.contestsWithAnyPrize} concurso(s)
                      </span>
                    </div>
                  </div>

                  {/* Prize tiers table */}
                  <div className="grid grid-cols-7 gap-1 text-center font-mono tabular-nums">
                    {(
                      [
                        { label: '20', val: backtest.summary.tierTickets.p20 },
                        { label: '19', val: backtest.summary.tierTickets.p19 },
                        { label: '18', val: backtest.summary.tierTickets.p18 },
                        { label: '17', val: backtest.summary.tierTickets.p17 },
                        { label: '16', val: backtest.summary.tierTickets.p16 },
                        { label: '15', val: backtest.summary.tierTickets.p15 },
                        { label: '0', val: backtest.summary.tierTickets.p0 },
                      ] as const
                    ).map((tier) => (
                      <div
                        key={tier.label}
                        className={`py-2 rounded-md border ${
                          tier.val > 0
                            ? 'bg-[#DCFCE7]/70 dark:bg-emerald-900/35 border-[#86EFAC] dark:border-emerald-700/70 text-[#166534] dark:text-emerald-300'
                            : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800 text-slate-400'
                        }`}
                      >
                        <span className="block text-[10px] font-sans">{tier.label} pts</span>
                        <strong className="text-xs sm:text-sm">{tier.val}</strong>
                      </div>
                    ))}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums leading-relaxed">
                    <span className="font-sans">No grupo de {effectiveV} dezenas:</span> média{' '}
                    <strong className="text-[#141923] dark:text-slate-100">
                      {formatPtDec(backtest.summary.poolAvgHit, 2)}
                    </strong>
                    /20 · máx.{' '}
                    <strong className="text-[#141923] dark:text-slate-100">{backtest.summary.poolMaxHit}</strong> ·{' '}
                    {backtest.summary.poolHits20}× 20/20 · {backtest.summary.poolHits19}× 19/20 ·{' '}
                    {backtest.summary.poolHits18}× 18/20 · {backtest.summary.poolHits15Plus}× 15+.
                  </p>
                </>
              )}
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed pt-2 border-t border-slate-100 dark:border-slate-800/80">
            Nota: testar dezenas escolhidas pela própria janela histórica eleva naturalmente a média passada (viés dentro da amostra) e não altera as probabilidades independentes de sorteios futuros.
          </p>
        </section>
      )}

      {/* SECTION 4: GENERATED GAMES LIST */}
      <section
        ref={gamesSectionRef}
        aria-labelledby="jogos-19-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="jogos-19-heading"
              className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Jogos gerados ({backtest.games.length})
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {isPoolReady ? (
                <>
                  {effectiveV} dezenas combinadas em {backtest.games.length}{' '}
                  {backtest.games.length === 1 ? 'cartela' : 'cartelas'} de 50 números
                  {backtest.summary.avgOverlap !== null && (
                    <>
                      <span aria-hidden="true"> · </span>
                      sobreposição média {formatPtDec(backtest.summary.avgOverlap, 1)} nº
                    </>
                  )}
                  <span aria-hidden="true"> · </span>
                  {formatCurrencyBRL(totalCost)}
                </>
              ) : (
                `Selecione ao menos ${MIN_POOL} dezenas no mostrador acima para montar seus jogos.`
              )}
            </p>
          </div>

          {backtest.games.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleGenerateVariation(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Nova variação
              </button>
              <button
                type="button"
                onClick={() => handleOpenGuide(0)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                Guia / Imprimir
              </button>
              <button
                type="button"
                onClick={handleCopyAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copiar todos
              </button>
              <button
                type="button"
                onClick={handleSaveAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Salvar todos ({backtest.games.length})
              </button>
            </div>
          )}
        </div>

        {!isPoolReady ? (
          <div className="py-8 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Você tem <strong className="text-[#141923] dark:text-slate-100">{activePool.length}</strong> dezenas
              selecionadas. Complete até pelo menos{' '}
              <strong className="text-[#141923] dark:text-slate-100">{poolSize}</strong> para gerar os jogos.
            </p>
            <button
              type="button"
              onClick={handleCompleteTop}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors"
            >
              Completar até {poolSize} melhores dezenas
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {visibleGames.map((game) => {
              const isExpanded = expandedGameIds.has(game.id);
              const totalPrem = game.hits15Plus + game.hits0;
              return (
                <div key={game.id} className="py-3 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-sm">
                        <strong className="font-bold text-[#141923] dark:text-slate-100">{game.titulo}</strong>
                        <span className="text-xs font-mono font-bold tabular-nums text-[#15803D] dark:text-emerald-400 whitespace-nowrap shrink-0">
                          {game.nums.length} dezenas
                        </span>
                        {backtest.summary.drawCount > 0 && (
                          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            · Máx.{' '}
                            <strong
                              className={
                                game.bestHit >= 15 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                              }
                            >
                              {game.bestHit}
                            </strong>{' '}
                            · Méd. {formatPtDec(game.avgHits, 1)}
                            {totalPrem > 0 && (
                              <span className="text-[#15803D] dark:text-emerald-400 font-semibold">
                                {' '}
                                · {totalPrem} prem.
                                {game.hits19Plus > 0 ? ` (${game.hits19Plus}× 19+)` : ''}
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                        {game.excludedFromPool.length === 0 ? (
                          <span className="font-sans text-[#15803D] dark:text-emerald-400">
                            Todas as 50 dezenas do grupo incluídas nesta cartela.
                          </span>
                        ) : (
                          <>
                            <span className="font-sans text-slate-400">
                              Fora ({game.excludedFromPool.length}):{' '}
                            </span>
                            {game.excludedFromPool.map(formatNum).join(' ')}
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleExpandGame(game.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
                      >
                        {isExpanded ? 'Ocultar' : 'Ver 50'}
                        {isExpanded ? (
                          <ChevronUp className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3 w-3" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(
                            formatGameList(game.nums),
                            `${game.titulo} (${game.nums.length} dezenas) copiado.`
                          )
                        }
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 rounded-md transition-colors whitespace-nowrap"
                      >
                        Copiar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onLoadInVolante(
                            game.nums,
                            `19 pts (${effectiveV}×${backtest.games.length}) — ${game.titulo}`,
                            {
                              origemLabel: '19 pontos',
                              saveOrigin: 'fechamento',
                              nota: `19 pontos (${effectiveV} dezenas em ${backtest.games.length} jogos)`,
                            }
                          )
                        }
                        className="inline-flex items-center gap-0.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 rounded-md transition-colors whitespace-nowrap"
                      >
                        Volante
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenGuide(game.index - 1)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 rounded-md transition-colors whitespace-nowrap"
                      >
                        Guia
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSaveGame(
                            `19 pts (${effectiveV}×${backtest.games.length}) — ${game.titulo}`,
                            game.nums,
                            'fechamento'
                          )
                        }
                        className="px-2.5 py-1 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#DCFCE7]/70 dark:bg-emerald-900/35 hover:bg-[#BBF7D0] dark:hover:bg-emerald-900/60 rounded-md transition-colors whitespace-nowrap"
                      >
                        Salvar
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-1 max-w-[600px]">
                      <NumberMatrix
                        nums={game.nums}
                        highlights={showLatestDraw ? latestDrawSet : undefined}
                        dense
                      />
                    </div>
                  )}
                </div>
              );
            })}

            {backtest.games.length > 12 && (
              <div className="pt-4 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllGames((v) => !v)}
                  className="px-4 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  {showAllGames
                    ? 'Mostrar apenas os 12 primeiros jogos'
                    : `Ver todos os ${backtest.games.length} jogos`}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
