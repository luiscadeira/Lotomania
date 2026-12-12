import type { HistoricalDraw } from './analyzer';

export const MEGASENA_ALT_TOTAL_NUMBERS = 60;
export const MEGASENA_ALT_DRAW_SIZE = 6;

export const MEGASENA_ALT_SIZES = [
  7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25, 30, 35, 40, 45,
] as const;
export type MegaSenaAltGameSize = (typeof MEGASENA_ALT_SIZES)[number];

export const MEGASENA_ALT_PRIZE_TIERS = [6, 5, 4] as const;
export type MegaSenaAltPrizeTier = (typeof MEGASENA_ALT_PRIZE_TIERS)[number];

export const MEGASENA_PRIMOS = new Set([
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59,
]);

export const MEGASENA_MOLDURA = new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
  11, 20,
  21, 30,
  31, 40,
  41, 50,
  51, 52, 53, 54, 55, 56, 57, 58, 59, 60,
]);

export interface MegaSenaAltProfile {
  size: MegaSenaAltGameSize;
  apostaMinima: number;
  apostaMaxima: number;
  premiacaoMaxima: number;
  bilhete: number;
  prizes: Partial<Record<MegaSenaAltPrizeTier, number>>;
}

export const MEGASENA_ALT_PROFILES: Record<MegaSenaAltGameSize, MegaSenaAltProfile> = {
  7: {
    size: 7,
    apostaMinima: 1,
    apostaMaxima: 1,
    premiacaoMaxima: 120_000,
    bilhete: 1,
    prizes: { 6: 120_000, 5: 2_001, 4: 200 },
  },
  8: {
    size: 8,
    apostaMinima: 1,
    apostaMaxima: 2.5,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 20_001, 5: 1_901, 4: 100 },
  },
  9: {
    size: 9,
    apostaMinima: 1,
    apostaMaxima: 3,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 17_001, 5: 1_001 },
  },
  10: {
    size: 10,
    apostaMinima: 1,
    apostaMaxima: 4,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 14_101, 5: 511 },
  },
  11: {
    size: 11,
    apostaMinima: 1,
    apostaMaxima: 4,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 13_101, 5: 311 },
  },
  12: {
    size: 12,
    apostaMinima: 1,
    apostaMaxima: 5,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 12_101, 5: 111 },
  },
  13: {
    size: 13,
    apostaMinima: 1,
    apostaMaxima: 5,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 11_601, 5: 50 },
  },
  14: {
    size: 14,
    apostaMinima: 1,
    apostaMaxima: 6,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 9_601, 5: 40 },
  },
  15: {
    size: 15,
    apostaMinima: 1,
    apostaMaxima: 7,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 7_601, 5: 30 },
  },
  16: {
    size: 16,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 5_001 },
  },
  17: {
    size: 17,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 2_610 },
  },
  18: {
    size: 18,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 1_610 },
  },
  19: {
    size: 19,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 1_010 },
  },
  20: {
    size: 20,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 801 },
  },
  25: {
    size: 25,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 166 },
  },
  30: {
    size: 30,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 59 },
  },
  35: {
    size: 35,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 23 },
  },
  40: {
    size: 40,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 10 },
  },
  45: {
    size: 45,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 6: 2.2 },
  },
};

export function isMegaSenaAltSize(value: number): value is MegaSenaAltGameSize {
  return (MEGASENA_ALT_SIZES as readonly number[]).includes(value);
}

export function clampMegaSenaAltSize(size: number): MegaSenaAltGameSize {
  const rounded = Math.round(size);
  if (isMegaSenaAltSize(rounded)) return rounded;
  let best: MegaSenaAltGameSize = MEGASENA_ALT_SIZES[0];
  let minDist = Infinity;
  for (const candidate of MEGASENA_ALT_SIZES) {
    const dist = Math.abs(candidate - rounded);
    if (dist < minDist) {
      minDist = dist;
      best = candidate;
    }
  }
  return best;
}

export function clampMegaSenaAltStake(size: MegaSenaAltGameSize, stake: number): number {
  const profile = MEGASENA_ALT_PROFILES[size];
  if (!Number.isFinite(stake)) return profile.bilhete;
  return Math.max(
    profile.apostaMinima,
    Math.min(profile.apostaMaxima, Math.round(stake * 100) / 100)
  );
}

