import type { HistoricalDraw } from './analyzer';
import {
  LOTINHA_DRAW_SIZE,
  LOTINHA_FIBONACCI,
  LOTINHA_MOLDURA,
  LOTINHA_PRIMOS,
  LOTINHA_TOTAL_NUMBERS,
  formatLotinhaNum,
} from './lotinha';

export type LotofacilAnalysisWindow = 10 | 20 | 30 | 40 | 50 | 100 | 'all';

export const LOTOFACIL_ANALYSIS_WINDOWS: {
  value: LotofacilAnalysisWindow;
  label: string;
}[] = [
  { value: 10, label: '10' },
  { value: 20, label: '20' },
  { value: 30, label: '30' },
  { value: 40, label: '40' },
  { value: 50, label: '50' },
  { value: 100, label: '100' },
  { value: 'all', label: 'Todos' },
];

export interface LotofacilNumberStat {
  num: number; // 1..25
  freq: number;
  pct: number;
  atraso: number;
  maxAtraso: number;
  saiuUltimo: boolean;
  coldScore: number; // 0..100
}

export interface LotofacilLineColStat {
  index: number; // 0..4
  label: string;
  totalHits: number;
  avgPerDraw: number;
  deviationPct: number;
  numbers: number[];
}

export interface LotofacilSplitDist {
  label: string;
  count: number;
  pct: number;
}

export interface LotofacilPeriodAnalysis {
  drawCount: number;
  firstConcurso: number | null;
  lastConcurso: number | null;
  firstDate: string;
  lastDate: string;
  numberStats: LotofacilNumberStat[]; // length 25 (index 0 = dezena 01)
  maxFreq: number;
  minFreq: number;
  maxAtrasoAtual: number;
  hottest: LotofacilNumberStat[];
  coldest: LotofacilNumberStat[];
  mostOverdue: LotofacilNumberStat[];
  bestCold: LotofacilNumberStat[];
  avgPares: number;
  avgImpares: number;
  avgMoldura: number;
  avgMiolo: number;
  avgPrimos: number;
  avgFibonacci: number;
  avgSoma: number;
  avgRepetidas: number | null;
  avgMaxSequencia: number;
  topParitySplits: LotofacilSplitDist[];
  topRepeatCounts: LotofacilSplitDist[];
  rowStats: LotofacilLineColStat[]; // 5 lines (L1..L5)
  colStats: LotofacilLineColStat[]; // 5 cols (C1..C5)
}

export function getLotofacilRow(n: number): number {
  return Math.floor((n - 1) / 5);
}

export function getLotofacilCol(n: number): number {
  return (n - 1) % 5;
}

