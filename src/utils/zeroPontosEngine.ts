import type { HistoricalDraw } from './analyzer';
import { analyzeDraws } from './analyzer';
import {
  BET_SIZE,
  DRAW_SIZE,
  TOTAL_NUMBERS,
  formatNum,
  getQuadrantePadrao,
  isMoldura,
  isPrimo,
} from './lotomania';

export type ZeroAdvancedStrategyId =
  | 'estatistica'
  | 'exclusao'
  | 'genetico'
  | 'diversificacao'
  | 'combinada';

export interface ZeroAdvancedStrategyMeta {
  id: ZeroAdvancedStrategyId;
  label: string;
  shortLabel: string;
  objetivo: string;
  descricao: string;
}

export const ZERO_ADVANCED_STRATEGIES: ZeroAdvancedStrategyMeta[] = [
  {
    id: 'estatistica',
    label: 'Estatística fria e atraso',
    shortLabel: 'Estatística',
    objetivo: 'Baixa incidência',
    descricao:
      'Combina frequência histórica baixa, intervalos de ausência e exclusão opcional dos últimos sorteios.',
  },
  {
    id: 'exclusao',
    label: 'Motor de exclusão complementar',
    shortLabel: 'Exclusão',
    objetivo: 'Conjunto B quente',
    descricao:
      'Isola as 50 dezenas com maior concentração esperada de acertos no Conjunto B para jogar o Conjunto A complementar.',
  },
  {
    id: 'genetico',
    label: 'Algoritmo genético multiobjetivo',
    shortLabel: 'Genético',
    objetivo: 'Evolução balanceada',
    descricao:
      'Evolui populações de 50 dezenas otimizando 0/1/2 acertos, diversidade genética e validação fora da amostra.',
  },
  {
    id: 'diversificacao',
    label: 'Diversificação máxima (baixa sobreposição)',
    shortLabel: 'Diversificação',
    objetivo: 'Carteira espaçada',
    descricao:
      'Distribui dezenas entre faixas e quadrantes reduzindo sobreposição entre jogos e complementos.',
  },
  {
    id: 'combinada',
    label: 'Estratégia combinada (híbrida)',
    shortLabel: 'Combinada',
    objetivo: 'Equilíbrio total',
    descricao:
      'Mescla escore estatístico 0 pontos, exclusão complementar e controle de dispersão numérica.',
  },
];

export interface SetDistribution {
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
  decis: number[]; // 10 buckets (00-09 .. 90-99)
  maxDecilCount: number;
  maxQuadrantCount: number;
}

export interface ZeroNumberIndicator {
  num: number;
  freqTotal: number;
  freq10: number;
  freq20: number;
  freq50: number;
  freq100: number;
  freqWindow: number;
  pctWindow: number;
  atrasoAtual: number;
  maxAtraso: number;
  intervaloMedioAusencia: number;
  repeticoesConsecutivas: number;
  saiuUltimo: boolean;
  zeroScore: number;
}

export interface RangeBucketStat {
  index: number;
  label: string;
  totalHits: number;
  avgPerDraw: number;
  pctOfTotal: number;
}

export interface ZeroDetailedStats {
  totalDrawCount: number;
  windowDrawCount: number;
  indicators: ZeroNumberIndicator[];
  rangeDistribution: RangeBucketStat[];
  parityDistribution: { label: string; count: number; pct: number }[];
  repeatDistribution: { repeats: number; count: number; pct: number }[];
  avgPares: number;
  avgImpares: number;
  avgRepeticoes: number;
  avgIntervaloMedio: number;
}

export interface ZeroSplitEval {
  drawCount: number;
  zeroHits: number;
  hit1: number;
  hit2: number;
  hit3: number;
  hit4Plus: number;
  avgHits: number;
  minHits: number;
  maxHits: number;
  zeroRatePct: number;
  hitCounts: number[]; // 0..20
}

export interface ZeroEngineGame {
  id: string;
  titulo: string;
  strategyId: ZeroAdvancedStrategyId;
  strategyLabel: string;
  nums: number[]; // Conjunto A (50 dezenas marcadas)
  complementNums: number[]; // Conjunto B (50 dezenas complementares)
  distribution: SetDistribution;
  complementDistribution: SetDistribution;
  eval: ZeroSplitEval;
  outOfSampleEval: ZeroSplitEval;
  diversityPct: number; // 0..100 average distance from other games in same batch
  isMirror?: boolean;
}

export interface GAWeights {
  zeroHits: number; // e.g. 0.30
  lowHits: number; // e.g. 0.20 (1, 2, 3 hits)
  diversity: number; // e.g. 0.20
  outOfSample: number; // e.g. 0.20
  stability: number; // e.g. 0.10
}

export interface GeneticAlgorithmConfig {
  populationSize: number; // 16..120
  generations: number; // 5..150
  mutationRate: number; // 0.02..0.50
  crossoverRate: number; // 0.30..0.95
  selectionMethod: 'torneio' | 'roleta';
  elitismCount: number; // 1..10
  diversityTarget: number; // 0.15..0.60
  weights: GAWeights;
  outputCount: number; // 1..20
  fixedNums: number[];
  blockedNums: number[];
  balanceQuadrants: boolean;
}

export interface GAProgress {
  generation: number;
  totalGenerations: number;
  bestFitness: number;
  bestZeroCount: number;
  bestOutOfSampleAvg: number;
  avgDiversityPct: number;
}

export interface GAResult {
  games: ZeroEngineGame[];
  generationsCompleted: number;
  cancelled: boolean;
  bestFitness: number;
  avgDiversityPct: number;
  trainDrawCount: number;
  validationDrawCount: number;
}

export interface WalkForwardConfig {
  totalTestDraws: number;
  trainWindowSize: number;
  gamesPerStep: number;
  strategies: ZeroAdvancedStrategyId[];
  excludeRecentDraws: 0 | 1 | 2;
  balanceQuadrants: boolean;
}

export interface WalkForwardProgress {
  completedSteps: number;
  totalSteps: number;
  currentStrategy: ZeroAdvancedStrategyId;
}

export interface WalkForwardStrategyResult {
  strategyId: ZeroAdvancedStrategyId;
  label: string;
  drawsTested: number;
  gamesTested: number;
  zeroHits: number;
  hit1: number;
  hit2: number;
  hit3: number;
  hit4Plus: number;
  avgHits: number;
  bestMinHits: number;
  worstMaxHits: number;
  zeroRatePct: number;
  lowHitsRatePct: number; // 0..2 hits %
  trainZeroRatePct: number;
  trainAvgHits: number;
  recentSteps: {
    concurso: number;
    data: string;
    minHits: number;
    maxHits: number;
    avgHits: number;
    zerosInStep: number;
  }[];
}

export interface WalkForwardReport {
  drawsTested: number;
  trainWindowSize: number;
  gamesPerStep: number;
  cancelled: boolean;
  results: WalkForwardStrategyResult[];
  elapsedMs: number;
}

export interface PortfolioResult {
  games: ZeroEngineGame[];
  requestedSize: number;
  avgOverlap: number;
  maxOverlap: number;
  avgComplementOverlap: number;
  diversityPct: number;
  strategyBreakdown: { strategyId: ZeroAdvancedStrategyId; label: string; count: number }[];
}

export interface ZeroExecutionRecord {
  id: string;
  timestamp: string;
  tipo: 'geracao' | 'genetico' | 'simulacao' | 'portfolio' | 'comparativo';
  strategyLabel: string;
  paramsSummary: string;
  gamesCount: number;
  drawsAnalyzed: number;
  zeroHitsFound: number;
  validationRatePct: number;
  avgHits: number;
  sampleGames: { titulo: string; nums: number[] }[];
}

const HISTORY_STORAGE_KEY = 'lotomania_zero_pontos_execution_history_v1';
const MAX_EXECUTION_HISTORY = 30;

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Exact 50-number complement (or 100 - N complement for any pool size).
 */
export function buildComplement(nums: number[]): number[] {
  const present = new Uint8Array(TOTAL_NUMBERS);
  for (let i = 0; i < nums.length; i++) {
    const n = nums[i];
    if (n >= 0 && n < TOTAL_NUMBERS) present[n] = 1;
  }
  const comp: number[] = [];
  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    if (present[n] === 0) comp.push(n);
  }
  return comp;
}