export function getMegaSenaAltPrize(
  gameSize: number,
  hits: number,
  stake = 1
): number {
  const clampedSize = clampMegaSenaAltSize(gameSize);
  const profile = MEGASENA_ALT_PROFILES[clampedSize];
  const base = profile.prizes[hits as MegaSenaAltPrizeTier] ?? 0;
  if (base <= 0) return 0;
  const effectiveStake = clampMegaSenaAltStake(clampedSize, stake);
  return Math.min(profile.premiacaoMaxima, Math.round(base * effectiveStake * 100) / 100);
}

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const kk = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= kk; i++) {
    res = (res * (n - kk + i)) / i;
  }
  return res;
}

/** Exact probability of hitting `hits` out of 6 drawn numbers when picking `gameSize` from 60 */
export function megaSenaAltHitProb(gameSize: number, hits: number): number {
  const k = clampMegaSenaAltSize(gameSize);
  if (hits < 0 || hits > MEGASENA_ALT_DRAW_SIZE || hits > k) return 0;
  const total = comb(MEGASENA_ALT_TOTAL_NUMBERS, MEGASENA_ALT_DRAW_SIZE);
  const fav =
    comb(k, hits) *
    comb(MEGASENA_ALT_TOTAL_NUMBERS - k, MEGASENA_ALT_DRAW_SIZE - hits);
  return fav / total;
}

export function megaSenaAltGradeCaptureAtLeastProb(v: number, minHits: number): number {
  if (v < minHits) return 0;
  if (v >= MEGASENA_ALT_TOTAL_NUMBERS) return 1;
  const total = comb(MEGASENA_ALT_TOTAL_NUMBERS, MEGASENA_ALT_DRAW_SIZE);
  let sum = 0;
  const hi = Math.min(MEGASENA_ALT_DRAW_SIZE, v);
  for (let h = minHits; h <= hi; h++) {
    sum +=
      (comb(v, h) * comb(MEGASENA_ALT_TOTAL_NUMBERS - v, MEGASENA_ALT_DRAW_SIZE - h)) /
      total;
  }
  return Math.min(1, Math.max(0, sum));
}

export function formatMegaSenaAltNum(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatMegaSenaAltGameList(nums: number[]): string {
  return [...nums]
    .sort((a, b) => a - b)
    .map(formatMegaSenaAltNum)
    .join(' ');
}

export interface MegaSenaAltGameStats {
  total: number;
  pares: number;
  impares: number;
  baixas: number; // 01..30
  altas: number; // 31..60
  moldura: number;
  miolo: number;
  primos: number;
  soma: number;
  repetidasUltimo: number | null;
  linhas: [number, number, number, number, number, number];
}

export function calcMegaSenaAltGameStats(
  nums: number[],
  latestDrawSet: Set<number> | null
): MegaSenaAltGameStats {
  let pares = 0;
  let baixas = 0;
  let moldura = 0;
  let primos = 0;
  let soma = 0;
  let repetidas = 0;
  const linhas: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];

  for (const n of nums) {
    if (n < 1 || n > MEGASENA_ALT_TOTAL_NUMBERS) continue;
    if (n % 2 === 0) pares++;
    if (n <= 30) baixas++;
    if (MEGASENA_MOLDURA.has(n)) moldura++;
    if (MEGASENA_PRIMOS.has(n)) primos++;
    soma += n;
    if (latestDrawSet && latestDrawSet.has(n)) repetidas++;
    const idx = n - 1;
    linhas[Math.floor(idx / 10)]++;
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
    repetidasUltimo: latestDrawSet && latestDrawSet.size === 6 ? repetidas : null,
    linhas,
  };
}

export interface MegaSenaNumberStat {
  num: number; // 1..60
  freq: number;
  pct: number;
  atraso: number;
  maxAtraso: number;
  saiuUltimo: boolean;
}

export interface MegaSenaLineStat {
  index: number;
  label: string;
  totalHits: number;
  avgPerDraw: number;
  numbers: number[];
}

export interface MegaSenaPeriodAnalysis {
  drawCount: number;
  firstConcurso: number | null;
  lastConcurso: number | null;
  firstDate: string;
  lastDate: string;
  numberStats: MegaSenaNumberStat[];
  maxFreq: number;
  minFreq: number;
  maxAtrasoAtual: number;
  hottest: MegaSenaNumberStat[];
  coldest: MegaSenaNumberStat[];
  mostOverdue: MegaSenaNumberStat[];
  avgPares: number;
  avgImpares: number;
  avgBaixas: number;
  avgAltas: number;
  avgMoldura: number;
  avgPrimos: number;
  avgSoma: number;
  lineStats: MegaSenaLineStat[];
}

