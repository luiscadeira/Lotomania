import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Ban,
  BookmarkPlus,
  ClipboardCheck,
  Clock,
  Copy,
  Dices,
  Eye,
  History,
  LayoutGrid,
  Loader2,
  RefreshCw,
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
import { NumberMatrix } from './NumberMatrix';

type ZeroGridView = 'zero' | 'frias' | 'atraso';
type ZeroStrategyId = 'complemento-frio' | 'max-atraso' | 'anti-ultimo' | 'espelho-par';

interface ZeroStrategyMeta {
  id: ZeroStrategyId;
  label: string;
  objetivo: string;
  descricao: string;
}

const ZERO_STRATEGIES: ZeroStrategyMeta[] = [
  {
    id: 'complemento-frio',
    label: 'Complemento frio',
    objetivo: 'Baixa frequência',
    descricao: 'Prioriza as 50 dezenas com menor incidência histórica na janela.',
  },
  {
    id: 'max-atraso',
    label: 'Máximo atraso',
    objetivo: 'Dezenas ausentes',
    descricao: 'Pondera dezenas com maior atraso combinado a baixa saída recente.',
  },
  {
    id: 'anti-ultimo',
    label: 'Anti-último concurso',
    objetivo: 'Fora do sorteio',
    descricao: 'Exclui as 20 dezenas do último concurso e busca dezenas frias.',
  },
  {
    id: 'espelho-par',
    label: 'Par complementar (50+50)',
    objetivo: 'Cobertura espelho',
    descricao: 'Gera jogo principal + espelho complementar cobrindo todas as 100.',
  },
];

