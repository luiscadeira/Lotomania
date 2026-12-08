import type { GeneratorFilters, GradeMode } from '../types/lotomania';
import {
  BET_SIZE,
  DRAW_SIZE,
  TOTAL_NUMBERS,
  getEspelho,
  getIndiceQuadranteGrade,
  getQuadrantePadrao,
  isMoldura,
  isPrimo,
  passesGeneratorFilters,
  scoreFilterDistance,
  shuffle,
} from './lotomania';

export type AnalysisWindow = 10 | 20 | 30 | 40 | 50 | 100 | 'all';

export const ANALYSIS_WINDOWS: { value: AnalysisWindow; label: string }[] = [
  { value: 10, label: '10' },
  { value: 20, label: '20' },
  { value: 30, label: '30' },
  { value: 40, label: '40' },
  { value: 50, label: '50' },
  { value: 100, label: '100' },
  { value: 'all', label: 'Todos' },
];

export interface HistoricalDraw {
  concurso: number;
  data: string;
  dezenas: number[];
}

export interface NumberStat {
  num: number;
  freq: number;
  pct: number; // % of contests where it appeared
  atraso: number; // draws since last hit (0 = in most recent draw)
  maxAtraso: number; // longest drought inside the window
  saiuUltimo: boolean;
  zeroScore: number; // 0..100 higher = stronger candidate for 0-point ticket
}

export interface QuadrantStat {
  index: number;
  label: string;
  cellCount: number;
  totalHits: number;
  avgPerDraw: number;
  expectedPerDraw: number;
  densityPct: number; // deviation % vs uniform expectation
  hitRatePerCell: number; // hits / (cellCount * drawCount)
  numbers: number[];
}

export interface LineColStat {
  index: number;
  label: string;
  totalHits: number;
  avgPerDraw: number;
  deviationPct: number;
  numbers: number[];
}

export interface SplitDistribution {
  label: string;
  count: number;
  pct: number;
}

export interface PeriodAnalysis {
  drawCount: number;
  firstConcurso: number | null;
  lastConcurso: number | null;
  firstDate: string;
  lastDate: string;
  numberStats: NumberStat[]; // length 100, indexed by 0..99
  maxFreq: number;
  minFreq: number;
  maxAtrasoAtual: number;
  hottest: NumberStat[]; // sorted desc by freq, asc by atraso
  coldest: NumberStat[]; // sorted asc by freq, desc by atraso
  mostOverdue: NumberStat[]; // sorted desc by atraso, asc by freq
  bestForZero: NumberStat[]; // sorted desc by zeroScore
  avgPares: number;
  avgImpares: number;
  avgBaixas: number;
  avgAltas: number;
  avgMoldura: number;
  avgMiolo: number;
  avgPrimos: number;
  avgSoma: number;
  avgRepetidas: number | null;
  avgMaxSequencia: number;
  topParitySplits: SplitDistribution[];
  topRepeatCounts: SplitDistribution[];
  rowStats: LineColStat[]; // 0..9 (casas 00-09 .. 90-99)
  colStats: LineColStat[]; // 0..9 (finais 0 .. 9)
}

export type SmartStrategyId =
  | 'equilibrado-tendencia'
  | 'quentes'
  | 'atrasadas'
  | 'misto'
  | 'zero-frias'
  | 'zero-espelho';

export interface SmartStrategyMeta {
  id: SmartStrategyId;
  label: string;
  objetivo: 'pontuar' | 'zero' | 'par';
  objetivoLabel: string;
  descricao: string;
}

