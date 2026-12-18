import { DRAW_SIZE, TOTAL_NUMBERS } from './lotomania';
import { hypergeomProb } from './pontos19';
import type { HistoricalDraw } from './analyzer';

export interface AlternativaPrize {
  [hits: number]: number;
}

export const ALTERNATIVA_PRIZES: Record<number, AlternativaPrize> = {
  50: { 20: 50000, 19: 3000, 18: 300, 17: 60 },
  55: { 20: 15500, 19: 3500, 18: 300, 17: 50 },
  60: { 20: 10050, 19: 650, 18: 60, 17: 15 },
  65: { 20: 2210, 19: 100, 18: 15, 17: 5 },
  70: { 20: 605, 19: 50, 18: 10 },
  75: { 20: 321, 19: 3, 18: 1 },
  80: { 20: 86 },
  85: { 20: 19 },
  90: { 20: 5 },
};

export const ALTERNATIVA_TIERS = [20, 19, 18, 17] as const;
export type AlternativaTier = (typeof ALTERNATIVA_TIERS)[number];
export type AlternativaSimScope = 'grade20' | 'universo100';

export function getAlternativaPrize(gameSize: number, hits: number): number {
  const availableSizes = Object.keys(ALTERNATIVA_PRIZES)
    .map(Number)
    .sort((a, b) => a - b);
  let matchedSize = availableSizes[0];
  for (const sz of availableSizes) {
    if (sz <= gameSize) {
      matchedSize = sz;
    } else {
      break;
    }
  }
  const prizeTable = ALTERNATIVA_PRIZES[matchedSize] || {};
  return prizeTable[hits] || 0;
}

export interface AlternativaPrizeProfile {
  matchedSize: number;
  entries: { hits: AlternativaTier; prizeValue: number }[];
}

export function getAlternativaPrizeProfile(
  gameSize: number
): AlternativaPrizeProfile | null {
  if (gameSize < 50 || gameSize > 90) return null;
  const availableSizes = Object.keys(ALTERNATIVA_PRIZES)
    .map(Number)
    .sort((a, b) => a - b);
  let matchedSize = availableSizes[0];
  for (const sz of availableSizes) {
    if (sz <= gameSize) {
      matchedSize = sz;
    } else {
      break;
    }
  }
  const table = ALTERNATIVA_PRIZES[matchedSize] || {};
  const entries = ALTERNATIVA_TIERS.filter((h) => (table[h] || 0) > 0).map(
    (hits) => ({
      hits,
      prizeValue: table[hits],
    })
  );
  return { matchedSize, entries };
}

export function isAlternativaSavedGame(game: {
  titulo: string;
  nota?: string;
  nums?: number[];
}): boolean {
  if (
    /\balternativa\b/i.test(game.titulo) ||
    /\balternativa\b/i.test(game.nota ?? '')
  ) {
    return true;
  }
  return (
    /importado de texto/i.test(game.nota ?? '') &&
    (game.nums?.length ?? 0) > 50
  );
}

export function isAlternativaSavedGrade(game: {
  titulo: string;
  nota?: string;
  nums: number[];
}): boolean {
  if (!isAlternativaSavedGame(game)) return false;
  if (game.nums.length > 90) return true;
  const titulo = game.titulo.trim();
  const nota = (game.nota ?? '').trim();
  if (/dezenas\/jogo/i.test(nota)) return false;
  return (
    /^grade\b/i.test(titulo) ||
    /\bgrade\s+alternativa\b/i.test(titulo) ||
    /^grade\b/i.test(nota) ||
    /\bgrade\s+alternativa\b/i.test(nota)
  );
}

export interface AlternativaTierSimulation {
  hits: AlternativaTier;
  prizeValue: number;
  isPaid: boolean;
  /** Exact probability of 1 game hitting >= hits inside the active scenario */
  singleGameProb: number;
  /** Probability that a random draw puts >= hits of 20 inside the V-number grade */
  gradeCaptureProb: number;
  /** Minimum games needed to guarantee 100% via disjoint exclusions (only in grade20 when feasible) */
  guaranteedMaxGames: number | null;
  /** Minimum games observed across simulated trials */
  minGames: number;
  /** Average games observed/estimated across trials */
  avgGames: number;
  /** Maximum games observed (or exact 100% guaranteed bound when available) */
  maxGames: number;
  /** Historical draw hits of the active V-number pool (>= hits inside grade) */
  historicalPoolCaptures: number;
}

