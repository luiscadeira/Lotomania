import type {
  Loto85BacktestSummary,
  Loto85Criterion,
  Loto85SavedAnalysis,
} from '../types/lotomania';
import { getAlternativaPrize } from './alternativaSimulator';
import type { HistoricalDraw } from './analyzer';
import { DRAW_SIZE, TOTAL_NUMBERS } from './lotomania';

export const LOTO85_TARGET_TOTAL = 85;
export const LOTO85_ELIMINATED_TOTAL = 15;
export const LOTO85_DEFAULT_RECENT_DRAWS = 5;
export const LOTO85_DEFAULT_RECENT_COUNT = 70;
export const LOTO85_DEFAULT_OVERDUE_COUNT = 15;

export const STORAGE_LOTO85_ANALYSES_KEY = 'lotomania_loto85_analyses_v1';

export interface Loto85Config {
  recentDrawsCount: number;
  recentTargetCount: number;
  overdueTargetCount: number;
  forcedInclude?: number[];
  forcedExclude?: number[];
}

export interface Loto85NumberStat {
  num: number;
  recentFreq: number;
  recentPct: number;
  atraso: number;
  historicalFreq: number;
  appearedInLatest: boolean;
  appearedConcursos: number[];
  criterion: Loto85Criterion;
  selected: boolean;
  manualIncluded: boolean;
  manualExcluded: boolean;
  eliminationReason: string | null;
}

export interface Loto85FreqBucket {
  appearances: number;
  count: number;
  nums: number[];
}

export interface Loto85ConsecutiveRepeat {
  concurso: number;
  anteriorConcurso: number;
  repeatedCount: number;
  repeatedNums: number[];
}

export interface Loto85CoverageRow {
  selectionSize: number;
  label: string;
  oddsText: string;
  exactPct: number;
  isCurrent?: boolean;
}

export const LOTO85_MATHEMATICAL_COVERAGE: Loto85CoverageRow[] = [
  {
    selectionSize: 70,
    label: '70 dezenas',
    oddsText: 'Aproximadamente 1 em 3.311',
    exactPct: 0.0302,
  },
  {
    selectionSize: 80,
    label: '80 dezenas',
    oddsText: 'Aproximadamente 1 em 152',
    exactPct: 0.658,
  },
  {
    selectionSize: 85,
    label: '85 dezenas',
    oddsText: 'Aproximadamente 1 em 38',
    exactPct: 2.617,
    isCurrent: true,
  },
];

export interface Loto85AnalysisResult {
  config: Loto85Config;
  referenceDraw: HistoricalDraw | null;
  totalDrawsAvailable: number;
  recentDrawsUsed: HistoricalDraw[];
  distinctInRecentWindow: number;
  numberStats: Loto85NumberStat[]; // length 100, 00..99
  selected85: number[];
  eliminated15: number[];
  recentOnlyNums: number[];
  overdueOnlyNums: number[];
  bothCriteriaNums: number[];
  topFrequent: Loto85NumberStat[];
  topOverdue: Loto85NumberStat[];
  freqBuckets: Loto85FreqBucket[];
  consecutiveRepeats: Loto85ConsecutiveRepeat[];
  repeatsFromLastDrawIn85: number;
  repeatsFromLastDrawIn15: number;
  avgDelaySelected: number;
  avgDelayEliminated: number;
  avgDelayAll: number;
  latestHitsIn85: number | null;
  latestHitsIn15: number | null;
}

export interface Loto85BacktestStep {
  concurso: number;
  data: string;
  hitsIn85: number;
  hitsIn15: number;
  randomHitsIn85: number;
  altPrize: number;
  selected85: number[];
  eliminated15: number[];
  drawn: number[];
}

export interface Loto85BacktestResult {
  config: Loto85Config;
  summary: Loto85BacktestSummary;
  hitsDistribution: Record<number, number>; // hits 0..20 -> count
  stepsDesc: Loto85BacktestStep[];
  alternativaUnitCost: number;
  alternativaPrizePer20: number;
  totalInvestedAlt: number;
  totalReturnedAlt: number;
}

