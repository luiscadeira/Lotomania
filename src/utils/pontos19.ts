import type { HistoricalDraw, NumberStat, PeriodAnalysis } from './analyzer';
import {
  BET_SIZE,
  DRAW_SIZE,
  TOTAL_NUMBERS,
  getQuadrantePadrao,
  isMoldura,
  isPrimo,
  shuffle,
} from './lotomania';

export type BestNumberRankMode =
  | 'quentes'
  | 'combinado'
  | 'em-alta'
  | 'atrasadas'
  | 'equilibradas'
  | 'frias';

export interface RankModeMeta {
  id: BestNumberRankMode;
  label: string;
  shortLabel: string;
  desc: string;
}

export const BEST_NUMBER_RANK_MODES: RankModeMeta[] = [
  {
    id: 'combinado',
    label: 'Índice combinado',
    shortLabel: 'Combinado',
    desc: '50% frequência na janela + 30% últimos 10 concursos + 20% ritmo de atraso',
  },
  {
    id: 'quentes',
    label: 'Mais quentes',
    shortLabel: 'Quentes',
    desc: 'Dezenas com maior número de saídas na janela selecionada',
  },
  {
    id: 'em-alta',
    label: 'Em alta (últ. 10)',
    shortLabel: 'Em alta',
    desc: 'Dezenas com maior aceleração nos últimos 10 concursos frente à janela',
  },
  {
    id: 'atrasadas',
    label: 'Mais atrasadas',
    shortLabel: 'Atrasadas',
    desc: 'Dezenas há mais concursos seguidos sem aparecer',
  },
  {
    id: 'equilibradas',
    label: 'Equilibradas (2×2)',
    shortLabel: 'Equilibradas',
    desc: 'Distribui igualmente nos 4 quadrantes e equilibra pares e ímpares',
  },
  {
    id: 'frias',
    label: 'Mais frias',
    shortLabel: 'Frias',
    desc: 'Dezenas com menor número de aparições na janela selecionada',
  },
];

export interface RankedDezena {
  num: number;
  stat: NumberStat;
  recentHits: number;
  recentTotal: number;
  momentumPct: number; // recent% - window%
  combinedScore: number; // 0..100 transparent weighted index
}

export interface Generated19Game {
  id: string;
  index: number;
  titulo: string;
  nums: number[]; // sorted length 50
  excludedFromPool: number[]; // sorted length v - 50
  bestHit: number;
  minHit: number;
  avgHits: number;
  hits15Plus: number;
  hits19Plus: number;
  hits0: number;
}

export interface CoverageSimulation {
  samples: number;
  conditionHits: 19 | 20;
  exact19Guaranteed: boolean;
  exactReason: string | null;
  rate20: number; // 0..100
  rate19Plus: number; // 0..100
  rate18Plus: number; // 0..100
  rate17Plus: number; // 0..100
  rate16Plus: number; // 0..100
  rate15Plus: number; // 0..100
  minBestHit: number;
  avgBestHit: number;
  bestHitCounts: number[]; // length 21
}

export interface SetBacktestSummary {
  drawCount: number;
  poolHits20: number;
  poolHits19: number;
  poolHits18: number;
  poolHits17: number;
  poolHits15Plus: number;
  poolMaxHit: number;
  poolAvgHit: number;
  // Best ticket per contest across the generated `b` games
  contestsWith20: number;
  contestsWith19: number;
  contestsWith18: number;
  contestsWith17: number;
  contestsWith16: number;
  contestsWith15: number;
  contestsWith0: number;
  contestsWithAnyPrize: number;
  totalWinningTickets: number;
  bestTicketHit: number;
  bestTicketConcurso: number | null;
  bestTicketDate: string;
  // Total individual winning tickets by tier
  tierTickets: {
    p20: number;
    p19: number;
    p18: number;
    p17: number;
    p16: number;
    p15: number;
    p0: number;
  };
  minInclusion: number;
  maxInclusion: number;
  avgOverlap: number | null;
}

export interface Pool19Balance {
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

// Precompute log-factorials for exact hypergeometric probabilities (0..100)
const LOG_FACT = new Float64Array(TOTAL_NUMBERS + 1);
for (let i = 1; i <= TOTAL_NUMBERS; i++) {
  LOG_FACT[i] = LOG_FACT[i - 1] + Math.log(i);
}

export function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return LOG_FACT[n] - LOG_FACT[k] - LOG_FACT[n - k];
}

export function hypergeomProb(N: number, K: number, n: number, k: number): number {
  const lp = logChoose(K, k) + logChoose(N - K, n - k) - logChoose(N, n);
  if (!Number.isFinite(lp)) return 0;
  return Math.exp(lp);
}