/**
 * Strict mathematical validation of official Lotomania 0-point complementary sets.
 */
export function validateZeroGameInvariant(
  marked: number[],
  complement: number[]
): { valid: boolean; reason?: string } {
  if (marked.length !== BET_SIZE) {
    return { valid: false, reason: `Conjunto A tem ${marked.length} dezenas (esperado 50).` };
  }
  if (complement.length !== BET_SIZE) {
    return {
      valid: false,
      reason: `Conjunto B tem ${complement.length} dezenas (esperado 50).`,
    };
  }
  const seenA = new Uint8Array(TOTAL_NUMBERS);
  const seenB = new Uint8Array(TOTAL_NUMBERS);
  for (const n of marked) {
    if (!Number.isInteger(n) || n < 0 || n >= TOTAL_NUMBERS) {
      return { valid: false, reason: `Dezena inválida em A: ${n}` };
    }
    if (seenA[n]) return { valid: false, reason: `Duplicata em A: ${n}` };
    seenA[n] = 1;
  }
  for (const n of complement) {
    if (!Number.isInteger(n) || n < 0 || n >= TOTAL_NUMBERS) {
      return { valid: false, reason: `Dezena inválida em B: ${n}` };
    }
    if (seenB[n]) return { valid: false, reason: `Duplicata em B: ${n}` };
    if (seenA[n]) return { valid: false, reason: `Sobreposição entre A e B na dezena ${n}` };
    seenB[n] = 1;
  }
  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    if (seenA[n] + seenB[n] !== 1) {
      return { valid: false, reason: `Universo 00-99 incompleto na dezena ${n}` };
    }
  }
  return { valid: true };
}

export function countHitsBetweenSets(gameNums: number[], drawDezenas: number[]): number {
  const mask = new Uint8Array(TOTAL_NUMBERS);
  for (let i = 0; i < gameNums.length; i++) {
    mask[gameNums[i]] = 1;
  }
  let hits = 0;
  for (let i = 0; i < drawDezenas.length; i++) {
    if (mask[drawDezenas[i]]) hits++;
  }
  return hits;
}

export function computeSetDistribution(nums: number[]): SetDistribution {
  let pares = 0;
  let baixas = 0;
  let moldura = 0;
  let primos = 0;
  let soma = 0;
  const quadrantes: [number, number, number, number] = [0, 0, 0, 0];
  const decis = new Array<number>(10).fill(0);

  for (let i = 0; i < nums.length; i++) {
    const n = nums[i];
    if (n % 2 === 0) pares++;
    if (n < 50) baixas++;
    if (isMoldura(n)) moldura++;
    if (isPrimo(n)) primos++;
    soma += n;
    quadrantes[getQuadrantePadrao(n)]++;
    decis[Math.floor(n / 10)]++;
  }

  return {
    total: nums.length,
    pares,
    impares: nums.length - pares,
    baixas,
    altas: nums.length - baixas,
    moldura,
    miolo: nums.length - moldura,
    primos,
    soma,
    quadrantes,
    decis,
    maxDecilCount: Math.max(...decis),
    maxQuadrantCount: Math.max(...quadrantes),
  };
}

export function evaluateGameAgainstDraws(
  nums: number[],
  draws: HistoricalDraw[]
): ZeroSplitEval {
  const hitCounts = new Array<number>(DRAW_SIZE + 1).fill(0);
  if (draws.length === 0 || nums.length === 0) {
    return {
      drawCount: 0,
      zeroHits: 0,
      hit1: 0,
      hit2: 0,
      hit3: 0,
      hit4Plus: 0,
      avgHits: 0,
      minHits: 0,
      maxHits: 0,
      zeroRatePct: 0,
      hitCounts,
    };
  }

  const mask = new Uint8Array(TOTAL_NUMBERS);
  for (let i = 0; i < nums.length; i++) mask[nums[i]] = 1;

  let sumHits = 0;
  let minHits = DRAW_SIZE;
  let maxHits = 0;

  for (let d = 0; d < draws.length; d++) {
    const dez = draws[d].dezenas;
    let hits = 0;
    for (let k = 0; k < dez.length; k++) {
      hits += mask[dez[k]];
    }
    hitCounts[hits]++;
    sumHits += hits;
    if (hits < minHits) minHits = hits;
    if (hits > maxHits) maxHits = hits;
  }

  const zeroHits = hitCounts[0];
  const hit1 = hitCounts[1];
  const hit2 = hitCounts[2];
  const hit3 = hitCounts[3];
  const hit4Plus = draws.length - zeroHits - hit1 - hit2 - hit3;

  return {
    drawCount: draws.length,
    zeroHits,
    hit1,
    hit2,
    hit3,
    hit4Plus,
    avgHits: sumHits / draws.length,
    minHits,
    maxHits,
    zeroRatePct: (zeroHits / draws.length) * 100,
    hitCounts,
  };
}

export function computePairwiseOverlapStats(games: number[][]): {
  avgOverlap: number;
  maxOverlap: number;
  minOverlap: number;
  avgDiversityPct: number;
} {
  if (games.length <= 1) {
    return { avgOverlap: 0, maxOverlap: 0, minOverlap: 0, avgDiversityPct: 100 };
  }
  const masks = games.map((g) => {
    const m = new Uint8Array(TOTAL_NUMBERS);
    for (let i = 0; i < g.length; i++) m[g[i]] = 1;
    return m;
  });

  let sumOverlap = 0;
  let pairs = 0;
  let maxOverlap = 0;
  let minOverlap = BET_SIZE;

  for (let i = 0; i < masks.length; i++) {
    for (let j = i + 1; j < masks.length; j++) {
      let overlap = 0;
      const a = masks[i];
      const b = masks[j];
      for (let n = 0; n < TOTAL_NUMBERS; n++) {
        overlap += a[n] & b[n];
      }
      sumOverlap += overlap;
      pairs++;
      if (overlap > maxOverlap) maxOverlap = overlap;
      if (overlap < minOverlap) minOverlap = overlap;
    }
  }

  const avgOverlap = pairs > 0 ? sumOverlap / pairs : 0;
  const avgDiversityPct = Math.max(0, Math.min(100, (1 - avgOverlap / BET_SIZE) * 100));

  return { avgOverlap, maxOverlap, minOverlap, avgDiversityPct };
}

function computePerGameDiversity(games: number[][]): number[] {
  if (games.length <= 1) return games.map(() => 100);
  const masks = games.map((g) => {
    const m = new Uint8Array(TOTAL_NUMBERS);
    for (let i = 0; i < g.length; i++) m[g[i]] = 1;
    return m;
  });

  return masks.map((a, idx) => {
    let totalOverlap = 0;
    for (let j = 0; j < masks.length; j++) {
      if (idx === j) continue;
      const b = masks[j];
      let overlap = 0;
      for (let n = 0; n < TOTAL_NUMBERS; n++) {
        overlap += a[n] & b[n];
      }
      totalOverlap += overlap;
    }
    const avgOverlap = totalOverlap / (masks.length - 1);
    return Math.max(0, Math.min(100, (1 - avgOverlap / BET_SIZE) * 100));
  });
}

/**
 * Computes full individual statistics for all 100 numbers across historical, 10/20/50/100,
 * and active windows, including average absence interval and consecutive draw repetitions.
 * Expects both arrays sorted newest-first (index 0 = latest draw).
 */