export function analyzeMegaSenaDraws(
  draws: HistoricalDraw[],
  windowLimit: number | 'all'
): MegaSenaPeriodAnalysis {
  const orderedDesc = [...draws].sort((a, b) => b.concurso - a.concurso);
  const sliced =
    windowLimit === 'all' ? orderedDesc : orderedDesc.slice(0, Math.max(1, windowLimit));

  const drawCount = sliced.length;
  const freq = new Int32Array(MEGASENA_ALT_TOTAL_NUMBERS + 1);
  const lastSeenIndex = new Int32Array(MEGASENA_ALT_TOTAL_NUMBERS + 1).fill(-1);
  const prevSeenIndex = new Int32Array(MEGASENA_ALT_TOTAL_NUMBERS + 1).fill(-1);
  const maxGap = new Int32Array(MEGASENA_ALT_TOTAL_NUMBERS + 1);
  const lineTotals = [0, 0, 0, 0, 0, 0];

  let sumPares = 0;
  let sumBaixas = 0;
  let sumMoldura = 0;
  let sumPrimos = 0;
  let sumSoma = 0;

  const chrono = [...sliced].reverse();
  for (let t = 0; t < chrono.length; t++) {
    const draw = chrono[t];
    let dPares = 0;
    let dBaixas = 0;
    let dMoldura = 0;
    let dPrimos = 0;
    let dSoma = 0;

    for (const n of draw.dezenas) {
      if (n < 1 || n > MEGASENA_ALT_TOTAL_NUMBERS) continue;
      freq[n]++;
      if (n % 2 === 0) dPares++;
      if (n <= 30) dBaixas++;
      if (MEGASENA_MOLDURA.has(n)) dMoldura++;
      if (MEGASENA_PRIMOS.has(n)) dPrimos++;
      dSoma += n;
      lineTotals[Math.floor((n - 1) / 10)]++;

      if (prevSeenIndex[n] !== -1) {
        const gap = t - prevSeenIndex[n] - 1;
        if (gap > maxGap[n]) maxGap[n] = gap;
      } else {
        maxGap[n] = Math.max(maxGap[n], t);
      }
      prevSeenIndex[n] = t;
    }

    sumPares += dPares;
    sumBaixas += dBaixas;
    sumMoldura += dMoldura;
    sumPrimos += dPrimos;
    sumSoma += dSoma;
  }

  for (let i = 0; i < sliced.length; i++) {
    for (const n of sliced[i].dezenas) {
      if (n >= 1 && n <= MEGASENA_ALT_TOTAL_NUMBERS && lastSeenIndex[n] === -1) {
        lastSeenIndex[n] = i;
      }
    }
  }

  const numberStats: MegaSenaNumberStat[] = [];
  let maxFreq = 0;
  let minFreq = drawCount > 0 ? Infinity : 0;
  let maxAtrasoAtual = 0;

  for (let n = 1; n <= MEGASENA_ALT_TOTAL_NUMBERS; n++) {
    const f = freq[n];
    const atraso = lastSeenIndex[n] === -1 ? drawCount : lastSeenIndex[n];
    const maxAtraso = Math.max(
      maxGap[n],
      prevSeenIndex[n] === -1 ? drawCount : drawCount - 1 - prevSeenIndex[n]
    );
    const pct = drawCount > 0 ? (f / drawCount) * 100 : 0;
    if (f > maxFreq) maxFreq = f;
    if (f < minFreq) minFreq = f;
    if (atraso > maxAtrasoAtual) maxAtrasoAtual = atraso;

    numberStats.push({
      num: n,
      freq: f,
      pct,
      atraso,
      maxAtraso,
      saiuUltimo: atraso === 0 && drawCount > 0,
    });
  }

  if (minFreq === Infinity) minFreq = 0;

  const hottest = [...numberStats]
    .sort((a, b) => b.freq - a.freq || a.atraso - b.atraso || a.num - b.num)
    .slice(0, 12);
  const coldest = [...numberStats]
    .sort((a, b) => a.freq - b.freq || b.atraso - a.atraso || a.num - b.num)
    .slice(0, 12);
  const mostOverdue = [...numberStats]
    .sort((a, b) => b.atraso - a.atraso || b.freq - a.freq || a.num - b.num)
    .slice(0, 12);

  const lineStats: MegaSenaLineStat[] = Array.from({ length: 6 }, (_, i) => {
    const start = i * 10 + 1;
    return {
      index: i,
      label: `L${i + 1} (${formatMegaSenaAltNum(start)}–${formatMegaSenaAltNum(start + 9)})`,
      totalHits: lineTotals[i],
      avgPerDraw: drawCount > 0 ? lineTotals[i] / drawCount : 0,
      numbers: Array.from({ length: 10 }, (_, c) => start + c),
    };
  });

  const denom = Math.max(1, drawCount);
  const lastDraw = sliced[0] ?? null;
  const firstDraw = sliced[sliced.length - 1] ?? null;

  return {
    drawCount,
    firstConcurso: firstDraw?.concurso ?? null,
    lastConcurso: lastDraw?.concurso ?? null,
    firstDate: firstDraw?.data ?? '',
    lastDate: lastDraw?.data ?? '',
    numberStats,
    maxFreq,
    minFreq,
    maxAtrasoAtual,
    hottest,
    coldest,
    mostOverdue,
    avgPares: drawCount > 0 ? sumPares / denom : 3,
    avgImpares: drawCount > 0 ? 6 - sumPares / denom : 3,
    avgBaixas: drawCount > 0 ? sumBaixas / denom : 3,
    avgAltas: drawCount > 0 ? 6 - sumBaixas / denom : 3,
    avgMoldura: drawCount > 0 ? sumMoldura / denom : 2.8,
    avgPrimos: drawCount > 0 ? sumPrimos / denom : 1.7,
    avgSoma: drawCount > 0 ? sumSoma / denom : 183,
    lineStats,
  };
}

