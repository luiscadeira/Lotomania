import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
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
  Scale,
  Snowflake,
  X,
} from 'lucide-react';
import type { HistoricalDraw } from '../utils/analyzer';
import {
  LOTINHA_DRAW_SIZE,
  LOTINHA_FIBONACCI,
  LOTINHA_MOLDURA,
  LOTINHA_PRIMOS,
  LOTINHA_TOTAL_NUMBERS,
  formatLotinhaGameList,
  formatLotinhaNum,
} from '../utils/lotinha';
import { CAIXA_LOTOFACIL_PRICES, type LotofacilGameOrigin } from '../utils/lotofacilSalvos';
import type { LotofacilAnalysisWindow, LotofacilPeriodAnalysis } from '../utils/lotofacilAnalyzer';

type PoolCriterion = 'quentes' | 'equilibradas' | 'atrasadas' | 'frias' | 'manual';

interface AutoCriterionMeta {
  id: Exclude<PoolCriterion, 'manual'>;
  label: string;
  shortLabel: string;
  isCold: boolean;
  icon: typeof Flame;
}

const AUTO_CRITERIA: AutoCriterionMeta[] = [
  { id: 'quentes', label: 'Mais quentes', shortLabel: 'Quentes', isCold: false, icon: Flame },
  { id: 'equilibradas', label: 'Equilibradas', shortLabel: 'Equilibradas', isCold: false, icon: Scale },
  { id: 'atrasadas', label: 'Mais atrasadas', shortLabel: 'Atrasadas', isCold: false, icon: Clock },
  { id: 'frias', label: 'Mais frias', shortLabel: 'Frias', isCold: true, icon: Snowflake },
];

const QUICK_SIZES = [15, 16, 17, 18, 19, 20, 21, 22] as const;
const MIN_POOL_SIZE = 15;
const MAX_POOL_SIZE = 22;

interface PoolEvalResult {
  drawCount: number;
  avgHits: number;
  expectedRandom: number;
  minHits: number;
  maxHits: number;
  bestConcurso: number | null;
  worstConcurso: number | null;
  latestHits: number | null;
  hitCounts: number[]; // 0..15
  hits11Plus: number;
  hits14Plus: number;
  hits15: number;
}

function clampPoolSize(n: number): number {
  if (!Number.isFinite(n)) return 18;
  return Math.max(MIN_POOL_SIZE, Math.min(MAX_POOL_SIZE, Math.round(n)));
}

function buildAutoPool(
  size: number,
  criterion: Exclude<PoolCriterion, 'manual'>,
  analysis: LotofacilPeriodAnalysis
): number[] {
  const target = clampPoolSize(size);
  if (criterion === 'equilibradas') {
    const chosen = new Set<number>();
    const targetEven = Math.round((target * 7) / 15);
    let evenCount = 0;
    const sorted = analysis.hottest;
    for (const stat of sorted) {
      if (chosen.size >= target) break;
      const isEven = stat.num % 2 === 0;
      if (isEven && evenCount < targetEven) {
        chosen.add(stat.num);
        evenCount++;
      } else if (!isEven && chosen.size - evenCount < target - targetEven) {
        chosen.add(stat.num);
      }
    }
    for (const stat of sorted) {
      if (chosen.size >= target) break;
      chosen.add(stat.num);
    }
    return Array.from(chosen).sort((a, b) => a - b);
  }

  const ranked =
    criterion === 'quentes'
      ? analysis.hottest
      : criterion === 'atrasadas'
        ? analysis.mostOverdue
        : analysis.coldest;
  return ranked
    .slice(0, target)
    .map((s) => s.num)
    .sort((a, b) => a - b);
}