export function computeZeroDetailedStats(
  allDraws: HistoricalDraw[],
  windowDraws: HistoricalDraw[]
): ZeroDetailedStats {
  const totalCount = allDraws.length;
  const winCount = windowDraws.length;

  const freqTotal = new Int32Array(TOTAL_NUMBERS);
  const freq10 = new Int32Array(TOTAL_NUMBERS);
  const freq20 = new Int32Array(TOTAL_NUMBERS);
  const freq50 = new Int32Array(TOTAL_NUMBERS);
  const freq100 = new Int32Array(TOTAL_NUMBERS);
  const freqWin = new Int32Array(TOTAL_NUMBERS);
  const atraso = new Int32Array(TOTAL_NUMBERS).fill(totalCount);
  const maxAtraso = new Int32Array(TOTAL_NUMBERS);
  const lastSeenIdx = new Int32Array(TOTAL_NUMBERS).fill(-1);
  const gapSums = new Int32Array(TOTAL_NUMBERS);
  const gapCounts = new Int32Array(TOTAL_NUMBERS);
  const consecutiveRepeats = new Int32Array(TOTAL_NUMBERS);

  // Scan allDraws for historical total, 10/20/50/100, current delay, and mean absence interval
  let prevSetAll: Uint8Array | null = null;
  for (let i = 0; i < totalCount; i++) {
    const dez = allDraws[i].dezenas;
    const curSet = new Uint8Array(TOTAL_NUMBERS);
    for (let k = 0; k < dez.length; k++) {
      const n = dez[k];
      if (n < 0 || n >= TOTAL_NUMBERS) continue;
      curSet[n] = 1;
      freqTotal[n]++;
      if (i < 10) freq10[n]++;
      if (i < 20) freq20[n]++;
      if (i < 50) freq50[n]++;
      if (i < 100) freq100[n]++;

      if (atraso[n] === totalCount) {
        atraso[n] = i;
      }
      if (lastSeenIdx[n] !== -1) {
        const gap = i - lastSeenIdx[n] - 1;
        gapSums[n] += gap;
        gapCounts[n]++;
        if (gap > maxAtraso[n]) maxAtraso[n] = gap;
      } else if (i > maxAtraso[n]) {
        maxAtraso[n] = i;
      }
      lastSeenIdx[n] = i;
    }
    if (prevSetAll) {
      for (let n = 0; n < TOTAL_NUMBERS; n++) {
        if (curSet[n] && prevSetAll[n]) consecutiveRepeats[n]++;
      }
    }
    prevSetAll = curSet;
  }

  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    const tailGap = lastSeenIdx[n] === -1 ? totalCount : totalCount - 1 - lastSeenIdx[n];
    if (tailGap > maxAtraso[n]) maxAtraso[n] = tailGap;
  }

  // Scan windowDraws for window frequency, range distribution, parity, and draw-to-draw repeats
  const rangeHits = new Int32Array(10);
  const parityMap = new Map<string, number>();
  const repeatMap = new Map<number, number>();
  let sumPares = 0;
  let sumRepeats = 0;
  let repeatPairs = 0;

  let prevWinMask: Uint8Array | null = null;
  for (let i = 0; i < winCount; i++) {
    const dez = windowDraws[i].dezenas;
    const curWinMask = new Uint8Array(TOTAL_NUMBERS);
    let pares = 0;
    for (let k = 0; k < dez.length; k++) {
      const n = dez[k];
      if (n < 0 || n >= TOTAL_NUMBERS) continue;
      curWinMask[n] = 1;
      freqWin[n]++;
      rangeHits[Math.floor(n / 10)]++;
      if (n % 2 === 0) pares++;
    }
    sumPares += pares;
    const pKey = `${pares}P / ${DRAW_SIZE - pares}I`;
    parityMap.set(pKey, (parityMap.get(pKey) ?? 0) + 1);

    if (prevWinMask) {
      let rep = 0;
      for (let n = 0; n < TOTAL_NUMBERS; n++) {
        if (curWinMask[n] && prevWinMask[n]) rep++;
      }
      sumRepeats += rep;
      repeatPairs++;
      repeatMap.set(rep, (repeatMap.get(rep) ?? 0) + 1);
    }
    prevWinMask = curWinMask;
  }

  const maxWinFreq = winCount > 0 ? Math.max(...freqWin) : 0;
  const minWinFreq = winCount > 0 ? Math.min(...freqWin) : 0;
  const freqRange = Math.max(1, maxWinFreq - minWinFreq);
  const latestSet = totalCount > 0 ? new Set(allDraws[0].dezenas) : new Set<number>();

  let sumIntervalo = 0;
  const indicators: ZeroNumberIndicator[] = Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
    const fw = freqWin[n];
    const pctWindow = winCount > 0 ? (fw / winCount) * 100 : 0;
    const meanGap =
      gapCounts[n] > 0
        ? gapSums[n] / gapCounts[n]
        : totalCount > 0
          ? totalCount
          : 4;
    sumIntervalo += meanGap;
    const coldNorm = winCount > 0 ? (maxWinFreq - fw) / freqRange : 0.5;
    const saiuUltimo = latestSet.has(n);
    const recencyFactor = saiuUltimo ? 1 : atraso[n] === 1 ? 0.55 : 0.25;
    const zeroScore = Math.round((coldNorm * 0.78 + recencyFactor * 0.22) * 100);

    return {
      num: n,
      freqTotal: freqTotal[n],
      freq10: freq10[n],
      freq20: freq20[n],
      freq50: freq50[n],
      freq100: freq100[n],
      freqWindow: fw,
      pctWindow,
      atrasoAtual: atraso[n],
      maxAtraso: maxAtraso[n],
      intervaloMedioAusencia: meanGap,
      repeticoesConsecutivas: consecutiveRepeats[n],
      saiuUltimo,
      zeroScore,
    };
  });

  const totalRangeHits = rangeHits.reduce((a, b) => a + b, 0);
  const rangeDistribution: RangeBucketStat[] = Array.from({ length: 10 }, (_, idx) => {
    const start = String(idx * 10).padStart(2, '0');
    const end = String(idx * 10 + 9).padStart(2, '0');
    return {
      index: idx,
      label: `${start}–${end}`,
      totalHits: rangeHits[idx],
      avgPerDraw: winCount > 0 ? rangeHits[idx] / winCount : 0,
      pctOfTotal: totalRangeHits > 0 ? (rangeHits[idx] / totalRangeHits) * 100 : 10,
    };
  });

  const parityDistribution = Array.from(parityMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, count]) => ({
      label,
      count,
      pct: winCount > 0 ? (count / winCount) * 100 : 0,
    }));

  const repeatDistribution = Array.from(repeatMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([repeats, count]) => ({
      repeats,
      count,
      pct: repeatPairs > 0 ? (count / repeatPairs) * 100 : 0,
    }));

  return {
    totalDrawCount: totalCount,
    windowDrawCount: winCount,
    indicators,
    rangeDistribution,
    parityDistribution,
    repeatDistribution,
    avgPares: winCount > 0 ? sumPares / winCount : 10,
    avgImpares: winCount > 0 ? DRAW_SIZE - sumPares / winCount : 10,
    avgRepeticoes: repeatPairs > 0 ? sumRepeats / repeatPairs : 4,
    avgIntervaloMedio: sumIntervalo / TOTAL_NUMBERS,
  };
}

/**
 * Generates candidate games for any of the 5 advanced zero-point strategies.
 * Used both interactively and inside the Walk-Forward simulator (zero data leakage).
 */