export interface AlternativaMinMaxSummary {
  gradeSize: number;
  gameSize: number;
  excludedPerGame: number;
  maxDisjointGames: number;
  scope: AlternativaSimScope;
  trials: number;
  historicalDrawsCount: number;
  tiers: AlternativaTierSimulation[];
  /** Summary across ANY paid prize tier for this gameSize */
  anyPaidMinGames: number;
  anyPaidAvgGames: number;
  anyPaidMaxGames: number;
  anyPaidGuaranteedMax: number | null;
  anyPaidSingleGameProb: number;
  lowestPaidTier: AlternativaTier;
}

function conditionalSingleGameProb(v: number, k: number, targetHits: number): number {
  if (v < k || k < targetHits) return 0;
  if (v === k) return 1;
  let sum = 0;
  const hi = Math.min(DRAW_SIZE, k);
  for (let h = targetHits; h <= hi; h++) {
    sum += hypergeomProb(v, DRAW_SIZE, k, h);
  }
  return Math.min(1, Math.max(0, sum));
}

function unconditionalSingleGameProb(k: number, targetHits: number): number {
  if (k < targetHits) return 0;
  let sum = 0;
  const hi = Math.min(DRAW_SIZE, k);
  for (let h = targetHits; h <= hi; h++) {
    sum += hypergeomProb(TOTAL_NUMBERS, DRAW_SIZE, k, h);
  }
  return Math.min(1, Math.max(0, sum));
}

function gradeCaptureAtLeastProb(v: number, minHits: number): number {
  if (v < minHits) return 0;
  if (v >= TOTAL_NUMBERS) return 1;
  let sum = 0;
  const hi = Math.min(DRAW_SIZE, v);
  for (let h = minHits; h <= hi; h++) {
    sum += hypergeomProb(TOTAL_NUMBERS, DRAW_SIZE, v, h);
  }
  return Math.min(1, Math.max(0, sum));
}

function getDisjointGuaranteeGames(v: number, k: number, targetHits: number): number | null {
  const e = v - k;
  const allowMiss = DRAW_SIZE - targetHits;
  if (e <= allowMiss) return 1;
  const disjointNeed = Math.floor(DRAW_SIZE / (allowMiss + 1)) + 1;
  return disjointNeed * e <= v ? disjointNeed : null;
}

function sampleGeometricTail(prob: number, rand: () => number): number {
  if (prob >= 1) return 1;
  if (prob <= 0) return Infinity;
  const u = Math.max(1e-12, Math.min(1 - 1e-12, rand()));
  return Math.max(1, Math.ceil(Math.log(1 - u) / Math.log(1 - prob)));
}

/**
 * Runs a fast, mathematically sound Monte Carlo simulation (with exact disjoint-exclusion
 * structuring in `grade20` mode and exact Geometric tail continuation beyond `SIM_CAP`)
 * to compute the minimum, average, and maximum games required to hit Alternativa prizes.
 */