export const SMART_STRATEGIES: SmartStrategyMeta[] = [
  {
    id: 'equilibrado-tendencia',
    label: 'Tendência equilibrada',
    objetivo: 'pontuar',
    objetivoLabel: 'Pontuar',
    descricao:
      'Pondera dezenas pela frequência do período mantendo 25/25 pares/ímpares, 25/25 baixas/altas e quadrantes equilibrados.',
  },
  {
    id: 'quentes',
    label: 'Mais quentes',
    objetivo: 'pontuar',
    objetivoLabel: 'Pontuar',
    descricao:
      'Prioriza as dezenas e regiões com maior volume de saídas dentro da janela analisada.',
  },
  {
    id: 'atrasadas',
    label: 'Retorno de atrasadas',
    objetivo: 'pontuar',
    objetivoLabel: 'Pontuar',
    descricao:
      'Foca nas dezenas há mais concursos sem sair combinadas com equilíbrio de linhas e paridade.',
  },
  {
    id: 'misto',
    label: 'Misto (quentes + atrasadas)',
    objetivo: 'pontuar',
    objetivoLabel: 'Pontuar',
    descricao:
      'Combina metade das dezenas entre as mais sorteadas e metade entre as mais atrasadas do período.',
  },
  {
    id: 'zero-frias',
    label: 'Buscar 0 pontos',
    objetivo: 'zero',
    objetivoLabel: '0 pontos',
    descricao:
      'Concentra nas 50 dezenas mais frias e de menor densidade no período (evitando as que mais saem) para minimizar acertos.',
  },
  {
    id: 'zero-espelho',
    label: 'Par Quente + Espelho 0 pts',
    objetivo: 'par',
    objetivoLabel: 'Par (20 ou 0)',
    descricao:
      'Gera um volante focado nas quentes e automaticamente seu espelho complementar com as 50 mais frias.',
  },
];

export interface GeneratedPatternGame {
  id: string;
  titulo: string;
  strategyId: SmartStrategyId;
  isMirror: boolean;
  isZeroTarget: boolean;
  nums: number[];
  perf: GameWindowPerf;
  matchedFilters: boolean;
}

export interface GameWindowPerf {
  drawCount: number;
  avgHits: number;
  minHits: number;
  maxHits: number;
  premiados: number;
  zeros: number;
  p15plus: number;
}

export function evaluateGameOnDraws(
  nums: number[],
  draws: HistoricalDraw[]
): GameWindowPerf {
  if (draws.length === 0) {
    return {
      drawCount: 0,
      avgHits: 0,
      minHits: 0,
      maxHits: 0,
      premiados: 0,
      zeros: 0,
      p15plus: 0,
    };
  }
  const gameSet = new Set(nums);
  let sum = 0;
  let minHits = DRAW_SIZE;
  let maxHits = 0;
  let zeros = 0;
  let p15plus = 0;

  for (const d of draws) {
    let hits = 0;
    for (const n of d.dezenas) {
      if (gameSet.has(n)) hits++;
    }
    sum += hits;
    if (hits < minHits) minHits = hits;
    if (hits > maxHits) maxHits = hits;
    if (hits === 0) zeros++;
    if (hits >= 15) p15plus++;
  }

  return {
    drawCount: draws.length,
    avgHits: sum / draws.length,
    minHits,
    maxHits,
    premiados: zeros + p15plus,
    zeros,
    p15plus,
  };
}

/**
 * Computes comprehensive frequency, delay, pattern averages, and line/column stats
 * over a slice of draws sorted newest-first (index 0 = most recent).
 */