export function validateLoto85Config(config: Loto85Config): {
  valid: boolean;
  sum: number;
  error: string | null;
} {
  const drawsN = Math.round(config.recentDrawsCount);
  const rec = Math.round(config.recentTargetCount);
  const ovd = Math.round(config.overdueTargetCount);
  const sum = rec + ovd;

  if (!Number.isFinite(drawsN) || drawsN < 1 || drawsN > 30) {
    return {
      valid: false,
      sum,
      error: 'A quantidade de concursos analisados deve estar entre 1 e 30.',
    };
  }
  if (!Number.isFinite(rec) || rec < 50 || rec > 85) {
    return {
      valid: false,
      sum,
      error: 'As dezenas recentes devem ficar entre 50 e 85.',
    };
  }
  if (!Number.isFinite(ovd) || ovd < 0 || ovd > 35) {
    return {
      valid: false,
      sum,
      error: 'As dezenas atrasadas devem ficar entre 0 e 35.',
    };
  }
  if (sum !== LOTO85_TARGET_TOTAL) {
    return {
      valid: false,
      sum,
      error: `A soma de recentes (${rec}) + atrasadas (${ovd}) está em ${sum}. Precisa somar exatamente 85.`,
    };
  }
  return { valid: true, sum, error: null };
}

export function normalizeDrawsDesc(draws: HistoricalDraw[]): HistoricalDraw[] {
  const seen = new Set<number>();
  const valid: HistoricalDraw[] = [];
  for (const d of draws) {
    if (
      d &&
      Number.isInteger(d.concurso) &&
      d.concurso > 0 &&
      !seen.has(d.concurso) &&
      Array.isArray(d.dezenas) &&
      d.dezenas.length === DRAW_SIZE
    ) {
      seen.add(d.concurso);
      valid.push(d);
    }
  }
  valid.sort((a, b) => b.concurso - a.concurso);
  return valid;
}

function select85FromMetrics(
  recentFreq: Int32Array,
  atraso: Int32Array,
  historicalFreq: Int32Array,
  recentTargetCount: number,
  overdueTargetCount: number,
  forcedInclude: number[] = [],
  forcedExclude: number[] = []
): {
  selectedSet: Uint8Array;
  rawRecentSet: Uint8Array;
  rawOverdueSet: Uint8Array;
  forcedInSet: Uint8Array;
  forcedOutSet: Uint8Array;
} {
  const forcedInSet = new Uint8Array(TOTAL_NUMBERS);
  const forcedOutSet = new Uint8Array(TOTAL_NUMBERS);
  let forcedInCount = 0;
  let forcedOutCount = 0;

  for (const n of forcedInclude) {
    if (Number.isInteger(n) && n >= 0 && n < TOTAL_NUMBERS && !forcedInSet[n]) {
      if (forcedInCount < LOTO85_TARGET_TOTAL) {
        forcedInSet[n] = 1;
        forcedInCount++;
      }
    }
  }
  for (const n of forcedExclude) {
    if (
      Number.isInteger(n) &&
      n >= 0 &&
      n < TOTAL_NUMBERS &&
      !forcedInSet[n] &&
      !forcedOutSet[n]
    ) {
      if (forcedOutCount < LOTO85_ELIMINATED_TOTAL) {
        forcedOutSet[n] = 1;
        forcedOutCount++;
      }
    }
  }

  const allIndices = Array.from({ length: TOTAL_NUMBERS }, (_, i) => i).filter(
    (n) => !forcedOutSet[n]
  );

  const recentRanked = [...allIndices].sort(
    (a, b) =>
      recentFreq[b] - recentFreq[a] ||
      atraso[a] - atraso[b] ||
      historicalFreq[b] - historicalFreq[a] ||
      a - b
  );

  const overdueRanked = [...allIndices].sort(
    (a, b) =>
      atraso[b] - atraso[a] ||
      historicalFreq[a] - historicalFreq[b] ||
      a - b
  );

  const rawRecentSet = new Uint8Array(TOTAL_NUMBERS);
  for (let i = 0; i < recentTargetCount && i < recentRanked.length; i++) {
    rawRecentSet[recentRanked[i]] = 1;
  }

  const rawOverdueSet = new Uint8Array(TOTAL_NUMBERS);
  for (let i = 0; i < overdueTargetCount && i < overdueRanked.length; i++) {
    rawOverdueSet[overdueRanked[i]] = 1;
  }

  const selectedSet = new Uint8Array(TOTAL_NUMBERS);
  let selectedCount = 0;

  // 1) Guarantee manually forced inclusions
  for (let i = 0; i < TOTAL_NUMBERS; i++) {
    if (forcedInSet[i]) {
      selectedSet[i] = 1;
      selectedCount++;
    }
  }

  // 2) Add candidates matching both recent & overdue first, then recent, then overdue
  for (let i = 0; i < recentRanked.length && selectedCount < LOTO85_TARGET_TOTAL; i++) {
    const n = recentRanked[i];
    if (!selectedSet[n] && rawRecentSet[n] && rawOverdueSet[n]) {
      selectedSet[n] = 1;
      selectedCount++;
    }
  }
  for (let i = 0; i < recentRanked.length && selectedCount < LOTO85_TARGET_TOTAL; i++) {
    const n = recentRanked[i];
    if (!selectedSet[n] && rawRecentSet[n]) {
      selectedSet[n] = 1;
      selectedCount++;
    }
  }
  for (let i = 0; i < overdueRanked.length && selectedCount < LOTO85_TARGET_TOTAL; i++) {
    const n = overdueRanked[i];
    if (!selectedSet[n] && rawOverdueSet[n]) {
      selectedSet[n] = 1;
      selectedCount++;
    }
  }

  // 3) Fill any remaining slots (from overlap or forced exclusions) with next highest overdue/available
  for (let i = 0; i < overdueRanked.length && selectedCount < LOTO85_TARGET_TOTAL; i++) {
    const n = overdueRanked[i];
    if (!selectedSet[n]) {
      selectedSet[n] = 1;
      selectedCount++;
    }
  }

  return { selectedSet, rawRecentSet, rawOverdueSet, forcedInSet, forcedOutSet };
}