export function generateZeroStrategyGames(params: {
  strategyId: ZeroAdvancedStrategyId;
  count: number;
  draws: HistoricalDraw[];
  fixedNums?: number[];
  blockedNums?: number[];
  balanceQuadrants?: boolean;
  validationDraws?: HistoricalDraw[];
}): ZeroEngineGame[] {
  const {
    strategyId,
    count,
    draws,
    fixedNums = [],
    blockedNums = [],
    balanceQuadrants = true,
    validationDraws,
  } = params;

  const evalDraws = draws;
  const splitIdx = Math.max(1, Math.floor(draws.length * 0.3));
  const oosDraws =
    validationDraws ?? (draws.length >= 10 ? draws.slice(0, splitIdx) : draws);
  const trainDraws =
    !validationDraws && draws.length >= 10 ? draws.slice(splitIdx) : draws;

  const analysis = analyzeDraws(trainDraws);
  const detailed = computeZeroDetailedStats(trainDraws, trainDraws);

  const blockedSet = new Set(blockedNums.filter((n) => n >= 0 && n < TOTAL_NUMBERS));
  const cleanFixed = Array.from(new Set(fixedNums))
    .filter((n) => n >= 0 && n < TOTAL_NUMBERS && !blockedSet.has(n))
    .slice(0, BET_SIZE);

  // Build ranking based on strategy
  const ranked = (() => {
    const stats = [...analysis.numberStats];
    if (strategyId === 'estatistica') {
      // Low freq + mean absence interval alignment + cold zeroScore
      return stats
        .sort((a, b) => {
          const indA = detailed.indicators[a.num];
          const indB = detailed.indicators[b.num];
          const scoreA = a.zeroScore + (indA.atrasoAtual > indA.intervaloMedioAusencia ? -8 : 6);
          const scoreB = b.zeroScore + (indB.atrasoAtual > indB.intervaloMedioAusencia ? -8 : 6);
          return scoreB - scoreA || a.freq - b.freq;
        })
        .map((s) => s.num);
    }
    if (strategyId === 'exclusao') {
      // Sort hottest to EXCLUDE (put them in Conjunto B), so we pick from the tail (coldest)
      return [...analysis.coldest].map((s) => s.num);
    }
    if (strategyId === 'diversificacao') {
      // Interleave across deciles & quadrants prioritizing low frequency
      const buckets: number[][] = Array.from({ length: 10 }, () => []);
      for (const s of analysis.bestForZero) {
        buckets[Math.floor(s.num / 10)].push(s.num);
      }
      const order: number[] = [];
      let added = true;
      while (added) {
        added = false;
        for (let b = 0; b < 10; b++) {
          const next = buckets[b].shift();
          if (next !== undefined) {
            order.push(next);
            added = true;
          }
        }
      }
      return order;
    }
    // combinada / genetico fallback fast seed
    return analysis.bestForZero.map((s) => s.num);
  })();

  const rawGames: number[][] = [];
  const seenSigs = new Set<string>();
  const meta = ZERO_ADVANCED_STRATEGIES.find((s) => s.id === strategyId)!;

  for (let i = 0; i < count; i++) {
    const chosen = new Set<number>(cleanFixed);
    const candidates = ranked.filter((n) => !chosen.has(n) && !blockedSet.has(n));

    // Controlled jitter across the top-68 window to keep games distinct yet aligned with strategy
    const topPool = candidates.slice(0, Math.min(candidates.length, 68 + (i % 15)));
    const shuffled = [...topPool];
    const jitterStart = i === 0 ? shuffled.length : Math.min(shuffled.length, 72);
    for (let j = jitterStart - 1; j > 0; j--) {
      const k = Math.floor(Math.random() * (j + 1));
      const tmp = shuffled[j];
      shuffled[j] = shuffled[k];
      shuffled[k] = tmp;
    }

    const qCounts = [0, 0, 0, 0];
    chosen.forEach((n) => qCounts[getQuadrantePadrao(n)]++);
    const qCaps = [12, 12, 12, 12];
    qCaps[i % 4] = 13;
    qCaps[(i + 1) % 4] = 13;

    // For diversification strategy, also cap deciles at max 6 when possible
    const decilCounts = new Array<number>(10).fill(0);
    chosen.forEach((n) => decilCounts[Math.floor(n / 10)]++);

    for (const n of shuffled) {
      if (chosen.size >= BET_SIZE) break;
      if (balanceQuadrants && qCounts[getQuadrantePadrao(n)] >= qCaps[getQuadrantePadrao(n)]) {
        continue;
      }
      if (strategyId === 'diversificacao' && decilCounts[Math.floor(n / 10)] >= 6) {
        continue;
      }
      chosen.add(n);
      qCounts[getQuadrantePadrao(n)]++;
      decilCounts[Math.floor(n / 10)]++;
    }

    for (const n of shuffled) {
      if (chosen.size >= BET_SIZE) break;
      chosen.add(n);
    }
    for (const n of ranked) {
      if (chosen.size >= BET_SIZE) break;
      if (!blockedSet.has(n)) chosen.add(n);
    }
    // Ultimate safety if blockedSet left < 50 numbers
    for (let n = 0; n < TOTAL_NUMBERS && chosen.size < BET_SIZE; n++) {
      chosen.add(n);
    }

    let sorted = Array.from(chosen).sort((a, b) => a - b);
    let sig = sorted.join(',');
    let tries = 0;
    while (seenSigs.has(sig) && tries < 8) {
      // Swap 2 random non-fixed numbers to avoid exact duplicates
      const mutable = sorted.filter((n) => !cleanFixed.includes(n));
      const rest = ranked.filter((n) => !chosen.has(n) && !blockedSet.has(n));
      if (mutable.length > 0 && rest.length > 0) {
        const drop = mutable[Math.floor(Math.random() * mutable.length)];
        const add = rest[Math.floor(Math.random() * Math.min(rest.length, 20))];
        chosen.delete(drop);
        chosen.add(add);
        sorted = Array.from(chosen).sort((a, b) => a - b);
        sig = sorted.join(',');
      }
      tries++;
    }
    seenSigs.add(sig);
    rawGames.push(sorted);
  }

  const diversities = computePerGameDiversity(rawGames);
  const stamp = Date.now();

  return rawGames.map((nums, idx) => {
    const complementNums = buildComplement(nums);
    return {
      id: `zadv-${strategyId}-${stamp}-${idx}`,
      titulo: `${meta.shortLabel} #${idx + 1}`,
      strategyId,
      strategyLabel: meta.label,
      nums,
      complementNums,
      distribution: computeSetDistribution(nums),
      complementDistribution: computeSetDistribution(complementNums),
      eval: evaluateGameAgainstDraws(nums, evalDraws),
      outOfSampleEval: evaluateGameAgainstDraws(nums, oosDraws),
      diversityPct: diversities[idx] ?? 100,
    };
  });
}

/**
 * Generates Exclusion Engine candidates: builds 50-number excluded sets (Conjunto B)
 * and automatically derives the playable 50-number Conjunto A complement.
 */
