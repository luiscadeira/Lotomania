import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  Flame,
  Layers,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Snowflake,
  Target,
  Clock,
  X,
} from 'lucide-react';
import type {
  FechamentoPresetId,
  FechamentoResult,
  SavedGame,
  SavedGameOrigin,
  VolanteLoadMeta,
} from '../types/lotomania';
import type { AnalysisWindow, HistoricalDraw, PeriodAnalysis } from '../utils/analyzer';
import {
  BET_SIZE,
  DRAW_SIZE,
  FECHAMENTO_PRESETS,
  TOTAL_NUMBERS,
  formatGameList,
  formatNum,
  getQuadrantePadrao,
  isMoldura,
  isPrimo,
} from '../utils/lotomania';

type PoolCriterion =
  | 'quentes'
  | 'equilibradas'
  | 'atrasadas'
  | 'frias'
  | 'zero'
  | 'manual';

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
  { id: 'zero', label: 'Alvo 0 pts', shortLabel: 'Alvo 0 pts', isCold: true, icon: Target },
];

const QUICK_SIZES = [50, 55, 60, 65, 70, 75, 80] as const;
const MIN_POOL_SIZE = 10;
const MAX_POOL_SIZE = 95;

interface PoolEvalResult {
  drawCount: number;
  avgHits: number;
  expectedRandom: number;
  minHits: number;
  maxHits: number;
  bestConcurso: number | null;
  worstConcurso: number | null;
  latestHits: number | null;
  hitCounts: number[]; // length 21 (0..20)
  hits0: number;
  hits15Plus: number;
  hits16Plus: number;
  hits17Plus: number;
  hits18Plus: number;
  hits19Plus: number;
  hits20: number;
}

interface PoolBalanceResult {
  total: number;
  pares: number;
  impares: number;
  baixas: number;
  altas: number;
  moldura: number;
  miolo: number;
  primos: number;
  soma: number;
  quadrantes: [number, number, number, number];
}

function clampPoolSize(n: number): number {
  if (!Number.isFinite(n)) return 55;
  return Math.max(MIN_POOL_SIZE, Math.min(MAX_POOL_SIZE, Math.round(n)));
}

function buildAutoPool(
  size: number,
  criterion: Exclude<PoolCriterion, 'manual'>,
  analysis: PeriodAnalysis,
  fixed: Set<number>,
  excluded: Set<number>
): number[] {
  const target = clampPoolSize(size);
  const chosen = new Set<number>();

  // 1. Apply fixed locks first (unless excluded)
  const fixedSorted = Array.from(fixed)
    .filter((n) => n >= 0 && n < TOTAL_NUMBERS && !excluded.has(n))
    .sort((a, b) => a - b);
  for (const n of fixedSorted) {
    if (chosen.size >= target) break;
    chosen.add(n);
  }

  const pickFromOrder = (order: number[], allowExcluded: boolean) => {
    for (const n of order) {
      if (chosen.size >= target) break;
      if (chosen.has(n)) continue;
      if (!allowExcluded && excluded.has(n)) continue;
      chosen.add(n);
    }
  };

  if (criterion === 'equilibradas') {
    // Round-robin across the 4 standard 5×5 quadrants using frequency order,
    // balancing par/ímpar gently inside each quadrant.
    const qBuckets: [number[], number[], number[], number[]] = [[], [], [], []];
    const qCounts = [0, 0, 0, 0];
    chosen.forEach((n) => {
      qCounts[getQuadrantePadrao(n)]++;
    });

    for (const stat of analysis.hottest) {
      if (chosen.has(stat.num) || excluded.has(stat.num)) continue;
      qBuckets[getQuadrantePadrao(stat.num)].push(stat.num);
    }

    let paresCount = 0;
    chosen.forEach((n) => {
      if (n % 2 === 0) paresCount++;
    });

    const targetEven = Math.round(target / 2);
    let guard = 0;
    while (chosen.size < target && guard < 400) {
      guard++;
      // Pick the quadrant with fewest chosen numbers that still has candidates
      let bestQ = -1;
      let minCount = Infinity;
      for (let q = 0; q < 4; q++) {
        if (qBuckets[q].length > 0 && qCounts[q] < minCount) {
          minCount = qCounts[q];
          bestQ = q;
        }
      }
      if (bestQ === -1) break;

      const wantEven = paresCount < targetEven;
      const bucket = qBuckets[bestQ];
      // Look within the top 4 frequency candidates in that quadrant to balance parity
      let pickIdx = 0;
      const scanLimit = Math.min(4, bucket.length);
      for (let i = 0; i < scanLimit; i++) {
        const isEven = bucket[i] % 2 === 0;
        if (isEven === wantEven) {
          pickIdx = i;
          break;
        }
      }
      const [picked] = bucket.splice(pickIdx, 1);
      chosen.add(picked);
      qCounts[bestQ]++;
      if (picked % 2 === 0) paresCount++;
    }

    // Fallback if excluded numbers blocked reaching `target`
    if (chosen.size < target) {
      pickFromOrder(
        analysis.hottest.map((s) => s.num),
        true
      );
    }
  } else {
    const ranked =
      criterion === 'quentes'
        ? analysis.hottest
        : criterion === 'atrasadas'
          ? analysis.mostOverdue
          : criterion === 'frias'
            ? analysis.coldest
            : analysis.bestForZero;
    const order = ranked.map((s) => s.num);
    pickFromOrder(order, false);
    if (chosen.size < target) {
      pickFromOrder(order, true);
    }
  }

  return Array.from(chosen).sort((a, b) => a - b);
}

