import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Ban,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  Flame,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Snowflake,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import type { SavedGameOrigin, VolanteLoadMeta } from '../types/lotomania';
import type { AnalysisWindow, HistoricalDraw, PeriodAnalysis } from '../utils/analyzer';
import {
  BET_SIZE,
  DRAW_SIZE,
  TOTAL_NUMBERS,
  formatGameList,
  formatNum,
  getQuadrantePadrao,
  isMoldura,
  isPrimo,
} from '../utils/lotomania';
import {
  buildComplement,
  computeSetDistribution,
  evaluateGameAgainstDraws,
  type ZeroSplitEval,
} from '../utils/zeroPontosEngine';

type ZeroPoolCriterion =
  | 'zero-alvo'
  | 'frias'
  | 'anti-ultimo'
  | 'atrasadas-frias'
  | 'complemento-quentes'
  | 'manual';

interface ZeroCriterionMeta {
  id: Exclude<ZeroPoolCriterion, 'manual'>;
  label: string;
  shortLabel: string;
  icon: typeof Target;
}

const ZERO_POOL_CRITERIA: ZeroCriterionMeta[] = [
  { id: 'zero-alvo', label: 'Alvo 0 pts', shortLabel: 'Alvo 0 pts', icon: Target },
  { id: 'frias', label: 'Mais frias', shortLabel: 'Mais frias', icon: Snowflake },
  { id: 'anti-ultimo', label: 'Anti-último conc.', shortLabel: 'Anti-último', icon: Ban },
  { id: 'atrasadas-frias', label: 'Atraso + frias', shortLabel: 'Atraso/frias', icon: Clock },
  {
    id: 'complemento-quentes',
    label: 'Comp. das quentes',
    shortLabel: 'Comp. quentes',
    icon: Flame,
  },
];

const QUICK_ZERO_SIZES = [30, 40, 45, 50, 55, 60, 70] as const;
const MIN_POOL_SIZE = 10;
const MAX_POOL_SIZE = 95;

function clampPoolSize(n: number): number {
  if (!Number.isFinite(n)) return 50;
  return Math.max(MIN_POOL_SIZE, Math.min(MAX_POOL_SIZE, Math.round(n)));
}

function formatPtDec(n: number, digits = 2): string {
  return n.toFixed(digits).replace('.', ',');
}

function formatPct(count: number, total: number): string {
  if (total === 0) return '0%';
  const pct = (count / total) * 100;
  if (pct === 0) return '0%';
  if (pct < 0.1) return '<0,1%';
  if (pct >= 10) return `${pct.toFixed(1).replace('.', ',')}%`;
  return `${pct.toFixed(2).replace('.', ',')}%`;
}