export function analyzeLotofacilPeriod(
  draws: HistoricalDraw[]
): LotofacilPeriodAnalysis {
  const count = draws.length;
  const freq = new Array<number>(LOTINHA_TOTAL_NUMBERS + 1).fill(0);
  const atraso = new Array<number>(LOTINHA_TOTAL_NUMBERS + 1).fill(count);
  const maxAtraso = new Array<number>(LOTINHA_TOTAL_NUMBERS + 1).fill(0);
  const lastSeenIdx = new Array<number>(LOTINHA_TOTAL_NUMBERS + 1).fill(-1);

  let sumPares = 0;
  let sumMoldura = 0;
  let sumPrimos = 0;
  let sumFibonacci = 0;
  let sumSoma = 0;
  let sumMaxSeq = 0;
  let sumRepetidas = 0;
  let repPairs = 0;

  const parityMap = new Map<string, number>();
  const repeatMap = new Map<number, number>();
  const rowHits = [0, 0, 0, 0, 0];
  const colHits = [0, 0, 0, 0, 0];

  for (let idx = 0; idx < count; idx++) {
    const raw = draws[idx].dezenas;
    const d = [...raw].sort((a, b) => a - b);
    let pares = 0;
    let mold = 0;
    let prim = 0;
    let fib = 0;
    let soma = 0;
    let maxSeq = d.length > 0 ? 1 : 0;
    let curSeq = d.length > 0 ? 1 : 0;

    for (let k = 0; k < d.length; k++) {
      const n = d[k];
      if (n < 1 || n > LOTINHA_TOTAL_NUMBERS) continue;

      freq[n]++;
      if (atraso[n] === count) {
        atraso[n] = idx;
      }
      if (lastSeenIdx[n] !== -1) {
        const gap = idx - lastSeenIdx[n] - 1;
        if (gap > maxAtraso[n]) maxAtraso[n] = gap;
      } else if (idx > maxAtraso[n]) {
        maxAtraso[n] = idx;
      }
      lastSeenIdx[n] = idx;

      if (n % 2 === 0) pares++;
      if (LOTINHA_MOLDURA.has(n)) mold++;
      if (LOTINHA_PRIMOS.has(n)) prim++;
      if (LOTINHA_FIBONACCI.has(n)) fib++;
      soma += n;

      rowHits[getLotofacilRow(n)]++;
      colHits[getLotofacilCol(n)]++;

      if (k > 0) {
        if (d[k] === d[k - 1] + 1) {
          curSeq++;
          if (curSeq > maxSeq) maxSeq = curSeq;
        } else {
          curSeq = 1;
        }
      }
    }

    sumPares += pares;
    sumMoldura += mold;
    sumPrimos += prim;
    sumFibonacci += fib;
    sumSoma += soma;
    sumMaxSeq += maxSeq;

    const pKey = `${pares}P / ${LOTINHA_DRAW_SIZE - pares}I`;
    parityMap.set(pKey, (parityMap.get(pKey) ?? 0) + 1);

    if (idx + 1 < count) {
      const prevSet = new Set(draws[idx + 1].dezenas);
      let rep = 0;
      for (const n of d) {
        if (prevSet.has(n)) rep++;
      }
      sumRepetidas += rep;
      repPairs++;
      repeatMap.set(rep, (repeatMap.get(rep) ?? 0) + 1);
    }
  }

  for (let n = 1; n <= LOTINHA_TOTAL_NUMBERS; n++) {
    const tailGap = lastSeenIdx[n] === -1 ? count : count - 1 - lastSeenIdx[n];
    if (tailGap > maxAtraso[n]) maxAtraso[n] = tailGap;
  }

  const freqVals = freq.slice(1);
  const atrasoVals = atraso.slice(1);
  const maxFreq = count > 0 ? Math.max(...freqVals) : 0;
  const minFreq = count > 0 ? Math.min(...freqVals) : 0;
  const maxAtrasoAtual = count > 0 ? Math.max(...atrasoVals) : 0;
  const lastDrawSet = count > 0 ? new Set(draws[0].dezenas) : new Set<number>();
  const freqRange = Math.max(1, maxFreq - minFreq);

  const numberStats: LotofacilNumberStat[] = Array.from(
    { length: LOTINHA_TOTAL_NUMBERS },
    (_, i) => {
      const n = i + 1;
      const f = freq[n];
      const pct = count > 0 ? (f / count) * 100 : 0;
      const saiuUltimo = lastDrawSet.has(n);
      const coldNorm = count > 0 ? (maxFreq - f) / freqRange : 0.5;
      const recencyPenalty = saiuUltimo ? 0.15 : 0.75;
      const coldScore = Math.round((coldNorm * 0.75 + recencyPenalty * 0.25) * 100);
      return {
        num: n,
        freq: f,
        pct,
        atraso: atraso[n],
        maxAtraso: maxAtraso[n],
        saiuUltimo,
        coldScore,
      };
    }
  );

  const hottest = [...numberStats].sort(
    (a, b) => b.freq - a.freq || a.atraso - b.atraso || a.num - b.num
  );
  const coldest = [...numberStats].sort(
    (a, b) => a.freq - b.freq || b.atraso - a.atraso || a.num - b.num
  );
  const mostOverdue = [...numberStats].sort(
    (a, b) => b.atraso - a.atraso || a.freq - b.freq || a.num - b.num
  );
  const bestCold = [...numberStats].sort(
    (a, b) => b.coldScore - a.coldScore || a.freq - b.freq || a.num - b.num
  );

  const topParitySplits: LotofacilSplitDist[] = Array.from(parityMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, c]) => ({
      label,
      count: c,
      pct: count > 0 ? (c / count) * 100 : 0,
    }));

  const topRepeatCounts: LotofacilSplitDist[] = Array.from(repeatMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([rep, c]) => ({
      label: `${rep} repetida${rep === 1 ? '' : 's'}`,
      count: c,
      pct: repPairs > 0 ? (c / repPairs) * 100 : 0,
    }));

  const expectedLineCol = 3.0; // 5 cells * (15 / 25)
  const rowStats: LotofacilLineColStat[] = Array.from({ length: 5 }, (_, r) => {
    const avg = count > 0 ? rowHits[r] / count : 0;
    const s = formatLotinhaNum(r * 5 + 1);
    const e = formatLotinhaNum(r * 5 + 5);
    return {
      index: r,
      label: `L${r + 1} (${s}–${e})`,
      totalHits: rowHits[r],
      avgPerDraw: avg,
      deviationPct: count > 0 ? ((avg - expectedLineCol) / expectedLineCol) * 100 : 0,
      numbers: Array.from({ length: 5 }, (_, c) => r * 5 + c + 1),
    };
  });

  const colStats: LotofacilLineColStat[] = Array.from({ length: 5 }, (_, c) => {
    const avg = count > 0 ? colHits[c] / count : 0;
    const nums = Array.from({ length: 5 }, (_, r) => r * 5 + c + 1);
    return {
      index: c,
      label: `C${c + 1} (${formatLotinhaNum(nums[0])}–${formatLotinhaNum(nums[4])})`,
      totalHits: colHits[c],
      avgPerDraw: avg,
      deviationPct: count > 0 ? ((avg - expectedLineCol) / expectedLineCol) * 100 : 0,
      numbers: nums,
    };
  });

  return {
    drawCount: count,
    firstConcurso: count > 0 ? draws[count - 1].concurso : null,
    lastConcurso: count > 0 ? draws[0].concurso : null,
    firstDate: count > 0 ? draws[count - 1].data : '',
    lastDate: count > 0 ? draws[0].data : '',
    numberStats,
    maxFreq,
    minFreq,
    maxAtrasoAtual,
    hottest,
    coldest,
    mostOverdue,
    bestCold,
    avgPares: count > 0 ? sumPares / count : 0,
    avgImpares: count > 0 ? LOTINHA_DRAW_SIZE - sumPares / count : 0,
    avgMoldura: count > 0 ? sumMoldura / count : 0,
    avgMiolo: count > 0 ? LOTINHA_DRAW_SIZE - sumMoldura / count : 0,
    avgPrimos: count > 0 ? sumPrimos / count : 0,
    avgFibonacci: count > 0 ? sumFibonacci / count : 0,
    avgSoma: count > 0 ? sumSoma / count : 0,
    avgRepetidas: repPairs > 0 ? sumRepetidas / repPairs : null,
    avgMaxSequencia: count > 0 ? sumMaxSeq / count : 0,
    topParitySplits,
    topRepeatCounts,
    rowStats,
    colStats,
  };
}