export interface MegaSenaAltSizeROISummary {
  size: MegaSenaAltGameSize;
  apostaMinima: number;
  apostaMaxima: number;
  premiacaoMaxima: number;
  prize6: number;
  prize5: number;
  prize4: number;
  prob6: number;
  odds6: number;
  prob5OrBetter: number;
  prob4OrBetter: number;
  expectedReturnAtBase1: number;
}

export function compareMegaSenaAltSizesROI(stake = 1): MegaSenaAltSizeROISummary[] {
  return MEGASENA_ALT_SIZES.map((size) => {
    const profile = MEGASENA_ALT_PROFILES[size];
    const p6 = megaSenaAltHitProb(size, 6);
    const p5 = megaSenaAltHitProb(size, 5);
    const p4 = megaSenaAltHitProb(size, 4);
    const prize6 = getMegaSenaAltPrize(size, 6, stake);
    const prize5 = getMegaSenaAltPrize(size, 5, stake);
    const prize4 = getMegaSenaAltPrize(size, 4, stake);

    return {
      size,
      apostaMinima: profile.apostaMinima,
      apostaMaxima: profile.apostaMaxima,
      premiacaoMaxima: profile.premiacaoMaxima,
      prize6,
      prize5,
      prize4,
      prob6: p6,
      odds6: p6 > 0 ? Math.round(1 / p6) : 0,
      prob5OrBetter: p6 + (prize5 > 0 ? p5 : 0),
      prob4OrBetter: p6 + (prize5 > 0 ? p5 : 0) + (prize4 > 0 ? p4 : 0),
      expectedReturnAtBase1: p6 * prize6 + p5 * prize5 + p4 * prize4,
    };
  });
}

export type MegaSenaAltGeneratorMode = 'estrategia' | 'disjunto' | 'surpresinha';