function evaluatePoolOnDraws(nums: number[], draws: HistoricalDraw[]): PoolEvalResult {
  const hitCounts = new Array<number>(DRAW_SIZE + 1).fill(0);
  const expectedRandom = (nums.length * DRAW_SIZE) / TOTAL_NUMBERS;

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
      hits0: 0,
      hits15Plus: 0,
      hits16Plus: 0,
      hits17Plus: 0,
      hits18Plus: 0,
      hits19Plus: 0,
      hits20: 0,
    };
  }

  const inPool = new Uint8Array(TOTAL_NUMBERS);
  for (let i = 0; i < nums.length; i++) {
    inPool[nums[i]] = 1;
  }

  let totalHits = 0;
  let minHits = DRAW_SIZE;
  let maxHits = 0;
  let bestConcurso: number | null = null;
  let worstConcurso: number | null = null;
  let latestHits: number | null = null;

  for (let d = 0; d < draws.length; d++) {
    const draw = draws[d];
    const dez = draw.dezenas;
    let hits = 0;
    for (let k = 0; k < dez.length; k++) {
      hits += inPool[dez[k]];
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

  const hits20 = hitCounts[20];
  const hits19Plus = hits20 + hitCounts[19];
  const hits18Plus = hits19Plus + hitCounts[18];
  const hits17Plus = hits18Plus + hitCounts[17];
  const hits16Plus = hits17Plus + hitCounts[16];
  const hits15Plus = hits16Plus + hitCounts[15];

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
    hits0: hitCounts[0],
    hits15Plus,
    hits16Plus,
    hits17Plus,
    hits18Plus,
    hits19Plus,
    hits20,
  };
}

function computePoolBalance(nums: number[]): PoolBalanceResult {
  let pares = 0;
  let baixas = 0;
  let moldura = 0;
  let primos = 0;
  let soma = 0;
  const quadrantes: [number, number, number, number] = [0, 0, 0, 0];

  for (let i = 0; i < nums.length; i++) {
    const n = nums[i];
    if (n % 2 === 0) pares++;
    if (n < 50) baixas++;
    if (isMoldura(n)) moldura++;
    if (isPrimo(n)) primos++;
    soma += n;
    quadrantes[getQuadrantePadrao(n)]++;
  }

  const total = nums.length;
  return {
    total,
    pares,
    impares: total - pares,
    baixas,
    altas: total - baixas,
    moldura,
    miolo: total - moldura,
    primos,
    soma,
    quadrantes,
  };
}