export function generateExclusionEngineSets(params: {
  draws: HistoricalDraw[];
  fixedNums?: number[];
  blockedNums?: number[];
  manualExcludedSet?: number[];
}): {
  sets: ZeroEngineGame[];
  pairwiseStats: ReturnType<typeof computePairwiseOverlapStats>;
} {
  const { draws, fixedNums = [], blockedNums = [], manualExcludedSet } = params;
  const analysis = analyzeDraws(draws);
  const splitIdx = Math.max(1, Math.floor(draws.length * 0.3));
  const oosDraws = draws.length >= 10 ? draws.slice(0, splitIdx) : draws;

  const blockedSet = new Set(blockedNums);
  const fixedSet = new Set(fixedNums.filter((n) => !blockedSet.has(n)));

  const buildFromExcluded = (
    excludedOrder: number[],
    titulo: string,
    strategyLabel: string
  ): ZeroEngineGame => {
    // Conjunto B = 50 excluded numbers (avoid placing user's fixedNums in B, prefer placing blockedNums in B)
    const setB = new Set<number>();
    for (const b of blockedSet) {
      if (setB.size < BET_SIZE && !fixedSet.has(b)) setB.add(b);
    }
    for (const n of excludedOrder) {
      if (setB.size >= BET_SIZE) break;
      if (!fixedSet.has(n)) setB.add(n);
    }
    for (let n = 0; n < TOTAL_NUMBERS && setB.size < BET_SIZE; n++) {
      if (!fixedSet.has(n)) setB.add(n);
    }
    for (let n = 0; n < TOTAL_NUMBERS && setB.size < BET_SIZE; n++) {
      setB.add(n);
    }

    const complementNums = Array.from(setB).sort((a, b) => a - b); // Conjunto B (excluídas)
    const nums = buildComplement(complementNums); // Conjunto A (50 jogadas)

    return {
      id: `excl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      titulo,
      strategyId: 'exclusao',
      strategyLabel,
      nums,
      complementNums,
      distribution: computeSetDistribution(nums),
      complementDistribution: computeSetDistribution(complementNums),
      eval: evaluateGameAgainstDraws(nums, draws),
      outOfSampleEval: evaluateGameAgainstDraws(nums, oosDraws),
      diversityPct: 100,
    };
  };

  const candidates: ZeroEngineGame[] = [
    buildFromExcluded(
      analysis.hottest.map((s) => s.num),
      'Exclusão #1 · Top 50 Quentes no Conjunto B',
      'Exclusão quentes'
    ),
    buildFromExcluded(
      [...analysis.numberStats]
        .sort((a, b) => a.zeroScore - b.zeroScore || b.freq - a.freq)
        .map((s) => s.num),
      'Exclusão #2 · Reversão de Repetições em B',
      'Exclusão reversão'
    ),
    buildFromExcluded(
      analysis.mostOverdue.map((s) => s.num),
      'Exclusão #3 · Atrasadas Concentradas em B',
      'Exclusão atrasadas'
    ),
    buildFromExcluded(
      (() => {
        // Balanced exclusion: 12-13 per quadrant of hottest
        const buckets: number[][] = [[], [], [], []];
        for (const s of analysis.hottest) buckets[getQuadrantePadrao(s.num)].push(s.num);
        const order: number[] = [];
        for (let r = 0; r < 25; r++) {
          for (let q = 0; q < 4; q++) {
            if (buckets[q][r] !== undefined) order.push(buckets[q][r]);
          }
        }
        return order;
      })(),
      'Exclusão #4 · Quadrantes Balanceados em B',
      'Exclusão balanceada'
    ),
  ];

  if (manualExcludedSet && manualExcludedSet.length === BET_SIZE) {
    const comp = [...manualExcludedSet].sort((a, b) => a - b);
    const nums = buildComplement(comp);
    candidates.unshift({
      id: `excl-manual-${Date.now()}`,
      titulo: 'Exclusão Manual · 50 Excluídas → 50 Jogadas',
      strategyId: 'exclusao',
      strategyLabel: 'Exclusão manual',
      nums,
      complementNums: comp,
      distribution: computeSetDistribution(nums),
      complementDistribution: computeSetDistribution(comp),
      eval: evaluateGameAgainstDraws(nums, draws),
      outOfSampleEval: evaluateGameAgainstDraws(nums, oosDraws),
      diversityPct: 100,
    });
  }

  const divs = computePerGameDiversity(candidates.map((c) => c.nums));
  candidates.forEach((c, idx) => {
    c.diversityPct = divs[idx] ?? 100;
  });

  return {
    sets: candidates,
    pairwiseStats: computePairwiseOverlapStats(candidates.map((c) => c.nums)),
  };
}

/**
 * Asynchronous, chunked Genetic Algorithm optimizing 50-number games for 0 pontos
 * without blocking the UI thread and with strict out-of-sample / stability safeguards.
 */
export async function runZeroGeneticAlgorithm(
  draws: HistoricalDraw[],
  config: GeneticAlgorithmConfig,
  onProgress?: (p: GAProgress) => void,
  signal?: AbortSignal
): Promise<GAResult> {
  if (draws.length === 0) {
    return {
      games: [],
      generationsCompleted: 0,
      cancelled: false,
      bestFitness: 0,
      avgDiversityPct: 0,
      trainDrawCount: 0,
      validationDrawCount: 0,
    };
  }

  // Chronological safeguard: use recent ~30% as out-of-sample validation (if >= 10 draws),
  // and split the remaining training portion in 2 sub-periods to penalize overfitting.
  const hasSplit = draws.length >= 10;
  const valCount = hasSplit ? Math.max(3, Math.floor(draws.length * 0.3)) : draws.length;
  const validationDraws = hasSplit ? draws.slice(0, valCount) : draws;
  const trainDraws = hasSplit ? draws.slice(valCount) : draws;
  const midTrain = Math.max(1, Math.floor(trainDraws.length / 2));
  const trainPeriodA = trainDraws.slice(0, midTrain);
  const trainPeriodB = trainDraws.slice(midTrain);

  // Build flat Uint8Array masks for ultra-fast fitness inner loops
  const packDraws = (list: HistoricalDraw[]) => {
    const arr = new Uint8Array(list.length * TOTAL_NUMBERS);
    for (let i = 0; i < list.length; i++) {
      const dez = list[i].dezenas;
      const off = i * TOTAL_NUMBERS;
      for (let k = 0; k < dez.length; k++) {
        const n = dez[k];
        if (n >= 0 && n < TOTAL_NUMBERS) arr[off + n] = 1;
      }
    }
    return arr;
  };

  const trainPackA = packDraws(trainPeriodA);
  const trainPackB = packDraws(trainPeriodB.length > 0 ? trainPeriodB : trainPeriodA);
  const valPack = packDraws(validationDraws);
  const trainCountA = trainPeriodA.length;
  const trainCountB = trainPeriodB.length > 0 ? trainPeriodB.length : trainPeriodA.length;
  const valCountActual = validationDraws.length;

  const trainAnalysis = analyzeDraws(trainDraws);
  const coldOrder = trainAnalysis.bestForZero.map((s) => s.num);

  const blockedSet = new Set(config.blockedNums.filter((n) => n >= 0 && n < TOTAL_NUMBERS));
  const fixedArr = Array.from(new Set(config.fixedNums))
    .filter((n) => n >= 0 && n < TOTAL_NUMBERS && !blockedSet.has(n))
    .slice(0, BET_SIZE);
  const fixedSet = new Set(fixedArr);

  // Ensure enough eligible numbers exist
  const eligiblePool: number[] = [];
  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    if (!fixedSet.has(n) && !blockedSet.has(n)) eligiblePool.push(n);
  }
  const effectiveBlocked = new Set(blockedSet);
  if (fixedArr.length + eligiblePool.length < BET_SIZE) {
    for (const b of blockedSet) {
      if (fixedArr.length + eligiblePool.length >= BET_SIZE) break;
      effectiveBlocked.delete(b);
      eligiblePool.push(b);
    }
  }

  const repairIndividual = (raw: number[]): number[] => {
    const chosen = new Set<number>(fixedArr);
    for (const n of raw) {
      if (chosen.size >= BET_SIZE) break;
      if (n >= 0 && n < TOTAL_NUMBERS && !effectiveBlocked.has(n)) {
        chosen.add(n);
      }
    }
    if (chosen.size < BET_SIZE) {
      // Fill from eligiblePool randomly or via cold bias
      const shuffled = [...eligiblePool];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = tmp;
      }
      for (const n of shuffled) {
        if (chosen.size >= BET_SIZE) break;
        chosen.add(n);
      }
    }
    return Array.from(chosen).sort((a, b) => a - b);
  };

  // Seed initial population using diverse heuristics + random cold perturbation
  const popSize = Math.max(16, Math.min(120, Math.round(config.populationSize)));
  const generations = Math.max(5, Math.min(150, Math.round(config.generations)));
  const elitism = Math.max(1, Math.min(Math.floor(popSize / 2), config.elitismCount));

  let population: number[][] = [];
  const seedStrategies: ZeroAdvancedStrategyId[] = [
    'estatistica',
    'exclusao',
    'diversificacao',
    'combinada',
  ];
  for (let i = 0; i < popSize; i++) {
    if (i < Math.min(12, popSize)) {
      const strat = seedStrategies[i % seedStrategies.length];
      const seeded = generateZeroStrategyGames({
        strategyId: strat,
        count: 1,
        draws: trainDraws,
        fixedNums: fixedArr,
        blockedNums: Array.from(effectiveBlocked),
        balanceQuadrants: config.balanceQuadrants,
      });
      population.push(seeded[0]?.nums ?? repairIndividual(coldOrder.slice(0, BET_SIZE)));
    } else {
      // Weighted cold sample + random slice
      const pool = [...eligiblePool];
      for (let j = pool.length - 1; j > 0; j--) {
        const k = Math.floor(Math.random() * (j + 1));
        const tmp = pool[j];
        pool[j] = pool[k];
        pool[k] = tmp;
      }
      // Bias slightly toward coldOrder first 65
      const biased = [
        ...coldOrder.filter((n) => !effectiveBlocked.has(n) && Math.random() < 0.65),
        ...pool,
      ];
      population.push(repairIndividual(biased));
    }
  }

  const evalPackStats = (mask: Uint8Array, pack: Uint8Array, drawCount: number) => {
    let zeros = 0;
    let low = 0; // 1..3
    let totalHits = 0;
    for (let d = 0; d < drawCount; d++) {
      const off = d * TOTAL_NUMBERS;
      let hits = 0;
      for (let n = 0; n < TOTAL_NUMBERS; n++) {
        if (mask[n] & pack[off + n]) hits++;
      }
      totalHits += hits;
      if (hits === 0) zeros++;
      else if (hits <= 3) low++;
    }
    return {
      zeroRate: drawCount > 0 ? zeros / drawCount : 0,
      lowRate: drawCount > 0 ? low / drawCount : 0,
      avgHits: drawCount > 0 ? totalHits / drawCount : 10,
      zeros,
    };
  };

  const wSum = Math.max(
    0.001,
    config.weights.zeroHits +
      config.weights.lowHits +
      config.weights.diversity +
      config.weights.outOfSample +
      config.weights.stability
  );
  const wZero = config.weights.zeroHits / wSum;
  const wLow = config.weights.lowHits / wSum;
  const wDiv = config.weights.diversity / wSum;
  const wOos = config.weights.outOfSample / wSum;
  const wStab = config.weights.stability / wSum;

  const evaluatePopulation = (pop: number[][]) => {
    const masks = pop.map((ind) => {
      const m = new Uint8Array(TOTAL_NUMBERS);
      for (let i = 0; i < ind.length; i++) m[ind[i]] = 1;
      return m;
    });

    // Compute population centroid frequency for fast O(N) diversity metric
    const freqPop = new Float64Array(TOTAL_NUMBERS);
    for (const m of masks) {
      for (let n = 0; n < TOTAL_NUMBERS; n++) freqPop[n] += m[n];
    }

    return pop.map((ind, idx) => {
      const m = masks[idx];
      const stA = evalPackStats(m, trainPackA, trainCountA);
      const stB = evalPackStats(m, trainPackB, trainCountB);
      const stV = evalPackStats(m, valPack, valCountActual);

      const trainZeroRate = (stA.zeroRate + stB.zeroRate) / 2;
      const trainLowRate = (stA.lowRate + stB.lowRate) / 2;
      const trainAvg = (stA.avgHits + stB.avgHits) / 2;

      // Diversity relative to rest of population (Hamming distance / 100 normalized)
      let avgSame = 0;
      if (pop.length > 1) {
        let sameSum = 0;
        for (let i = 0; i < ind.length; i++) {
          sameSum += freqPop[ind[i]] - 1;
        }
        avgSame = sameSum / (pop.length - 1);
      }
      const divScore = Math.max(0, 1 - avgSame / BET_SIZE);
      const divBonus =
        divScore >= config.diversityTarget
          ? divScore
          : divScore * 0.5;

      // Stability across sub-periods A & B + consistency with validation
      const diffAvgAB = Math.abs(stA.avgHits - stB.avgHits);
      const stabilityScore = Math.max(0, 1 - diffAvgAB / 4);

      // Out-of-sample low-hit & zero score (normalized around random expected 10 hits)
      const oosScore = Math.max(0, (12 - stV.avgHits) / 12) + stV.zeroRate * 6 + stV.lowRate * 0.4;
      const trainAvgComponent = Math.max(0, (12 - trainAvg) / 12);

      // Quadrant gentle penalty if requested
      let quadPenalty = 0;
      if (config.balanceQuadrants) {
        const q = [0, 0, 0, 0];
        for (const n of ind) q[getQuadrantePadrao(n)]++;
        quadPenalty = q.reduce((acc, v) => acc + Math.max(0, Math.abs(v - 12.5) - 1) * 0.015, 0);
      }

      const fitness =
        wZero * (trainZeroRate * 10 + trainAvgComponent * 0.6) +
        wLow * (trainLowRate * 1.8) +
        wDiv * divBonus +
        wOos * oosScore +
        wStab * stabilityScore -
        quadPenalty;

      return {
        ind,
        fitness,
        zeroCount: stA.zeros + stB.zeros + stV.zeros,
        oosAvg: stV.avgHits,
        divScore,
      };
    });
  };

  let scored = evaluatePopulation(population).sort((a, b) => b.fitness - a.fitness);
  let generationsCompleted = 0;
  let cancelled = false;

  const selectParent = (ranked: typeof scored): number[] => {
    if (config.selectionMethod === 'roleta') {
      const minFit = ranked[ranked.length - 1].fitness;
      const weights = ranked.map((r) => Math.max(0.01, r.fitness - minFit + 0.05));
      const sumW = weights.reduce((a, b) => a + b, 0);
      let r = Math.random() * sumW;
      for (let i = 0; i < ranked.length; i++) {
        r -= weights[i];
        if (r <= 0) return ranked[i].ind;
      }
      return ranked[0].ind;
    }
    // Tournament selection (k = 3)
    let best = ranked[Math.floor(Math.random() * ranked.length)];
    for (let t = 1; t < 3; t++) {
      const cand = ranked[Math.floor(Math.random() * ranked.length)];
      if (cand.fitness > best.fitness) best = cand;
    }
    return best.ind;
  };

  const crossover = (p1: number[], p2: number[]): number[] => {
    if (Math.random() > config.crossoverRate) return [...p1];
    const p2Set = new Set(p2);
    const shared = p1.filter((n) => p2Set.has(n));
    const unique1 = p1.filter((n) => !p2Set.has(n));
    const p1Set = new Set(p1);
    const unique2 = p2.filter((n) => !p1Set.has(n));
    const mergedPool = [...unique1, ...unique2];
    for (let i = mergedPool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = mergedPool[i];
      mergedPool[i] = mergedPool[j];
      mergedPool[j] = tmp;
    }
    return repairIndividual([...shared, ...mergedPool.slice(0, BET_SIZE - shared.length)]);
  };

  const mutate = (ind: number[]): number[] => {
    if (Math.random() > config.mutationRate) return ind;
    const indSet = new Set(ind);
    const mutable = ind.filter((n) => !fixedSet.has(n));
    const outside = eligiblePool.filter((n) => !indSet.has(n));
    if (mutable.length === 0 || outside.length === 0) return ind;
    const swaps = Math.max(1, Math.min(6, Math.round(config.mutationRate * 12)));
    for (let s = 0; s < swaps && mutable.length > 0 && outside.length > 0; s++) {
      const dropIdx = Math.floor(Math.random() * mutable.length);
      const addIdx = Math.floor(Math.random() * outside.length);
      indSet.delete(mutable[dropIdx]);
      indSet.add(outside[addIdx]);
      mutable.splice(dropIdx, 1);
      outside.splice(addIdx, 1);
    }
    return repairIndividual(Array.from(indSet));
  };

  for (let gen = 1; gen <= generations; gen++) {
    if (signal?.aborted) {
      cancelled = true;
      break;
    }

    const nextPop: number[][] = [];
    const seenSig = new Set<string>();

    // Elitism with uniqueness guard
    for (let e = 0; e < scored.length && nextPop.length < elitism; e++) {
      const sig = scored[e].ind.join(',');
      if (!seenSig.has(sig)) {
        seenSig.add(sig);
        nextPop.push(scored[e].ind);
      }
    }

    while (nextPop.length < popSize) {
      const p1 = selectParent(scored);
      const p2 = selectParent(scored);
      let child = crossover(p1, p2);
      child = mutate(child);
      const sig = child.join(',');
      if (seenSig.has(sig)) {
        child = mutate(child);
      }
      seenSig.add(child.join(','));
      nextPop.push(child);
    }

    population = nextPop;
    scored = evaluatePopulation(population).sort((a, b) => b.fitness - a.fitness);
    generationsCompleted = gen;

    const avgDiv =
      scored.reduce((acc, item) => acc + item.divScore, 0) / Math.max(1, scored.length);

    onProgress?.({
      generation: gen,
      totalGenerations: generations,
      bestFitness: scored[0]?.fitness ?? 0,
      bestZeroCount: scored[0]?.zeroCount ?? 0,
      bestOutOfSampleAvg: scored[0]?.oosAvg ?? 10,
      avgDiversityPct: avgDiv * 100,
    });

    await yieldToMain();
  }

  // Pick top outputCount diverse winners from final scored population
  const pickedRaw: number[][] = [];
  const pickedSigs = new Set<string>();
  const targetOut = Math.max(1, Math.min(20, config.outputCount));

  for (const item of scored) {
    if (pickedRaw.length >= targetOut) break;
    const sig = item.ind.join(',');
    if (pickedSigs.has(sig)) continue;
    // Enforce reasonable diversity against already-picked games
    const tooClose = pickedRaw.some((prev) => {
      const prevSet = new Set(prev);
      let overlap = 0;
      for (const n of item.ind) if (prevSet.has(n)) overlap++;
      return overlap > 44 && scored.length > targetOut * 2;
    });
    if (!tooClose) {
      pickedRaw.push(item.ind);
      pickedSigs.add(sig);
    }
  }
  for (const item of scored) {
    if (pickedRaw.length >= targetOut) break;
    const sig = item.ind.join(',');
    if (!pickedSigs.has(sig)) {
      pickedRaw.push(item.ind);
      pickedSigs.add(sig);
    }
  }

  const diversities = computePerGameDiversity(pickedRaw);
  const stamp = Date.now();
  const games: ZeroEngineGame[] = pickedRaw.map((nums, idx) => {
    const complementNums = buildComplement(nums);
    return {
      id: `ga-${stamp}-${idx}`,
      titulo: `Genético 0 Pontos #${idx + 1}`,
      strategyId: 'genetico',
      strategyLabel: 'Algoritmo genético',
      nums,
      complementNums,
      distribution: computeSetDistribution(nums),
      complementDistribution: computeSetDistribution(complementNums),
      eval: evaluateGameAgainstDraws(nums, draws),
      outOfSampleEval: evaluateGameAgainstDraws(nums, validationDraws),
      diversityPct: diversities[idx] ?? 100,
    };
  });

  const pairStats = computePairwiseOverlapStats(pickedRaw);

  return {
    games,
    generationsCompleted,
    cancelled,
    bestFitness: scored[0]?.fitness ?? 0,
    avgDiversityPct: pairStats.avgDiversityPct,
    trainDrawCount: trainDraws.length,
    validationDrawCount: validationDraws.length,
  };
}