export function simulateAlternativaMinMax(params: {
  gradeSize: number;
  gameSize: number;
  scope: AlternativaSimScope;
  seed?: number;
  trials?: number;
  activeGradeNums?: number[];
  historicalDraws?: HistoricalDraw[];
}): AlternativaMinMaxSummary {
  const safeV = Math.max(50, Math.min(TOTAL_NUMBERS, Math.round(params.gradeSize)));
  const safeK = Math.max(50, Math.min(90, safeV, Math.round(params.gameSize)));
  const e = safeV - safeK;
  const maxDisjointGames = e > 0 ? Math.floor(safeV / e) : 1;
  const trials = Math.max(40, Math.min(200, params.trials ?? 100));

  // Deterministic PRNG seeded by (V, K, scope, seed) so UI stays stable until inputs or seed change
  let rngState =
    ((safeV * 73856093) ^
      (safeK * 19349663) ^
      (params.scope === 'grade20' ? 0x13579bdf : 0x2468ace0) ^
      ((params.seed ?? 0) * 83492791)) >>>
    0;
  if (rngState === 0) rngState = 0x9e3779b9;
  const nextRand = () => {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  };

  // Historical grade capture count (if actual draws + grade are provided)
  const histDraws = params.historicalDraws ?? [];
  const histCaptures: Record<AlternativaTier, number> = { 20: 0, 19: 0, 18: 0, 17: 0 };
  if (params.activeGradeNums && params.activeGradeNums.length > 0 && histDraws.length > 0) {
    const gradeMark = new Uint8Array(TOTAL_NUMBERS);
    for (let i = 0; i < params.activeGradeNums.length; i++) {
      const n = params.activeGradeNums[i];
      if (n >= 0 && n < TOTAL_NUMBERS) gradeMark[n] = 1;
    }
    for (let d = 0; d < histDraws.length; d++) {
      const dez = histDraws[d].dezenas;
      let c = 0;
      for (let j = 0; j < dez.length; j++) {
        if (gradeMark[dez[j]]) c++;
      }
      if (c >= 17) histCaptures[17]++;
      if (c >= 18) histCaptures[18]++;
      if (c >= 19) histCaptures[19]++;
      if (c >= 20) histCaptures[20]++;
    }
  }

  const paidTiers = ALTERNATIVA_TIERS.filter((t) => getAlternativaPrize(safeK, t) > 0);
  const lowestPaidTier: AlternativaTier =
    paidTiers.length > 0 ? paidTiers[paidTiers.length - 1] : 20;

  // Per-tier accumulators
  const minObs: Record<AlternativaTier, number> = {
    20: Infinity,
    19: Infinity,
    18: Infinity,
    17: Infinity,
  };
  const maxObs: Record<AlternativaTier, number> = { 20: 0, 19: 0, 18: 0, 17: 0 };
  const sumObs: Record<AlternativaTier, number> = { 20: 0, 19: 0, 18: 0, 17: 0 };

  const singleProbs: Record<AlternativaTier, number> = {
    20:
      params.scope === 'grade20'
        ? conditionalSingleGameProb(safeV, safeK, 20)
        : unconditionalSingleGameProb(safeK, 20),
    19:
      params.scope === 'grade20'
        ? conditionalSingleGameProb(safeV, safeK, 19)
        : unconditionalSingleGameProb(safeK, 19),
    18:
      params.scope === 'grade20'
        ? conditionalSingleGameProb(safeV, safeK, 18)
        : unconditionalSingleGameProb(safeK, 18),
    17:
      params.scope === 'grade20'
        ? conditionalSingleGameProb(safeV, safeK, 17)
        : unconditionalSingleGameProb(safeK, 17),
  };

  const guarantees: Record<AlternativaTier, number | null> = {
    20: params.scope === 'grade20' ? getDisjointGuaranteeGames(safeV, safeK, 20) : null,
    19: params.scope === 'grade20' ? getDisjointGuaranteeGames(safeV, safeK, 19) : null,
    18: params.scope === 'grade20' ? getDisjointGuaranteeGames(safeV, safeK, 18) : null,
    17: params.scope === 'grade20' ? getDisjointGuaranteeGames(safeV, safeK, 17) : null,
  };

  const SIM_CAP = 240;

  if (params.scope === 'grade20') {
    const poolIdx = new Uint8Array(safeV);
    for (let i = 0; i < safeV; i++) poolIdx[i] = i;
    const exclPool = new Uint8Array(safeV);
    for (let i = 0; i < safeV; i++) exclPool[i] = i;
    const drawStamp = new Int32Array(safeV);

    for (let t = 1; t <= trials; t++) {
      // Sample 20 drawn indices inside 0..safeV-1
      for (let i = 0; i < DRAW_SIZE; i++) {
        const j = i + Math.floor(nextRand() * (safeV - i));
        const tmp = poolIdx[i];
        poolIdx[i] = poolIdx[j];
        poolIdx[j] = tmp;
        drawStamp[poolIdx[i]] = t;
      }

      const firstHitAt: Record<AlternativaTier, number> = { 20: 0, 19: 0, 18: 0, 17: 0 };
      let remainingTiers = 4;

      if (e === 0) {
        firstHitAt[20] = 1;
        firstHitAt[19] = 1;
        firstHitAt[18] = 1;
        firstHitAt[17] = 1;
        remainingTiers = 0;
      } else {
        for (let g = 1; g <= SIM_CAP && remainingTiers > 0; g++) {
          let missed = 0;
          if (g <= maxDisjointGames) {
            const start = (g - 1) * e;
            const end = start + e;
            for (let idx = start; idx < end; idx++) {
              if (drawStamp[idx] === t) missed++;
            }
          } else {
            // Partial Fisher-Yates for a random e-sized excluded subset
            for (let i = 0; i < e; i++) {
              const j = i + Math.floor(nextRand() * (safeV - i));
              const tmp = exclPool[i];
              exclPool[i] = exclPool[j];
              exclPool[j] = tmp;
              if (drawStamp[exclPool[i]] === t) missed++;
            }
          }

          const hits = DRAW_SIZE - missed;
          for (let ti = 0; ti < ALTERNATIVA_TIERS.length; ti++) {
            const tier = ALTERNATIVA_TIERS[ti];
            if (firstHitAt[tier] === 0 && hits >= tier) {
              firstHitAt[tier] = g;
              remainingTiers--;
            }
          }
        }
      }

      for (let ti = 0; ti < ALTERNATIVA_TIERS.length; ti++) {
        const tier = ALTERNATIVA_TIERS[ti];
        const needed =
          firstHitAt[tier] > 0
            ? firstHitAt[tier]
            : SIM_CAP + sampleGeometricTail(singleProbs[tier], nextRand);
        if (needed < minObs[tier]) minObs[tier] = needed;
        if (needed > maxObs[tier]) maxObs[tier] = needed;
        sumObs[tier] += needed;
      }
    }
  } else {
    // 'universo100': simulate draws across 0..99, playing 1 K-subset from V per draw (or geometric when rare)
    const uniIdx = new Uint8Array(TOTAL_NUMBERS);
    for (let i = 0; i < TOTAL_NUMBERS; i++) uniIdx[i] = i;
    const gameIdx = new Uint8Array(safeV);
    for (let i = 0; i < safeV; i++) gameIdx[i] = i;
    const drawStamp = new Int32Array(TOTAL_NUMBERS);
    let stampToken = 0;

    for (let t = 1; t <= trials; t++) {
      const firstHitAt: Record<AlternativaTier, number> = { 20: 0, 19: 0, 18: 0, 17: 0 };
      let remainingTiers = 4;

      for (let g = 1; g <= SIM_CAP && remainingTiers > 0; g++) {
        stampToken++;
        // Sample 20 drawn numbers from 0..99
        for (let i = 0; i < DRAW_SIZE; i++) {
          const j = i + Math.floor(nextRand() * (TOTAL_NUMBERS - i));
          const tmp = uniIdx[i];
          uniIdx[i] = uniIdx[j];
          uniIdx[j] = tmp;
          drawStamp[uniIdx[i]] = stampToken;
        }
        // Sample K numbers from 0..safeV-1
        let hits = 0;
        for (let i = 0; i < safeK; i++) {
          const j = i + Math.floor(nextRand() * (safeV - i));
          const tmp = gameIdx[i];
          gameIdx[i] = gameIdx[j];
          gameIdx[j] = tmp;
          if (drawStamp[gameIdx[i]] === stampToken) hits++;
        }

        for (let ti = 0; ti < ALTERNATIVA_TIERS.length; ti++) {
          const tier = ALTERNATIVA_TIERS[ti];
          if (firstHitAt[tier] === 0 && hits >= tier) {
            firstHitAt[tier] = g;
            remainingTiers--;
          }
        }
      }

      for (let ti = 0; ti < ALTERNATIVA_TIERS.length; ti++) {
        const tier = ALTERNATIVA_TIERS[ti];
        const needed =
          firstHitAt[tier] > 0
            ? firstHitAt[tier]
            : SIM_CAP + sampleGeometricTail(singleProbs[tier], nextRand);
        if (needed < minObs[tier]) minObs[tier] = needed;
        if (needed > maxObs[tier]) maxObs[tier] = needed;
        sumObs[tier] += needed;
      }
    }
  }

  const tiers: AlternativaTierSimulation[] = ALTERNATIVA_TIERS.map((tier) => {
    const prizeValue = getAlternativaPrize(safeK, tier);
    const guaranteed = guarantees[tier];
    const minVal = minObs[tier] === Infinity ? 1 : minObs[tier];
    const avgVal = Math.max(minVal, Math.round(sumObs[tier] / trials));
    const maxVal =
      guaranteed !== null ? guaranteed : Math.max(avgVal, maxObs[tier]);

    return {
      hits: tier,
      prizeValue,
      isPaid: prizeValue > 0,
      singleGameProb: singleProbs[tier],
      gradeCaptureProb:
        params.scope === 'grade20' ? 1 : gradeCaptureAtLeastProb(safeV, tier),
      guaranteedMaxGames: guaranteed,
      minGames: Math.min(minVal, maxVal),
      avgGames: Math.min(avgVal, maxVal),
      maxGames: maxVal,
      historicalPoolCaptures: histCaptures[tier],
    };
  });

  const lowestSummary =
    tiers.find((t) => t.hits === lowestPaidTier) ?? tiers[tiers.length - 1];

  return {
    gradeSize: safeV,
    gameSize: safeK,
    excludedPerGame: e,
    maxDisjointGames,
    scope: params.scope,
    trials,
    historicalDrawsCount: histDraws.length,
    tiers,
    anyPaidMinGames: lowestSummary.minGames,
    anyPaidAvgGames: lowestSummary.avgGames,
    anyPaidMaxGames: lowestSummary.maxGames,
    anyPaidGuaranteedMax: lowestSummary.guaranteedMaxGames,
    anyPaidSingleGameProb: lowestSummary.singleGameProb,
    lowestPaidTier,
  };
}

