import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyPlus,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FolderOpen,
  Grid2x2,
  Grid3x3,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Rows3,
  Search,
  Send,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type {
  DrawRecord,
  GradeMode,
  SavedGame,
  SavedGameOrigin,
  TabId,
  VolanteLoadMeta,
} from '../types/lotomania';
import type { HistoricalDraw } from '../utils/analyzer';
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
  formatGameList,
  formatNum,
  getBorderEnds,
  getEspelho,
  isMoldura,
} from '../utils/lotomania';

type VisualGridDivision = 'none' | '2x2' | '5x5';
type GalleryPageSize = 6 | 12 | 24;

interface ImagemTabProps {
  latestDraw?: DrawRecord | null;
  localDrawHistory: DrawRecord[];
  savedGames: SavedGame[];
  volanteSelected: Set<number>;
  onLoadInVolante: (nums: number[], label: string, meta?: VolanteLoadMeta) => void;
  onSaveGame: (titulo: string, nums: number[], origem: SavedGameOrigin, nota?: string) => void;
  onSavePair: (
    principal: number[],
    espelho: number[],
    customMeta?: { titulo?: string; saveOrigin?: SavedGameOrigin; nota?: string }
  ) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
  onGoToTab: (tab: TabId) => void;
}

const COMPARE_SLOT_STYLES = [
  {
    slotIndex: 0,
    label: 'Sorteio A',
    cellClass: 'bg-emerald-600 text-white border-emerald-700',
    miniCellClass: 'bg-emerald-600 dark:bg-emerald-500',
    swatchClass: 'bg-emerald-600',
    badgeClass:
      'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300',
  },
  {
    slotIndex: 1,
    label: 'Sorteio B',
    cellClass: 'bg-sky-600 text-white border-sky-700',
    miniCellClass: 'bg-sky-600 dark:bg-sky-500',
    swatchClass: 'bg-sky-600',
    badgeClass:
      'border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300',
  },
  {
    slotIndex: 2,
    label: 'Sorteio C',
    cellClass: 'bg-violet-600 text-white border-violet-700',
    miniCellClass: 'bg-violet-600 dark:bg-violet-500',
    swatchClass: 'bg-violet-600',
    badgeClass:
      'border-violet-300 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/40 text-violet-800 dark:text-violet-300',
  },
] as const;

