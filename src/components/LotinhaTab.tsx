import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Dices,
  Download,
  Eye,
  Flame,
  Loader2,
  Lock,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { BolaoRecord, ToastKind } from '../types/lotomania';
import type { HistoricalDraw } from '../utils/analyzer';
import {
  syncDeleteLotofacilGameFromCloud,
  syncSaveLotofacilGamesToCloud,
} from '../utils/cloudSync';
import { isCachedHistoryStale } from '../utils/historyCache';
import { downloadTextFile, formatCurrencyBRL } from '../utils/lotomania';
import {
  LOTINHA_DRAW_SIZE,
  LOTINHA_MAX_GAME_SIZE,
  LOTINHA_MIN_GAME_SIZE,
  LOTINHA_PRIZE_TIERS,
  LOTINHA_PROFILES,
  LOTINHA_SIZES,
  LOTINHA_TOTAL_NUMBERS,
  analyzeLotofacilDraws,
  calcLotinhaGameStats,
  clampLotinhaSize,
  clampLotinhaStake,
  compareLotinhaSizesROI,
  evaluateLotinhaGuarantee,
  formatLotinhaGameList,
  formatLotinhaNum,
  generateLotinhaBatch,
  getLotinhaPrize,
  lotinhaGradeCaptureAtLeastProb,
  lotinhaHitProb,
  readCachedLotofacilHistory,
  readStoredLotinhaSavedGames,
  simulateLotinhaMinMax,
  writeCachedLotofacilHistory,
  writeStoredLotinhaSavedGames,
  type CachedLotofacilHistory,
  type LotinhaGameSize,
  type LotinhaGeneratorMode,
  type LotinhaPrizeTier,
  type LotinhaSavedGame,
  type LotinhaSimScope,
} from '../utils/lotinha';

type LotinhaAnalysisWindow = 10 | 20 | 50 | 100 | 'all';
type LotinhaGridView = 'freq' | 'atraso' | 'ultimo' | 'fixar';
type LotinhaInputMode = 'estrategia' | 'surpresinha' | 'importar';
type LotinhaGamesView = 'gerados' | 'salvos';

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

const WINDOW_OPTIONS: { value: LotinhaAnalysisWindow; label: string }[] = [
  { value: 10, label: '10' },
  { value: 20, label: '20' },
  { value: 50, label: '50' },
  { value: 100, label: '100' },
  { value: 'all', label: 'Todos' },
];

const LOTINHA_LOCAL_DRAWS_KEY = 'lotinha_local_draws_v1';

interface LotinhaGameItem {
  id: string;
  titulo: string;
  nums: number[];
  stake: number;
  nota?: string;
}

interface LotinhaTabProps {
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: ToastKind) => void;
  onAddBolao?: (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => void;
  onOpenBoloes?: () => void;
  onSavedCountChange?: (count: number) => void;
}

function parseLotinhaDrawInput(raw: string): number[] | null {
  const matches = raw.match(/\d{1,2}/g);
  if (!matches) return null;
  const set = new Set<number>();
  for (const token of matches) {
    const n = Number.parseInt(token, 10);
    if (n >= 1 && n <= LOTINHA_TOTAL_NUMBERS) {
      set.add(n);
    }
  }
  if (set.size !== LOTINHA_DRAW_SIZE) return null;
  return Array.from(set).sort((a, b) => a - b);
}

function parseImportedLotinhaLines(raw: string): number[][] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const games: number[][] = [];
  for (const line of lines) {
    const matches = line.match(/\d{1,2}/g);
    if (!matches) continue;
    const set = new Set<number>();
    for (const token of matches) {
      const n = Number.parseInt(token, 10);
      if (n >= 1 && n <= LOTINHA_TOTAL_NUMBERS) set.add(n);
    }
    if (set.size >= LOTINHA_MIN_GAME_SIZE && set.size <= LOTINHA_MAX_GAME_SIZE) {
      games.push(Array.from(set).sort((a, b) => a - b));
    }
  }
  return games;
}

function readLocalLotinhaDraws(): HistoricalDraw[] {
  try {
    const raw = localStorage.getItem(LOTINHA_LOCAL_DRAWS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is HistoricalDraw =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as HistoricalDraw).concurso === 'number' &&
        Array.isArray((item as HistoricalDraw).dezenas) &&
        (item as HistoricalDraw).dezenas.length === LOTINHA_DRAW_SIZE
    );
  } catch {
    return [];
  }
}

function writeLocalLotinhaDraws(draws: HistoricalDraw[]): void {
  try {
    localStorage.setItem(LOTINHA_LOCAL_DRAWS_KEY, JSON.stringify(draws.slice(0, 50)));
  } catch {
    // ignore quota errors
  }
}