export function computeLoto85Analysis(
  draws: HistoricalDraw[],
  config: Loto85Config
): Loto85AnalysisResult | null {
  const sortedDesc = normalizeDrawsDesc(draws);
  if (sortedDesc.length === 0) return null;

  const safeConfig: Loto85Config = {
    recentDrawsCount: Math.max(1, Math.min(30, Math.round(config.recentDrawsCount))),
    recentTargetCount: Math.max(0, Math.min(85, Math.round(config.recentTargetCount))),
    overdueTargetCount: Math.max(0, Math.min(85, Math.round(config.overdueTargetCount))),
  };
  if (safeConfig.recentTargetCount + safeConfig.overdueTargetCount !== LOTO85_TARGET_TOTAL) {
    safeConfig.recentTargetCount = LOTO85_TARGET_TOTAL - safeConfig.overdueTargetCount;
  }

  const recentDrawsUsed = sortedDesc.slice(0, safeConfig.recentDrawsCount);
  const recentFreq = new Int32Array(TOTAL_NUMBERS);
  const atraso = new Int32Array(TOTAL_NUMBERS);
  atraso.fill(sortedDesc.length);
  const historicalFreq = new Int32Array(TOTAL_NUMBERS);
  const appearedConcursos: number[][] = Array.from({ length: TOTAL_NUMBERS }, () => []);

  for (let dIdx = 0; dIdx < sortedDesc.length; dIdx++) {
    const draw = sortedDesc[dIdx];
    for (let k = 0; k < draw.dezenas.length; k++) {
      const n = draw.dezenas[k];
      if (n < 0 || n >= TOTAL_NUMBERS) continue;
      historicalFreq[n]++;
      if (atraso[n] === sortedDesc.length) {
        atraso[n] = dIdx;
      }
      if (dIdx < recentDrawsUsed.length) {
        recentFreq[n]++;
        appearedConcursos[n].push(draw.concurso);
      }
    }
  }

  const { selectedSet, rawRecentSet, rawOverdueSet, forcedInSet, forcedOutSet } =
    select85FromMetrics(
      recentFreq,
      atraso,
      historicalFreq,
      safeConfig.recentTargetCount,
      safeConfig.overdueTargetCount,
      config.forcedInclude ?? [],
      config.forcedExclude ?? []
    );

  const selected85: number[] = [];
  const eliminated15: number[] = [];
  const recentOnlyNums: number[] = [];
  const overdueOnlyNums: number[] = [];
  const bothCriteriaNums: number[] = [];
  const numberStats: Loto85NumberStat[] = [];

  let delaySumSelected = 0;
  let delaySumEliminated = 0;
  let delaySumAll = 0;
  let distinctInRecentWindow = 0;

  const recentCutLimit = recentDrawsUsed.length;

  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    if (recentFreq[n] > 0) distinctInRecentWindow++;
    const isSel = selectedSet[n] === 1;
    const manualIncluded = forcedInSet[n] === 1;
    const manualExcluded = forcedOutSet[n] === 1;
    let criterion: Loto85Criterion;
    let eliminationReason: string | null = null;

    if (!isSel) {
      criterion = 'eliminada';
      eliminated15.push(n);
      delaySumEliminated += atraso[n];
      if (manualExcluded) {
        eliminationReason = 'Exclusão manual na grade';
      } else if (recentFreq[n] === 0) {
        eliminationReason = `0x nos últ. ${recentCutLimit} conc. · atraso ${atraso[n]} fora do corte`;
      } else {
        eliminationReason = `${recentFreq[n]}x nos últ. ${recentCutLimit} conc. · corte por desempate`;
      }
    } else {
      selected85.push(n);
      delaySumSelected += atraso[n];
      if (rawRecentSet[n] && rawOverdueSet[n]) {
        criterion = 'ambos';
        bothCriteriaNums.push(n);
      } else if (rawRecentSet[n]) {
        criterion = 'recente';
        recentOnlyNums.push(n);
      } else {
        criterion = 'atrasada';
        overdueOnlyNums.push(n);
      }
    }
    delaySumAll += atraso[n];

    numberStats.push({
      num: n,
      recentFreq: recentFreq[n],
      recentPct:
        recentDrawsUsed.length > 0 ? (recentFreq[n] / recentDrawsUsed.length) * 100 : 0,
      atraso: atraso[n],
      historicalFreq: historicalFreq[n],
      appearedInLatest: atraso[n] === 0,
      appearedConcursos: appearedConcursos[n],
      criterion,
      selected: isSel,
      manualIncluded,
      manualExcluded,
      eliminationReason,
    });
  }

  const topFrequent = [...numberStats].sort(
    (a, b) =>
      b.recentFreq - a.recentFreq ||
      a.atraso - b.atraso ||
      b.historicalFreq - a.historicalFreq ||
      a.num - b.num
  );

  const topOverdue = [...numberStats].sort(
    (a, b) => b.atraso - a.atraso || a.historicalFreq - b.historicalFreq || a.num - b.num
  );

  const maxBucket = recentDrawsUsed.length;
  const freqBuckets: Loto85FreqBucket[] = [];
  for (let app = maxBucket; app >= 1; app--) {
    const nums = numberStats.filter((s) => s.recentFreq === app).map((s) => s.num);
    freqBuckets.push({ appearances: app, count: nums.length, nums });
  }

  const consecutiveRepeats: Loto85ConsecutiveRepeat[] = [];
  for (let i = 0; i < recentDrawsUsed.length - 1; i++) {
    const curr = recentDrawsUsed[i];
    const prev = recentDrawsUsed[i + 1];
    const prevSet = new Set(prev.dezenas);
    const rep = curr.dezenas.filter((n) => prevSet.has(n)).sort((a, b) => a - b);
    consecutiveRepeats.push({
      concurso: curr.concurso,
      anteriorConcurso: prev.concurso,
      repeatedCount: rep.length,
      repeatedNums: rep,
    });
  }

  const referenceDraw = sortedDesc[0];
  let repeatsFromLastDrawIn85 = 0;
  let repeatsFromLastDrawIn15 = 0;
  for (const n of referenceDraw.dezenas) {
    if (selectedSet[n] === 1) repeatsFromLastDrawIn85++;
    else repeatsFromLastDrawIn15++;
  }

  return {
    config: safeConfig,
    referenceDraw,
    totalDrawsAvailable: sortedDesc.length,
    recentDrawsUsed,
    distinctInRecentWindow,
    numberStats,
    selected85,
    eliminated15,
    recentOnlyNums,
    overdueOnlyNums,
    bothCriteriaNums,
    topFrequent,
    topOverdue,
    freqBuckets,
    consecutiveRepeats,
    repeatsFromLastDrawIn85,
    repeatsFromLastDrawIn15,
    avgDelaySelected: selected85.length > 0 ? delaySumSelected / selected85.length : 0,
    avgDelayEliminated:
      eliminated15.length > 0 ? delaySumEliminated / eliminated15.length : 0,
    avgDelayAll: delaySumAll / TOTAL_NUMBERS,
    latestHitsIn85: repeatsFromLastDrawIn85,
    latestHitsIn15: repeatsFromLastDrawIn15,
  };
}