export function analyzeDraws(draws: HistoricalDraw[]): PeriodAnalysis {
  const count = draws.length;
  const freq = Array.from({ length: TOTAL_NUMBERS }, () => 0);
  const atraso = Array.from({ length: TOTAL_NUMBERS }, () => count);
  const maxAtraso = Array.from({ length: TOTAL_NUMBERS }, () => 0);
  const lastSeenIdx = Array.from({ length: TOTAL_NUMBERS }, () => -1);

  let sumPares = 0;
  let sumBaixas = 0;
  let sumMoldura = 0;
  let sumPrimos = 0;
  let sumSoma = 0;
  let sumMaxSeq = 0;
  let sumRepetidas = 0;
  let repPairs = 0;

  const parityMap = new Map<string, number>();
  const repeatMap = new Map<number, number>();

  const rowHits = Array.from({ length: 10 }, () => 0);
  const colHits = Array.from({ length: 10 }, () => 0);

  for (let idx = 0; idx < count; idx++) {
    const d = draws[idx].dezenas;
    let pares = 0;
    let baixas = 0;
    let mold = 0;
    let prim = 0;
    let soma = 0;

    let maxSeq = d.length > 0 ? 1 : 0;
    let curSeq = d.length > 0 ? 1 : 0;

    for (let k = 0; k < d.length; k++) {
      const n = d[k];
      freq[n]++;
      if (atraso[n] === count) {
        atraso[n] = idx; // first time seen going backwards = current delay
      }
      if (lastSeenIdx[n] !== -1) {
        const gap = idx - lastSeenIdx[n] - 1;
        if (gap > maxAtraso[n]) maxAtraso[n] = gap;
      } else {
        if (idx > maxAtraso[n]) maxAtraso[n] = idx;
      }
      lastSeenIdx[n] = idx;

      if (n % 2 === 0) pares++;
      if (n < 50) baixas++;
      if (isMoldura(n)) mold++;
      if (isPrimo(n)) prim++;
      soma += n;

      rowHits[Math.floor(n / 10)]++;
      colHits[n % 10]++;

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
    sumBaixas += baixas;
    sumMoldura += mold;
    sumPrimos += prim;
    sumSoma += soma;
    sumMaxSeq += maxSeq;

    const pKey = `${pares}P / ${DRAW_SIZE - pares}I`;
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

  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    const tailGap = lastSeenIdx[n] === -1 ? count : count - 1 - lastSeenIdx[n];
    if (tailGap > maxAtraso[n]) maxAtraso[n] = tailGap;
  }

  const maxFreq = count > 0 ? Math.max(...freq) : 0;
  const minFreq = count > 0 ? Math.min(...freq) : 0;
  const maxAtrasoAtual = count > 0 ? Math.max(...atraso) : 0;
  const lastDrawSet = count > 0 ? new Set(draws[0].dezenas) : new Set<number>();

  const freqRange = Math.max(1, maxFreq - minFreq);

  const numberStats: NumberStat[] = Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
    const f = freq[n];
    const pct = count > 0 ? (f / count) * 100 : 0;
    const saiuUltimo = lastDrawSet.has(n);
    // Higher zeroScore = colder frequency in window (75% weight) + bonus for appearing in latest draw (since ~80% of latest 20 don't immediately repeat: 25% weight)
    const coldNorm = count > 0 ? (maxFreq - f) / freqRange : 0.5;
    const recencyFactor = saiuUltimo ? 1 : atraso[n] === 1 ? 0.55 : 0.25;
    const zeroScore = Math.round((coldNorm * 0.78 + recencyFactor * 0.22) * 100);

    return {
      num: n,
      freq: f,
      pct,
      atraso: atraso[n],
      maxAtraso: maxAtraso[n],
      saiuUltimo,
      zeroScore,
    };
  });

  const hottest = [...numberStats].sort(
    (a, b) => b.freq - a.freq || a.atraso - b.atraso || a.num - b.num
  );
  const coldest = [...numberStats].sort(
    (a, b) => a.freq - b.freq || b.atraso - a.atraso || a.num - b.num
  );
  const mostOverdue = [...numberStats].sort(
    (a, b) => b.atraso - a.atraso || a.freq - b.freq || a.num - b.num
  );
  const bestForZero = [...numberStats].sort(
    (a, b) => b.zeroScore - a.zeroScore || a.freq - b.freq || a.num - b.num
  );

  const topParitySplits: SplitDistribution[] = Array.from(parityMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, c]) => ({
      label,
      count: c,
      pct: count > 0 ? (c / count) * 100 : 0,
    }));

  const topRepeatCounts: SplitDistribution[] = Array.from(repeatMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([rep, c]) => ({
      label: `${rep} repetida${rep === 1 ? '' : 's'}`,
      count: c,
      pct: repPairs > 0 ? (c / repPairs) * 100 : 0,
    }));

  const expectedLineCol = 2.0; // 10 cells * (20 / 100)
  const rowStats: LineColStat[] = Array.from({ length: 10 }, (_, r) => {
    const avg = count > 0 ? rowHits[r] / count : 0;
    const start = String(r * 10).padStart(2, '0');
    const end = String(r * 10 + 9).padStart(2, '0');
    return {
      index: r,
      label: `${start}–${end}`,
      totalHits: rowHits[r],
      avgPerDraw: avg,
      deviationPct: count > 0 ? ((avg - expectedLineCol) / expectedLineCol) * 100 : 0,
      numbers: Array.from({ length: 10 }, (_, c) => r * 10 + c),
    };
  });

  const colStats: LineColStat[] = Array.from({ length: 10 }, (_, c) => {
    const avg = count > 0 ? colHits[c] / count : 0;
    return {
      index: c,
      label: `Final ${c}`,
      totalHits: colHits[c],
      avgPerDraw: avg,
      deviationPct: count > 0 ? ((avg - expectedLineCol) / expectedLineCol) * 100 : 0,
      numbers: Array.from({ length: 10 }, (_, r) => r * 10 + c),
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
    bestForZero,
    avgPares: count > 0 ? sumPares / count : 0,
    avgImpares: count > 0 ? DRAW_SIZE - sumPares / count : 0,
    avgBaixas: count > 0 ? sumBaixas / count : 0,
    avgAltas: count > 0 ? DRAW_SIZE - sumBaixas / count : 0,
    avgMoldura: count > 0 ? sumMoldura / count : 0,
    avgMiolo: count > 0 ? DRAW_SIZE - sumMoldura / count : 0,
    avgPrimos: count > 0 ? sumPrimos / count : 0,
    avgSoma: count > 0 ? sumSoma / count : 0,
    avgRepetidas: repPairs > 0 ? sumRepetidas / repPairs : null,
    avgMaxSequencia: count > 0 ? sumMaxSeq / count : 0,
    topParitySplits,
    topRepeatCounts,
    rowStats,
    colStats,
  };
}

export function computeQuadrantStats(
  analysis: PeriodAnalysis,
  mode: GradeMode
): QuadrantStat[] {
  const totalQuads = mode * mode;
  const quads: QuadrantStat[] = Array.from({ length: totalQuads }, (_, q) => ({
    index: q,
    label: `Q${q + 1}`,
    cellCount: 0,
    totalHits: 0,
    avgPerDraw: 0,
    expectedPerDraw: 0,
    densityPct: 0,
    hitRatePerCell: 0,
    numbers: [],
  }));

  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    const q = getIndiceQuadranteGrade(n, mode);
    quads[q].cellCount++;
    quads[q].totalHits += analysis.numberStats[n].freq;
    quads[q].numbers.push(n);
  }

  for (const q of quads) {
    q.expectedPerDraw = (q.cellCount / TOTAL_NUMBERS) * DRAW_SIZE;
    if (analysis.drawCount > 0 && q.cellCount > 0) {
      q.avgPerDraw = q.totalHits / analysis.drawCount;
      q.densityPct = ((q.avgPerDraw - q.expectedPerDraw) / q.expectedPerDraw) * 100;
      q.hitRatePerCell = q.totalHits / (q.cellCount * analysis.drawCount);
    }
  }

  return quads;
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

function balanceScore(nums: number[]): number {
  let pares = 0;
  let baixas = 0;
  let mold = 0;
  const q = [0, 0, 0, 0];
  for (const n of nums) {
    if (n % 2 === 0) pares++;
    if (n < 50) baixas++;
    if (isMoldura(n)) mold++;
    q[getQuadrantePadrao(n)]++;
  }
  const pPen = Math.abs(pares - 25) * 6;
  const hPen = Math.abs(baixas - 25) * 6;
  const qPen = q.reduce((acc, v) => acc + Math.max(0, Math.abs(v - 12.5) - 0.5) * 5, 0);
  const mPen = mold >= 16 && mold <= 20 ? 0 : Math.abs(mold - 18) * 1.5;
  return pPen + hPen + qPen + mPen;
}

export function generateSmartGames(params: {
  strategyId: SmartStrategyId;
  count: number;
  analysis: PeriodAnalysis;
  draws: HistoricalDraw[];
  fixed?: Set<number>;
  excluded?: Set<number>;
  avoidLatestDraw?: boolean;
  filters?: GeneratorFilters;
}): GeneratedPatternGame[] {
  const {
    strategyId,
    count,
    analysis,
    draws,
    fixed = new Set<number>(),
    excluded = new Set<number>(),
    avoidLatestDraw = false,
    filters,
  } = params;

  const activeFilter = filters?.enabled ? filters : undefined;
  const latestDrawRefSet = draws.length > 0 ? new Set(draws[0].dezenas) : null;

  const latestSet =
    avoidLatestDraw && draws.length > 0 ? new Set(draws[0].dezenas) : new Set<number>();

  const effectiveExcluded = new Set<number>();
  excluded.forEach((n) => effectiveExcluded.add(n));
  latestSet.forEach((n) => {
    if (!fixed.has(n)) effectiveExcluded.add(n);
  });

  // Safety: never block so many numbers that fewer than 50 remain
  if (TOTAL_NUMBERS - effectiveExcluded.size < BET_SIZE) {
    latestSet.forEach((n) => {
      if (!excluded.has(n) && TOTAL_NUMBERS - effectiveExcluded.size < BET_SIZE) {
        effectiveExcluded.delete(n);
      }
    });
  }

  const fixedArr = Array.from(fixed).filter((n) => !effectiveExcluded.has(n));
  const fixedSet = new Set(fixedArr);
  const needed = Math.max(0, BET_SIZE - fixedArr.length);

  const stats = analysis.numberStats;
  const freqRange = Math.max(1, analysis.maxFreq - analysis.minFreq);
  const atrasoRange = Math.max(1, analysis.maxAtrasoAtual);

  const availStats = stats.filter(
    (s) => !fixedSet.has(s.num) && !effectiveExcluded.has(s.num)
  );

  const pickOne = (mode: SmartStrategyId, variantIdx: number): number[] => {
    if (needed === 0) return fixedArr.slice(0, BET_SIZE).sort((a, b) => a - b);

    if (mode === 'equilibrado-tendencia') {
      const weighted = availStats.map((s) => {
        const hot = (s.freq - analysis.minFreq) / freqRange;
        return { num: s.num, weight: 0.7 + hot * 2.4 };
      });
      let best = [...fixedArr, ...weightedSampleWithoutReplacement(weighted, needed)];
      let bestScore = balanceScore(best);
      for (let i = 0; i < 90; i++) {
        const cand = [
          ...fixedArr,
          ...weightedSampleWithoutReplacement(weighted, needed),
        ];
        const sc = balanceScore(cand);
        if (sc < bestScore) {
          bestScore = sc;
          best = cand;
          if (sc <= 1) break;
        }
      }
      return best.sort((a, b) => a - b);
    }

    if (mode === 'quentes' || mode === 'zero-espelho') {
      // Variant 0 picks very close to top-50 hot; subsequent variants add controlled jitter
      const sharpness = variantIdx === 0 ? 5.5 : 3.2;
      const weighted = availStats.map((s) => {
        const hot = (s.freq - analysis.minFreq) / freqRange;
        return { num: s.num, weight: Math.pow(0.2 + hot, sharpness) * 10 };
      });
      const picked = weightedSampleWithoutReplacement(weighted, needed);
      return [...fixedArr, ...picked].sort((a, b) => a - b);
    }

    if (mode === 'atrasadas') {
      const sharpness = variantIdx === 0 ? 4.2 : 2.6;
      const weighted = availStats.map((s) => {
        const due = s.atraso / atrasoRange;
        return { num: s.num, weight: Math.pow(0.2 + due, sharpness) * 10 };
      });
      let best = [...fixedArr, ...weightedSampleWithoutReplacement(weighted, needed)];
      let bestScore = balanceScore(best);
      for (let i = 0; i < 40; i++) {
        const cand = [
          ...fixedArr,
          ...weightedSampleWithoutReplacement(weighted, needed),
        ];
        const sc = balanceScore(cand);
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
        .slice(0, Math.min(availStats.length, Math.max(halfHot + 12, 42)));
      const pickedHot = weightedSampleWithoutReplacement(
        hotPool.map((s) => ({
          num: s.num,
          weight: 0.5 + ((s.freq - analysis.minFreq) / freqRange) * 3.5,
        })),
        halfHot
      );
      const hotSet = new Set(pickedHot);
      const dueAvail = availStats.filter((s) => !hotSet.has(s.num));
      const pickedDue = weightedSampleWithoutReplacement(
        dueAvail.map((s) => ({
          num: s.num,
          weight: 0.4 + (s.atraso / atrasoRange) * 4.0,
        })),
        halfDue
      );
      return [...fixedArr, ...pickedHot, ...pickedDue].sort((a, b) => a - b);
    }

    // 'zero-frias': focus strongly on cold numbers / high zeroScore
    const sharpness = variantIdx === 0 ? 5.2 : 3.0;
    const weighted = availStats.map((s) => {
      const cold = s.zeroScore / 100;
      return { num: s.num, weight: Math.pow(0.18 + cold, sharpness) * 12 };
    });
    const picked = weightedSampleWithoutReplacement(weighted, needed);
    return [...fixedArr, ...picked].sort((a, b) => a - b);
  };

  const results: GeneratedPatternGame[] = [];
  const meta = SMART_STRATEGIES.find((s) => s.id === strategyId)!;
  const seenSigs = new Set<string>();
  const stamp = Date.now();

  for (let i = 0; i < count; i++) {
    let nums = pickOne(strategyId, i);
    if (activeFilter) {
      let bestPen = scoreFilterDistance(nums, activeFilter, latestDrawRefSet);
      const maxSearch = strategyId === 'equilibrado-tendencia' ? 28 : 85;
      for (let t = 0; t < maxSearch && bestPen > 0; t++) {
        const cand = pickOne(strategyId, i + 1 + t);
        if (seenSigs.has(cand.join(','))) continue;
        const pen = scoreFilterDistance(cand, activeFilter, latestDrawRefSet);
        if (pen < bestPen) {
          bestPen = pen;
          nums = cand;
        }
      }
    }

    let tries = 0;
    while (seenSigs.has(nums.join(',')) && tries < 14) {
      nums = pickOne(strategyId, i + 1 + tries);
      tries++;
    }
    seenSigs.add(nums.join(','));

    const matchedMain = activeFilter
      ? passesGeneratorFilters(nums, activeFilter, latestDrawRefSet)
      : true;

    if (strategyId === 'zero-espelho') {
      const mirror = getEspelho(new Set(nums));
      results.push({
        id: `smart-${stamp}-${i}-p`,
        titulo: `Par ${i + 1}A · Quentes (Principal)`,
        strategyId,
        isMirror: false,
        isZeroTarget: false,
        nums,
        perf: evaluateGameOnDraws(nums, draws),
        matchedFilters: matchedMain,
      });
      results.push({
        id: `smart-${stamp}-${i}-e`,
        titulo: `Par ${i + 1}B · Frias (Espelho 0 pts)`,
        strategyId,
        isMirror: true,
        isZeroTarget: true,
        nums: mirror,
        perf: evaluateGameOnDraws(mirror, draws),
        matchedFilters: activeFilter
          ? passesGeneratorFilters(mirror, activeFilter, latestDrawRefSet)
          : true,
      });
    } else {
      results.push({
        id: `smart-${stamp}-${i}`,
        titulo: `${meta.label} #${i + 1}`,
        strategyId,
        isMirror: false,
        isZeroTarget: strategyId === 'zero-frias',
        nums,
        perf: evaluateGameOnDraws(nums, draws),
        matchedFilters: matchedMain,
      });
    }
  }

  return results;
}

/**
 * Builds a 50-number sample concentrating on the hottest OR coldest quadrants
 * of the given grid division mode (2x2, 3x3, 4x4, 5x5).
 */
export function generateQuadrantSample(
  quadStats: QuadrantStat[],
  direction: 'hot' | 'cold'
): { nums: number[]; usedLabels: string[] } {
  const ordered = [...quadStats].sort((a, b) =>
    direction === 'hot'
      ? b.densityPct - a.densityPct || b.totalHits - a.totalHits
      : a.densityPct - b.densityPct || a.totalHits - b.totalHits
  );

  // Pick enough top/bottom quadrants to cover at least 55-65 numbers for clean variation
  const selectedQuads: QuadrantStat[] = [];
  let capacity = 0;
  const targetCap = 60;

  for (const q of ordered) {
    selectedQuads.push(q);
    capacity += q.cellCount;
    if (capacity >= BET_SIZE && (capacity >= targetCap || selectedQuads.length >= 2)) {
      break;
    }
  }

  const pools = selectedQuads.map((q) => shuffle([...q.numbers]));
  const chosen = new Set<number>();
  let idx = 0;
  let guard = 0;
  while (chosen.size < BET_SIZE && guard < 600) {
    const pool = pools[idx % pools.length];
    if (pool.length > 0) {
      const next = pool.pop();
      if (next !== undefined) chosen.add(next);
    }
    idx++;
    guard++;
  }

  return {
    nums: Array.from(chosen).sort((a, b) => a - b),
    usedLabels: selectedQuads.map((q) => q.label),
  };
}

export interface ActiveStreakItem {
  num: number;
  streak: number; // consecutive most-recent contests where this number appeared
}

export interface NumberPairStat {
  a: number;
  b: number;
  count: number;
  pct: number;
}

export interface CompletedCycleSummary {
  cycleNumber: number;
  startConcurso: number;
  endConcurso: number;
  length: number;
}

export interface CyclePatternsAnalysis {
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
  recentCycles: CompletedCycleSummary[];
  activeStreaks: ActiveStreakItem[]; // streak >= 2
  topPairs: NumberPairStat[];
  pairWindowCount: number;
}

/**
 * Computes exact Lotomania cycles over full chronological history (oldest -> newest),
 * currently active consecutive hit streaks (2+ contests in a row),
 * and top co-occurring pairs inside the selected analysis window.
 * Both inputs are sorted newest-first (index 0 = most recent draw).
 */
export function computeCycleAndPatterns(
  allDraws: HistoricalDraw[],
  windowDraws: HistoricalDraw[]
): CyclePatternsAnalysis {
  // 1. Chronological cycle tracking over allDraws
  const seen = new Uint8Array(TOTAL_NUMBERS);
  let seenCount = 0;
  let cycleNumber = 1;
  let cycleStartConcurso: number | null = null;
  let cycleStartDate = '';
  let drawsInCycle = 0;
  let justClosed = false;

  const completed: CompletedCycleSummary[] = [];

  for (let i = allDraws.length - 1; i >= 0; i--) {
    const draw = allDraws[i];
    if (drawsInCycle === 0) {
      cycleStartConcurso = draw.concurso;
      cycleStartDate = draw.data;
    }
    drawsInCycle++;
    for (const n of draw.dezenas) {
      if (n >= 0 && n < TOTAL_NUMBERS && seen[n] === 0) {
        seen[n] = 1;
        seenCount++;
      }
    }
    if (seenCount === TOTAL_NUMBERS) {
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
    for (let n = 0; n < TOTAL_NUMBERS; n++) {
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

  // 2. Active consecutive hit streaks starting from most recent draw (index 0)
  const activeStreaks: ActiveStreakItem[] = [];
  if (allDraws.length >= 2) {
    const latest = allDraws[0].dezenas;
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

  // 3. Top co-occurring pairs inside windowDraws
  const pairCounts = new Int32Array(TOTAL_NUMBERS * TOTAL_NUMBERS);
  for (const d of windowDraws) {
    const arr = d.dezenas;
    const len = arr.length;
    for (let i = 0; i < len; i++) {
      const a = arr[i];
      const base = a * TOTAL_NUMBERS;
      for (let j = i + 1; j < len; j++) {
        pairCounts[base + arr[j]]++;
      }
    }
  }

  const topPairs: NumberPairStat[] = [];
  const wCount = windowDraws.length;
  if (wCount > 0) {
    let minKeep = 1;
    for (let a = 0; a < TOTAL_NUMBERS; a++) {
      const base = a * TOTAL_NUMBERS;
      for (let b = a + 1; b < TOTAL_NUMBERS; b++) {
        const c = pairCounts[base + b];
        if (c < minKeep) continue;
        if (topPairs.length < 10) {
          topPairs.push({ a, b, count: c, pct: (c / wCount) * 100 });
          if (topPairs.length === 10) {
            topPairs.sort((x, y) => y.count - x.count || x.a - y.a || x.b - y.b);
            minKeep = topPairs[topPairs.length - 1].count;
          }
        } else if (c > topPairs[topPairs.length - 1].count) {
          topPairs[topPairs.length - 1] = { a, b, count: c, pct: (c / wCount) * 100 };
          topPairs.sort((x, y) => y.count - x.count || x.a - y.a || x.b - y.b);
          minKeep = topPairs[topPairs.length - 1].count;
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
    appearedCount: justClosed ? TOTAL_NUMBERS : seenCount,
    missingNumbers,
    justClosed,
    completedCyclesCount: completed.length,
    avgCycleLength,
    minCycleLength,
    maxCycleLength,
    recentCycles: completed.slice(-4).reverse(),
    activeStreaks,
    topPairs,
    pairWindowCount: wCount,
  };
}