export const ALTERNATIVA_COMPARE_SIZES = [50, 55, 60, 65, 70, 75, 80, 85, 90] as const;

export function generateAlternativaBatch(params: {
  pool: number[];
  gameSize: number;
  gameCount: number;
  generationSeed: number;
  useDisjoint: boolean;
}): number[][] {
  const { pool, gameSize, gameCount, generationSeed, useDisjoint } = params;
  if (pool.length === 0 || gameCount <= 0) return [];
  const safeSize = Math.min(gameSize, pool.length);

  const shuffledBase = [...pool];
  let baseSeed = ((generationSeed + 1) * 2654435761) >>> 0;
  for (let j = shuffledBase.length - 1; j > 0; j--) {
    baseSeed = (Math.imul(baseSeed, 1664525) + 1013904223) >>> 0;
    const k = baseSeed % (j + 1);
    const tmp = shuffledBase[j];
    shuffledBase[j] = shuffledBase[k];
    shuffledBase[k] = tmp;
  }

  const excludedPerGame = Math.max(0, shuffledBase.length - safeSize);
  const maxDisjoint =
    useDisjoint && excludedPerGame > 0
      ? Math.floor(shuffledBase.length / excludedPerGame)
      : 0;

  const games: number[][] = [];
  for (let i = 0; i < gameCount; i++) {
    let nums: number[];
    if (excludedPerGame === 0) {
      nums = [...pool].sort((a, b) => a - b);
    } else if (i < maxDisjoint) {
      const exclStart = i * excludedPerGame;
      const exclEnd = exclStart + excludedPerGame;
      const excludedSet = new Set(shuffledBase.slice(exclStart, exclEnd));
      nums = shuffledBase.filter((n) => !excludedSet.has(n)).sort((a, b) => a - b);
    } else {
      const copy = [...pool];
      let s = ((generationSeed + 1) * 2654435761 + (i + 1) * 1597334677) >>> 0;
      for (let j = copy.length - 1; j > 0; j--) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const k = s % (j + 1);
        const tmp = copy[j];
        copy[j] = copy[k];
        copy[k] = tmp;
      }
      nums = copy.slice(0, safeSize).sort((a, b) => a - b);
    }
    games.push(nums);
  }
  return games;
}