/**
 * Retroactive leak-free backtesting:
 * For every tested contest at chronological index i, ONLY draws [0 .. i - 1]
 * are used to compute recency & delays before predicting contest i.
 */
export function runLoto85Backtest(
  draws: HistoricalDraw[],
  config: Loto85Config,
  periodLimit: number | 'all'
): Loto85BacktestResult | null {
  const sortedDesc = normalizeDrawsDesc(draws);
  const safeDrawsN = Math.max(1, Math.min(30, Math.round(config.recentDrawsCount)));
  const safeRecentTarget = Math.max(0, Math.min(85, Math.round(config.recentTargetCount)));
  const safeOverdueTarget = LOTO85_TARGET_TOTAL - safeRecentTarget;

  // Need at least safeDrawsN prior draws before first tested draw
  const minPrior = Math.max(safeDrawsN, 10);
  if (sortedDesc.length <= minPrior) return null;

  const chrono = [...sortedDesc].reverse(); // oldest [0] -> newest [N-1]
  const totalTestable = chrono.length - minPrior;
  const maxTests =
    periodLimit === 'all'
      ? totalTestable
      : Math.max(1, Math.min(totalTestable, Math.round(periodLimit)));
  const startTestIdx = chrono.length - maxTests;

  const lastSeenIdx = new Int32Array(TOTAL_NUMBERS);
  lastSeenIdx.fill(-1);
  const historicalFreq = new Int32Array(TOTAL_NUMBERS);
  const recentFreq = new Int32Array(TOTAL_NUMBERS);
  const atraso = new Int32Array(TOTAL_NUMBERS);

  // Pre-seed incremental state strictly up to startTestIdx - 1
  for (let i = 0; i < startTestIdx; i++) {
    const dez = chrono[i].dezenas;
    for (let k = 0; k < dez.length; k++) {
      const n = dez[k];
      if (n >= 0 && n < TOTAL_NUMBERS) {
        lastSeenIdx[n] = i;
        historicalFreq[n]++;
      }
    }
  }
  const recentWinStart = Math.max(0, startTestIdx - safeDrawsN);
  for (let i = recentWinStart; i < startTestIdx; i++) {
    const dez = chrono[i].dezenas;
    for (let k = 0; k < dez.length; k++) {
      const n = dez[k];
      if (n >= 0 && n < TOTAL_NUMBERS) recentFreq[n]++;
    }
  }

  const alternativaUnitCost = 1;
  const alternativaPrizePer20 = getAlternativaPrize(85, 20); // R$ 19,00

  const hitsDistribution: Record<number, number> = {};
  for (let h = 0; h <= DRAW_SIZE; h++) hitsDistribution[h] = 0;

  let hits20Count = 0;
  let hits19Count = 0;
  let hits18Count = 0;
  let sumHits85 = 0;
  let sumHits15 = 0;
  let randomHits20Count = 0;
  let randomSumHits = 0;
  let totalReturnedAlt = 0;

  const steps: Loto85BacktestStep[] = [];
  const uniPool = Array.from({ length: TOTAL_NUMBERS }, (_, idx) => idx);
  const randMark = new Uint8Array(TOTAL_NUMBERS);

  for (let i = startTestIdx; i < chrono.length; i++) {
    // 1) Compute current atraso using ONLY draws < i
    for (let n = 0; n < TOTAL_NUMBERS; n++) {
      atraso[n] = lastSeenIdx[n] === -1 ? i : i - 1 - lastSeenIdx[n];
    }

    // 2) Select 85 numbers strictly from information before contest i
    const { selectedSet } = select85FromMetrics(
      recentFreq,
      atraso,
      historicalFreq,
      safeRecentTarget,
      safeOverdueTarget
    );

    const targetDraw = chrono[i];
    let hitsIn85 = 0;
    for (let k = 0; k < targetDraw.dezenas.length; k++) {
      if (selectedSet[targetDraw.dezenas[k]] === 1) hitsIn85++;
    }
    const hitsIn15 = DRAW_SIZE - hitsIn85;

    // 3) Reproducible seeded random 85-number baseline for fair comparison
    let rng =
      ((targetDraw.concurso * 73856093) ^
        (i * 19349663) ^
        (safeRecentTarget * 83492791) ^
        0x5a6b7c8d) >>>
      0;
    if (rng === 0) rng = 0x9e3779b9;
    randMark.fill(0);
    for (let s = 0; s < LOTO85_TARGET_TOTAL; s++) {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      const j = s + (rng % (TOTAL_NUMBERS - s));
      const tmp = uniPool[s];
      uniPool[s] = uniPool[j];
      uniPool[j] = tmp;
      randMark[uniPool[s]] = 1;
    }
    let randomHitsIn85 = 0;
    for (let k = 0; k < targetDraw.dezenas.length; k++) {
      if (randMark[targetDraw.dezenas[k]] === 1) randomHitsIn85++;
    }

    hitsDistribution[hitsIn85] = (hitsDistribution[hitsIn85] ?? 0) + 1;
    if (hitsIn85 === 20) hits20Count++;
    else if (hitsIn85 === 19) hits19Count++;
    else if (hitsIn85 === 18) hits18Count++;
    sumHits85 += hitsIn85;
    sumHits15 += hitsIn15;

    if (randomHitsIn85 === 20) randomHits20Count++;
    randomSumHits += randomHitsIn85;

    const altPrize = hitsIn85 === 20 ? alternativaPrizePer20 : 0;
    totalReturnedAlt += altPrize;

    const selected85: number[] = [];
    const eliminated15: number[] = [];
    for (let n = 0; n < TOTAL_NUMBERS; n++) {
      if (selectedSet[n] === 1) selected85.push(n);
      else eliminated15.push(n);
    }

    steps.push({
      concurso: targetDraw.concurso,
      data: targetDraw.data,
      hitsIn85,
      hitsIn15,
      randomHitsIn85,
      altPrize,
      selected85,
      eliminated15,
      drawn: targetDraw.dezenas,
    });

    // 4) Advance incremental state with contest i AFTER scoring it (no future leakage)
    for (let k = 0; k < targetDraw.dezenas.length; k++) {
      const n = targetDraw.dezenas[k];
      if (n >= 0 && n < TOTAL_NUMBERS) {
        lastSeenIdx[n] = i;
        historicalFreq[n]++;
        recentFreq[n]++;
      }
    }
    const outgoingIdx = i - safeDrawsN;
    if (outgoingIdx >= 0) {
      const outDez = chrono[outgoingIdx].dezenas;
      for (let k = 0; k < outDez.length; k++) {
        const n = outDez[k];
        if (n >= 0 && n < TOTAL_NUMBERS) {
          recentFreq[n]--;
        }
      }
    }
  }

  const testedCount = steps.length;
  const totalInvestedAlt = testedCount * alternativaUnitCost;
  const netProfitAlt = totalReturnedAlt - totalInvestedAlt;
  const coverage20Pct = testedCount > 0 ? (hits20Count / testedCount) * 100 : 0;
  const coverage18PlusPct =
    testedCount > 0
      ? ((hits20Count + hits19Count + hits18Count) / testedCount) * 100
      : 0;

  return {
    config: {
      recentDrawsCount: safeDrawsN,
      recentTargetCount: safeRecentTarget,
      overdueTargetCount: safeOverdueTarget,
    },
    summary: {
      testedCount,
      hits20Count,
      hits19Count,
      hits18Count,
      avgHitsIn85: testedCount > 0 ? sumHits85 / testedCount : 0,
      avgHitsIn15: testedCount > 0 ? sumHits15 / testedCount : 0,
      coverage20Pct,
      coverage18PlusPct,
      randomHits20Count,
      randomAvgHits: testedCount > 0 ? randomSumHits / testedCount : 0,
      netProfitAlt,
    },
    hitsDistribution,
    stepsDesc: steps.reverse(),
    alternativaUnitCost,
    alternativaPrizePer20,
    totalInvestedAlt,
    totalReturnedAlt,
  };
}