function parsePastedPool(raw: string): number[] {
  const matches = raw.match(/\d{1,3}/g);
  if (!matches) return [];
  const seen = new Set<number>();
  for (const token of matches) {
    const val = Number.parseInt(token, 10);
    if (val >= 0 && val <= 99) seen.add(val);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

function buildZeroAutoPool(
  size: number,
  criterion: Exclude<ZeroPoolCriterion, 'manual'>,
  analysis: PeriodAnalysis,
  fixed: Set<number>,
  blocked: Set<number>
): number[] {
  const target = clampPoolSize(size);
  const chosen = new Set<number>();

  const fixedSorted = Array.from(fixed)
    .filter((n) => n >= 0 && n < TOTAL_NUMBERS && !blocked.has(n))
    .sort((a, b) => a - b);
  for (const n of fixedSorted) {
    if (chosen.size >= target) break;
    chosen.add(n);
  }

  const rankedOrder: number[] = (() => {
    if (criterion === 'frias') {
      return analysis.coldest.map((s) => s.num);
    }
    if (criterion === 'anti-ultimo') {
      return [...analysis.numberStats]
        .sort((a, b) => {
          if (a.saiuUltimo !== b.saiuUltimo) return a.saiuUltimo ? 1 : -1;
          return b.zeroScore - a.zeroScore || a.freq - b.freq;
        })
        .map((s) => s.num);
    }
    if (criterion === 'atrasadas-frias') {
      return [...analysis.numberStats]
        .sort((a, b) => {
          const sa = a.atraso * 1.4 - a.freq * 0.9;
          const sb = b.atraso * 1.4 - b.freq * 0.9;
          return sb - sa || a.num - b.num;
        })
        .map((s) => s.num);
    }
    if (criterion === 'complemento-quentes') {
      // Exact inverse of hottest: least frequent first
      return [...analysis.hottest].reverse().map((s) => s.num);
    }
    return analysis.bestForZero.map((s) => s.num);
  })();

  for (const n of rankedOrder) {
    if (chosen.size >= target) break;
    if (!chosen.has(n) && !blocked.has(n)) chosen.add(n);
  }
  // Fallback if blocked set is very large
  for (const n of rankedOrder) {
    if (chosen.size >= target) break;
    if (!chosen.has(n)) chosen.add(n);
  }

  return Array.from(chosen).sort((a, b) => a - b);
}

interface ZeroPoolAnalyzerSectionProps {
  analysis: PeriodAnalysis;
  activeDraws: HistoricalDraw[];
  windowSize: AnalysisWindow;
  gridSelected: Set<number>;
  blockedRecentSet: Set<number>;
  plottedOverlayNums: number[] | null;
  onPlotPoolOnGrid: (nums: number[], label: string) => void;
  onClearPlot: () => void;
  onLoadInVolante: (nums: number[], label: string, meta?: VolanteLoadMeta) => void;
  onCopyText: (text: string, label?: string) => void;
  onSaveGame: (titulo: string, nums: number[], origem: SavedGameOrigin, nota?: string) => void;
  onSaveManyGames: (
    games: { titulo: string; nums: number[]; origem: SavedGameOrigin; nota?: string }[]
  ) => void;
  onApplyAsZeroGames: (nums50: number[], label: string) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
}

export function ZeroPoolAnalyzerSection({
  analysis,
  activeDraws,
  windowSize,
  gridSelected,
  blockedRecentSet,
  plottedOverlayNums,
  onPlotPoolOnGrid,
  onClearPlot,
  onLoadInVolante,
  onCopyText,
  onSaveGame,
  onSaveManyGames,
  onApplyAsZeroGames,
  onNotify,
}: ZeroPoolAnalyzerSectionProps) {
  const [poolSize, setPoolSize] = useState<number>(50);
  const [sizeInput, setSizeInput] = useState<string>('50');
  const [criterion, setCriterion] = useState<ZeroPoolCriterion>('zero-alvo');
  const [lastAutoCriterion, setLastAutoCriterion] =
    useState<Exclude<ZeroPoolCriterion, 'manual'>>('zero-alvo');
  const [manualNums, setManualNums] = useState<number[]>([]);
  const [manualSourceLabel, setManualSourceLabel] = useState<string>('Seleção manual');
  const [respectBlocked, setRespectBlocked] = useState<boolean>(true);
  const [showNumbersList, setShowNumbersList] = useState<boolean>(false);
  const [showEditor, setShowEditor] = useState<boolean>(false);
  const [pasteText, setPasteText] = useState<string>('');

  const effectiveBlocked = useMemo(
    () => (respectBlocked ? blockedRecentSet : new Set<number>()),
    [respectBlocked, blockedRecentSet]
  );

  const autoPools = useMemo(() => {
    const out = {} as Record<
      Exclude<ZeroPoolCriterion, 'manual'>,
      { nums: number[]; eval: ZeroSplitEval }
    >;
    for (const meta of ZERO_POOL_CRITERIA) {
      const nums = buildZeroAutoPool(
        poolSize,
        meta.id,
        analysis,
        gridSelected,
        effectiveBlocked
      );
      out[meta.id] = {
        nums,
        eval: evaluateGameAgainstDraws(nums, activeDraws),
      };
    }
    return out;
  }, [poolSize, analysis, activeDraws, gridSelected, effectiveBlocked]);

  const activeNums = useMemo(
    () => (criterion === 'manual' ? manualNums : autoPools[criterion].nums),
    [criterion, manualNums, autoPools]
  );

  const activeEval = useMemo(
    () =>
      criterion === 'manual'
        ? evaluateGameAgainstDraws(manualNums, activeDraws)
        : autoPools[criterion].eval,
    [criterion, manualNums, activeDraws, autoPools]
  );

  const complementNums = useMemo(() => buildComplement(activeNums), [activeNums]);
  const complementEval = useMemo(
    () => evaluateGameAgainstDraws(complementNums, activeDraws),
    [complementNums, activeDraws]
  );

  const balance = useMemo(() => computeSetDistribution(activeNums), [activeNums]);
  const activeNumSet = useMemo(() => new Set(activeNums), [activeNums]);
  const latestDrawSet = useMemo(
    () => (activeDraws.length > 0 ? new Set(activeDraws[0].dezenas) : new Set<number>()),
    [activeDraws]
  );

  const activeCriterionMeta =
    criterion === 'manual'
      ? null
      : ZERO_POOL_CRITERIA.find((m) => m.id === criterion) ?? ZERO_POOL_CRITERIA[0];

  const poolDisplayLabel =
    criterion === 'manual'
      ? `${manualSourceLabel} (${activeNums.length} nº)`
      : `${activeCriterionMeta!.shortLabel} (${activeNums.length} nº)`;

  const isPlotted = useMemo(() => {
    if (!plottedOverlayNums || plottedOverlayNums.length !== activeNums.length) return false;
    return plottedOverlayNums.every((n, i) => n === activeNums[i]);
  }, [plottedOverlayNums, activeNums]);

  const expectedRandom = (activeNums.length * DRAW_SIZE) / TOTAL_NUMBERS;
  const deltaFromRandom = activeEval.avgHits - expectedRandom;

  const latestHits = useMemo(() => {
    if (activeDraws.length === 0) return null;
    let c = 0;
    for (const d of activeDraws[0].dezenas) if (activeNumSet.has(d)) c++;
    return c;
  }, [activeDraws, activeNumSet]);

  const histogramRows = useMemo(() => {
    if (activeEval.drawCount === 0) return [];
    const rows: { hits: number; count: number; pct: number }[] = [];
    let peak = 0;
    const minH = Math.min(0, activeEval.minHits);
    for (let h = minH; h <= activeEval.maxHits; h++) {
      const c = activeEval.hitCounts[h];
      if (c > peak) peak = c;
      rows.push({ hits: h, count: c, pct: (c / activeEval.drawCount) * 100 });
    }
    return rows.map((r) => ({ ...r, relWidth: peak > 0 ? (r.count / peak) * 100 : 0 }));
  }, [activeEval]);

  function applyPoolSize(nextRaw: number) {
    const next = clampPoolSize(nextRaw);
    setPoolSize(next);
    setSizeInput(String(next));
    if (criterion === 'manual') {
      if (manualNums.length === 0) {
        setCriterion(lastAutoCriterion);
      } else if (manualNums.length > next) {
        setManualNums(manualNums.slice(0, next));
      }
    }
  }

  function handleSelectCriterion(next: Exclude<ZeroPoolCriterion, 'manual'>) {
    setCriterion(next);
    setLastAutoCriterion(next);
  }

  function handleOpenEditor() {
    if (!showEditor && criterion !== 'manual') {
      setManualNums(activeNums);
      setManualSourceLabel('Seleção manual');
      setCriterion('manual');
    }
    setShowEditor((v) => !v);
  }

  function handleToggleManualNumber(n: number) {
    const base = criterion === 'manual' ? manualNums : activeNums;
    const set = new Set(base);
    if (set.has(n)) {
      set.delete(n);
    } else {
      if (set.size >= MAX_POOL_SIZE) {
        onNotify(`Limite máximo de ${MAX_POOL_SIZE} dezenas no analisador.`, 'warning');
        return;
      }
      set.add(n);
    }
    const next = Array.from(set).sort((a, b) => a - b);
    setCriterion('manual');
    setManualSourceLabel('Seleção manual');
    setManualNums(next);
    if (next.length >= MIN_POOL_SIZE && next.length <= MAX_POOL_SIZE) {
      setPoolSize(next.length);
      setSizeInput(String(next.length));
    }
  }

  function handleCompleteManualToTarget() {
    const current = new Set(criterion === 'manual' ? manualNums : activeNums);
    if (current.size >= poolSize) {
      onNotify(`Você já tem ${current.size} dezenas selecionadas.`, 'info');
      return;
    }
    const candidates = buildZeroAutoPool(
      TOTAL_NUMBERS - 5,
      lastAutoCriterion,
      analysis,
      current,
      effectiveBlocked
    );
    for (const n of candidates) {
      if (current.size >= poolSize) break;
      current.add(n);
    }
    for (let n = 0; n < TOTAL_NUMBERS && current.size < poolSize; n++) {
      current.add(n);
    }
    const next = Array.from(current).sort((a, b) => a - b);
    setCriterion('manual');
    setManualSourceLabel('Seleção manual');
    setManualNums(next);
    onNotify(`Completado até ${poolSize} dezenas com foco em 0 pontos.`, 'success');
  }

  function handleApplyPasted() {
    const parsed = parsePastedPool(pasteText);
    if (parsed.length < MIN_POOL_SIZE) {
      onNotify(
        `Informe ao menos ${MIN_POOL_SIZE} dezenas válidas entre 00 e 99 (encontradas: ${parsed.length}).`,
        'warning'
      );
      return;
    }
    const trimmed = parsed.slice(0, MAX_POOL_SIZE);
    setCriterion('manual');
    setManualSourceLabel('Grupo colado');
    setManualNums(trimmed);
    setPoolSize(trimmed.length);
    setSizeInput(String(trimmed.length));
    setPasteText('');
    onNotify(`${trimmed.length} dezenas carregadas para análise 0 pontos.`, 'success');
  }

  function handleInvertToComplement() {
    if (complementNums.length < MIN_POOL_SIZE || complementNums.length > MAX_POOL_SIZE) return;
    setCriterion('manual');
    setManualSourceLabel('Complemento B');
    setManualNums(complementNums);
    setPoolSize(complementNums.length);
    setSizeInput(String(complementNums.length));
    onNotify(`Invertido para o conjunto complementar (${complementNums.length} nº).`, 'info');
  }

  function handleConvertPoolTo50ZeroGame() {
    const zeroOrder = analysis.bestForZero.map((s) => s.num);
    let result50: number[];
    if (activeNums.length === BET_SIZE) {
      result50 = [...activeNums];
    } else if (activeNums.length > BET_SIZE) {
      // Pick the 50 coldest / highest zeroScore inside activeNums
      result50 = [...activeNums]
        .sort(
          (a, b) =>
            analysis.numberStats[b].zeroScore - analysis.numberStats[a].zeroScore ||
            analysis.numberStats[a].freq - analysis.numberStats[b].freq
        )
        .slice(0, BET_SIZE)
        .sort((a, b) => a - b);
    } else {
      // Start with activeNums and complete to 50 with best zero-point candidates outside activeNums
      const set = new Set(activeNums);
      for (const n of zeroOrder) {
        if (set.size >= BET_SIZE) break;
        if (!set.has(n) && !effectiveBlocked.has(n)) set.add(n);
      }
      for (const n of zeroOrder) {
        if (set.size >= BET_SIZE) break;
        set.add(n);
      }
      result50 = Array.from(set).sort((a, b) => a - b);
    }
    onApplyAsZeroGames(result50, `Jogo 50 nº (${poolDisplayLabel})`);
  }

  function handleSaveAllCriteria() {
    const list: { titulo: string; nums: number[]; origem: SavedGameOrigin; nota?: string }[] = [];
    for (const meta of ZERO_POOL_CRITERIA) {
      const pool = autoPools[meta.id];
      if (pool && pool.nums.length > 0) {
        list.push({
          titulo: `0 Pontos · ${meta.label} (${pool.nums.length} nº)`,
          nums: pool.nums,
          origem: 'principal',
          nota: `${meta.label} · ${pool.eval.zeroHits}× zero pts em ${pool.eval.drawCount} conc.`,
        });
      }
    }
    if (list.length === 0) return;
    onSaveManyGames(list);
    onNotify(`${list.length} conjuntos salvos em Meus Jogos.`, 'success');
  }

  const lowHitCount = activeEval.zeroHits + activeEval.hit1 + activeEval.hit2;
  const expectedMoldura = Math.round(activeNums.length * 0.36);
  const expectedPrimos = Math.round(activeNums.length * 0.25);
  const expectedSoma = Math.round(activeNums.length * 49.5);
  const expectedQuad = activeNums.length / 4;
  const canInvert =
    complementNums.length >= MIN_POOL_SIZE && complementNums.length <= MAX_POOL_SIZE;

  return (
    <section
      aria-labelledby="zero-analisador-total-heading"
      className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2
            id="zero-analisador-total-heading"
            className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
          >
            Analisador por total de dezenas (Foco 0 Pontos)
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Teste conjuntos de 10 a 95 dezenas e seu complemento nos últimos{' '}
            <strong className="text-[#141923] dark:text-slate-100">
              {analysis.drawCount.toLocaleString('pt-BR')}
            </strong>{' '}
            concursos buscando zero ou poucos acertos.
          </p>
        </div>
        <span className="text-xs text-slate-400 tabular-nums">
          Janela: {windowSize === 'all' ? 'todos os concursos' : `${windowSize} concursos`}
        </span>
      </div>

      {/* Controls: Pool size + Stepper */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
              Total de dezenas no conjunto analisado
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_ZERO_SIZES.map((sz) => {
                const active = poolSize === sz && activeNums.length === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => applyPoolSize(sz)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold tabular-nums border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                        : 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                    }`}
                  >
                    {sz}
                    {sz === 50 && (
                      <span
                        className={`ml-1 text-[10px] font-sans ${
                          active ? 'text-blue-100' : 'text-[#1D4ED8] dark:text-blue-400'
                        }`}
                      >
                        •
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="shrink-0">
            <label
              htmlFor="zero-pool-size-input"
              className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5"
            >
              Quantidade personalizada ({MIN_POOL_SIZE}–{MAX_POOL_SIZE})
            </label>
            <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
              <button
                type="button"
                onClick={() => applyPoolSize(poolSize - 1)}
                disabled={poolSize <= MIN_POOL_SIZE}
                aria-label="Diminuir dezenas"
                className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 transition-colors"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <input
                id="zero-pool-size-input"
                type="number"
                inputMode="numeric"
                min={MIN_POOL_SIZE}
                max={MAX_POOL_SIZE}
                value={sizeInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setSizeInput(raw);
                  const parsed = Number.parseInt(raw, 10);
                  if (
                    Number.isFinite(parsed) &&
                    parsed >= MIN_POOL_SIZE &&
                    parsed <= MAX_POOL_SIZE
                  ) {
                    setPoolSize(parsed);
                    if (criterion === 'manual' && manualNums.length > parsed) {
                      setManualNums(manualNums.slice(0, parsed));
                    }
                  }
                }}
                onBlur={() => {
                  const parsed = Number.parseInt(sizeInput, 10);
                  applyPoolSize(clampPoolSize(parsed));
                }}
                className="w-14 py-1 text-center text-sm font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none focus:bg-blue-50/40 dark:focus:bg-blue-950/35"
              />
              <button
                type="button"
                onClick={() => applyPoolSize(poolSize + 1)}
                disabled={poolSize >= MAX_POOL_SIZE}
                aria-label="Aumentar dezenas"
                className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Criterion bar */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Critério das {activeNums.length} dezenas (foco 0 acertos)
            </span>
            {blockedRecentSet.size > 0 && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={respectBlocked}
                  onChange={(e) => setRespectBlocked(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-[#1D4ED8] dark:text-blue-400 focus:ring-[#1D4ED8]"
                />
                <span>Respeitar bloqueio recente ({blockedRecentSet.size} excluídas)</span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {ZERO_POOL_CRITERIA.map((meta) => {
              const Icon = meta.icon;
              const active = criterion === meta.id;
              return (
                <button
                  key={meta.id}
                  type="button"
                  onClick={() => handleSelectCriterion(meta.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {meta.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={handleOpenEditor}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                criterion === 'manual' || showEditor
                  ? 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-400 border-[#93C5FD]'
                  : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/80'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              {criterion === 'manual'
                ? `${manualSourceLabel} (${activeNums.length})`
                : 'Editar / colar'}
            </button>

            <button
              type="button"
              onClick={handleSaveAllCriteria}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 transition-colors whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Salvar todos
            </button>
          </div>

          {/* Quick source & complement actions */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            {gridSelected.size >= MIN_POOL_SIZE && (
              <button
                type="button"
                onClick={() => {
                  const arr = Array.from(gridSelected).sort((a, b) => a - b);
                  setCriterion('manual');
                  setManualSourceLabel('Fixadas na grade');
                  setManualNums(arr);
                  setPoolSize(clampPoolSize(arr.length));
                  setSizeInput(String(clampPoolSize(arr.length)));
                }}
                className="hover:text-[#1D4ED8] underline underline-offset-2"
              >
                Carregar fixadas da grade ({gridSelected.size} nº)
              </button>
            )}
            {canInvert && (
              <button
                type="button"
                onClick={handleInvertToComplement}
                className="inline-flex items-center gap-1 hover:text-[#1D4ED8] underline underline-offset-2"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Inverter p/ complemento ({complementNums.length} nº)
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Manual Editor */}
      {showEditor && (
        <div className="border-t border-b border-slate-200 dark:border-slate-800 py-4 space-y-3 bg-slate-50/60 dark:bg-slate-800/50 -mx-4 px-4 sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-700 dark:text-slate-200 tabular-nums">
              <strong className="text-[#141923] dark:text-slate-100">{manualNums.length}</strong> de{' '}
              <strong className="text-[#141923] dark:text-slate-100">{poolSize}</strong> dezenas selecionadas
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {manualNums.length < poolSize && (
                <button
                  type="button"
                  onClick={handleCompleteManualToTarget}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md transition-colors"
                >
                  Completar até {poolSize}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCriterion('manual');
                  setManualSourceLabel('Seleção manual');
                  setManualNums([]);
                }}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md"
              >
                Limpar
              </button>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                aria-label="Fechar editor manual"
                className="p-1 text-slate-400 hover:text-[#141923] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-10 gap-[2px] sm:gap-1 max-w-[560px]">
            {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
              const selected = activeNumSet.has(n);
              const inLatest = latestDrawSet.has(n);
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => handleToggleManualNumber(n)}
                  aria-pressed={selected}
                  className={`py-1.5 rounded-[4px] text-[11px] sm:text-xs font-mono font-bold tabular-nums border transition-colors ${
                    selected
                      ? inLatest
                        ? 'bg-[#15803D] text-white border-[#166534]'
                        : 'bg-[#1D4ED8] text-white border-[#1E40AF]'
                      : inLatest
                        ? 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 border-[#86EFAC] dark:border-emerald-700/70'
                        : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                  }`}
                >
                  {formatNum(n)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <input
              type="text"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Ou cole dezenas separadas por espaço/vírgula (ex.: 01 05 14 29...)"
              className="flex-1 px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            />
            <button
              type="button"
              onClick={handleApplyPasted}
              disabled={!pasteText.trim()}
              className="px-3.5 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg whitespace-nowrap"
            >
              Aplicar coladas
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip focused on 0 Pontos + Complement */}
      {activeNums.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/80">
          Selecione ao menos {MIN_POOL_SIZE} dezenas ou escolha um critério automático acima.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Média de acertos (menor = melhor)</p>
              <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
                {formatPtDec(activeEval.avgHits, 2)}
                <span className="text-xs font-normal text-slate-400"> / 20</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Acaso: {formatPtDec(expectedRandom, 1)}{' '}
                <span
                  className={
                    deltaFromRandom <= -0.05
                      ? 'text-[#1D4ED8] dark:text-blue-400 font-semibold'
                      : deltaFromRandom >= 0.05
                        ? 'text-[#9A3412] dark:text-orange-300 font-semibold'
                        : 'text-slate-400'
                  }
                >
                  ({deltaFromRandom >= 0 ? '+' : ''}
                  {formatPtDec(deltaFromRandom, 2)})
                </span>
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Concursos com 0 acertos</p>
              <p
                className={`mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
                  activeEval.zeroHits > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {activeEval.zeroHits.toLocaleString('pt-BR')}
                <span className="ml-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  ({formatPct(activeEval.zeroHits, activeEval.drawCount)})
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Menor: {activeEval.minHits} pt · Maior: {activeEval.maxHits} pts
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Faixa crítica 0–2 acertos</p>
              <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1D4ED8] dark:text-blue-400">
                {lowHitCount.toLocaleString('pt-BR')}
                <span className="ml-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  ({formatPct(lowHitCount, activeEval.drawCount)})
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                1 pt: {activeEval.hit1}× · 2 pts: {activeEval.hit2}×
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Complemento B ({complementNums.length} nº)
              </p>
              <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
                {formatPtDec(complementEval.avgHits, 2)}
                <span className="text-xs font-normal text-slate-400"> méd.</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {complementEval.zeroHits}× zero · 20/20 em B = 0 em A
              </p>
            </div>
          </div>

          {/* Action bar */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                if (isPlotted) onClearPlot();
                else onPlotPoolOnGrid(activeNums, poolDisplayLabel);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                isPlotted
                  ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923]'
                  : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
              }`}
            >
              {isPlotted ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Na grade ({activeNums.length} nº)
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Ver {activeNums.length} na grade
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleConvertPoolTo50ZeroGame}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {activeNums.length === BET_SIZE
                ? 'Enviar 50 nº p/ lista de jogos'
                : 'Otimizar p/ jogo de 50 dezenas'}
            </button>

            <button
              type="button"
              onClick={() =>
                onCopyText(
                  formatGameList(activeNums),
                  `${activeNums.length} dezenas (${poolDisplayLabel}) copiadas.`
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copiar {activeNums.length} nº
            </button>

            <button
              type="button"
              onClick={() => {
                const title = `0 Pontos · ${poolDisplayLabel}`;
                onSaveGame(title, activeNums, 'principal', `Analisador 0 Pontos (${activeEval.zeroHits}× zero)`);
                onNotify(`Conjunto "${title}" salvo em Meus Jogos.`, 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 bg-[#EFF6FF] dark:bg-blue-950/40 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/55 border border-[#BFDBFE] dark:border-blue-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Salvar
            </button>

            {activeNums.length === BET_SIZE && (
              <button
                type="button"
                onClick={() =>
                  onLoadInVolante(activeNums, `0 Pontos · ${poolDisplayLabel}`, {
                    origemLabel: '0 Pontos',
                    saveOrigin: 'principal',
                    nota: `Analisador 0 Pontos (${activeEval.zeroHits}× zero)`,
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 rounded-lg whitespace-nowrap shrink-0"
              >
                Volante
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowNumbersList((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white ml-auto whitespace-nowrap shrink-0"
            >
              {showNumbersList ? 'Ocultar dezenas' : `Ver ${activeNums.length} dezenas`}
              {showNumbersList ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          {showNumbersList && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
              <div className="grid grid-cols-10 gap-1 max-w-[560px]">
                {activeNums.map((n) => {
                  const inLatest = latestDrawSet.has(n);
                  return (
                    <span
                      key={n}
                      className={`py-1 rounded-[4px] text-center text-[11px] sm:text-xs font-mono font-semibold tabular-nums border ${
                        inLatest
                          ? 'bg-[#15803D] text-white border-[#166534]'
                          : 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-400 border-[#BFDBFE] dark:border-blue-800/70'
                      }`}
                    >
                      {formatNum(n)}
                    </span>
                  );
                })}
              </div>
              {activeDraws.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Em verde: <strong>{latestHits ?? 0}</strong> dezena(s) presentes no último concurso ({activeDraws[0].concurso}).
                </p>
              )}
            </div>
          )}

          {/* Histogram & Balance */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Distribuição de acertos ({activeNums.length} dezenas)
                </h3>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {activeEval.drawCount.toLocaleString('pt-BR')} concursos
                </span>
              </div>
              <div className="space-y-1">
                {histogramRows.map((row) => {
                  const isZeroZone = row.hits === 0;
                  const isNearZero = row.hits >= 1 && row.hits <= 2;
                  return (
                    <div
                      key={row.hits}
                      className="grid grid-cols-[52px_1fr_82px] sm:grid-cols-[56px_1fr_92px] items-center gap-2 text-[11px] font-mono tabular-nums"
                    >
                      <span
                        className={`text-right font-semibold ${
                          isZeroZone
                            ? 'text-[#15803D] dark:text-emerald-400'
                            : isNearZero
                              ? 'text-[#1D4ED8] dark:text-blue-400'
                              : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {row.hits} pts
                      </span>
                      <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-[3px] overflow-hidden relative flex items-center">
                        {row.count > 0 && (
                          <div
                            className={`h-full rounded-[3px] ${
                              isZeroZone
                                ? 'bg-[#15803D]'
                                : isNearZero
                                  ? 'bg-[#1D4ED8]'
                                  : 'bg-slate-400/75'
                            }`}
                            style={{ width: `${Math.max(2, row.relWidth)}%` }}
                          />
                        )}
                      </div>
                      <span className="text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <strong className="text-[#141923] dark:text-slate-100">{row.count}</strong>{' '}
                        <span className="text-slate-400">
                          ({formatPct(row.count, activeEval.drawCount)})
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-2.5 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Equilíbrio do conjunto
                </h3>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {balance.total} dezenas
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-1">
                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Pares / Ímpares</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.pares} / {balance.impares}
                  </p>
                </div>
                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Baixas / Altas</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.baixas} / {balance.altas}
                  </p>
                </div>
                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Moldura / Miolo</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.moldura} / {balance.miolo}
                  </p>
                  <p className="text-[10.5px] text-slate-400 font-mono">Ref. ≈ {expectedMoldura}</p>
                </div>
                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Primos · Soma</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.primos} · {balance.soma}
                  </p>
                  <p className="text-[10.5px] text-slate-400 font-mono">
                    Ref. {expectedPrimos} · {expectedSoma}
                  </p>
                </div>
              </div>
              <div className="pt-1">
                <div className="flex items-baseline justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                  <span>Quadrantes 2×2</span>
                  <span className="text-[10.5px] text-slate-400 font-mono">
                    ideal ≈ {formatPtDec(expectedQuad, 1)} / Q
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 font-mono tabular-nums text-center">
                  {balance.quadrantes.map((qVal, idx) => (
                    <div
                      key={idx}
                      className="py-1.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-md"
                    >
                      <span className="block text-[10px] text-slate-400">Q{idx + 1}</span>
                      <span className="text-xs font-bold text-[#141923] dark:text-slate-100">{qVal}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Comparison table across all 5 criteria for current poolSize */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Comparativo para {poolSize} dezenas (Foco 0 pontos)
              </h3>
              <span className="text-[11px] text-slate-400">
                Toque em uma linha para selecionar
              </span>
            </div>
            <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
              <table className="w-full text-xs border-collapse font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 text-left font-medium">Critério</th>
                    <th className="py-2 px-2 text-right font-medium">Média</th>
                    <th className="py-2 px-2 text-right font-medium">Mín.</th>
                    <th className="py-2 px-2 text-right font-medium">0 pts</th>
                    <th className="py-2 px-2 text-right font-medium">1 pt</th>
                    <th className="py-2 pl-2 text-right font-medium">0–2 pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {ZERO_POOL_CRITERIA.map((meta) => {
                    const ev = autoPools[meta.id].eval;
                    const isSelected = criterion === meta.id;
                    const low = ev.zeroHits + ev.hit1 + ev.hit2;
                    return (
                      <tr
                        key={meta.id}
                        onClick={() => handleSelectCriterion(meta.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#EFF6FF]/75 dark:bg-blue-950/35 font-semibold text-[#141923] dark:text-slate-100'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <td className="py-2 pr-3 font-sans text-left whitespace-nowrap">
                          {meta.label}
                        </td>
                        <td className="py-2 px-2 text-right">{formatPtDec(ev.avgHits, 2)}</td>
                        <td className="py-2 px-2 text-right">{ev.minHits}</td>
                        <td
                          className={`py-2 px-2 text-right ${
                            ev.zeroHits > 0 ? 'text-[#15803D] dark:text-emerald-400 font-bold' : ''
                          }`}
                        >
                          {ev.zeroHits}
                        </td>
                        <td className="py-2 px-2 text-right">{ev.hit1}</td>
                        <td className="py-2 pl-2 text-right text-[#1D4ED8] dark:text-blue-400">{low}</td>
                      </tr>
                    );
                  })}
                  {criterion === 'manual' && (
                    <tr className="bg-[#EFF6FF]/75 dark:bg-blue-950/35 font-semibold text-[#141923] dark:text-slate-100">
                      <td className="py-2 pr-3 font-sans text-left whitespace-nowrap">
                        {manualSourceLabel} ({activeNums.length} nº)
                      </td>
                      <td className="py-2 px-2 text-right">{formatPtDec(activeEval.avgHits, 2)}</td>
                      <td className="py-2 px-2 text-right">{activeEval.minHits}</td>
                      <td className="py-2 px-2 text-right text-[#15803D] dark:text-emerald-400">
                        {activeEval.zeroHits}
                      </td>
                      <td className="py-2 px-2 text-right">{activeEval.hit1}</td>
                      <td className="py-2 pl-2 text-right text-[#1D4ED8] dark:text-blue-400">{lowHitCount}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