/**
 * Strict progressive Walk-Forward simulator.
 * Zero future leakage: when predicting for chronological draw `t`, ONLY draws `0 .. t-1`
 * (newest-first slice of prior draws) are visible to analysis & strategy generation.
 */
export async function runWalkForwardSimulation(
  allDrawsNewestFirst: HistoricalDraw[],
  config: WalkForwardConfig,
  onProgress?: (p: WalkForwardProgress) => void,
  signal?: AbortSignal
): Promise<WalkForwardReport> {
  const t0 = performance.now();
  // Convert to chronological order: oldest (0) .. newest (N-1)
  const chrono = [...allDrawsNewestFirst].reverse();
  const minHistory = Math.max(5, config.trainWindowSize);
  const availableSteps = Math.max(0, chrono.length - minHistory);
  const stepsToRun = Math.min(availableSteps, Math.max(1, config.totalTestDraws));

  if (stepsToRun <= 0 || config.strategies.length === 0) {
    return {
      drawsTested: 0,
      trainWindowSize: config.trainWindowSize,
      gamesPerStep: config.gamesPerStep,
      cancelled: false,
      results: [],
      elapsedMs: performance.now() - t0,
    };
  }

  const startIdx = chrono.length - stepsToRun;
  const totalWork = stepsToRun * config.strategies.length;
  let completedWork = 0;
  let cancelled = false;

  const results: WalkForwardStrategyResult[] = [];

  for (const strategyId of config.strategies) {
    const meta = ZERO_ADVANCED_STRATEGIES.find((s) => s.id === strategyId)!;
    let gamesTested = 0;
    let zeroHits = 0;
    let hit1 = 0;
    let hit2 = 0;
    let hit3 = 0;
    let hit4Plus = 0;
    let totalHits = 0;
    let bestMinHits = DRAW_SIZE;
    let worstMaxHits = 0;

    let trainGamesEval = 0;
    let trainZeroEval = 0;
    let trainHitsEval = 0;

    const recentSteps: WalkForwardStrategyResult['recentSteps'] = [];

    for (let t = startIdx; t < chrono.length; t++) {
      if (signal?.aborted) {
        cancelled = true;
        break;
      }

      const targetDraw = chrono[t];
      // Strictly prior training window: chrono[t - trainWindowSize .. t - 1], reversed to newest-first
      const windowStart = Math.max(0, t - config.trainWindowSize);
      const priorDrawsNewestFirst = chrono.slice(windowStart, t).reverse();

      const blockedNums: number[] = [];
      if (config.excludeRecentDraws >= 1 && priorDrawsNewestFirst[0]) {
        blockedNums.push(...priorDrawsNewestFirst[0].dezenas);
      }
      if (config.excludeRecentDraws >= 2 && priorDrawsNewestFirst[1]) {
        blockedNums.push(...priorDrawsNewestFirst[1].dezenas);
      }

      // Generate games strictly from `priorDrawsNewestFirst` (never seeing targetDraw or future!)
      const games = generateZeroStrategyGames({
        strategyId: strategyId === 'genetico' ? 'combinada' : strategyId,
        count: config.gamesPerStep,
        draws: priorDrawsNewestFirst,
        blockedNums,
        balanceQuadrants: config.balanceQuadrants,
      });

      let stepMin = DRAW_SIZE;
      let stepMax = 0;
      let stepSum = 0;
      let stepZeros = 0;

      for (const g of games) {
        const hits = countHitsBetweenSets(g.nums, targetDraw.dezenas);
        gamesTested++;
        totalHits += hits;
        stepSum += hits;
        if (hits < bestMinHits) bestMinHits = hits;
        if (hits > worstMaxHits) worstMaxHits = hits;
        if (hits < stepMin) stepMin = hits;
        if (hits > stepMax) stepMax = hits;

        if (hits === 0) {
          zeroHits++;
          stepZeros++;
        } else if (hits === 1) {
          hit1++;
        } else if (hits === 2) {
          hit2++;
        } else if (hits === 3) {
          hit3++;
        } else {
          hit4Plus++;
        }

        // Accumulate training metric for train vs validation honesty
        trainGamesEval += g.eval.drawCount;
        trainZeroEval += g.eval.zeroHits;
        trainHitsEval += g.eval.avgHits * g.eval.drawCount;
      }

      if (t >= chrono.length - 15) {
        recentSteps.push({
          concurso: targetDraw.concurso,
          data: targetDraw.data,
          minHits: stepMin,
          maxHits: stepMax,
          avgHits: games.length > 0 ? stepSum / games.length : 0,
          zerosInStep: stepZeros,
        });
      }

      completedWork++;
      if (completedWork % 5 === 0 || t === chrono.length - 1) {
        onProgress?.({
          completedSteps: completedWork,
          totalSteps: totalWork,
          currentStrategy: strategyId,
        });
        await yieldToMain();
      }
    }

    const lowHits = zeroHits + hit1 + hit2;
    results.push({
      strategyId,
      label:
        strategyId === 'genetico'
          ? `${meta.label} (núcleo evolutivo rápido)`
          : meta.label,
      drawsTested: recentSteps.length > 0 ? Math.min(stepsToRun, Math.ceil(gamesTested / Math.max(1, config.gamesPerStep))) : 0,
      gamesTested,
      zeroHits,
      hit1,
      hit2,
      hit3,
      hit4Plus,
      avgHits: gamesTested > 0 ? totalHits / gamesTested : 0,
      bestMinHits: gamesTested > 0 ? bestMinHits : 0,
      worstMaxHits: gamesTested > 0 ? worstMaxHits : 0,
      zeroRatePct: gamesTested > 0 ? (zeroHits / gamesTested) * 100 : 0,
      lowHitsRatePct: gamesTested > 0 ? (lowHits / gamesTested) * 100 : 0,
      trainZeroRatePct: trainGamesEval > 0 ? (trainZeroEval / trainGamesEval) * 100 : 0,
      trainAvgHits: trainGamesEval > 0 ? trainHitsEval / trainGamesEval : 0,
      recentSteps: recentSteps.reverse(),
    });

    if (cancelled) break;
  }

  return {
    drawsTested: stepsToRun,
    trainWindowSize: config.trainWindowSize,
    gamesPerStep: config.gamesPerStep,
    cancelled,
    results,
    elapsedMs: performance.now() - t0,
  };
}