export interface LotofacilConsecutiveRepeatInfo {
  current: HistoricalDraw;
  prev: HistoricalDraw;
  repeated: number[];
}

export function buildLotofacilRepeatMap(
  allDraws: HistoricalDraw[]
): Map<number, LotofacilConsecutiveRepeatInfo> {
  const map = new Map<number, LotofacilConsecutiveRepeatInfo>();
  for (let i = 0; i + 1 < allDraws.length; i++) {
    const curr = allDraws[i];
    const prev = allDraws[i + 1];
    const prevSet = new Set(prev.dezenas);
    const repeated = curr.dezenas
      .filter((n) => prevSet.has(n))
      .sort((a, b) => a - b);
    map.set(curr.concurso, { current: curr, prev, repeated });
  }
  return map;
}

export interface LotofacilGamePerf {
  drawCount: number;
  avgHits: number;
  minHits: number;
  maxHits: number;
  premiados: number; // >= 11
  p11: number;
  p12: number;
  p13: number;
  p14: number;
  p15: number;
}

export function evaluateLotofacilGameOnDraws(
  nums: number[],
  draws: HistoricalDraw[]
): LotofacilGamePerf {
  if (draws.length === 0 || nums.length === 0) {
    return {
      drawCount: 0,
      avgHits: 0,
      minHits: 0,
      maxHits: 0,
      premiados: 0,
      p11: 0,
      p12: 0,
      p13: 0,
      p14: 0,
      p15: 0,
    };
  }
  const stamp = new Uint8Array(LOTINHA_TOTAL_NUMBERS + 1);
  for (const n of nums) {
    if (n >= 1 && n <= LOTINHA_TOTAL_NUMBERS) stamp[n] = 1;
  }

  let sum = 0;
  let minHits = LOTINHA_DRAW_SIZE;
  let maxHits = 0;
  let p11 = 0;
  let p12 = 0;
  let p13 = 0;
  let p14 = 0;
  let p15 = 0;

  for (const d of draws) {
    let hits = 0;
    for (const n of d.dezenas) {
      if (n >= 1 && n <= LOTINHA_TOTAL_NUMBERS && stamp[n]) hits++;
    }
    sum += hits;
    if (hits < minHits) minHits = hits;
    if (hits > maxHits) maxHits = hits;
    if (hits === 11) p11++;
    else if (hits === 12) p12++;
    else if (hits === 13) p13++;
    else if (hits === 14) p14++;
    else if (hits === 15) p15++;
  }

  return {
    drawCount: draws.length,
    avgHits: sum / draws.length,
    minHits,
    maxHits,
    premiados: p11 + p12 + p13 + p14 + p15,
    p11,
    p12,
    p13,
    p14,
    p15,
  };
}