export interface Loto85ComparisonReport {
  commonSelected: number[];
  onlyInA: number[];
  onlyInB: number[];
  commonEliminated: number[];
  eliminatedOnlyInA: number[];
  eliminatedOnlyInB: number[];
  similarityPct: number;
}

export function compareLoto85Analyses(
  a: Loto85SavedAnalysis,
  b: Loto85SavedAnalysis
): Loto85ComparisonReport {
  const selA = new Set(a.selected85);
  const selB = new Set(b.selected85);
  const elimA = new Set(a.eliminated15);
  const elimB = new Set(b.eliminated15);

  const commonSelected = a.selected85.filter((n) => selB.has(n));
  const onlyInA = a.selected85.filter((n) => !selB.has(n));
  const onlyInB = b.selected85.filter((n) => !selA.has(n));
  const commonEliminated = a.eliminated15.filter((n) => elimB.has(n));
  const eliminatedOnlyInA = a.eliminated15.filter((n) => !elimB.has(n));
  const eliminatedOnlyInB = b.eliminated15.filter((n) => !elimA.has(n));

  return {
    commonSelected,
    onlyInA,
    onlyInB,
    commonEliminated,
    eliminatedOnlyInA,
    eliminatedOnlyInB,
    similarityPct: (commonSelected.length / LOTO85_TARGET_TOTAL) * 100,
  };
}

