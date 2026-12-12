import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
  RefreshCw,
  Search,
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
  syncClearMegaSenaGamesFromCloud,
  syncDeleteMegaSenaGameFromCloud,
  syncSaveMegaSenaGamesToCloud,
} from '../utils/cloudSync';
import { isCachedHistoryStale } from '../utils/historyCache';
import { downloadTextFile, formatCurrencyBRL } from '../utils/lotomania';
import {
  MEGASENA_ALT_DRAW_SIZE,
  MEGASENA_ALT_PROFILES,
  MEGASENA_ALT_SIZES,
  MEGASENA_ALT_TOTAL_NUMBERS,
  analyzeMegaSenaDraws,
  calcMegaSenaAltGameStats,
  clampMegaSenaAltSize,
  clampMegaSenaAltStake,
  compareMegaSenaAltSizesROI,
  formatMegaSenaAltGameList,
  formatMegaSenaAltNum,
  generateMegaSenaAltBatch,
  getMegaSenaAltPrize,
  megaSenaAltGradeCaptureAtLeastProb,
  megaSenaAltHitProb,
  readCachedMegaSenaHistory,
  readStoredMegaSenaAltSavedGames,
  simulateMegaSenaAltMinMax,
  writeCachedMegaSenaHistory,
  writeStoredMegaSenaAltSavedGames,
  type CachedMegaSenaHistory,
  type MegaSenaAltGameSize,
  type MegaSenaAltGeneratorMode,
  type MegaSenaAltSavedGame,
  type MegaSenaAltSimScope,
} from '../utils/megasenaAlternativa';

type AnalysisWindow = 10 | 20 | 50 | 100 | 'all';
type GridView = 'freq' | 'atraso' | 'ultimo' | 'fixar';
type InputMode = 'estrategia' | 'disjunto' | 'surpresinha' | 'importar';
type GamesView = 'gerados' | 'salvos';

const WINDOW_OPTIONS: { value: AnalysisWindow; label: string }[] = [
  { value: 10, label: '10' },
  { value: 20, label: '20' },
  { value: 50, label: '50' },
  { value: 100, label: '100' },
  { value: 'all', label: 'Todos' },
];

const MEGASENA_LOCAL_DRAWS_KEY = 'megasena_alt_local_draws_v1';

interface MegaSenaAltGameItem {
  id: string;
  titulo: string;
  nums: number[];
  stake: number;
  nota?: string;
}

interface MegaSenaAlternativaTabProps {
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: ToastKind) => void;
  onAddBolao?: (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => void;
  onOpenBoloes?: () => void;
  onSavedCountChange?: (count: number) => void;
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function parseMegaSenaDrawInput(raw: string): number[] | null {
  const matches = raw.match(/\d{1,2}/g);
  if (!matches) return null;
  const set = new Set<number>();
  for (const token of matches) {
    const n = Number.parseInt(token, 10);
    if (n >= 1 && n <= MEGASENA_ALT_TOTAL_NUMBERS) {
      set.add(n);
    }
  }
  if (set.size !== MEGASENA_ALT_DRAW_SIZE) return null;
  return Array.from(set).sort((a, b) => a - b);
}

function parseImportedMegaSenaLines(raw: string): number[][] {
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
      if (n >= 1 && n <= MEGASENA_ALT_TOTAL_NUMBERS) set.add(n);
    }
    if (set.size >= 7 && set.size <= 45) {
      games.push(Array.from(set).sort((a, b) => a - b));
    }
  }
  return games;
}

function readLocalMegaSenaDraws(): HistoricalDraw[] {
  try {
    const raw = localStorage.getItem(MEGASENA_LOCAL_DRAWS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is HistoricalDraw =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as HistoricalDraw).concurso === 'number' &&
        Array.isArray((item as HistoricalDraw).dezenas) &&
        (item as HistoricalDraw).dezenas.length === MEGASENA_ALT_DRAW_SIZE
    );
  } catch {
    return [];
  }
}

function writeLocalMegaSenaDraws(draws: HistoricalDraw[]): void {
  try {
    localStorage.setItem(MEGASENA_LOCAL_DRAWS_KEY, JSON.stringify(draws.slice(0, 50)));
  } catch {
    // ignore quota errors
  }
}