export function LotinhaTab({
  onCopyText,
  onNotify,
  onAddBolao,
  onOpenBoloes,
  onSavedCountChange,
}: LotinhaTabProps) {
  const isOnline = useOnlineStatus();

  const [cachedInit] = useState<CachedLotofacilHistory | null>(() =>
    readCachedLotofacilHistory()
  );
  const [officialDraws, setOfficialDraws] = useState<HistoricalDraw[]>(
    () => cachedInit?.draws ?? []
  );
  const [localDraws, setLocalDraws] = useState<HistoricalDraw[]>(() =>
    readLocalLotinhaDraws()
  );
  const [sourceLabel, setSourceLabel] = useState<string>(
    () => cachedInit?.fonte ?? ''
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [windowSize, setWindowSize] = useState<LotinhaAnalysisWindow>(100);
  const [gridView, setGridView] = useState<LotinhaGridView>('freq');
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);

  // Pool / grade selection (1..25)
  const [gradePoolSize, setGradePoolSize] = useState<number>(22);
  const [poolNums, setPoolNums] = useState<number[]>(() =>
    Array.from({ length: 22 }, (_, i) => i + 1)
  );
  const [isCustomPool, setIsCustomPool] = useState<boolean>(false);
  const [fixedNums, setFixedNums] = useState<number[]>([]);

  // Generator config
  const [gameSize, setGameSize] = useState<LotinhaGameSize>(18);
  const [stake, setStake] = useState<number>(1);
  const [gameCount, setGameCount] = useState<number>(5);
  const [inputMode, setInputMode] = useState<LotinhaInputMode>('estrategia');
  const [useDisjoint, setUseDisjoint] = useState<boolean>(true);
  const [simScope, setSimScope] = useState<LotinhaSimScope>('grade15');
  const [simSeed, setSimSeed] = useState<number>(0);
  const [importText, setImportText] = useState<string>('');
  const [importedGames, setImportedGames] = useState<LotinhaGameItem[] | null>(null);
  const [generationSeed, setGenerationSeed] = useState<number>(0);
  const [plottedGame, setPlottedGame] = useState<LotinhaGameItem | null>(null);

  // Saved Lotinha games & list switcher
  const [savedGames, setSavedGames] = useState<LotinhaSavedGame[]>(() =>
    readStoredLotinhaSavedGames()
  );
  const [gamesView, setGamesView] = useState<LotinhaGamesView>('gerados');

  // Conferidor state
  const [contestLookupInput, setContestLookupInput] = useState<string>('');
  const [manualDrawInput, setManualDrawInput] = useState<string>('');
  const [isLookingUpContest, setIsLookingUpContest] = useState<boolean>(false);
  const [checkedDraw, setCheckedDraw] = useState<{
    concurso: number | null;
    label: string;
    data: string;
    dezenas: number[];
  } | null>(null);
  const [sentBolaoKey, setSentBolaoKey] = useState<string | null>(null);

  const didAutoRefreshRef = useRef<boolean>(false);

  useEffect(() => {
    const onStorageUpdated = () => {
      setSavedGames(readStoredLotinhaSavedGames());
    };
    window.addEventListener('loterias-storage-updated', onStorageUpdated);
    return () => {
      window.removeEventListener('loterias-storage-updated', onStorageUpdated);
    };
  }, []);

  useEffect(() => {
    writeStoredLotinhaSavedGames(savedGames);
    onSavedCountChange?.(savedGames.length);
  }, [savedGames, onSavedCountChange]);

  useEffect(() => {
    writeLocalLotinhaDraws(localDraws);
  }, [localDraws]);

  const fetchHistory = useCallback(
    async (forceToast = false) => {
      if (!isOnline) {
        if (forceToast) {
          onNotify('Você está offline. Exibindo sorteios da Lotofácil em cache local.', 'warning');
        }
        return;
      }
      setIsLoading(true);
      setLoadError(null);
      try {
        const url = forceToast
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
          if (forceToast) onNotify(msg, 'warning');
          return;
        }
        const draws: HistoricalDraw[] = json.concursos;
        const fonte =
          typeof json.fonte === 'string'
            ? json.fonte
            : 'Histórico oficial Lotofácil (Caixa)';
        const atualizadoEm =
          typeof json.atualizadoEm === 'string'
            ? json.atualizadoEm
            : new Date().toISOString();

        const prevLatest = officialDraws[0]?.concurso ?? 0;
        const nextLatest = draws[0];

        setOfficialDraws(draws);
        setSourceLabel(fonte);
        writeCachedLotofacilHistory(draws, fonte, atualizadoEm);

        if (forceToast) {
          if (nextLatest && prevLatest > 0 && nextLatest.concurso > prevLatest) {
            const added = nextLatest.concurso - prevLatest;
            onNotify(
              `Lotofácil atualizada (+${added} ${added === 1 ? 'novo' : 'novos'}): até o conc. ${nextLatest.concurso}${nextLatest.data ? ` (${nextLatest.data})` : ''}.`,
              'success'
            );
          } else if (nextLatest) {
            onNotify(
              `Lotofácil sincronizada: ${draws.length.toLocaleString('pt-BR')} sorteios (último: ${nextLatest.concurso}${nextLatest.data ? ` em ${nextLatest.data}` : ''}).`,
              'success'
            );
          }
        }
      } catch {
        const msg = 'Falha de conexão ao buscar histórico da Lotofácil.';
        setLoadError(msg);
        if (forceToast) onNotify(msg, 'warning');
      } finally {
        setIsLoading(false);
      }
    },
    [isOnline, officialDraws, onNotify]
  );

  useEffect(() => {
    if (!isOnline || didAutoRefreshRef.current) return;
    if (officialDraws.length === 0 || isCachedHistoryStale(cachedInit)) {
      didAutoRefreshRef.current = true;
      void fetchHistory(false);
    }
  }, [officialDraws.length, cachedInit, isOnline, fetchHistory]);

  const effectiveAllDraws = useMemo<HistoricalDraw[]>(() => {
    if (localDraws.length === 0) return officialDraws;
    const map = new Map<number, HistoricalDraw>();
    for (const d of officialDraws) map.set(d.concurso, d);
    for (const d of localDraws) {
      if (!map.has(d.concurso)) map.set(d.concurso, d);
    }
    return Array.from(map.values()).sort((a, b) => b.concurso - a.concurso);
  }, [officialDraws, localDraws]);

  const activeDraws = useMemo<HistoricalDraw[]>(() => {
    if (windowSize === 'all') return effectiveAllDraws;
    return effectiveAllDraws.slice(0, windowSize);
  }, [effectiveAllDraws, windowSize]);

  const analysis = useMemo(
    () => analyzeLotofacilDraws(activeDraws),
    [activeDraws]
  );

  const latestDraw = effectiveAllDraws.length > 0 ? effectiveAllDraws[0] : null;
  const latestDrawSet = useMemo(
    () => new Set<number>(latestDraw ? latestDraw.dezenas : []),
    [latestDraw]
  );

  // Sync default checkedDraw to latest official draw on first load
  useEffect(() => {
    if (!checkedDraw && latestDraw) {
      setCheckedDraw({
        concurso: latestDraw.concurso,
        label: `Lotofácil ${latestDraw.concurso}`,
        data: latestDraw.data,
        dezenas: [...latestDraw.dezenas].sort((a, b) => a - b),
      });
    }
  }, [checkedDraw, latestDraw]);

  const activeProfile = LOTINHA_PROFILES[gameSize];
  const effectiveStake = useMemo(
    () => clampLotinhaStake(gameSize, stake),
    [gameSize, stake]
  );

  // Auto-select pool of `gradePoolSize` (15..25) hottest/overdue numbers when not custom
  const autoPool = useMemo(() => {
    const targetLen = Math.min(
      LOTINHA_TOTAL_NUMBERS,
      Math.max(gameSize, LOTINHA_MIN_GAME_SIZE, gradePoolSize)
    );
    const ranked =
      gridView === 'atraso' ? analysis.mostOverdue : analysis.hottest;
    const chosen = new Set<number>(fixedNums);
    for (const s of ranked) {
      if (chosen.size >= targetLen) break;
      chosen.add(s.num);
    }
    for (let n = 1; n <= LOTINHA_TOTAL_NUMBERS; n++) {
      if (chosen.size >= targetLen) break;
      chosen.add(n);
    }
    return Array.from(chosen).sort((a, b) => a - b);
  }, [analysis, fixedNums, gameSize, gradePoolSize, gridView]);

  const activePool = isCustomPool ? poolNums : autoPool;
  const activePoolSet = useMemo(() => new Set<number>(activePool), [activePool]);
  const fixedSet = useMemo(() => new Set<number>(fixedNums), [fixedNums]);

  const displayedGridSet = useMemo(
    () => new Set<number>(plottedGame ? plottedGame.nums : activePool),
    [plottedGame, activePool]
  );

  const handleChangeGameSize = useCallback(
    (nextSize: LotinhaGameSize) => {
      setGameSize(nextSize);
      setStake((cur) => clampLotinhaStake(nextSize, cur));
      setPlottedGame(null);
      if (nextSize > gradePoolSize) {
        setIsCustomPool(false);
        setGradePoolSize(nextSize);
      } else if (isCustomPool && poolNums.length < nextSize) {
        setIsCustomPool(false);
        setGradePoolSize(Math.max(22, nextSize));
      }
    },
    [gradePoolSize, isCustomPool, poolNums.length]
  );

  const handleToggleCell = useCallback(
    (n: number) => {
      setPlottedGame(null);
      if (gridView === 'fixar') {
        setFixedNums((prev) => {
          if (prev.includes(n)) {
            return prev.filter((x) => x !== n);
          }
          if (prev.length >= gameSize) {
            onNotify(
              `Máximo de ${gameSize} dezenas fixas para jogos de ${gameSize} nº.`,
              'warning'
            );
            return prev;
          }
          return [...prev, n].sort((a, b) => a - b);
        });
        setPoolNums((prev) =>
          prev.includes(n) ? prev : [...prev, n].sort((a, b) => a - b)
        );
        return;
      }

      setIsCustomPool(true);
      const base = isCustomPool ? poolNums : autoPool;
      if (base.includes(n)) {
        if (fixedNums.includes(n)) {
          setFixedNums((prev) => prev.filter((x) => x !== n));
        }
        setPoolNums(base.filter((x) => x !== n));
      } else {
        setPoolNums([...base, n].sort((a, b) => a - b));
      }
    },
    [autoPool, fixedNums, gameSize, gridView, isCustomPool, onNotify, poolNums]
  );

  const applyPoolPreset = useCallback(
    (
      kind: 'quentes' | 'atrasadas' | 'ciclo' | 'ultimo' | 'todas' | 'limpar'
    ) => {
      setPlottedGame(null);
      if (kind === 'limpar') {
        setIsCustomPool(true);
        setPoolNums([]);
        setFixedNums([]);
        return;
      }
      if (kind === 'todas') {
        setIsCustomPool(true);
        setPoolNums(Array.from({ length: 25 }, (_, i) => i + 1));
        onNotify('Todas as 25 dezenas (01 a 25) ativadas na grade.', 'info');
        return;
      }
      if (kind === 'quentes') {
        const target = Math.max(gameSize, 19);
        const picks = analysis.hottest.slice(0, target).map((s) => s.num).sort((a, b) => a - b);
        setIsCustomPool(true);
        setPoolNums(picks);
        onNotify(`${picks.length} dezenas mais quentes selecionadas.`, 'success');
        return;
      }
      if (kind === 'atrasadas') {
        const target = Math.max(gameSize, 19);
        const picks = analysis.mostOverdue
          .slice(0, target)
          .map((s) => s.num)
          .sort((a, b) => a - b);
        setIsCustomPool(true);
        setPoolNums(picks);
        onNotify(`${picks.length} dezenas mais atrasadas selecionadas.`, 'success');
        return;
      }
      if (kind === 'ciclo') {
        const missing = analysis.missingInCycle;
        if (missing.length === 0) {
          onNotify('O ciclo atual acabou de fechar com todas as 25 dezenas!', 'info');
          return;
        }
        const chosen = new Set<number>(missing);
        for (const s of analysis.hottest) {
          if (chosen.size >= Math.max(gameSize, 18)) break;
          chosen.add(s.num);
        }
        const arr = Array.from(chosen).sort((a, b) => a - b);
        setIsCustomPool(true);
        setPoolNums(arr);
        setFixedNums(missing.slice(0, gameSize));
        onNotify(
          `${missing.length} dezena(s) faltante(s) do ciclo fixada(s) + complementares (${arr.length} nº na grade).`,
          'success'
        );
        return;
      }
      // 'ultimo': 9 hottest from latest draw + top overdue/hot outside latest draw
      if (!latestDraw) {
        onNotify('Carregue os sorteios da Lotofácil para usar o último concurso.', 'warning');
        return;
      }
      const inLatest = analysis.hottest
        .filter((s) => latestDrawSet.has(s.num))
        .slice(0, 9)
        .map((s) => s.num);
      const outLatest = analysis.hottest
        .filter((s) => !latestDrawSet.has(s.num))
        .map((s) => s.num);
      const target = Math.max(gameSize, 18);
      const chosen = new Set<number>(inLatest);
      for (const n of outLatest) {
        if (chosen.size >= target) break;
        chosen.add(n);
      }
      const arr = Array.from(chosen).sort((a, b) => a - b);
      setIsCustomPool(true);
      setPoolNums(arr);
      onNotify(
        `Tendência Lotofácil: 9 do último concurso (${latestDraw.concurso}) + ${arr.length - 9} ausentes.`,
        'success'
      );
    },
    [analysis, gameSize, latestDraw, latestDrawSet, onNotify]
  );

  const applyLastDrawPlusOverdueGrade = useCallback(
    (targetSize: 20 | 22) => {
      if (!latestDraw) {
        onNotify('Carregue os sorteios da Lotofácil para montar a grade do último concurso.', 'warning');
        return;
      }
      const effectiveTarget = Math.min(LOTINHA_TOTAL_NUMBERS, Math.max(gameSize, targetSize));
      const baseSet = new Set<number>(latestDraw.dezenas);
      let overdueAdded = 0;
      for (const s of analysis.mostOverdue) {
        if (baseSet.size >= effectiveTarget) break;
        if (!baseSet.has(s.num)) {
          baseSet.add(s.num);
          overdueAdded++;
        }
      }
      for (let n = 1; n <= LOTINHA_TOTAL_NUMBERS; n++) {
        if (baseSet.size >= effectiveTarget) break;
        baseSet.add(n);
      }
      const next = Array.from(baseSet).sort((a, b) => a - b);
      setIsCustomPool(true);
      setPoolNums(next);
      setGradePoolSize(next.length);
      setPlottedGame(null);
      onNotify(
        `Grade de ${next.length} nº montada: 15 do concurso ${latestDraw.concurso} + ${overdueAdded} mais atrasadas.`,
        'success'
      );
    },
    [analysis.mostOverdue, gameSize, latestDraw, onNotify]
  );

  const expandCustomPoolTo22 = useCallback(() => {
    const baseSet = new Set<number>(activePool);
    let added = 0;
    for (const s of analysis.mostOverdue) {
      if (baseSet.size >= 22) break;
      if (!baseSet.has(s.num)) {
        baseSet.add(s.num);
        added++;
      }
    }
    const next = Array.from(baseSet).sort((a, b) => a - b);
    setIsCustomPool(true);
    setPoolNums(next);
    setGradePoolSize(next.length);
    setPlottedGame(null);
    onNotify(`Grade completada para ${next.length} nº (+${added} atrasadas).`, 'success');
  }, [activePool, analysis.mostOverdue, onNotify]);

  const isSurpresinha = inputMode === 'surpresinha';
  const hasImportedGames = inputMode === 'importar' && Boolean(importedGames && importedGames.length > 0);
  const effectiveGradePool = useMemo(
    () =>
      isSurpresinha
        ? Array.from({ length: LOTINHA_TOTAL_NUMBERS }, (_, i) => i + 1)
        : activePool,
    [activePool, isSurpresinha]
  );
  const simGradeSize = Math.max(
    gameSize,
    Math.min(LOTINHA_TOTAL_NUMBERS, effectiveGradePool.length || gradePoolSize)
  );

  const effectiveGeneratorMode: LotinhaGeneratorMode = useMemo(() => {
    if (inputMode === 'surpresinha') return 'surpresinha';
    return useDisjoint ? 'disjunto' : 'estrategia';
  }, [inputMode, useDisjoint]);

  const generatedGames = useMemo<LotinhaGameItem[]>(() => {
    if (inputMode === 'importar' && importedGames && importedGames.length > 0) {
      return importedGames;
    }
    const batches = generateLotinhaBatch({
      pool: activePool,
      gameSize,
      gameCount,
      mode: effectiveGeneratorMode,
      generationSeed,
      fixedNums,
      analysis,
    });
    return batches.map((nums, idx) => ({
      id: `lotinha-${generationSeed}-${idx + 1}`,
      titulo:
        effectiveGeneratorMode === 'surpresinha'
          ? `Lotinha Surpresinha #${idx + 1}`
          : effectiveGeneratorMode === 'disjunto'
            ? `Lotinha Desdobr. #${idx + 1}`
            : `Lotinha #${idx + 1}`,
      nums,
      stake: effectiveStake,
    }));
  }, [
    activePool,
    analysis,
    effectiveGeneratorMode,
    effectiveStake,
    fixedNums,
    gameCount,
    gameSize,
    generationSeed,
    importedGames,
    inputMode,
  ]);

  const minMaxSim = useMemo(
    () =>
      simulateLotinhaMinMax({
        gradeSize: simGradeSize,
        gameSize,
        scope: simScope,
        stake: effectiveStake,
        seed: simSeed,
        trials: 100,
        activeGradeNums: effectiveGradePool,
        historicalDraws: activeDraws,
      }),
    [
      activeDraws,
      effectiveGradePool,
      effectiveStake,
      gameSize,
      simGradeSize,
      simScope,
      simSeed,
    ]
  );

  const currentGuarantee = useMemo(
    () =>
      evaluateLotinhaGuarantee({
        gradeSize: simGradeSize,
        gameSize,
        gameCount,
        stake: effectiveStake,
        useDisjoint: inputMode === 'estrategia' && useDisjoint,
        games: inputMode === 'importar' ? undefined : generatedGames.map((g) => g.nums),
        poolNums: effectiveGradePool,
      }),
    [
      effectiveGradePool,
      effectiveStake,
      gameCount,
      gameSize,
      generatedGames,
      inputMode,
      simGradeSize,
      useDisjoint,
    ]
  );

  // Historical simulation of generated or saved games
  const displayedGamesList = useMemo<LotinhaGameItem[]>(() => {
    if (gamesView === 'salvos') {
      return savedGames.map((g) => ({
        id: g.id,
        titulo: g.titulo,
        nums: g.nums,
        stake: g.stake,
        nota: g.nota,
      }));
    }
    return generatedGames;
  }, [gamesView, generatedGames, savedGames]);

  const historySim = useMemo(() => {
    const perGame = new Map<
      string,
      { avgHits: number; maxHits: number; premiados: number; totalPrize: number }
    >();
    let totalInvestment = 0;
    let totalPrizes = 0;
    const hitsCount: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };
    const drawCount = activeDraws.length;
    const stamp = new Int32Array(26);

    for (let gi = 0; gi < displayedGamesList.length; gi++) {
      const g = displayedGamesList[gi];
      const token = gi + 1;
      for (const n of g.nums) {
        if (n >= 1 && n <= 25) stamp[n] = token;
      }
      totalInvestment += drawCount * g.stake;
      let sumHits = 0;
      let maxH = 0;
      let premiados = 0;
      let gPrize = 0;

      for (let di = 0; di < drawCount; di++) {
        const dez = activeDraws[di].dezenas;
        let hits = 0;
        for (let k = 0; k < dez.length; k++) {
          if (stamp[dez[k]] === token) hits++;
        }
        sumHits += hits;
        if (hits > maxH) maxH = hits;
        if (hits >= 12) {
          const p = getLotinhaPrize(g.nums.length, hits, g.stake);
          if (p > 0) {
            hitsCount[hits as LotinhaPrizeTier]++;
            totalPrizes += p;
            gPrize += p;
            premiados++;
          }
        }
      }

      perGame.set(g.id, {
        avgHits: drawCount > 0 ? sumHits / drawCount : 0,
        maxHits: maxH,
        premiados,
        totalPrize: gPrize,
      });
    }

    return {
      drawCount,
      totalInvestment,
      totalPrizes,
      netProfit: totalPrizes - totalInvestment,
      roiPct: totalInvestment > 0 ? (totalPrizes / totalInvestment) * 100 : 0,
      hitsCount,
      perGame,
    };
  }, [activeDraws, displayedGamesList]);

  const roiTable = useMemo(() => {
    return compareLotinhaSizesROI({
      pool: activePool,
      draws: activeDraws,
      gameCount,
      generationSeed,
      mode: effectiveGeneratorMode,
      stake: effectiveStake,
      analysis,
    });
  }, [
    activeDraws,
    activePool,
    analysis,
    effectiveGeneratorMode,
    effectiveStake,
    gameCount,
    generationSeed,
  ]);

  // Conferidor against checkedDraw
  const checkedDrawSet = useMemo(
    () => new Set<number>(checkedDraw ? checkedDraw.dezenas : []),
    [checkedDraw]
  );

  const checkSummary = useMemo(() => {
    if (!checkedDraw || displayedGamesList.length === 0) return null;
    const tierCounts: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };
    const tierPrizes: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };
    let totalCost = 0;
    let totalPrize = 0;
    let winnersCount = 0;

    const results = displayedGamesList.map((g) => {
      const hits = g.nums.filter((n) => checkedDrawSet.has(n)).length;
      const prize = getLotinhaPrize(g.nums.length, hits, g.stake);
      totalCost += g.stake;
      if (prize > 0 && (hits === 15 || hits === 14 || hits === 13 || hits === 12)) {
        tierCounts[hits]++;
        tierPrizes[hits] += prize;
        totalPrize += prize;
        winnersCount++;
      }
      return {
        game: g,
        hits,
        prize,
      };
    });

    return {
      results,
      tierCounts,
      tierPrizes,
      totalCost,
      totalPrize,
      netProfit: totalPrize - totalCost,
      winnersCount,
    };
  }, [checkedDraw, checkedDrawSet, displayedGamesList]);

  const handleLookupContest = async () => {
    const trimmed = contestLookupInput.trim();
    if (trimmed && !/^\d{1,5}$/.test(trimmed)) {
      onNotify('Informe apenas o número do concurso da Lotofácil (ex.: 3260).', 'warning');
      return;
    }
    const targetNum = trimmed ? Number.parseInt(trimmed, 10) : null;
    if (targetNum !== null) {
      const localMatch = effectiveAllDraws.find((d) => d.concurso === targetNum);
      if (localMatch) {
        setCheckedDraw({
          concurso: localMatch.concurso,
          label: `Lotofácil ${localMatch.concurso}`,
          data: localMatch.data,
          dezenas: [...localMatch.dezenas].sort((a, b) => a - b),
        });
        setSentBolaoKey(null);
        onNotify(`Concurso ${localMatch.concurso} carregado no conferidor da Lotinha.`, 'success');
        return;
      }
    }

    if (!isOnline) {
      onNotify('Sem conexão para buscar outro concurso da Lotofácil.', 'warning');
      return;
    }

    setIsLookingUpContest(true);
    try {
      const url = targetNum
        ? `/api/lotofacil/resultado?concurso=${targetNum}`
        : `/api/lotofacil/resultado?refresh=1&_t=${Date.now()}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !Array.isArray(data.dezenas) || data.dezenas.length !== 15) {
        onNotify(
          (data && typeof data.error === 'string' && data.error) ||
            'Concurso da Lotofácil não encontrado.',
          'warning'
        );
        return;
      }
      const sorted = (data.dezenas as number[]).map(Number).sort((a, b) => a - b);
      setCheckedDraw({
        concurso: data.concurso,
        label: `Lotofácil ${data.concurso}`,
        data: typeof data.data === 'string' ? data.data : '',
        dezenas: sorted,
      });
      setSentBolaoKey(null);
      onNotify(`Concurso ${data.concurso} da Lotofácil carregado.`, 'success');
    } catch {
      onNotify('Falha ao consultar resultado da Lotofácil.', 'warning');
    } finally {
      setIsLookingUpContest(false);
    }
  };

  const handleApplyManualDraw = () => {
    const parsed = parseLotinhaDrawInput(manualDrawInput);
    if (!parsed) {
      onNotify(
        'Informe exatamente 15 dezenas diferentes entre 01 e 25 (ex.: 01 02 03 ... 25).',
        'warning'
      );
      return;
    }
    const nextLocalNum = (effectiveAllDraws[0]?.concurso ?? 3000) + 1;
    const drawObj: HistoricalDraw = {
      concurso: nextLocalNum,
      data: new Date().toLocaleDateString('pt-BR'),
      dezenas: parsed,
    };
    setLocalDraws((prev) => [drawObj, ...prev.slice(0, 49)]);
    setCheckedDraw({
      concurso: null,
      label: 'Resultado manual (15 nº)',
      data: drawObj.data,
      dezenas: parsed,
    });
    setSentBolaoKey(null);
    onNotify('Resultado manual de 15 dezenas aplicado e salvo localmente.', 'success');
  };

  const handleSaveOneGame = useCallback(
    (item: LotinhaGameItem) => {
      const sig = `${item.nums.join(',')}|${item.stake}`;
      if (savedGames.some((g) => `${g.nums.join(',')}|${g.stake}` === sig)) {
        onNotify('Este jogo da Lotinha já está salvo.', 'info');
        return;
      }
      const created: LotinhaSavedGame = {
        id: `lt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        titulo: `${item.titulo} (${item.nums.length} nº)`,
        nums: [...item.nums].sort((a, b) => a - b),
        stake: item.stake,
        nota: `Lotinha · ${item.nums.length} dezenas · Bilhete ${formatCurrencyBRL(item.stake)}`,
        createdAt: new Date().toISOString(),
      };
      const next = [created, ...savedGames];
      setSavedGames(next);
      writeStoredLotinhaSavedGames(next);
      syncSaveLotofacilGamesToCloud([{ ...created, origin: 'lotinha' }]);
      onNotify(`"${created.titulo}" salvo na lista da Lotinha.`, 'success');
    },
    [onNotify, savedGames]
  );

  const handleSaveAllGenerated = useCallback(() => {
    const existing = new Set(savedGames.map((g) => `${g.nums.join(',')}|${g.stake}`));
    const now = new Date().toISOString();
    const toAdd: LotinhaSavedGame[] = [];
    for (const item of generatedGames) {
      const sorted = [...item.nums].sort((a, b) => a - b);
      const sig = `${sorted.join(',')}|${item.stake}`;
      if (!existing.has(sig)) {
        existing.add(sig);
        toAdd.push({
          id: `lt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${toAdd.length}`,
          titulo: `${item.titulo} (${sorted.length} nº)`,
          nums: sorted,
          stake: item.stake,
          nota: `Lotinha · ${sorted.length} dezenas · Bilhete ${formatCurrencyBRL(item.stake)}`,
          createdAt: now,
        });
      }
    }
    if (toAdd.length === 0) {
      onNotify('Todos estes jogos já estão salvos na Lotinha.', 'warning');
      return;
    }
    const next = [...toAdd, ...savedGames];
    setSavedGames(next);
    writeStoredLotinhaSavedGames(next);
    syncSaveLotofacilGamesToCloud(toAdd.map((g) => ({ ...g, origin: 'lotinha' as const })));
    onNotify(`${toAdd.length} jogo(s) salvo(s) na Lotinha.`, 'success');
  }, [generatedGames, onNotify, savedGames]);

  const handleDeleteSaved = useCallback(
    (id: string) => {
      setSavedGames((prev) => prev.filter((g) => g.id !== id));
      syncDeleteLotofacilGameFromCloud(id);
      onNotify('Jogo removido dos salvos da Lotinha.', 'info');
    },
    [onNotify]
  );

  const buildBatchText = () =>
    displayedGamesList
      .map(
        (g, idx) =>
          `${g.titulo} (${g.nums.length} nº · ${formatCurrencyBRL(g.stake)}):\n${formatLotinhaGameList(g.nums)}`
      )
      .join('\n\n');

  const handleShareWhatsAppBatch = () => {
    if (displayedGamesList.length === 0) return;
    const totalInvest = displayedGamesList.reduce((acc, g) => acc + g.stake, 0);
    const text = [
      `*Lotinha (01 a 25)* — ${displayedGamesList.length} jogo(s) · Total ${formatCurrencyBRL(totalInvest)}`,
      '',
      buildBatchText(),
    ].join('\n');
    onCopyText(text, 'Jogos da Lotinha formatados para WhatsApp copiados.');
  };

  const handleExportTxt = () => {
    if (displayedGamesList.length === 0) return;
    downloadTextFile(
      `lotinha-${new Date().toISOString().slice(0, 10)}.txt`,
      buildBatchText()
    );
    onNotify('Arquivo .txt dos jogos da Lotinha baixado.', 'success');
  };

  const handleExportCsv = () => {
    if (displayedGamesList.length === 0) return;
    const header = 'Titulo;DezenasQtd;ValorBilhete;Numeros\n';
    const rows = displayedGamesList
      .map(
        (g) =>
          `"${g.titulo.replace(/"/g, '""')}";${g.nums.length};${g.stake.toFixed(2).replace('.', ',')};"${formatLotinhaGameList(g.nums)}"`
      )
      .join('\n');
    downloadTextFile(
      `lotinha-${new Date().toISOString().slice(0, 10)}.csv`,
      header + rows
    );
    onNotify('Arquivo .csv da Lotinha baixado.', 'success');
  };

  const handleSendToBoloes = () => {
    if (!onAddBolao || !checkSummary || !checkedDraw) return;
    const avgStake =
      displayedGamesList.length > 0
        ? checkSummary.totalCost / displayedGamesList.length
        : effectiveStake;
    const key = `${checkedDraw.label}:${displayedGamesList.length}:${checkSummary.totalCost.toFixed(2)}:${checkSummary.totalPrize.toFixed(2)}`;
    onAddBolao({
      modalidade: 'lotofacil',
      titulo: `Lotinha · ${checkedDraw.label}`,
      concurso: checkedDraw.concurso ? String(checkedDraw.concurso) : checkedDraw.label,
      data: checkedDraw.data || new Date().toLocaleDateString('pt-BR'),
      jogosCount: displayedGamesList.length,
      incluirEspelho: false,
      valorAposta: Math.round(avgStake * 100) / 100,
      premioRecebido: Math.round(checkSummary.totalPrize * 100) / 100,
      participantes: [],
      nota: `Lotinha (${displayedGamesList.length} jogos · ${checkSummary.winnersCount} premiado(s))`,
    });
    setSentBolaoKey(key);
  };

  const inspectedStat =
    inspectedNum !== null ? analysis.numberStats[inspectedNum - 1] ?? null : null;

  const prob15 = lotinhaHitProb(gameSize, 15);
  const oneIn15 = prob15 > 0 ? Math.round(1 / prob15) : 0;

  const currentBolaoKey =
    checkSummary && checkedDraw
      ? `${checkedDraw.label}:${displayedGamesList.length}:${checkSummary.totalCost.toFixed(2)}:${checkSummary.totalPrize.toFixed(2)}`
      : null;
  const alreadySentBolao =
    Boolean(currentBolaoKey) && sentBolaoKey === currentBolaoKey;

  const activeCostPerDraw = useMemo(
    () => displayedGamesList.reduce((acc, g) => acc + g.stake, 0),
    [displayedGamesList]
  );

  const gameSizeSummary = useMemo(() => {
    if (displayedGamesList.length === 0) {
      return { min: gameSize, max: gameSize, uniform: true };
    }
    let min = Infinity;
    let max = 0;
    for (const g of displayedGamesList) {
      if (g.nums.length < min) min = g.nums.length;
      if (g.nums.length > max) max = g.nums.length;
    }
    return { min, max, uniform: min === max };
  }, [displayedGamesList, gameSize]);

  const capture22OneIn = useMemo(() => {
    const p = lotinhaGradeCaptureAtLeastProb(22, 15);
    return p > 0 ? Math.round(1 / p) : 19;
  }, []);

  return (
    <div className="space-y-6">
      {/* HEADER BAR + 4-COLUMN KPI STRIP */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#141923] dark:text-slate-100">
              Lotinha <span className="text-[#7E22CE] dark:text-purple-400">01 a 25</span>
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>Jogue com 15 a 23 dezenas por bilhete</span>
              <span aria-hidden="true">·</span>
              <span>Base nos sorteios da Lotofácil (15 sorteadas)</span>
              {latestDraw && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Último: conc. {latestDraw.concurso}
                    {latestDraw.data ? ` (${latestDraw.data})` : ''}
                  </span>
                </>
              )}
              {sourceLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{effectiveAllDraws.length.toLocaleString('pt-BR')} sorteios carregados</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0 max-w-full">
            <div
              role="group"
              aria-label="Janela de concursos da Lotofácil"
              className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full"
            >
              {WINDOW_OPTIONS.map((opt) => {
                const active = windowSize === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => setWindowSize(opt.value)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-white dark:bg-[#131924] text-[#7E22CE] dark:text-purple-400 shadow-sm'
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
              disabled={isLoading}
              onClick={() => void fetchHistory(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : isOnline ? (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isLoading ? 'Atualizando...' : 'Atualizar Lotofácil'}</span>
            </button>
          </div>
        </div>

        {loadError && effectiveAllDraws.length === 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-3 py-2">
            {loadError} Você ainda pode montar jogos e inserir um sorteio manual no conferidor abaixo.
          </p>
        )}

        {/* 4-column KPI strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="py-3 pr-3 sm:pr-4 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800 min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Grade / Dezenas por jogo
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
              {hasImportedGames ? 'Import.' : isSurpresinha ? 25 : activePool.length}{' '}
              <span className="text-slate-300 font-normal">/</span>{' '}
              {gameSizeSummary.uniform
                ? gameSizeSummary.min
                : `${gameSizeSummary.min}–${gameSizeSummary.max}`}
            </div>
            <div className="text-[11px] text-slate-400">
              {hasImportedGames
                ? `${generatedGames.length} jogo(s) colado(s)`
                : isSurpresinha
                  ? 'Surpresinha (01–25) · 15–23 jogo'
                  : '15–25 grade · 15–23 jogo'}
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
              {displayedGamesList.length} {displayedGamesList.length === 1 ? 'jogo' : 'jogos'} ×{' '}
              {formatCurrencyBRL(effectiveStake)}
            </div>
          </div>

          <div className="py-3 pr-3 sm:pr-4 lg:px-4 border-r border-slate-200 dark:border-slate-800 min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Prêmios acumulados ({historySim.drawCount} conc.)
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#15803D] dark:text-emerald-400">
              {formatCurrencyBRL(historySim.totalPrizes)}
            </div>
            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
              15 pts: {historySim.hitsCount[15]}× · 14 pts: {historySim.hitsCount[14]}×
            </div>
          </div>

          <div className="py-3 pl-3 sm:pl-4 min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Retorno financeiro (ROI)
            </div>
            <div
              className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold ${
                historySim.netProfit >= 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
              }`}
            >
              {historySim.roiPct.toFixed(1).replace('.', ',')}%
            </div>
            <div
              className={`text-[11px] font-mono tabular-nums ${
                historySim.netProfit >= 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-400'
              }`}
            >
              Líq.: {formatCurrencyBRL(historySim.netProfit)}
            </div>
          </div>
        </div>
      </section>

      {/* MAIN 2-COLUMN WORKSPACE: LEFT 5x5 ANALYZER GRID + RIGHT CONFIGURACAO DA LOTINHA */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.06fr_0.94fr] gap-5 items-start">
        {/* LEFT COLUMN: 5x5 GRID & LOTOFACIL STATS */}
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                Grade 01 a 25 · Analisador Lotofácil
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {activePool.length} na grade · {fixedNums.length} fixa{fixedNums.length === 1 ? '' : 's'}
                {inspectedStat && (
                  <>
                    {' · '}
                    <span className="font-semibold text-[#7E22CE] dark:text-purple-400">
                      Dez. {formatLotinhaNum(inspectedStat.num)}: {inspectedStat.freq}× ({inspectedStat.pct.toFixed(0)}%) · atraso {inspectedStat.atraso}
                    </span>
                  </>
                )}
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full shrink-0">
              {(
                [
                  { id: 'freq', label: 'Frequência', icon: Flame },
                  { id: 'atraso', label: 'Atraso', icon: Clock },
                  { id: 'ultimo', label: 'Último', icon: Eye },
                  { id: 'fixar', label: 'Fixar', icon: Lock },
                ] as const
              ).map((mode) => {
                const Icon = mode.icon;
                const active = gridView === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setGridView(mode.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-[#131924] text-[#7E22CE] dark:text-purple-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{mode.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5x5 MATRIX */}
          <div className="grid grid-cols-5 gap-2 sm:gap-2.5">
            {analysis.numberStats.map((stat) => {
              const n = stat.num;
              const isInPool = displayedGridSet.has(n);
              const isFixed = fixedSet.has(n);
              const isLastDraw = latestDrawSet.has(n);
              const isCheckedHit = checkedDrawSet.has(n);

              let subLabel = `${stat.freq}×`;
              if (gridView === 'atraso') subLabel = stat.atraso === 0 ? 'saiu' : `at.${stat.atraso}`;
              else if (gridView === 'ultimo') subLabel = isLastDraw ? 'últ.' : `${stat.pct.toFixed(0)}%`;
              else if (gridView === 'fixar') subLabel = isFixed ? 'fixa' : `${stat.freq}×`;

              let cellClass =
                'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#7E22CE]/60 hover:bg-purple-50/40 dark:hover:bg-purple-950/30';
              if (isFixed) {
                cellClass =
                  'bg-[#141923] border-[#141923] text-white shadow-sm';
              } else if (gridView === 'ultimo' && isLastDraw && !plottedGame) {
                cellClass =
                  'bg-[#7E22CE] border-[#7E22CE] text-white shadow-sm';
              } else if (isInPool) {
                cellClass =
                  'bg-[#F3E8FF] dark:bg-purple-900/45 border-[#7E22CE] text-[#581C87] dark:text-purple-200 font-bold';
              }

              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => handleToggleCell(n)}
                  onMouseEnter={() => setInspectedNum(n)}
                  onFocus={() => setInspectedNum(n)}
                  className={`relative min-h-[54px] sm:min-h-[60px] rounded-lg border p-1.5 flex flex-col items-center justify-center transition-colors tabular-nums ${cellClass}`}
                >
                  <span className="text-base sm:text-lg font-extrabold leading-none font-mono">
                    {formatLotinhaNum(n)}
                  </span>
                  <span
                    className={`mt-1 text-[10px] leading-none font-medium ${
                      isFixed || (gridView === 'ultimo' && isLastDraw && !plottedGame)
                        ? 'text-purple-100'
                        : isInPool
                          ? 'text-[#7E22CE] dark:text-purple-400'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {subLabel}
                  </span>
                  {isLastDraw && gridView !== 'ultimo' && (
                    <span
                      title="Saiu no último concurso da Lotofácil"
                      className="absolute top-1 right-1 text-[9px] font-bold px-1 rounded bg-emerald-600 text-white leading-tight"
                    >
                      U
                    </span>
                  )}
                  {checkedDraw && isCheckedHit && plottedGame && (
                    <span
                      title="Acerto no concurso conferido"
                      className="absolute top-1 left-1 text-[9px] font-bold px-1 rounded bg-emerald-600 text-white leading-tight"
                    >
                      ✓
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {plottedGame && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/70 rounded-lg px-3 py-2 text-xs text-[#581C87] dark:text-purple-200">
              <span>
                Exibindo na grade: <strong>{plottedGame.titulo}</strong> ({plottedGame.nums.length} nº)
              </span>
              <button
                type="button"
                onClick={() => setPlottedGame(null)}
                className="inline-flex items-center gap-1 font-semibold hover:underline whitespace-nowrap shrink-0"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Voltar à seleção da grade
              </button>
            </div>
          )}

          {/* QUICK SELECTION TOOLBAR */}
          <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap">
            <button
              type="button"
              onClick={() => applyPoolPreset('quentes')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:border-[#7E22CE] hover:text-[#7E22CE] transition-colors whitespace-nowrap shrink-0"
            >
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Quentes ({Math.max(gameSize, 19)})</span>
            </button>
            <button
              type="button"
              onClick={() => applyPoolPreset('atrasadas')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:border-[#7E22CE] hover:text-[#7E22CE] transition-colors whitespace-nowrap shrink-0"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Atrasadas ({Math.max(gameSize, 19)})</span>
            </button>
            <button
              type="button"
              onClick={() => applyPoolPreset('ultimo')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:border-[#7E22CE] hover:text-[#7E22CE] transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>9 último + ausentes</span>
            </button>
            <button
              type="button"
              onClick={() => applyPoolPreset('ciclo')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:border-[#7E22CE] hover:text-[#7E22CE] transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Faltam no ciclo ({analysis.missingInCycle.length})</span>
            </button>
            <button
              type="button"
              onClick={() => applyPoolPreset('todas')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:border-[#7E22CE] hover:text-[#7E22CE] transition-colors whitespace-nowrap shrink-0"
            >
              <span>Todas (25)</span>
            </button>
            <button
              type="button"
              onClick={() => applyPoolPreset('limpar')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-500 dark:text-slate-400 hover:text-rose-600 hover:border-rose-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpar</span>
            </button>
          </div>

          {/* STATISTICAL METRICS & CYCLE SUMMARY */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 tabular-nums">
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800/80 rounded-lg px-3 py-2">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Média Pares / Ímpares</div>
                <div className="text-sm font-bold text-[#141923] dark:text-slate-100">
                  {analysis.avgPares.toFixed(1)} P / {analysis.avgImpares.toFixed(1)} I
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800/80 rounded-lg px-3 py-2">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Moldura / Miolo</div>
                <div className="text-sm font-bold text-[#141923] dark:text-slate-100">
                  {analysis.avgMoldura.toFixed(1)} / {analysis.avgMiolo.toFixed(1)}
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800/80 rounded-lg px-3 py-2">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Primos / Fibonacci</div>
                <div className="text-sm font-bold text-[#141923] dark:text-slate-100">
                  {analysis.avgPrimos.toFixed(1)} Pr / {analysis.avgFibonacci.toFixed(1)} Fib
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800/80 rounded-lg px-3 py-2">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Soma média (15 nº)</div>
                <div className="text-sm font-bold text-[#141923] dark:text-slate-100">
                  {Math.round(analysis.avgSoma)}
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800/80 rounded-lg px-3 py-2">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Repetidas do anterior</div>
                <div className="text-sm font-bold text-[#141923] dark:text-slate-100">
                  {analysis.avgRepetidas !== null
                    ? `${analysis.avgRepetidas.toFixed(1)} de 15`
                    : '—'}
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800/80 rounded-lg px-3 py-2">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Ciclo ({analysis.cycleDrawsCount} conc.{analysis.avgCycleLength ? ` · méd ${analysis.avgCycleLength.toFixed(1)}` : ''})
                </div>
                <div className="text-sm font-bold text-[#7E22CE] dark:text-purple-400">
                  {analysis.missingInCycle.length === 0
                    ? 'Fechado'
                    : `Faltam: ${analysis.missingInCycle.map(formatLotinhaNum).join(' ')}`}
                </div>
              </div>
            </div>

            {/* LINE & COLUMN DENSITY */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs tabular-nums">
              <div className="space-y-1">
                <div className="font-semibold text-slate-700 dark:text-slate-200">Média por linha (L1–L5)</div>
                {analysis.rowStats.map((r) => (
                  <div key={r.index} className="flex items-center gap-2">
                    <span className="w-20 text-slate-600 dark:text-slate-300 shrink-0">{r.label}</span>
                    <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#7E22CE]"
                        style={{ width: `${Math.min(100, (r.avgPerDraw / 5) * 100)}%` }}
                      />
                    </div>
                    <span className="w-9 text-right font-semibold text-slate-700 dark:text-slate-200">
                      {r.avgPerDraw.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-slate-700 dark:text-slate-200">Média por coluna (C1–C5)</div>
                {analysis.colStats.map((c) => (
                  <div key={c.index} className="flex items-center gap-2">
                    <span className="w-20 text-slate-600 dark:text-slate-300 shrink-0">{c.label}</span>
                    <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#1D4ED8]"
                        style={{ width: `${Math.min(100, (c.avgPerDraw / 5) * 100)}%` }}
                      />
                    </div>
                    <span className="w-9 text-right font-semibold text-slate-700 dark:text-slate-200">
                      {c.avgPerDraw.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN: CONFIGURACAO DA LOTINHA */}
        <section
          aria-labelledby="lotinha-config-heading"
          className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-5"
        >
          <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2
              id="lotinha-config-heading"
              className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100"
            >
              Configuração da Lotinha
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Escolha a grade base (15–25), dezenas por jogo (15–23), valor do bilhete ou importe jogos prontos.
            </p>
          </div>

          {/* Input mode tabs (Da grade / Surpresinha / Importar / Digitar) */}
          <div
            role="tablist"
            aria-label="Modo de criação de jogos Lotinha"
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
              {/* Dezenas na grade (15–25) */}
              {isSurpresinha ? (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                  <span>Grade ativa (Surpresinha):</span>
                  <strong className="font-mono text-[#141923] dark:text-slate-100">25 dezenas (01–25)</strong>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="lotinha-grade-input"
                      className="text-xs font-semibold text-[#141923] dark:text-slate-100"
                    >
                      Dezenas na grade (15–25)
                    </label>
                    <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
                      <button
                        type="button"
                        onClick={() => {
                          const currentLen = activePool.length || gradePoolSize;
                          const next = Math.max(LOTINHA_MIN_GAME_SIZE, Math.max(gameSize, currentLen - 1));
                          setIsCustomPool(false);
                          setGradePoolSize(next);
                        }}
                        disabled={(activePool.length || gradePoolSize) <= Math.max(LOTINHA_MIN_GAME_SIZE, gameSize)}
                        aria-label="Diminuir dezenas na grade"
                        className="px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <input
                        id="lotinha-grade-input"
                        type="number"
                        min={LOTINHA_MIN_GAME_SIZE}
                        max={LOTINHA_TOTAL_NUMBERS}
                        value={activePool.length}
                        onChange={(e) => {
                          const v = clampInt(
                            Number(e.target.value),
                            LOTINHA_MIN_GAME_SIZE,
                            LOTINHA_TOTAL_NUMBERS,
                            22
                          );
                          setIsCustomPool(false);
                          setGradePoolSize(Math.max(v, gameSize));
                        }}
                        className="w-12 py-1 text-center text-sm font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const currentLen = activePool.length || gradePoolSize;
                          const next = Math.min(LOTINHA_TOTAL_NUMBERS, currentLen + 1);
                          setIsCustomPool(false);
                          setGradePoolSize(next);
                        }}
                        disabled={(activePool.length || gradePoolSize) >= LOTINHA_TOTAL_NUMBERS}
                        aria-label="Aumentar dezenas na grade"
                        className="px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <input
                    type="range"
                    min={Math.max(LOTINHA_MIN_GAME_SIZE, gameSize)}
                    max={LOTINHA_TOTAL_NUMBERS}
                    value={Math.max(gameSize, activePool.length)}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setIsCustomPool(false);
                      setGradePoolSize(Math.max(val, gameSize));
                    }}
                    className="w-full accent-[#7E22CE]"
                  />

                  <div className="rounded-lg border border-purple-200 dark:border-purple-800/70 bg-purple-50/60 dark:bg-purple-950/30 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#581C87] dark:text-purple-200">
                        <Sparkles className="h-3.5 w-3.5 text-[#7E22CE] dark:text-purple-400 shrink-0" aria-hidden="true" />
                        Base: Último concurso + atrasadas
                      </span>
                      <span className="text-[10px] font-mono font-semibold text-[#581C87] dark:text-purple-200 tabular-nums">
                        22 nº → 15 pts em 1/{capture22OneIn.toLocaleString('pt-BR')}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyLastDrawPlusOverdueGrade(20)}
                        disabled={effectiveAllDraws.length === 0}
                        title="Usar as 15 dezenas do último concurso e completar até 20 com as 5 mais atrasadas de fora"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] hover:bg-purple-50 dark:hover:bg-purple-950/45 border border-purple-200 dark:border-purple-800/70 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors tabular-nums"
                      >
                        Últ. conc. + atrasadas (20 nº)
                      </button>
                      <button
                        type="button"
                        onClick={() => applyLastDrawPlusOverdueGrade(22)}
                        disabled={effectiveAllDraws.length === 0}
                        title="Usar as 15 dezenas do último concurso e completar até 22 com as 7 mais atrasadas de fora (todas as 15 sorteadas cabem em 1 a cada 19 concursos)"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors tabular-nums"
                      >
                        Últ. conc. + atrasadas (22 nº)
                      </button>
                      {isCustomPool &&
                        activePool.length >= LOTINHA_MIN_GAME_SIZE &&
                        activePool.length < 22 && (
                          <button
                            type="button"
                            onClick={expandCustomPoolTo22}
                            title={`Completar sua grade atual (${activePool.length} nº) até 22 dezenas com as mais atrasadas de fora`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 rounded-md transition-colors tabular-nums"
                          >
                            Completar p/ 22 (+{22 - activePool.length} atrasadas)
                          </button>
                        )}
                    </div>
                    <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug">
                      Pega as 15 dezenas do último sorteio e completa com as mais atrasadas de fora. Em 22 nº, as 15 sorteadas cabem na grade em 1 a cada {capture22OneIn.toLocaleString('pt-BR')} concursos.
                    </p>
                  </div>

                  {activePool.length > gameSize && (
                    <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 pt-0.5 cursor-pointer select-none">
                      <span>Priorizar exclusões disjuntas (garantia combinatória)</span>
                      <input
                        type="checkbox"
                        checked={useDisjoint}
                        onChange={(e) => setUseDisjoint(e.target.checked)}
                        className="h-4 w-4 rounded accent-[#7E22CE]"
                      />
                    </label>
                  )}
                </div>
              )}

              {/* Dezenas por jogo (15..23) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="lotinha-size-input"
                    className="text-xs font-semibold text-[#141923] dark:text-slate-100"
                  >
                    Dezenas por jogo (15–23)
                  </label>
                  <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
                    <button
                      type="button"
                      onClick={() =>
                        handleChangeGameSize(clampLotinhaSize(gameSize - 1))
                      }
                      disabled={gameSize <= LOTINHA_MIN_GAME_SIZE}
                      aria-label="Diminuir dezenas por jogo"
                      className="px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <input
                      id="lotinha-size-input"
                      type="number"
                      min={LOTINHA_MIN_GAME_SIZE}
                      max={LOTINHA_MAX_GAME_SIZE}
                      value={gameSize}
                      onChange={(e) => {
                        const v = clampInt(
                          Number(e.target.value),
                          LOTINHA_MIN_GAME_SIZE,
                          LOTINHA_MAX_GAME_SIZE,
                          18
                        );
                        handleChangeGameSize(clampLotinhaSize(v));
                      }}
                      className="w-12 py-1 text-center text-sm font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleChangeGameSize(clampLotinhaSize(gameSize + 1))
                      }
                      disabled={gameSize >= LOTINHA_MAX_GAME_SIZE}
                      aria-label="Aumentar dezenas por jogo"
                      className="px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-9 gap-1.5">
                  {LOTINHA_SIZES.map((sz) => {
                    const active = gameSize === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => handleChangeGameSize(sz)}
                        className={`py-1.5 px-1 text-xs font-mono font-bold rounded-md border transition-colors tabular-nums ${
                          active
                            ? 'bg-[#7E22CE] border-[#7E22CE] text-white'
                            : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-[#141923] dark:text-slate-100 hover:border-slate-400 dark:hover:border-slate-500'
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* ACTIVE SIZE LIMITS, PAYOUT CARD & STAKE INPUT */}
              <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3 tabular-nums">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Aposta Mín.</span>
                    <strong className="text-[#141923] dark:text-slate-100">
                      {formatCurrencyBRL(activeProfile.apostaMinima)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Aposta Máx.</span>
                    <strong className="text-[#141923] dark:text-slate-100">
                      {formatCurrencyBRL(activeProfile.apostaMaxima)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Bilhete Base</span>
                    <strong className="text-[#141923] dark:text-slate-100">
                      {formatCurrencyBRL(activeProfile.bilhete)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Prêmio Máx.</span>
                    <strong className="text-[#15803D] dark:text-emerald-400">
                      {formatCurrencyBRL(activeProfile.premiacaoMaxima)}
                    </strong>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600 dark:text-slate-300">
                    <span>
                      Prêmios para {gameSize} nº (bilhete {formatCurrencyBRL(effectiveStake)})
                    </span>
                    <span className="font-semibold text-[#7E22CE] dark:text-purple-400">
                      15 pts: 1 em {oneIn15.toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {LOTINHA_PRIZE_TIERS.map((tier) => {
                      const baseVal = activeProfile.prizes[tier] ?? 0;
                      if (baseVal <= 0) return null;
                      const scaledVal = getLotinhaPrize(gameSize, tier, effectiveStake);
                      return (
                        <div
                          key={tier}
                          className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2"
                        >
                          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            {tier} acertos
                          </span>
                          <span className="text-xs font-mono font-bold text-[#15803D] dark:text-emerald-400">
                            {formatCurrencyBRL(scaledVal)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <label
                    htmlFor="lotinha-stake-input"
                    className="text-xs font-semibold text-[#141923] dark:text-slate-100"
                  >
                    Valor por bilhete (R$ {activeProfile.apostaMinima} a {activeProfile.apostaMaxima})
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="lotinha-stake-input"
                      type="number"
                      min={activeProfile.apostaMinima}
                      max={activeProfile.apostaMaxima}
                      step={1}
                      value={effectiveStake}
                      onChange={(e) => {
                        const v = Number.parseFloat(e.target.value);
                        setStake(Number.isFinite(v) ? v : 1);
                      }}
                      className="w-20 px-2.5 py-1 text-sm font-mono font-bold text-center border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#131924] focus:outline-none focus:border-[#7E22CE]"
                    />
                    <button
                      type="button"
                      onClick={() => setStake(1)}
                      className="px-2 py-1 text-[11px] font-semibold bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-md hover:border-[#7E22CE] whitespace-nowrap shrink-0"
                    >
                      R$ 1
                    </button>
                    <button
                      type="button"
                      onClick={() => setStake(activeProfile.apostaMaxima)}
                      className="px-2 py-1 text-[11px] font-semibold bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-md hover:border-[#7E22CE] whitespace-nowrap shrink-0"
                    >
                      Máx
                    </button>
                  </div>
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
                    aria-checked={simScope === 'grade15'}
                    onClick={() => setSimScope('grade15')}
                    className={`py-1 px-2 rounded font-semibold transition-colors ${
                      simScope === 'grade15'
                        ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    Se 15 na grade ({minMaxSim.gradeSize})
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={simScope === 'universo25'}
                    onClick={() => setSimScope('universo25')}
                    className={`py-1 px-2 rounded font-semibold transition-colors ${
                      simScope === 'universo25'
                        ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    Sorteio geral (25 nº)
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
                          {simScope === 'grade15' ? '1 jogo' : 'Na grade'}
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
                                    className="font-bold text-[#141923] dark:text-slate-100 hover:text-[#7E22CE] underline decoration-dotted underline-offset-2"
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
                                        : 'text-[#141923] dark:text-slate-100 hover:text-[#7E22CE]'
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
                                {simScope === 'grade15' ? (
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
                      className="px-2 py-0.5 font-semibold text-[#581C87] dark:text-purple-200 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/50 border border-purple-200 dark:border-purple-800/70 rounded transition-colors whitespace-nowrap shrink-0"
                    >
                      Aplicar {minMaxSim.anyPaidMaxGames}{' '}
                      {minMaxSim.anyPaidMaxGames === 1 ? 'jogo' : 'jogos'}
                    </button>
                  )}
                </div>
              </div>

              {/* Quantidade de jogos (1..200) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="lotinha-game-count-input"
                    className="text-xs font-semibold text-[#141923] dark:text-slate-100"
                  >
                    Quantidade de jogos
                  </label>
                  <div className="inline-flex items-center gap-2">
                    <input
                      id="lotinha-game-count-input"
                      type="number"
                      min={1}
                      max={200}
                      value={gameCount}
                      onChange={(e) =>
                        setGameCount(clampInt(Number(e.target.value), 1, 200, 5))
                      }
                      className="w-14 py-0.5 text-center text-xs font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#131924] focus:border-[#7E22CE] focus:outline-none"
                    />
                    <span className="font-mono text-xs font-bold text-[#141923] dark:text-slate-100 tabular-nums">
                      ({formatCurrencyBRL(gameCount * effectiveStake)})
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 3, 5, 10, 15, 20, 30].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setGameCount(cnt)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono font-semibold tabular-nums border transition-colors ${
                        gameCount === cnt
                          ? 'bg-[#141923] text-white border-[#141923]'
                          : 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Garantia em tempo real para a combinação atual */}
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
                            : 'text-[#7E22CE] dark:text-purple-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {currentGuarantee.useDisjoint
                          ? currentGuarantee.guaranteedPrizeInGrade > 0
                            ? `Prêmio garantido na grade: ${currentGuarantee.guaranteedMinHitsInGrade}+ acertos (${formatCurrencyBRL(currentGuarantee.guaranteedPrizeInGrade)} mín.)`
                            : `Garantia na grade: mínimo de ${currentGuarantee.guaranteedMinHitsInGrade} acertos`
                          : 'Cobertura atual (Surpresinha / Sem desdobramento)'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                      {currentGuarantee.useDisjoint ? (
                        <>
                          Com <strong>{currentGuarantee.gameCount}</strong>{' '}
                          {currentGuarantee.gameCount === 1 ? 'jogo' : 'jogos'} de{' '}
                          <strong>{currentGuarantee.gameSize}</strong> nº na grade de{' '}
                          <strong>{currentGuarantee.gradeSize}</strong> nº (se as 15 sorteadas caírem na grade).
                          {currentGuarantee.excludedPerGame > 0 &&
                            ` ${currentGuarantee.disjointGamesUsed} de ${currentGuarantee.maxDisjointGames} exclusões disjuntas ativas.`}
                        </>
                      ) : (
                        <>
                          {currentGuarantee.gameCount}{' '}
                          {currentGuarantee.gameCount === 1 ? 'jogo aleatório' : 'jogos aleatórios'}{' '}
                          de <strong>{currentGuarantee.gameSize}</strong> nº em {currentGuarantee.gradeSize} dezenas (piso por jogo:{' '}
                          {currentGuarantee.guaranteedMinHitsUniversal} pts). Ative &ldquo;Da grade&rdquo; com exclusões disjuntas para garantia combinatória.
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
                          Se 15 na grade ({currentGuarantee.gradeSize})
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
                                {fmtProb(tier.grade15Prob, tier.isGuaranteedInGrade)}
                              </span>
                            </td>
                            <td className="py-1.5 px-1.5 text-right">
                              {fmtProb(
                                tier.universo25Prob,
                                tier.isGuaranteedInGrade &&
                                  currentGuarantee.gradeSize >= LOTINHA_TOTAL_NUMBERS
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
                                  className="font-semibold text-[#7E22CE] dark:text-purple-400 hover:underline underline-offset-2"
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
            </div>
          ) : (
            <div className="space-y-2">
              <textarea
                rows={5}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="Cole um jogo por linha (15 a 23 dezenas de 01 a 25)..."
                className="w-full p-2.5 text-xs font-mono border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-[#7E22CE]"
              />
              <button
                type="button"
                onClick={() => {
                  const parsed = parseImportedLotinhaLines(importText);
                  if (parsed.length === 0) {
                    onNotify(
                      'Nenhuma linha válida encontrada (cada jogo deve ter entre 15 e 23 dezenas de 01 a 25).',
                      'warning'
                    );
                    return;
                  }
                  setImportedGames(
                    parsed.map((nums, idx) => ({
                      id: `lotinha-imp-${Date.now()}-${idx}`,
                      titulo: `Lotinha Importado #${idx + 1}`,
                      nums,
                      stake: clampLotinhaStake(clampLotinhaSize(nums.length), effectiveStake),
                    }))
                  );
                  onNotify(`${parsed.length} jogo(s) importado(s) para a Lotinha.`, 'success');
                }}
                className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#141923] hover:bg-slate-800 rounded-lg transition-colors"
              >
                Carregar jogos colados
              </button>
            </div>
          )}

          {/* TOTAL COST & GENERATE CTA */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 tabular-nums">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Investimento total ({generatedGames.length} jogos):{' '}
              <strong className="text-sm text-[#141923] dark:text-slate-100">
                {formatCurrencyBRL(
                  generatedGames.reduce((acc, g) => acc + g.stake, 0)
                )}
              </strong>
            </div>
            <button
              type="button"
              onClick={() => {
                if (inputMode === 'importar') setInputMode('estrategia');
                setImportedGames(null);
                setPlottedGame(null);
                setGamesView('gerados');
                setGenerationSeed((s) => s + 1);
                onNotify(
                  `${gameCount} jogo(s) de ${gameSize} dezenas gerado(s).`,
                  'success'
                );
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Dices className="h-4 w-4" aria-hidden="true" />
              <span>Gerar novos jogos</span>
            </button>
          </div>
        </section>
      </div>

      {/* CONFERIDOR DA LOTINHA + ENVIAR PARA BOLÕES E SALDO */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
              Conferidor da Lotinha &amp; Saldo
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Confira seus jogos contra qualquer concurso da Lotofácil ou resultado manual e lance o saldo nos bolões.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 max-w-full">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                inputMode="numeric"
                value={contestLookupInput}
                onChange={(e) => setContestLookupInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleLookupContest();
                }}
                placeholder="Concurso (vazio = último)"
                className="w-44 sm:w-48 px-3 py-2 text-xs border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-[#7E22CE] tabular-nums"
              />
              <button
                type="button"
                disabled={isLookingUpContest}
                onClick={() => void handleLookupContest()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {isLookingUpContest ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Buscar</span>
              </button>
            </div>
          </div>
        </div>

        {/* MANUAL 15 NUMBERS INPUT */}
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={manualDrawInput}
            onChange={(e) => setManualDrawInput(e.target.value)}
            placeholder="Ou cole as 15 dezenas sorteadas (01 a 25) para conferir..."
            className="flex-1 px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-[#7E22CE]"
          />
          <button
            type="button"
            onClick={handleApplyManualDraw}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Conferir dezenas coladas</span>
          </button>
        </div>

        {checkedDraw && (
          <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#141923] dark:text-slate-100 tabular-nums">
                  {checkedDraw.label}
                  {checkedDraw.data ? ` · ${checkedDraw.data}` : ''}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {checkedDraw.dezenas.map((n) => (
                    <span
                      key={n}
                      className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-[#7E22CE] text-white text-xs font-mono font-bold tabular-nums"
                    >
                      {formatLotinhaNum(n)}
                    </span>
                  ))}
                </div>
              </div>

              {onAddBolao && checkSummary && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {alreadySentBolao && onOpenBoloes ? (
                    <button
                      type="button"
                      onClick={onOpenBoloes}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 border border-[#86EFAC] dark:border-emerald-700/70 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Lançado · Ver saldo</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSendToBoloes}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Enviar p/ Bolões e saldo</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {checkSummary && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 tabular-nums text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Jogos conferidos</span>
                    <strong className="text-sm text-[#141923] dark:text-slate-100">
                      {displayedGamesList.length} ({checkSummary.winnersCount} premiado{checkSummary.winnersCount === 1 ? '' : 's'})
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Custo total</span>
                    <strong className="text-sm text-[#141923] dark:text-slate-100">
                      {formatCurrencyBRL(checkSummary.totalCost)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Prêmio apurado</span>
                    <strong className="text-sm text-[#15803D] dark:text-emerald-400">
                      {formatCurrencyBRL(checkSummary.totalPrize)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Saldo líquido</span>
                    <strong
                      className={`text-sm ${
                        checkSummary.netProfit >= 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {checkSummary.netProfit >= 0 ? '+' : ''}
                      {formatCurrencyBRL(checkSummary.netProfit)}
                    </strong>
                  </div>
                </div>

                {/* PRIZE TIER CARDS — ONLY WHEN THERE ARE PRIZES */}
                {checkSummary.winnersCount > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 tabular-nums">
                    {LOTINHA_PRIZE_TIERS.map((tier) => {
                      const count = checkSummary.tierCounts[tier];
                      if (count <= 0) return null;
                      return (
                        <div
                          key={tier}
                          className="bg-[#F0FDF4] dark:bg-emerald-950/40 border border-[#86EFAC] dark:border-emerald-700/70 rounded-lg px-3 py-2"
                        >
                          <div className="text-[11px] font-semibold text-[#166534] dark:text-emerald-300">
                            {tier} acertos
                          </div>
                          <div className="text-sm font-extrabold text-[#15803D] dark:text-emerald-400">
                            {count} {count === 1 ? 'jogo' : 'jogos'} ·{' '}
                            {formatCurrencyBRL(checkSummary.tierPrizes[tier])}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* JOGOS DA LOTINHA (GERADOS & SALVOS) */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start max-w-full overflow-x-auto">
            <button
              type="button"
              onClick={() => setGamesView('gerados')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                gamesView === 'gerados'
                  ? 'bg-white dark:bg-[#131924] text-[#7E22CE] dark:text-purple-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
              }`}
            >
              Jogos da Lotinha ({generatedGames.length})
            </button>
            <button
              type="button"
              onClick={() => setGamesView('salvos')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                gamesView === 'salvos'
                  ? 'bg-white dark:bg-[#131924] text-[#7E22CE] dark:text-purple-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
              }`}
            >
              Salvos da Lotinha ({savedGames.length})
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap">
            {gamesView === 'gerados' && generatedGames.length > 0 && (
              <button
                type="button"
                onClick={handleSaveAllGenerated}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Salvar todos</span>
              </button>
            )}
            <button
              type="button"
              disabled={displayedGamesList.length === 0}
              onClick={handleShareWhatsAppBatch}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </button>
            <button
              type="button"
              disabled={displayedGamesList.length === 0}
              onClick={() =>
                onCopyText(buildBatchText(), `${displayedGamesList.length} jogos da Lotinha copiados.`)
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-[#7E22CE] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copiar todos</span>
            </button>
            <button
              type="button"
              disabled={displayedGamesList.length === 0}
              onClick={handleExportTxt}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-[#7E22CE] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>.txt</span>
            </button>
            <button
              type="button"
              disabled={displayedGamesList.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-[#7E22CE] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>.csv</span>
            </button>
            <button
              type="button"
              disabled={displayedGamesList.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-[#7E22CE] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Imprimir</span>
            </button>
          </div>
        </div>

        {/* HISTORICAL SIMULATION BAR FOR ACTIVE LIST */}
        {displayedGamesList.length > 0 && historySim.drawCount > 0 && (
          <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Simulação ({historySim.drawCount} conc.)</span>
              <strong className="text-sm text-[#141923] dark:text-slate-100">
                {historySim.hitsCount[15]}× 15 · {historySim.hitsCount[14]}× 14 · {historySim.hitsCount[13]}× 13 · {historySim.hitsCount[12]}× 12
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Investimento simulado</span>
              <strong className="text-sm text-[#141923] dark:text-slate-100">
                {formatCurrencyBRL(historySim.totalInvestment)}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Prêmios totais</span>
              <strong className="text-sm text-[#15803D] dark:text-emerald-400">
                {formatCurrencyBRL(historySim.totalPrizes)}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Saldo histórico</span>
              <strong
                className={`text-sm ${
                  historySim.netProfit >= 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {historySim.netProfit >= 0 ? '+' : ''}
                {formatCurrencyBRL(historySim.netProfit)}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Retorno (ROI)</span>
              <strong className="text-sm text-[#7E22CE] dark:text-purple-400">
                {historySim.roiPct.toFixed(1)}%
              </strong>
            </div>
          </div>
        )}

        {displayedGamesList.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            {gamesView === 'salvos'
              ? 'Nenhum jogo salvo na Lotinha ainda. Gere jogos acima e clique em "Salvar".'
              : 'Nenhum jogo para exibir.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {displayedGamesList.map((g) => {
              const stats = calcLotinhaGameStats(g.nums, latestDrawSet);
              const sim = historySim.perGame.get(g.id);
              const hits = checkedDraw
                ? g.nums.filter((n) => checkedDrawSet.has(n)).length
                : null;
              const prize =
                hits !== null ? getLotinhaPrize(g.nums.length, hits, g.stake) : 0;
              const isWinner = prize > 0;
              const isSaved = savedGames.some(
                (s) => `${s.nums.join(',')}|${s.stake}` === `${g.nums.join(',')}|${g.stake}`
              );

              return (
                <article
                  key={g.id}
                  className={`rounded-xl border p-3.5 sm:p-4 space-y-3 transition-colors ${
                    checkedDraw
                      ? isWinner
                        ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-700/70'
                        : 'bg-slate-50/80 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800'
                      : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100 break-words">
                        {g.titulo}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        {g.nums.length} dezenas · Bilhete {formatCurrencyBRL(g.stake)} · P/I{' '}
                        {stats.pares}/{stats.impares} · Mold. {stats.moldura} · Soma{' '}
                        {stats.soma}
                        {stats.repetidasUltimo !== null
                          ? ` · Rep. últ. ${stats.repetidasUltimo}`
                          : ''}
                      </p>
                      {checkedDraw && hits !== null && (
                        <p
                          className={`text-xs font-bold tabular-nums mt-1 ${
                            isWinner ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {hits} acertos no {checkedDraw.label}
                          {isWinner ? ` · Prêmio: ${formatCurrencyBRL(prize)}` : ' · Sem prêmio'}
                        </p>
                      )}
                      {sim && historySim.drawCount > 0 && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          Histórico ({historySim.drawCount} conc.): média{' '}
                          {sim.avgHits.toFixed(1)} · máx {sim.maxHits} ·{' '}
                          {sim.premiados} prêmio(s) ({formatCurrencyBRL(sim.totalPrize)})
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5 sm:overflow-visible sm:flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={() => setPlottedGame(g)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:border-[#7E22CE] rounded-md whitespace-nowrap shrink-0"
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        <span>Grade</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(
                            formatLotinhaGameList(g.nums),
                            `${g.titulo} copiado.`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:border-[#7E22CE] rounded-md whitespace-nowrap shrink-0"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>Copiar</span>
                      </button>
                      {gamesView === 'gerados' ? (
                        <button
                          type="button"
                          onClick={() => handleSaveOneGame(g)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border rounded-md whitespace-nowrap shrink-0 ${
                            isSaved
                              ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-700/70 text-[#15803D] dark:text-emerald-400'
                              : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#7E22CE]'
                          }`}
                        >
                          {isSaved ? (
                            <Check className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{isSaved ? 'Salvo' : 'Salvar'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDeleteSaved(g.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-rose-600 dark:text-rose-400 hover:border-rose-300 rounded-md whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Excluir</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* NUMBERS PILLS */}
                  <div className="flex flex-wrap gap-1.5 tabular-nums">
                    {g.nums.map((n) => {
                      const hit = checkedDraw && checkedDrawSet.has(n);
                      return (
                        <span
                          key={n}
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-md text-xs font-mono font-bold ${
                            hit
                              ? 'bg-[#15803D] text-white'
                              : checkedDraw
                                ? 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200'
                                : 'bg-purple-50 dark:bg-purple-950/40 text-[#581C87] dark:text-purple-200 border border-purple-200/80 dark:border-purple-800/70'
                          }`}
                        >
                          {formatLotinhaNum(n)}
                        </span>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* TABELA COMPLETA DE PREMIAÇÃO & ROI COMPARATIVO (15 A 23 DEZENAS) */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
              Tabela Oficial Lotinha (15 a 23 dezenas) &amp; Simulador ROI
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Valores base por bilhete de R$ 1,00, limites de aposta e retorno simulado em{' '}
              {activeDraws.length.toLocaleString('pt-BR')} sorteios da Lotofácil.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto max-w-full">
          <table className="w-full text-left text-xs border-collapse tabular-nums min-w-[820px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                <th className="py-2 pr-3">Dezenas</th>
                <th className="py-2 px-2">Aposta Mín./Máx.</th>
                <th className="py-2 px-2">Prêmio Máx.</th>
                <th className="py-2 px-2">15 acertos</th>
                <th className="py-2 px-2">14 acertos</th>
                <th className="py-2 px-2">13 acertos</th>
                <th className="py-2 px-2">12 acertos</th>
                <th className="py-2 px-2">Chance 15 pts</th>
                <th className="py-2 px-2">Prêmios (Sim.)</th>
                <th className="py-2 pl-2 text-right">ROI Simulado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {roiTable.map((row) => {
                const prof = LOTINHA_PROFILES[row.size];
                const isSelected = row.size === gameSize;
                const p15 = lotinhaHitProb(row.size, 15);
                const oneIn = p15 > 0 ? Math.round(1 / p15) : 0;
                return (
                  <tr
                    key={row.size}
                    onClick={() => handleChangeGameSize(row.size)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-purple-50/70 dark:bg-purple-950/35' : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <td className="py-2.5 pr-3 font-bold text-[#141923] dark:text-slate-100">
                      {row.size} dezenas
                    </td>
                    <td className="py-2.5 px-2 text-slate-600 dark:text-slate-300">
                      {formatCurrencyBRL(prof.apostaMinima)} – {formatCurrencyBRL(prof.apostaMaxima)}
                    </td>
                    <td className="py-2.5 px-2 font-semibold text-slate-800 dark:text-slate-100">
                      {formatCurrencyBRL(prof.premiacaoMaxima)}
                    </td>
                    <td className="py-2.5 px-2 font-bold text-[#15803D] dark:text-emerald-400">
                      {prof.prizes[15] ? formatCurrencyBRL(prof.prizes[15]) : '—'}
                    </td>
                    <td className="py-2.5 px-2 font-semibold text-slate-700 dark:text-slate-200">
                      {prof.prizes[14] ? formatCurrencyBRL(prof.prizes[14]) : '—'}
                    </td>
                    <td className="py-2.5 px-2 font-semibold text-slate-700 dark:text-slate-200">
                      {prof.prizes[13] ? formatCurrencyBRL(prof.prizes[13]) : '—'}
                    </td>
                    <td className="py-2.5 px-2 font-semibold text-slate-700 dark:text-slate-200">
                      {prof.prizes[12] ? formatCurrencyBRL(prof.prizes[12]) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-slate-600 dark:text-slate-300">
                      1 em {oneIn.toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2.5 px-2 text-slate-700 dark:text-slate-200">
                      {activeDraws.length > 0
                        ? `${row.premiadosCount} (${row.hitRatePct.toFixed(1)}%)`
                        : '—'}
                    </td>
                    <td
                      className={`py-2.5 pl-2 text-right font-bold ${
                        row.roiPct >= 100 ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {activeDraws.length > 0
                        ? `${row.roiPct.toFixed(1)}% (${formatCurrencyBRL(row.totalPrizes)})`
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