interface ZeroGame {
  id: string;
  titulo: string;
  nums: number[];
  complementNums: number[];
  zeroHits: number;
  hitOneCount: number;
  hitTwoCount: number;
  avgHits: number;
  minHits: number;
  quadCounts: [number, number, number, number];
  isMirror?: boolean;
}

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
  onLoadInVolante: (nums: number[], label: string) => void;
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

  const [windowSize, setWindowSize] = useState<AnalysisWindow>(50);
  const [gridView, setGridView] = useState<ZeroGridView>('zero');
  const [gradeMode, setGradeMode] = useState<GradeMode>(2);
  const [showLatestDraw, setShowLatestDraw] = useState<boolean>(false);
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);

  const [strategyId, setStrategyId] = useState<ZeroStrategyId>('complemento-frio');
  const [portfolioSize, setPortfolioSize] = useState<number>(6);
  const [excludeRecentDraws, setExcludeRecentDraws] = useState<0 | 1 | 2>(1);
  const [balanceQuadrants, setBalanceQuadrants] = useState<boolean>(true);
  const [selectedNums, setSelectedNums] = useState<Set<number>>(() => new Set());
  const [plottedGame, setPlottedGame] = useState<ZeroGame | null>(null);
  const [generatedGames, setGeneratedGames] = useState<ZeroGame[]>([]);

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
  const secondLatestDraw = effectiveAllDraws.length > 1 ? effectiveAllDraws[1] : null;
  const latestDrawSet = useMemo(
    () => new Set<number>(latestDraw ? latestDraw.dezenas : []),
    [latestDraw]
  );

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
          if (nextBlocked.has(n)) {
            removed++;
          } else {
            cleaned.add(n);
          }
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
      if (next.has(n)) {
        next.delete(n);
      } else {
        if (next.size >= BET_SIZE) {
          onNotify('Você pode fixar no máximo 50 dezenas base para o jogo.', 'warning');
          return next;
        }
        next.add(n);
      }
      return next;
    });
  }

  function handleGenerateZeroGames() {
    if (activeDraws.length === 0) {
      onNotify('Carregue os concursos primeiro para gerar jogos de 0 pontos.', 'warning');
      return;
    }

    const basePool = Array.from(selectedNums).filter(
      (n) => !(excludeRecentDraws > 0 && excludedRecentSet.has(n))
    );
    const drawSets = activeDraws.map((d) => new Set(d.dezenas));

    const rankedCandidates = (() => {
      const stats = [...analysis.numberStats];
      if (strategyId === 'max-atraso') {
        return stats
          .sort((a, b) => b.atraso - a.atraso || a.freq - b.freq)
          .map((s) => s.num);
      }
      if (strategyId === 'anti-ultimo') {
        return stats
          .sort((a, b) => {
            const aInLatest = latestDrawSet.has(a.num) ? 1 : 0;
            const bInLatest = latestDrawSet.has(b.num) ? 1 : 0;
            if (aInLatest !== bInLatest) return aInLatest - bInLatest;
            return b.zeroScore - a.zeroScore || a.freq - b.freq;
          })
          .map((s) => s.num);
      }
      return analysis.bestForZero.map((s) => s.num);
    })();

    const evaluate = (nums: number[]) => {
      let zeroHits = 0;
      let hitOneCount = 0;
      let hitTwoCount = 0;
      let sum = 0;
      let minHits = 20;
      const quadCounts: [number, number, number, number] = [0, 0, 0, 0];
      for (let k = 0; k < nums.length; k++) {
        quadCounts[getQuadrantePadrao(nums[k])]++;
      }
      for (const ds of drawSets) {
        let hits = 0;
        for (let k = 0; k < nums.length; k++) {
          if (ds.has(nums[k])) hits++;
        }
        sum += hits;
        if (hits < minHits) minHits = hits;
        if (hits === 0) zeroHits++;
        else if (hits === 1) hitOneCount++;
        else if (hits === 2) hitTwoCount++;
      }
      return {
        zeroHits,
        hitOneCount,
        hitTwoCount,
        avgHits: drawSets.length > 0 ? sum / drawSets.length : 0,
        minHits: drawSets.length > 0 ? minHits : 0,
        quadCounts,
      };
    };

    const newGames: ZeroGame[] = [];
    const targetPairs =
      strategyId === 'espelho-par'
        ? Math.max(1, Math.ceil(portfolioSize / 2))
        : portfolioSize;

    for (let i = 0; i < targetPairs; i++) {
      const chosen = new Set<number>(basePool);
      const poolSlice = rankedCandidates.filter((n) => {
        if (chosen.has(n)) return false;
        if (excludeRecentDraws > 0 && excludedRecentSet.has(n)) return false;
        return true;
      });

      // Controlled diversity across portfolio games
      const topWindow = poolSlice.slice(
        0,
        Math.min(poolSlice.length, balanceQuadrants ? poolSlice.length : 68)
      );
      const shuffled = [...topWindow];
      const shuffleLimit = balanceQuadrants ? Math.min(shuffled.length, 68) : shuffled.length;
      for (let j = shuffleLimit - 1; j > 0; j--) {
        const k = Math.floor(Math.random() * (j + 1));
        const tmp = shuffled[j];
        shuffled[j] = shuffled[k];
        shuffled[k] = tmp;
      }

      if (balanceQuadrants) {
        const qCounts = [0, 0, 0, 0];
        chosen.forEach((n) => {
          qCounts[getQuadrantePadrao(n)]++;
        });
        // Rotate 13-13-12-12 caps across the 4 quadrants
        const caps = [12, 12, 12, 12];
        caps[i % 4] = 13;
        caps[(i + 1) % 4] = 13;

        for (const n of shuffled) {
          if (chosen.size >= BET_SIZE) break;
          const q = getQuadrantePadrao(n);
          if (qCounts[q] < caps[q]) {
            chosen.add(n);
            qCounts[q]++;
          }
        }
      }

      for (const n of shuffled) {
        if (chosen.size >= BET_SIZE) break;
        chosen.add(n);
      }
      if (chosen.size < BET_SIZE) {
        for (const n of rankedCandidates) {
          if (chosen.size >= BET_SIZE) break;
          chosen.add(n);
        }
      }

      const marked = Array.from(chosen).sort((a, b) => a - b);
      const markedSet = new Set(marked);
      const complementNums = Array.from({ length: TOTAL_NUMBERS }, (_, idx) => idx).filter(
        (n) => !markedSet.has(n)
      );

      const ev = evaluate(marked);
      newGames.push({
        id: `zero-${Date.now()}-${i}-a`,
        titulo:
          strategyId === 'espelho-par'
            ? `Par #${i + 1}A (Principal 0 pts)`
            : `Jogo 0 Pontos #${i + 1}`,
        nums: marked,
        complementNums,
        ...ev,
      });

      if (strategyId === 'espelho-par') {
        const evB = evaluate(complementNums);
        newGames.push({
          id: `zero-${Date.now()}-${i}-b`,
          titulo: `Par #${i + 1}B (Espelho 0 pts)`,
          nums: complementNums,
          complementNums: marked,
          ...evB,
          isMirror: true,
        });
      }
    }

    setGeneratedGames(newGames);
    if (newGames.length > 0) {
      setPlottedGame(newGames[0]);
    }
    onNotify(
      `${newGames.length} ${newGames.length === 1 ? 'jogo gerado' : 'jogos gerados'} com foco em 0 pontos.`,
      'success'
    );
  }

  function handleSaveAllZeroGames() {
    if (generatedGames.length === 0) return;
    const toSave = generatedGames.map((g) => ({
      titulo: g.titulo,
      nums: g.nums,
      origem: (g.isMirror ? 'espelho' : 'principal') as SavedGameOrigin,
      nota: `Módulo 0 Pontos (${g.zeroHits} zero(s) em ${analysis.drawCount} conc.)`,
    }));
    onSaveManyGames(toSave);
    onNotify(`${toSave.length} jogos salvos em Meus Jogos.`, 'success');
  }

  function getHeatmapVisualClass(n: number): string {
    const stat = analysis.numberStats[n];
    if (gridView === 'zero') {
      if (stat.zeroScore >= 75) return 'bg-[#1D4ED8] text-white border-[#1E40AF]';
      if (stat.zeroScore >= 56) return 'bg-[#93C5FD] text-[#1E3A8A] border-[#60A5FA]';
      if (stat.zeroScore >= 38) return 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]';
      return 'bg-slate-50 text-slate-400 border-slate-200';
    }
    if (gridView === 'frias') {
      const range = Math.max(1, analysis.maxFreq - analysis.minFreq);
      const coldRatio = 1 - (stat.freq - analysis.minFreq) / range;
      if (coldRatio >= 0.78) return 'bg-[#1D4ED8] text-white border-[#1E40AF]';
      if (coldRatio >= 0.56) return 'bg-[#93C5FD] text-[#1E3A8A] border-[#60A5FA]';
      if (coldRatio >= 0.34) return 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]';
      return 'bg-slate-50 text-slate-500 border-slate-200';
    }
    const maxA = Math.max(1, analysis.maxAtrasoAtual);
    const ratio = stat.atraso / maxA;
    if (stat.atraso === 0) return 'bg-[#F0FDF4] text-[#15803D] border-[#86EFAC]';
    if (ratio >= 0.7) return 'bg-[#9A3412] text-white border-[#7C2D12]';
    if (ratio >= 0.42) return 'bg-[#FDBA74] text-[#431407] border-[#FB923C]';
    return 'bg-white text-slate-700 border-slate-200';
  }

  const plottedGameSet = useMemo(
    () => (plottedGame ? new Set<number>(plottedGame.nums) : null),
    [plottedGame]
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
    const inPlotted = plottedGameSet?.has(n) ?? false;

    if (plottedGameSet) {
      if (inLatest && inPlotted) {
        return {
          bg: 'bg-[#15803D] text-white border-[#166534] ring-1 ring-inset ring-emerald-200 font-extrabold',
          sub,
        };
      }
      if (inLatest) {
        return { bg: 'bg-[#DCFCE7] text-[#14532D] border-[#22C55E]', sub };
      }
      if (isBlockedByNotLatest && !inPlotted) {
        return {
          bg: 'bg-red-50/80 text-red-400 border-red-200/80 line-through opacity-75',
          sub: 'fora',
        };
      }
      if (inPlotted) {
        return { bg: 'bg-[#1D4ED8] text-white border-[#1E40AF]', sub };
      }
      return { bg: 'bg-slate-50 text-slate-400 border-slate-200/80', sub };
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
        bg: 'bg-red-50/80 text-red-400 border-red-200/80 line-through opacity-75',
        sub: 'fora',
      };
    }
    if (inUserBase) {
      return {
        bg: 'bg-[#141923] text-white border-[#0F172A] font-bold',
        sub,
      };
    }

    return { bg: getHeatmapVisualClass(n), sub };
  }

  const inspectedStat = inspectedNum !== null ? analysis.numberStats[inspectedNum] : null;
  const currentStrategy = ZERO_STRATEGIES.find((s) => s.id === strategyId)!;

  return (
    <div className="space-y-6">
      {/* TOP CONTROL BAR + KPI STRIP */}
      <section
        aria-labelledby="zeropontos-heading"
        className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h1
              id="zeropontos-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923]"
            >
              Estratégia 0 Pontos (Zero Acertos)
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
              {effectiveAllDraws.length > 0 ? (
                <>
                  Analisando{' '}
                  <strong className="text-[#141923]">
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
                'Estude dezenas frias, atrasos e conjuntos complementares para buscar 0 acertos.'
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={isLoading || !isOnline}
            onClick={() => void fetchHistory(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
        <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-slate-600">
              Últimos concursos:
            </span>
            <div
              role="radiogroup"
              aria-label="Quantidade de concursos para análise"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80 overflow-x-auto max-w-full"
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
                        : 'text-slate-600 hover:text-[#141923]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {!isOnline ? (
            <span className="inline-flex items-center gap-1 text-xs text-[#92400E]">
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
          <p role="alert" className="mt-3 text-xs font-medium text-[#B45309]">
            {loadError}
          </p>
        )}

        {/* 4-column KPI strip */}
        {analysis.drawCount > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 pt-1">
            <div className="py-3 pr-3 sm:pr-4 border-b lg:border-b-0 border-r border-slate-200 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">
                Dezenas base fixadas
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923]">
                {selectedNums.size} <span className="text-slate-300 font-normal">/</span> 50
              </div>
              <div className="text-[11px] text-slate-400">
                {selectedNums.size === 0 ? 'Seleção automática ativa' : 'Base fixa do usuário'}
              </div>
            </div>

            <div className="py-3 pl-3 sm:pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">
                Maior atraso atual
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923]">
                {analysis.mostOverdue[0]
                  ? `${formatNum(analysis.mostOverdue[0].num)} (${analysis.mostOverdue[0].atraso}a)`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-400">concursos sem sair</div>
            </div>

            <div className="py-3 pr-3 sm:pr-4 lg:px-4 border-r border-slate-200 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">
                Mais fria do período
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#1D4ED8]">
                {analysis.coldest[0]
                  ? `${formatNum(analysis.coldest[0].num)} (${analysis.coldest[0].freq}×)`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-400">
                média esperada: {(analysis.drawCount * 0.2).toFixed(1).replace('.', ',')}×
              </div>
            </div>

            <div className="py-3 pl-3 sm:pl-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">
                Probabilidade teórica (0 pts)
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923]">
                1 em 11,37 mi
              </div>
              <div className="text-[11px] text-slate-400">C(50,20) / C(100,20)</div>
            </div>
          </div>
        )}
      </section>

      {/* LOADING / EMPTY GUARD */}
      {isLoading && effectiveAllDraws.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Loader2
            className="h-6 w-6 animate-spin text-[#1D4ED8] mx-auto"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-[#141923]">
            Carregando concursos oficiais para o módulo 0 Pontos…
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Os dados ficam salvos em cache no navegador para uso rápido e offline.
          </p>
        </section>
      ) : effectiveAllDraws.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h2 className="text-base font-bold text-[#141923]">
            Nenhum concurso carregado ainda
          </h2>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Conecte-se à internet e clique em &ldquo;Carregar histórico oficial&rdquo; para analisar dezenas frias e gerar combinações para 0 pontos.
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
          {/* MAIN 2-COLUMN SPLIT: 10×10 GRID + 0 PONTOS ENGINE */}
          <div
            ref={gridRef}
            className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-6 items-start"
          >
            {/* LEFT: 10×10 HEATMAP & BASE PICKER */}
            <section
              aria-labelledby="zero-grade-heading"
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <h2
                  id="zero-grade-heading"
                  className="text-base sm:text-lg font-bold text-[#141923]"
                >
                  Grade de 0 pontos (00–99)
                </h2>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div
                    role="radiogroup"
                    aria-label="Modo de visualização da grade 0 pontos"
                    className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'zero'}
                      onClick={() => setGridView('zero')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'zero'
                          ? 'bg-[#1D4ED8] text-white shadow-2xs'
                          : 'text-slate-600 hover:text-[#1D4ED8]'
                      }`}
                    >
                      <Target className="h-3 w-3" aria-hidden="true" />
                      Alvo 0 pts
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'frias'}
                      onClick={() => setGridView('frias')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'frias'
                          ? 'bg-[#141923] text-white shadow-2xs'
                          : 'text-slate-600 hover:text-[#141923]'
                      }`}
                    >
                      <Snowflake className="h-3 w-3" aria-hidden="true" />
                      Frias
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={gridView === 'atraso'}
                      onClick={() => setGridView('atraso')}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        gridView === 'atraso'
                          ? 'bg-[#9A3412] text-white shadow-2xs'
                          : 'text-slate-600 hover:text-[#9A3412]'
                      }`}
                    >
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      Atraso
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
                        : 'bg-[#F0FDF4] border-[#86EFAC] text-[#15803D] hover:bg-[#DCFCE7]'
                    }`}
                  >
                    {!latestDraw && isLoading ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <History className="h-3 w-3" aria-hidden="true" />
                    )}
                    Último concurso
                  </button>

                  {/* Exclude latest contest(s) from grid toggles */}
                  <button
                    type="button"
                    aria-pressed={excludeRecentDraws === 1}
                    disabled={!latestDraw && isLoading}
                    onClick={() => handleSetExcludeRecentDraws(1)}
                    title={
                      latestDraw
                        ? `Não incluir na grade as 20 dezenas sorteadas no concurso ${latestDraw.concurso}`
                        : 'Carregar e excluir da grade as 20 dezenas do último concurso'
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums disabled:opacity-55 ${
                      excludeRecentDraws === 1
                        ? 'bg-[#DC2626] border-[#B91C1C] text-white shadow-2xs hover:bg-[#B91C1C]'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Ban className="h-3 w-3" aria-hidden="true" />
                    Não último concurso
                  </button>

                  <button
                    type="button"
                    aria-pressed={excludeRecentDraws === 2}
                    disabled={!secondLatestDraw && isLoading}
                    onClick={() => handleSetExcludeRecentDraws(2)}
                    title={
                      latestDraw && secondLatestDraw
                        ? `Não incluir na grade as dezenas dos concursos ${secondLatestDraw.concurso} e ${latestDraw.concurso} (${excludedRecentSet.size > 0 && excludeRecentDraws === 2 ? excludedRecentSet.size : 'até 40'} dezenas)`
                        : 'Excluir da grade as dezenas dos 2 últimos concursos'
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums disabled:opacity-55 ${
                      excludeRecentDraws === 2
                        ? 'bg-[#991B1B] border-[#7F1D1D] text-white shadow-2xs hover:bg-[#7F1D1D]'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Ban className="h-3 w-3" aria-hidden="true" />
                    Não últimos 2
                  </button>

                  {/* Quadrant dividers */}
                  <div
                    role="radiogroup"
                    aria-label="Divisão de quadrantes na grade"
                    className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80"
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
                            ? 'bg-white text-[#141923] shadow-2xs'
                            : 'text-slate-500 hover:text-[#141923]'
                        }`}
                      >
                        {opt.mode}×{opt.mode}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {(plottedGame || (showLatestDraw && latestDraw)) && (
                <div className="mt-3 p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1 text-xs">
                  {showLatestDraw && latestDraw && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#14532D] font-semibold">
                        Concurso {latestDraw.concurso} ({latestDraw.data}) · 20 sorteadas
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onSendDrawToConferidor(latestDraw)}
                          className="text-slate-600 hover:text-[#141923] underline underline-offset-2"
                        >
                          Conferir
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowLatestDraw(false)}
                          aria-label="Remover destaque do último concurso"
                          className="p-0.5 text-slate-400 hover:text-[#141923]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                  {plottedGame && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1D4ED8] truncate">
                        Na grade: {plottedGame.titulo} ({plottedGame.zeroHits} zero(s) hist.)
                      </span>
                      <button
                        type="button"
                        onClick={() => setPlottedGame(null)}
                        className="text-slate-500 hover:text-[#141923] underline underline-offset-2 shrink-0"
                      >
                        Ver mapa térmico
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 10×10 GRID */}
              <div className="mt-3 grid grid-cols-10 gap-[2px] sm:gap-[3px] p-1 sm:p-1.5 bg-slate-200/75 rounded-lg border border-slate-300">
                {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                  const r = Math.floor(n / 10);
                  const c = n % 10;
                  const divR = borderEnds.has(c)
                    ? 'border-r-[2.5px] border-r-slate-700'
                    : '';
                  const divB = borderEnds.has(r)
                    ? 'border-b-[2.5px] border-b-slate-700'
                    : '';
                  const { bg, sub } = getCellVisualClass(n);
                  const isInspected = inspectedNum === n;

                  return (
                    <button
                      key={n}
                      type="button"
                      onMouseEnter={() => setInspectedNum(n)}
                      onClick={() => toggleNumber(n)}
                      aria-pressed={selectedNums.has(n)}
                      aria-label={`Dezena ${formatNum(n)}, saiu ${analysis.numberStats[n].freq} vezes, atraso ${analysis.numberStats[n].atraso}`}
                      className={`rounded-[4px] border py-1 sm:py-1.5 min-h-[34px] sm:min-h-[44px] flex flex-col items-center justify-center font-mono tabular-nums leading-none transition-colors select-none ${bg} ${divR} ${divB} ${
                        isInspected ? 'ring-2 ring-[#141923] z-10' : ''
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
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-[#1D4ED8]" />
                  {plottedGame ? 'Dezenas do jogo (50 nº)' : 'Índice alto p/ 0 pts'}
                </span>
                {selectedNums.size > 0 && !plottedGame && (
                  <span className="inline-flex items-center gap-1 text-[#141923] font-medium">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[#141923]" />
                    Fixadas na base ({selectedNums.size})
                  </span>
                )}
                {showLatestDraw && latestDraw && (
                  <span className="inline-flex items-center gap-1 font-medium text-[#15803D]">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[#15803D]" />
                    Conc. {latestDraw.concurso} (20 nº)
                  </span>
                )}
                {excludeRecentDraws > 0 && !showLatestDraw && latestDraw && (
                  <span className="inline-flex items-center gap-1 font-medium text-[#DC2626]">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-red-100 border border-red-300" />
                    Fora da grade:{' '}
                    {excludeRecentDraws === 2 && secondLatestDraw
                      ? `concs. ${secondLatestDraw.concurso} e ${latestDraw.concurso} (${excludedRecentSet.size} nº)`
                      : `conc. ${latestDraw.concurso} (${excludedRecentSet.size} nº)`}
                  </span>
                )}
              </div>

              {/* Inspected number detail bar */}
              <div className="mt-3 pt-2.5 border-t border-slate-100 text-xs text-slate-600 tabular-nums min-h-[20px]">
                {inspectedStat ? (
                  <span>
                    <strong className="font-mono text-[#141923]">
                      Dezena {formatNum(inspectedStat.num)}
                    </strong>
                    <span aria-hidden="true"> · </span>
                    Índice 0 pts: <strong>{inspectedStat.zeroScore}</strong>
                    <span aria-hidden="true"> · </span>
                    Saiu <strong>{inspectedStat.freq}×</strong>
                    <span aria-hidden="true"> · </span>
                    Atraso:{' '}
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
                    Toque nas dezenas para fixar na base ou inspecionar índice 0 pts, frequência e atraso.
                  </span>
                )}
              </div>

              {/* Top 15 Coldest vs Most Overdue */}
              <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-2">
                <div className="pr-3 sm:pr-4 border-r border-slate-200 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-2">
                    <span className="text-[11px] sm:text-xs font-bold text-[#1D4ED8] inline-flex items-center gap-1">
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
                        className="text-[#141923] hover:text-[#1D4ED8]"
                      >
                        <strong className="font-bold">{formatNum(s.num)}</strong>
                        <span className="text-slate-400 text-[10px]">({s.freq})</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pl-3 sm:pl-4 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-2">
                    <span className="text-[11px] sm:text-xs font-bold text-[#9A3412] inline-flex items-center gap-1">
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
                        className="text-[#141923] hover:text-[#9A3412]"
                      >
                        <strong className="font-bold">{formatNum(s.num)}</strong>
                        <span className="text-slate-400 text-[10px]">({s.atraso}a)</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* RIGHT: 0 PONTOS STRATEGY & GENERATOR */}
            <section
              aria-labelledby="zero-motor-heading"
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5"
            >
              <div className="pb-3 border-b border-slate-200">
                <h2
                  id="zero-motor-heading"
                  className="text-base sm:text-lg font-bold text-[#141923]"
                >
                  Motor estatístico 0 pontos
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Escolha o critério de seleção para gerar jogos ou pares complementares de 50 dezenas.
                </p>
              </div>

              {/* Strategy Cards */}
              <div
                role="radiogroup"
                aria-label="Estratégia para 0 pontos"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
              >
                {ZERO_STRATEGIES.map((st) => {
                  const active = strategyId === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setStrategyId(st.id)}
                      className={`text-left p-3 rounded-lg border transition-colors ${
                        active
                          ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#141923]'
                          : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="text-[11px] font-medium text-slate-500">
                        {st.objetivo}
                      </div>
                      <div
                        className={`text-xs sm:text-sm font-bold mt-0.5 ${
                          active ? 'text-[#1D4ED8]' : 'text-[#141923]'
                        }`}
                      >
                        {st.label}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                        {st.descricao}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Controls */}
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#141923]">
                    {strategyId === 'espelho-par' ? 'Total de jogos (em pares):' : 'Quantidade de jogos:'}
                  </span>
                  <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
                    {[1, 4, 6, 10, 20].map((qty) => (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => setPortfolioSize(qty)}
                        className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md tabular-nums ${
                          portfolioSize === qty
                            ? 'bg-white text-[#141923] shadow-2xs'
                            : 'text-slate-600 hover:text-[#141923]'
                        }`}
                      >
                        {qty}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={balanceQuadrants}
                      onClick={() => setBalanceQuadrants((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                        balanceQuadrants
                          ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#1D4ED8]'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                      Equilibrar quadrantes (12–13/bloco)
                    </button>
                    <span className="text-[11px] text-slate-500">
                      {excludeRecentDraws === 2
                        ? `Excluindo ${excludedRecentSet.size} nº dos 2 últimos`
                        : excludeRecentDraws === 1
                          ? `Excluindo ${excludedRecentSet.size} nº do último`
                          : 'Sem exclusão automática'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-500">
                  {volanteSelected.size > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const arr = Array.from(volanteSelected)
                          .filter((n) => !(excludeRecentDraws > 0 && excludedRecentSet.has(n)))
                          .slice(0, BET_SIZE);
                        setSelectedNums(new Set(arr));
                        setPlottedGame(null);
                      }}
                      className="hover:text-[#141923] underline underline-offset-2"
                    >
                      Importar do volante ({Math.min(volanteSelected.size, BET_SIZE)})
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
                      setPlottedGame(null);
                    }}
                    className="hover:text-[#141923] underline underline-offset-2"
                  >
                    Carregar Top 50 Alvo 0 pts
                  </button>
                  {selectedNums.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedNums(new Set())}
                      className="hover:text-[#141923] underline underline-offset-2"
                    >
                      Limpar fixadas ({selectedNums.size})
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleGenerateZeroGames}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors"
                >
                  <Dices className="h-4 w-4" aria-hidden="true" />
                  Gerar jogos para 0 pontos ({currentStrategy.label})
                </button>
              </div>
            </section>
          </div>

          {/* GENERATED GAMES SECTION */}
          {generatedGames.length > 0 && (
            <section
              aria-labelledby="zero-jogos-heading"
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200">
                <div>
                  <h2
                    id="zero-jogos-heading"
                    className="text-base sm:text-lg font-bold tracking-tight text-[#141923] tabular-nums"
                  >
                    Jogos gerados para 0 pontos ({generatedGames.length})
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
                    Avaliados nos últimos {analysis.drawCount.toLocaleString('pt-BR')} concursos · Toque em &ldquo;Grade&rdquo; para plotar acima.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveAllZeroGames}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded-lg whitespace-nowrap shrink-0"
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copiar todos
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-6">
                {generatedGames.map((g, idx) => {
                  const isPlotted = plottedGame?.id === g.id;
                  return (
                    <article
                      key={g.id}
                      className="pt-4 border-t border-slate-200 first:border-t-0 first:pt-0 lg:[&:nth-child(2)]:border-t-0 lg:[&:nth-child(2)]:pt-0"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                        <div className="min-w-0">
                          <h3
                            className={`text-sm font-bold truncate ${
                              g.isMirror ? 'text-[#1D4ED8]' : 'text-[#141923]'
                            }`}
                          >
                            {g.titulo}
                          </h3>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                            <strong
                              className={
                                g.zeroHits > 0 ? 'text-[#15803D]' : 'text-[#141923]'
                              }
                            >
                              {g.zeroHits} zero(s)
                            </strong>
                            <span aria-hidden="true"> · </span>
                            1 pt: {g.hitOneCount}×
                            <span aria-hidden="true"> · </span>
                            2 pts: {g.hitTwoCount}×
                            <span aria-hidden="true"> · </span>
                            Méd. {g.avgHits.toFixed(1).replace('.', ',')}
                            <span aria-hidden="true"> · </span>
                            Q {g.quadCounts.join('·')}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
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
                                ? 'bg-[#141923] text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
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
                                  subtitulo: `0 Pontos (${analysis.drawCount} conc.)`,
                                  nums: item.nums,
                                  isMirror: true,
                                })),
                                idx
                              )
                            }
                            title="Guia linha por linha para preencher o volante"
                            aria-label={`Preencher volante de ${g.titulo}`}
                            className="p-1.5 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onLoadInVolante(g.nums, g.titulo)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap shrink-0"
                          >
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            Volante
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onCopyText(formatGameList(g.nums), `${g.titulo} copiado.`)
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap shrink-0"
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
                                g.isMirror ? 'espelho' : 'principal',
                                `0 Pontos (${g.zeroHits} zeros em ${analysis.drawCount} conc.)`
                              )
                            }
                            aria-label={`Salvar ${g.titulo}`}
                            className="p-1.5 text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-md"
                          >
                            <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <NumberMatrix
                        nums={g.nums}
                        variant="mirror"
                        highlights={showLatestDraw ? latestDrawSet : undefined}
                        dense
                      />
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Quiet mathematical notice */}
          <p className="text-xs text-[#1E3A8A] bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl px-4 py-3 leading-relaxed">
            <strong>Transparência matemática:</strong> a probabilidade teórica de zero acertos em um jogo de 50 dezenas na Lotomania é{' '}
            <span className="font-mono tabular-nums font-semibold">C(50,20) / C(100,20)</span>{' '}
            (aproximadamente 1 em 11.372.635). Este módulo organiza combinações baseadas em frequência baixa, atraso e conjuntos complementares para diversificar seus jogos.
          </p>
        </>
      )}
    </div>
  );
}