function evaluatePoolOnDraws(nums: number[], draws: HistoricalDraw[]): PoolEvalResult {
  const hitCounts = new Array<number>(LOTINHA_DRAW_SIZE + 1).fill(0);
  const expectedRandom = (nums.length * LOTINHA_DRAW_SIZE) / LOTINHA_TOTAL_NUMBERS;

  if (draws.length === 0 || nums.length === 0) {
    return {
      drawCount: 0,
      avgHits: 0,
      expectedRandom,
      minHits: 0,
      maxHits: 0,
      bestConcurso: null,
      worstConcurso: null,
      latestHits: null,
      hitCounts,
      hits11Plus: 0,
      hits14Plus: 0,
      hits15: 0,
    };
  }

  const inPool = new Uint8Array(LOTINHA_TOTAL_NUMBERS + 1);
  for (const n of nums) {
    if (n >= 1 && n <= LOTINHA_TOTAL_NUMBERS) inPool[n] = 1;
  }

  let totalHits = 0;
  let minHits = LOTINHA_DRAW_SIZE;
  let maxHits = 0;
  let bestConcurso: number | null = null;
  let worstConcurso: number | null = null;
  let latestHits: number | null = null;

  for (let d = 0; d < draws.length; d++) {
    const draw = draws[d];
    let hits = 0;
    for (const n of draw.dezenas) {
      if (n >= 1 && n <= LOTINHA_TOTAL_NUMBERS) hits += inPool[n];
    }
    if (d === 0) latestHits = hits;
    hitCounts[hits]++;
    totalHits += hits;
    if (hits > maxHits || bestConcurso === null) {
      maxHits = hits;
      bestConcurso = draw.concurso;
    }
    if (hits < minHits || worstConcurso === null) {
      minHits = hits;
      worstConcurso = draw.concurso;
    }
  }

  const hits15 = hitCounts[15];
  const hits14Plus = hits15 + hitCounts[14];
  const hits11Plus =
    hits14Plus + hitCounts[13] + hitCounts[12] + hitCounts[11];

  return {
    drawCount: draws.length,
    avgHits: totalHits / draws.length,
    expectedRandom,
    minHits,
    maxHits,
    bestConcurso,
    worstConcurso,
    latestHits,
    hitCounts,
    hits11Plus,
    hits14Plus,
    hits15,
  };
}