/**
 * Exact probability that a single 50-number ticket chosen inside a `v`-number pool
 * hits at least `target` numbers, given `m` of the 20 drawn numbers landed inside `v`.
 */
export function singleTicketConditionalProb(
  v: number,
  m: number,
  target: number
): number {
  if (v < BET_SIZE || m < target) return 0;
  if (v === BET_SIZE) return m >= target ? 1 : 0;
  let sum = 0;
  const hi = Math.min(m, BET_SIZE);
  for (let h = target; h <= hi; h++) {
    sum += hypergeomProb(v, m, BET_SIZE, h);
  }
  return Math.min(1, Math.max(0, sum));
}

/**
 * Unconditional odds (1 in X) that at least `minInPool` of the 20 drawn numbers
 * fall inside a random `v`-number pool out of 100.
 */
export function poolHitProbability(v: number, minInPool: number): {
  prob: number;
  oneIn: number;
} {
  let sum = 0;
  for (let h = minInPool; h <= Math.min(DRAW_SIZE, v); h++) {
    sum += hypergeomProb(TOTAL_NUMBERS, DRAW_SIZE, v, h);
  }
  const prob = Math.min(1, Math.max(0, sum));
  return {
    prob,
    oneIn: prob > 0 ? 1 / prob : Infinity,
  };
}

/**
 * Checks whether `b` tickets of 50 chosen from `v` numbers (with `f` fixed in all tickets)
 * have a 100% mathematically proven disjoint-exclusion guarantee of >= 19 hits
 * whenever `conditionHits` (20 or 19) drawn numbers fall inside `v`.
 */
export function checkExact19Guarantee(
  v: number,
  b: number,
  f: number,
  conditionHits: 19 | 20
): { guaranteed: boolean; reason: string | null; disjointNeeded: number } {
  const e = v - BET_SIZE;
  const allowMiss = conditionHits - 19; // 1 when m=20, 0 when m=19
  const disjointNeeded = e <= allowMiss ? 1 : Math.floor(conditionHits / (allowMiss + 1)) + 1;
  const variableCount = Math.max(0, v - f);

  if (v === BET_SIZE) {
    return {
      guaranteed: b >= 1,
      reason: b >= 1 ? 'Com 50 dezenas, 1 jogo já contém todo o grupo.' : null,
      disjointNeeded: 1,
    };
  }

  if (e <= allowMiss && b >= 1) {
    return {
      guaranteed: true,
      reason: `Cada jogo deixa apenas ${e} dezena fora — impossível perder mais que ${allowMiss}.`,
      disjointNeeded: 1,
    };
  }

  if (b >= disjointNeeded && disjointNeeded * e <= variableCount) {
    return {
      guaranteed: true,
      reason: `${disjointNeeded} grupos disjuntos de ${e} dezenas excluídas (princípio da casa dos pombos: ao menos 1 jogo perde ≤ ${allowMiss}).`,
      disjointNeeded,
    };
  }

  return {
    guaranteed: false,
    reason: null,
    disjointNeeded,
  };
}

function combBig(n: number, k: number): bigint {
  if (k < 0 || k > n) return 0n;
  const kk = k > n - k ? n - k : k;
  let res = 1n;
  for (let i = 1; i <= kk; i++) {
    res = (res * BigInt(n - kk + i)) / BigInt(i);
  }
  return res;
}

/**
 * Exact integer Schönheim lower bound L(v, k, t) for covering every t-subset of v
 * with k-subsets (rigorous lower bound for conditionHits = 19, target = 19).
 */
export function schonheimBound(v: number, k: number, t: number): number {
  if (v <= k) return 1;
  let bound = 1n;
  for (let i = t - 1; i >= 0; i--) {
    const num = BigInt(v - i) * bound;
    const den = BigInt(k - i);
    bound = (num + den - 1n) / den;
  }
  return Number(bound);
}

/**
 * Rigorous theoretical lower bound on the number of 50-number games required to
 * guarantee 100% >= 19 points when `conditionHits` drawn numbers are inside `v`.
 */
export function theoreticalMinGamesFor19(v: number, conditionHits: 19 | 20): number {
  if (v <= BET_SIZE) return 1;
  const e = v - BET_SIZE;
  const allowMiss = conditionHits - 19;
  if (e <= allowMiss) return 1;

  const pigeonholeBound = Math.floor(conditionHits / (allowMiss + 1)) + 1;

  if (conditionHits === 19) {
    return Math.max(pigeonholeBound, schonheimBound(v, BET_SIZE, 19));
  }

  // conditionHits === 20: exact BigInt volume bound ceil(C(v, 20) / (C(50, 20) + C(50, 19) * e))
  const total = combBig(v, 20);
  const covered = combBig(BET_SIZE, 20) + combBig(BET_SIZE, 19) * BigInt(e);
  const volumeBound = covered > 0n ? Number((total + covered - 1n) / covered) : Infinity;
  return Math.max(volumeBound, pigeonholeBound);
}