export interface LotofacilActiveStreakItem {
  num: number;
  streak: number;
}

export interface LotofacilNumberPairStat {
  a: number;
  b: number;
  count: number;
  pct: number;
}

export interface LotofacilCompletedCycleSummary {
  cycleNumber: number;
  startConcurso: number;
  endConcurso: number;
  length: number;
}

export interface LotofacilCyclePatternsAnalysis {
  cycleNumber: number;
  startConcurso: number | null;
  startDate: string;
  drawsInCycle: number;
  appearedCount: number;
  missingNumbers: number[];
  justClosed: boolean;
  completedCyclesCount: number;
  avgCycleLength: number | null;
  minCycleLength: number | null;
  maxCycleLength: number | null;
  recentCycles: LotofacilCompletedCycleSummary[];
  activeStreaks: LotofacilActiveStreakItem[];
  topPairs: LotofacilNumberPairStat[];
  pairWindowCount: number;
}

export function computeLotofacilCycleAndPatterns(
  allDraws: HistoricalDraw[],
  windowDraws: HistoricalDraw[]
): LotofacilCyclePatternsAnalysis {
  const seen = new Uint8Array(LOTINHA_TOTAL_NUMBERS + 1);
  let seenCount = 0;
  let cycleNumber = 1;
  let cycleStartConcurso: number | null = null;
  let cycleStartDate = '';
  let drawsInCycle = 0;
  let justClosed = false;
  const completed: LotofacilCompletedCycleSummary[] = [];

  for (let i = allDraws.length - 1; i >= 0; i--) {
    const draw = allDraws[i];
    if (drawsInCycle === 0) {
      cycleStartConcurso = draw.concurso;
      cycleStartDate = draw.data;
    }
    drawsInCycle++;
    for (const n of draw.dezenas) {
      if (n >= 1 && n <= LOTINHA_TOTAL_NUMBERS && seen[n] === 0) {
        seen[n] = 1;
        seenCount++;
      }
    }
    if (seenCount === LOTINHA_TOTAL_NUMBERS) {
      completed.push({
        cycleNumber,
        startConcurso: cycleStartConcurso ?? draw.concurso,
        endConcurso: draw.concurso,
        length: drawsInCycle,
      });
      seen.fill(0);
      seenCount = 0;
      drawsInCycle = 0;
      cycleNumber++;
      if (i === 0) {
        justClosed = true;
      }
    }
  }

  const missingNumbers: number[] = [];
  if (!justClosed && allDraws.length > 0) {
    for (let n = 1; n <= LOTINHA_TOTAL_NUMBERS; n++) {
      if (seen[n] === 0) missingNumbers.push(n);
    }
  }

  let avgCycleLength: number | null = null;
  let minCycleLength: number | null = null;
  let maxCycleLength: number | null = null;
  if (completed.length > 0) {
    let sum = 0;
    let minL = Number.POSITIVE_INFINITY;
    let maxL = 0;
    for (const c of completed) {
      sum += c.length;
      if (c.length < minL) minL = c.length;
      if (c.length > maxL) maxL = c.length;
    }
    avgCycleLength = sum / completed.length;
    minCycleLength = minL;
    maxCycleLength = maxL;
  }

  const activeStreaks: LotofacilActiveStreakItem[] = [];
  if (allDraws.length >= 2) {
    const latest = [...allDraws[0].dezenas].sort((a, b) => a - b);
    const drawSets: Set<number>[] = [];
    const maxLookback = Math.min(allDraws.length, 30);
    for (let i = 0; i < maxLookback; i++) {
      drawSets.push(new Set(allDraws[i].dezenas));
    }
    for (const n of latest) {
      let streak = 1;
      for (let i = 1; i < maxLookback; i++) {
        if (drawSets[i].has(n)) streak++;
        else break;
      }
      if (streak >= 2) {
        activeStreaks.push({ num: n, streak });
      }
    }
    activeStreaks.sort((a, b) => b.streak - a.streak || a.num - b.num);
  }

  const stride = LOTINHA_TOTAL_NUMBERS + 1;
  const pairCounts = new Int32Array(stride * stride);
  for (const d of windowDraws) {
    const arr = [...d.dezenas].sort((a, b) => a - b);
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      if (a < 1 || a > LOTINHA_TOTAL_NUMBERS) continue;
      const base = a * stride;
      for (let j = i + 1; j < arr.length; j++) {
        const b = arr[j];
        if (b >= 1 && b <= LOTINHA_TOTAL_NUMBERS) {
          pairCounts[base + b]++;
        }
      }
    }
  }

  const topPairs: LotofacilNumberPairStat[] = [];
  const wCount = windowDraws.length;
  if (wCount > 0) {
    for (let a = 1; a <= LOTINHA_TOTAL_NUMBERS; a++) {
      const base = a * stride;
      for (let b = a + 1; b <= LOTINHA_TOTAL_NUMBERS; b++) {
        const c = pairCounts[base + b];
        if (c > 0) {
          topPairs.push({ a, b, count: c, pct: (c / wCount) * 100 });
        }
      }
    }
    topPairs.sort((x, y) => y.count - x.count || x.a - y.a || x.b - y.b);
  }

  return {
    cycleNumber: justClosed ? cycleNumber - 1 : cycleNumber,
    startConcurso: justClosed
      ? completed[completed.length - 1]?.startConcurso ?? null
      : cycleStartConcurso,
    startDate: cycleStartDate,
    drawsInCycle: justClosed
      ? completed[completed.length - 1]?.length ?? 0
      : drawsInCycle,
    appearedCount: justClosed ? LOTINHA_TOTAL_NUMBERS : seenCount,
    missingNumbers,
    justClosed,
    completedCyclesCount: completed.length,
    avgCycleLength,
    minCycleLength,
    maxCycleLength,
    recentCycles: completed.slice(-4).reverse(),
    activeStreaks,
    topPairs: topPairs.slice(0, 10),
    pairWindowCount: wCount,
  };
}