export function readStoredLoto85Analyses(): Loto85SavedAnalysis[] {
  try {
    const raw = localStorage.getItem(STORAGE_LOTO85_ANALYSES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is Loto85SavedAnalysis =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as Loto85SavedAnalysis).id === 'string' &&
        typeof (item as Loto85SavedAnalysis).titulo === 'string' &&
        Array.isArray((item as Loto85SavedAnalysis).selected85) &&
        (item as Loto85SavedAnalysis).selected85.length === LOTO85_TARGET_TOTAL &&
        Array.isArray((item as Loto85SavedAnalysis).eliminated15) &&
        (item as Loto85SavedAnalysis).eliminated15.length === LOTO85_ELIMINATED_TOTAL
    );
  } catch {
    return [];
  }
}

export function writeStoredLoto85Analyses(items: Loto85SavedAnalysis[]): void {
  try {
    localStorage.setItem(STORAGE_LOTO85_ANALYSES_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export interface Loto85OptimizerCandidate {
  config: Loto85Config;
  summary: Loto85BacktestSummary;
}

export function optimizeLoto85Config(
  draws: HistoricalDraw[],
  periodLimit: number | 'all'
): Loto85OptimizerCandidate[] {
  const windows = [3, 5, 8, 10];
  const proportions: Array<[number, number]> = [
    [70, 15],
    [72, 13],
    [74, 11],
    [75, 10],
  ];
  const results: Loto85OptimizerCandidate[] = [];

  for (const w of windows) {
    for (const [rec, ovd] of proportions) {
      const cfg: Loto85Config = {
        recentDrawsCount: w,
        recentTargetCount: rec,
        overdueTargetCount: ovd,
      };
      const bt = runLoto85Backtest(draws, cfg, periodLimit);
      if (bt) {
        results.push({ config: cfg, summary: bt.summary });
      }
    }
  }

  results.sort(
    (a, b) =>
      b.summary.hits20Count - a.summary.hits20Count ||
      b.summary.netProfitAlt - a.summary.netProfitAlt ||
      b.summary.avgHitsIn85 - a.summary.avgHitsIn85 ||
      b.summary.coverage18PlusPct - a.summary.coverage18PlusPct
  );

  return results;
}

export interface Loto85PostAnalysisPerformance {
  testedAfterCount: number;
  hits20Count: number;
  hits19Count: number;
  hits18Count: number;
  bestHitIn85: number;
  avgHitsIn85: number;
  avgHitsIn15: number;
  latestAfterConcurso: number | null;
  latestAfterHits85: number | null;
}

export function evaluateSavedAnalysisPostPerformance(
  analysis: Loto85SavedAnalysis,
  draws: HistoricalDraw[]
): Loto85PostAnalysisPerformance | null {
  if (analysis.referenceConcurso === null) return null;
  const sortedDesc = normalizeDrawsDesc(draws);
  const newerDraws = sortedDesc.filter(
    (d) => d.concurso > analysis.referenceConcurso!
  );
  if (newerDraws.length === 0) return null;

  const selSet = new Set(analysis.selected85);
  let hits20Count = 0;
  let hits19Count = 0;
  let hits18Count = 0;
  let bestHitIn85 = 0;
  let sumHits85 = 0;

  for (const d of newerDraws) {
    let h = 0;
    for (const n of d.dezenas) {
      if (selSet.has(n)) h++;
    }
    if (h === 20) hits20Count++;
    else if (h === 19) hits19Count++;
    else if (h === 18) hits18Count++;
    if (h > bestHitIn85) bestHitIn85 = h;
    sumHits85 += h;
  }

  const latestAfter = newerDraws[0];
  let latestAfterHits85 = 0;
  for (const n of latestAfter.dezenas) {
    if (selSet.has(n)) latestAfterHits85++;
  }

  const avgHitsIn85 = sumHits85 / newerDraws.length;
  return {
    testedAfterCount: newerDraws.length,
    hits20Count,
    hits19Count,
    hits18Count,
    bestHitIn85,
    avgHitsIn85,
    avgHitsIn15: DRAW_SIZE - avgHitsIn85,
    latestAfterConcurso: latestAfter.concurso,
    latestAfterHits85,
  };
}

export interface Loto85GeneratedGame {
  id: string;
  titulo: string;
  nums: number[];
  pares: number;
  baixas: number;
}

export function generateLoto85GamesBatch(
  selected85: number[],
  gameSize: number,
  gameCount: number,
  seed: number
): Loto85GeneratedGame[] {
  const pool = Array.from(new Set(selected85)).sort((a, b) => a - b);
  const targetSize = Math.max(50, Math.min(80, Math.min(pool.length, Math.round(gameSize))));
  const safeCount = Math.max(1, Math.min(20, Math.round(gameCount)));
  if (pool.length < targetSize) return [];

  const targetPairs = Math.round(targetSize / 2);
  const targetLows = Math.round(targetSize / 2);
  const seen = new Set<string>();
  const games: Loto85GeneratedGame[] = [];

  let rng = ((seed * 2654435761) ^ (targetSize * 73856093) ^ 0x13579bdf) >>> 0;
  if (rng === 0) rng = 0x9e3779b9;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng;
  };

  const work = [...pool];
  for (let g = 0; g < safeCount; g++) {
    let bestPick: number[] | null = null;
    let bestScore = Infinity;

    for (let trial = 0; trial < 32; trial++) {
      for (let i = work.length - 1; i > 0; i--) {
        const j = nextRand() % (i + 1);
        const tmp = work[i];
        work[i] = work[j];
        work[j] = tmp;
      }
      const pick = work.slice(0, targetSize).sort((a, b) => a - b);
      const sig = pick.join(',');
      if (seen.has(sig)) continue;

      let pares = 0;
      let baixas = 0;
      for (let k = 0; k < pick.length; k++) {
        if (pick[k] % 2 === 0) pares++;
        if (pick[k] < 50) baixas++;
      }
      const score = Math.abs(pares - targetPairs) * 2 + Math.abs(baixas - targetLows);
      if (score < bestScore) {
        bestScore = score;
        bestPick = pick;
        if (score <= 2) break;
      }
    }

    if (!bestPick) continue;
    seen.add(bestPick.join(','));
    let pares = 0;
    let baixas = 0;
    for (const n of bestPick) {
      if (n % 2 === 0) pares++;
      if (n < 50) baixas++;
    }
    games.push({
      id: `l85-g-${seed}-${g + 1}`,
      titulo: `Loto 85 · Jogo ${g + 1} (${targetSize} dez.)`,
      nums: bestPick,
      pares,
      baixas,
    });
  }

  return games;
}