/**
 * Conservative number of 50-number games needed to achieve at least `targetProb` (0..1)
 * chance of hitting >= 19 points, given `conditionHits` drawn numbers are inside `v`.
 * Capped by the exact disjoint-exclusion count whenever one exists.
 */
export function gamesNeededFor19Target(
  v: number,
  conditionHits: 19 | 20,
  targetProb: number,
  fixedCount = 0
): number {
  if (v <= BET_SIZE) return 1;
  const e = v - BET_SIZE;
  const allowMiss = conditionHits - 19;
  if (e <= allowMiss) return 1;

  const disjointNeed = Math.floor(conditionHits / (allowMiss + 1)) + 1;
  const varCount = Math.max(0, v - fixedCount);
  const exactGames = disjointNeed * e <= varCount ? disjointNeed : null;

  const p = singleTicketConditionalProb(v, conditionHits, 19);
  if (p >= 1) return 1;
  if (p <= 0) return exactGames ?? Infinity;

  const est = Math.max(1, Math.ceil(Math.log(1 - targetProb) / Math.log(1 - p)));
  return exactGames !== null ? Math.min(est, exactGames) : est;
}

export interface Dezenas19Plan {
  poolSize: number;
  perGame: number;
  excludedPerGame: number;
  maxMissedAllowed: number;
  minHitsPerGame: number;
  maxHitsPerGame: number;
  singleGameProb19Pct: number;
  gamesFor50: number;
  gamesFor80: number;
  gamesFor90: number;
  exact100Games: number | null;
  exact100GamesNoFixed: number | null;
  maxFixedForExact: number | null;
  minTheoretical100: number;
}

/**
 * Summarizes ticket structure (50 numbers per game) and required game counts
 * to reach 19+ points for a chosen total pool size `v`.
 */
export function buildDezenas19Plan(
  v: number,
  conditionHits: 19 | 20,
  fixedCount = 0
): Dezenas19Plan {
  const safeV = Math.max(BET_SIZE, Math.min(TOTAL_NUMBERS, Math.round(v)));
  const e = safeV - BET_SIZE;
  const allowMiss = conditionHits - 19;
  const singleProb = singleTicketConditionalProb(safeV, conditionHits, 19);

  let exact100GamesNoFixed: number | null = null;
  let exact100Games: number | null = null;
  let maxFixedForExact: number | null = null;

  if (e <= allowMiss) {
    exact100GamesNoFixed = 1;
    exact100Games = 1;
    maxFixedForExact = BET_SIZE - 1;
  } else {
    const disjointNeed = Math.floor(conditionHits / (allowMiss + 1)) + 1;
    const neededVars = disjointNeed * e;
    if (neededVars <= safeV) {
      exact100GamesNoFixed = disjointNeed;
      maxFixedForExact = Math.min(BET_SIZE - 1, safeV - neededVars);
      if (fixedCount <= maxFixedForExact) {
        exact100Games = disjointNeed;
      }
    }
  }

  return {
    poolSize: safeV,
    perGame: BET_SIZE,
    excludedPerGame: e,
    maxMissedAllowed: allowMiss,
    minHitsPerGame: Math.max(0, conditionHits - e),
    maxHitsPerGame: conditionHits,
    singleGameProb19Pct: singleProb * 100,
    gamesFor50: gamesNeededFor19Target(safeV, conditionHits, 0.5, fixedCount),
    gamesFor80: gamesNeededFor19Target(safeV, conditionHits, 0.8, fixedCount),
    gamesFor90: gamesNeededFor19Target(safeV, conditionHits, 0.9, fixedCount),
    exact100Games,
    exact100GamesNoFixed,
    maxFixedForExact,
    minTheoretical100: theoreticalMinGamesFor19(safeV, conditionHits),
  };
}

export function maxPoolForExact19(conditionHits: 19 | 20): {
  oneGame: number;
  multiGame: number;
  multiGameCount: number;
} {
  if (conditionHits === 20) {
    return { oneGame: 51, multiGame: 55, multiGameCount: 11 };
  }
  return { oneGame: 50, multiGame: 52, multiGameCount: 20 };
}

/**
 * Conservative reference probability for a (v, b) cell in the quick comparison grid.
 */