export type LotofacilSmartStrategyId =
  | 'equilibrado-tendencia'
  | 'quentes'
  | 'atrasadas'
  | 'misto'
  | 'moldura-primos';

export interface LotofacilSmartStrategyMeta {
  id: LotofacilSmartStrategyId;
  label: string;
  badgeLabel: string;
  descricao: string;
}

export const LOTOFACIL_SMART_STRATEGIES: LotofacilSmartStrategyMeta[] = [
  {
    id: 'equilibrado-tendencia',
    label: 'Tendência equilibrada',
    badgeLabel: 'Padrão',
    descricao:
      'Pondera pela frequência do período mantendo equilíbrio típico da Lotofácil (7–8 pares, 9–11 na moldura, 4–6 primos).',
  },
  {
    id: 'quentes',
    label: 'Mais quentes',
    badgeLabel: 'Frequência',
    descricao:
      'Prioriza as dezenas com maior quantidade de saídas dentro da janela analisada.',
  },
  {
    id: 'atrasadas',
    label: 'Ciclo / Atrasadas',
    badgeLabel: 'Ciclo',
    descricao:
      'Dá peso extra às dezenas atrasadas e faltantes do ciclo combinadas com base frequente.',
  },
  {
    id: 'misto',
    label: 'Misto (quentes + atrasadas)',
    badgeLabel: 'Híbrido',
    descricao:
      'Combina metade das dezenas entre as mais sorteadas e metade entre as de maior atraso.',
  },
  {
    id: 'moldura-primos',
    label: 'Moldura + Primos',
    badgeLabel: 'Geometria',
    descricao:
      'Busca o padrão clássico de 10 dezenas na moldura e 5–6 primos, respeitando o calor do período.',
  },
];

export interface LotofacilGeneratorFilters {
  enabled: boolean;
  paresMin: number;
  paresMax: number;
  molduraMin: number;
  molduraMax: number;
  primosMin: number;
  primosMax: number;
  somaMin: number;
  somaMax: number;
  repetidasMin: number;
  repetidasMax: number;
}