/**
 * Selects an optimized portfolio of `targetSize` games (1, 5, 10, 20, 50, 100, or custom)
 * maximizing game diversity, complement diversity, low redundancy, and strategy spread.
 */
export function optimizeZeroPortfolio(params: {
  targetSize: number;
  draws: HistoricalDraw[];
  fixedNums?: number[];
  blockedNums?: number[];
  balanceQuadrants?: boolean;
  extraCandidates?: ZeroEngineGame[];
}): PortfolioResult {
  const {
    targetSize,
    draws,
    fixedNums = [],
    blockedNums = [],
    balanceQuadrants = true,
    extraCandidates = [],
  } = params;

  const wanted = Math.max(1, Math.min(100, Math.round(targetSize)));
  const perStrategy = Math.max(4, Math.ceil((wanted * 2.5) / 4));
  const strategies: ZeroAdvancedStrategyId[] = [
    'estatistica',
    'exclusao',
    'diversificacao',
    'combinada',
  ];

  const pool: ZeroEngineGame[] = [...extraCandidates];
  for (const s of strategies) {
    pool.push(
      ...generateZeroStrategyGames({
        strategyId: s,
        count: perStrategy,
        draws,
        fixedNums,
        blockedNums,
        balanceQuadrants,
      })
    );
  }

  // Deduplicate candidates
  const uniquePool: ZeroEngineGame[] = [];
  const seen = new Set<string>();
  for (const g of pool) {
    const sig = g.nums.join(',');
    if (!seen.has(sig)) {
      seen.add(sig);
      uniquePool.push(g);
    }
  }

  // Greedy max-diversity + out-of-sample validated selection
  const selected: ZeroEngineGame[] = [];
  const selectedMasks: Uint8Array[] = [];
  const selectedCompMasks: Uint8Array[] = [];
  const strategyCounts = new Map<ZeroAdvancedStrategyId, number>();

  const scoreCandidateQuality = (g: ZeroEngineGame) => {
    const oos = g.outOfSampleEval;
    const oosQuality = Math.max(0, (11 - oos.avgHits) * 4) + oos.zeroHits * 12 + (oos.hit1 + oos.hit2) * 1.5;
    const inQuality = g.eval.zeroHits * 3 + Math.max(0, 10.5 - g.eval.avgHits) * 2;
    return oosQuality + inQuality;
  };

  // Sort pool initially by validated quality
  uniquePool.sort((a, b) => scoreCandidateQuality(b) - scoreCandidateQuality(a));

  if (uniquePool.length > 0) {
    const first = uniquePool.shift()!;
    selected.push(first);
    const m = new Uint8Array(TOTAL_NUMBERS);
    first.nums.forEach((n) => (m[n] = 1));
    selectedMasks.push(m);
    const cm = new Uint8Array(TOTAL_NUMBERS);
    first.complementNums.forEach((n) => (cm[n] = 1));
    selectedCompMasks.push(cm);
    strategyCounts.set(first.strategyId, 1);
  }

  while (selected.length < wanted && uniquePool.length > 0) {
    let bestIdx = 0;
    let bestComposite = -Infinity;

    const scanLimit = Math.min(uniquePool.length, 160);
    for (let i = 0; i < scanLimit; i++) {
      const cand = uniquePool[i];
      const candMask = new Uint8Array(TOTAL_NUMBERS);
      cand.nums.forEach((n) => (candMask[n] = 1));

      let maxOv = 0;
      let sumOv = 0;
      for (const sm of selectedMasks) {
        let ov = 0;
        for (let n = 0; n < TOTAL_NUMBERS; n++) ov += candMask[n] & sm[n];
        sumOv += ov;
        if (ov > maxOv) maxOv = ov;
      }
      const avgOv = sumOv / selectedMasks.length;

      // Complement diversity penalty if two complements are too similar (or mirror overlap)
      const diversityScore = (1 - avgOv / BET_SIZE) * 60 + (1 - maxOv / BET_SIZE) * 35;
      const qual = scoreCandidateQuality(cand);
      const stratUsed = strategyCounts.get(cand.strategyId) ?? 0;
      const stratBalanceBonus = Math.max(0, 12 - stratUsed * 2.5);

      const composite = qual * 0.45 + diversityScore + stratBalanceBonus;
      if (composite > bestComposite) {
        bestComposite = composite;
        bestIdx = i;
      }
    }

    const [chosen] = uniquePool.splice(bestIdx, 1);
    selected.push(chosen);
    const m = new Uint8Array(TOTAL_NUMBERS);
    chosen.nums.forEach((n) => (m[n] = 1));
    selectedMasks.push(m);
    const cm = new Uint8Array(TOTAL_NUMBERS);
    chosen.complementNums.forEach((n) => (cm[n] = 1));
    selectedCompMasks.push(cm);
    strategyCounts.set(chosen.strategyId, (strategyCounts.get(chosen.strategyId) ?? 0) + 1);
  }

  const perDiv = computePerGameDiversity(selected.map((g) => g.nums));
  const stamped = selected.map((g, idx) => ({
    ...g,
    titulo: `Portfólio #${idx + 1} · ${g.strategyLabel}`,
    diversityPct: perDiv[idx] ?? 100,
  }));

  const statsA = computePairwiseOverlapStats(stamped.map((g) => g.nums));
  const statsB = computePairwiseOverlapStats(stamped.map((g) => g.complementNums));

  const breakdownMap = new Map<ZeroAdvancedStrategyId, number>();
  for (const g of stamped) {
    breakdownMap.set(g.strategyId, (breakdownMap.get(g.strategyId) ?? 0) + 1);
  }
  const strategyBreakdown = Array.from(breakdownMap.entries()).map(([id, count]) => ({
    strategyId: id,
    label: ZERO_ADVANCED_STRATEGIES.find((s) => s.id === id)?.shortLabel ?? id,
    count,
  }));

  return {
    games: stamped,
    requestedSize: wanted,
    avgOverlap: statsA.avgOverlap,
    maxOverlap: statsA.maxOverlap,
    avgComplementOverlap: statsB.avgOverlap,
    diversityPct: statsA.avgDiversityPct,
    strategyBreakdown,
  };
}