export function estimateMatrix19Prob(
  v: number,
  b: number,
  conditionHits: 19 | 20
): { pct: number; guaranteed: boolean } {
  const exact = checkExact19Guarantee(v, b, 0, conditionHits);
  if (exact.guaranteed) {
    return { pct: 100, guaranteed: true };
  }
  const p = singleTicketConditionalProb(v, conditionHits, 19);
  if (p <= 0) return { pct: 0, guaranteed: false };
  // For disjoint excluded sets (e * b <= v), negative association pushes coverage slightly higher than independent.
  // Independent complement 1 - (1 - p)^b is an honest, conservative reference.
  const indep = 1 - Math.pow(1 - p, b);
  return { pct: Math.min(99.9, indep * 100), guaranteed: false };
}

/**
 * Computes transparent ranking records for all 100 numbers (00..99).
 */
export function rankAllDezenas(
  analysis: PeriodAnalysis,
  allDrawsNewestFirst: HistoricalDraw[]
): RankedDezena[] {
  const recentSlice = allDrawsNewestFirst.slice(0, 10);
  const recentTotal = recentSlice.length;
  const recentCounts = new Uint8Array(TOTAL_NUMBERS);
  for (let d = 0; d < recentTotal; d++) {
    const dez = recentSlice[d].dezenas;
    for (let k = 0; k < dez.length; k++) {
      recentCounts[dez[k]]++;
    }
  }

  let maxRecent = 0;
  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    if (recentCounts[n] > maxRecent) maxRecent = recentCounts[n];
  }

  const freqSpan = Math.max(1, analysis.maxFreq - analysis.minFreq);
  const maxDelay = Math.max(6, analysis.maxAtrasoAtual);

  const items: RankedDezena[] = [];
  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    const stat = analysis.numberStats[n];
    const recentHits = recentCounts[n];
    const recentPct = recentTotal > 0 ? (recentHits / recentTotal) * 100 : stat.pct;
    const momentumPct = recentPct - stat.pct;

    const freqNorm = (stat.freq - analysis.minFreq) / freqSpan;
    const recentNorm = maxRecent > 0 ? recentHits / maxRecent : 0.5;
    // Moderate delay around 1..4 gets the highest rhythm score
    const delayDist = Math.abs(stat.atraso - 2.5);
    const stabilityNorm = Math.max(0, 1 - delayDist / maxDelay);

    const combinedScore = Math.round(
      (freqNorm * 0.5 + recentNorm * 0.3 + stabilityNorm * 0.2) * 100
    );

    items.push({
      num: n,
      stat,
      recentHits,
      recentTotal,
      momentumPct,
      combinedScore,
    });
  }

  return items;
}

export function sortRankedDezenas(
  ranked: RankedDezena[],
  mode: BestNumberRankMode
): RankedDezena[] {
  const copy = [...ranked];
  switch (mode) {
    case 'combinado':
      return copy.sort(
        (a, b) =>
          b.combinedScore - a.combinedScore ||
          b.stat.freq - a.stat.freq ||
          b.recentHits - a.recentHits ||
          a.num - b.num
      );
    case 'quentes':
    case 'equilibradas':
      return copy.sort(
        (a, b) =>
          b.stat.freq - a.stat.freq ||
          a.stat.atraso - b.stat.atraso ||
          b.recentHits - a.recentHits ||
          a.num - b.num
      );
    case 'em-alta':
      return copy.sort(
        (a, b) =>
          b.momentumPct - a.momentumPct ||
          b.recentHits - a.recentHits ||
          b.stat.freq - a.stat.freq ||
          a.num - b.num
      );
    case 'atrasadas':
      return copy.sort(
        (a, b) =>
          b.stat.atraso - a.stat.atraso ||
          b.stat.freq - a.stat.freq ||
          a.num - b.num
      );
    case 'frias':
      return copy.sort(
        (a, b) =>
          a.stat.freq - b.stat.freq ||
          b.stat.atraso - a.stat.atraso ||
          a.num - b.num
      );
  }
}