export function generateMegaSenaAltBatch(params: {
  pool: number[];
  gameSize: MegaSenaAltGameSize;
  gameCount: number;
  fixedNums?: number[];
  analysis?: MegaSenaPeriodAnalysis | null;
  mode: MegaSenaAltGeneratorMode;
  generationSeed?: number;
}): number[][] {
  const validPool = Array.from(
    new Set(params.pool.filter((n) => n >= 1 && n <= MEGASENA_ALT_TOTAL_NUMBERS))
  ).sort((a, b) => a - b);

  const fallbackPool =
    validPool.length >= params.gameSize
      ? validPool
      : Array.from({ length: MEGASENA_ALT_TOTAL_NUMBERS }, (_, i) => i + 1);

  const fixed = Array.from(
    new Set(
      (params.fixedNums ?? []).filter((n) => fallbackPool.includes(n))
    )
  ).slice(0, params.gameSize);

  const freePool = fallbackPool.filter((n) => !fixed.includes(n));
  const needFromFree = params.gameSize - fixed.length;
  const count = Math.max(1, Math.min(200, params.gameCount));
  const seed = params.generationSeed ?? 0;

  let rng =
    ((fallbackPool.length * 73856093) ^
      (params.gameSize * 19349663) ^
      (count * 83492791) ^
      ((seed + 1) * 2654435761)) >>>
    0;
  if (rng === 0) rng = 0x9e3779b9;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  if (needFromFree <= 0) {
    return Array.from({ length: count }, () => [...fixed].sort((a, b) => a - b));
  }

  // Score numbers for strategy mode (frequency + overdue + line balance)
  const scoreMap = new Map<number, number>();
  if (params.analysis && params.analysis.drawCount > 0) {
    const maxF = Math.max(1, params.analysis.maxFreq);
    const maxA = Math.max(1, params.analysis.maxAtrasoAtual);
    for (const st of params.analysis.numberStats) {
      const fNorm = st.freq / maxF;
      const aNorm = st.atraso / maxA;
      scoreMap.set(st.num, 0.58 * fNorm + 0.42 * aNorm);
    }
  } else {
    for (let n = 1; n <= MEGASENA_ALT_TOTAL_NUMBERS; n++) scoreMap.set(n, 0.5);
  }

  const pickWeightedRandom = (candidates: number[], take: number): number[] => {
    const poolCopy = [...candidates];
    const chosen: number[] = [];
    while (chosen.length < take && poolCopy.length > 0) {
      let totalWeight = 0;
      const weights = poolCopy.map((n) => {
        const base =
          params.mode === 'surpresinha'
            ? 1
            : 0.45 + (scoreMap.get(n) ?? 0.5) * 1.4;
        totalWeight += base;
        return base;
      });
      let r = nextRand() * totalWeight;
      let pickedIdx = poolCopy.length - 1;
      for (let i = 0; i < poolCopy.length; i++) {
        r -= weights[i];
        if (r <= 0) {
          pickedIdx = i;
          break;
        }
      }
      chosen.push(poolCopy[pickedIdx]);
      poolCopy.splice(pickedIdx, 1);
    }
    return chosen;
  };

  const games: number[][] = [];
  const seenKeys = new Set<string>();

  if (params.mode === 'disjunto') {
    const orderedFree = [...freePool];
    if (params.analysis && params.analysis.drawCount > 0) {
      orderedFree.sort((a, b) => (scoreMap.get(b) ?? 0) - (scoreMap.get(a) ?? 0));
    }
    // Rotate shuffled order deterministically per seed so clicking "Regerar" rotates coverage
    for (let i = orderedFree.length - 1; i > 0; i--) {
      if (seed > 0) {
        const j = Math.floor(nextRand() * (i + 1));
        const tmp = orderedFree[i];
        orderedFree[i] = orderedFree[j];
        orderedFree[j] = tmp;
      }
    }

    const totalFree = orderedFree.length;
    const excludeCount = Math.max(0, totalFree - needFromFree);

    // If excluded set is smaller or equal to included set (e.g. 30..45 dezenas in 60),
    // rotate disjoint excluded subsets; otherwise rotate disjoint included blocks.
    if (excludeCount > 0 && excludeCount <= needFromFree) {
      for (let g = 0; g < count; g++) {
        const start = (g * excludeCount) % totalFree;
        const excludedIdx = new Set<number>();
        for (let k = 0; k < excludeCount; k++) {
          excludedIdx.add((start + k) % totalFree);
        }
        const picked = orderedFree.filter((_, idx) => !excludedIdx.has(idx));
        const full = [...fixed, ...picked.slice(0, needFromFree)].sort((a, b) => a - b);
        games.push(full);
      }
      return games;
    }

    // Rotate disjoint/minimal-overlap included blocks
    for (let g = 0; g < count; g++) {
      const start = (g * needFromFree) % totalFree;
      const picked: number[] = [];
      for (let k = 0; k < needFromFree; k++) {
        picked.push(orderedFree[(start + k) % totalFree]);
      }
      const full = [...fixed, ...picked].sort((a, b) => a - b);
      const key = full.join(',');
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        games.push(full);
      } else {
        const fallback = [...fixed, ...pickWeightedRandom(freePool, needFromFree)].sort(
          (a, b) => a - b
        );
        games.push(fallback);
      }
    }
    return games;
  }

  // 'estrategia' or 'surpresinha': generate candidates and score balance (even/odd & low/high)
  let attempts = 0;
  const maxAttempts = count * 12;
  while (games.length < count && attempts < maxAttempts) {
    attempts++;
    let bestCandidate: number[] | null = null;
    let bestPenalty = Infinity;

    const sampleIterations = params.mode === 'estrategia' ? 4 : 1;
    for (let s = 0; s < sampleIterations; s++) {
      const picked = pickWeightedRandom(freePool, needFromFree);
      const full = [...fixed, ...picked].sort((a, b) => a - b);
      if (params.mode === 'surpresinha') {
        bestCandidate = full;
        break;
      }
      let even = 0;
      let low = 0;
      for (const n of full) {
        if (n % 2 === 0) even++;
        if (n <= 30) low++;
      }
      const targetHalf = full.length / 2;
      const penalty = Math.abs(even - targetHalf) + Math.abs(low - targetHalf);
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestCandidate = full;
      }
    }

    if (bestCandidate) {
      const key = bestCandidate.join(',');
      if (!seenKeys.has(key) || attempts >= maxAttempts - count) {
        seenKeys.add(key);
        games.push(bestCandidate);
      }
    }
  }

  return games;
}