export interface AlternativaSizeRoiRow {
  gameSize: number;
  eligible: boolean;
  investment: number;
  totalPrizes: number;
  netProfit: number;
  roiPct: number;
  premiadosCount: number;
  contestsWithPrize: number;
  hitRatePct: number;
  hits20: number;
  hits19: number;
  hits18: number;
  hits17: number;
  avgHits: number;
}

export interface AlternativaRoiComparison {
  drawsCount: number;
  poolSize: number;
  gameCount: number;
  rows: AlternativaSizeRoiRow[];
  bestRoiSize: number | null;
  mostFrequentSize: number | null;
}

export function compareAlternativaSizesROI(params: {
  pool: number[];
  draws: HistoricalDraw[];
  gameCount: number;
  generationSeed: number;
  useDisjoint: boolean;
}): AlternativaRoiComparison {
  const { pool, draws, gameCount, generationSeed, useDisjoint } = params;
  const drawCount = draws.length;
  const drawStamp = new Int32Array(TOTAL_NUMBERS);
  const drawWon = new Uint8Array(drawCount);
  let stampToken = 0;

  const rows: AlternativaSizeRoiRow[] = ALTERNATIVA_COMPARE_SIZES.map((sz) => {
    if (sz > pool.length) {
      return {
        gameSize: sz,
        eligible: false,
        investment: 0,
        totalPrizes: 0,
        netProfit: 0,
        roiPct: 0,
        premiadosCount: 0,
        contestsWithPrize: 0,
        hitRatePct: 0,
        hits20: 0,
        hits19: 0,
        hits18: 0,
        hits17: 0,
        avgHits: 0,
      };
    }

    const games = generateAlternativaBatch({
      pool,
      gameSize: sz,
      gameCount,
      generationSeed,
      useDisjoint,
    });
    const investment = games.length * drawCount * 1.0;
    let totalPrizes = 0;
    let premiadosCount = 0;
    let totalHitsSum = 0;
    let hits20 = 0;
    let hits19 = 0;
    let hits18 = 0;
    let hits17 = 0;
    drawWon.fill(0);

    for (let gIdx = 0; gIdx < games.length; gIdx++) {
      const nums = games[gIdx];
      stampToken++;
      for (let k = 0; k < nums.length; k++) {
        drawStamp[nums[k]] = stampToken;
      }

      for (let dIdx = 0; dIdx < drawCount; dIdx++) {
        const dez = draws[dIdx].dezenas;
        let hits = 0;
        for (let k = 0; k < dez.length; k++) {
          if (drawStamp[dez[k]] === stampToken) hits++;
        }
        totalHitsSum += hits;
        if (hits >= 17) {
          if (hits === 20) hits20++;
          else if (hits === 19) hits19++;
          else if (hits === 18) hits18++;
          else if (hits === 17) hits17++;
          const prize = getAlternativaPrize(sz, hits);
          if (prize > 0) {
            totalPrizes += prize;
            premiadosCount++;
            drawWon[dIdx] = 1;
          }
        }
      }
    }

    let contestsWithPrize = 0;
    for (let dIdx = 0; dIdx < drawCount; dIdx++) {
      if (drawWon[dIdx]) contestsWithPrize++;
    }

    const netProfit = totalPrizes - investment;
    const roiPct = investment > 0 ? (totalPrizes / investment) * 100 : 0;
    const hitRatePct = drawCount > 0 ? (contestsWithPrize / drawCount) * 100 : 0;
    const totalEvaluated = games.length * drawCount;

    return {
      gameSize: sz,
      eligible: true,
      investment,
      totalPrizes,
      netProfit,
      roiPct,
      premiadosCount,
      contestsWithPrize,
      hitRatePct,
      hits20,
      hits19,
      hits18,
      hits17,
      avgHits: totalEvaluated > 0 ? totalHitsSum / totalEvaluated : 0,
    };
  });

  const eligibleRows = rows.filter((r) => r.eligible);
  let bestRoiSize: number | null = null;
  let mostFrequentSize: number | null = null;

  if (eligibleRows.length > 0 && drawCount > 0) {
    const byRoi = [...eligibleRows].sort(
      (a, b) =>
        b.roiPct - a.roiPct ||
        b.totalPrizes - a.totalPrizes ||
        b.contestsWithPrize - a.contestsWithPrize ||
        a.gameSize - b.gameSize
    );
    if (byRoi[0].totalPrizes > 0) {
      bestRoiSize = byRoi[0].gameSize;
    }

    const byFreq = [...eligibleRows].sort(
      (a, b) =>
        b.contestsWithPrize - a.contestsWithPrize ||
        b.premiadosCount - a.premiadosCount ||
        b.roiPct - a.roiPct ||
        a.gameSize - b.gameSize
    );
    if (byFreq[0].contestsWithPrize > 0) {
      mostFrequentSize = byFreq[0].gameSize;
    }
  }

  return {
    drawsCount: drawCount,
    poolSize: pool.length,
    gameCount,
    rows,
    bestRoiSize,
    mostFrequentSize,
  };
}