function parsePastedPool(raw: string): number[] {
  const matches = raw.match(/\d{1,3}/g);
  if (!matches) return [];
  const seen = new Set<number>();
  for (const token of matches) {
    const val = Number.parseInt(token, 10);
    if (val >= 0 && val <= 99) {
      seen.add(val);
    }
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

function countAtLeast(hitCounts: number[], minHit: number): number {
  let sum = 0;
  for (let h = Math.max(0, minHit); h <= DRAW_SIZE; h++) {
    sum += hitCounts[h];
  }
  return sum;
}

interface CustomPoolAnalyzerSectionProps {
  analysis: PeriodAnalysis;
  activeDraws: HistoricalDraw[];
  windowSize: AnalysisWindow;
  volanteSelected: Set<number>;
  volanteFixed: Set<number>;
  volanteExcluded: Set<number>;
  fechamento: FechamentoResult | null;
  savedGames: SavedGame[];
  plottedOverlayId: string | null;
  onPlotOnGrid: (id: string, nums: number[], label: string, isCold?: boolean) => void;
  onClearPlot: () => void;
  onLoadInVolante: (nums: number[], label: string, meta?: VolanteLoadMeta) => void;
  onSendToFechamento: (nums: number[], presetId: FechamentoPresetId) => void;
  onCopyText: (text: string, label?: string) => void;
  onSaveGame: (titulo: string, nums: number[], origem: SavedGameOrigin, nota?: string) => void;
  onSaveManyGames: (
    games: { titulo: string; nums: number[]; origem: SavedGameOrigin; nota?: string }[]
  ) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
}

export function CustomPoolAnalyzerSection({
  analysis,
  activeDraws,
  windowSize,
  volanteSelected,
  volanteFixed,
  volanteExcluded,
  fechamento,
  savedGames,
  plottedOverlayId,
  onPlotOnGrid,
  onClearPlot,
  onLoadInVolante,
  onSendToFechamento,
  onCopyText,
  onSaveGame,
  onSaveManyGames,
  onNotify,
}: CustomPoolAnalyzerSectionProps) {
  const [poolSize, setPoolSize] = useState<number>(55);
  const [sizeInput, setSizeInput] = useState<string>('55');
  const [criterion, setCriterion] = useState<PoolCriterion>('quentes');
  const [lastAutoCriterion, setLastAutoCriterion] =
    useState<Exclude<PoolCriterion, 'manual'>>('quentes');
  const [manualNums, setManualNums] = useState<number[]>([]);
  const [manualSourceLabel, setManualSourceLabel] = useState<string>('Seleção manual');
  const [useLocks, setUseLocks] = useState<boolean>(false);
  const [showNumbersList, setShowNumbersList] = useState<boolean>(false);
  const [showEditor, setShowEditor] = useState<boolean>(false);
  const [pasteText, setPasteText] = useState<string>('');

  const hasLocks = volanteFixed.size > 0 || volanteExcluded.size > 0;
  const effectiveFixed = useMemo(
    () => (useLocks ? volanteFixed : new Set<number>()),
    [useLocks, volanteFixed]
  );
  const effectiveExcluded = useMemo(
    () => (useLocks ? volanteExcluded : new Set<number>()),
    [useLocks, volanteExcluded]
  );

  // Build all 5 automatic criterion pools for the chosen poolSize (fast <1ms)
  const autoPools = useMemo(() => {
    const result = {} as Record<
      Exclude<PoolCriterion, 'manual'>,
      { nums: number[]; eval: PoolEvalResult }
    >;
    for (const meta of AUTO_CRITERIA) {
      const nums = buildAutoPool(
        poolSize,
        meta.id,
        analysis,
        effectiveFixed,
        effectiveExcluded
      );
      result[meta.id] = {
        nums,
        eval: evaluatePoolOnDraws(nums, activeDraws),
      };
    }
    return result;
  }, [poolSize, analysis, activeDraws, effectiveFixed, effectiveExcluded]);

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

  const balance = useMemo(() => computePoolBalance(activeNums), [activeNums]);

  const activeNumSet = useMemo(() => new Set(activeNums), [activeNums]);

  const latestDrawSet = useMemo(() => {
    if (activeDraws.length === 0) return new Set<number>();
    return new Set(activeDraws[0].dezenas);
  }, [activeDraws]);

  const matchingPresets = useMemo(
    () => FECHAMENTO_PRESETS.filter((p) => p.dezenasCount === activeNums.length),
    [activeNums.length]
  );

  const closurePresetSizes = useMemo(
    () => new Set(FECHAMENTO_PRESETS.map((p) => p.dezenasCount)),
    []
  );

  const bestClosurePreset = useMemo(() => {
    if (matchingPresets.length === 0) return null;
    return [...matchingPresets].sort((a, b) => a.minAcertosPara15 - b.minAcertosPara15)[0];
  }, [matchingPresets]);

  const activeCriterionMeta =
    criterion === 'manual'
      ? null
      : AUTO_CRITERIA.find((m) => m.id === criterion) ?? AUTO_CRITERIA[0];

  const poolDisplayLabel =
    criterion === 'manual'
      ? `${manualSourceLabel} (${activeNums.length} nº)`
      : `${activeCriterionMeta!.shortLabel} (${activeNums.length} nº)`;

  const currentOverlayId = useMemo(
    () => `custom-pool:${activeNums.join(',')}`,
    [activeNums]
  );
  const isPlotted = plottedOverlayId === currentOverlayId;

  const excludedOverflow =
    useLocks && criterion !== 'manual' && TOTAL_NUMBERS - volanteExcluded.size < poolSize;

  function applyPoolSize(nextRaw: number) {
    const next = clampPoolSize(nextRaw);
    setPoolSize(next);
    setSizeInput(String(next));
    // If user was in manual mode and picks a preset size, adapt by keeping up to `next`
    // or switching cleanly back to last auto criterion if manual length was empty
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

  function handleCompleteManualToTarget() {
    const current = new Set(criterion === 'manual' ? manualNums : activeNums);
    if (current.size >= poolSize) {
      onNotify(`Você já tem ${current.size} dezenas selecionadas.`, 'info');
      return;
    }
    const candidates = buildAutoPool(
      TOTAL_NUMBERS - 5,
      lastAutoCriterion,
      analysis,
      current,
      effectiveExcluded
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
    onNotify(
      `Completado até ${poolSize} dezenas usando critério "${
        AUTO_CRITERIA.find((m) => m.id === lastAutoCriterion)?.shortLabel ?? 'Quentes'
      }".`,
      'success'
    );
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
    onNotify(
      `${trimmed.length} dezenas carregadas para análise${
        parsed.length > MAX_POOL_SIZE ? ` (limitado a ${MAX_POOL_SIZE})` : ''
      }.`,
      'success'
    );
  }

  function handleImportFechamento() {
    if (!fechamento) return;
    const nums = [...fechamento.dezenasEscolhidas].sort((a, b) => a - b);
    setCriterion('manual');
    setManualSourceLabel('Fechamento atual');
    setManualNums(nums);
    setPoolSize(clampPoolSize(nums.length));
    setSizeInput(String(clampPoolSize(nums.length)));
    onNotify(`${nums.length} dezenas do fechamento carregadas na análise.`, 'success');
  }

  function handleImportVolante() {
    if (volanteSelected.size < MIN_POOL_SIZE) {
      onNotify(
        `Marque ao menos ${MIN_POOL_SIZE} dezenas no volante para analisar aqui.`,
        'warning'
      );
      return;
    }
    const rawNums = Array.from(volanteSelected).sort((a, b) => a - b);
    const clampedLen = clampPoolSize(rawNums.length);
    const nums = rawNums.slice(0, clampedLen);
    setCriterion('manual');
    setManualSourceLabel('Volante atual');
    setManualNums(nums);
    setPoolSize(clampedLen);
    setSizeInput(String(clampedLen));
    onNotify(
      rawNums.length > MAX_POOL_SIZE
        ? `Volante tinha ${rawNums.length} dezenas; carregadas as primeiras ${nums.length} (limite da análise).`
        : `${nums.length} dezenas do volante carregadas na análise.`,
      rawNums.length > MAX_POOL_SIZE ? 'warning' : 'success'
    );
  }

  function handleInvertToComplement() {
    const compSize = TOTAL_NUMBERS - activeNums.length;
    if (compSize < MIN_POOL_SIZE || compSize > MAX_POOL_SIZE) return;
    const comp: number[] = [];
    for (let n = 0; n < TOTAL_NUMBERS; n++) {
      if (!activeNumSet.has(n)) comp.push(n);
    }
    setCriterion('manual');
    setManualSourceLabel('Complemento');
    setManualNums(comp);
    setPoolSize(comp.length);
    setSizeInput(String(comp.length));
    onNotify(`Invertido para as ${comp.length} dezenas complementares.`, 'info');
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
    onPlotOnGrid(
      currentOverlayId,
      activeNums,
      gridTitle,
      activeCriterionMeta?.isCold ?? false
    );
  }

  function handleSaveAllCriteria() {
    const list: { titulo: string; nums: number[]; origem: SavedGameOrigin; nota?: string }[] = [];

    for (const meta of AUTO_CRITERIA) {
      const pool = autoPools[meta.id];
      if (pool && pool.nums.length > 0) {
        list.push({
          titulo: `Análise ${meta.label} (${pool.nums.length} dezenas)`,
          nums: pool.nums,
          origem: 'manual',
          nota: `Critério ${meta.label} (${pool.nums.length} dezenas) do Analisador`,
        });
      }
    }

    if (criterion === 'manual' && manualNums.length > 0) {
      const manualSig = manualNums.join(',');
      const alreadyIncluded = list.some((g) => g.nums.join(',') === manualSig);
      if (!alreadyIncluded) {
        list.push({
          titulo: `${manualSourceLabel} (${manualNums.length} dezenas)`,
          nums: manualNums,
          origem: 'manual',
          nota: `Seleção manual (${manualNums.length} dezenas) do Analisador`,
        });
      }
    }

    if (list.length === 0) return;
    onSaveManyGames(list);
  }

  // Histogram rows: from maxHits down to minHits (plus 0 if 0 happened)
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
  const complementSize = TOTAL_NUMBERS - activeNums.length;
  const canComplement = complementSize >= MIN_POOL_SIZE && complementSize <= MAX_POOL_SIZE;

  const expectedMoldura = Math.round(activeNums.length * 0.36);
  const expectedPrimos = Math.round(activeNums.length * 0.25);
  const expectedSoma = Math.round(activeNums.length * 49.5);
  const expectedQuad = activeNums.length / 4;

  const bestClosureCount = bestClosurePreset
    ? countAtLeast(activeEval.hitCounts, bestClosurePreset.minAcertosPara15)
    : 0;

  return (
    <section
      aria-labelledby="analisador-total-dezenas-heading"
      className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2
            id="analisador-total-dezenas-heading"
            className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
          >
            Analisador por total de dezenas
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Escolha quantas dezenas deseja cercar (ex.: 55, 65, 70) e veja o desempenho nos últimos{' '}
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

      {/* Controls: Pool size selector + Stepper */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
              Total de dezenas
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_SIZES.map((sz) => {
                const active = poolSize === sz && activeNums.length === sz;
                const hasClosure = closurePresetSizes.has(sz);
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => applyPoolSize(sz)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold tabular-nums border transition-colors ${
                      active
                        ? 'bg-[#EA6A00] text-white border-[#EA6A00]'
                        : 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                    }`}
                    title={
                      hasClosure
                        ? `${sz} dezenas (possui fechamento com garantia de 15+ acertos)`
                        : sz === 50
                          ? '50 dezenas (aposta simples do volante)'
                          : `${sz} dezenas`
                    }
                  >
                    {sz}
                    {hasClosure && (
                      <span
                        className={`ml-1 text-[9px] font-sans font-medium ${
                          active ? 'text-orange-100' : 'text-[#15803D] dark:text-emerald-400'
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
              htmlFor="pool-size-input"
              className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5"
            >
              Outra quantidade ({MIN_POOL_SIZE}–{MAX_POOL_SIZE})
            </label>
            <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
              <button
                type="button"
                onClick={() => applyPoolSize(poolSize - 1)}
                disabled={poolSize <= MIN_POOL_SIZE}
                aria-label="Diminuir total de dezenas"
                className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 transition-colors"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <input
                id="pool-size-input"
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
                  const clamped = clampPoolSize(parsed);
                  applyPoolSize(clamped);
                }}
                className="w-14 py-1 text-center text-sm font-mono font-bold tabular-nums text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none focus:bg-orange-50/40 dark:focus:bg-orange-950/30"
              />
              <button
                type="button"
                onClick={() => applyPoolSize(poolSize + 1)}
                disabled={poolSize >= MAX_POOL_SIZE}
                aria-label="Aumentar total de dezenas"
                className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          <span className="text-[#15803D] dark:text-emerald-400 font-bold">•</span> Tamanhos com fechamento matemático de garantia mínima de 15 acertos (55, 60, 65, 70 e 75).
        </p>

        {/* Criterion bar */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Critério das {activeNums.length} dezenas
              </span>
              <button
                type="button"
                onClick={handleSaveAllCriteria}
                title={`Salvar todos os ${AUTO_CRITERIA.length} critérios (${poolSize} dezenas cada) em Meus Jogos`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md transition-colors shadow-2xs whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Salvar todos os critérios
              </button>
            </div>
            {hasLocks && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useLocks}
                  onChange={(e) => setUseLocks(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-[#EA6A00] dark:text-orange-400 focus:ring-[#EA6A00]"
                />
                <span>
                  Usar travas do volante ({volanteFixed.size} fixas · {volanteExcluded.size} excl.)
                </span>
              </label>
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
                        : 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] border-[#141923] dark:border-slate-100'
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
                  ? 'bg-[#FFF4EB] dark:bg-orange-950/35 text-[#B04A00] dark:text-orange-300 border-[#FDBA74]'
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
              title={`Salvar todos os ${AUTO_CRITERIA.length} critérios de ${poolSize} dezenas em Meus Jogos`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 transition-colors whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Salvar todos
            </button>
          </div>

          {/* Quick source imports */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            {fechamento && (
              <button
                type="button"
                onClick={handleImportFechamento}
                className="hover:text-[#EA6A00] underline underline-offset-2 transition-colors"
              >
                Carregar fechamento atual ({fechamento.dezenasEscolhidas.length} nº)
              </button>
            )}
            {volanteSelected.size >= MIN_POOL_SIZE && (
              <button
                type="button"
                onClick={handleImportVolante}
                className="hover:text-[#EA6A00] underline underline-offset-2 transition-colors"
              >
                Carregar volante ({volanteSelected.size} nº)
              </button>
            )}
            {canComplement && (
              <button
                type="button"
                onClick={handleInvertToComplement}
                className="inline-flex items-center gap-1 hover:text-[#EA6A00] underline underline-offset-2 transition-colors"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Inverter p/ complemento ({complementSize} nº)
              </button>
            )}
          </div>

          {excludedOverflow && (
            <p className="text-[11px] text-[#B45309] dark:text-amber-400">
              Como há {volanteExcluded.size} excluídas no volante, parte delas foi incluída para completar as {poolSize} dezenas.
            </p>
          )}
        </div>
      </div>

      {/* Collapsible interactive manual editor */}
      {showEditor && (
        <div className="border-t border-b border-slate-200 dark:border-slate-800 py-4 space-y-3 bg-slate-50/60 dark:bg-slate-800/50 -mx-4 px-4 sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-700 dark:text-slate-200 tabular-nums">
              <strong className="text-[#141923] dark:text-slate-100">{manualNums.length}</strong> de{' '}
              <strong className="text-[#141923] dark:text-slate-100">{poolSize}</strong> dezenas selecionadas
              {manualNums.length < MIN_POOL_SIZE && (
                <span className="ml-1.5 text-[#B45309] dark:text-amber-400">
                  (mínimo {MIN_POOL_SIZE} para avaliar)
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {manualNums.length < poolSize && (
                <button
                  type="button"
                  onClick={handleCompleteManualToTarget}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-md transition-colors"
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
                className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-colors"
              >
                Limpar
              </button>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                aria-label="Fechar editor de dezenas"
                className="p-1 text-slate-400 hover:text-[#141923] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 10x10 click picker */}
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
                        : 'bg-[#EA6A00] text-white border-[#C95800]'
                      : inLatest
                        ? 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#166534] dark:text-emerald-300 border-[#86EFAC] dark:border-emerald-700/70 hover:bg-[#BBF7D0] dark:hover:bg-emerald-900/60'
                        : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500'
                  }`}
                >
                  {formatNum(n)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-[#EA6A00]" />
              Selecionada
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-[#15803D]" />
              Selecionada + último concurso
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-[#DCFCE7] dark:bg-emerald-900/40 border border-[#86EFAC] dark:border-emerald-700/70" />
              Último concurso
            </span>
          </div>

          {/* Paste numbers */}
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <input
              type="text"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Ou cole dezenas separadas por espaço/vírgula (ex.: 01 04 07 12...)"
              className="flex-1 px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-[#EA6A00]"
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

      {/* Primary KPI Strip: 2-col on mobile, 4-col on desktop */}
      {activeNums.length === 0 ? (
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
                <span className="text-xs font-normal text-slate-400"> / 20</span>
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
                <span className={activeEval.maxHits >= 15 ? 'text-[#15803D] dark:text-emerald-400' : ''}>
                  {activeEval.maxHits}
                </span>
                <span className="text-slate-300 mx-1">/</span>
                <span className={activeEval.minHits === 0 ? 'text-[#15803D] dark:text-emerald-400' : ''}>
                  {activeEval.minHits}
                </span>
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
                Concursos c/ 15+ no grupo
              </p>
              <p
                className={`mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
                  activeEval.hits15Plus > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {activeEval.hits15Plus.toLocaleString('pt-BR')}
                <span className="ml-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  ({formatPct(activeEval.hits15Plus, activeEval.drawCount)})
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {activeEval.hits0 > 0
                  ? `${activeEval.hits0}× zero ponto · `
                  : ''}
                {activeEval.hits20 > 0
                  ? `${activeEval.hits20}× 20/20`
                  : `${activeEval.hits17Plus}× 17+`}
              </p>
            </div>

            <div>
              {bestClosurePreset ? (
                <>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Garantia 15+ (fech. {activeNums.length})
                  </p>
                  <p
                    className={`mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
                      bestClosureCount > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                    }`}
                  >
                    {bestClosureCount.toLocaleString('pt-BR')}
                    <span className="ml-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                      ({formatPct(bestClosureCount, activeEval.drawCount)})
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Com ≥ {bestClosurePreset.minAcertosPara15}/20 nas {activeNums.length}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    18+ / 20 no grupo
                  </p>
                  <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
                    {activeEval.hits18Plus.toLocaleString('pt-BR')}
                    <span className="text-slate-300 mx-1">/</span>
                    <span className={activeEval.hits20 > 0 ? 'text-[#15803D] dark:text-emerald-400' : ''}>
                      {activeEval.hits20.toLocaleString('pt-BR')}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    18+: {formatPct(activeEval.hits18Plus, activeEval.drawCount)} · 19+:{' '}
                    {activeEval.hits19Plus}
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Matching mathematical closures (55, 60, 65, 70, 75) */}
          {matchingPresets.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100">
                <Layers className="h-3.5 w-3.5 text-[#15803D] dark:text-emerald-400" aria-hidden="true" />
                <span>
                  Fechamento matemático disponível para {activeNums.length} dezenas (garantia mín. 15 pts)
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-y border-slate-200 dark:border-slate-800">
                {matchingPresets.map((preset) => {
                  const guaranteedDraws = countAtLeast(
                    activeEval.hitCounts,
                    preset.minAcertosPara15
                  );
                  return (
                    <div
                      key={preset.id}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                        <strong className="text-[#141923] dark:text-slate-100 font-semibold">
                          {preset.shortLabel}
                        </strong>
                        <span aria-hidden="true"> · </span>
                        Garante <strong className="text-[#15803D] dark:text-emerald-400">≥ 15 pts</strong> ao acertar{' '}
                        <span className="font-mono font-semibold text-[#141923] dark:text-slate-100">
                          {preset.minAcertosPara15}/20
                        </span>
                        <span aria-hidden="true"> · </span>
                        Na janela:{' '}
                        <strong
                          className={`font-mono ${
                            guaranteedDraws > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                          }`}
                        >
                          {guaranteedDraws}× ({formatPct(guaranteedDraws, activeEval.drawCount)})
                        </strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSendToFechamento(activeNums, preset.id)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        Fechar em {preset.jogosCount} jogos
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action bar */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleTogglePlot}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                isPlotted
                  ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] hover:bg-slate-800 dark:hover:bg-white'
                  : 'bg-[#EA6A00] text-white hover:bg-[#C95800]'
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
                  formatGameList(activeNums),
                  `${activeNums.length} dezenas (${poolDisplayLabel}) copiadas.`
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copiar {activeNums.length} nº
            </button>

            <button
              type="button"
              onClick={() => {
                const gameTitle =
                  criterion === 'manual'
                    ? `${manualSourceLabel} (${activeNums.length} dezenas)`
                    : `Análise ${activeCriterionMeta?.label ?? 'Grupo'} (${activeNums.length} dezenas)`;
                onSaveGame(gameTitle, activeNums, 'manual', `Criado no Analisador por total de dezenas (${poolDisplayLabel})`);
                onNotify(`Jogo "${gameTitle}" salvo em Meus Jogos.`, 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Salvar jogo ({activeNums.length} nº)
            </button>

            <button
              type="button"
              onClick={handleSaveAllCriteria}
              title={`Salvar todos os ${AUTO_CRITERIA.length} critérios (${poolSize} dezenas cada) em Meus Jogos`}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Salvar todos ({AUTO_CRITERIA.length} critérios)
            </button>

            {activeNums.length === BET_SIZE && (
              <button
                type="button"
                onClick={() => {
                  const gameTitle =
                    criterion === 'manual'
                      ? `${manualSourceLabel} (${activeNums.length} dezenas)`
                      : `Análise ${activeCriterionMeta?.label ?? 'Grupo'} (${activeNums.length} dezenas)`;
                  onLoadInVolante(activeNums, gameTitle, {
                    origemLabel: 'Analisador',
                    saveOrigin: 'manual',
                    nota: `Criado no Analisador por total de dezenas (${poolDisplayLabel})`,
                  });
                }}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 rounded-lg transition-colors"
              >
                Abrir no volante
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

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

          {/* Collapsible compact number matrix */}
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
                          : activeCriterionMeta?.isCold
                            ? 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-400 border-[#BFDBFE] dark:border-blue-800/70'
                            : 'bg-[#FFF4EB] dark:bg-orange-950/35 text-[#9A3412] dark:text-orange-300 border-[#FED7AA] dark:border-orange-800/70'
                      }`}
                      title={
                        inLatest
                          ? `Dezena ${formatNum(n)} — saiu no último concurso`
                          : `Dezena ${formatNum(n)}`
                      }
                    >
                      {formatNum(n)}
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

          {/* Detail row: Histogram + Balance of the N numbers */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
            {/* Hit distribution histogram */}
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
                  const isPrizeZone = row.hits >= 15 || row.hits === 0;
                  const isClosureThreshold =
                    bestClosurePreset !== null &&
                    row.hits === bestClosurePreset.minAcertosPara15;
                  return (
                    <div
                      key={row.hits}
                      className="grid grid-cols-[52px_1fr_82px] sm:grid-cols-[56px_1fr_92px] items-center gap-2 text-[11px] font-mono tabular-nums"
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
                                  : 'bg-[#EA6A00]/80'
                            }`}
                            style={{ width: `${Math.max(2, row.relWidth)}%` }}
                          />
                        )}
                        {isClosureThreshold && (
                          <span className="ml-1.5 text-[9.5px] font-sans font-semibold text-[#15803D] dark:text-emerald-400 whitespace-nowrap pr-1">
                            garante 15+
                          </span>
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

            {/* Balance of the N selected numbers (2-column compact grid on mobile) */}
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
                  <p className="text-[10.5px] text-slate-400 font-mono tabular-nums">
                    Ideal ≈ {Math.round(balance.total / 2)} / {balance.total - Math.round(balance.total / 2)}
                  </p>
                </div>

                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Baixas / Altas</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.baixas} / {balance.altas}
                  </p>
                  <p className="text-[10.5px] text-slate-400">00–49 / 50–99</p>
                </div>

                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Moldura / Miolo</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.moldura} / {balance.miolo}
                  </p>
                  <p className="text-[10.5px] text-slate-400 font-mono tabular-nums">
                    Proporc. ≈ {expectedMoldura} mold.
                  </p>
                </div>

                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Primos</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.primos}
                  </p>
                  <p className="text-[10.5px] text-slate-400 font-mono tabular-nums">
                    Proporc. ≈ {expectedPrimos}
                  </p>
                </div>

                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Soma total</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100 mt-0.5">
                    {balance.soma.toLocaleString('pt-BR')}
                  </p>
                  <p className="text-[10.5px] text-slate-400 font-mono tabular-nums">
                    Ref. ≈ {expectedSoma.toLocaleString('pt-BR')}
                  </p>
                </div>

                <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">No último conc.</p>
                  <p
                    className={`text-sm font-bold font-mono tabular-nums mt-0.5 ${
                      activeEval.latestHits !== null &&
                      (activeEval.latestHits >= 15 || activeEval.latestHits === 0)
                        ? 'text-[#15803D] dark:text-emerald-400'
                        : 'text-[#141923] dark:text-slate-100'
                    }`}
                  >
                    {activeEval.latestHits !== null ? `${activeEval.latestHits} / 20` : '—'}
                  </p>
                  <p className="text-[10.5px] text-slate-400 font-mono tabular-nums">
                    {activeDraws.length > 0 ? `Conc. ${activeDraws[0].concurso}` : 'Sem dados'}
                  </p>
                </div>
              </div>

              {/* 4 quadrants bar */}
              <div className="pt-1">
                <div className="flex items-baseline justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                  <span>Quadrantes 2×2</span>
                  <span className="text-[10.5px] text-slate-400 font-mono tabular-nums">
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
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Comparativo rápido para {poolSize} dezenas
                </h3>
                <button
                  type="button"
                  onClick={handleSaveAllCriteria}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                  Salvar todos
                </button>
              </div>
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
                    <th className="py-2 px-2 text-right font-medium">Máx.</th>
                    <th className="py-2 px-2 text-right font-medium">15+ pts</th>
                    <th className="py-2 px-2 text-right font-medium">18+ pts</th>
                    <th className="py-2 pl-2 text-right font-medium">20/20</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {AUTO_CRITERIA.map((meta) => {
                    const rowEval = autoPools[meta.id].eval;
                    const isSelected = criterion === meta.id;
                    return (
                      <tr
                        key={meta.id}
                        onClick={() => handleSelectCriterion(meta.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#FFF4EB]/70 dark:bg-orange-950/30 font-semibold text-[#141923] dark:text-slate-100'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <td className="py-2 pr-3 font-sans text-left whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isSelected
                                  ? meta.isCold
                                    ? 'bg-[#1D4ED8]'
                                    : 'bg-[#EA6A00]'
                                  : 'bg-slate-300 dark:bg-slate-600'
                              }`}
                            />
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right">
                          {formatPtDec(rowEval.avgHits, 2)}
                        </td>
                        <td className="py-2 px-2 text-right">{rowEval.maxHits}</td>
                        <td
                          className={`py-2 px-2 text-right ${
                            rowEval.hits15Plus > 0 ? 'text-[#15803D] dark:text-emerald-400' : ''
                          }`}
                        >
                          {rowEval.hits15Plus}
                        </td>
                        <td className="py-2 px-2 text-right">{rowEval.hits18Plus}</td>
                        <td
                          className={`py-2 pl-2 text-right ${
                            rowEval.hits20 > 0 ? 'text-[#15803D] dark:text-emerald-400 font-bold' : ''
                          }`}
                        >
                          {rowEval.hits20}
                        </td>
                      </tr>
                    );
                  })}
                  {criterion === 'manual' && (
                    <tr className="bg-[#FFF4EB]/70 dark:bg-orange-950/30 font-semibold text-[#141923] dark:text-slate-100">
                      <td className="py-2 pr-3 font-sans text-left whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#EA6A00]" />
                          {manualSourceLabel} ({activeNums.length} nº)
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right">
                        {formatPtDec(activeEval.avgHits, 2)}
                      </td>
                      <td className="py-2 px-2 text-right">{activeEval.maxHits}</td>
                      <td
                        className={`py-2 px-2 text-right ${
                          activeEval.hits15Plus > 0 ? 'text-[#15803D] dark:text-emerald-400' : ''
                        }`}
                      >
                        {activeEval.hits15Plus}
                      </td>
                      <td className="py-2 px-2 text-right">{activeEval.hits18Plus}</td>
                      <td
                        className={`py-2 pl-2 text-right ${
                          activeEval.hits20 > 0 ? 'text-[#15803D] dark:text-emerald-400 font-bold' : ''
                        }`}
                      >
                        {activeEval.hits20}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            Nota: avaliar dezenas quentes ou frias na mesma janela histórica em que foram ordenadas eleva ou reduz naturalmente a média passada e não garante desempenho futuro. Em sorteios independentes, a média esperada de {activeNums.length} dezenas é {formatPtDec(activeEval.expectedRandom, 1)} acertos por concurso.
          </p>
        </>
      )}
    </section>
  );
}