export type MegaSenaAltSimScope = 'grade6' | 'universo60';

export interface MegaSenaAltTierSimulation {
  hits: MegaSenaAltPrizeTier;
  prizeValue: number;
  isPaid: boolean;
  singleGameProb: number;
  gradeCaptureProb: number;
  minGames: number;
  avgGames: number;
  maxGames: number;
  historicalPoolCaptures: number;
}

export interface MegaSenaAltSimSummary {
  gradeSize: number;
  gameSize: MegaSenaAltGameSize;
  scope: MegaSenaAltSimScope;
  trials: number;
  historicalDrawsCount: number;
  tiers: MegaSenaAltTierSimulation[];
  anyPaidMinGames: number;
  anyPaidAvgGames: number;
  anyPaidMaxGames: number;
  lowestPaidTier: MegaSenaAltPrizeTier;
}

function conditionalMegaSenaAtLeastProb(v: number, k: number, targetHits: number): number {
  if (v < k || k < targetHits || v < MEGASENA_ALT_DRAW_SIZE) return 0;
  if (v === k) return 1;
  const total = comb(v, MEGASENA_ALT_DRAW_SIZE);
  if (total <= 0) return 0;
  let sum = 0;
  const hi = Math.min(MEGASENA_ALT_DRAW_SIZE, k);
  for (let h = targetHits; h <= hi; h++) {
    sum += (comb(k, h) * comb(v - k, MEGASENA_ALT_DRAW_SIZE - h)) / total;
  }
  return Math.min(1, Math.max(0, sum));
}

function unconditionalMegaSenaAtLeastProb(k: number, targetHits: number): number {
  let sum = 0;
  const hi = Math.min(MEGASENA_ALT_DRAW_SIZE, k);
  for (let h = targetHits; h <= hi; h++) {
    sum += megaSenaAltHitProb(k, h);
  }
  return Math.min(1, Math.max(0, sum));
}

function sampleGeometricTail(prob: number, rand: () => number): number {
  if (prob >= 1) return 1;
  if (prob <= 0) return 999999;
  const u = Math.max(1e-12, Math.min(1 - 1e-12, rand()));
  return Math.max(1, Math.ceil(Math.log(1 - u) / Math.log(1 - prob)));
}