export interface AlternativaGuaranteeTierRow {
  hits: AlternativaTier;
  prizeValue: number;
  isPaid: boolean;
  isGuaranteedInGrade: boolean;
  gamesNeededForGuarantee: number | null;
  missingGamesForGuarantee: number | null;
  grade20Prob: number;
  universo100Prob: number;
}

export interface AlternativaCurrentGuarantee {
  gradeSize: number;
  gameSize: number;
  gameCount: number;
  excludedPerGame: number;
  useDisjoint: boolean;
  maxDisjointGames: number;
  disjointGamesUsed: number;
  guaranteedMinHitsInGrade: number;
  guaranteedMinHitsUniversal: number;
  guaranteedPrizeInGrade: number;
  nextGuaranteeTarget: {
    hits: number;
    totalGamesNeeded: number;
    extraGamesNeeded: number;
    prizeValue: number;
  } | null;
  tiers: AlternativaGuaranteeTierRow[];
}

function logBinom(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  let res = 0;
  for (let i = 1; i <= k; i++) {
    res += Math.log(n - k + i) - Math.log(i);
  }
  return res;
}

function exactDisjoint20ConditionalProb(v: number, k: number, disjointUsed: number): number {
  const e = v - k;
  if (e <= 0) return 1;
  const d = Math.max(1, disjointUsed);
  const logDen = logBinom(v, DRAW_SIZE);
  let sum = 0;
  for (let j = 1; j <= d; j++) {
    if (v - j * e < DRAW_SIZE) break;
    const term = Math.exp(logBinom(d, j) + logBinom(v - j * e, DRAW_SIZE) - logDen);
    sum += (j % 2 === 1 ? 1 : -1) * term;
  }
  return Math.min(1, Math.max(0, sum));
}