export function MegaSenaAlternativaTab({
  onCopyText,
  onNotify,
  onAddBolao,
  onOpenBoloes,
  onSavedCountChange,
}: MegaSenaAlternativaTabProps) {
  const isOnline = useOnlineStatus();

  const [cachedInit] = useState<CachedMegaSenaHistory | null>(() =>
    readCachedMegaSenaHistory()
  );
  const [officialDraws, setOfficialDraws] = useState<HistoricalDraw[]>(
    () => cachedInit?.draws ?? []
  );
  const [localDraws, setLocalDraws] = useState<HistoricalDraw[]>(() =>
    readLocalMegaSenaDraws()
  );
  const [sourceLabel, setSourceLabel] = useState<string>(
    () => cachedInit?.fonte ?? ''
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [windowSize, setWindowSize] = useState<AnalysisWindow>(100);
  const [gridView, setGridView] = useState<GridView>('freq');
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);

  // Generator config
  const [gameSize, setGameSize] = useState<MegaSenaAltGameSize>(10);
  const [stake, setStake] = useState<number>(1);
  const [gameCount, setGameCount] = useState<number>(5);
  const [inputMode, setInputMode] = useState<InputMode>('estrategia');
  const [showAllProfilesTable, setShowAllProfilesTable] = useState<boolean>(false);

  // Pool / grade selection (7..60 out of 60)
  const [gradePoolSize, setGradePoolSize] = useState<number>(30);
  const [poolNums, setPoolNums] = useState<number[]>(() =>
    Array.from({ length: 30 }, (_, i) => i + 1)
  );
  const [isCustomPool, setIsCustomPool] = useState<boolean>(false);
  const [fixedNums, setFixedNums] = useState<number[]>([]);

  // Simulation & generation
  const [simScope, setSimScope] = useState<MegaSenaAltSimScope>('grade6');
  const [simSeed, setSimSeed] = useState<number>(0);
  const [importText, setImportText] = useState<string>('');
  const [importedGames, setImportedGames] = useState<MegaSenaAltGameItem[] | null>(null);
  const [generationSeed, setGenerationSeed] = useState<number>(0);
  const [plottedGame, setPlottedGame] = useState<MegaSenaAltGameItem | null>(null);

  // Saved games & switcher
  const [savedGames, setSavedGames] = useState<MegaSenaAltSavedGame[]>(() =>
    readStoredMegaSenaAltSavedGames()
  );
  const [gamesView, setGamesView] = useState<GamesView>('gerados');

  // Conferidor state
  const [contestLookupInput, setContestLookupInput] = useState<string>('');
  const [manualDrawInput, setManualDrawInput] = useState<string>('');
  const [isLookingUpContest, setIsLookingUpContest] = useState<boolean>(false);
  const [checkedDraw, setCheckedDraw] = useState<HistoricalDraw | null>(null);
  const [manualNewDrawConcurso, setManualNewDrawConcurso] = useState<string>('');
  const [manualNewDrawDezenas, setManualNewDrawDezenas] = useState<string>('');
  const [showManualDrawModal, setShowManualDrawModal] = useState<boolean>(false);

  const autoLoadedRef = useRef(false);

  const mergedDraws = useMemo(() => {
    const map = new Map<number, HistoricalDraw>();
    for (const d of officialDraws) map.set(d.concurso, d);
    for (const d of localDraws) map.set(d.concurso, d);
    return Array.from(map.values()).sort((a, b) => b.concurso - a.concurso);
  }, [officialDraws, localDraws]);

  const fetchOfficialHistory = useCallback(
    async (forceRefresh = false) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const qs = forceRefresh ? 'limit=250&refresh=1' : 'limit=250';
        const res = await fetch(`/api/megasena/historico?${qs}`);
        const body = (await res.json()) as {
          concursos?: HistoricalDraw[];
          fonte?: string;
          atualizadoEm?: string;
          error?: string;
        };
        if (!res.ok || !Array.isArray(body.concursos) || body.concursos.length === 0) {
          throw new Error(
            body.error ?? 'Não foi possível carregar os concursos da Mega-Sena.'
          );
        }
        setOfficialDraws(body.concursos);
        const fonte = body.fonte ?? 'Histórico oficial Mega-Sena';
        setSourceLabel(fonte);
        writeCachedMegaSenaHistory({
          draws: body.concursos,
          fonte,
          fetchedAt: body.atualizadoEm ?? new Date().toISOString(),
        });
        if (forceRefresh) {
          onNotify(
            `Base da Mega-Sena atualizada (${body.concursos.length} concursos).`,
            'success'
          );
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Falha ao consultar concursos da Mega-Sena.';
        setLoadError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    if (autoLoadedRef.current) return;
    autoLoadedRef.current = true;
    const stale = !cachedInit
      ? true
      : isCachedHistoryStale(
          {
            draws: cachedInit.draws,
            fonte: cachedInit.fonte,
            atualizadoEm: cachedInit.fetchedAt,
          },
          60 * 60 * 1000
        );
    if (stale && isOnline) {
      void fetchOfficialHistory(false);
    }
  }, [cachedInit, fetchOfficialHistory, isOnline]);

  useEffect(() => {
    const onStorageUpdated = () => {
      setSavedGames(readStoredMegaSenaAltSavedGames());
    };
    window.addEventListener('loterias-storage-updated', onStorageUpdated);
    return () => {
      window.removeEventListener('loterias-storage-updated', onStorageUpdated);
    };
  }, []);

  useEffect(() => {
    onSavedCountChange?.(savedGames.length);
  }, [savedGames.length, onSavedCountChange]);

  const analysis = useMemo(() => {
    if (mergedDraws.length === 0) return null;
    return analyzeMegaSenaDraws(mergedDraws, windowSize);
  }, [mergedDraws, windowSize]);

  const latestDraw = mergedDraws[0] ?? null;
  const latestDrawSet = useMemo(
    () => (latestDraw ? new Set(latestDraw.dezenas) : null),
    [latestDraw]
  );

  useEffect(() => {
    if (!checkedDraw && latestDraw) {
      setCheckedDraw(latestDraw);
      setManualDrawInput(latestDraw.dezenas.map(formatMegaSenaAltNum).join(' '));
    }
  }, [checkedDraw, latestDraw]);

  const currentProfile = MEGASENA_ALT_PROFILES[gameSize];
  const clampedStake = clampMegaSenaAltStake(gameSize, stake);

  const handleSelectGameSize = (nextSize: MegaSenaAltGameSize) => {
    setGameSize(nextSize);
    setStake((prev) => clampMegaSenaAltStake(nextSize, prev));
    if (gradePoolSize < nextSize) {
      setGradePoolSize(Math.min(MEGASENA_ALT_TOTAL_NUMBERS, Math.max(nextSize, 30)));
    }
    setImportedGames(null);
  };

  // Sync automatic grade pool when not custom
  useEffect(() => {
    if (isCustomPool) return;
    const effectiveV = Math.max(gameSize, Math.min(MEGASENA_ALT_TOTAL_NUMBERS, gradePoolSize));
    if (analysis && analysis.drawCount > 0) {
      const scored = [...analysis.numberStats].sort(
        (a, b) => b.freq - a.freq || b.atraso - a.atraso || a.num - b.num
      );
      setPoolNums(scored.slice(0, effectiveV).map((s) => s.num).sort((a, b) => a - b));
    } else {
      setPoolNums(Array.from({ length: effectiveV }, (_, i) => i + 1));
    }
  }, [analysis, gameSize, gradePoolSize, isCustomPool]);

  const activeGradeNums = useMemo(() => {
    const clean = Array.from(
      new Set(poolNums.filter((n) => n >= 1 && n <= MEGASENA_ALT_TOTAL_NUMBERS))
    ).sort((a, b) => a - b);
    if (clean.length >= gameSize) return clean;
    return Array.from({ length: MEGASENA_ALT_TOTAL_NUMBERS }, (_, i) => i + 1);
  }, [gameSize, poolNums]);

  const activeGradeSet = useMemo(() => new Set(activeGradeNums), [activeGradeNums]);
  const fixedSet = useMemo(() => new Set(fixedNums), [fixedNums]);

  const applyPoolPreset = (kind: 'quentes' | 'atrasadas' | 'equilibrado' | 'todas') => {
    if (kind === 'todas') {
      setIsCustomPool(false);
      setGradePoolSize(60);
      setPoolNums(Array.from({ length: 60 }, (_, i) => i + 1));
      onNotify('Grade completa de 60 dezenas ativada.', 'info');
      return;
    }

    const targetLen = Math.max(gameSize, Math.min(60, gradePoolSize));
    if (!analysis || analysis.drawCount === 0) {
      onNotify('Carregue os concursos oficiais primeiro para usar presets estatísticos.', 'warning');
      return;
    }

    let ordered: number[] = [];
    if (kind === 'quentes') {
      ordered = [...analysis.numberStats]
        .sort((a, b) => b.freq - a.freq || a.atraso - b.atraso || a.num - b.num)
        .slice(0, targetLen)
        .map((s) => s.num);
    } else if (kind === 'atrasadas') {
      ordered = [...analysis.numberStats]
        .sort((a, b) => b.atraso - a.atraso || b.freq - a.freq || a.num - b.num)
        .slice(0, targetLen)
        .map((s) => s.num);
    } else {
      const maxF = Math.max(1, analysis.maxFreq);
      const maxA = Math.max(1, analysis.maxAtrasoAtual);
      ordered = [...analysis.numberStats]
        .sort((a, b) => {
          const sa = 0.55 * (a.freq / maxF) + 0.45 * (a.atraso / maxA);
          const sb = 0.55 * (b.freq / maxF) + 0.45 * (b.atraso / maxA);
          return sb - sa || a.num - b.num;
        })
        .slice(0, targetLen)
        .map((s) => s.num);
    }

    setIsCustomPool(true);
    setPoolNums(ordered.sort((a, b) => a - b));
    setFixedNums((prev) => prev.filter((n) => ordered.includes(n)));
    onNotify(`Grade ajustada com ${ordered.length} dezenas.`, 'success');
  };

  const togglePoolNumber = (n: number) => {
    setIsCustomPool(true);
    setPoolNums((prev) => {
      if (prev.includes(n)) {
        if (prev.length <= gameSize) {
          onNotify(`A grade precisa manter ao menos ${gameSize} dezenas.`, 'warning');
          return prev;
        }
        setFixedNums((fx) => fx.filter((x) => x !== n));
        return prev.filter((x) => x !== n);
      }
      return [...prev, n].sort((a, b) => a - b);
    });
  };

  const toggleFixedNumber = (n: number) => {
    setFixedNums((prev) => {
      if (prev.includes(n)) return prev.filter((x) => x !== n);
      const maxFix = Math.max(0, gameSize - 1);
      if (prev.length >= maxFix) {
        onNotify(`Você pode fixar no máximo ${maxFix} dezenas para jogos de ${gameSize}.`, 'warning');
        return prev;
      }
      if (!activeGradeSet.has(n)) {
        setIsCustomPool(true);
        setPoolNums((p) => (p.includes(n) ? p : [...p, n].sort((a, b) => a - b)));
      }
      return [...prev, n].sort((a, b) => a - b);
    });
  };

  // Generate games
  const generatedGames: MegaSenaAltGameItem[] = useMemo(() => {
    if (inputMode === 'importar' && importedGames) {
      return importedGames;
    }
    const mode: MegaSenaAltGeneratorMode =
      inputMode === 'importar' ? 'estrategia' : inputMode;
    const raw = generateMegaSenaAltBatch({
      pool: activeGradeNums,
      gameSize,
      gameCount,
      fixedNums,
      analysis,
      mode,
      generationSeed,
    });
    const modeLabel =
      mode === 'disjunto'
        ? 'Desdobramento'
        : mode === 'surpresinha'
          ? 'Surpresinha'
          : 'Estratégia';
    return raw.map((nums, idx) => ({
      id: `ms-alt-${generationSeed}-${idx + 1}`,
      titulo: `Mega Alt. #${idx + 1} (${nums.length} nº)`,
      nums,
      stake: clampedStake,
      nota: `${modeLabel} · Grade ${activeGradeNums.length} nº`,
    }));
  }, [
    activeGradeNums,
    analysis,
    clampedStake,
    fixedNums,
    gameCount,
    gameSize,
    generationSeed,
    importedGames,
    inputMode,
  ]);

  const activeGames: MegaSenaAltGameItem[] = useMemo(() => {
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

  const totalCost = useMemo(
    () => activeGames.reduce((acc, g) => acc + g.stake, 0),
    [activeGames]
  );

  // Simulation summary
  const simSummary = useMemo(
    () =>
      simulateMegaSenaAltMinMax({
        gradeSize: activeGradeNums.length,
        gameSize,
        scope: simScope,
        stake: clampedStake,
        seed: simSeed,
        activeGradeNums,
        historicalDraws: mergedDraws,
      }),
    [activeGradeNums, clampedStake, gameSize, mergedDraws, simScope, simSeed]
  );

  const roiTable = useMemo(() => compareMegaSenaAltSizesROI(1), []);

  // Save games handlers
  const handleSaveSingleGame = (item: MegaSenaAltGameItem) => {
    const key = [...item.nums].sort((a, b) => a - b).join(',');
    const duplicate = savedGames.some(
      (s) => [...s.nums].sort((a, b) => a - b).join(',') === key && s.stake === item.stake
    );
    if (duplicate) {
      onNotify('Este jogo já está salvo em Meus Jogos (Alternativa).', 'info');
      return;
    }
    const newSaved: MegaSenaAltSavedGame = {
      id: `ms-saved-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      titulo: item.titulo,
      nums: [...item.nums].sort((a, b) => a - b),
      stake: item.stake,
      nota: item.nota,
      createdAt: new Date().toISOString(),
    };
    const next = [newSaved, ...savedGames];
    setSavedGames(next);
    writeStoredMegaSenaAltSavedGames(next);
    syncSaveMegaSenaGamesToCloud([{ ...newSaved, kind: 'alternativa' }]);
    onNotify(`${item.titulo} salvo na Mega-Sena Alternativa.`, 'success');
  };

  const handleSaveAllGames = () => {
    if (generatedGames.length === 0) return;
    const existingKeys = new Set(
      savedGames.map((s) => `${[...s.nums].sort((a, b) => a - b).join(',')}:${s.stake}`)
    );
    const toAdd: MegaSenaAltSavedGame[] = [];
    for (const g of generatedGames) {
      const k = `${[...g.nums].sort((a, b) => a - b).join(',')}:${g.stake}`;
      if (existingKeys.has(k)) continue;
      existingKeys.add(k);
      toAdd.push({
        id: `ms-saved-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        titulo: g.titulo,
        nums: [...g.nums].sort((a, b) => a - b),
        stake: g.stake,
        nota: g.nota,
        createdAt: new Date().toISOString(),
      });
    }
    if (toAdd.length === 0) {
      onNotify('Todos esses jogos já estão salvos.', 'info');
      return;
    }
    const next = [...toAdd, ...savedGames];
    setSavedGames(next);
    writeStoredMegaSenaAltSavedGames(next);
    syncSaveMegaSenaGamesToCloud(toAdd.map((g) => ({ ...g, kind: 'alternativa' })));
    onNotify(`${toAdd.length} jogo(s) salvo(s) na Mega-Sena Alternativa.`, 'success');
  };

  const handleDeleteSavedGame = (id: string) => {
    const next = savedGames.filter((g) => g.id !== id);
    setSavedGames(next);
    writeStoredMegaSenaAltSavedGames(next);
    syncDeleteMegaSenaGameFromCloud(id);
    onNotify('Jogo removido dos salvos.', 'info');
  };

  const handleClearSavedGames = () => {
    const idsToDelete = savedGames.map((g) => g.id);
    setSavedGames([]);
    writeStoredMegaSenaAltSavedGames([]);
    syncClearMegaSenaGamesFromCloud(idsToDelete);
    onNotify('Lista de jogos salvos limpa.', 'info');
  };

  // Import games
  const handleImportSubmit = () => {
    const parsed = parseImportedMegaSenaLines(importText);
    if (parsed.length === 0) {
      onNotify(
        'Nenhum jogo válido encontrado. Informe linhas com 7 a 45 dezenas entre 01 e 60.',
        'warning'
      );
      return;
    }
    const items: MegaSenaAltGameItem[] = parsed.map((nums, idx) => {
      const nearestSize = clampMegaSenaAltSize(nums.length);
      return {
        id: `ms-imp-${Date.now()}-${idx}`,
        titulo: `Importado #${idx + 1} (${nums.length} nº)`,
        nums,
        stake: clampMegaSenaAltStake(nearestSize, clampedStake),
        nota: 'Importado manualmente',
      };
    });
    setImportedGames(items);
    setGamesView('gerados');
    onNotify(`${items.length} jogo(s) importado(s) com sucesso.`, 'success');
  };

  // Conferidor lookup
  const handleLookupContest = async (specificContest?: number | null) => {
    setIsLookingUpContest(true);
    try {
      const qs =
        typeof specificContest === 'number'
          ? `?concurso=${specificContest}`
          : '?refresh=1';
      const res = await fetch(`/api/megasena/resultado${qs}`);
      const data = (await res.json()) as {
        concurso?: number;
        data?: string;
        dezenas?: number[];
        error?: string;
      };
      if (!res.ok || !data.concurso || !Array.isArray(data.dezenas)) {
        throw new Error(data.error ?? 'Concurso da Mega-Sena não encontrado.');
      }
      const draw: HistoricalDraw = {
        concurso: data.concurso,
        data: data.data ?? '',
        dezenas: [...data.dezenas].sort((a, b) => a - b),
      };
      setCheckedDraw(draw);
      setManualDrawInput(draw.dezenas.map(formatMegaSenaAltNum).join(' '));
      onNotify(`Concurso ${draw.concurso} da Mega-Sena carregado no Conferidor.`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao consultar concurso.',
        'warning'
      );
    } finally {
      setIsLookingUpContest(false);
    }
  };

  const handleApplyManualDraw = () => {
    const parsed = parseMegaSenaDrawInput(manualDrawInput);
    if (!parsed) {
      onNotify('Informe exatamente 6 dezenas distintas entre 01 e 60.', 'warning');
      return;
    }
    const draw: HistoricalDraw = {
      concurso: checkedDraw?.concurso ?? 0,
      data: checkedDraw?.data ?? 'Manual',
      dezenas: parsed,
    };
    setCheckedDraw(draw);
    onNotify('Dezenas aplicadas para conferência.', 'success');
  };

  const handleAddLocalDraw = () => {
    const parsedDezenas = parseMegaSenaDrawInput(manualNewDrawDezenas);
    const num = Number.parseInt(manualNewDrawConcurso.trim(), 10);
    if (!Number.isInteger(num) || num < 1) {
      onNotify('Informe um número de concurso válido.', 'warning');
      return;
    }
    if (!parsedDezenas) {
      onNotify('Informe exatamente 6 dezenas distintas entre 01 e 60.', 'warning');
      return;
    }
    const entry: HistoricalDraw = {
      concurso: num,
      data: new Date().toLocaleDateString('pt-BR'),
      dezenas: parsedDezenas,
    };
    const next = [entry, ...localDraws.filter((d) => d.concurso !== num)].sort(
      (a, b) => b.concurso - a.concurso
    );
    setLocalDraws(next);
    writeLocalMegaSenaDraws(next);
    setShowManualDrawModal(false);
    setManualNewDrawConcurso('');
    setManualNewDrawDezenas('');
    onNotify(`Concurso ${num} salvo na base local.`, 'success');
  };

  // Conferidor results
  const checkResults = useMemo(() => {
    if (!checkedDraw) return null;
    const drawSet = new Set(checkedDraw.dezenas);
    let totalInvested = 0;
    let totalPrize = 0;
    let winningGamesCount = 0;

    const rows = activeGames.map((game) => {
      const matched = game.nums.filter((n) => drawSet.has(n));
      const hits = matched.length;
      const prize = getMegaSenaAltPrize(game.nums.length, hits, game.stake);
      totalInvested += game.stake;
      totalPrize += prize;
      if (prize > 0) winningGamesCount++;
      return {
        game,
        matched,
        hits,
        prize,
        hasPrize: prize > 0,
      };
    });

    return {
      rows,
      totalInvested,
      totalPrize,
      netProfit: totalPrize - totalInvested,
      winningGamesCount,
    };
  }, [activeGames, checkedDraw]);

  // Export handlers
  const handleExportTxt = () => {
    if (activeGames.length === 0) return;
    const lines = activeGames.map(
      (g, idx) =>
        `${idx + 1}. ${g.titulo} (${formatCurrencyBRL(g.stake)}): ${formatMegaSenaAltGameList(g.nums)}`
    );
    downloadTextFile(
      `megasena-alternativa-${new Date().toISOString().slice(0, 10)}.txt`,
      lines.join('\n')
    );
    onNotify('Arquivo .txt exportado.', 'success');
  };

  const handleExportCsv = () => {
    if (activeGames.length === 0) return;
    const header = 'Jogo;DezenasQtd;ValorBilhete;Dezenas';
    const body = activeGames.map(
      (g) =>
        `"${g.titulo}";${g.nums.length};"${formatCurrencyBRL(g.stake)}";"${formatMegaSenaAltGameList(g.nums)}"`
    );
    downloadTextFile(
      `megasena-alternativa-${new Date().toISOString().slice(0, 10)}.csv`,
      [header, ...body].join('\n')
    );
    onNotify('Arquivo .csv exportado.', 'success');
  };

  const handleCopyAllGames = () => {
    if (activeGames.length === 0) return;
    const txt = activeGames
      .map((g) => `${g.titulo}: ${formatMegaSenaAltGameList(g.nums)}`)
      .join('\n');
    onCopyText(txt, `${activeGames.length} jogo(s) da Mega-Sena Alternativa`);
  };

  const handleShareWhatsApp = () => {
    if (activeGames.length === 0) return;
    const txt = activeGames
      .map((g) => `*${g.titulo}* (${formatCurrencyBRL(g.stake)}): ${formatMegaSenaAltGameList(g.nums)}`)
      .join('\n');
    onCopyText(txt, 'Texto formatado para WhatsApp');
  };

  const handleSendToBolao = () => {
    if (!onAddBolao || !checkResults) return;
    const avgStake =
      activeGames.length > 0
        ? checkResults.totalInvested / activeGames.length
        : clampedStake;
    const label = checkedDraw?.concurso
      ? `Mega-Sena Alt. · Conc. ${checkedDraw.concurso}`
      : 'Mega-Sena Alternativa';
    onAddBolao({
      modalidade: 'megasena',
      titulo: label,
      concurso: checkedDraw?.concurso ? String(checkedDraw.concurso) : 'Manual',
      data: checkedDraw?.data || new Date().toLocaleDateString('pt-BR'),
      jogosCount: activeGames.length,
      incluirEspelho: false,
      valorAposta: Math.round(avgStake * 100) / 100,
      premioRecebido: Math.round(checkResults.totalPrize * 100) / 100,
      participantes: [],
      nota: `Mega-Sena Alternativa (${activeGames.length} jogos · ${checkResults.winningGamesCount} premiado(s))`,
    });
    onNotify('Resultado lançado em Bolões e saldo.', 'success');
    onOpenBoloes?.();
  };

  const inspectedStat =
    inspectedNum && analysis
      ? analysis.numberStats.find((s) => s.num === inspectedNum) ?? null
      : null;

  const prob6 = megaSenaAltHitProb(gameSize, 6);
  const prob5 = megaSenaAltHitProb(gameSize, 5);
  const prob4 = megaSenaAltHitProb(gameSize, 4);

  const prize6 = getMegaSenaAltPrize(gameSize, 6, clampedStake);
  const prize5 = getMegaSenaAltPrize(gameSize, 5, clampedStake);
  const prize4 = getMegaSenaAltPrize(gameSize, 4, clampedStake);

  return (
    <div className="space-y-6">
      {/* HEADER & OFFICIAL HISTORY BAR */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#141923] dark:text-white">
              Alternativa da Mega-Sena (01 a 60 · 7 a 45 dezenas)
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Análise oficial dos concursos, configuração de jogos alternativos de 7 a 45 dezenas com tabela exata de prêmios, desdobramentos e conferidor.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void fetchOfficialHistory(true)}
              disabled={isLoading || !isOnline}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#009E4C] hover:bg-[#007D3C] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isLoading ? 'Sincronizando...' : 'Atualizar concursos'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowManualDrawModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Adicionar sorteio</span>
            </button>
          </div>
        </div>

        {!isOnline && (
          <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-3 py-2">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Modo offline: usando histórico em cache e sorteios locais.</span>
          </div>
        )}

        {loadError && (
          <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg px-3 py-2">
            {loadError}
          </div>
        )}

        {/* PERIOD WINDOW & QUICK STATS */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Janela de análise:
            </span>
            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {WINDOW_OPTIONS.map((opt) => {
                const active = windowSize === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => setWindowSize(opt.value)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {sourceLabel && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {sourceLabel}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-5 text-xs tabular-nums">
            <div>
              <span className="text-slate-500 dark:text-slate-400">Base: </span>
              <strong className="font-mono text-[#141923] dark:text-white">
                {analysis ? `${analysis.drawCount} conc.` : '0 conc.'}
              </strong>
              {analysis?.lastConcurso && (
                <span className="text-slate-500 dark:text-slate-400">
                  {' '}
                  (últ. {analysis.lastConcurso})
                </span>
              )}
            </div>
            {analysis && (
              <>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Média P/I: </span>
                  <strong className="font-mono text-[#141923] dark:text-white">
                    {analysis.avgPares.toFixed(1)}/{analysis.avgImpares.toFixed(1)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Baixas/Altas: </span>
                  <strong className="font-mono text-[#141923] dark:text-white">
                    {analysis.avgBaixas.toFixed(1)}/{analysis.avgAltas.toFixed(1)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Soma média: </span>
                  <strong className="font-mono text-[#141923] dark:text-white">
                    {Math.round(analysis.avgSoma)}
                  </strong>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* CONFIGURAÇÃO DA ALTERNATIVA (19 MODALIDADES 7 A 45 DEZENAS) */}
      <section
        aria-labelledby="megasena-alt-config-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3
              id="megasena-alt-config-heading"
              className="font-display text-base sm:text-lg font-extrabold text-[#141923] dark:text-white"
            >
              Configuração da Alternativa
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Escolha entre 7 e 45 dezenas por bilhete. Os limites de aposta e premiações atualizam automaticamente.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAllProfilesTable((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#009E4C] dark:text-emerald-400 bg-[#ECFDF5] dark:bg-emerald-950/50 border border-[#A7F3D0] dark:border-emerald-800/70 rounded-lg hover:bg-[#D1FAE5] dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            {showAllProfilesTable ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ocultar tabela completa</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ver todas as 19 modalidades</span>
              </>
            )}
          </button>
        </div>

        {/* 19 GAME SIZE SELECTOR BUTTONS */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Quantidade de dezenas por jogo
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-7 md:grid-cols-10 gap-2">
            {MEGASENA_ALT_SIZES.map((sz) => {
              const active = gameSize === sz;
              const prof = MEGASENA_ALT_PROFILES[sz];
              const paidCount = Object.keys(prof.prizes).length;
              return (
                <button
                  key={sz}
                  type="button"
                  onClick={() => handleSelectGameSize(sz)}
                  className={`min-h-[48px] px-2 py-1.5 rounded-lg border text-center transition-colors tabular-nums flex flex-col items-center justify-center ${
                    active
                      ? 'bg-[#009E4C] border-[#009E4C] text-white shadow-2xs'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-[#141923] dark:text-slate-100 hover:border-[#009E4C]'
                  }`}
                >
                  <span className="font-mono text-sm font-bold leading-tight">{sz} dez.</span>
                  <span
                    className={`text-[10px] leading-tight mt-0.5 ${
                      active ? 'text-emerald-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {paidCount === 3 ? '4, 5 e 6 ac.' : paidCount === 2 ? '5 e 6 ac.' : '6 ac.'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ACTIVE PROFILE SUMMARY + STAKE + PAYOUT TIERS */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* LEFT: LIMITS & STAKE */}
          <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="font-display text-base font-extrabold text-[#141923] dark:text-white">
                {gameSize} dezenas
              </div>
              <span className="text-xs font-semibold text-[#009E4C] dark:text-emerald-400 tabular-nums">
                Bilhete base {formatCurrencyBRL(currentProfile.bilhete)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 tabular-nums">
              <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Aposta Mínima
                </div>
                <div className="font-mono text-sm font-bold text-[#141923] dark:text-white mt-0.5">
                  {formatCurrencyBRL(currentProfile.apostaMinima)}
                </div>
              </div>
              <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Aposta Máxima
                </div>
                <div className="font-mono text-sm font-bold text-[#141923] dark:text-white mt-0.5">
                  {formatCurrencyBRL(currentProfile.apostaMaxima)}
                </div>
              </div>
              <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Premiação Máx.
                </div>
                <div className="font-mono text-sm font-bold text-[#009E4C] dark:text-emerald-400 mt-0.5">
                  {formatCurrencyBRL(currentProfile.premiacaoMaxima)}
                </div>
              </div>
            </div>

            {/* STAKE INPUT */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="megasena-alt-stake-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Valor por bilhete (R$)
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Limite: {formatCurrencyBRL(currentProfile.apostaMinima)} a{' '}
                  {formatCurrencyBRL(currentProfile.apostaMaxima)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Diminuir valor do bilhete"
                  disabled={clampedStake <= currentProfile.apostaMinima}
                  onClick={() =>
                    setStake(
                      clampMegaSenaAltStake(
                        gameSize,
                        clampedStake - (currentProfile.apostaMaxima <= 7 ? 0.5 : 1)
                      )
                    )
                  }
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <input
                  id="megasena-alt-stake-input"
                  type="number"
                  min={currentProfile.apostaMinima}
                  max={currentProfile.apostaMaxima}
                  step="0.5"
                  value={clampedStake}
                  disabled={currentProfile.apostaMinima === currentProfile.apostaMaxima}
                  onChange={(e) =>
                    setStake(
                      clampMegaSenaAltStake(gameSize, Number.parseFloat(e.target.value))
                    )
                  }
                  className="flex-1 min-w-0 px-3 py-2 text-sm font-mono font-bold text-center bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-lg text-[#141923] dark:text-white tabular-nums"
                />
                <button
                  type="button"
                  aria-label="Aumentar valor do bilhete"
                  disabled={clampedStake >= currentProfile.apostaMaxima}
                  onClick={() =>
                    setStake(
                      clampMegaSenaAltStake(
                        gameSize,
                        clampedStake + (currentProfile.apostaMaxima <= 7 ? 0.5 : 1)
                      )
                    )
                  }
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {currentProfile.apostaMaxima > currentProfile.apostaMinima && (
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 2.5, 3, 4, 5, 6, 7, 10, 20, 50, 100]
                    .filter(
                      (v) =>
                        v >= currentProfile.apostaMinima &&
                        v <= currentProfile.apostaMaxima
                    )
                    .slice(0, 6)
                    .map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setStake(val)}
                        className={`px-2 py-1 text-[11px] font-mono font-semibold rounded-md border transition-colors ${
                          Math.abs(clampedStake - val) < 0.001
                            ? 'bg-[#009E4C] border-[#009E4C] text-white'
                            : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {formatCurrencyBRL(val)}
                      </button>
                    ))}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: EXACT PAYOUT TABLE FOR SELECTED SIZE */}
          <div className="lg:col-span-7 bg-[#ECFDF5]/60 dark:bg-emerald-950/25 border border-[#A7F3D0] dark:border-emerald-800/70 rounded-xl p-4 flex flex-col justify-between space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-[#141923] dark:text-white">
                Premiação conforme montar o jogo ({gameSize} dezenas)
              </div>
              <span className="text-xs font-mono text-[#065F46] dark:text-emerald-300 tabular-nums">
                Teto: {formatCurrencyBRL(currentProfile.premiacaoMaxima)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 tabular-nums">
              {[
                { hits: 6, label: '6 acertos (Sena)', prize: prize6, prob: prob6 },
                { hits: 5, label: '5 acertos (Quina)', prize: prize5, prob: prob5 },
                { hits: 4, label: '4 acertos (Quadra)', prize: prize4, prob: prob4 },
              ].map((tier) => {
                const paid = tier.prize > 0;
                const odds = tier.prob > 0 ? Math.round(1 / tier.prob) : 0;
                return (
                  <div
                    key={tier.hits}
                    className={`rounded-lg border p-3 ${
                      paid
                        ? 'bg-white dark:bg-[#131924] border-[#6EE7B7] dark:border-emerald-700/80'
                        : 'bg-slate-100/80 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800 opacity-70'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {tier.label}
                    </div>
                    <div
                      className={`mt-1 font-mono text-base font-extrabold ${
                        paid
                          ? 'text-[#009E4C] dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {paid ? formatCurrencyBRL(tier.prize) : 'Não premia'}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Chance: 1 em {odds.toLocaleString('pt-BR')}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Jogando com <strong>{gameSize} dezenas</strong> e bilhete de{' '}
              <strong>{formatCurrencyBRL(clampedStake)}</strong>, a chance de acertar todas as 6 dezenas sorteadas em um único bilhete é{' '}
              <strong className="font-mono text-[#141923] dark:text-white">
                {(prob6 * 100).toFixed(prob6 * 100 >= 0.1 ? 3 : 5)}%
              </strong>{' '}
              (1 em {Math.round(1 / prob6).toLocaleString('pt-BR')}).
            </div>
          </div>
        </div>

        {/* FULL 19 MODALITIES COMPARISON TABLE */}
        {showAllProfilesTable && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse tabular-nums min-w-[680px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 px-2.5 font-semibold">Modalidade</th>
                  <th className="py-2 px-2.5 font-semibold">Aposta Mín / Máx</th>
                  <th className="py-2 px-2.5 font-semibold">Premiação Máx.</th>
                  <th className="py-2 px-2.5 font-semibold">6 acertos (Bilhete R$ 1)</th>
                  <th className="py-2 px-2.5 font-semibold">5 acertos</th>
                  <th className="py-2 px-2.5 font-semibold">4 acertos</th>
                  <th className="py-2 px-2.5 font-semibold text-right">Chance (6 ac.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {roiTable.map((row) => {
                  const selected = row.size === gameSize;
                  return (
                    <tr
                      key={row.size}
                      onClick={() => handleSelectGameSize(row.size)}
                      className={`cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#ECFDF5] dark:bg-emerald-950/40 font-semibold'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <td className="py-2 px-2.5 font-mono font-bold text-[#141923] dark:text-white">
                        {row.size} dezenas
                      </td>
                      <td className="py-2 px-2.5 text-slate-600 dark:text-slate-300">
                        {formatCurrencyBRL(row.apostaMinima)} –{' '}
                        {formatCurrencyBRL(row.apostaMaxima)}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[#141923] dark:text-slate-200">
                        {formatCurrencyBRL(row.premiacaoMaxima)}
                      </td>
                      <td className="py-2 px-2.5 font-mono font-bold text-[#009E4C] dark:text-emerald-400">
                        {formatCurrencyBRL(row.prize6)}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-slate-700 dark:text-slate-300">
                        {row.prize5 > 0 ? formatCurrencyBRL(row.prize5) : '—'}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-slate-700 dark:text-slate-300">
                        {row.prize4 > 0 ? formatCurrencyBRL(row.prize4) : '—'}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-right text-slate-600 dark:text-slate-300">
                        1 em {row.odds6.toLocaleString('pt-BR')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ANALISADOR & MATRIZ 01–60 + CONFIGURAÇÃO DA GRADE */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: 6x10 MATRIX (01..60) */}
        <div className="lg:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#141923] dark:text-white">
                Mapa de Dezenas 01 a 60 (Grade 6×10)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Grade ativa com {activeGradeNums.length} dezenas · {fixedNums.length} fixa(s)
              </p>
            </div>

            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto overflow-x-auto max-w-full">
              {(
                [
                  { id: 'freq', label: 'Frequência', icon: Flame },
                  { id: 'atraso', label: 'Atrasos', icon: Clock },
                  { id: 'ultimo', label: 'Último', icon: Eye },
                  { id: 'fixar', label: 'Grade / Fixar', icon: Lock },
                ] as const
              ).map((mode) => {
                const Icon = mode.icon;
                const active = gridView === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setGridView(mode.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3 w-3" aria-hidden="true" />
                    <span>{mode.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 6x10 GRID */}
          <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
            {Array.from({ length: MEGASENA_ALT_TOTAL_NUMBERS }, (_, i) => i + 1).map((n) => {
              const stat = analysis?.numberStats[n - 1];
              const inGrade = activeGradeSet.has(n);
              const isFixed = fixedSet.has(n);
              const inLatest = latestDrawSet?.has(n) ?? false;
              const isInspected = inspectedNum === n;

              let cellClass =
                'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-[#141923] dark:text-slate-100';
              let subText = stat ? `${stat.freq}` : '—';

              if (gridView === 'freq' && stat && analysis) {
                const span = Math.max(1, analysis.maxFreq - analysis.minFreq);
                const ratio = (stat.freq - analysis.minFreq) / span;
                if (ratio >= 0.72) {
                  cellClass =
                    'bg-[#009E4C] border-[#007D3C] text-white';
                } else if (ratio >= 0.45) {
                  cellClass =
                    'bg-[#DCFCE7] dark:bg-emerald-900/50 border-[#86EFAC] dark:border-emerald-700 text-[#14532D] dark:text-emerald-200';
                }
                subText = `${stat.freq}×`;
              } else if (gridView === 'atraso' && stat && analysis) {
                const maxA = Math.max(1, analysis.maxAtrasoAtual);
                const ratio = stat.atraso / maxA;
                if (ratio >= 0.65) {
                  cellClass =
                    'bg-amber-500 border-amber-600 text-white';
                } else if (ratio >= 0.35) {
                  cellClass =
                    'bg-[#FEF3C7] dark:bg-amber-900/50 border-[#FCD34D] dark:border-amber-700 text-[#78350F] dark:text-amber-200';
                }
                subText = `${stat.atraso}a`;
              } else if (gridView === 'ultimo') {
                if (inLatest) {
                  cellClass = 'bg-[#009E4C] border-[#007D3C] text-white';
                }
                subText = inLatest ? 'SAIU' : stat ? `${stat.atraso}a` : '—';
              } else if (gridView === 'fixar') {
                if (isFixed) {
                  cellClass = 'bg-[#141923] dark:bg-emerald-600 border-[#141923] dark:border-emerald-500 text-white';
                  subText = 'FIXA';
                } else if (inGrade) {
                  cellClass =
                    'bg-[#ECFDF5] dark:bg-emerald-950/60 border-[#6EE7B7] dark:border-emerald-700 text-[#065F46] dark:text-emerald-300';
                  subText = 'GRADE';
                } else {
                  cellClass =
                    'bg-slate-100/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500';
                  subText = 'FORA';
                }
              }

              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setInspectedNum(n);
                    if (gridView === 'fixar') {
                      togglePoolNumber(n);
                    }
                  }}
                  onDoubleClick={() => toggleFixedNumber(n)}
                  title={`Dezena ${formatMegaSenaAltNum(n)} (duplo clique fixa/desfixa)`}
                  className={`min-h-[44px] py-1 px-0.5 rounded-lg border flex flex-col items-center justify-center transition-colors tabular-nums ${cellClass} ${
                    isInspected ? 'ring-2 ring-[#009E4C] ring-offset-1 dark:ring-offset-[#131924]' : ''
                  }`}
                >
                  <span className="font-mono text-xs sm:text-[13px] font-bold leading-none">
                    {formatMegaSenaAltNum(n)}
                  </span>
                  <span className="text-[9px] font-mono opacity-85 leading-none mt-1">
                    {subText}
                  </span>
                </button>
              );
            })}
          </div>

          {inspectedNum !== null && (
            <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <span className="font-mono font-bold text-sm text-[#141923] dark:text-white">
                  Dezena {formatMegaSenaAltNum(inspectedNum)}
                </span>
                {inspectedStat && (
                  <>
                    <span className="text-slate-600 dark:text-slate-300">
                      Saiu <strong>{inspectedStat.freq}×</strong> ({inspectedStat.pct.toFixed(1)}%)
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      Atraso atual: <strong>{inspectedStat.atraso}</strong> (máx. {inspectedStat.maxAtraso})
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => togglePoolNumber(inspectedNum)}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100"
                >
                  {activeGradeSet.has(inspectedNum) ? 'Remover da Grade' : 'Incluir na Grade'}
                </button>
                <button
                  type="button"
                  onClick={() => toggleFixedNumber(inspectedNum)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border ${
                    fixedSet.has(inspectedNum)
                      ? 'bg-[#141923] border-[#141923] text-white dark:bg-emerald-600 dark:border-emerald-500'
                      : 'bg-white dark:bg-[#131924] border-slate-300 dark:border-slate-600 text-[#141923] dark:text-slate-100'
                  }`}
                >
                  {fixedSet.has(inspectedNum) ? 'Desfixar' : 'Fixar dezena'}
                </button>
              </div>
            </div>
          )}

          {/* GRADE SIZE & PRESETS */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="megasena-alt-grade-range"
                className="text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums"
              >
                Tamanho da Grade de seleção: <strong>{activeGradeNums.length} dezenas</strong>
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPoolPreset('quentes')}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-[#ECFDF5] dark:bg-emerald-950/50 text-[#065F46] dark:text-emerald-300 border border-[#A7F3D0] dark:border-emerald-800/70"
                >
                  Top Quentes
                </button>
                <button
                  type="button"
                  onClick={() => applyPoolPreset('atrasadas')}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70"
                >
                  Mais Atrasadas
                </button>
                <button
                  type="button"
                  onClick={() => applyPoolPreset('equilibrado')}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                >
                  Equilibrado
                </button>
                <button
                  type="button"
                  onClick={() => applyPoolPreset('todas')}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                >
                  60 nº (Todas)
                </button>
              </div>
            </div>

            <input
              id="megasena-alt-grade-range"
              type="range"
              min={gameSize}
              max={60}
              value={Math.max(gameSize, Math.min(60, gradePoolSize))}
              onChange={(e) => {
                setIsCustomPool(false);
                setGradePoolSize(Number.parseInt(e.target.value, 10));
              }}
              className="w-full accent-[#009E4C]"
            />
          </div>
        </div>

        {/* RIGHT: GENERATOR & SIMULATOR */}
        <div className="lg:col-span-5 space-y-5">
          {/* GENERATOR CONTROLS */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-bold text-[#141923] dark:text-white">
              Gerador de Jogos ({gameSize} dezenas)
            </h3>

            {/* INPUT MODE */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'estrategia', label: 'Estratégia', icon: Sparkles },
                  { id: 'disjunto', label: 'Desdobrar', icon: Dices },
                  { id: 'surpresinha', label: 'Surpresinha', icon: RefreshCw },
                  { id: 'importar', label: 'Importar', icon: Download },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = inputMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setInputMode(m.id);
                      if (m.id !== 'importar') setImportedGames(null);
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#009E4C] border-[#009E4C] text-white'
                        : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            {inputMode === 'importar' ? (
              <div className="space-y-2.5">
                <textarea
                  rows={4}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="Cole um jogo por linha (7 a 45 dezenas entre 01 e 60)..."
                  className="w-full p-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-[#141923] dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleImportSubmit}
                  className="w-full py-2 text-xs font-semibold text-white bg-[#009E4C] hover:bg-[#007D3C] rounded-lg transition-colors"
                >
                  Processar jogos colados
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="megasena-alt-count-input"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Quantidade de jogos
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Menos jogos"
                      onClick={() => setGameCount((c) => clampInt(c - 1, 1, 200, 5))}
                      className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <input
                      id="megasena-alt-count-input"
                      type="number"
                      min={1}
                      max={200}
                      value={gameCount}
                      onChange={(e) =>
                        setGameCount(clampInt(Number.parseInt(e.target.value, 10), 1, 200, 5))
                      }
                      className="w-16 py-1 text-xs font-mono font-bold text-center bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-md text-[#141923] dark:text-white tabular-nums"
                    />
                    <button
                      type="button"
                      aria-label="Mais jogos"
                      onClick={() => setGameCount((c) => clampInt(c + 1, 1, 200, 5))}
                      className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[1, 3, 5, 10, 15, 25].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setGameCount(q)}
                      className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-md border ${
                        gameCount === q
                          ? 'bg-[#009E4C] border-[#009E4C] text-white'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {q} {q === 1 ? 'jogo' : 'jogos'}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-xs tabular-nums">
                  <span className="text-slate-500 dark:text-slate-400">
                    Custo estimado ({generatedGames.length} bilhete(s)):
                  </span>
                  <strong className="font-mono text-sm text-[#009E4C] dark:text-emerald-400">
                    {formatCurrencyBRL(generatedGames.length * clampedStake)}
                  </strong>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setGenerationSeed((s) => s + 1);
                    setGamesView('gerados');
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs sm:text-sm font-bold text-white bg-[#009E4C] hover:bg-[#007D3C] rounded-lg transition-colors"
                >
                  <Dices className="h-4 w-4" aria-hidden="true" />
                  <span>Gerar {gameCount} jogo(s) de {gameSize} dezenas</span>
                </button>
              </div>
            )}
          </section>

          {/* SIMULADOR MÍN–MÁX */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#141923] dark:text-white">
                  Simulador Mín–Máx (Grade {activeGradeNums.length} nº)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Estimativa de bilhetes necessários e captura na base oficial
                </p>
              </div>
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSimScope('grade6')}
                  className={`px-2 py-1 text-[11px] font-semibold rounded-md ${
                    simScope === 'grade6'
                      ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Na Grade
                </button>
                <button
                  type="button"
                  onClick={() => setSimScope('universo60')}
                  className={`px-2 py-1 text-[11px] font-semibold rounded-md ${
                    simScope === 'universo60'
                      ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  01 a 60
                </button>
              </div>
            </div>

            <div className="space-y-2 tabular-nums">
              {simSummary.tiers.map((row) => (
                <div
                  key={row.hits}
                  className={`p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    row.isPaid
                      ? 'bg-[#ECFDF5]/60 dark:bg-emerald-950/30 border-[#A7F3D0] dark:border-emerald-800/70'
                      : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800 opacity-75'
                  }`}
                >
                  <div>
                    <div className="font-bold text-[#141923] dark:text-white">
                      {row.hits} acertos ·{' '}
                      <span
                        className={
                          row.isPaid
                            ? 'text-[#009E4C] dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {row.isPaid ? formatCurrencyBRL(row.prizeValue) : 'Não premia'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Chance/bilhete: {(row.singleGameProb * 100).toFixed(4)}% · Hist.:{' '}
                      {row.historicalPoolCaptures}/{simSummary.historicalDrawsCount}
                    </div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-slate-700 dark:text-slate-200 shrink-0">
                    Mín {row.minGames} · Méd {row.avgGames.toLocaleString('pt-BR')}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Captura das 6 na Grade ({activeGradeNums.length} nº):{' '}
                <strong className="font-mono text-[#141923] dark:text-white">
                  {(
                    megaSenaAltGradeCaptureAtLeastProb(activeGradeNums.length, 6) * 100
                  ).toFixed(2)}
                  %
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setSimSeed((s) => s + 1)}
                className="text-[#009E4C] dark:text-emerald-400 font-semibold hover:underline"
              >
                Re-simular
              </button>
            </div>
          </section>

          {/* RANKING RÁPIDO (QUENTES / ATRASADAS) */}
          {analysis && (
            <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
              <div className="text-sm font-bold text-[#141923] dark:text-white">
                Destaques do período ({analysis.drawCount} concursos)
              </div>
              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    Mais quentes:{' '}
                  </span>
                  <span className="font-mono font-bold text-[#009E4C] dark:text-emerald-400">
                    {analysis.hottest
                      .slice(0, 8)
                      .map((s) => `${formatMegaSenaAltNum(s.num)}(${s.freq})`)
                      .join(' · ')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    Mais atrasadas:{' '}
                  </span>
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-300">
                    {analysis.mostOverdue
                      .slice(0, 8)
                      .map((s) => `${formatMegaSenaAltNum(s.num)}(${s.atraso})`)
                      .join(' · ')}
                  </span>
                </div>
              </div>
            </section>
          )}
        </div>
      </section>

      {/* GENERATED / SAVED GAMES LIST & ACTIONS */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setGamesView('gerados')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors tabular-nums ${
                  gamesView === 'gerados'
                    ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Gerados ({generatedGames.length})
              </button>
              <button
                type="button"
                onClick={() => setGamesView('salvos')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors tabular-nums ${
                  gamesView === 'salvos'
                    ? 'bg-white dark:bg-[#131924] text-[#009E4C] dark:text-emerald-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Meus Jogos ({savedGames.length})
              </button>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Total investido: <strong className="text-[#141923] dark:text-white">{formatCurrencyBRL(totalCost)}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {gamesView === 'gerados' ? (
              <button
                type="button"
                onClick={handleSaveAllGames}
                disabled={generatedGames.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Salvar jogos ({generatedGames.length})</span>
              </button>
            ) : (
              savedGames.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearSavedGames}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Limpar salvos</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={handleCopyAllGames}
              disabled={activeGames.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copiar</span>
            </button>
            <button
              type="button"
              onClick={handleShareWhatsApp}
              disabled={activeGames.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={handleExportTxt}
              disabled={activeGames.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>.txt</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={activeGames.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>.csv</span>
            </button>
          </div>
        </div>

        {/* PLOTTED TICKET MODAL / PREVIEW CARD */}
        {plottedGame && (
          <div className="bg-slate-50 dark:bg-slate-800/70 border border-[#009E4C] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-[#141923] dark:text-white">
                Volante 6×10 · {plottedGame.titulo} ({formatCurrencyBRL(plottedGame.stake)})
              </div>
              <button
                type="button"
                onClick={() => setPlottedGame(null)}
                aria-label="Fechar volante"
                className="p-1 text-slate-500 hover:text-[#141923] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 max-w-2xl">
              {Array.from({ length: MEGASENA_ALT_TOTAL_NUMBERS }, (_, i) => i + 1).map((n) => {
                const marked = plottedGame.nums.includes(n);
                return (
                  <div
                    key={n}
                    className={`py-1.5 rounded-md border text-center font-mono text-xs font-bold tabular-nums ${
                      marked
                        ? 'bg-[#009E4C] border-[#007D3C] text-white'
                        : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {formatMegaSenaAltNum(n)}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeGames.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {gamesView === 'salvos'
              ? 'Nenhum jogo salvo na Mega-Sena Alternativa ainda.'
              : 'Nenhum jogo gerado.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {activeGames.map((item) => {
              const stats = calcMegaSenaAltGameStats(item.nums, latestDrawSet);
              const drawMatch = checkedDraw
                ? item.nums.filter((n) => checkedDraw.dezenas.includes(n)).length
                : null;
              const drawPrize =
                drawMatch !== null
                  ? getMegaSenaAltPrize(item.nums.length, drawMatch, item.stake)
                  : 0;
              const isWinner = drawPrize > 0;

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                    checkedDraw
                      ? isWinner
                        ? 'bg-[#F0FDF4] dark:bg-emerald-950/35 border-[#86EFAC] dark:border-emerald-700/80'
                        : 'bg-slate-50 dark:bg-slate-800/45 border-slate-200 dark:border-slate-800'
                      : 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-[#141923] dark:text-white truncate">
                        {item.titulo}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        Bilhete {formatCurrencyBRL(item.stake)} · P/I {stats.pares}/{stats.impares} · Soma {stats.soma}
                        {item.nota ? ` · ${item.nota}` : ''}
                      </div>
                    </div>

                    {checkedDraw && drawMatch !== null && (
                      <div
                        className={`text-right text-xs font-bold tabular-nums ${
                          isWinner
                            ? 'text-[#15803D] dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <div>{drawMatch} acerto(s)</div>
                        {isWinner && <div>{formatCurrencyBRL(drawPrize)}</div>}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1 font-mono text-xs tabular-nums">
                    {item.nums.map((n) => {
                      const hit = checkedDraw?.dezenas.includes(n) ?? false;
                      return (
                        <span
                          key={n}
                          className={`px-1.5 py-0.5 rounded border font-bold ${
                            hit
                              ? 'bg-[#009E4C] border-[#007D3C] text-white'
                              : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-700 text-[#141923] dark:text-slate-200'
                          }`}
                        >
                          {formatMegaSenaAltNum(n)}
                        </span>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPlottedGame(item)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-md"
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        <span>Volante</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(formatMegaSenaAltGameList(item.nums), item.titulo)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-md"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>Copiar</span>
                      </button>
                    </div>

                    {gamesView === 'gerados' ? (
                      <button
                        type="button"
                        onClick={() => handleSaveSingleGame(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#009E4C] dark:text-emerald-400 bg-[#ECFDF5] dark:bg-emerald-950/50 border border-[#A7F3D0] dark:border-emerald-800/70 rounded-md"
                      >
                        <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                        <span>Salvar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedGame(item.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>Excluir</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* CONFERIDOR DE CONCURSO */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#141923] dark:text-white">
              Conferidor · Mega-Sena Alternativa
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Jogos premiados aparecem em verde com o valor apurado pela faixa ({gameSize} dezenas) e aposta informada; não premiados permanecem em cinza.
            </p>
          </div>
          {onAddBolao && checkResults && (
            <button
              type="button"
              onClick={handleSendToBolao}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#009E4C] hover:bg-[#007D3C] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lançar em Bolões e saldo</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              placeholder="Nº concurso (ex.: 2800)"
              value={contestLookupInput}
              onChange={(e) => setContestLookupInput(e.target.value)}
              className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-[#141923] dark:text-white"
            />
            <button
              type="button"
              disabled={isLookingUpContest || !contestLookupInput.trim()}
              onClick={() =>
                void handleLookupContest(Number.parseInt(contestLookupInput.trim(), 10))
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#141923] dark:bg-slate-700 hover:bg-slate-800 disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Buscar</span>
            </button>
            <button
              type="button"
              disabled={isLookingUpContest}
              onClick={() => void handleLookupContest(null)}
              className="px-3 py-2 text-xs font-semibold text-[#009E4C] dark:text-emerald-400 bg-[#ECFDF5] dark:bg-emerald-950/50 border border-[#A7F3D0] dark:border-emerald-800/70 rounded-lg whitespace-nowrap shrink-0"
            >
              Último
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Ou cole as 6 dezenas (ex.: 04 12 23 35 48 59)"
              value={manualDrawInput}
              onChange={(e) => setManualDrawInput(e.target.value)}
              className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-[#141923] dark:text-white"
            />
            <button
              type="button"
              onClick={handleApplyManualDraw}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Conferir</span>
            </button>
          </div>
        </div>

        {checkedDraw && checkResults && (
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#141923] dark:text-white">
                  {checkedDraw.concurso > 0
                    ? `Concurso ${checkedDraw.concurso}${checkedDraw.data ? ` (${checkedDraw.data})` : ''}`
                    : 'Resultado manual'}
                  :
                </span>
                <div className="flex flex-wrap gap-1.5 font-mono text-xs tabular-nums">
                  {checkedDraw.dezenas.map((n) => (
                    <span
                      key={n}
                      className="px-2 py-0.5 rounded-md bg-[#009E4C] text-white font-bold"
                    >
                      {formatMegaSenaAltNum(n)}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                <span>
                  Premiados:{' '}
                  <strong className="font-mono text-[#009E4C] dark:text-emerald-400">
                    {checkResults.winningGamesCount}/{activeGames.length}
                  </strong>
                </span>
                <span>
                  Investido:{' '}
                  <strong className="font-mono text-[#141923] dark:text-white">
                    {formatCurrencyBRL(checkResults.totalInvested)}
                  </strong>
                </span>
                <span>
                  Prêmio:{' '}
                  <strong className="font-mono text-[#009E4C] dark:text-emerald-400">
                    {formatCurrencyBRL(checkResults.totalPrize)}
                  </strong>
                </span>
                <span>
                  Saldo:{' '}
                  <strong
                    className={`font-mono ${
                      checkResults.netProfit >= 0
                        ? 'text-[#009E4C] dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatCurrencyBRL(checkResults.netProfit)}
                  </strong>
                </span>
              </div>
            </div>

            {checkResults.winningGamesCount > 0 ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D] dark:text-emerald-300 bg-[#F0FDF4] dark:bg-emerald-950/40 border border-[#86EFAC] dark:border-emerald-800/70 rounded-lg px-3 py-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {checkResults.winningGamesCount} bilhete(s) premiado(s) somando{' '}
                  {formatCurrencyBRL(checkResults.totalPrize)}.
                </span>
              </div>
            ) : (
              <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
                Nenhum bilhete atingiu faixa premiada neste concurso.
              </div>
            )}
          </div>
        )}
      </section>

      {/* MANUAL LOCAL DRAW MODAL */}
      {showManualDrawModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-[#141923] dark:text-white">
                Adicionar sorteio da Mega-Sena
              </h4>
              <button
                type="button"
                onClick={() => setShowManualDrawModal(false)}
                aria-label="Fechar janela"
                className="p-1 text-slate-500 hover:text-[#141923] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Número do concurso
                </label>
                <input
                  type="number"
                  value={manualNewDrawConcurso}
                  onChange={(e) => setManualNewDrawConcurso(e.target.value)}
                  placeholder="Ex.: 2810"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-[#141923] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  6 dezenas sorteadas (01 a 60)
                </label>
                <input
                  type="text"
                  value={manualNewDrawDezenas}
                  onChange={(e) => setManualNewDrawDezenas(e.target.value)}
                  placeholder="Ex.: 05 14 27 33 49 58"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-[#141923] dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManualDrawModal(false)}
                className="px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleAddLocalDraw}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#009E4C] hover:bg-[#007D3C] rounded-lg"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Salvar sorteio</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