export function simulateMegaSenaAltMinMax(params: {
  gradeSize: number;
  gameSize: MegaSenaAltGameSize;
  scope: MegaSenaAltSimScope;
  stake?: number;
  seed?: number;
  trials?: number;
  activeGradeNums?: number[];
  historicalDraws?: HistoricalDraw[];
}): MegaSenaAltSimSummary {
  const safeV = Math.max(
    params.gameSize,
    Math.min(MEGASENA_ALT_TOTAL_NUMBERS, Math.round(params.gradeSize))
  );
  const safeK = clampMegaSenaAltSize(Math.min(safeV, params.gameSize));
  const stake = clampMegaSenaAltStake(safeK, params.stake ?? 1);
  const trials = Math.max(40, Math.min(200, params.trials ?? 100));

  let rngState =
    ((safeV * 73856093) ^
      (safeK * 19349663) ^
      (params.scope === 'grade6' ? 0x13579bdf : 0x2468ace0) ^
      ((params.seed ?? 0) * 83492791)) >>>
    0;
  if (rngState === 0) rngState = 0x9e3779b9;
  const nextRand = () => {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  };

  const histDraws = params.historicalDraws ?? [];
  const histCaptures: Record<MegaSenaAltPrizeTier, number> = { 6: 0, 5: 0, 4: 0 };
  if (params.activeGradeNums && params.activeGradeNums.length > 0 && histDraws.length > 0) {
    const mark = new Uint8Array(MEGASENA_ALT_TOTAL_NUMBERS + 1);
    for (const n of params.activeGradeNums) {
      if (n >= 1 && n <= MEGASENA_ALT_TOTAL_NUMBERS) mark[n] = 1;
    }
    for (const d of histDraws) {
      let c = 0;
      for (const n of d.dezenas) {
        if (mark[n]) c++;
      }
      if (c >= 4) histCaptures[4]++;
      if (c >= 5) histCaptures[5]++;
      if (c >= 6) histCaptures[6]++;
    }
  }

  const paidTiers = MEGASENA_ALT_PRIZE_TIERS.filter(
    (t) => getMegaSenaAltPrize(safeK, t, stake) > 0
  );
  const lowestPaidTier: MegaSenaAltPrizeTier =
    paidTiers.length > 0 ? paidTiers[paidTiers.length - 1] : 6;

  const singleProbs: Record<MegaSenaAltPrizeTier, number> = {
    6:
      params.scope === 'grade6'
        ? conditionalMegaSenaAtLeastProb(safeV, safeK, 6)
        : unconditionalMegaSenaAtLeastProb(safeK, 6),
    5:
      params.scope === 'grade6'
        ? conditionalMegaSenaAtLeastProb(safeV, safeK, 5)
        : unconditionalMegaSenaAtLeastProb(safeK, 5),
    4:
      params.scope === 'grade6'
        ? conditionalMegaSenaAtLeastProb(safeV, safeK, 4)
        : unconditionalMegaSenaAtLeastProb(safeK, 4),
  };

  const minObs: Record<MegaSenaAltPrizeTier, number> = { 6: Infinity, 5: Infinity, 4: Infinity };
  const maxObs: Record<MegaSenaAltPrizeTier, number> = { 6: 0, 5: 0, 4: 0 };
  const sumObs: Record<MegaSenaAltPrizeTier, number> = { 6: 0, 5: 0, 4: 0 };

  const SIM_CAP = 120;
  const drawUniverse = params.scope === 'grade6' ? safeV : MEGASENA_ALT_TOTAL_NUMBERS;
  const uniIdx = new Uint8Array(drawUniverse);
  for (let i = 0; i < drawUniverse; i++) uniIdx[i] = i;
  const gameIdx = new Uint8Array(safeV);
  for (let i = 0; i < safeV; i++) gameIdx[i] = i;
  const drawStamp = new Int32Array(drawUniverse);
  let stampToken = 0;

  for (let t = 1; t <= trials; t++) {
    const firstHitAt: Record<MegaSenaAltPrizeTier, number> = { 6: 0, 5: 0, 4: 0 };
    let remaining = 3;

    if (safeV === safeK && params.scope === 'grade6') {
      firstHitAt[6] = 1;
      firstHitAt[5] = 1;
      firstHitAt[4] = 1;
      remaining = 0;
    } else {
      for (let g = 1; g <= SIM_CAP && remaining > 0; g++) {
        stampToken++;
        for (let i = 0; i < MEGASENA_ALT_DRAW_SIZE; i++) {
          const j = i + Math.floor(nextRand() * (drawUniverse - i));
          const tmp = uniIdx[i];
          uniIdx[i] = uniIdx[j];
          uniIdx[j] = tmp;
          drawStamp[uniIdx[i]] = stampToken;
        }
        let hits = 0;
        for (let i = 0; i < safeK; i++) {
          const j = i + Math.floor(nextRand() * (safeV - i));
          const tmp = gameIdx[i];
          gameIdx[i] = gameIdx[j];
          gameIdx[j] = tmp;
          if (drawStamp[gameIdx[i]] === stampToken) hits++;
        }
        for (const tier of MEGASENA_ALT_PRIZE_TIERS) {
          if (firstHitAt[tier] === 0 && hits >= tier) {
            firstHitAt[tier] = g;
            remaining--;
          }
        }
      }
    }

    for (const tier of MEGASENA_ALT_PRIZE_TIERS) {
      const needed =
        firstHitAt[tier] > 0
          ? firstHitAt[tier]
          : SIM_CAP + sampleGeometricTail(singleProbs[tier], nextRand);
      if (needed < minObs[tier]) minObs[tier] = needed;
      if (needed > maxObs[tier]) maxObs[tier] = needed;
      sumObs[tier] += needed;
    }
  }

  const tiers: MegaSenaAltTierSimulation[] = MEGASENA_ALT_PRIZE_TIERS.map((tier) => {
    const prizeValue = getMegaSenaAltPrize(safeK, tier, stake);
    const minVal = minObs[tier] === Infinity ? 1 : minObs[tier];
    const avgVal = Math.max(minVal, Math.round(sumObs[tier] / trials));
    const maxVal = Math.max(avgVal, maxObs[tier]);
    return {
      hits: tier,
      prizeValue,
      isPaid: prizeValue > 0,
      singleGameProb: singleProbs[tier],
      gradeCaptureProb:
        params.scope === 'grade6' ? 1 : megaSenaAltGradeCaptureAtLeastProb(safeV, tier),
      minGames: minVal,
      avgGames: avgVal,
      maxGames: maxVal,
      historicalPoolCaptures: histCaptures[tier],
    };
  });

  const lowestSummary =
    tiers.find((t) => t.hits === lowestPaidTier) ?? tiers[tiers.length - 1];

  return {
    gradeSize: safeV,
    gameSize: safeK,
    scope: params.scope,
    trials,
    historicalDrawsCount: histDraws.length,
    tiers,
    anyPaidMinGames: lowestSummary.minGames,
    anyPaidAvgGames: lowestSummary.avgGames,
    anyPaidMaxGames: lowestSummary.maxGames,
    lowestPaidTier,
  };
}

