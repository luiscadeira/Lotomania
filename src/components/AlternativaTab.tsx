import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  ClipboardCheck,
  Clock,
  Copy,
  Dices,
  Download,
  Eye,
  Flame,
  History,
  Loader2,
  MessageCircle,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Target,
  TrendingUp,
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
  buildGamesExportText,
  downloadTextFile,
  formatCurrencyBRL,
  formatGameList,
  formatNum,
  getBorderEnds,
  getQuadrantePadrao,
  isMoldura,
  isPrimo,
} from '../utils/lotomania';
import {
  ALTERNATIVA_PRIZES,
  compareAlternativaSizesROI,
  evaluateAlternativaGuarantee,
  generateAlternativaBatch,
  getAlternativaPrize,
  simulateAlternativaMinMax,
  type AlternativaSimScope,
} from '../utils/alternativaSimulator';
import { NumberMatrix } from './NumberMatrix';

const QUICK_GAME_SIZES = [50, 55, 60, 65, 70, 75, 80, 85, 90] as const;

type GridViewMode = 'freq' | 'atraso' | 'zero';
type AlternativaInputMode = 'estrategia' | 'surpresinha' | 'importar';

function clampInt(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function parseLinesToGames(raw: string): number[][] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: number[][] = [];
  for (const line of lines) {
    const matches = line.match(/\d{1,3}/g);
    if (!matches) continue;
    const set = new Set<number>();
    for (const token of matches) {
      const n = Number.parseInt(token, 10);
      if (n >= 0 && n <= 99) set.add(n);
    }
    if (set.size >= 50) {
      parsed.push(Array.from(set).slice(0, 90).sort((a, b) => a - b));
    }
  }
  return parsed;
}

interface AlternativaGameItem {
  id: string;
  titulo: string;
  nums: number[];
}

interface AlternativaTabProps {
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
  incomingPool?: { nums: number[]; token: number } | null;
  onConsumeIncomingPool?: () => void;
}