export function pickTopDezenas(
  ranked: RankedDezena[],
  targetSize: number,
  mode: BestNumberRankMode,
  fixed: Set<number> = new Set()
): number[] {
  const chosen = new Set<number>();
  const fixedArr = Array.from(fixed)
    .filter((n) => n >= 0 && n < TOTAL_NUMBERS)
    .sort((a, b) => a - b);
  for (const n of fixedArr) {
    if (chosen.size >= targetSize) break;
    chosen.add(n);
  }

  if (mode === 'equilibradas') {
    const ordered = sortRankedDezenas(ranked, 'combinado');
    const qBuckets: [number[], number[], number[], number[]] = [[], [], [], []];
    const qCounts = [0, 0, 0, 0];
    let paresCount = 0;
    chosen.forEach((n) => {
      qCounts[getQuadrantePadrao(n)]++;
      if (n % 2 === 0) paresCount++;
    });
    for (const r of ordered) {
      if (!chosen.has(r.num)) {
        qBuckets[getQuadrantePadrao(r.num)].push(r.num);
      }
    }
    const targetEven = Math.round(targetSize / 2);
    let guard = 0;
    while (chosen.size < targetSize && guard < 400) {
      guard++;
      let bestQ = -1;
      let minQ = Infinity;
      for (let q = 0; q < 4; q++) {
        if (qBuckets[q].length > 0 && qCounts[q] < minQ) {
          minQ = qCounts[q];
          bestQ = q;
        }
      }
      if (bestQ === -1) break;
      const bucket = qBuckets[bestQ];
      const wantEven = paresCount < targetEven;
      let pickIdx = 0;
      const limit = Math.min(4, bucket.length);
      for (let i = 0; i < limit; i++) {
        if ((bucket[i] % 2 === 0) === wantEven) {
          pickIdx = i;
          break;
        }
      }
      const [picked] = bucket.splice(pickIdx, 1);
      chosen.add(picked);
      qCounts[bestQ]++;
      if (picked % 2 === 0) paresCount++;
    }
  } else {
    const ordered = sortRankedDezenas(ranked, mode);
    for (const r of ordered) {
      if (chosen.size >= targetSize) break;
      chosen.add(r.num);
    }
  }

  return Array.from(chosen).sort((a, b) => a - b);
}

/**
 * Generates `gameCount` 50-number games from `poolNums` (`v >= 50`), keeping `fixedNums`
 * inside EVERY game.
 *
 * Strategy:
 * - Each game excludes `e = v - 50` numbers from the `variableNums` (`poolNums \ fixedNums`).
 * - First places as many pairwise-disjoint excluded sets as possible (`floor(varLen / e)`),
 *   which mathematically guarantees 100% >= 19 hits for `v = 51` (`b >= 1`), `v = 52..55` (`b >= 11` with m=20),
 *   and `v = 51..52` (`b >= 20` with m=19)!
 * - For remaining games, greedily chooses excluded sets that equalize exclusion frequency
 *   AND minimize quadratic pairwise co-exclusion overlap (maximizing 19+ and 18+ coverage).
 */
export function buildOptimized19Matrix(
  poolNums: number[],
  fixedNums: Set<number>,
  gameCount: number,
  randomizeOrder = false
): { excludedIndexSets: number[][]; sortedPool: number[]; validFixed: number[] } {
  const sortedPool = Array.from(new Set(poolNums))
    .filter((n) => n >= 0 && n < TOTAL_NUMBERS)
    .sort((a, b) => a - b);
  const v = sortedPool.length;
  const e = v - BET_SIZE;

  const validFixed = sortedPool.filter((n) => fixedNums.has(n)).slice(0, BET_SIZE);
  const fixedSet = new Set(validFixed);

  const variableIndices: number[] = [];
  for (let i = 0; i < v; i++) {
    if (!fixedSet.has(sortedPool[i])) {
      variableIndices.push(i);
    }
  }

  if (e <= 0 || gameCount <= 0 || variableIndices.length < e) {
    return {
      excludedIndexSets: gameCount > 0 && e === 0 ? [[]] : [],
      sortedPool,
      validFixed,
    };
  }

  const varLen = variableIndices.length;
  const orderedVars = randomizeOrder ? shuffle([...variableIndices]) : [...variableIndices];

  // Track how many times each pool index was excluded and pairwise co-exclusions
  const exclCount = new Uint16Array(v);
  const coExcl = new Uint16Array(v * v);
  const usedSignatures = new Set<string>();
  const excludedIndexSets: number[][] = [];

  const recordSet = (set: number[]) => {
    const sorted = [...set].sort((a, b) => a - b);
    excludedIndexSets.push(sorted);
    usedSignatures.add(sorted.join(','));
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      exclCount[a]++;
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        coExcl[a * v + b]++;
        coExcl[b * v + a]++;
      }
    }
  };

  // Phase 1: Pure disjoint slices (exact Pigeonhole optimum for 51..55!)
  const maxDisjoint = Math.floor(varLen / e);
  const disjointToTake = Math.min(gameCount, maxDisjoint);
  for (let g = 0; g < disjointToTake; g++) {
    const slice = orderedVars.slice(g * e, (g + 1) * e);
    recordSet(slice);
  }

  // Phase 2: Greedy balanced min-overlap excluded sets for any extra games
  const pickedFlag = new Uint8Array(v);
  for (let g = disjointToTake; g < gameCount; g++) {
    // Try building a unique excluded set minimizing exclusion frequency + pair co-exclusion
    let bestCandidate: number[] | null = null;
    let bestScore = Infinity;

    const attempts = 3;
    for (let att = 0; att < attempts; att++) {
      pickedFlag.fill(0);
      const current: number[] = [];

      // Seed element: lowest exclCount (slight tie-break jitter on retries)
      const candidates = [...variableIndices];
      if (randomizeOrder || att > 0) {
        shuffle(candidates);
      }

      for (let step = 0; step < e; step++) {
        let bestIdx = -1;
        let minStepCost = Infinity;

        for (let c = 0; c < candidates.length; c++) {
          const idx = candidates[c];
          if (pickedFlag[idx]) continue;

          let pairCost = 0;
          for (let p = 0; p < current.length; p++) {
            const ov = coExcl[idx * v + current[p]];
            pairCost += ov * (ov + 1);
          }

          // Strongly prioritize even coverage (`exclCount`) and low pair overlap (`pairCost`)
          const stepCost = exclCount[idx] * 25 + pairCost * 12 + (att > 0 ? Math.random() * 0.5 : 0);
          if (stepCost < minStepCost) {
            minStepCost = stepCost;
            bestIdx = idx;
          }
        }

        if (bestIdx === -1) break;
        pickedFlag[bestIdx] = 1;
        current.push(bestIdx);
      }

      if (current.length !== e) continue;
      const sorted = [...current].sort((a, b) => a - b);
      const sig = sorted.join(',');
      if (usedSignatures.has(sig)) continue;

      // Score maximum overlap with existing excluded sets (crucial for 19-point covering)
      let maxOv = 0;
      let sumOvSq = 0;
      for (let prev = 0; prev < excludedIndexSets.length; prev++) {
        const prevSet = excludedIndexSets[prev];
        let ov = 0;
        for (let k = 0; k < prevSet.length; k++) {
          if (pickedFlag[prevSet[k]]) ov++;
        }
        if (ov > maxOv) maxOv = ov;
        sumOvSq += ov * ov;
      }
      const totalScore = maxOv * 1000 + sumOvSq;
      if (totalScore < bestScore) {
        bestScore = totalScore;
        bestCandidate = sorted;
      }
    }

    if (bestCandidate) {
      recordSet(bestCandidate);
    } else {
      // Fallback: pick least-used random unique subset if exhausted
      const fallback = shuffle([...variableIndices]).slice(0, e).sort((a, b) => a - b);
      const sig = fallback.join(',');
      if (!usedSignatures.has(sig)) {
        recordSet(fallback);
      } else {
        // Total unique combinations C(varLen, e) exhausted
        break;
      }
    }
  }

  return { excludedIndexSets, sortedPool, validFixed };
}