export function ImagemTab({
  latestDraw: appLatestDraw = null,
  localDrawHistory,
  savedGames,
  volanteSelected,
  onLoadInVolante,
  onSaveGame,
  onSavePair,
  onCopyText,
  onNotify,
  onGoToTab,
}: ImagemTabProps) {
  const isOnline = useOnlineStatus();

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

  // Pure visual state (no predictive algorithm)
  const [manualNums, setManualNums] = useState<Set<number>>(() => new Set());
  const [appliedConcursos, setAppliedConcursos] = useState<number[]>([]);
  const [customTitle, setCustomTitle] = useState<string>('');
  const [gridDivision, setGridDivision] = useState<VisualGridDivision>('2x2');
  const [showMoldura, setShowMoldura] = useState<boolean>(true);
  const [highlightEmptyLC, setHighlightEmptyLC] = useState<boolean>(true);
  const [showOverlay, setShowOverlay] = useState<boolean>(true);

  // Draw inspection / visual comparison (up to 3 draws overlaid)
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [pinnedConcursos, setPinnedConcursos] = useState<number[]>([]);
  const [drawSearchInput, setDrawSearchInput] = useState<string>('');
  const [galleryPageSize, setGalleryPageSize] = useState<GalleryPageSize>(12);
  const [galleryPage, setGalleryPage] = useState<number>(0);

  // Saved games visual loader panel
  const [showSavedPicker, setShowSavedPicker] = useState<boolean>(false);
  const [loadedSavedId, setLoadedSavedId] = useState<string | null>(null);

  const didAutoRefreshRef = useRef<boolean>(false);

  const fetchHistory = useCallback(
    async (forceToast = false) => {
      if (!isOnline) {
        if (forceToast) {
          onNotify('Você está offline. Exibindo concursos salvos localmente.', 'warning');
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
              `Concursos atualizados (+${added} ${added === 1 ? 'novo' : 'novos'}): até o conc. ${nextLatest.concurso}.`,
              'success'
            );
          } else if (nextLatest) {
            onNotify(
              `${draws.length.toLocaleString('pt-BR')} concursos disponíveis (último: ${nextLatest.concurso}).`,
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
      appLatestDraw &&
      appLatestDraw.origem !== 'simulado' &&
      appLatestDraw.dezenas.length === 20
        ? [appLatestDraw, ...localDrawHistory]
        : localDrawHistory;
    return mergeOfficialWithLocalDraws(allOfficialDraws, extraLocal);
  }, [allOfficialDraws, localDrawHistory, appLatestDraw]);

  // Auto-pin the latest contest when draws first load
  useEffect(() => {
    if (effectiveAllDraws.length === 0) return;
    setPinnedConcursos((prev) => {
      const valid = prev.filter((c) =>
        effectiveAllDraws.some((d) => d.concurso === c)
      );
      if (valid.length > 0) return valid;
      return [effectiveAllDraws[0].concurso];
    });
  }, [effectiveAllDraws]);

  const drawIndexByConcurso = useMemo(() => {
    const map = new Map<number, number>();
    effectiveAllDraws.forEach((d, idx) => {
      map.set(d.concurso, idx);
    });
    return map;
  }, [effectiveAllDraws]);

  const pinnedDraws = useMemo(() => {
    return pinnedConcursos
      .map((c) => {
        const idx = drawIndexByConcurso.get(c);
        return idx !== undefined ? effectiveAllDraws[idx] : undefined;
      })
      .filter((d): d is HistoricalDraw => Boolean(d));
  }, [pinnedConcursos, drawIndexByConcurso, effectiveAllDraws]);

  const primaryDraw = pinnedDraws[0] ?? null;
  const primaryDrawIdx = primaryDraw
    ? drawIndexByConcurso.get(primaryDraw.concurso) ?? -1
    : -1;
  // effectiveAllDraws is ordered newest -> oldest
  const olderDraw =
    primaryDrawIdx >= 0 && primaryDrawIdx + 1 < effectiveAllDraws.length
      ? effectiveAllDraws[primaryDrawIdx + 1]
      : null;
  const newerDraw =
    primaryDrawIdx > 0 ? effectiveAllDraws[primaryDrawIdx - 1] : null;

  // Map number -> list of slot indices (0, 1, 2) where it appeared in pinnedDraws
  const drawSlotMap = useMemo(() => {
    const map = new Map<number, number[]>();
    if (!showOverlay) return map;
    pinnedDraws.forEach((draw, slotIdx) => {
      for (const n of draw.dezenas) {
        const list = map.get(n);
        if (list) {
          list.push(slotIdx);
        } else {
          map.set(n, [slotIdx]);
        }
      }
    });
    return map;
  }, [pinnedDraws, showOverlay]);

  // Empty rows & columns for visual highlight (based on primaryDraw when overlay visible, or manualNums when hidden)
  const emptyLCInfo = useMemo(() => {
    const refNums =
      showOverlay && primaryDraw
        ? primaryDraw.dezenas
        : manualNums.size > 0
          ? Array.from(manualNums)
          : null;

    if (!refNums) {
      return {
        sourceLabel: null as string | null,
        emptyRows: new Set<number>(),
        emptyCols: new Set<number>(),
        emptyRowList: [] as number[],
        emptyColList: [] as number[],
      };
    }

    const rowCounts = Array<number>(10).fill(0);
    const colCounts = Array<number>(10).fill(0);
    for (const n of refNums) {
      rowCounts[Math.floor(n / 10)]++;
      colCounts[n % 10]++;
    }

    const emptyRowList: number[] = [];
    const emptyColList: number[] = [];
    rowCounts.forEach((c, r) => {
      if (c === 0) emptyRowList.push(r);
    });
    colCounts.forEach((c, col) => {
      if (c === 0) emptyColList.push(col);
    });

    return {
      sourceLabel:
        showOverlay && primaryDraw
          ? `Conc. ${primaryDraw.concurso}`
          : 'Sua marcação',
      emptyRows: new Set(emptyRowList),
      emptyCols: new Set(emptyColList),
      emptyRowList,
      emptyColList,
    };
  }, [showOverlay, primaryDraw, manualNums]);

  const borderEnds = useMemo(() => {
    if (gridDivision === 'none') return new Set<number>();
    const mode: GradeMode = gridDivision === '2x2' ? 2 : 5;
    return getBorderEnds(mode);
  }, [gridDivision]);

  const totalPages = Math.max(
    1,
    Math.ceil(effectiveAllDraws.length / galleryPageSize)
  );
  const safePage = Math.min(galleryPage, totalPages - 1);

  const visibleGalleryDraws = useMemo(() => {
    const start = safePage * galleryPageSize;
    return effectiveAllDraws.slice(start, start + galleryPageSize);
  }, [effectiveAllDraws, safePage, galleryPageSize]);

  const sortedManualNums = useMemo(
    () => Array.from(manualNums).sort((a, b) => a - b),
    [manualNums]
  );

  const mirrorNums = useMemo(() => getEspelho(manualNums), [manualNums]);

  // Visual descriptive counts of user's current grid marks (not predictive)
  const manualVisualStats = useMemo(() => {
    let pares = 0;
    let impares = 0;
    let moldura = 0;
    let miolo = 0;
    const rowCounts = Array<number>(10).fill(0);
    const colCounts = Array<number>(10).fill(0);

    manualNums.forEach((n) => {
      if (n % 2 === 0) pares++;
      else impares++;
      if (isMoldura(n)) moldura++;
      else miolo++;
      rowCounts[Math.floor(n / 10)]++;
      colCounts[n % 10]++;
    });

    const primaryHits = primaryDraw
      ? primaryDraw.dezenas.filter((n) => manualNums.has(n)).length
      : null;

    return {
      total: manualNums.size,
      pares,
      impares,
      moldura,
      miolo,
      emptyRows: rowCounts.filter((c) => c === 0).length,
      emptyCols: colCounts.filter((c) => c === 0).length,
      primaryHits,
    };
  }, [manualNums, primaryDraw]);

  const primaryDrawVisualStats = useMemo(() => {
    if (!primaryDraw) return null;
    let pares = 0;
    let moldura = 0;
    const rowSet = new Set<number>();
    const colSet = new Set<number>();
    for (const n of primaryDraw.dezenas) {
      if (n % 2 === 0) pares++;
      if (isMoldura(n)) moldura++;
      rowSet.add(Math.floor(n / 10));
      colSet.add(n % 10);
    }
    return {
      pares,
      impares: primaryDraw.dezenas.length - pares,
      moldura,
      miolo: primaryDraw.dezenas.length - moldura,
      activeRows: rowSet.size,
      activeCols: colSet.size,
    };
  }, [primaryDraw]);

  // Fast visual check across all loaded contests when user has marked numbers
  const galleryCheckSummary = useMemo(() => {
    if (manualNums.size === 0 || effectiveAllDraws.length === 0) return null;
    let bestHits = -1;
    let bestConcurso: number | null = null;
    let hits15Plus = 0;
    let zeroHits = 0;

    for (const d of effectiveAllDraws) {
      let h = 0;
      for (const n of d.dezenas) {
        if (manualNums.has(n)) h++;
      }
      if (h > bestHits) {
        bestHits = h;
        bestConcurso = d.concurso;
      }
      if (h >= 15) hits15Plus++;
      if (h === 0) zeroHits++;
    }

    return {
      testedCount: effectiveAllDraws.length,
      bestHits,
      bestConcurso,
      hits15Plus,
      zeroHits,
    };
  }, [manualNums, effectiveAllDraws]);

  const handleToggleCell = useCallback((n: number) => {
    setLoadedSavedId(null);
    setManualNums((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });
  }, []);

  const handleSelectDrawFromGallery = useCallback(
    (concurso: number) => {
      setShowOverlay(true);
      if (!compareMode) {
        setPinnedConcursos([concurso]);
        return;
      }
      setPinnedConcursos((prev) => {
        if (prev.includes(concurso)) {
          if (prev.length === 1) return prev;
          return prev.filter((c) => c !== concurso);
        }
        if (prev.length >= 3) {
          return [...prev.slice(1), concurso];
        }
        return [...prev, concurso];
      });
    },
    [compareMode]
  );

  const handleStepPrimaryDraw = useCallback(
    (targetDraw: HistoricalDraw | null) => {
      if (!targetDraw) return;
      setShowOverlay(true);
      setPinnedConcursos((prev) => {
        if (prev.length <= 1) return [targetDraw.concurso];
        const rest = prev.slice(1).filter((c) => c !== targetDraw.concurso);
        return [targetDraw.concurso, ...rest];
      });
      const idx = drawIndexByConcurso.get(targetDraw.concurso);
      if (idx !== undefined) {
        setGalleryPage(Math.floor(idx / galleryPageSize));
      }
    },
    [drawIndexByConcurso, galleryPageSize]
  );

  const handleToggleCompareMode = useCallback((nextCompare: boolean) => {
    setCompareMode(nextCompare);
    if (!nextCompare) {
      setPinnedConcursos((prev) => (prev.length > 0 ? [prev[0]] : []));
    }
  }, []);

  const handleSearchDraw = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const target = Number.parseInt(drawSearchInput.replace(/\D/g, ''), 10);
      if (!Number.isFinite(target) || target <= 0) {
        onNotify('Digite um número de concurso válido para localizar.', 'warning');
        return;
      }
      const idx = effectiveAllDraws.findIndex((d) => d.concurso === target);
      if (idx === -1) {
        onNotify(`Concurso ${target} não encontrado na lista carregada.`, 'warning');
        return;
      }
      const targetPage = Math.floor(idx / galleryPageSize);
      setGalleryPage(targetPage);
      handleSelectDrawFromGallery(target);
      setDrawSearchInput('');
    },
    [
      drawSearchInput,
      effectiveAllDraws,
      galleryPageSize,
      handleSelectDrawFromGallery,
      onNotify,
    ]
  );

  const handleToggleApplyDraw = useCallback(
    (draw: HistoricalDraw) => {
      setLoadedSavedId(null);
      const isAlreadyApplied = appliedConcursos.includes(draw.concurso);

      if (isAlreadyApplied) {
        const nextApplied = appliedConcursos.filter((c) => c !== draw.concurso);
        const keepFromOtherApplied = new Set<number>();
        for (const c of nextApplied) {
          const idx = drawIndexByConcurso.get(c);
          if (idx !== undefined) {
            effectiveAllDraws[idx].dezenas.forEach((n) =>
              keepFromOtherApplied.add(n)
            );
          }
        }
        const drawNums = new Set(draw.dezenas);
        setManualNums((prev) => {
          const next = new Set(prev);
          drawNums.forEach((n) => {
            if (!keepFromOtherApplied.has(n)) {
              next.delete(n);
            }
          });
          return next;
        });
        setAppliedConcursos(nextApplied);
        onNotify(`Conc. ${draw.concurso} removido da grade.`, 'info');
      } else {
        const nextApplied = [...appliedConcursos, draw.concurso];
        setManualNums((prev) => {
          const next = new Set(prev);
          draw.dezenas.forEach((n) => next.add(n));
          return next;
        });
        setAppliedConcursos(nextApplied);
        onNotify(
          `Conc. ${draw.concurso} aplicado na grade (${nextApplied.length} ${
            nextApplied.length === 1 ? 'concurso aplicado' : 'concursos aplicados'
          }).`,
          'info'
        );
      }
    },
    [appliedConcursos, drawIndexByConcurso, effectiveAllDraws, onNotify]
  );

  const handleClearAppliedDraws = useCallback(() => {
    if (appliedConcursos.length === 0) return;
    const numsToRemove = new Set<number>();
    for (const c of appliedConcursos) {
      const idx = drawIndexByConcurso.get(c);
      if (idx !== undefined) {
        effectiveAllDraws[idx].dezenas.forEach((n) => numsToRemove.add(n));
      }
    }
    setManualNums((prev) => {
      const next = new Set(prev);
      numsToRemove.forEach((n) => next.delete(n));
      return next;
    });
    setAppliedConcursos([]);
    onNotify('Concursos aplicados removidos da grade.', 'info');
  }, [appliedConcursos, drawIndexByConcurso, effectiveAllDraws, onNotify]);

  const handleLoadFromVolante = useCallback(() => {
    if (volanteSelected.size === 0) {
      onNotify('O Volante está vazio no momento.', 'warning');
      return;
    }
    setLoadedSavedId(null);
    setAppliedConcursos([]);
    setManualNums(new Set(volanteSelected));
    onNotify(
      `${volanteSelected.size} dezenas do Volante carregadas na grade visual.`,
      'info'
    );
  }, [volanteSelected, onNotify]);

  const handleLoadSavedGame = useCallback(
    (game: SavedGame) => {
      setLoadedSavedId(game.id);
      setAppliedConcursos([]);
      setManualNums(new Set(game.nums));
      setCustomTitle(game.titulo);
      setShowSavedPicker(false);
      onNotify(`"${game.titulo}" exibido na grade 00 a 99.`, 'info');
    },
    [onNotify]
  );

  const handleInvertManual = useCallback(() => {
    setLoadedSavedId(null);
    if (manualNums.size === 0) {
      onNotify('Marque algumas dezenas na grade antes de inverter.', 'warning');
      return;
    }
    const mirror = getEspelho(manualNums);
    setAppliedConcursos([]);
    setManualNums(new Set(mirror));
    onNotify(`Espelho aplicado: ${mirror.length} dezenas na grade.`, 'info');
  }, [manualNums, onNotify]);

  const handleClearManual = useCallback(() => {
    setLoadedSavedId(null);
    setAppliedConcursos([]);
    setManualNums(new Set());
    setCustomTitle('');
  }, []);

  const defaultSaveTitle = useMemo(() => {
    if (customTitle.trim()) return customTitle.trim();
    if (primaryDraw) {
      return `Imagem Conc. ${primaryDraw.concurso} (${sortedManualNums.length} dez.)`;
    }
    return `Imagem Grade (${sortedManualNums.length} dez.)`;
  }, [customTitle, primaryDraw, sortedManualNums.length]);

  const handleCopyManual = useCallback(() => {
    if (sortedManualNums.length === 0) {
      if (primaryDraw) {
        onCopyText(
          formatGameList(primaryDraw.dezenas),
          `Dezenas do conc. ${primaryDraw.concurso} copiadas.`
        );
        return;
      }
      onNotify('Marque dezenas na grade ou selecione um concurso para copiar.', 'warning');
      return;
    }
    onCopyText(
      formatGameList(sortedManualNums),
      `${sortedManualNums.length} dezenas copiadas da grade.`
    );
  }, [sortedManualNums, primaryDraw, onCopyText, onNotify]);

  const handleCopyMirror = useCallback(() => {
    if (sortedManualNums.length === 0) {
      onNotify('Marque dezenas na grade antes de copiar o espelho.', 'warning');
      return;
    }
    onCopyText(
      formatGameList(mirrorNums),
      `Espelho copiado (${mirrorNums.length} dezenas complementares).`
    );
  }, [sortedManualNums.length, mirrorNums, onCopyText, onNotify]);

  const handleSaveManual = useCallback(() => {
    if (sortedManualNums.length === 0) {
      onNotify('Marque ao menos 1 dezena na grade antes de salvar.', 'warning');
      return;
    }
    const note = primaryDraw
      ? `Comparado visualmente com o conc. ${primaryDraw.concurso}`
      : 'Montado visualmente na página Imagem';
    onSaveGame(defaultSaveTitle, sortedManualNums, 'manual', note);
  }, [sortedManualNums, primaryDraw, onSaveGame, defaultSaveTitle, onNotify]);

  const handleSaveWithMirror = useCallback(() => {
    if (sortedManualNums.length !== BET_SIZE) {
      onNotify(
        `Para salvar o par Principal + Espelho, marque exatamente ${BET_SIZE} dezenas na grade (atualmente: ${sortedManualNums.length}).`,
        'warning'
      );
      return;
    }
    const note = primaryDraw
      ? `Montado na página Imagem (ref. conc. ${primaryDraw.concurso})`
      : 'Montado visualmente na página Imagem';
    onSavePair(sortedManualNums, mirrorNums, {
      titulo: defaultSaveTitle,
      saveOrigin: 'manual',
      nota: note,
    });
  }, [
    sortedManualNums,
    mirrorNums,
    primaryDraw,
    onSavePair,
    defaultSaveTitle,
    onNotify,
  ]);

  const handleSendToVolante = useCallback(() => {
    if (sortedManualNums.length === 0) {
      onNotify('Marque ao menos 1 dezena na grade para abrir no Volante.', 'warning');
      return;
    }
    onLoadInVolante(sortedManualNums, defaultSaveTitle, {
      origemLabel: 'Imagem',
      saveOrigin: 'manual',
      nota: primaryDraw ? `Referência visual: conc. ${primaryDraw.concurso}` : undefined,
    });
  }, [sortedManualNums, defaultSaveTitle, primaryDraw, onLoadInVolante, onNotify]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100">
              Imagem dos Sorteios (Grade 00 a 99)
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Veja como as 20 dezenas sorteadas de cada concurso ficam na grade, destaque linhas e colunas vazias, compare sorteios visualmente e monte seus jogos sem algoritmo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 whitespace-nowrap">
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Offline
              </span>
            )}
            <button
              type="button"
              onClick={() => void fetchHistory(true)}
              disabled={isLoading || !isOnline}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] hover:border-[#EA6A00] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Atualizar concursos</span>
            </button>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span>
            <strong className="text-[#141923] dark:text-slate-200">
              {effectiveAllDraws.length.toLocaleString('pt-BR')}
            </strong>{' '}
            concursos carregados
          </span>
          {effectiveAllDraws[0] && (
            <span>
              Último:{' '}
              <strong className="text-[#141923] dark:text-slate-200">
                #{effectiveAllDraws[0].concurso}
              </strong>
              {effectiveAllDraws[0].data ? ` (${effectiveAllDraws[0].data})` : ''}
            </span>
          )}
          {sourceLabel && <span>Fonte: {sourceLabel}</span>}
          {loadError && (
            <span className="text-amber-700 dark:text-amber-400">{loadError}</span>
          )}
        </div>
      </section>

      {/* Main 2-column visual workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Interactive 00-99 Visual Grid + Manual Drawing + Actions */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-4 sm:p-5 space-y-4">
          {/* Top toolbar: visual overlay & guide lines */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 mr-1">
                Divisões:
              </span>
              {(
                [
                  { id: 'none', label: 'Limpa' },
                  { id: '2x2', label: '2×2' },
                  { id: '5x5', label: '5×5' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setGridDivision(opt.id)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                    gridDivision === opt.id
                      ? 'bg-[#EA6A00] text-white border-[#EA6A00]'
                      : 'bg-slate-50 dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#EA6A00]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setShowMoldura((prev) => !prev)}
                className={`ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  showMoldura
                    ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
                    : 'bg-slate-50 dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Moldura</span>
              </button>

              <button
                type="button"
                onClick={() => setHighlightEmptyLC((prev) => !prev)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  highlightEmptyLC
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-slate-50 dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-rose-400'
                }`}
              >
                <Rows3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Vazios L/C</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowOverlay((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                showOverlay
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                  : 'bg-slate-50 dark:bg-[#0D1117] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
              }`}
            >
              {showOverlay ? (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{showOverlay ? 'Sorteio visível' : 'Sorteio oculto'}</span>
            </button>
          </div>

          {/* Direct Anterior / Próximo Contest Stepper + Pinned Draw(s) strip */}
          {pinnedDraws.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0D1117] p-2.5 space-y-2">
              {/* Sequencer bar */}
              {primaryDraw && (
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStepPrimaryDraw(olderDraw)}
                      disabled={!olderDraw}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] hover:border-[#EA6A00] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 whitespace-nowrap shrink-0 tabular-nums"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {olderDraw ? `Conc. ${olderDraw.concurso}` : 'Anterior'}
                      </span>
                    </button>

                    <span className="px-2 py-1 text-xs font-bold text-[#141923] dark:text-slate-100 tabular-nums whitespace-nowrap">
                      Ativo: #{primaryDraw.concurso}
                    </span>

                    <button
                      type="button"
                      onClick={() => handleStepPrimaryDraw(newerDraw)}
                      disabled={!newerDraw}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] hover:border-[#EA6A00] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 whitespace-nowrap shrink-0 tabular-nums"
                    >
                      <span>
                        {newerDraw ? `Conc. ${newerDraw.concurso}` : 'Próximo'}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    {primaryDrawIdx > 0 && effectiveAllDraws[0] && (
                      <button
                        type="button"
                        onClick={() => handleStepPrimaryDraw(effectiveAllDraws[0])}
                        className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] hover:border-[#EA6A00] text-[11px] font-semibold text-[#C95800] dark:text-orange-400 whitespace-nowrap shrink-0"
                      >
                        Último
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleApplyDraw(primaryDraw)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        appliedConcursos.includes(primaryDraw.concurso)
                          ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'border-emerald-300 dark:border-emerald-800 bg-white dark:bg-[#131924] hover:border-emerald-600 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {appliedConcursos.includes(primaryDraw.concurso) && (
                        <Check className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>
                        {appliedConcursos.includes(primaryDraw.concurso)
                          ? `Conc. ${primaryDraw.concurso} aplicado`
                          : `Aplicar conc. ${primaryDraw.concurso} na grade`}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {pinnedDraws.map((draw, idx) => {
                  const slot = COMPARE_SLOT_STYLES[idx] ?? COMPARE_SLOT_STYLES[0];
                  return (
                    <div
                      key={draw.concurso}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-semibold tabular-nums ${slot.badgeClass}`}
                    >
                      <span
                        className={`h-2 w-2 rounded-xs ${slot.swatchClass}`}
                        aria-hidden="true"
                      />
                      <span>Conc. {draw.concurso}</span>
                      {draw.data && (
                        <span className="font-normal opacity-75">{draw.data}</span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(
                            formatGameList(draw.dezenas),
                            `Dezenas do conc. ${draw.concurso} copiadas.`
                          )
                        }
                        title={`Copiar dezenas do conc. ${draw.concurso}`}
                        className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      </button>
                      {pinnedDraws.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPinnedConcursos((prev) =>
                              prev.filter((c) => c !== draw.concurso)
                            )
                          }
                          title={`Remover conc. ${draw.concurso} da comparação`}
                          className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {primaryDraw && primaryDrawVisualStats && pinnedDraws.length === 1 && (
                <div className="text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                  <span>
                    Conc. {primaryDraw.concurso}: {primaryDrawVisualStats.pares}P /{' '}
                    {primaryDrawVisualStats.impares}I
                  </span>
                  <span>
                    Moldura {primaryDrawVisualStats.moldura} / Miolo{' '}
                    {primaryDrawVisualStats.miolo}
                  </span>
                  <span>
                    {primaryDrawVisualStats.activeRows} linhas ·{' '}
                    {primaryDrawVisualStats.activeCols} colunas ocupadas
                  </span>
                </div>
              )}

              {highlightEmptyLC && emptyLCInfo.sourceLabel && (
                <div className="text-[11px] text-rose-700 dark:text-rose-300 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                  <span className="font-semibold">
                    Vazios ({emptyLCInfo.sourceLabel}):
                  </span>
                  <span>
                    Linhas:{' '}
                    {emptyLCInfo.emptyRowList.length > 0
                      ? emptyLCInfo.emptyRowList.map((r) => `L${r}`).join(', ')
                      : 'nenhuma'}
                  </span>
                  <span>
                    Colunas:{' '}
                    {emptyLCInfo.emptyColList.length > 0
                      ? emptyLCInfo.emptyColList.map((c) => `C${c}`).join(', ')
                      : 'nenhuma'}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* 10x10 Interactive Grid (00 to 99) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0D1117]/70 p-2 sm:p-3">
            <div className="grid grid-cols-10 gap-1 sm:gap-1.5">
              {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                const row = Math.floor(n / 10);
                const col = n % 10;
                const isColDivider = borderEnds.has(col);
                const isRowDivider = borderEnds.has(row);
                const isUserMarked = manualNums.has(n);
                const slots = drawSlotMap.get(n);
                const inDrawCount = slots ? slots.length : 0;
                const molduraCell = showMoldura && isMoldura(n);
                const isEmptyLCCell =
                  highlightEmptyLC &&
                  (emptyLCInfo.emptyRows.has(row) || emptyLCInfo.emptyCols.has(col));

                let cellClasses = '';
                if (isUserMarked) {
                  cellClasses =
                    inDrawCount > 0
                      ? 'bg-[#EA6A00] text-white border-emerald-500 ring-2 ring-emerald-500/80 shadow-xs'
                      : 'bg-[#EA6A00] text-white border-[#C95800] shadow-xs';
                } else if (inDrawCount === 1 && slots) {
                  const slotStyle =
                    COMPARE_SLOT_STYLES[slots[0]] ?? COMPARE_SLOT_STYLES[0];
                  cellClasses = slotStyle.cellClass;
                } else if (inDrawCount > 1) {
                  cellClasses =
                    'bg-amber-500 text-slate-950 border-amber-600 font-extrabold';
                } else if (isEmptyLCCell) {
                  cellClasses =
                    'bg-rose-100/90 dark:bg-rose-950/55 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-800/80 hover:border-[#EA6A00]';
                } else if (molduraCell) {
                  cellClasses =
                    'bg-slate-200/75 dark:bg-slate-800/85 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-[#EA6A00]';
                } else {
                  cellClasses =
                    'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#EA6A00]';
                }

                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handleToggleCell(n)}
                    aria-pressed={isUserMarked}
                    aria-label={`Dezena ${formatNum(n)}`}
                    className={`relative aspect-square rounded-md border font-mono text-xs sm:text-sm font-bold transition-all select-none flex items-center justify-center ${cellClasses} ${
                      isColDivider ? 'mr-1 sm:mr-1.5' : ''
                    } ${isRowDivider ? 'mb-1 sm:mb-1.5' : ''}`}
                  >
                    <span>{formatNum(n)}</span>
                    {isUserMarked && inDrawCount > 0 && (
                      <span
                        className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-emerald-300 border border-emerald-950/40"
                        aria-hidden="true"
                      />
                    )}
                    {!isUserMarked && inDrawCount > 1 && (
                      <span className="absolute -top-1 -right-1 px-1 rounded bg-slate-900 text-white text-[9px] leading-tight font-bold">
                        {inDrawCount}×
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Clean Legend (zero pills) */}
            <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#EA6A00]" aria-hidden="true" />
                Sua marcação ({manualNums.size})
              </span>
              {showOverlay &&
                pinnedDraws.map((d, idx) => {
                  const slot = COMPARE_SLOT_STYLES[idx] ?? COMPARE_SLOT_STYLES[0];
                  return (
                    <span key={d.concurso} className="inline-flex items-center gap-1.5">
                      <span
                        className={`h-2.5 w-2.5 rounded-xs ${slot.swatchClass}`}
                        aria-hidden="true"
                      />
                      Conc. {d.concurso}
                    </span>
                  );
                })}
              {showOverlay && pinnedDraws.length > 1 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" aria-hidden="true" />
                  Repetida entre sorteios
                </span>
              )}
              {highlightEmptyLC && (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-xs bg-rose-200 dark:bg-rose-900 border border-rose-400 dark:border-rose-700"
                    aria-hidden="true"
                  />
                  Linha/col. vazia
                </span>
              )}
              {showMoldura && (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-xs bg-slate-300 dark:bg-slate-700 border border-slate-400 dark:border-slate-600"
                    aria-hidden="true"
                  />
                  Moldura
                </span>
              )}
            </div>
          </div>

          {/* Manual Grid Tools & Saved Games Loader */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLoadFromVolante}
                disabled={volanteSelected.size === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] hover:border-[#EA6A00] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <Grid2x2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Trazer do Volante ({volanteSelected.size})</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSavedPicker((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  showSavedPicker
                    ? 'border-[#EA6A00] bg-orange-50 dark:bg-orange-950/30 text-[#C95800] dark:text-orange-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] hover:border-[#EA6A00] text-slate-700 dark:text-slate-200'
                }`}
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Meus Jogos ({savedGames.length})</span>
              </button>

              <button
                type="button"
                onClick={handleInvertManual}
                disabled={manualNums.size === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] hover:border-[#EA6A00] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Inverter (Espelho)</span>
              </button>

              <button
                type="button"
                onClick={handleClearManual}
                disabled={manualNums.size === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] hover:border-rose-500 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpar</span>
              </button>
            </div>

            {/* Inline Saved Games Picker */}
            {showSavedPicker && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#141923] dark:text-slate-200">
                    Carregar jogo salvo na grade para ver a imagem e conferir na galeria
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSavedPicker(false)}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label="Fechar lista de jogos salvos"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                {savedGames.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Nenhum jogo salvo ainda. Marque dezenas na grade e clique em Salvar.
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924]">
                    {savedGames.map((g) => {
                      const isLoaded = loadedSavedId === g.id;
                      const hitsInPrimary = primaryDraw
                        ? g.nums.filter((n) => primaryDraw.dezenas.includes(n)).length
                        : null;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => handleLoadSavedGame(g)}
                          className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors hover:bg-orange-50/70 dark:hover:bg-orange-950/25 ${
                            isLoaded ? 'bg-orange-50 dark:bg-orange-950/30' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#141923] dark:text-slate-100 truncate">
                              {g.titulo}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {g.nums.length} dezenas
                              {hitsInPrimary !== null && primaryDraw
                                ? ` · ${hitsInPrimary} acertos no conc. ${primaryDraw.concurso}`
                                : ''}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#EA6A00] shrink-0">
                            {isLoaded && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                            Exibir
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Live descriptive counts of current grid selection */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1117]/70 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span>
                <strong className="text-[#141923] dark:text-white">
                  {manualVisualStats.total}
                </strong>{' '}
                {manualVisualStats.total === 1 ? 'dezena marcada' : 'dezenas marcadas'}
                {manualVisualStats.total > 0 && manualVisualStats.total < BET_SIZE
                  ? ` (faltam ${BET_SIZE - manualVisualStats.total} p/ 50)`
                  : ''}
              </span>
              {manualVisualStats.total > 0 && (
                <>
                  <span>
                    {manualVisualStats.pares}P / {manualVisualStats.impares}I
                  </span>
                  <span>
                    Moldura {manualVisualStats.moldura} / Miolo {manualVisualStats.miolo}
                  </span>
                  <span>
                    Linhas vazias: {manualVisualStats.emptyRows} · Colunas vazias:{' '}
                    {manualVisualStats.emptyCols}
                  </span>
                  {manualVisualStats.primaryHits !== null && primaryDraw && (
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {manualVisualStats.primaryHits} acertos no conc.{' '}
                      {primaryDraw.concurso}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>

          {/* REQUIRED ACTION BAR: Copiar, Salvar, Salvar + Espelho, Jogos */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={
                  primaryDraw
                    ? `Nome opcional (ex: Imagem Conc. ${primaryDraw.concurso})`
                    : 'Nome opcional para salvar o jogo'
                }
                aria-label="Nome opcional do jogo"
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] text-xs sm:text-sm text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#EA6A00]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyManual}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] hover:border-[#EA6A00] text-xs sm:text-sm font-semibold text-[#141923] dark:text-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Copy className="h-4 w-4 text-[#EA6A00]" aria-hidden="true" />
                <span>Copiar</span>
              </button>

              {sortedManualNums.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyMirror}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] hover:border-[#EA6A00] text-xs sm:text-sm font-semibold text-[#141923] dark:text-slate-100 transition-colors whitespace-nowrap shrink-0 tabular-nums"
                >
                  <FlipHorizontal2 className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>Copiar Espelho ({mirrorNums.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveManual}
                disabled={sortedManualNums.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#EA6A00] hover:bg-[#C95800] text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                <span>Salvar</span>
              </button>

              <button
                type="button"
                onClick={handleSaveWithMirror}
                disabled={sortedManualNums.length !== BET_SIZE}
                title={
                  sortedManualNums.length === BET_SIZE
                    ? 'Salvar as 50 dezenas marcadas junto com as 50 do Espelho'
                    : `Marque ${BET_SIZE} dezenas na grade para salvar o par com espelho`
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-600 bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <CopyPlus className="h-4 w-4" aria-hidden="true" />
                <span>Salvar + Espelho</span>
              </button>

              <button
                type="button"
                onClick={handleSendToVolante}
                disabled={sortedManualNums.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>Abrir no Volante</span>
              </button>

              <button
                type="button"
                onClick={() => onGoToTab('salvos')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] hover:border-[#EA6A00] text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                <Bookmark className="h-4 w-4" aria-hidden="true" />
                <span>Jogos ({savedGames.length})</span>
              </button>
            </div>

            {sortedManualNums.length > 0 && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1117] p-2.5 font-mono text-xs text-slate-700 dark:text-slate-300 leading-relaxed select-all">
                {formatGameList(sortedManualNums)}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: Visual Gallery of Official Draws (Mini 00-99 Silhouettes) */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100">
                Galeria Visual dos Sorteios
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Clique em qualquer concurso para projetar na grade principal.
              </p>
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => handleToggleCompareMode(false)}
                className={`px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  !compareMode
                    ? 'bg-[#EA6A00] text-white'
                    : 'bg-slate-50 dark:bg-[#0D1117] text-slate-600 dark:text-slate-300'
                }`}
              >
                1 sorteio
              </button>
              <button
                type="button"
                onClick={() => handleToggleCompareMode(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  compareMode
                    ? 'bg-[#EA6A00] text-white'
                    : 'bg-slate-50 dark:bg-[#0D1117] text-slate-600 dark:text-slate-300'
                }`}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sobrepor até 3</span>
              </button>
            </div>
          </div>

          {/* Search & Page size controls */}
          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleSearchDraw} className="flex-1 min-w-[150px] flex gap-1.5">
              <div className="relative flex-1">
                <Search
                  className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={drawSearchInput}
                  onChange={(e) => setDrawSearchInput(e.target.value)}
                  placeholder="Ir para concurso..."
                  aria-label="Buscar concurso por número"
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] text-xs text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#EA6A00]"
                />
              </div>
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] hover:border-[#EA6A00] text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                Buscar
              </button>
            </form>

            <div className="flex items-center gap-1 shrink-0">
              {([6, 12, 24] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => {
                    setGalleryPageSize(size);
                    setGalleryPage(0);
                  }}
                  className={`px-2 py-1.5 rounded-md text-xs font-semibold border tabular-nums ${
                    galleryPageSize === size
                      ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
                      : 'bg-slate-50 dark:bg-[#0D1117] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>

          {/* Quick visual check summary when user has numbers on the grid */}
          {galleryCheckSummary && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1117] px-3 py-2 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span>
                  Conferência ({manualNums.size} dez.):{' '}
                  <strong className="text-[#141923] dark:text-white">
                    {galleryCheckSummary.hits15Plus}×
                  </strong>{' '}
                  com 15+ pts
                </span>
                {manualNums.size === BET_SIZE && (
                  <span>
                    <strong className="text-violet-700 dark:text-violet-400">
                      {galleryCheckSummary.zeroHits}×
                    </strong>{' '}
                    0 pts
                  </span>
                )}
              </div>
              {galleryCheckSummary.bestConcurso !== null && (
                <button
                  type="button"
                  onClick={() => {
                    const idx = drawIndexByConcurso.get(
                      galleryCheckSummary.bestConcurso!
                    );
                    if (idx !== undefined) {
                      setGalleryPage(Math.floor(idx / galleryPageSize));
                      handleSelectDrawFromGallery(galleryCheckSummary.bestConcurso!);
                    }
                  }}
                  className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Máx: {galleryCheckSummary.bestHits} pts (conc.{' '}
                  {galleryCheckSummary.bestConcurso})
                </button>
              )}
            </div>
          )}

          {/* Applied contests strip for quick multi-select inspection/removal */}
          {appliedConcursos.length > 0 && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-emerald-800 dark:text-emerald-300 tabular-nums">
                  Aplicados na grade ({appliedConcursos.length}):
                </span>
                <button
                  type="button"
                  onClick={handleClearAppliedDraws}
                  className="text-[11px] font-semibold text-rose-700 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Remover todos
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {appliedConcursos.map((c) => {
                  const idx = drawIndexByConcurso.get(c);
                  const draw = idx !== undefined ? effectiveAllDraws[idx] : null;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        if (draw) {
                          handleToggleApplyDraw(draw);
                        } else {
                          setAppliedConcursos((prev) => prev.filter((item) => item !== c));
                        }
                      }}
                      title={`Remover conc. ${c} da grade`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-[#131924] text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:border-rose-400 hover:text-rose-700 dark:hover:text-rose-300 tabular-nums"
                    >
                      <span>Conc. {c}</span>
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Mini-grids gallery */}
          {effectiveAllDraws.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {isLoading
                ? 'Carregando concursos oficiais...'
                : 'Nenhum concurso carregado ainda. Clique em "Atualizar concursos" acima.'}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {visibleGalleryDraws.map((draw) => {
                const pinnedIdx = pinnedConcursos.indexOf(draw.concurso);
                const isPinned = pinnedIdx !== -1;
                const isApplied = appliedConcursos.includes(draw.concurso);
                const slot =
                  isPinned
                    ? COMPARE_SLOT_STYLES[pinnedIdx] ?? COMPARE_SLOT_STYLES[0]
                    : null;
                const drawSet = new Set(draw.dezenas);
                let moldCount = 0;
                let hitsOnDraw = 0;
                for (const n of draw.dezenas) {
                  if (isMoldura(n)) moldCount++;
                  if (manualNums.has(n)) hitsOnDraw++;
                }

                const hasManual = manualNums.size > 0;
                const hitClass =
                  hitsOnDraw >= 15
                    ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                    : hitsOnDraw === 0 && manualNums.size === BET_SIZE
                      ? 'text-violet-700 dark:text-violet-400 font-bold'
                      : 'text-[#141923] dark:text-slate-200 font-semibold';

                return (
                  <div
                    key={draw.concurso}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectDrawFromGallery(draw.concurso)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectDrawFromGallery(draw.concurso);
                      }
                    }}
                    className={`rounded-lg border p-2.5 cursor-pointer transition-all text-left space-y-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00] ${
                      isPinned
                        ? 'border-[#EA6A00] bg-orange-50/40 dark:bg-orange-950/20 shadow-xs'
                        : isApplied
                          ? 'border-emerald-500 dark:border-emerald-700 bg-emerald-50/35 dark:bg-emerald-950/15'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0D1117] hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {slot && (
                            <span
                              className={`h-2 w-2 rounded-xs shrink-0 ${slot.swatchClass}`}
                              aria-hidden="true"
                            />
                          )}
                          <span className="text-xs font-bold text-[#141923] dark:text-slate-100 tabular-nums">
                            Conc. {draw.concurso}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {draw.data || 'Sem data'}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCopyText(
                            formatGameList(draw.dezenas),
                            `Conc. ${draw.concurso} copiado.`
                          );
                        }}
                        title={`Copiar dezenas do conc. ${draw.concurso}`}
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] hover:border-[#EA6A00] text-slate-600 dark:text-slate-300 shrink-0"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>

                    {/* Mini 10x10 visual silhouette */}
                    <div
                      className="grid grid-cols-10 gap-[2px] p-1 rounded bg-white dark:bg-[#131924] border border-slate-200/80 dark:border-slate-800"
                      aria-hidden="true"
                    >
                      {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                        const hit = drawSet.has(n);
                        return (
                          <span
                            key={n}
                            className={`aspect-square rounded-[1px] ${
                              hit
                                ? slot
                                  ? slot.miniCellClass
                                  : 'bg-emerald-600 dark:bg-emerald-500'
                                : 'bg-slate-200/75 dark:bg-slate-800'
                            }`}
                          />
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {hasManual ? (
                        <span className={hitClass}>
                          {hitsOnDraw} {hitsOnDraw === 1 ? 'acerto' : 'acertos'}
                        </span>
                      ) : (
                        <span>
                          Moldura {moldCount} · Miolo {draw.dezenas.length - moldCount}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleApplyDraw(draw);
                        }}
                        aria-pressed={isApplied}
                        title={
                          isApplied
                            ? `Desmarcar conc. ${draw.concurso} e apagar da grade`
                            : `Aplicar dezenas do conc. ${draw.concurso} na grade`
                        }
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold transition-colors shrink-0 ${
                          isApplied
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'text-[#C95800] dark:text-orange-400 hover:bg-orange-100/80 dark:hover:bg-orange-950/50'
                        }`}
                      >
                        {isApplied && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                        <span>{isApplied ? 'Aplicado' : 'Aplicar'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {effectiveAllDraws.length > galleryPageSize && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => setGalleryPage((p) => Math.max(0, p - 1))}
                disabled={safePage === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] text-slate-700 dark:text-slate-200 font-semibold disabled:opacity-40 whitespace-nowrap"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mais recentes</span>
              </button>
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                Página {safePage + 1} de {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setGalleryPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={safePage >= totalPages - 1}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] text-slate-700 dark:text-slate-200 font-semibold disabled:opacity-40 whitespace-nowrap"
              >
                <span>Anteriores</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