export function exportGamesAsTxt(games: ZeroEngineGame[]): string {
  return games
    .map((g, idx) => {
      const a = g.nums.map((n) => formatNum(n)).join(' ');
      const b = g.complementNums.map((n) => formatNum(n)).join(' ');
      return [
        `${idx + 1}. ${g.titulo} [${g.strategyLabel}]`,
        `Conjunto A (50 marcadas): ${a}`,
        `Conjunto B (50 complementares): ${b}`,
        `Historico: ${g.eval.zeroHits}x 0 pts | ${g.eval.hit1}x 1 pt | ${g.eval.hit2}x 2 pts | Media ${g.eval.avgHits.toFixed(2)}`,
      ].join('\n');
    })
    .join('\n\n');
}

export function exportGamesAsCsv(games: ZeroEngineGame[]): string {
  const header =
    'Jogo,Titulo,Estrategia,Zeros_Historico,1_Acerto,2_Acertos,Media_Acertos,Fora_Amostra_Media,Diversidade_Pct,Conjunto_A_50_Dezenas,Conjunto_B_50_Complemento';
  const rows = games.map((g, idx) => {
    const safeTitle = `"${g.titulo.replace(/"/g, '""')}"`;
    const safeStrat = `"${g.strategyLabel.replace(/"/g, '""')}"`;
    const listA = `"${g.nums.map((n) => formatNum(n)).join(' ')}"`;
    const listB = `"${g.complementNums.map((n) => formatNum(n)).join(' ')}"`;
    return [
      idx + 1,
      safeTitle,
      safeStrat,
      g.eval.zeroHits,
      g.eval.hit1,
      g.eval.hit2,
      g.eval.avgHits.toFixed(2),
      g.outOfSampleEval.avgHits.toFixed(2),
      g.diversityPct.toFixed(1),
      listA,
      listB,
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

export function readZeroExecutionHistory(): ZeroExecutionRecord[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendZeroExecutionHistory(
  entry: Omit<ZeroExecutionRecord, 'id' | 'timestamp'>
): ZeroExecutionRecord[] {
  const current = readZeroExecutionHistory();
  const next: ZeroExecutionRecord[] = [
    {
      ...entry,
      id: `exec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    },
    ...current,
  ].slice(0, MAX_EXECUTION_HISTORY);
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function clearZeroExecutionHistory(): ZeroExecutionRecord[] {
  try {
    window.localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // ignore
  }
  return [];
}