/**
 * Fast Monte Carlo conditional coverage evaluation on the actual generated matrix.
 * Assumes `conditionHits` (20 or 19) drawn numbers land uniformly inside `v`.
 */
export function simulateMatrixCoverage(
  v: number,
  fixedCount: number,
  excludedIndexSets: number[][],
  conditionHits: 19 | 20,
  samples = 2500
): CoverageSimulation {
  const b = excludedIndexSets.length;
  const exact = checkExact19Guarantee(v, b, fixedCount, conditionHits);
  const bestHitCounts = new Array<number>(DRAW_SIZE + 1).fill(0);

  if (b === 0 || v < BET_SIZE) {
    return {
      samples: 0,
      conditionHits,
      exact19Guaranteed: false,
      exactReason: null,
      rate20: 0,
      rate19Plus: 0,
      rate18Plus: 0,
      rate17Plus: 0,
      rate16Plus: 0,
      rate15Plus: 0,
      minBestHit: 0,
      avgBestHit: 0,
      bestHitCounts,
    };
  }

  if (v === BET_SIZE) {
    bestHitCounts[conditionHits] = samples;
    return {
      samples,
      conditionHits,
      exact19Guaranteed: true,
      exactReason: exact.reason,
      rate20: conditionHits === 20 ? 100 : 0,
      rate19Plus: 100,
      rate18Plus: 100,
      rate17Plus: 100,
      rate16Plus: 100,
      rate15Plus: 100,
      minBestHit: conditionHits,
      avgBestHit: conditionHits,
      bestHitCounts,
    };
  }

  // Deterministic LCG PRNG so coverage numbers don't jitter wildly on minor UI toggles
  let seed = (v * 73856093) ^ (b * 19349663) ^ (conditionHits * 83492791) ^ 0x5f3759df;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const indices = new Uint8Array(v);
  for (let i = 0; i < v; i++) indices[i] = i;
  const stamp = new Int32Array(v);

  let minBest = DRAW_SIZE;
  let totalBest = 0;
  const e = excludedIndexSets[0].length;

  for (let t = 1; t <= samples; t++) {
    // Partial Fisher-Yates to sample `conditionHits` distinct indices in [0..v-1]
    for (let i = 0; i < conditionHits; i++) {
      const j = i + Math.floor(nextRand() * (v - i));
      const tmp = indices[i];
      indices[i] = indices[j];
      indices[j] = tmp;
      stamp[indices[i]] = t;
    }

    let minMissed = e;
    for (let g = 0; g < b; g++) {
      const excl = excludedIndexSets[g];
      let missed = 0;
      for (let k = 0; k < excl.length; k++) {
        if (stamp[excl[k]] === t) {
          missed++;
          if (missed >= minMissed) break;
        }
      }
      if (missed < minMissed) {
        minMissed = missed;
        if (minMissed === 0) break;
      }
    }

    const bestHit = conditionHits - minMissed;
    bestHitCounts[bestHit]++;
    totalBest += bestHit;
    if (bestHit < minBest) minBest = bestHit;
  }

  const pctAtLeast = (minH: number) => {
    let sum = 0;
    for (let h = minH; h <= DRAW_SIZE; h++) sum += bestHitCounts[h];
    return (sum / samples) * 100;
  };

  return {
    samples,
    conditionHits,
    exact19Guaranteed: exact.guaranteed,
    exactReason: exact.reason,
    rate20: pctAtLeast(20),
    rate19Plus: exact.guaranteed ? 100 : pctAtLeast(19),
    rate18Plus: exact.guaranteed ? 100 : pctAtLeast(18),
    rate17Plus: exact.guaranteed ? 100 : pctAtLeast(17),
    rate16Plus: exact.guaranteed ? 100 : pctAtLeast(16),
    rate15Plus: exact.guaranteed ? 100 : pctAtLeast(15),
    minBestHit: exact.guaranteed ? Math.max(19, minBest) : minBest,
    avgBestHit: totalBest / samples,
    bestHitCounts,
  };
}