export function evaluateAlternativaGuarantee(params: {
  gradeSize: number;
  gameSize: number;
  gameCount: number;
  useDisjoint: boolean;
  games?: number[][];
  poolNums?: number[];
}): AlternativaCurrentGuarantee {
  const safeV = Math.max(50, Math.min(TOTAL_NUMBERS, Math.round(params.gradeSize)));
  const safeK = Math.max(50, Math.min(90, safeV, Math.round(params.gameSize)));
  const safeG = Math.max(1, Math.min(200, Math.round(params.gameCount)));
  const e = safeV - safeK;
  const maxDisjointGames = e > 0 ? Math.floor(safeV / e) : 1;
  const disjointGamesUsed =
    e === 0 ? 1 : params.useDisjoint ? Math.min(safeG, maxDisjointGames) : 1;

  const worstMissInGrade =
    e === 0
      ? 0
      : Math.min(e, Math.floor(DRAW_SIZE / Math.max(1, disjointGamesUsed)));
  const guaranteedMinHitsInGrade = Math.max(0, DRAW_SIZE - worstMissInGrade);
  const guaranteedMinHitsUniversal = Math.max(
    0,
    DRAW_SIZE - (TOTAL_NUMBERS - safeK)
  );
  const guaranteedPrizeInGrade = getAlternativaPrize(safeK, guaranteedMinHitsInGrade);

  // Build active games for coverage simulation
  const pool =
    params.poolNums && params.poolNums.length >= safeV
      ? params.poolNums.slice(0, safeV)
      : Array.from({ length: safeV }, (_, i) => i);
  const activeGames =
    params.games && params.games.length > 0
      ? params.games
      : generateAlternativaBatch({
          pool,
          gameSize: safeK,
          gameCount: safeG,
          generationSeed: 0,
          useDisjoint: params.useDisjoint,
        });

  const G = activeGames.length;
  // Inverted index number (0..99) -> game indices for O(20 * avg_membership) simulation
  const membershipList: number[][] = Array.from({ length: TOTAL_NUMBERS }, () => []);
  for (let gi = 0; gi < G; gi++) {
    const nums = activeGames[gi];
    for (let j = 0; j < nums.length; j++) {
      const n = nums[j];
      if (n >= 0 && n < TOTAL_NUMBERS) membershipList[n].push(gi);
    }
  }

  const SIM_TRIALS = 450;
  let rng =
    ((safeV * 73856093) ^
      (safeK * 19349663) ^
      (safeG * 83492791) ^
      (params.useDisjoint ? 0x1f2e3d4c : 0x5a6b7c8d)) >>>
    0;
  if (rng === 0) rng = 0x9e3779b9;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  const gradeWins: Record<AlternativaTier, number> = { 20: 0, 19: 0, 18: 0, 17: 0 };
  const uniWins: Record<AlternativaTier, number> = { 20: 0, 19: 0, 18: 0, 17: 0 };
  const hitCounts = new Uint8Array(G);

  // 1) Simulate draws inside pool (grade20)
  const poolShuffle = [...pool];
  for (let t = 0; t < SIM_TRIALS; t++) {
    hitCounts.fill(0);
    for (let i = 0; i < DRAW_SIZE; i++) {
      const j = i + Math.floor(nextRand() * (poolShuffle.length - i));
      const tmp = poolShuffle[i];
      poolShuffle[i] = poolShuffle[j];
      poolShuffle[j] = tmp;
      const list = membershipList[poolShuffle[i]];
      for (let li = 0; li < list.length; li++) {
        hitCounts[list[li]]++;
      }
    }
    let bestHit = 0;
    for (let gi = 0; gi < G; gi++) {
      if (hitCounts[gi] > bestHit) bestHit = hitCounts[gi];
    }
    if (bestHit >= 17) gradeWins[17]++;
    if (bestHit >= 18) gradeWins[18]++;
    if (bestHit >= 19) gradeWins[19]++;
    if (bestHit >= 20) gradeWins[20]++;
  }

  // 2) Simulate draws across 0..99 (universo100), unless pool already covers all 100 numbers
  const uniShuffle = Array.from({ length: TOTAL_NUMBERS }, (_, i) => i);
  if (safeV < TOTAL_NUMBERS) {
    for (let t = 0; t < SIM_TRIALS; t++) {
      hitCounts.fill(0);
      for (let i = 0; i < DRAW_SIZE; i++) {
        const j = i + Math.floor(nextRand() * (TOTAL_NUMBERS - i));
        const tmp = uniShuffle[i];
        uniShuffle[i] = uniShuffle[j];
        uniShuffle[j] = tmp;
        const list = membershipList[uniShuffle[i]];
        for (let li = 0; li < list.length; li++) {
          hitCounts[list[li]]++;
        }
      }
      let bestHit = 0;
      for (let gi = 0; gi < G; gi++) {
        if (hitCounts[gi] > bestHit) bestHit = hitCounts[gi];
      }
      if (bestHit >= 17) uniWins[17]++;
      if (bestHit >= 18) uniWins[18]++;
      if (bestHit >= 19) uniWins[19]++;
      if (bestHit >= 20) uniWins[20]++;
    }
  }

  const tiers: AlternativaGuaranteeTierRow[] = ALTERNATIVA_TIERS.map((tier) => {
    const prizeValue = getAlternativaPrize(safeK, tier);
    const isGuaranteedInGrade = guaranteedMinHitsInGrade >= tier;
    const rawNeed = params.useDisjoint
      ? getDisjointGuaranteeGames(safeV, safeK, tier)
      : e === 0
        ? 1
        : null;
    const gamesNeededForGuarantee = rawNeed;
    const missingGamesForGuarantee =
      rawNeed !== null ? Math.max(0, rawNeed - safeG) : null;

    let grade20Prob: number;
    if (isGuaranteedInGrade) {
      grade20Prob = 1;
    } else if (tier === 20 && params.useDisjoint && safeG <= maxDisjointGames) {
      grade20Prob = Math.min(0.9999, exactDisjoint20ConditionalProb(safeV, safeK, safeG));
    } else if (safeG === 1) {
      grade20Prob = Math.min(0.9999, conditionalSingleGameProb(safeV, safeK, tier));
    } else {
      const mcProb = gradeWins[tier] / SIM_TRIALS;
      if (mcProb > 0) {
        grade20Prob = Math.min(0.999, mcProb);
      } else {
        const p1 = conditionalSingleGameProb(safeV, safeK, tier);
        grade20Prob = Math.min(0.999, 1 - Math.pow(1 - p1, safeG));
      }
    }

    let universo100Prob: number;
    if (safeV >= TOTAL_NUMBERS) {
      universo100Prob = grade20Prob;
    } else if (tier === 20) {
      universo100Prob = gradeCaptureAtLeastProb(safeV, 20) * grade20Prob;
    } else if (safeG === 1) {
      universo100Prob = unconditionalSingleGameProb(safeK, tier);
    } else {
      const mcUni = uniWins[tier] / SIM_TRIALS;
      if (mcUni > 0) {
        universo100Prob = Math.min(0.999, mcUni);
      } else {
        const p1 = unconditionalSingleGameProb(safeK, tier);
        universo100Prob = Math.min(0.999, 1 - Math.pow(1 - p1, safeG));
      }
    }

    return {
      hits: tier,
      prizeValue,
      isPaid: prizeValue > 0,
      isGuaranteedInGrade,
      gamesNeededForGuarantee,
      missingGamesForGuarantee,
      grade20Prob,
      universo100Prob,
    };
  });

  // Next reachable guarantee target above current guaranteedMinHitsInGrade
  let nextGuaranteeTarget: AlternativaCurrentGuarantee['nextGuaranteeTarget'] = null;
  if (params.useDisjoint && guaranteedMinHitsInGrade < 20) {
    // Prefer next reachable paid tier first, otherwise next higher tier 17..20
    const candidates = [17, 18, 19, 20].filter((h) => h > guaranteedMinHitsInGrade);
    const paidFirst = candidates.filter((h) => getAlternativaPrize(safeK, h) > 0);
    const ordered = [...paidFirst, ...candidates.filter((h) => getAlternativaPrize(safeK, h) === 0)];
    for (const targetH of ordered) {
      const need = getDisjointGuaranteeGames(safeV, safeK, targetH);
      if (need !== null && need > safeG && need <= 200) {
        nextGuaranteeTarget = {
          hits: targetH,
          totalGamesNeeded: need,
          extraGamesNeeded: need - safeG,
          prizeValue: getAlternativaPrize(safeK, targetH),
        };
        break;
      }
    }
  }

  return {
    gradeSize: safeV,
    gameSize: safeK,
    gameCount: safeG,
    excludedPerGame: e,
    useDisjoint: params.useDisjoint,
    maxDisjointGames,
    disjointGamesUsed,
    guaranteedMinHitsInGrade,
    guaranteedMinHitsUniversal,
    guaranteedPrizeInGrade,
    nextGuaranteeTarget,
    tiers,
  };
}