export const DEFAULT_LOTOFACIL_FILTERS: LotofacilGeneratorFilters = {
  enabled: false,
  paresMin: 6,
  paresMax: 9,
  molduraMin: 8,
  molduraMax: 12,
  primosMin: 4,
  primosMax: 7,
  somaMin: 165,
  somaMax: 225,
  repetidasMin: 8,
  repetidasMax: 11,
};

export interface LotofacilGeneratedGame {
  id: string;
  titulo: string;
  strategyId: LotofacilSmartStrategyId;
  nums: number[];
  perf: LotofacilGamePerf;
  matchedFilters: boolean;
}

function weightedSampleWithoutReplacement(
  candidates: { num: number; weight: number }[],
  count: number
): number[] {
  const pool = candidates.map((c) => ({
    num: c.num,
    weight: Math.max(0.05, c.weight),
  }));
  const picked: number[] = [];

  while (picked.length < count && pool.length > 0) {
    let totalW = 0;
    for (const item of pool) totalW += item.weight;
    let r = Math.random() * totalW;
    let chosenIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i].weight;
      if (r <= 0) {
        chosenIdx = i;
        break;
      }
    }
    picked.push(pool[chosenIdx].num);
    pool.splice(chosenIdx, 1);
  }

  return picked;
}

export function calcLotofacilQuickMetrics(
  nums: number[],
  latestDrawSet?: Set<number> | null
) {
  let pares = 0;
  let moldura = 0;
  let primos = 0;
  let fibonacci = 0;
  let soma = 0;
  let repetidas = 0;

  for (const n of nums) {
    if (n % 2 === 0) pares++;
    if (LOTINHA_MOLDURA.has(n)) moldura++;
    if (LOTINHA_PRIMOS.has(n)) primos++;
    if (LOTINHA_FIBONACCI.has(n)) fibonacci++;
    soma += n;
    if (latestDrawSet?.has(n)) repetidas++;
  }

  return {
    pares,
    impares: nums.length - pares,
    moldura,
    miolo: nums.length - moldura,
    primos,
    fibonacci,
    soma,
    repetidas,
  };
}

function scoreLotofacilBalance(nums: number[], targetSize: number): number {
  const m = calcLotofacilQuickMetrics(nums);
  const scale = targetSize / 15;
  const targetPares = 7.3 * scale;
  const targetMoldura = 9.8 * scale;
  const targetPrimos = 5.4 * scale;
  const targetSoma = 195 * scale;

  return (
    Math.abs(m.pares - targetPares) * 5 +
    Math.abs(m.moldura - targetMoldura) * 3.5 +
    Math.abs(m.primos - targetPrimos) * 3 +
    Math.abs(m.soma - targetSoma) * 0.25
  );
}

function scoreLotofacilFilters(
  nums: number[],
  filters: LotofacilGeneratorFilters,
  latestDrawSet: Set<number> | null
): number {
  const m = calcLotofacilQuickMetrics(nums, latestDrawSet);
  let pen = 0;
  if (m.pares < filters.paresMin) pen += (filters.paresMin - m.pares) * 10;
  if (m.pares > filters.paresMax) pen += (m.pares - filters.paresMax) * 10;
  if (m.moldura < filters.molduraMin) pen += (filters.molduraMin - m.moldura) * 8;
  if (m.moldura > filters.molduraMax) pen += (m.moldura - filters.molduraMax) * 8;
  if (m.primos < filters.primosMin) pen += (filters.primosMin - m.primos) * 7;
  if (m.primos > filters.primosMax) pen += (m.primos - filters.primosMax) * 7;
  if (m.soma < filters.somaMin) pen += (filters.somaMin - m.soma) * 0.8;
  if (m.soma > filters.somaMax) pen += (m.soma - filters.somaMax) * 0.8;
  if (latestDrawSet && latestDrawSet.size > 0) {
    if (m.repetidas < filters.repetidasMin) {
      pen += (filters.repetidasMin - m.repetidas) * 9;
    }
    if (m.repetidas > filters.repetidasMax) {
      pen += (m.repetidas - filters.repetidasMax) * 9;
    }
  }
  return pen;
}