function parsePastedPool(raw: string): number[] {
  const matches = raw.match(/\d{1,2}/g);
  if (!matches) return [];
  const seen = new Set<number>();
  for (const token of matches) {
    const val = Number.parseInt(token, 10);
    if (val >= 1 && val <= LOTINHA_TOTAL_NUMBERS) seen.add(val);
  }
  return Array.from(seen).sort((a, b) => a - b);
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

interface LotofacilPoolAnalyzerSectionProps {
  analysis: LotofacilPeriodAnalysis;
  activeDraws: HistoricalDraw[];
  windowSize: LotofacilAnalysisWindow;
  plottedOverlayId: string | null;
  onPlotOnGrid: (id: string, nums: number[], label: string, isCold?: boolean) => void;
  onClearPlot: () => void;
  onSendToVolante: (nums: number[], label: string, scrollToFechamento?: boolean) => void;
  onCopyText: (text: string, label?: string) => void;
  onSaveGame: (
    titulo: string,
    nums: number[],
    stake: number,
    origin: LotofacilGameOrigin,
    nota?: string
  ) => void;
  onSaveManyGames: (
    games: {
      titulo: string;
      nums: number[];
      stake: number;
      origin: LotofacilGameOrigin;
      nota?: string;
    }[]
  ) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
}

export function LotofacilPoolAnalyzerSection({
  analysis,
  activeDraws,
  windowSize,
  plottedOverlayId,
  onPlotOnGrid,
  onClearPlot,
  onSendToVolante,
  onCopyText,
  onSaveGame,
  onSaveManyGames,
  onNotify,
}: LotofacilPoolAnalyzerSectionProps) {
  const [poolSize, setPoolSize] = useState<number>(18);
  const [sizeInput, setSizeInput] = useState<string>('18');
  const [criterion, setCriterion] = useState<PoolCriterion>('quentes');
  const [lastAutoCriterion, setLastAutoCriterion] =
    useState<Exclude<PoolCriterion, 'manual'>>('quentes');
  const [manualNums, setManualNums] = useState<number[]>([]);
  const [manualSourceLabel, setManualSourceLabel] = useState<string>('Seleção manual');
  const [showNumbersList, setShowNumbersList] = useState<boolean>(false);
  const [showEditor, setShowEditor] = useState<boolean>(false);
  const [pasteText, setPasteText] = useState<string>('');

  const autoPools = useMemo(() => {
    const result = {} as Record<
      Exclude<PoolCriterion, 'manual'>,
      { nums: number[]; eval: PoolEvalResult }
    >;
    for (const meta of AUTO_CRITERIA) {
      const nums = buildAutoPool(poolSize, meta.id, analysis);
      result[meta.id] = {
        nums,
        eval: evaluatePoolOnDraws(nums, activeDraws),
      };
    }
    return result;
  }, [poolSize, analysis, activeDraws]);

  const activeNums = useMemo(
    () => (criterion === 'manual' ? manualNums : autoPools[criterion].nums),
    [criterion, manualNums, autoPools]
  );

  const activeEval = useMemo(
    () =>
      criterion === 'manual'
        ? evaluatePoolOnDraws(manualNums, activeDraws)
        : autoPools[criterion].eval,
    [criterion, manualNums, activeDraws, autoPools]
  );

  const balance = useMemo(() => {
    let pares = 0;
    let moldura = 0;
    let primos = 0;
    let fibonacci = 0;
    let soma = 0;
    for (const n of activeNums) {
      if (n % 2 === 0) pares++;
      if (LOTINHA_MOLDURA.has(n)) moldura++;
      if (LOTINHA_PRIMOS.has(n)) primos++;
      if (LOTINHA_FIBONACCI.has(n)) fibonacci++;
      soma += n;
    }
    return {
      total: activeNums.length,
      pares,
      impares: activeNums.length - pares,
      moldura,
      miolo: activeNums.length - moldura,
      primos,
      fibonacci,
      soma,
    };
  }, [activeNums]);

  const activeNumSet = useMemo(() => new Set(activeNums), [activeNums]);
  const latestDrawSet = useMemo(
    () => (activeDraws.length > 0 ? new Set(activeDraws[0].dezenas) : new Set<number>()),
    [activeDraws]
  );

  const activeCriterionMeta =
    criterion === 'manual'
      ? null
      : AUTO_CRITERIA.find((m) => m.id === criterion) ?? AUTO_CRITERIA[0];

  const poolDisplayLabel =
    criterion === 'manual'
      ? `${manualSourceLabel} (${activeNums.length} nº)`
      : `${activeCriterionMeta!.shortLabel} (${activeNums.length} nº)`;

  const currentOverlayId = useMemo(
    () => `lf-custom-pool:${activeNums.join(',')}`,
    [activeNums]
  );
  const isPlotted = plottedOverlayId === currentOverlayId;
  const officialCost = CAIXA_LOTOFACIL_PRICES[activeNums.length] ?? 3;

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

  function handleSelectCriterion(next: Exclude<PoolCriterion, 'manual'>) {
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

  function handleApplyPasted() {
    const parsed = parsePastedPool(pasteText);
    if (parsed.length < MIN_POOL_SIZE) {
      onNotify(
        `Informe ao menos ${MIN_POOL_SIZE} dezenas válidas entre 01 e 25 (encontradas: ${parsed.length}).`,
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
    onNotify(`${trimmed.length} dezenas carregadas para análise.`, 'success');
  }

  function handleTogglePlot() {
    if (isPlotted) {
      onClearPlot();
      return;
    }
    if (activeNums.length === 0) return;
    const gridTitle =
      criterion === 'manual'
        ? manualSourceLabel
        : `Grupo ${activeCriterionMeta!.shortLabel.toLowerCase()}`;
    onPlotOnGrid(currentOverlayId, activeNums, gridTitle, activeCriterionMeta?.isCold ?? false);
  }

  function handleSaveAllCriteria() {
    const list: {
      titulo: string;
      nums: number[];
      stake: number;
      origin: LotofacilGameOrigin;
      nota?: string;
    }[] = [];

    for (const meta of AUTO_CRITERIA) {
      const pool = autoPools[meta.id];
      if (pool && pool.nums.length >= 15 && pool.nums.length <= 20) {
        list.push({
          titulo: `Análise ${meta.label} (${pool.nums.length} nº)`,
          nums: pool.nums,
          stake: CAIXA_LOTOFACIL_PRICES[pool.nums.length] ?? 3,
          origin: 'manual',
          nota: `Critério ${meta.label} (${pool.nums.length} dezenas) do Analisador`,
        });
      }
    }

    if (list.length === 0) {
      onNotify(
        'Grupos de 21–22 dezenas devem ser desdobrados em bilhetes de 15 dezenas pelo Volante Oficial.',
        'info'
      );
      return;
    }
    onSaveManyGames(list);
  }

  const histogramRows = useMemo(() => {
    if (activeEval.drawCount === 0) return [];
    const rows: { hits: number; count: number; pct: number }[] = [];
    let peak = 0;
    for (let h = activeEval.maxHits; h >= activeEval.minHits; h--) {
      const c = activeEval.hitCounts[h];
      if (c > peak) peak = c;
      rows.push({ hits: h, count: c, pct: (c / activeEval.drawCount) * 100 });
    }
    return rows.map((r) => ({ ...r, relWidth: peak > 0 ? (r.count / peak) * 100 : 0 }));
  }, [activeEval]);

  const deltaFromRandom = activeEval.avgHits - activeEval.expectedRandom;

  return (
    <section
      aria-labelledby="lf-analisador-total-dezenas-heading"
      className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2
            id="lf-analisador-total-dezenas-heading"
            className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
          >
            Analisador por total de dezenas
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Escolha quantas dezenas deseja cercar (15 a 22) e veja quantas vezes premiaria (11 a 15 acertos) nos{' '}
            <strong className="text-[#141923] dark:text-slate-100">
              {analysis.drawCount.toLocaleString('pt-BR')}
            </strong>{' '}
            concursos.
          </p>
        </div>
        <span className="text-xs text-slate-400 tabular-nums">
          Janela: {windowSize === 'all' ? 'todos os concursos' : `${windowSize} concursos`}
        </span>
      </div>

      {/* Size & criterion controls */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
              Total de dezenas
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_SIZES.map((sz) => {
                const active = poolSize === sz && activeNums.length === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => applyPoolSize(sz)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold tabular-nums border transition-colors ${
                      active
                        ? 'bg-[#7E22CE] text-white border-[#7E22CE]'
                        : 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                    }`}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="shrink-0">
            <label
              htmlFor="lf-pool-size-input"
              className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5"
            >
              Quantidade ({MIN_POOL_SIZE}–{MAX_POOL_SIZE})
            </label>
            <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
              <button
                type="button"
                onClick={() => applyPoolSize(poolSize - 1)}
                disabled={poolSize <= MIN_POOL_SIZE}
                aria-label="Diminuir"
                className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <input
                id="lf-pool-size-input"
                type="number"
                inputMode="numeric"
                min={MIN_POOL_SIZE}
                max={MAX_POOL_SIZE}
                value={sizeInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setSizeInput(raw);
                  const parsed = Number.parseInt(raw, 10);
                  if (Number.isFinite(parsed) && parsed >= MIN_POOL_SIZE && parsed <= MAX_POOL_SIZE) {
                    setPoolSize(parsed);
                    if (criterion === 'manual' && manualNums.length > parsed) {
                      setManualNums(manualNums.slice(0, parsed));
                    }
                  }
                }}
                onBlur={() => applyPoolSize(Number.parseInt(sizeInput, 10))}
                className="w-14 py-1 text-center text-sm font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => applyPoolSize(poolSize + 1)}
                disabled={poolSize >= MAX_POOL_SIZE}
                aria-label="Aumentar"
                className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Critério das {activeNums.length} dezenas
            </span>
            {activeNums.length <= 20 && (
              <button
                type="button"
                onClick={handleSaveAllCriteria}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Salvar todos os critérios
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {AUTO_CRITERIA.map((meta) => {
              const Icon = meta.icon;
              const active = criterion === meta.id;
              return (
                <button
                  key={meta.id}
                  type="button"
                  onClick={() => handleSelectCriterion(meta.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? meta.isCold
                        ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                        : 'bg-[#141923] dark:bg-[#7E22CE] text-white border-[#141923] dark:border-[#7E22CE]'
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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                criterion === 'manual' || showEditor
                  ? 'bg-purple-50 dark:bg-purple-950/40 text-[#7E22CE] dark:text-purple-300 border-purple-300 dark:border-purple-700'
                  : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/80'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              {criterion === 'manual' ? `${manualSourceLabel} (${activeNums.length})` : 'Editar / colar'}
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible 5x5 manual picker */}
      {showEditor && (
        <div className="border-t border-b border-slate-200 dark:border-slate-800 py-4 space-y-3 bg-slate-50/60 dark:bg-slate-800/50 -mx-4 px-4 sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-700 dark:text-slate-200 tabular-nums">
              <strong className="text-[#141923] dark:text-slate-100">{manualNums.length}</strong> de{' '}
              <strong className="text-[#141923] dark:text-slate-100">{poolSize}</strong> dezenas selecionadas
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCriterion('manual');
                  setManualSourceLabel('Seleção manual');
                  setManualNums([]);
                }}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-md"
              >
                Limpar
              </button>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                aria-label="Fechar editor"
                className="p-1 text-slate-400 hover:text-[#141923] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-1.5 max-w-[320px]">
            {Array.from({ length: LOTINHA_TOTAL_NUMBERS }, (_, idx) => {
              const n = idx + 1;
              const selected = activeNumSet.has(n);
              const inLatest = latestDrawSet.has(n);
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => handleToggleManualNumber(n)}
                  aria-pressed={selected}
                  className={`py-2 rounded-md text-xs font-mono font-bold tabular-nums border transition-colors ${
                    selected
                      ? inLatest
                        ? 'bg-[#15803D] text-white border-[#166534]'
                        : 'bg-[#7E22CE] text-white border-[#6B21A8]'
                      : inLatest
                        ? 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 border-[#86EFAC] dark:border-emerald-700/70'
                        : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {formatLotinhaNum(n)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <input
              type="text"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Ou cole dezenas de 01 a 25 separadas por espaço/vírgula..."
              className="flex-1 px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-[#7E22CE]"
            />
            <button
              type="button"
              onClick={handleApplyPasted}
              disabled={!pasteText.trim()}
              className="px-3.5 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
            >
              Aplicar coladas
            </button>
          </div>
        </div>
      )}

      {activeNums.length < MIN_POOL_SIZE ? (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/80">
          Selecione ao menos {MIN_POOL_SIZE} dezenas ou escolha um critério automático acima para ver a análise.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Média de acertos</p>
              <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
                {formatPtDec(activeEval.avgHits, 2)}
                <span className="text-xs font-normal text-slate-400"> / 15</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Acaso: {formatPtDec(activeEval.expectedRandom, 1)}{' '}
                <span
                  className={
                    deltaFromRandom >= 0.05
                      ? 'text-[#15803D] dark:text-emerald-400 font-semibold'
                      : deltaFromRandom <= -0.05
                        ? 'text-[#1D4ED8] dark:text-blue-400 font-semibold'
                        : 'text-slate-400'
                  }
                >
                  ({deltaFromRandom >= 0 ? '+' : ''}
                  {formatPtDec(deltaFromRandom, 2)})
                </span>
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Melhor / Menor</p>
              <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
                <span className={activeEval.maxHits >= 11 ? 'text-[#15803D] dark:text-emerald-400' : ''}>
                  {activeEval.maxHits}
                </span>
                <span className="text-slate-300 mx-1">/</span>
                <span>{activeEval.minHits}</span>
                <span className="text-xs font-normal text-slate-400"> pts</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                {activeEval.bestConcurso !== null
                  ? `Conc. ${activeEval.bestConcurso} · ${activeEval.worstConcurso}`
                  : '—'}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Concursos premiados (11+)
              </p>
              <p
                className={`mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
                  activeEval.hits11Plus > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {activeEval.hits11Plus.toLocaleString('pt-BR')}
                <span className="ml-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  ({formatPct(activeEval.hits11Plus, activeEval.drawCount)})
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                14+: {activeEval.hits14Plus}× · 15: {activeEval.hits15}×
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                No último concurso
              </p>
              <p
                className={`mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
                  activeEval.latestHits !== null && activeEval.latestHits >= 11
                    ? 'text-[#15803D] dark:text-emerald-400'
                    : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {activeEval.latestHits !== null ? `${activeEval.latestHits}` : '—'}
                <span className="text-xs font-normal text-slate-400"> / 15</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {activeNums.length <= 20
                  ? `Aposta Caixa: R$ ${officialCost.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                  : 'Use Desdobramento no Volante'}
              </p>
            </div>
          </div>

          {/* Action bar */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleTogglePlot}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                isPlotted
                  ? 'bg-[#141923] text-white hover:bg-slate-800'
                  : 'bg-[#7E22CE] text-white hover:bg-[#6B21A8]'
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
              onClick={() =>
                onCopyText(
                  formatLotinhaGameList(activeNums),
                  `${activeNums.length} dezenas (${poolDisplayLabel})`
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copiar {activeNums.length} nº
            </button>

            {activeNums.length <= 20 && (
              <button
                type="button"
                onClick={() => {
                  const gameTitle =
                    criterion === 'manual'
                      ? `${manualSourceLabel} (${activeNums.length} nº)`
                      : `Análise ${activeCriterionMeta?.label ?? 'Grupo'} (${activeNums.length} nº)`;
                  onSaveGame(
                    gameTitle,
                    activeNums,
                    officialCost,
                    'manual',
                    `Analisador por total de dezenas (${poolDisplayLabel})`
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Salvar jogo ({activeNums.length} nº)
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onSendToVolante(
                  activeNums,
                  poolDisplayLabel,
                  activeNums.length > 15
                )
              }
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-[#7E22CE] rounded-lg transition-colors whitespace-nowrap"
            >
              {activeNums.length > 15 ? 'Abrir no Volante / Desdobramento' : 'Abrir no Volante Oficial'}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setShowNumbersList((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white ml-auto"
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
              <div className="flex flex-wrap gap-1.5">
                {activeNums.map((n) => {
                  const inLatest = latestDrawSet.has(n);
                  return (
                    <span
                      key={n}
                      className={`px-2.5 py-1 rounded-[4px] text-xs font-mono font-semibold tabular-nums border ${
                        inLatest
                          ? 'bg-[#15803D] text-white border-[#166534]'
                          : activeCriterionMeta?.isCold
                            ? 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-400 border-[#BFDBFE] dark:border-blue-800/70'
                            : 'bg-purple-50 dark:bg-purple-950/40 text-[#6B21A8] dark:text-purple-200 border-purple-200 dark:border-purple-800/70'
                      }`}
                    >
                      {formatLotinhaNum(n)}
                    </span>
                  );
                })}
              </div>
              {activeDraws.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Em verde: <strong className="text-[#15803D] dark:text-emerald-400">{activeEval.latestHits ?? 0}</strong>{' '}
                  dezena(s) que saíram no último concurso ({activeDraws[0].concurso}).
                </p>
              )}
            </div>
          )}

          {/* Histogram + Balance */}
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
                  const isPrizeZone = row.hits >= 11;
                  return (
                    <div
                      key={row.hits}
                      className="grid grid-cols-[52px_1fr_84px] items-center gap-2 text-[11px] font-mono tabular-nums"
                    >
                      <span
                        className={`text-right font-semibold ${
                          isPrizeZone ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {row.hits} pts
                      </span>
                      <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-[3px] overflow-hidden relative flex items-center">
                        {row.count > 0 && (
                          <div
                            className={`h-full rounded-[3px] transition-all ${
                              isPrizeZone
                                ? 'bg-[#15803D]'
                                : activeCriterionMeta?.isCold
                                  ? 'bg-[#1D4ED8]/80'
                                  : 'bg-[#7E22CE]/80'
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
                  Equilíbrio do grupo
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
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Moldura / Miolo</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.moldura} / {balance.miolo}
                  </p>
                </div>

                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Primos / Fibonacci</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.primos} / {balance.fibonacci}
                  </p>
                </div>

                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Soma total</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.soma}
                  </p>
                </div>
              </div>

              {/* Quick comparison across all criteria */}
              <div className="pt-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                  Comparativo ({poolSize} nº)
                </h4>
                <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 font-sans text-slate-400">
                      <th className="py-1 text-left font-medium">Critério</th>
                      <th className="py-1 text-right font-medium">Média</th>
                      <th className="py-1 text-right font-medium">11+</th>
                      <th className="py-1 text-right font-medium">14+</th>
                      <th className="py-1 text-right font-medium">15</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {AUTO_CRITERIA.map((meta) => {
                      const ev = autoPools[meta.id].eval;
                      const sel = criterion === meta.id;
                      return (
                        <tr
                          key={meta.id}
                          onClick={() => handleSelectCriterion(meta.id)}
                          className={`cursor-pointer ${
                            sel
                              ? 'bg-purple-50/70 dark:bg-purple-950/30 font-semibold text-[#141923] dark:text-slate-100'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <td className="py-1.5 font-sans text-left">{meta.shortLabel}</td>
                          <td className="py-1.5 text-right">{formatPtDec(ev.avgHits, 2)}</td>
                          <td className="py-1.5 text-right text-[#15803D] dark:text-emerald-400">
                            {ev.hits11Plus}
                          </td>
                          <td className="py-1.5 text-right">{ev.hits14Plus}</td>
                          <td className="py-1.5 text-right font-bold">{ev.hits15}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