export const MEGASENA_ALT_SAVED_GAMES_KEY = 'megasena_alternativa_saved_games_v1';
export const MEGASENA_HISTORY_CACHE_KEY = 'megasena_official_history_cache_v1';

export interface MegaSenaAltSavedGame {
  id: string;
  titulo: string;
  nums: number[];
  stake: number;
  nota?: string;
  createdAt: string;
}

export interface CachedMegaSenaHistory {
  draws: HistoricalDraw[];
  fonte: string;
  fetchedAt: string;
}

export function readStoredMegaSenaAltSavedGames(): MegaSenaAltSavedGame[] {
  try {
    const raw = localStorage.getItem(MEGASENA_ALT_SAVED_GAMES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is MegaSenaAltSavedGame =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as MegaSenaAltSavedGame).id === 'string' &&
        typeof (item as MegaSenaAltSavedGame).titulo === 'string' &&
        Array.isArray((item as MegaSenaAltSavedGame).nums) &&
        (item as MegaSenaAltSavedGame).nums.length >= 7 &&
        (item as MegaSenaAltSavedGame).nums.length <= 45
    );
  } catch {
    return [];
  }
}

export function writeStoredMegaSenaAltSavedGames(games: MegaSenaAltSavedGame[]): void {
  try {
    localStorage.setItem(MEGASENA_ALT_SAVED_GAMES_KEY, JSON.stringify(games));
  } catch {
    // ignore storage quota errors
  }
}

export function readCachedMegaSenaHistory(): CachedMegaSenaHistory | null {
  try {
    const raw = localStorage.getItem(MEGASENA_HISTORY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedMegaSenaHistory;
    if (!parsed || !Array.isArray(parsed.draws) || parsed.draws.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedMegaSenaHistory(payload: CachedMegaSenaHistory): void {
  try {
    localStorage.setItem(
      MEGASENA_HISTORY_CACHE_KEY,
      JSON.stringify({
        draws: payload.draws.slice(0, 400),
        fonte: payload.fonte,
        fetchedAt: payload.fetchedAt,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function evalMegaSenaAltGameAgainstDraw(
  game: MegaSenaAltSavedGame,
  draw: HistoricalDraw
) {
  const drawSet = new Set(draw.dezenas);
  const matched = game.nums.filter((n) => drawSet.has(n));
  const hits = matched.length;
  const prize = getMegaSenaAltPrize(game.nums.length, hits, game.stake);
  return {
    hits,
    matched,
    prize,
    hasPrize: prize > 0,
  };
}