/**
 * Evaluates both the `v`-number pool AND all `b` generated 50-number games
 * across every real historical draw in `draws` (<10ms for 3,007 draws × 30 games).
 */
export function evaluate19GamesOnHistory(
  sortedPool: number[],
  excludedIndexSets: number[][],
  draws: HistoricalDraw[]
): { games: Generated19Game[]; summary: SetBacktestSummary } {
  const v = sortedPool.length;
  const b = excludedIndexSets.length;
  const drawCount = draws.length;

  // Map number 0..99 -> pool index or -1
  const numToPoolIdx = new Int16Array(TOTAL_NUMBERS).fill(-1);
  for (let i = 0; i < v; i++) {
    numToPoolIdx[sortedPool[i]] = i;
  }

  // Inclusion counts across all `b` games
  const inclCount = new Uint16Array(v);
  inclCount.fill(b);
  for (let g = 0; g < b; g++) {
    const excl = excludedIndexSets[g];
    for (let k = 0; k < excl.length; k++) {
      inclCount[excl[k]]--;
    }
  }
  let minInclusion = b;
  let maxInclusion = 0;
  for (let i = 0; i < v; i++) {
    if (inclCount[i] < minInclusion) minInclusion = inclCount[i];
    if (inclCount[i] > maxInclusion) maxInclusion = inclCount[i];
  }

  // Average pairwise overlap between the 50-number tickets
  let avgOverlap: number | null = null;
  if (b >= 2) {
    const e = excludedIndexSets[0].length;
    const mark = new Int32Array(v);
    let pairSum = 0;
    let pairCount = 0;
    let token = 0;
    for (let i = 0; i < b; i++) {
      token++;
      const ei = excludedIndexSets[i];
      for (let k = 0; k < ei.length; k++) mark[ei[k]] = token;
      for (let j = i + 1; j < b; j++) {
        const ej = excludedIndexSets[j];
        let sharedExcl = 0;
        for (let k = 0; k < ej.length; k++) {
          if (mark[ej[k]] === token) sharedExcl++;
        }
        // |G_i ∩ G_j| = v - (2*e - sharedExcl)
        pairSum += v - (2 * e - sharedExcl);
        pairCount++;
      }
    }
    avgOverlap = pairCount > 0 ? pairSum / pairCount : null;
  }

  // Per-game accumulators
  const gBest = new Uint8Array(b);
  const gMin = new Uint8Array(b).fill(drawCount > 0 ? DRAW_SIZE : 0);
  const gSum = new Float64Array(b);
  const g15 = new Uint32Array(b);
  const g19 = new Uint32Array(b);
  const g0 = new Uint32Array(b);

  let poolHits20 = 0;
  let poolHits19 = 0;
  let poolHits18 = 0;
  let poolHits17 = 0;
  let poolHits15Plus = 0;
  let poolMaxHit = 0;
  let poolHitSum = 0;

  let contestsWith20 = 0;
  let contestsWith19 = 0;
  let contestsWith18 = 0;
  let contestsWith17 = 0;
  let contestsWith16 = 0;
  let contestsWith15 = 0;
  let contestsWith0 = 0;
  let contestsWithAnyPrize = 0;
  let totalWinningTickets = 0;
  let bestTicketHit = 0;
  let bestTicketConcurso: number | null = null;
  let bestTicketDate = '';

  const tierTickets = { p20: 0, p19: 0, p18: 0, p17: 0, p16: 0, p15: 0, p0: 0 };

  const stamp = new Int32Array(v);
  for (let d = 0; d < drawCount; d++) {
    const draw = draws[d];
    const dez = draw.dezenas;
    const token = d + 1;
    let poolHits = 0;
    for (let k = 0; k < dez.length; k++) {
      const idx = numToPoolIdx[dez[k]];
      if (idx !== -1) {
        stamp[idx] = token;
        poolHits++;
      }
    }

    poolHitSum += poolHits;
    if (poolHits > poolMaxHit) poolMaxHit = poolHits;
    if (poolHits === 20) poolHits20++;
    else if (poolHits === 19) poolHits19++;
    else if (poolHits === 18) poolHits18++;
    else if (poolHits === 17) poolHits17++;
    if (poolHits >= 15) poolHits15Plus++;

    let contestBest = 0;
    let contestHas0 = false;
    let contestWon = false;

    for (let g = 0; g < b; g++) {
      const excl = excludedIndexSets[g];
      let missed = 0;
      for (let k = 0; k < excl.length; k++) {
        if (stamp[excl[k]] === token) missed++;
      }
      const hits = poolHits - missed;
      gSum[g] += hits;
      if (hits > gBest[g]) gBest[g] = hits;
      if (hits < gMin[g]) gMin[g] = hits;
      if (hits > contestBest) contestBest = hits;

      if (hits === 0) {
        g0[g]++;
        tierTickets.p0++;
        totalWinningTickets++;
        contestHas0 = true;
        contestWon = true;
      } else if (hits >= 15) {
        g15[g]++;
        totalWinningTickets++;
        contestWon = true;
        if (hits === 20) {
          g19[g]++;
          tierTickets.p20++;
        } else if (hits === 19) {
          g19[g]++;
          tierTickets.p19++;
        } else if (hits === 18) {
          tierTickets.p18++;
        } else if (hits === 17) {
          tierTickets.p17++;
        } else if (hits === 16) {
          tierTickets.p16++;
        } else {
          tierTickets.p15++;
        }
      }
    }

    if (contestBest > bestTicketHit || bestTicketConcurso === null) {
      bestTicketHit = contestBest;
      bestTicketConcurso = draw.concurso;
      bestTicketDate = draw.data;
    }

    if (contestBest === 20) contestsWith20++;
    else if (contestBest === 19) contestsWith19++;
    else if (contestBest === 18) contestsWith18++;
    else if (contestBest === 17) contestsWith17++;
    else if (contestBest === 16) contestsWith16++;
    else if (contestBest === 15) contestsWith15++;
    if (contestHas0) contestsWith0++;
    if (contestWon) contestsWithAnyPrize++;
  }

  const games: Generated19Game[] = excludedIndexSets.map((exclIdxArr, g) => {
    const exclSet = new Set(exclIdxArr);
    const nums: number[] = [];
    const excludedFromPool: number[] = [];
    for (let i = 0; i < v; i++) {
      if (exclSet.has(i)) excludedFromPool.push(sortedPool[i]);
      else nums.push(sortedPool[i]);
    }
    return {
      id: `p19-${v}-${b}-${g + 1}`,
      index: g + 1,
      titulo: `Jogo ${g + 1}`,
      nums,
      excludedFromPool,
      bestHit: gBest[g],
      minHit: gMin[g],
      avgHits: drawCount > 0 ? gSum[g] / drawCount : 0,
      hits15Plus: g15[g],
      hits19Plus: g19[g],
      hits0: g0[g],
    };
  });

  return {
    games,
    summary: {
      drawCount,
      poolHits20,
      poolHits19,
      poolHits18,
      poolHits17,
      poolHits15Plus,
      poolMaxHit,
      poolAvgHit: drawCount > 0 ? poolHitSum / drawCount : 0,
      contestsWith20,
      contestsWith19,
      contestsWith18,
      contestsWith17,
      contestsWith16,
      contestsWith15,
      contestsWith0,
      contestsWithAnyPrize,
      totalWinningTickets,
      bestTicketHit,
      bestTicketConcurso,
      bestTicketDate,
      tierTickets,
      minInclusion,
      maxInclusion,
      avgOverlap,
    },
  };
}

export function computePool19Balance(nums: number[]): Pool19Balance {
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
  };
}