export function AlternativaTab({
  volanteSelected,
  volanteFixed,
  volanteExcluded,
  fechamento,
  latestDraw: appLatestDraw = null,
  localDrawHistory,
  onLoadInVolante,
  onSaveGame,
  onSaveManyGames,
  onCopyText,
  onNotify,
  onSendDrawToConferidor,
  onOpenTicketGuide,
  incomingPool = null,
  onConsumeIncomingPool,
}: AlternativaTabProps) {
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

  const [windowSize, setWindowSize] = useState<AnalysisWindow>(100);
  const [gridView, setGridView] = useState<GridViewMode>('freq');
  const [gradeMode, setGradeMode] = useState<GradeMode>(2);
  const [showLatestDraw, setShowLatestDraw] = useState<boolean>(false);
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);

  // Alternativa specific configuration
  const [gradePoolSize, setGradePoolSize] = useState<number>(85);
  const [gameDezenasSize, setGameDezenasSize] = useState<number>(65);
  const [gameCount, setGameCount] = useState<number>(10);
  const [inputMode, setInputMode] = useState<AlternativaInputMode>('estrategia');
  const [isCustomPool, setIsCustomPool] = useState<boolean>(false);
  const [customPool, setCustomPool] = useState<number[]>([]);
  const [importText, setImportText] = useState<string>('');
  const [importedGames, setImportedGames] = useState<AlternativaGameItem[] | null>(null);
  const [plottedGame, setPlottedGame] = useState<AlternativaGameItem | null>(null);
  const [generationSeed, setGenerationSeed] = useState<number>(0);
  const [simScope, setSimScope] = useState<AlternativaSimScope>('grade20');
  const [simSeed, setSimSeed] = useState<number>(0);

  const didAutoRefreshRef = useRef<boolean>(false);
  const lastIncomingTokenRef = useRef<number | null>(null);

  useEffect(() => {
    if (!incomingPool || incomingPool.nums.length < 50) return;
    if (lastIncomingTokenRef.current === incomingPool.token) return;
    const arr = Array.from(
      new Set(
        incomingPool.nums.filter(
          (n) => Number.isInteger(n) && n >= 0 && n <= 99
        )
      )
    ).sort((a, b) => a - b);
    if (arr.length < 50) return;
    lastIncomingTokenRef.current = incomingPool.token;
    setInputMode('estrategia');
    setImportedGames(null);
    setPlottedGame(null);
    setIsCustomPool(true);
    setCustomPool(arr);
    setGradePoolSize(arr.length);
    setGameDezenasSize((cur) => Math.min(cur, arr.length));
    onConsumeIncomingPool?.();
  }, [incomingPool, onConsumeIncomingPool]);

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
  const borderEnds = useMemo(() => getBorderEnds(gradeMode), [gradeMode]);

  const latestDraw = effectiveAllDraws.length > 0 ? effectiveAllDraws[0] : null;
  const latestDrawSet = useMemo(
    () => new Set<number>(latestDraw ? latestDraw.dezenas : []),
    [latestDraw]
  );

  // Active pool of numbers (50..100) for Alternativa
  const autoGradePool = useMemo(() => {
    const ranked =
      gridView === 'atraso'
        ? analysis.mostOverdue
        : gridView === 'zero'
          ? analysis.bestForZero
          : analysis.hottest;
    const locked = Array.from(volanteFixed).filter((n) => !volanteExcluded.has(n));
    const chosen = new Set<number>(locked.slice(0, gradePoolSize));
    for (const item of ranked) {
      if (chosen.size >= gradePoolSize) break;
      if (volanteExcluded.has(item.num)) continue;
      chosen.add(item.num);
    }
    if (chosen.size < gradePoolSize) {
      for (const item of ranked) {
        if (chosen.size >= gradePoolSize) break;
        chosen.add(item.num);
      }
    }
    return Array.from(chosen).sort((a, b) => a - b);
  }, [analysis, gridView, gradePoolSize, volanteFixed, volanteExcluded]);

  const activeGradePool = isCustomPool ? customPool : autoGradePool;
  const activeGradeSet = useMemo(() => new Set<number>(activeGradePool), [activeGradePool]);
  const displayedGradeNums = useMemo(
    () =>
      (plottedGame ? [...plottedGame.nums] : [...activeGradePool]).sort(
        (a, b) => a - b
      ),
    [plottedGame, activeGradePool]
  );

  const rankOutsideByOverdue = useCallback(
    (excludeSet: Set<number>): number[] => {
      const atrasoMap = new Map<number, number>();
      for (let n = 0; n < TOTAL_NUMBERS; n++) {
        if (excludeSet.has(n)) continue;
        let delay = effectiveAllDraws.length;
        for (let i = 0; i < effectiveAllDraws.length; i++) {
          if (effectiveAllDraws[i].dezenas.includes(n)) {
            delay = i;
            break;
          }
        }
        atrasoMap.set(n, delay);
      }
      return Array.from({ length: TOTAL_NUMBERS }, (_, n) => n)
        .filter((n) => !excludeSet.has(n))
        .sort(
          (a, b) =>
            (atrasoMap.get(b) ?? 0) - (atrasoMap.get(a) ?? 0) ||
            (analysis.numberStats[a]?.freq ?? 0) -
              (analysis.numberStats[b]?.freq ?? 0) ||
            a - b
        );
    },
    [effectiveAllDraws, analysis.numberStats]
  );

  const applyLast5PlusOverdueGrade = useCallback(
    (targetSize: 80 | 85) => {
      const last5 = effectiveAllDraws.slice(0, 5);
      if (last5.length === 0) {
        onNotify(
          'Carregue o histórico de concursos para usar os últimos 5 como base.',
          'warning'
        );
        return;
      }

      const recentFreq = new Map<number, number>();
      const recentSet = new Set<number>();
      for (const draw of last5) {
        for (const n of draw.dezenas) {
          if (Number.isInteger(n) && n >= 0 && n <= 99) {
            recentSet.add(n);
            recentFreq.set(n, (recentFreq.get(n) ?? 0) + 1);
          }
        }
      }

      const chosen = new Set<number>();
      if (recentSet.size > targetSize) {
        const sortedRecent = Array.from(recentSet).sort(
          (a, b) =>
            (recentFreq.get(b) ?? 0) - (recentFreq.get(a) ?? 0) || a - b
        );
        for (const n of sortedRecent.slice(0, targetSize)) {
          chosen.add(n);
        }
      } else {
        recentSet.forEach((n) => chosen.add(n));
        const outsideRanked = rankOutsideByOverdue(chosen);
        for (const n of outsideRanked) {
          if (chosen.size >= targetSize) break;
          chosen.add(n);
        }
      }

      const arr = Array.from(chosen).sort((a, b) => a - b);
      const recentCount = Math.min(recentSet.size, arr.length);
      const addedOverdue = Math.max(0, arr.length - recentCount);

      setInputMode('estrategia');
      setImportedGames(null);
      setPlottedGame(null);
      setIsCustomPool(true);
      setCustomPool(arr);
      setGradePoolSize(arr.length);
      setGameDezenasSize((cur) => Math.min(cur, arr.length));
      setGenerationSeed((s) => s + 1);

      const probLabel =
        arr.length === 85
          ? '20 sorteadas na grade: 1 em 38'
          : '20 sorteadas na grade: ~1 em 124';
      onNotify(
        `Grade de ${arr.length} nº montada: ${recentCount} dos últimos ${last5.length} conc. + ${addedOverdue} atrasadas (${probLabel}).`,
        'success'
      );
    },
    [effectiveAllDraws, onNotify, rankOutsideByOverdue]
  );

  const expandCustomPoolTo85 = useCallback(() => {
    const base = activeGradePool;
    if (base.length >= 85) return;
    const prevLen = base.length;
    const chosen = new Set<number>(base);
    const outsideRanked = rankOutsideByOverdue(chosen);
    for (const n of outsideRanked) {
      if (chosen.size >= 85) break;
      chosen.add(n);
    }

    const arr = Array.from(chosen).sort((a, b) => a - b);
    const added = arr.length - prevLen;

    setInputMode('estrategia');
    setImportedGames(null);
    setPlottedGame(null);
    setIsCustomPool(true);
    setCustomPool(arr);
    setGradePoolSize(arr.length);
    setGameDezenasSize((cur) => Math.min(cur, arr.length));
    setGenerationSeed((s) => s + 1);

    onNotify(
      `Grade expandida de ${prevLen} para ${arr.length} dezenas (+${added} atrasadas). Chance das 20 sorteadas estarem na grade: 1 em 38.`,
      'success'
    );
  }, [activeGradePool, onNotify, rankOutsideByOverdue]);

  const isSurpresinha = inputMode === 'surpresinha';
  const hasImportedGames =
    inputMode === 'importar' && Boolean(importedGames && importedGames.length > 0);

  const effectiveGameSize = isSurpresinha
    ? gameDezenasSize
    : Math.min(gameDezenasSize, Math.max(50, activeGradePool.length || 50));

  const comparisonPool = useMemo(
    () =>
      isSurpresinha
        ? Array.from({ length: TOTAL_NUMBERS }, (_, i) => i)
        : activeGradePool.length >= 50
          ? activeGradePool
          : autoGradePool,
    [isSurpresinha, activeGradePool, autoGradePool]
  );

  const minMaxSim = useMemo(
    () =>
      simulateAlternativaMinMax({
        gradeSize: isSurpresinha ? TOTAL_NUMBERS : activeGradePool.length || gradePoolSize,
        gameSize: effectiveGameSize,
        scope: simScope,
        seed: simSeed,
        activeGradeNums: isSurpresinha ? comparisonPool : activeGradePool,
        historicalDraws: activeDraws,
      }),
    [
      isSurpresinha,
      comparisonPool,
      activeGradePool,
      gradePoolSize,
      effectiveGameSize,
      simScope,
      simSeed,
      activeDraws,
    ]
  );

  const generatedAlternativaGames = useMemo<AlternativaGameItem[]>(() => {
    if (hasImportedGames && importedGames) {
      return importedGames;
    }

    const pool =
      isSurpresinha
        ? comparisonPool
        : activeGradePool.length >= effectiveGameSize
          ? activeGradePool
          : autoGradePool;

    const batches = generateAlternativaBatch({
      pool,
      gameSize: effectiveGameSize,
      gameCount,
      generationSeed,
      useDisjoint: inputMode === 'estrategia',
    });

    return batches.map((nums, i) => ({
      id: `alt-${generationSeed}-${i + 1}`,
      titulo: `${inputMode === 'surpresinha' ? 'Surpresinha' : 'Alternativa'} #${i + 1} (${nums.length} nº)`,
      nums,
    }));
  }, [
    inputMode,
    importedGames,
    comparisonPool,
    activeGradePool,
    autoGradePool,
    effectiveGameSize,
    gameCount,
    generationSeed,
  ]);

  const roiComparison = useMemo(
    () =>
      compareAlternativaSizesROI({
        pool: comparisonPool,
        draws: activeDraws,
        gameCount,
        generationSeed,
        useDisjoint: inputMode !== 'surpresinha',
      }),
    [comparisonPool, activeDraws, gameCount, generationSeed, inputMode]
  );

  const currentGuarantee = useMemo(
    () =>
      evaluateAlternativaGuarantee({
        gradeSize: isSurpresinha
          ? TOTAL_NUMBERS
          : activeGradePool.length || gradePoolSize,
        gameSize: effectiveGameSize,
        gameCount: generatedAlternativaGames.length,
        useDisjoint: inputMode === 'estrategia',
        games: generatedAlternativaGames.map((g) => g.nums),
        poolNums: comparisonPool,
      }),
    [
      isSurpresinha,
      activeGradePool.length,
      gradePoolSize,
      effectiveGameSize,
      generatedAlternativaGames,
      inputMode,
      comparisonPool,
    ]
  );

  const simulationResults = useMemo(() => {
    const totalInvestment =
      generatedAlternativaGames.length * activeDraws.length * 1.0;
    let totalPrizesPaid = 0;
    const hitStats: Record<number, number> = { 20: 0, 19: 0, 18: 0, 17: 0 };

    const perGameStats = new Map<
      string,
      { avgHits: number; minHits: number; maxHits: number; totalPrize: number; premiados: number }
    >();

    for (const game of generatedAlternativaGames) {
      perGameStats.set(game.id, {
        avgHits: 0,
        minHits: activeDraws.length > 0 ? 20 : 0,
        maxHits: 0,
        totalPrize: 0,
        premiados: 0,
      });
    }

    const drawStamp = new Int32Array(TOTAL_NUMBERS);
    const drawCount = activeDraws.length;

    for (let gIdx = 0; gIdx < generatedAlternativaGames.length; gIdx++) {
      const game = generatedAlternativaGames[gIdx];
      let sumHits = 0;
      let minH = drawCount > 0 ? 20 : 0;
      let maxH = 0;
      let gamePrize = 0;
      let premiados = 0;

      // Fast lookup per game across draws by marking game numbers once
      const token = gIdx + 1;
      for (let k = 0; k < game.nums.length; k++) {
        drawStamp[game.nums[k]] = token;
      }

      for (let dIdx = 0; dIdx < drawCount; dIdx++) {
        const dez = activeDraws[dIdx].dezenas;
        let hits = 0;
        for (let k = 0; k < dez.length; k++) {
          if (drawStamp[dez[k]] === token) hits++;
        }
        sumHits += hits;
        if (hits < minH) minH = hits;
        if (hits > maxH) maxH = hits;
        if (hits >= 17) {
          hitStats[hits] = (hitStats[hits] || 0) + 1;
          const prize = getAlternativaPrize(game.nums.length, hits);
          if (prize > 0) {
            totalPrizesPaid += prize;
            gamePrize += prize;
            premiados++;
          }
        }
      }

      perGameStats.set(game.id, {
        avgHits: activeDraws.length > 0 ? sumHits / activeDraws.length : 0,
        minHits: minH,
        maxHits: maxH,
        totalPrize: gamePrize,
        premiados,
      });
    }

    const netProfit = totalPrizesPaid - totalInvestment;
    const roi = totalInvestment > 0 ? (totalPrizesPaid / totalInvestment) * 100 : 0;

    return {
      totalDraws: activeDraws.length,
      totalInvestment,
      totalPrizesPaid,
      netProfit,
      roi,
      hitStats,
      perGameStats,
    };
  }, [activeDraws, generatedAlternativaGames]);

  const plottedGameSet = useMemo(
    () => (plottedGame ? new Set<number>(plottedGame.nums) : null),
    [plottedGame]
  );

  useEffect(() => {
    if (
      plottedGame &&
      !generatedAlternativaGames.some((g) => g.id === plottedGame.id)
    ) {
      setPlottedGame(null);
    }
  }, [generatedAlternativaGames, plottedGame]);

  function handleToggleCellInGrade(n: number) {
    setInspectedNum(n);
    const base = isCustomPool ? customPool : autoGradePool;
    const nextSet = new Set(base);
    if (nextSet.has(n)) {
      if (nextSet.size <= effectiveGameSize) {
        onNotify(
          `A grade precisa manter pelo menos ${effectiveGameSize} dezenas (tamanho atual do jogo).`,
          'warning'
        );
        return;
      }
      nextSet.delete(n);
    } else {
      nextSet.add(n);
    }
    const nextArr = Array.from(nextSet).sort((a, b) => a - b);
    setIsCustomPool(true);
    setCustomPool(nextArr);
    setGradePoolSize(nextArr.length);
  }

  function handleApplyImportGames() {
    const parsed = parseLinesToGames(importText);
    if (parsed.length === 0) {
      onNotify(
        'Cole ao menos 1 jogo com 50 a 90 dezenas válidas (00 a 99) por linha.',
        'warning'
      );
      return;
    }
    const items: AlternativaGameItem[] = parsed.map((nums, idx) => ({
      id: `alt-imp-${Date.now()}-${idx}`,
      titulo: `Importado #${idx + 1} (${nums.length} nº)`,
      nums,
    }));
    setImportedGames(items);
    setGameDezenasSize(clampInt(items[0].nums.length, 50, 90, 65));
    setPlottedGame(items[0]);
    onNotify(`${items.length} jogo(s) carregado(s) para análise na Alternativa.`, 'success');
  }

  function handleSaveAllAlternativaGames() {
    if (generatedAlternativaGames.length === 0) return;
    const poolContext = hasImportedGames
      ? 'importado'
      : isSurpresinha
        ? 'Surpresinha 100 nº'
        : `grade ${activeGradePool.length} nº`;
    const toSave = generatedAlternativaGames.map((g) => ({
      titulo: g.titulo,
      nums: g.nums,
      origem: 'manual' as SavedGameOrigin,
      nota: `Alternativa (${g.nums.length} dezenas/jogo · ${poolContext})`,
    }));
    onSaveManyGames(toSave);
    onNotify(`${toSave.length} jogos da Alternativa salvos em Meus Jogos.`, 'success');
  }

  function getHeatmapClass(n: number): string {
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
      if (stat.atraso === 0) return 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#15803D] dark:text-emerald-400 border-[#86EFAC] dark:border-emerald-700/70';
      if (ratio >= 0.7) return 'bg-[#9A3412] text-white border-[#7C2D12]';
      if (ratio >= 0.42) return 'bg-[#FDBA74] dark:bg-orange-800/80 text-[#431407] dark:text-orange-100 border-[#FB923C] dark:border-orange-600';
      return 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800';
    }
    if (stat.zeroScore >= 75) return 'bg-[#1D4ED8] text-white border-[#1E40AF]';
    if (stat.zeroScore >= 56) return 'bg-[#93C5FD] dark:bg-blue-800/80 text-[#1E3A8A] dark:text-blue-100 border-[#60A5FA] dark:border-blue-600';
    if (stat.zeroScore >= 38) return 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1E40AF] dark:text-blue-300 border-[#BFDBFE] dark:border-blue-800/70';
    return 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200 dark:border-slate-800';
  }

  function getCellVisual(n: number): { bg: string; sub: string } {
    const stat = analysis.numberStats[n];
    const sub =
      gridView === 'freq'
        ? `${stat.freq}×`
        : gridView === 'atraso'
          ? stat.atraso === 0
            ? 'últ.'
            : `${stat.atraso}a`
          : `${stat.zeroScore}`;

    const inLatest = showLatestDraw && latestDrawSet.has(n);
    const inPlotted = plottedGameSet ? plottedGameSet.has(n) : activeGradeSet.has(n);

    if (showLatestDraw && latestDrawSet.size > 0) {
      if (inLatest && inPlotted) {
        return {
          bg: 'bg-[#15803D] text-white border-[#166534] ring-1 ring-inset ring-emerald-200 font-extrabold',
          sub,
        };
      }
      if (inLatest) {
        return {
          bg: 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#14532D] dark:text-emerald-200 border-[#22C55E]',
          sub,
        };
      }
      if (inPlotted) {
        return {
          bg: 'bg-[#EA6A00] text-white border-[#C95800]',
          sub,
        };
      }
      return { bg: 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200/80 dark:border-slate-800/80', sub };
    }

    if (plottedGameSet) {
      return inPlotted
        ? { bg: 'bg-[#EA6A00] text-white border-[#C95800]', sub }
        : { bg: 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200/80 dark:border-slate-800/80', sub };
    }

    if (isCustomPool) {
      return activeGradeSet.has(n)
        ? { bg: 'bg-[#EA6A00] text-white border-[#C95800]', sub }
        : { bg: 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200/80 dark:border-slate-800/80', sub };
    }

    return {
      bg: activeGradeSet.has(n)
        ? getHeatmapClass(n)
        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200/80 dark:border-slate-800/80',
      sub,
    };
  }

  const inspectedStat = inspectedNum !== null ? analysis.numberStats[inspectedNum] : null;
  const activeCostPerDraw = generatedAlternativaGames.length * 1.0;

  const gameSizeSummary = useMemo(() => {
    const sizes = generatedAlternativaGames.map((g) => g.nums.length);
    if (sizes.length === 0) {
      return { min: effectiveGameSize, max: effectiveGameSize, uniform: true };
    }
    const min = Math.min(...sizes);
    const max = Math.max(...sizes);
    return { min, max, uniform: min === max };
  }, [generatedAlternativaGames, effectiveGameSize]);

  return (
    <div className="space-y-6">
      {/* TOP CONTROL BAR + WINDOW KPI STRIP */}
      <section
        aria-labelledby="alternativa-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1
              id="alternativa-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Loterias Alternativa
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
                  <span aria-hidden="true"> · </span>
                  Jogos de 50 a 90 dezenas (R$ 1,00/aposta)
                </>
              ) : isLoading ? (
                'Carregando histórico oficial da Lotomania…'
              ) : (
                'Monte grades de até 100 dezenas e simule jogos de 50 a 90 dezenas com premiação Alternativa.'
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

        {/* 4-column KPI strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 pt-1">
          <div className="py-3 pr-3 sm:pr-4 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800 min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Grade / Dezenas por jogo
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
              {hasImportedGames ? 'Import.' : isSurpresinha ? 100 : activeGradePool.length}{' '}
              <span className="text-slate-300 font-normal">/</span>{' '}
              {gameSizeSummary.uniform
                ? gameSizeSummary.min
                : `${gameSizeSummary.min}–${gameSizeSummary.max}`}
            </div>
            <div className="text-[11px] text-slate-400">
              {hasImportedGames
                ? `${generatedAlternativaGames.length} jogo(s) colado(s)`
                : isSurpresinha
                  ? 'Surpresinha (00–99) · 50–90 jogo'
                  : '50–100 grade · 50–90 jogo'}
            </div>
          </div>

          <div className="py-3 pl-3 sm:pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Custo por concurso
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
              {formatCurrencyBRL(activeCostPerDraw)}
            </div>
            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
              {generatedAlternativaGames.length} jogos × R$ 1,00
            </div>
          </div>

          <div className="py-3 pr-3 sm:pr-4 lg:px-4 border-r border-slate-200 dark:border-slate-800 min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Prêmios acumulados ({simulationResults.totalDraws} conc.)
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#15803D] dark:text-emerald-400">
              {formatCurrencyBRL(simulationResults.totalPrizesPaid)}
            </div>
            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
              20 pts: {simulationResults.hitStats[20] || 0}× · 19 pts:{' '}
              {simulationResults.hitStats[19] || 0}×
            </div>
          </div>

          <div className="py-3 pl-3 sm:pl-4 min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Retorno financeiro (ROI)
            </div>
            <div
              className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold ${
                simulationResults.netProfit >= 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
              }`}
            >
              {simulationResults.roi.toFixed(1).replace('.', ',')}%
            </div>
            <div
              className={`text-[11px] font-mono tabular-nums ${
                simulationResults.netProfit >= 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-400'
              }`}
            >
              Líq.: {formatCurrencyBRL(simulationResults.netProfit)}
            </div>
          </div>
        </div>
      </section>

      {/* LOADING / EMPTY GUARD */}
      {isLoading && effectiveAllDraws.length === 0 ? (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
          <Loader2
            className="h-6 w-6 animate-spin text-[#EA6A00] dark:text-orange-400 mx-auto"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-[#141923] dark:text-slate-100">
            Carregando histórico oficial para simulação da Alternativa…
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
            Conecte-se à internet e clique em &ldquo;Carregar histórico oficial&rdquo; para analisar e simular seus jogos da Alternativa.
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
          {/* MAIN 2-COLUMN SPLIT: 10×10 INTERACTIVE GRID + ALTERNATIVA CONFIGURATION */}
          <div
            ref={gridRef}
            className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-6 items-start"
          >
            {/* LEFT: 10×10 INTERACTIVE GRADE */}
            <section
              aria-labelledby="alt-grade-heading"
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2
                  id="alt-grade-heading"
                  className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100"
                >
                  Grade das dezenas (00–99)
                </h2>

                <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0">
                  <div
                    role="radiogroup"
                    aria-label="Critério de ordenação da grade"
                    className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 shrink-0"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'freq'}
                      onClick={() => setGridView('freq')}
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
                      onClick={() => setGridView('atraso')}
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
                      onClick={() => setGridView('zero')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'zero'
                          ? 'bg-[#1D4ED8] text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#1D4ED8]'
                      }`}
                    >
                      <Target className="h-3 w-3" aria-hidden="true" />
                      Frias
                    </button>
                  </div>

                  {/* Latest contest quick toggle */}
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
                    title={
                      latestDraw
                        ? `Destacar em verde as 20 dezenas do concurso ${latestDraw.concurso} (${latestDraw.data})`
                        : 'Carregar e destacar o último concurso oficial'
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums disabled:opacity-55 ${
                      showLatestDraw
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

                  {/* Quadrant dividers */}
                  <div
                    role="radiogroup"
                    aria-label="Divisão de quadrantes na grade"
                    className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 shrink-0"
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

              {(plottedGame || (showLatestDraw && latestDraw) || isCustomPool) && (
                <div className="mt-3 p-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1 text-xs">
                  {showLatestDraw && latestDraw && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#14532D] dark:text-emerald-200 font-semibold">
                        Concurso {latestDraw.concurso} ({latestDraw.data}) · 20 dezenas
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
                  {plottedGame && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#B04A00] dark:text-orange-300 truncate">
                        Visualizando: {plottedGame.titulo} ({plottedGame.nums.length} dezenas)
                      </span>
                      <button
                        type="button"
                        onClick={() => setPlottedGame(null)}
                        className="text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white underline underline-offset-2 shrink-0"
                      >
                        Voltar para grade ({activeGradePool.length})
                      </button>
                    </div>
                  )}
                  {isCustomPool && !plottedGame && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#141923] dark:text-slate-100">
                        Grade personalizada manualmente ({customPool.length} dezenas)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomPool(false);
                          setGradePoolSize(Math.max(85, gameDezenasSize));
                        }}
                        className="text-[#B04A00] dark:text-orange-300 hover:underline underline-offset-2 shrink-0"
                      >
                        Restaurar automática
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
                  const { bg, sub } = getCellVisual(n);
                  const isInspected = inspectedNum === n;

                  return (
                    <button
                      key={n}
                      type="button"
                      onMouseEnter={() => setInspectedNum(n)}
                      onClick={() => handleToggleCellInGrade(n)}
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
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#EA6A00]" />
                  {plottedGame ? `No jogo (${plottedGame.nums.length})` : `Na grade (${activeGradePool.length})`}
                </span>
                {showLatestDraw && latestDraw && (
                  <span className="inline-flex items-center gap-1 font-medium text-[#15803D] dark:text-emerald-400">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[#15803D]" />
                    Conc. {latestDraw.concurso} (20 nº)
                  </span>
                )}
                <span>Toque na dezena para incluir ou remover da grade</span>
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

              {/* Selected grade numbers field with Copiar / WhatsApp / .txt / Salvar */}
              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <label
                    htmlFor="alt-grade-numbers-field"
                    className="text-xs font-semibold text-[#141923] dark:text-slate-100 tabular-nums"
                  >
                    {plottedGame
                      ? `Dezenas no jogo (${displayedGradeNums.length})`
                      : `Dezenas na grade (${displayedGradeNums.length})`}
                  </label>
                  <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0">
                    <button
                      type="button"
                      disabled={displayedGradeNums.length === 0}
                      onClick={() =>
                        onCopyText(
                          formatGameList(displayedGradeNums),
                          `${displayedGradeNums.length} dezenas copiadas.`
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      Copiar
                    </button>
                    <button
                      type="button"
                      disabled={displayedGradeNums.length === 0}
                      onClick={() => {
                        const title = plottedGame
                          ? `Alternativa · ${plottedGame.titulo} (${displayedGradeNums.length} nº)`
                          : `Grade Alternativa (${displayedGradeNums.length} dezenas)`;
                        const waText = [
                          `*${title}*`,
                          `Dezenas (${displayedGradeNums.length}):`,
                          formatGameList(displayedGradeNums),
                        ].join('\n');
                        onCopyText(
                          waText,
                          'Dezenas formatadas para WhatsApp copiadas.'
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="h-3 w-3" aria-hidden="true" />
                      WhatsApp
                    </button>
                    <button
                      type="button"
                      disabled={displayedGradeNums.length === 0}
                      onClick={() => {
                        const title = plottedGame
                          ? `Alternativa · ${plottedGame.titulo} (${displayedGradeNums.length} nº)`
                          : `Grade Alternativa (${displayedGradeNums.length} dezenas)`;
                        const content = buildGamesExportText(
                          'SISTEMA LOTOMANIA — GRADE ALTERNATIVA',
                          [
                            {
                              titulo: title,
                              nums: displayedGradeNums,
                              nota: plottedGame
                                ? `Jogo Alternativa (${displayedGradeNums.length} nº)`
                                : isCustomPool
                                  ? `Grade personalizada (${displayedGradeNums.length} nº)`
                                  : `Grade automática (${displayedGradeNums.length} nº)`,
                            },
                          ]
                        );
                        const filename = `lotomania-alternativa-${
                          plottedGame ? 'jogo' : 'grade'
                        }-${displayedGradeNums.length}n.txt`;
                        downloadTextFile(filename, content);
                        onNotify(`Arquivo ${filename} baixado.`, 'success');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      .txt
                    </button>
                    <button
                      type="button"
                      disabled={displayedGradeNums.length === 0}
                      onClick={() => {
                        const title = plottedGame
                          ? `Alternativa · ${plottedGame.titulo} (${displayedGradeNums.length} nº)`
                          : `Grade Alternativa (${displayedGradeNums.length} nº)`;
                        const nota = plottedGame
                          ? `Alternativa (${displayedGradeNums.length} nº)`
                          : isCustomPool
                            ? `Grade Alternativa personalizada (${displayedGradeNums.length} nº)`
                            : `Grade Alternativa automática (${displayedGradeNums.length} nº)`;
                        onSaveGame(title, displayedGradeNums, 'manual', nota);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                      Salvar
                    </button>
                  </div>
                </div>

                <textarea
                  id="alt-grade-numbers-field"
                  readOnly
                  rows={displayedGradeNums.length > 50 ? 4 : 3}
                  value={
                    displayedGradeNums.length > 0
                      ? formatGameList(displayedGradeNums)
                      : ''
                  }
                  placeholder="Nenhuma dezena na grade."
                  onFocus={(e) => {
                    if (displayedGradeNums.length > 0) e.currentTarget.select();
                  }}
                  aria-label="Dezenas da grade na página Alternativa"
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums leading-relaxed bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] resize-none"
                />
              </div>

              {/* Top 15 Hot vs Cold quick strip */}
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
                </div>

                <div className="pl-3 sm:pl-4 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-2">
                    <span className="text-[11px] sm:text-xs font-bold text-[#1D4ED8] dark:text-blue-400 inline-flex items-center gap-1">
                      <Snowflake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Top 15 frias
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
              </div>
            </section>

            {/* RIGHT: ALTERNATIVA CONFIGURATION */}
            <section
              aria-labelledby="alt-config-heading"
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
            >
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2
                  id="alt-config-heading"
                  className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100"
                >
                  Configuração da Alternativa
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Escolha a grade base (50–100), dezenas por jogo (50–90) ou importe jogos prontos.
                </p>
              </div>

              {/* Input mode tabs */}
              <div
                role="tablist"
                aria-label="Modo de criação de jogos Alternativa"
                className="grid grid-cols-3 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'estrategia'}
                  onClick={() => {
                    setInputMode('estrategia');
                    setImportedGames(null);
                  }}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    inputMode === 'estrategia'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Da grade
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'surpresinha'}
                  onClick={() => {
                    setInputMode('surpresinha');
                    setImportedGames(null);
                  }}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    inputMode === 'surpresinha'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Surpresinha
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'importar'}
                  onClick={() => setInputMode('importar')}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    inputMode === 'importar'
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Importar / Digitar
                </button>
              </div>

              {inputMode !== 'importar' ? (
                <div className="space-y-4">
                  {/* Dezenas na grade */}
                  {isSurpresinha ? (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                      <span>Grade ativa (Surpresinha):</span>
                      <strong className="font-mono text-[#141923] dark:text-slate-100">100 dezenas (00–99)</strong>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="alt-grade-input"
                          className="text-xs font-semibold text-[#141923] dark:text-slate-100"
                        >
                          Dezenas na grade (50–100)
                        </label>
                        <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
                          <button
                            type="button"
                            onClick={() => {
                              const currentLen = activeGradePool.length || gradePoolSize;
                              const next = Math.max(50, Math.max(gameDezenasSize, currentLen - 1));
                              setIsCustomPool(false);
                              setGradePoolSize(next);
                            }}
                            disabled={(activeGradePool.length || gradePoolSize) <= Math.max(50, gameDezenasSize)}
                            aria-label="Diminuir dezenas na grade"
                            className="px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <input
                            id="alt-grade-input"
                            type="number"
                            min={50}
                            max={100}
                            value={activeGradePool.length}
                            onChange={(e) => {
                              const v = clampInt(Number(e.target.value), 50, 100, 85);
                              setIsCustomPool(false);
                              setGradePoolSize(Math.max(v, gameDezenasSize));
                            }}
                            className="w-12 py-1 text-center text-sm font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const currentLen = activeGradePool.length || gradePoolSize;
                              const next = Math.min(100, currentLen + 1);
                              setIsCustomPool(false);
                              setGradePoolSize(next);
                            }}
                            disabled={(activeGradePool.length || gradePoolSize) >= 100}
                            aria-label="Aumentar dezenas na grade"
                            className="px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={100}
                        value={activeGradePool.length}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setIsCustomPool(false);
                          setGradePoolSize(Math.max(val, gameDezenasSize));
                        }}
                        className="w-full accent-[#EA6A00]"
                      />
                      <div className="rounded-lg border border-[#FED7AA] dark:border-orange-800/70 bg-[#FFF4EB]/65 dark:bg-orange-950/30 p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#9A3412] dark:text-orange-300">
                            <Sparkles className="h-3.5 w-3.5 text-[#EA6A00] dark:text-orange-400 shrink-0" aria-hidden="true" />
                            Base: Últimos 5 concursos + atrasadas
                          </span>
                          <span className="text-[10px] font-mono font-semibold text-[#9A3412] dark:text-orange-300 tabular-nums">
                            85 nº → 20 pts em 1/38
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyLast5PlusOverdueGrade(80)}
                            disabled={effectiveAllDraws.length === 0}
                            title="Usar todas as dezenas dos últimos 5 concursos (~67–70) e completar até 80 com as mais atrasadas"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] hover:bg-orange-50 dark:hover:bg-orange-950/45 border border-[#FDBA74] disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors tabular-nums"
                          >
                            Últ. 5 + atrasadas (80 nº)
                          </button>
                          <button
                            type="button"
                            onClick={() => applyLast5PlusOverdueGrade(85)}
                            disabled={effectiveAllDraws.length === 0}
                            title="Usar todas as dezenas dos últimos 5 concursos (~67–70) e completar até 85 com 15+ atrasadas (chance de 20 na grade salta de 1/3.311 para 1/38)"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors tabular-nums"
                          >
                            Últ. 5 + atrasadas (85 nº)
                          </button>
                          {isCustomPool &&
                            activeGradePool.length >= 50 &&
                            activeGradePool.length < 85 && (
                              <button
                                type="button"
                                onClick={expandCustomPoolTo85}
                                title={`Completar sua grade atual (${activeGradePool.length} nº) até 85 dezenas com as mais atrasadas de fora`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 rounded-md transition-colors tabular-nums"
                              >
                                Completar p/ 85 (+{85 - activeGradePool.length} atrasadas)
                              </button>
                            )}
                        </div>
                        <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug">
                          Pega ~67–70 dezenas dos últimos 5 concursos e completa com 10–15 das mais atrasadas. Em 85 nº, todas as 20 sorteadas cabem em 1 a cada 38 concursos (vs. 1/3.311 em 70 nº).
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Dezenas por jogo */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="alt-size-input"
                        className="text-xs font-semibold text-[#141923] dark:text-slate-100"
                      >
                        Dezenas por jogo (50–90)
                      </label>
                      <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
                        <button
                          type="button"
                          onClick={() => setGameDezenasSize((v) => Math.max(50, v - 1))}
                          disabled={gameDezenasSize <= 50}
                          aria-label="Diminuir dezenas por jogo"
                          className="px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                        >
                          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <input
                          id="alt-size-input"
                          type="number"
                          min={50}
                          max={90}
                          value={gameDezenasSize}
                          onChange={(e) => {
                            const v = clampInt(Number(e.target.value), 50, 90, 65);
                            setGameDezenasSize(v);
                            if (v > gradePoolSize) {
                              setIsCustomPool(false);
                              setGradePoolSize(v);
                            }
                          }}
                          className="w-12 py-1 text-center text-sm font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = Math.min(90, gameDezenasSize + 1);
                            setGameDezenasSize(next);
                            if (next > gradePoolSize) {
                              setIsCustomPool(false);
                              setGradePoolSize(next);
                            }
                          }}
                          disabled={gameDezenasSize >= 90}
                          aria-label="Aumentar dezenas por jogo"
                          className="px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_GAME_SIZES.map((sz) => {
                        const active = gameDezenasSize === sz;
                        return (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => {
                              setGameDezenasSize(sz);
                              if (sz > gradePoolSize) {
                                setIsCustomPool(false);
                                setGradePoolSize(sz);
                              }
                            }}
                            className={`px-2 py-1 rounded-md text-xs font-mono font-semibold tabular-nums border transition-colors ${
                              active
                                ? 'bg-[#EA6A00] text-white border-[#EA6A00]'
                                : 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                            }`}
                          >
                            {sz}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Simulador mínimo e máximo de jogos para premiar */}
                  <div
                    aria-label="Simulador mínimo e máximo de jogos para premiar"
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/65 p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-xs font-bold text-[#141923] dark:text-slate-100">
                          Simulador: jogos para premiar (mín. e máx.)
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Grade {minMaxSim.gradeSize} nº · {minMaxSim.gameSize} nº/jogo (exclui{' '}
                          {minMaxSim.excludedPerGame} nº) · {minMaxSim.trials} sorteios simulados
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSimSeed((s) => s + 1)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        Simular
                      </button>
                    </div>

                    <div
                      role="radiogroup"
                      aria-label="Cenário do simulador de jogos"
                      className="grid grid-cols-2 p-0.5 bg-slate-200/70 dark:bg-slate-700/70 rounded-md text-[11px]"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={simScope === 'grade20'}
                        onClick={() => setSimScope('grade20')}
                        className={`py-1 px-2 rounded font-semibold transition-colors ${
                          simScope === 'grade20'
                            ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                        }`}
                      >
                        Se 20 na grade ({minMaxSim.gradeSize})
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={simScope === 'universo100'}
                        onClick={() => setSimScope('universo100')}
                        className={`py-1 px-2 rounded font-semibold transition-colors ${
                          simScope === 'universo100'
                            ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                        }`}
                      >
                        Sorteio geral (100 nº)
                      </button>
                    </div>

                    <div className="overflow-x-auto max-w-full bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-md">
                      <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-sans text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/60">
                            <th className="py-1.5 px-2 text-left font-semibold">Prêmio</th>
                            <th className="py-1.5 px-1.5 text-right font-semibold">Mín.</th>
                            <th className="py-1.5 px-1.5 text-right font-semibold">Méd.</th>
                            <th className="py-1.5 px-1.5 text-right font-semibold">Máx.</th>
                            <th className="py-1.5 px-2 text-right font-semibold">
                              {simScope === 'grade20' ? '1 jogo' : 'Na grade'}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {minMaxSim.tiers
                            .filter((t) => t.isPaid)
                            .map((tier) => {
                              const oneIn =
                                tier.singleGameProb > 0
                                  ? Math.round(1 / tier.singleGameProb)
                                  : Infinity;
                              const canApplyMax = tier.maxGames <= 200;
                              const canApplyMin = tier.minGames <= 200;
                              return (
                                <tr key={tier.hits} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70">
                                  <td className="py-1.5 px-2 font-sans">
                                    <span className="font-mono font-bold text-[#141923] dark:text-slate-100">
                                      {tier.hits} pts
                                    </span>
                                    <span className="block text-[10px] text-[#15803D] dark:text-emerald-400 font-mono">
                                      {formatCurrencyBRL(tier.prizeValue)}
                                    </span>
                                  </td>
                                  <td className="py-1.5 px-1.5 text-right">
                                    {canApplyMin ? (
                                      <button
                                        type="button"
                                        onClick={() => setGameCount(tier.minGames)}
                                        title={`Aplicar ${tier.minGames} jogo(s)`}
                                        className="font-bold text-[#141923] dark:text-slate-100 hover:text-[#EA6A00] underline decoration-dotted underline-offset-2"
                                      >
                                        {tier.minGames.toLocaleString('pt-BR')}
                                      </button>
                                    ) : (
                                      <span className="font-bold text-[#141923] dark:text-slate-100">
                                        {tier.minGames.toLocaleString('pt-BR')}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-1.5 text-right text-slate-600 dark:text-slate-300">
                                    {tier.avgGames.toLocaleString('pt-BR')}
                                  </td>
                                  <td className="py-1.5 px-1.5 text-right">
                                    {canApplyMax ? (
                                      <button
                                        type="button"
                                        onClick={() => setGameCount(tier.maxGames)}
                                        title={`Aplicar ${tier.maxGames} jogo(s)`}
                                        className={`font-bold underline decoration-dotted underline-offset-2 ${
                                          tier.guaranteedMaxGames !== null
                                            ? 'text-[#15803D] dark:text-emerald-400'
                                            : 'text-[#141923] dark:text-slate-100 hover:text-[#EA6A00]'
                                        }`}
                                      >
                                        {tier.maxGames.toLocaleString('pt-BR')}
                                      </button>
                                    ) : (
                                      <span className="font-bold text-[#141923] dark:text-slate-100">
                                        {tier.maxGames.toLocaleString('pt-BR')}
                                      </span>
                                    )}
                                    {tier.guaranteedMaxGames !== null && (
                                      <span className="block text-[9px] font-sans font-semibold text-[#15803D] dark:text-emerald-400">
                                        100% gar.
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-2 text-right text-[10px] text-slate-500 dark:text-slate-400">
                                    {simScope === 'grade20' ? (
                                      <>
                                        <span>
                                          {(tier.singleGameProb * 100)
                                            .toFixed(tier.singleGameProb >= 0.1 ? 1 : 2)
                                            .replace('.', ',')}
                                          %
                                        </span>
                                        {Number.isFinite(oneIn) && (
                                          <span className="block text-[9px] text-slate-400">
                                            1 em {oneIn.toLocaleString('pt-BR')}
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      <>
                                        <span>
                                          {(tier.gradeCaptureProb * 100)
                                            .toFixed(tier.gradeCaptureProb >= 0.1 ? 1 : 2)
                                            .replace('.', ',')}
                                          %
                                        </span>
                                        {minMaxSim.historicalDrawsCount > 0 && (
                                          <span className="block text-[9px] text-slate-400">
                                            {tier.historicalPoolCaptures}/
                                            {minMaxSim.historicalDrawsCount} conc.
                                          </span>
                                        )}
                                      </>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="tabular-nums">
                        Qualquer prêmio (≥{minMaxSim.lowestPaidTier} pts):{' '}
                        <strong className="text-[#141923] dark:text-slate-100">
                          mín. {minMaxSim.anyPaidMinGames.toLocaleString('pt-BR')}
                        </strong>{' '}
                        ·{' '}
                        <strong
                          className={
                            minMaxSim.anyPaidGuaranteedMax !== null
                              ? 'text-[#15803D] dark:text-emerald-400'
                              : 'text-[#141923] dark:text-slate-100'
                          }
                        >
                          máx. {minMaxSim.anyPaidMaxGames.toLocaleString('pt-BR')} jogos
                        </strong>
                        {minMaxSim.anyPaidGuaranteedMax !== null ? ' (100% garantido)' : ''}
                      </span>
                      {minMaxSim.anyPaidMaxGames <= 200 && (
                        <button
                          type="button"
                          onClick={() => setGameCount(minMaxSim.anyPaidMaxGames)}
                          className="px-2 py-0.5 font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded transition-colors whitespace-nowrap shrink-0"
                        >
                          Aplicar {minMaxSim.anyPaidMaxGames}{' '}
                          {minMaxSim.anyPaidMaxGames === 1 ? 'jogo' : 'jogos'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Quantidade de jogos */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="alt-game-count-input"
                        className="text-xs font-semibold text-[#141923] dark:text-slate-100"
                      >
                        Quantidade de jogos
                      </label>
                      <div className="inline-flex items-center gap-2">
                        <input
                          id="alt-game-count-input"
                          type="number"
                          min={1}
                          max={200}
                          value={gameCount}
                          onChange={(e) =>
                            setGameCount(clampInt(Number(e.target.value), 1, 200, 10))
                          }
                          className="w-14 py-0.5 text-center text-xs font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                        />
                        <span className="font-mono text-xs font-bold text-[#141923] dark:text-slate-100 tabular-nums">
                          ({formatCurrencyBRL(gameCount)})
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[1, 5, 10, 15, 20, 30, 50].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setGameCount(cnt)}
                          className={`px-2.5 py-1 rounded-md text-xs font-mono font-semibold tabular-nums border transition-colors ${
                            gameCount === cnt
                              ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] border-[#141923] dark:border-slate-100'
                              : 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                          }`}
                        >
                          {cnt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Garantia em tempo real para (Dezenas na grade + Dezenas/jogo + Total de jogos) */}
                  <div
                    aria-label="Garantia para a combinação atual"
                    className={`rounded-lg border p-3 space-y-2.5 ${
                      currentGuarantee.guaranteedPrizeInGrade > 0
                        ? 'border-[#86EFAC] dark:border-emerald-700/70 bg-[#F0FDF4]/70 dark:bg-emerald-950/35'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/65'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#141923] dark:text-slate-100">
                          <ShieldCheck
                            className={`h-3.5 w-3.5 shrink-0 ${
                              currentGuarantee.guaranteedPrizeInGrade > 0
                                ? 'text-[#15803D] dark:text-emerald-400'
                                : 'text-[#EA6A00] dark:text-orange-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {currentGuarantee.useDisjoint
                              ? currentGuarantee.guaranteedPrizeInGrade > 0
                                ? `Prêmio garantido na grade: ${currentGuarantee.guaranteedMinHitsInGrade}+ acertos (${formatCurrencyBRL(currentGuarantee.guaranteedPrizeInGrade)} mín.)`
                                : `Garantia na grade: mínimo de ${currentGuarantee.guaranteedMinHitsInGrade} acertos`
                              : 'Cobertura atual (Surpresinha)'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                          {currentGuarantee.useDisjoint ? (
                            <>
                              Com <strong>{currentGuarantee.gameCount}</strong>{' '}
                              {currentGuarantee.gameCount === 1 ? 'jogo' : 'jogos'} de{' '}
                              <strong>{currentGuarantee.gameSize}</strong> nº na grade de{' '}
                              <strong>{currentGuarantee.gradeSize}</strong> nº (se as 20 sorteadas caírem na grade).
                              {currentGuarantee.excludedPerGame > 0 &&
                                ` ${currentGuarantee.disjointGamesUsed} de ${currentGuarantee.maxDisjointGames} exclusões disjuntas ativas.`}
                            </>
                          ) : (
                            <>
                              {currentGuarantee.gameCount}{' '}
                              {currentGuarantee.gameCount === 1 ? 'jogo aleatório' : 'jogos aleatórios'}{' '}
                              de <strong>{currentGuarantee.gameSize}</strong> nº em 100 dezenas (piso por jogo:{' '}
                              {currentGuarantee.guaranteedMinHitsUniversal} pts). Use &ldquo;Da grade&rdquo; para garantia combinatória.
                            </>
                          )}
                        </p>
                      </div>

                      {currentGuarantee.nextGuaranteeTarget && (
                        <button
                          type="button"
                          onClick={() =>
                            setGameCount(currentGuarantee.nextGuaranteeTarget!.totalGamesNeeded)
                          }
                          className="px-2 py-1 text-[11px] font-semibold text-[#15803D] dark:text-emerald-400 bg-white dark:bg-[#131924] hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          Garantir {currentGuarantee.nextGuaranteeTarget.hits} pts (
                          {currentGuarantee.nextGuaranteeTarget.totalGamesNeeded} jogos)
                        </button>
                      )}
                    </div>

                    <div className="overflow-x-auto max-w-full bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-md">
                      <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-sans text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/60">
                            <th className="py-1.5 px-2 text-left font-semibold">Faixa</th>
                            <th className="py-1.5 px-1.5 text-right font-semibold">
                              Se 20 na grade ({currentGuarantee.gradeSize})
                            </th>
                            <th className="py-1.5 px-1.5 text-right font-semibold">
                              Sorteio geral
                            </th>
                            <th className="py-1.5 px-2 text-right font-semibold">
                              100% na grade
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {currentGuarantee.tiers.map((tier) => {
                            const fmtProb = (p: number, guaranteed: boolean) => {
                              if (guaranteed) return '100%';
                              if (p >= 0.1) return `${(p * 100).toFixed(1).replace('.', ',')}%`;
                              if (p >= 0.001) return `${(p * 100).toFixed(2).replace('.', ',')}%`;
                              if (p > 0) return '<0,1%';
                              return '0%';
                            };
                            return (
                              <tr
                                key={tier.hits}
                                className={
                                  tier.isGuaranteedInGrade && tier.isPaid
                                    ? 'bg-[#F0FDF4]/60 dark:bg-emerald-950/30'
                                    : !tier.isPaid
                                      ? 'text-slate-400'
                                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/70'
                                }
                              >
                                <td className="py-1.5 px-2 font-sans">
                                  <span
                                    className={`font-mono font-bold ${
                                      tier.isPaid ? 'text-[#141923] dark:text-slate-100' : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {tier.hits} pts
                                  </span>
                                  <span
                                    className={`block text-[10px] font-mono ${
                                      tier.isPaid ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-400'
                                    }`}
                                  >
                                    {tier.isPaid ? formatCurrencyBRL(tier.prizeValue) : 'Sem prêmio'}
                                  </span>
                                </td>
                                <td className="py-1.5 px-1.5 text-right">
                                  <span
                                    className={`font-bold ${
                                      tier.isGuaranteedInGrade
                                        ? 'text-[#15803D] dark:text-emerald-400'
                                        : tier.isPaid
                                          ? 'text-[#141923] dark:text-slate-100'
                                          : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {fmtProb(tier.grade20Prob, tier.isGuaranteedInGrade)}
                                  </span>
                                </td>
                                <td className="py-1.5 px-1.5 text-right">
                                  {fmtProb(
                                    tier.universo100Prob,
                                    tier.isGuaranteedInGrade &&
                                      currentGuarantee.gradeSize >= TOTAL_NUMBERS
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-right font-sans">
                                  {tier.isGuaranteedInGrade ? (
                                    <span className="font-semibold text-[#15803D] dark:text-emerald-400">
                                      Garantido
                                    </span>
                                  ) : tier.gamesNeededForGuarantee !== null &&
                                    tier.gamesNeededForGuarantee <= 200 ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setGameCount(tier.gamesNeededForGuarantee!)
                                      }
                                      className="font-semibold text-[#B04A00] dark:text-orange-300 hover:underline underline-offset-2"
                                    >
                                      +{tier.missingGamesForGuarantee} ({tier.gamesNeededForGuarantee}{' '}
                                      jogos)
                                    </button>
                                  ) : tier.gamesNeededForGuarantee !== null ? (
                                    <span className="text-slate-500 dark:text-slate-400 font-mono">
                                      {tier.gamesNeededForGuarantee} jogos
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Quick helpers */}
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
                    {volanteSelected.size >= 50 && (
                      <button
                        type="button"
                        onClick={() => {
                          const arr = Array.from(volanteSelected).sort((a, b) => a - b);
                          setIsCustomPool(true);
                          setCustomPool(arr);
                          setGradePoolSize(arr.length);
                          setGameDezenasSize(Math.min(gameDezenasSize, arr.length));
                        }}
                        className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                      >
                        Usar do volante ({volanteSelected.size})
                      </button>
                    )}
                    {fechamento && (
                      <button
                        type="button"
                        onClick={() => {
                          const arr = [...fechamento.dezenasEscolhidas].sort((a, b) => a - b);
                          if (arr.length >= 50) {
                            setIsCustomPool(true);
                            setCustomPool(arr);
                            setGradePoolSize(arr.length);
                            setGameDezenasSize((cur) => Math.min(cur, arr.length));
                          }
                        }}
                        className="hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                      >
                        Usar do fechamento ({fechamento.dezenasEscolhidas.length})
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setGenerationSeed((s) => s + 1);
                      onNotify(
                        `${gameCount} jogo(s) de ${effectiveGameSize} dezenas gerado(s) para a Alternativa.`,
                        'success'
                      );
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors"
                  >
                    <Dices className="h-4 w-4" aria-hidden="true" />
                    Gerar nova combinação ({gameCount} × {effectiveGameSize} nº)
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <label
                    htmlFor="alt-import-textarea"
                    className="block text-xs font-semibold text-[#141923] dark:text-slate-100"
                  >
                    Cole ou digite seus jogos (1 jogo por linha, 50 a 90 dezenas de 00 a 99)
                  </label>
                  <textarea
                    id="alt-import-textarea"
                    rows={6}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="Ex: 00 01 02 03 ... (50 a 90 dezenas por linha)"
                    className="w-full p-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleApplyImportGames}
                      disabled={!importText.trim()}
                      className="flex-1 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] disabled:opacity-45 rounded-lg transition-colors"
                    >
                      Analisar jogos colados
                    </button>
                    {importedGames && (
                      <button
                        type="button"
                        onClick={() => {
                          setImportedGames(null);
                          setInputMode('estrategia');
                        }}
                        className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* SIMULATION & PRIZE TABLE SECTION */}
          <section
            aria-labelledby="alt-sim-heading"
            className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2
                  id="alt-sim-heading"
                  className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
                >
                  Simulação histórica e tabela de premiações
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  Desempenho dos {generatedAlternativaGames.length} jogos nos últimos{' '}
                  {simulationResults.totalDraws.toLocaleString('pt-BR')} concursos · aposta fixa R$ 1,00.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveAllAlternativaGames}
                className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded-lg whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Salvar {generatedAlternativaGames.length} em Meus Jogos
              </button>
            </div>

            {/* 4-column hairline hit breakdown */}
            <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              {([20, 19, 18, 17] as const).map((hits, idx) => {
                const count = simulationResults.hitStats[hits] || 0;
                const unitPrize = gameSizeSummary.uniform
                  ? getAlternativaPrize(gameSizeSummary.min, hits)
                  : null;
                const borderCls =
                  idx < 2
                    ? 'border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800'
                    : idx === 2
                      ? 'border-r border-slate-200 dark:border-slate-800'
                      : '';
                const padCls =
                  idx === 0
                    ? 'pr-3 sm:pr-4'
                    : idx === 1
                      ? 'pl-3 sm:pl-4 lg:px-4'
                      : idx === 2
                        ? 'pr-3 sm:pr-4 lg:px-4'
                        : 'pl-3 sm:pl-4';
                return (
                  <div key={hits} className={`py-2 min-w-0 ${borderCls} ${padCls}`}>
                    <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                      {hits} acertos
                    </div>
                    <div
                      className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold ${
                        count > 0 && (unitPrize === null || unitPrize > 0)
                          ? 'text-[#15803D] dark:text-emerald-400'
                          : 'text-[#141923] dark:text-slate-100'
                      }`}
                    >
                      {count}×
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                      {unitPrize === null
                        ? 'Conforme tamanho do jogo'
                        : unitPrize > 0
                          ? `${formatCurrencyBRL(unitPrize)} / bilhete`
                          : 'Sem prêmio nesta faixa'}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Comparador automático de ROI por tamanho (50 a 90 dezenas) */}
            <div className="border-b border-slate-200 dark:border-slate-800 pb-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-[#141923] dark:text-slate-100 inline-flex items-center gap-1.5">
                    <TrendingUp className="h-3.5 w-3.5 text-[#EA6A00] dark:text-orange-400" aria-hidden="true" />
                    Comparador automático de ROI por tamanho (50 a 90 dezenas)
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    Testando {roiComparison.gameCount}{' '}
                    {roiComparison.gameCount === 1 ? 'jogo' : 'jogos'}/concurso na{' '}
                    {inputMode === 'surpresinha'
                      ? 'Surpresinha (100 nº)'
                      : `grade atual (${roiComparison.poolSize} nº)`}{' '}
                    nos últimos {roiComparison.drawsCount.toLocaleString('pt-BR')} concursos. Clique na linha para aplicar.
                  </p>
                </div>

                {(roiComparison.bestRoiSize !== null || roiComparison.mostFrequentSize !== null) && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {roiComparison.bestRoiSize !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          setGameDezenasSize(roiComparison.bestRoiSize!);
                          setInputMode((m) => (m === 'importar' ? 'estrategia' : m));
                        }}
                        className="px-2 py-1 rounded-md font-semibold bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#15803D] dark:text-emerald-400 border border-[#86EFAC] dark:border-emerald-700/70 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap"
                      >
                        Melhor ROI: {roiComparison.bestRoiSize} nº
                      </button>
                    )}
                    {roiComparison.mostFrequentSize !== null &&
                      roiComparison.mostFrequentSize !== roiComparison.bestRoiSize && (
                        <button
                          type="button"
                          onClick={() => {
                            setGameDezenasSize(roiComparison.mostFrequentSize!);
                            setInputMode((m) => (m === 'importar' ? 'estrategia' : m));
                          }}
                          className="px-2 py-1 rounded-md font-semibold bg-[#FFF4EB] dark:bg-orange-950/35 text-[#B04A00] dark:text-orange-300 border border-[#FED7AA] dark:border-orange-800/70 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 transition-colors whitespace-nowrap"
                        >
                          Mais prêmios: {roiComparison.mostFrequentSize} nº
                        </button>
                      )}
                  </div>
                )}
              </div>

              <div className="overflow-x-auto max-w-full">
                <table className="w-full text-xs border-collapse font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 text-left font-medium">Dezenas / jogo</th>
                      <th className="py-2 px-2.5 text-right font-medium">Conc. premiados</th>
                      <th className="py-2 px-2.5 text-right font-medium">Bilhetes (20/19/18/17)</th>
                      <th className="py-2 px-2.5 text-right font-medium">Retorno</th>
                      <th className="py-2 px-2.5 text-right font-medium">Líquido</th>
                      <th className="py-2 pl-2.5 text-right font-medium">ROI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {roiComparison.rows.map((row) => {
                      const isActive =
                        inputMode !== 'importar' && effectiveGameSize === row.gameSize;
                      const isBestRoi = roiComparison.bestRoiSize === row.gameSize;
                      const isMostFreq = roiComparison.mostFrequentSize === row.gameSize;

                      if (!row.eligible) {
                        return (
                          <tr key={row.gameSize} className="text-slate-400 bg-slate-50/40 dark:bg-slate-800/40">
                            <td className="py-2 pr-3 font-sans">
                              <span className="font-mono font-semibold">{row.gameSize}</span> dezenas
                            </td>
                            <td colSpan={5} className="py-2 px-2.5 text-right font-sans text-[11px]">
                              Grade atual tem {roiComparison.poolSize} nº ·{' '}
                              <button
                                type="button"
                                onClick={() => {
                                  setIsCustomPool(false);
                                  setGradePoolSize(row.gameSize);
                                  setGameDezenasSize(row.gameSize);
                                  setInputMode('estrategia');
                                }}
                                className="text-[#B04A00] dark:text-orange-300 hover:underline underline-offset-2 font-medium"
                              >
                                Expandir grade para {row.gameSize}
                              </button>
                            </td>
                          </tr>
                        );
                      }

                      return (
                        <tr
                          key={row.gameSize}
                          onClick={() => {
                            setGameDezenasSize(row.gameSize);
                            if (inputMode === 'importar') setInputMode('estrategia');
                          }}
                          className={`cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-[#FFF4EB]/80 dark:bg-orange-950/35 font-bold text-[#141923] dark:text-slate-100'
                              : isBestRoi
                                ? 'bg-[#F0FDF4]/55 dark:bg-emerald-950/30 hover:bg-[#F0FDF4] dark:hover:bg-emerald-950/50'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <td className="py-2 pr-3 font-sans whitespace-nowrap">
                            <span className="font-mono font-bold text-[#141923] dark:text-slate-100">
                              {row.gameSize}
                            </span>{' '}
                            dezenas
                            {isActive && (
                              <span className="ml-1.5 text-[10px] font-semibold text-[#EA6A00] dark:text-orange-400">
                                (Ativo)
                              </span>
                            )}
                            {isBestRoi && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#15803D] dark:text-emerald-400">
                                Melhor ROI
                              </span>
                            )}
                            {isMostFreq && !isBestRoi && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-[#141923] dark:text-slate-100">
                                Mais prêmios
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-right whitespace-nowrap">
                            <span className={row.contestsWithPrize > 0 ? 'text-[#141923] dark:text-slate-100 font-semibold' : 'text-slate-400'}>
                              {row.contestsWithPrize}/{roiComparison.drawsCount}
                            </span>
                            <span className="text-[10px] text-slate-400 ml-1">
                              ({row.hitRatePct.toFixed(1).replace('.', ',')}%)
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-right whitespace-nowrap">
                            <span className={row.premiadosCount > 0 ? 'font-semibold text-[#15803D] dark:text-emerald-400' : 'text-slate-400'}>
                              {row.premiadosCount}×
                            </span>
                            <span className="text-[10px] text-slate-400 ml-1">
                              (
                              {[
                                getAlternativaPrize(row.gameSize, 20) > 0 ? row.hits20 : '—',
                                getAlternativaPrize(row.gameSize, 19) > 0 ? row.hits19 : '—',
                                getAlternativaPrize(row.gameSize, 18) > 0 ? row.hits18 : '—',
                                getAlternativaPrize(row.gameSize, 17) > 0 ? row.hits17 : '—',
                              ].join('/')}
                              )
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-right text-[#15803D] dark:text-emerald-400 whitespace-nowrap">
                            {formatCurrencyBRL(row.totalPrizes)}
                          </td>
                          <td
                            className={`py-2 px-2.5 text-right whitespace-nowrap ${
                              row.netProfit >= 0 ? 'text-[#15803D] dark:text-emerald-400 font-semibold' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {row.netProfit >= 0 ? '+' : ''}
                            {formatCurrencyBRL(row.netProfit)}
                          </td>
                          <td
                            className={`py-2 pl-2.5 text-right font-bold whitespace-nowrap ${
                              row.roiPct >= 100
                                ? 'text-[#15803D] dark:text-emerald-400'
                                : row.roiPct > 0
                                  ? 'text-[#141923] dark:text-slate-100'
                                  : 'text-slate-400'
                            }`}
                          >
                            {row.roiPct.toFixed(1).replace('.', ',')}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Prize table */}
            <div>
              <h3 className="text-xs font-semibold text-[#141923] dark:text-slate-100 mb-2">
                Tabela oficial — Loterias Alternativa (clique na linha para aplicar; tamanhos intermediários usam a faixa inferior)
              </h3>
              <div className="overflow-x-auto max-w-full">
                <table className="w-full text-xs border-collapse font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 text-left font-medium">Dezenas / jogo</th>
                      <th className="py-2 px-3 text-right font-medium">20 acertos</th>
                      <th className="py-2 px-3 text-right font-medium">19 acertos</th>
                      <th className="py-2 px-3 text-right font-medium">18 acertos</th>
                      <th className="py-2 pl-3 text-right font-medium">17 acertos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {Object.entries(ALTERNATIVA_PRIZES).map(([szStr, prizes]) => {
                      const sz = Number(szStr);
                      const isActive = effectiveGameSize === sz;
                      return (
                        <tr
                          key={sz}
                          onClick={() => {
                            setGameDezenasSize(sz);
                            if (sz > gradePoolSize) {
                              setIsCustomPool(false);
                              setGradePoolSize(sz);
                            }
                          }}
                          className={`cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-[#FFF4EB]/80 dark:bg-orange-950/35 font-bold text-[#141923] dark:text-slate-100'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <td className="py-2 pr-3 font-sans">
                            <span className="font-mono font-bold">{sz}</span> dezenas
                            {isActive && (
                              <span className="ml-1.5 text-[11px] font-semibold text-[#EA6A00] dark:text-orange-400">
                                (Ativo)
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right text-[#15803D] dark:text-emerald-400">
                            {prizes[20] ? formatCurrencyBRL(prizes[20]) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {prizes[19] ? formatCurrencyBRL(prizes[19]) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {prizes[18] ? formatCurrencyBRL(prizes[18]) : '—'}
                          </td>
                          <td className="py-2 pl-3 text-right">
                            {prizes[17] ? formatCurrencyBRL(prizes[17]) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* GENERATED GAMES LIST */}
          <section
            aria-labelledby="alt-jogos-heading"
            className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2
                  id="alt-jogos-heading"
                  className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100 tabular-nums"
                >
                  Jogos da Alternativa ({generatedAlternativaGames.length})
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  Toque em &ldquo;Grade&rdquo; para plotar no painel 00–99 acima ou copie para preencher.
                </p>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0">
                <button
                  type="button"
                  onClick={handleSaveAllAlternativaGames}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded-lg whitespace-nowrap shrink-0"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Salvar jogos
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onCopyText(
                      generatedAlternativaGames.map((g) => formatGameList(g.nums)).join('\n\n'),
                      `${generatedAlternativaGames.length} jogos copiados.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copiar todos
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-6">
              {generatedAlternativaGames.map((g, idx) => {
                const stat = simulationResults.perGameStats.get(g.id);
                const isPlotted = plottedGame?.id === g.id;
                return (
                  <article
                    key={g.id}
                    className="pt-4 border-t border-slate-200 dark:border-slate-800 first:border-t-0 first:pt-0 lg:[&:nth-child(2)]:border-t-0 lg:[&:nth-child(2)]:pt-0"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100 break-words">
                          {g.titulo}
                        </h3>
                        {stat && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                            Méd. {stat.avgHits.toFixed(1).replace('.', ',')} pts
                            <span aria-hidden="true"> · </span>
                            Mín. {stat.minHits}
                            <span aria-hidden="true"> · </span>
                            Máx.{' '}
                            <strong
                              className={
                                stat.maxHits >= 17 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                              }
                            >
                              {stat.maxHits}
                            </strong>
                            {stat.totalPrize > 0 && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="text-[#15803D] dark:text-emerald-400 font-semibold">
                                  {formatCurrencyBRL(stat.totalPrize)} ({stat.premiados}×)
                                </span>
                              </>
                            )}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0 sm:shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isPlotted) {
                              setPlottedGame(null);
                            } else {
                              setPlottedGame(g);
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
                              generatedAlternativaGames.map((item) => ({
                                id: item.id,
                                titulo: item.titulo,
                                subtitulo: `Alternativa (${item.nums.length} nº)`,
                                nums: item.nums,
                              })),
                              idx
                            )
                          }
                          title="Guia linha por linha para preencher"
                          aria-label={`Guia de preenchimento de ${g.titulo}`}
                          className="p-1.5 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {g.nums.length === BET_SIZE && (
                          <button
                            type="button"
                            onClick={() =>
                              onLoadInVolante(g.nums, g.titulo, {
                                origemLabel: 'Alternativa',
                                saveOrigin: 'manual',
                                nota: `Alternativa (${g.nums.length} nº)`,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap shrink-0"
                          >
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            Volante
                          </button>
                        )}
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
                              'manual',
                              `Alternativa (${g.nums.length} nº)`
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
                      highlights={showLatestDraw ? latestDrawSet : undefined}
                      dense
                    />
                  </article>
                );
              })}
            </div>
          </section>

          {/* Quiet disclaimer matching other tabs */}
          <p className="text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 leading-relaxed">
            Os resultados exibidos são simulações históricas com base nos concursos oficiais da Lotomania e na tabela fixa informada para a modalidade Alternativa (R$ 1,00 por aposta). Desempenho passado não garante premiações futuras.
          </p>
        </>
      )}
    </div>
  );
}