export function generateLotofacilSmartGames(params: {
  strategyId: LotofacilSmartStrategyId;
  count: number;
  gameSize: number; // 15..20
  analysis: LotofacilPeriodAnalysis;
  draws: HistoricalDraw[];
  fixed?: Set<number>;
  excluded?: Set<number>;
  avoidFullLatestRepeat?: boolean;
  filters?: LotofacilGeneratorFilters;
}): LotofacilGeneratedGame[] {
  const {
    strategyId,
    count,
    gameSize,
    analysis,
    draws,
    fixed = new Set<number>(),
    excluded = new Set<number>(),
    avoidFullLatestRepeat = true,
    filters,
  } = params;

  const targetSize = Math.max(15, Math.min(20, Math.round(gameSize)));
  const activeFilter = filters?.enabled ? filters : undefined;
  const latestDrawRefSet = draws.length > 0 ? new Set(draws[0].dezenas) : null;
  const latestSig =
    draws.length > 0
      ? [...draws[0].dezenas].sort((a, b) => a - b).join(',')
      : '';

  const effectiveExcluded = new Set<number>();
  excluded.forEach((n) => {
    if (n >= 1 && n <= LOTINHA_TOTAL_NUMBERS && !fixed.has(n)) {
      effectiveExcluded.add(n);
    }
  });
  if (LOTINHA_TOTAL_NUMBERS - effectiveExcluded.size < targetSize) {
    effectiveExcluded.clear();
  }

  const fixedArr = Array.from(fixed)
    .filter((n) => n >= 1 && n <= LOTINHA_TOTAL_NUMBERS && !effectiveExcluded.has(n))
    .slice(0, targetSize);
  const fixedSet = new Set(fixedArr);
  const needed = Math.max(0, targetSize - fixedArr.length);

  const stats = analysis.numberStats;
  const freqRange = Math.max(1, analysis.maxFreq - analysis.minFreq);
  const atrasoRange = Math.max(1, analysis.maxAtrasoAtual);

  const availStats = stats.filter(
    (s) => !fixedSet.has(s.num) && !effectiveExcluded.has(s.num)
  );

  const pickOne = (mode: LotofacilSmartStrategyId, variantIdx: number): number[] => {
    if (needed === 0) return fixedArr.slice(0, targetSize).sort((a, b) => a - b);

    if (mode === 'equilibrado-tendencia') {
      const weighted = availStats.map((s) => {
        const hot = (s.freq - analysis.minFreq) / freqRange;
        return { num: s.num, weight: 0.75 + hot * 2.5 };
      });
      let best = [...fixedArr, ...weightedSampleWithoutReplacement(weighted, needed)];
      let bestScore = scoreLotofacilBalance(best, targetSize);
      for (let i = 0; i < 60; i++) {
        const cand = [...fixedArr, ...weightedSampleWithoutReplacement(weighted, needed)];
        const sc = scoreLotofacilBalance(cand, targetSize);
        if (sc < bestScore) {
          bestScore = sc;
          best = cand;
          if (sc <= 4) break;
        }
      }
      return best.sort((a, b) => a - b);
    }

    if (mode === 'quentes') {
      const sharpness = variantIdx === 0 ? 4.8 : 2.8;
      const weighted = availStats.map((s) => {
        const hot = (s.freq - analysis.minFreq) / freqRange;
        return { num: s.num, weight: Math.pow(0.22 + hot, sharpness) * 10 };
      });
      return [...fixedArr, ...weightedSampleWithoutReplacement(weighted, needed)].sort(
        (a, b) => a - b
      );
    }

    if (mode === 'atrasadas') {
      const sharpness = variantIdx === 0 ? 3.8 : 2.3;
      const weighted = availStats.map((s) => {
        const due = s.atraso / atrasoRange;
        const hot = (s.freq - analysis.minFreq) / freqRange;
        return {
          num: s.num,
          weight: Math.pow(0.25 + due * 0.78 + hot * 0.22, sharpness) * 10,
        };
      });
      let best = [...fixedArr, ...weightedSampleWithoutReplacement(weighted, needed)];
      let bestScore = scoreLotofacilBalance(best, targetSize);
      for (let i = 0; i < 30; i++) {
        const cand = [...fixedArr, ...weightedSampleWithoutReplacement(weighted, needed)];
        const sc = scoreLotofacilBalance(cand, targetSize);
        if (sc < bestScore) {
          bestScore = sc;
          best = cand;
        }
      }
      return best.sort((a, b) => a - b);
    }

    if (mode === 'misto') {
      const halfHot = Math.floor(needed / 2);
      const halfDue = needed - halfHot;
      const hotPool = [...availStats]
        .sort((a, b) => b.freq - a.freq || a.atraso - b.atraso)
        .slice(0, Math.min(availStats.length, Math.max(halfHot + 5, 16)));
      const pickedHot = weightedSampleWithoutReplacement(
        hotPool.map((s) => ({
          num: s.num,
          weight: 0.6 + ((s.freq - analysis.minFreq) / freqRange) * 3.4,
        })),
        halfHot
      );
      const hotSet = new Set(pickedHot);
      const dueAvail = availStats.filter((s) => !hotSet.has(s.num));
      const pickedDue = weightedSampleWithoutReplacement(
        dueAvail.map((s) => ({
          num: s.num,
          weight: 0.45 + (s.atraso / atrasoRange) * 4.0,
        })),
        halfDue
      );
      return [...fixedArr, ...pickedHot, ...pickedDue].sort((a, b) => a - b);
    }

    // 'moldura-primos'
    const weighted = availStats.map((s) => {
      const hot = (s.freq - analysis.minFreq) / freqRange;
      const geomBonus =
        (LOTINHA_MOLDURA.has(s.num) ? 0.35 : 0.15) +
        (LOTINHA_PRIMOS.has(s.num) ? 0.25 : 0.1);
      return { num: s.num, weight: 0.6 + hot * 2.2 + geomBonus };
    });
    let best = [...fixedArr, ...weightedSampleWithoutReplacement(weighted, needed)];
    let bestScore = scoreLotofacilBalance(best, targetSize);
    for (let i = 0; i < 50; i++) {
      const cand = [...fixedArr, ...weightedSampleWithoutReplacement(weighted, needed)];
      const sc = scoreLotofacilBalance(cand, targetSize);
      if (sc < bestScore) {
        bestScore = sc;
        best = cand;
      }
    }
    return best.sort((a, b) => a - b);
  };

  const results: LotofacilGeneratedGame[] = [];
  const meta = LOTOFACIL_SMART_STRATEGIES.find((s) => s.id === strategyId)!;
  const seenSigs = new Set<string>();
  const stamp = Date.now();

  for (let i = 0; i < count; i++) {
    let nums = pickOne(strategyId, i);
    if (activeFilter) {
      let bestPen = scoreLotofacilFilters(nums, activeFilter, latestDrawRefSet);
      for (let t = 0; t < 75 && bestPen > 0; t++) {
        const cand = pickOne(strategyId, i + 1 + t);
        const sig = cand.join(',');
        if (seenSigs.has(sig)) continue;
        if (avoidFullLatestRepeat && targetSize === 15 && sig === latestSig) continue;
        const pen = scoreLotofacilFilters(cand, activeFilter, latestDrawRefSet);
        if (pen < bestPen) {
          bestPen = pen;
          nums = cand;
        }
      }
    }

    let tries = 0;
    while (
      (seenSigs.has(nums.join(',')) ||
        (avoidFullLatestRepeat && targetSize === 15 && nums.join(',') === latestSig)) &&
      tries < 18
    ) {
      nums = pickOne(strategyId, i + 1 + tries);
      tries++;
    }
    seenSigs.add(nums.join(','));

    const matchedFilters = activeFilter
      ? scoreLotofacilFilters(nums, activeFilter, latestDrawRefSet) === 0
      : true;

    results.push({
      id: `lf-smart-${stamp}-${i}`,
      titulo: `${meta.label} #${i + 1} (${nums.length} nº)`,
      strategyId,
      nums,
      perf: evaluateLotofacilGameOnDraws(nums, draws),
      matchedFilters,
    });
  }

  return results;
}

export function generateLotofacilLineColSample(
  stats: LotofacilLineColStat[],
  direction: 'hot' | 'cold'
): { nums: number[]; usedLabels: string[] } {
  const ordered = [...stats].sort((a, b) =>
    direction === 'hot'
      ? b.deviationPct - a.deviationPct || b.totalHits - a.totalHits
      : a.deviationPct - b.deviationPct || a.totalHits - b.totalHits
  );
  const top3 = ordered.slice(0, 3);
  const chosen = new Set<number>();
  for (const item of top3) {
    for (const n of item.numbers) {
      if (chosen.size < 15) chosen.add(n);
    }
  }
  return {
    nums: Array.from(chosen).sort((a, b) => a - b),
    usedLabels: top3.map((x) => x.label.split(' ')[0]),
  };
}
