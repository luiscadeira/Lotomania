import type { HistoricalDraw } from './analyzer';

export const LOTINHA_TOTAL_NUMBERS = 25;
export const LOTINHA_DRAW_SIZE = 15;
export const LOTINHA_MIN_GAME_SIZE = 15;
export const LOTINHA_MAX_GAME_SIZE = 23;

export const LOTINHA_SIZES = [15, 16, 17, 18, 19, 20, 21, 22, 23] as const;
export type LotinhaGameSize = (typeof LOTINHA_SIZES)[number];

export const LOTINHA_PRIZE_TIERS = [15, 14, 13, 12] as const;
export type LotinhaPrizeTier = (typeof LOTINHA_PRIZE_TIERS)[number];

export const LOTINHA_PRIMOS = new Set([2, 3, 5, 7, 11, 13, 17, 19, 23]);
export const LOTINHA_FIBONACCI = new Set([1, 2, 3, 5, 8, 13, 21]);
export const LOTINHA_MOLDURA = new Set([
  1, 2, 3, 4, 5,
  6, 10,
  11, 15,
  16, 20,
  21, 22, 23, 24, 25,
]);

export interface LotinhaProfile {
  size: LotinhaGameSize;
  apostaMinima: number;
  apostaMaxima: number;
  premiacaoMaxima: number;
  bilhete: number;
  prizes: Partial<Record<LotinhaPrizeTier, number>>;
}

export const LOTINHA_PROFILES: Record<LotinhaGameSize, LotinhaProfile> = {
  15: {
    size: 15,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 120_000,
    bilhete: 1,
    prizes: { 15: 120_000, 14: 1_750, 13: 31, 12: 2 },
  },
  16: {
    size: 16,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 15: 50_000, 14: 500, 13: 10 },
  },
  17: {
    size: 17,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 15: 8_500, 14: 20 },
  },
  18: {
    size: 18,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 15: 1_850, 14: 16 },
  },
  19: {
    size: 19,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 15: 555 },
  },
  20: {
    size: 20,
    apostaMinima: 1,
    apostaMaxima: 30,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 15: 161 },
  },
  21: {
    size: 21,
    apostaMinima: 1,
    apostaMaxima: 30,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 15: 51 },
  },
  22: {
    size: 22,
    apostaMinima: 1,
    apostaMaxima: 30,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 15: 15 },
  },
  23: {
    size: 23,
    apostaMinima: 1,
    apostaMaxima: 100,
    premiacaoMaxima: 75_000,
    bilhete: 1,
    prizes: { 15: 5 },
  },
};

export function clampLotinhaSize(size: number): LotinhaGameSize {
  const rounded = Math.round(size);
  if (rounded <= 15) return 15;
  if (rounded >= 23) return 23;
  return rounded as LotinhaGameSize;
}

export function clampLotinhaStake(size: LotinhaGameSize, stake: number): number {
  const profile = LOTINHA_PROFILES[size];
  if (!Number.isFinite(stake)) return profile.bilhete;
  return Math.max(
    profile.apostaMinima,
    Math.min(profile.apostaMaxima, Math.round(stake * 100) / 100)
  );
}

export function getLotinhaPrize(
  gameSize: number,
  hits: number,
  stake = 1
): number {
  const clampedSize = clampLotinhaSize(gameSize);
  const profile = LOTINHA_PROFILES[clampedSize];
  const base = profile.prizes[hits as LotinhaPrizeTier] ?? 0;
  if (base <= 0) return 0;
  const effectiveStake = clampLotinhaStake(clampedSize, stake);
  return Math.min(profile.premiacaoMaxima, base * effectiveStake);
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

/** Exact probability of hitting `hits` out of 15 drawn numbers when picking `gameSize` from 25 */
export function lotinhaHitProb(gameSize: number, hits: number): number {
  const k = clampLotinhaSize(gameSize);
  if (hits < 0 || hits > LOTINHA_DRAW_SIZE || hits > k) return 0;
  const total = comb(LOTINHA_TOTAL_NUMBERS, LOTINHA_DRAW_SIZE);
  const fav =
    comb(k, hits) *
    comb(LOTINHA_TOTAL_NUMBERS - k, LOTINHA_DRAW_SIZE - hits);
  return fav / total;
}

export function formatLotinhaNum(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLotinhaGameList(nums: number[]): string {
  return [...nums]
    .sort((a, b) => a - b)
    .map(formatLotinhaNum)
    .join(' ');
}

export interface LotinhaGameStats {
  total: number;
  pares: number;
  impares: number;
  moldura: number;
  miolo: number;
  primos: number;
  fibonacci: number;
  soma: number;
  repetidasUltimo: number | null;
  linhas: [number, number, number, number, number];
  colunas: [number, number, number, number, number];
}

export function calcLotinhaGameStats(
  nums: number[],
  latestDrawSet: Set<number> | null
): LotinhaGameStats {
  let pares = 0;
  let moldura = 0;
  let primos = 0;
  let fibonacci = 0;
  let soma = 0;
  let repetidas = 0;
  const linhas: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  const colunas: [number, number, number, number, number] = [0, 0, 0, 0, 0];

  for (const n of nums) {
    if (n < 1 || n > 25) continue;
    if (n % 2 === 0) pares++;
    if (LOTINHA_MOLDURA.has(n)) moldura++;
    if (LOTINHA_PRIMOS.has(n)) primos++;
    if (LOTINHA_FIBONACCI.has(n)) fibonacci++;
    soma += n;
    if (latestDrawSet && latestDrawSet.has(n)) repetidas++;
    const idx = n - 1;
    linhas[Math.floor(idx / 5)]++;
    colunas[idx % 5]++;
  }

  return {
    total: nums.length,
    pares,
    impares: nums.length - pares,
    moldura,
    miolo: nums.length - moldura,
    primos,
    fibonacci,
    soma,
    repetidasUltimo: latestDrawSet && latestDrawSet.size === 15 ? repetidas : null,
    linhas,
    colunas,
  };
}

export interface LotinhaNumberStat {
  num: number; // 1..25
  freq: number;
  pct: number;
  atraso: number;
  maxAtraso: number;
  saiuUltimo: boolean;
}

export interface LotinhaLineColStat {
  index: number;
  label: string;
  totalHits: number;
  avgPerDraw: number;
  numbers: number[];
}

export interface LotinhaPeriodAnalysis {
  drawCount: number;
  firstConcurso: number | null;
  lastConcurso: number | null;
  firstDate: string;
  lastDate: string;
  numberStats: LotinhaNumberStat[]; // length 25 (index 0 = dezena 01 .. index 24 = dezena 25)
  maxFreq: number;
  minFreq: number;
  maxAtrasoAtual: number;
  hottest: LotinhaNumberStat[];
  coldest: LotinhaNumberStat[];
  mostOverdue: LotinhaNumberStat[];
  avgPares: number;
  avgImpares: number;
  avgMoldura: number;
  avgMiolo: number;
  avgPrimos: number;
  avgFibonacci: number;
  avgSoma: number;
  avgRepetidas: number | null;
  rowStats: LotinhaLineColStat[];
  colStats: LotinhaLineColStat[];
  cycleDrawsCount: number;
  missingInCycle: number[];
  avgCycleLength: number | null;
}

export function analyzeLotofacilDraws(draws: HistoricalDraw[]): LotinhaPeriodAnalysis {
  const count = draws.length;
  const freq = Array.from({ length: 26 }, () => 0);
  const atraso = Array.from({ length: 26 }, () => count);
  const maxAtraso = Array.from({ length: 26 }, () => 0);
  const lastSeenIdx = Array.from({ length: 26 }, () => -1);

  let sumPares = 0;
  let sumMoldura = 0;
  let sumPrimos = 0;
  let sumFibonacci = 0;
  let sumSoma = 0;
  let sumRepetidas = 0;
  let repeatPairs = 0;

  const rowHits = [0, 0, 0, 0, 0];
  const colHits = [0, 0, 0, 0, 0];

  for (let i = 0; i < count; i++) {
    const dez = draws[i].dezenas;
    const prevSet = i + 1 < count ? new Set(draws[i + 1].dezenas) : null;
    let pares = 0;
    let moldura = 0;
    let primos = 0;
    let fib = 0;
    let soma = 0;
    let rep = 0;

    for (const n of dez) {
      if (n < 1 || n > 25) continue;
      freq[n]++;
      if (atraso[n] === count) atraso[n] = i;
      if (lastSeenIdx[n] !== -1) {
        const gap = i - lastSeenIdx[n] - 1;
        if (gap > maxAtraso[n]) maxAtraso[n] = gap;
      } else if (i > maxAtraso[n]) {
        maxAtraso[n] = i;
      }
      lastSeenIdx[n] = i;

      if (n % 2 === 0) pares++;
      if (LOTINHA_MOLDURA.has(n)) moldura++;
      if (LOTINHA_PRIMOS.has(n)) primos++;
      if (LOTINHA_FIBONACCI.has(n)) fib++;
      soma += n;
      if (prevSet && prevSet.has(n)) rep++;

      const idx = n - 1;
      rowHits[Math.floor(idx / 5)]++;
      colHits[idx % 5]++;
    }

    sumPares += pares;
    sumMoldura += moldura;
    sumPrimos += primos;
    sumFibonacci += fib;
    sumSoma += soma;
    if (prevSet) {
      sumRepetidas += rep;
      repeatPairs++;
    }
  }

  for (let n = 1; n <= 25; n++) {
    const tailGap = lastSeenIdx[n] === -1 ? count : count - 1 - lastSeenIdx[n];
    if (tailGap > maxAtraso[n]) maxAtraso[n] = tailGap;
  }

  const latestSet = count > 0 ? new Set(draws[0].dezenas) : new Set<number>();
  const numberStats: LotinhaNumberStat[] = [];
  let maxFreq = 0;
  let minFreq = count > 0 ? Infinity : 0;
  let maxAtrasoAtual = 0;

  for (let n = 1; n <= 25; n++) {
    const f = freq[n];
    const a = atraso[n];
    if (f > maxFreq) maxFreq = f;
    if (f < minFreq) minFreq = f;
    if (a > maxAtrasoAtual) maxAtrasoAtual = a;
    numberStats.push({
      num: n,
      freq: f,
      pct: count > 0 ? (f / count) * 100 : 0,
      atraso: a,
      maxAtraso: maxAtraso[n],
      saiuUltimo: latestSet.has(n),
    });
  }
  if (minFreq === Infinity) minFreq = 0;

  const hottest = [...numberStats].sort(
    (a, b) => b.freq - a.freq || a.atraso - b.atraso || a.num - b.num
  );
  const coldest = [...numberStats].sort(
    (a, b) => a.freq - b.freq || b.atraso - a.atraso || a.num - b.num
  );
  const mostOverdue = [...numberStats].sort(
    (a, b) => b.atraso - a.atraso || a.freq - b.freq || a.num - b.num
  );

  // Cycle calculation (chronological: oldest to newest)
  const chrono = [...draws].reverse();
  let seen = new Set<number>();
  let cycleLen = 0;
  const completedCycles: number[] = [];
  for (const d of chrono) {
    cycleLen++;
    for (const n of d.dezenas) {
      if (n >= 1 && n <= 25) seen.add(n);
    }
    if (seen.size === LOTINHA_TOTAL_NUMBERS) {
      completedCycles.push(cycleLen);
      seen = new Set<number>();
      cycleLen = 0;
    }
  }

  const missingInCycle: number[] = [];
  for (let n = 1; n <= 25; n++) {
    if (!seen.has(n)) missingInCycle.push(n);
  }
  const avgCycleLength =
    completedCycles.length > 0
      ? completedCycles.reduce((acc, v) => acc + v, 0) / completedCycles.length
      : null;

  const rowStats: LotinhaLineColStat[] = Array.from({ length: 5 }, (_, r) => ({
    index: r,
    label: `L${r + 1} (${formatLotinhaNum(r * 5 + 1)}–${formatLotinhaNum((r + 1) * 5)})`,
    totalHits: rowHits[r],
    avgPerDraw: count > 0 ? rowHits[r] / count : 0,
    numbers: Array.from({ length: 5 }, (_, c) => r * 5 + c + 1),
  }));

  const colStats: LotinhaLineColStat[] = Array.from({ length: 5 }, (_, c) => ({
    index: c,
    label: `C${c + 1} (${formatLotinhaNum(c + 1)}..${formatLotinhaNum(21 + c)})`,
    totalHits: colHits[c],
    avgPerDraw: count > 0 ? colHits[c] / count : 0,
    numbers: Array.from({ length: 5 }, (_, r) => r * 5 + c + 1),
  }));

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
    avgPares: count > 0 ? sumPares / count : 7.5,
    avgImpares: count > 0 ? LOTINHA_DRAW_SIZE - sumPares / count : 7.5,
    avgMoldura: count > 0 ? sumMoldura / count : 9.6,
    avgMiolo: count > 0 ? LOTINHA_DRAW_SIZE - sumMoldura / count : 5.4,
    avgPrimos: count > 0 ? sumPrimos / count : 5.4,
    avgFibonacci: count > 0 ? sumFibonacci / count : 4.2,
    avgSoma: count > 0 ? sumSoma / count : 195,
    avgRepetidas: repeatPairs > 0 ? sumRepetidas / repeatPairs : null,
    rowStats,
    colStats,
    cycleDrawsCount: cycleLen,
    missingInCycle,
    avgCycleLength,
  };
}

export type LotinhaGeneratorMode = 'estrategia' | 'disjunto' | 'surpresinha';

export function generateLotinhaBatch(params: {
  pool: number[];
  gameSize: LotinhaGameSize;
  gameCount: number;
  mode: LotinhaGeneratorMode;
  generationSeed: number;
  fixedNums?: number[];
  analysis?: LotinhaPeriodAnalysis;
}): number[][] {
  const { pool, gameSize, gameCount, mode, generationSeed, fixedNums = [], analysis } = params;
  const cleanPool = Array.from(
    new Set(pool.filter((n) => Number.isInteger(n) && n >= 1 && n <= 25))
  ).sort((a, b) => a - b);

  const universe = Array.from({ length: 25 }, (_, i) => i + 1);
  const workingPool =
    mode === 'surpresinha'
      ? universe
      : cleanPool.length >= gameSize
        ? cleanPool
        : [
            ...cleanPool,
            ...universe.filter((n) => !cleanPool.includes(n)),
          ];

  const validFixed = Array.from(
    new Set(
      fixedNums.filter(
        (n) => workingPool.includes(n) && Number.isInteger(n) && n >= 1 && n <= 25
      )
    )
  ).slice(0, gameSize);

  const freePool = workingPool.filter((n) => !validFixed.includes(n));
  const needFromFree = Math.max(0, gameSize - validFixed.length);

  // Build weighted order if analysis is provided
  const freqMap = new Map<number, number>();
  if (analysis) {
    for (const s of analysis.numberStats) {
      freqMap.set(s.num, s.freq + (s.atraso > 1 ? 1.5 : 0));
    }
  }

  const shuffledBase = [...freePool];
  let baseSeed = ((generationSeed + 1) * 2654435761) >>> 0;
  const nextRand = (sRef: { s: number }) => {
    sRef.s = (Math.imul(sRef.s, 1664525) + 1013904223) >>> 0;
    return sRef.s / 4294967296;
  };

  const baseRng = { s: baseSeed || 0x9e3779b9 };
  for (let j = shuffledBase.length - 1; j > 0; j--) {
    const k = Math.floor(nextRand(baseRng) * (j + 1));
    const tmp = shuffledBase[j];
    shuffledBase[j] = shuffledBase[k];
    shuffledBase[k] = tmp;
  }

  const excludedPerGame = Math.max(0, freePool.length - needFromFree);
  const maxDisjoint =
    mode === 'disjunto' && excludedPerGame > 0
      ? Math.floor(freePool.length / excludedPerGame)
      : 0;

  const games: number[][] = [];
  const seenSigs = new Set<string>();

  for (let i = 0; i < gameCount; i++) {
    let chosen: number[] = [];

    if (excludedPerGame === 0) {
      chosen = [...validFixed, ...freePool.slice(0, needFromFree)].sort((a, b) => a - b);
    } else if (mode === 'disjunto' && i < maxDisjoint) {
      const exStart = i * excludedPerGame;
      const exEnd = exStart + excludedPerGame;
      const exclSet = new Set(shuffledBase.slice(exStart, exEnd));
      const picked = shuffledBase.filter((n) => !exclSet.has(n));
      chosen = [...validFixed, ...picked].slice(0, gameSize).sort((a, b) => a - b);
    } else {
      // Try multiple random candidates and pick balanced & unique one
      const trials = mode === 'estrategia' ? 35 : 5;
      let bestScore = Infinity;
      let bestCandidate: number[] | null = null;
      const targetPares = gameSize / 2;
      const targetMoldura = (gameSize * 16) / 25;

      for (let t = 0; t < trials; t++) {
        const rng = {
          s:
            (((generationSeed + 1) * 2654435761) ^
              ((i + 1) * 1597334677) ^
              ((t + 1) * 2246822519)) >>>
            0 || 0x12345678,
        };
        const poolCopy = [...freePool];
        if (mode === 'estrategia' && analysis && t < 24) {
          // Slight bias toward stronger historical frequency/overdue score + randomness
          poolCopy.sort(
            (a, b) =>
              (freqMap.get(b) ?? 0) +
              nextRand(rng) * (analysis.maxFreq * 0.6 + 2) -
              ((freqMap.get(a) ?? 0) + nextRand(rng) * (analysis.maxFreq * 0.6 + 2))
          );
        } else {
          for (let j = poolCopy.length - 1; j > 0; j--) {
            const k = Math.floor(nextRand(rng) * (j + 1));
            const tmp = poolCopy[j];
            poolCopy[j] = poolCopy[k];
            poolCopy[k] = tmp;
          }
        }

        const cand = [...validFixed, ...poolCopy.slice(0, needFromFree)].sort(
          (a, b) => a - b
        );
        const sig = cand.join(',');
        let pares = 0;
        let mold = 0;
        for (const n of cand) {
          if (n % 2 === 0) pares++;
          if (LOTINHA_MOLDURA.has(n)) mold++;
        }
        const dupPenalty = seenSigs.has(sig) ? 1000 : 0;
        const score =
          dupPenalty +
          Math.abs(pares - targetPares) * 2.5 +
          Math.abs(mold - targetMoldura) * 1.4;
        if (score < bestScore) {
          bestScore = score;
          bestCandidate = cand;
        }
      }
      chosen = bestCandidate ?? [...validFixed, ...freePool.slice(0, needFromFree)].sort((a, b) => a - b);
    }

    seenSigs.add(chosen.join(','));
    games.push(chosen);
  }

  return games;
}

export interface LotinhaSizeBacktestRow {
  size: LotinhaGameSize;
  investment: number;
  totalPrizes: number;
  netProfit: number;
  roiPct: number;
  premiadosCount: number;
  contestsWithPrize: number;
  hitRatePct: number;
  h15: number;
  h14: number;
  h13: number;
  h12: number;
  avgHits: number;
}

export function compareLotinhaSizesROI(params: {
  pool: number[];
  draws: HistoricalDraw[];
  gameCount: number;
  generationSeed: number;
  mode: LotinhaGeneratorMode;
  stake?: number;
  analysis?: LotinhaPeriodAnalysis;
}): LotinhaSizeBacktestRow[] {
  const { pool, draws, gameCount, generationSeed, mode, stake = 1, analysis } = params;
  const drawCount = draws.length;
  const stamp = new Int32Array(26);
  const drawWon = new Uint8Array(drawCount);
  let token = 0;

  return LOTINHA_SIZES.map((sz) => {
    const games = generateLotinhaBatch({
      pool,
      gameSize: sz,
      gameCount,
      mode,
      generationSeed,
      analysis,
    });
    const effectiveStake = clampLotinhaStake(sz, stake);
    const investment = games.length * drawCount * effectiveStake;
    let totalPrizes = 0;
    let premiadosCount = 0;
    let totalHitsSum = 0;
    let h15 = 0;
    let h14 = 0;
    let h13 = 0;
    let h12 = 0;
    drawWon.fill(0);

    for (let gi = 0; gi < games.length; gi++) {
      const nums = games[gi];
      token++;
      for (const n of nums) {
        if (n >= 1 && n <= 25) stamp[n] = token;
      }
      for (let di = 0; di < drawCount; di++) {
        const dez = draws[di].dezenas;
        let hits = 0;
        for (let k = 0; k < dez.length; k++) {
          if (stamp[dez[k]] === token) hits++;
        }
        totalHitsSum += hits;
        if (hits >= 12) {
          if (hits === 15) h15++;
          else if (hits === 14) h14++;
          else if (hits === 13) h13++;
          else if (hits === 12) h12++;
          const prize = getLotinhaPrize(sz, hits, effectiveStake);
          if (prize > 0) {
            totalPrizes += prize;
            premiadosCount++;
            drawWon[di] = 1;
          }
        }
      }
    }

    let contestsWithPrize = 0;
    for (let di = 0; di < drawCount; di++) {
      if (drawWon[di]) contestsWithPrize++;
    }

    const netProfit = totalPrizes - investment;
    const roiPct = investment > 0 ? (totalPrizes / investment) * 100 : 0;
    const hitRatePct = drawCount > 0 ? (contestsWithPrize / drawCount) * 100 : 0;
    const totalEval = games.length * drawCount;

    return {
      size: sz,
      investment,
      totalPrizes,
      netProfit,
      roiPct,
      premiadosCount,
      contestsWithPrize,
      hitRatePct,
      h15,
      h14,
      h13,
      h12,
      avgHits: totalEval > 0 ? totalHitsSum / totalEval : 0,
    };
  });
}

// Local storage helpers for Lotofácil official history cache, local draws, and Lotinha saved games
export const LOTOFACIL_HISTORY_STORAGE_KEY = 'lotofacil_official_history_cache_v1';
export const LOTINHA_SAVED_GAMES_KEY = 'lotinha_saved_games_v1';
const LOTOFACIL_CANONICAL_SAVED_KEY = 'lotofacil_saved_games_v1';
const LOTOFACIL_LOTINHA_SYNC_KEY = 'lotofacil_lotinha_synced_v1';

export interface LotinhaSavedGame {
  id: string;
  titulo: string;
  nums: number[];
  stake: number;
  nota?: string;
  createdAt: string;
}

export interface CachedLotofacilHistory {
  draws: HistoricalDraw[];
  fonte: string;
  atualizadoEm: string;
}

export function readCachedLotofacilHistory(): CachedLotofacilHistory | null {
  try {
    const raw = localStorage.getItem(LOTOFACIL_HISTORY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      f?: string;
      u?: string;
      d?: [number, string, number[]][];
    };
    if (!parsed || !Array.isArray(parsed.d) || parsed.d.length === 0) return null;
    const draws: HistoricalDraw[] = [];
    for (const tuple of parsed.d) {
      if (
        Array.isArray(tuple) &&
        tuple.length === 3 &&
        typeof tuple[0] === 'number' &&
        typeof tuple[1] === 'string' &&
        Array.isArray(tuple[2]) &&
        tuple[2].length === LOTINHA_DRAW_SIZE
      ) {
        draws.push({ concurso: tuple[0], data: tuple[1], dezenas: tuple[2] });
      }
    }
    if (draws.length === 0) return null;
    return {
      draws,
      fonte: typeof parsed.f === 'string' ? parsed.f : 'Cache local Lotofácil',
      atualizadoEm: typeof parsed.u === 'string' ? parsed.u : '',
    };
  } catch {
    return null;
  }
}

export function writeCachedLotofacilHistory(
  draws: HistoricalDraw[],
  fonte: string,
  atualizadoEm: string
): void {
  const persist = (slice: HistoricalDraw[]) => {
    const compact = {
      f: fonte,
      u: atualizadoEm,
      d: slice.map((item) => [item.concurso, item.data, item.dezenas] as const),
    };
    localStorage.setItem(LOTOFACIL_HISTORY_STORAGE_KEY, JSON.stringify(compact));
  };
  try {
    persist(draws);
  } catch {
    try {
      persist(draws.slice(0, 400));
    } catch {
      // ignore quota error
    }
  }
}

function parseLotinhaSavedArray(raw: string | null): LotinhaSavedGame[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LotinhaSavedGame =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as LotinhaSavedGame).id === 'string' &&
        typeof (item as LotinhaSavedGame).titulo === 'string' &&
        Array.isArray((item as LotinhaSavedGame).nums) &&
        (item as LotinhaSavedGame).nums.length >= LOTINHA_MIN_GAME_SIZE &&
        (item as LotinhaSavedGame).nums.length <= LOTINHA_MAX_GAME_SIZE
    );
  } catch {
    return [];
  }
}

export function readStoredLotinhaSavedGames(): LotinhaSavedGame[] {
  try {
    const synced = localStorage.getItem(LOTOFACIL_LOTINHA_SYNC_KEY) === '1';
    if (synced) {
      const canonical = parseLotinhaSavedArray(
        localStorage.getItem(LOTOFACIL_CANONICAL_SAVED_KEY)
      );
      if (canonical.length > 0 || localStorage.getItem(LOTOFACIL_CANONICAL_SAVED_KEY) !== null) {
        return canonical;
      }
      return parseLotinhaSavedArray(localStorage.getItem(LOTINHA_SAVED_GAMES_KEY));
    }

    const fromLotofacil = parseLotinhaSavedArray(
      localStorage.getItem(LOTOFACIL_CANONICAL_SAVED_KEY)
    );
    const fromLotinha = parseLotinhaSavedArray(
      localStorage.getItem(LOTINHA_SAVED_GAMES_KEY)
    );
    if (fromLotofacil.length === 0 && fromLotinha.length === 0) return [];

    const seenIds = new Set<string>();
    const seenSigs = new Set<string>();
    const merged: LotinhaSavedGame[] = [];

    for (const item of [...fromLotofacil, ...fromLotinha]) {
      const sig = `${[...item.nums].sort((a, b) => a - b).join(',')}|${item.stake}`;
      if (seenIds.has(item.id) || seenSigs.has(sig)) continue;
      seenIds.add(item.id);
      seenSigs.add(sig);
      merged.push(item);
    }

    localStorage.setItem(LOTINHA_SAVED_GAMES_KEY, JSON.stringify(merged));
    localStorage.setItem(
      LOTOFACIL_CANONICAL_SAVED_KEY,
      JSON.stringify(
        merged.map((g) => ({
          origin: 'lotinha',
          ...g,
        }))
      )
    );
    localStorage.setItem(LOTOFACIL_LOTINHA_SYNC_KEY, '1');
    return merged;
  } catch {
    return [];
  }
}

export function writeStoredLotinhaSavedGames(games: LotinhaSavedGame[]): void {
  try {
    localStorage.setItem(LOTINHA_SAVED_GAMES_KEY, JSON.stringify(games));
    const existingRaw = localStorage.getItem(LOTOFACIL_CANONICAL_SAVED_KEY);
    const originMap = new Map<string, string>();
    if (existingRaw) {
      try {
        const parsed: unknown = JSON.parse(existingRaw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (
              item &&
              typeof item === 'object' &&
              typeof (item as { id?: unknown }).id === 'string' &&
              typeof (item as { origin?: unknown }).origin === 'string'
            ) {
              originMap.set(
                (item as { id: string }).id,
                (item as { origin: string }).origin
              );
            }
          }
        }
      } catch {
        // ignore parse errors
      }
    }
    const enriched = games.map((g) => ({
      ...g,
      origin: originMap.get(g.id) ?? 'lotinha',
    }));
    localStorage.setItem(LOTOFACIL_CANONICAL_SAVED_KEY, JSON.stringify(enriched));
    localStorage.setItem(LOTOFACIL_LOTINHA_SYNC_KEY, '1');
  } catch {
    // ignore quota error
  }
}

export type LotinhaSimScope = 'grade15' | 'universo25';

export interface LotinhaTierSimulation {
  hits: LotinhaPrizeTier;
  prizeValue: number;
  isPaid: boolean;
  singleGameProb: number;
  gradeCaptureProb: number;
  guaranteedMaxGames: number | null;
  minGames: number;
  avgGames: number;
  maxGames: number;
  historicalPoolCaptures: number;
}

export interface LotinhaMinMaxSummary {
  gradeSize: number;
  gameSize: LotinhaGameSize;
  excludedPerGame: number;
  maxDisjointGames: number;
  scope: LotinhaSimScope;
  trials: number;
  historicalDrawsCount: number;
  tiers: LotinhaTierSimulation[];
  anyPaidMinGames: number;
  anyPaidAvgGames: number;
  anyPaidMaxGames: number;
  anyPaidGuaranteedMax: number | null;
  lowestPaidTier: LotinhaPrizeTier;
}

function conditionalLotinhaAtLeastProb(v: number, k: number, targetHits: number): number {
  if (v < k || k < targetHits || v < LOTINHA_DRAW_SIZE) return 0;
  if (v === k) return 1;
  const total = comb(v, LOTINHA_DRAW_SIZE);
  if (total <= 0) return 0;
  let sum = 0;
  const hi = Math.min(LOTINHA_DRAW_SIZE, k);
  for (let h = targetHits; h <= hi; h++) {
    sum += (comb(k, h) * comb(v - k, LOTINHA_DRAW_SIZE - h)) / total;
  }
  return Math.min(1, Math.max(0, sum));
}

function unconditionalLotinhaAtLeastProb(k: number, targetHits: number): number {
  let sum = 0;
  const hi = Math.min(LOTINHA_DRAW_SIZE, k);
  for (let h = targetHits; h <= hi; h++) {
    sum += lotinhaHitProb(k, h);
  }
  return Math.min(1, Math.max(0, sum));
}

export function lotinhaGradeCaptureAtLeastProb(v: number, minHits: number): number {
  if (v < minHits) return 0;
  if (v >= LOTINHA_TOTAL_NUMBERS) return 1;
  const total = comb(LOTINHA_TOTAL_NUMBERS, LOTINHA_DRAW_SIZE);
  let sum = 0;
  const hi = Math.min(LOTINHA_DRAW_SIZE, v);
  for (let h = minHits; h <= hi; h++) {
    sum += (comb(v, h) * comb(LOTINHA_TOTAL_NUMBERS - v, LOTINHA_DRAW_SIZE - h)) / total;
  }
  return Math.min(1, Math.max(0, sum));
}

function getLotinhaDisjointGuaranteeGames(
  v: number,
  k: number,
  targetHits: number
): number | null {
  const e = v - k;
  if (e < 0) return null;
  const allowMiss = LOTINHA_DRAW_SIZE - targetHits;
  if (e <= allowMiss) return 1;
  const disjointNeed = Math.floor(LOTINHA_DRAW_SIZE / (allowMiss + 1)) + 1;
  return disjointNeed * e <= v ? disjointNeed : null;
}

function sampleLotinhaGeometricTail(prob: number, rand: () => number): number {
  if (prob >= 1) return 1;
  if (prob <= 0) return 999999;
  const u = Math.max(1e-12, Math.min(1 - 1e-12, rand()));
  return Math.max(1, Math.ceil(Math.log(1 - u) / Math.log(1 - prob)));
}

export function simulateLotinhaMinMax(params: {
  gradeSize: number;
  gameSize: LotinhaGameSize;
  scope: LotinhaSimScope;
  stake?: number;
  seed?: number;
  trials?: number;
  activeGradeNums?: number[];
  historicalDraws?: HistoricalDraw[];
}): LotinhaMinMaxSummary {
  const safeV = Math.max(
    LOTINHA_MIN_GAME_SIZE,
    Math.min(LOTINHA_TOTAL_NUMBERS, Math.round(params.gradeSize))
  );
  const safeK = clampLotinhaSize(Math.min(safeV, params.gameSize));
  const stake = clampLotinhaStake(safeK, params.stake ?? 1);
  const e = Math.max(0, safeV - safeK);
  const maxDisjointGames = e > 0 ? Math.floor(safeV / e) : 1;
  const trials = Math.max(40, Math.min(200, params.trials ?? 100));

  let rngState =
    ((safeV * 73856093) ^
      (safeK * 19349663) ^
      (params.scope === 'grade15' ? 0x13579bdf : 0x2468ace0) ^
      ((params.seed ?? 0) * 83492791)) >>>
    0;
  if (rngState === 0) rngState = 0x9e3779b9;
  const nextRand = () => {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  };

  const histDraws = params.historicalDraws ?? [];
  const histCaptures: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };
  if (params.activeGradeNums && params.activeGradeNums.length > 0 && histDraws.length > 0) {
    const mark = new Uint8Array(26);
    for (const n of params.activeGradeNums) {
      if (n >= 1 && n <= 25) mark[n] = 1;
    }
    for (const d of histDraws) {
      let c = 0;
      for (const n of d.dezenas) {
        if (mark[n]) c++;
      }
      if (c >= 12) histCaptures[12]++;
      if (c >= 13) histCaptures[13]++;
      if (c >= 14) histCaptures[14]++;
      if (c >= 15) histCaptures[15]++;
    }
  }

  const paidTiers = LOTINHA_PRIZE_TIERS.filter((t) => getLotinhaPrize(safeK, t, stake) > 0);
  const lowestPaidTier: LotinhaPrizeTier =
    paidTiers.length > 0 ? paidTiers[paidTiers.length - 1] : 15;

  const minObs: Record<LotinhaPrizeTier, number> = {
    15: Infinity,
    14: Infinity,
    13: Infinity,
    12: Infinity,
  };
  const maxObs: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };
  const sumObs: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };

  const singleProbs: Record<LotinhaPrizeTier, number> = {
    15:
      params.scope === 'grade15'
        ? conditionalLotinhaAtLeastProb(safeV, safeK, 15)
        : unconditionalLotinhaAtLeastProb(safeK, 15),
    14:
      params.scope === 'grade15'
        ? conditionalLotinhaAtLeastProb(safeV, safeK, 14)
        : unconditionalLotinhaAtLeastProb(safeK, 14),
    13:
      params.scope === 'grade15'
        ? conditionalLotinhaAtLeastProb(safeV, safeK, 13)
        : unconditionalLotinhaAtLeastProb(safeK, 13),
    12:
      params.scope === 'grade15'
        ? conditionalLotinhaAtLeastProb(safeV, safeK, 12)
        : unconditionalLotinhaAtLeastProb(safeK, 12),
  };

  const guarantees: Record<LotinhaPrizeTier, number | null> = {
    15: params.scope === 'grade15' ? getLotinhaDisjointGuaranteeGames(safeV, safeK, 15) : null,
    14: params.scope === 'grade15' ? getLotinhaDisjointGuaranteeGames(safeV, safeK, 14) : null,
    13: params.scope === 'grade15' ? getLotinhaDisjointGuaranteeGames(safeV, safeK, 13) : null,
    12: params.scope === 'grade15' ? getLotinhaDisjointGuaranteeGames(safeV, safeK, 12) : null,
  };

  const SIM_CAP = 200;

  if (params.scope === 'grade15') {
    const poolIdx = new Uint8Array(safeV);
    for (let i = 0; i < safeV; i++) poolIdx[i] = i;
    const exclPool = new Uint8Array(safeV);
    for (let i = 0; i < safeV; i++) exclPool[i] = i;
    const drawStamp = new Int32Array(safeV);

    for (let t = 1; t <= trials; t++) {
      for (let i = 0; i < LOTINHA_DRAW_SIZE; i++) {
        const j = i + Math.floor(nextRand() * (safeV - i));
        const tmp = poolIdx[i];
        poolIdx[i] = poolIdx[j];
        poolIdx[j] = tmp;
        drawStamp[poolIdx[i]] = t;
      }

      const firstHitAt: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };
      let remaining = 4;

      if (e === 0) {
        firstHitAt[15] = 1;
        firstHitAt[14] = 1;
        firstHitAt[13] = 1;
        firstHitAt[12] = 1;
        remaining = 0;
      } else {
        for (let g = 1; g <= SIM_CAP && remaining > 0; g++) {
          let missed = 0;
          if (g <= maxDisjointGames) {
            const start = (g - 1) * e;
            const end = start + e;
            for (let idx = start; idx < end; idx++) {
              if (drawStamp[idx] === t) missed++;
            }
          } else {
            for (let i = 0; i < e; i++) {
              const j = i + Math.floor(nextRand() * (safeV - i));
              const tmp = exclPool[i];
              exclPool[i] = exclPool[j];
              exclPool[j] = tmp;
              if (drawStamp[exclPool[i]] === t) missed++;
            }
          }
          const hits = LOTINHA_DRAW_SIZE - missed;
          for (const tier of LOTINHA_PRIZE_TIERS) {
            if (firstHitAt[tier] === 0 && hits >= tier) {
              firstHitAt[tier] = g;
              remaining--;
            }
          }
        }
      }

      for (const tier of LOTINHA_PRIZE_TIERS) {
        const needed =
          firstHitAt[tier] > 0
            ? firstHitAt[tier]
            : SIM_CAP + sampleLotinhaGeometricTail(singleProbs[tier], nextRand);
        if (needed < minObs[tier]) minObs[tier] = needed;
        if (needed > maxObs[tier]) maxObs[tier] = needed;
        sumObs[tier] += needed;
      }
    }
  } else {
    const uniIdx = new Uint8Array(LOTINHA_TOTAL_NUMBERS);
    for (let i = 0; i < LOTINHA_TOTAL_NUMBERS; i++) uniIdx[i] = i;
    const gameIdx = new Uint8Array(safeV);
    for (let i = 0; i < safeV; i++) gameIdx[i] = i;
    const drawStamp = new Int32Array(LOTINHA_TOTAL_NUMBERS);
    let stampToken = 0;

    for (let t = 1; t <= trials; t++) {
      const firstHitAt: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };
      let remaining = 4;

      for (let g = 1; g <= SIM_CAP && remaining > 0; g++) {
        stampToken++;
        for (let i = 0; i < LOTINHA_DRAW_SIZE; i++) {
          const j = i + Math.floor(nextRand() * (LOTINHA_TOTAL_NUMBERS - i));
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
        for (const tier of LOTINHA_PRIZE_TIERS) {
          if (firstHitAt[tier] === 0 && hits >= tier) {
            firstHitAt[tier] = g;
            remaining--;
          }
        }
      }

      for (const tier of LOTINHA_PRIZE_TIERS) {
        const needed =
          firstHitAt[tier] > 0
            ? firstHitAt[tier]
            : SIM_CAP + sampleLotinhaGeometricTail(singleProbs[tier], nextRand);
        if (needed < minObs[tier]) minObs[tier] = needed;
        if (needed > maxObs[tier]) maxObs[tier] = needed;
        sumObs[tier] += needed;
      }
    }
  }

  const tiers: LotinhaTierSimulation[] = LOTINHA_PRIZE_TIERS.map((tier) => {
    const prizeValue = getLotinhaPrize(safeK, tier, stake);
    const guaranteed = guarantees[tier];
    const minVal = minObs[tier] === Infinity ? 1 : minObs[tier];
    const avgVal = Math.max(minVal, Math.round(sumObs[tier] / trials));
    const maxVal = guaranteed !== null ? guaranteed : Math.max(avgVal, maxObs[tier]);

    return {
      hits: tier,
      prizeValue,
      isPaid: prizeValue > 0,
      singleGameProb: singleProbs[tier],
      gradeCaptureProb:
        params.scope === 'grade15' ? 1 : lotinhaGradeCaptureAtLeastProb(safeV, tier),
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
    lowestPaidTier,
  };
}

export interface LotinhaGuaranteeTierRow {
  hits: LotinhaPrizeTier;
  prizeValue: number;
  isPaid: boolean;
  isGuaranteedInGrade: boolean;
  gamesNeededForGuarantee: number | null;
  missingGamesForGuarantee: number | null;
  grade15Prob: number;
  universo25Prob: number;
}

export interface LotinhaCurrentGuarantee {
  gradeSize: number;
  gameSize: LotinhaGameSize;
  gameCount: number;
  excludedPerGame: number;
  useDisjoint: boolean;
  maxDisjointGames: number;
  disjointGamesUsed: number;
  guaranteedMinHitsInGrade: number;
  guaranteedMinHitsUniversal: number;
  guaranteedPrizeInGrade: number;
  nextGuaranteeTarget: {
    hits: LotinhaPrizeTier;
    totalGamesNeeded: number;
    extraGamesNeeded: number;
    prizeValue: number;
  } | null;
  tiers: LotinhaGuaranteeTierRow[];
}

export function evaluateLotinhaGuarantee(params: {
  gradeSize: number;
  gameSize: LotinhaGameSize;
  gameCount: number;
  stake?: number;
  useDisjoint: boolean;
  games?: number[][];
  poolNums?: number[];
}): LotinhaCurrentGuarantee {
  const safeV = Math.max(
    LOTINHA_MIN_GAME_SIZE,
    Math.min(LOTINHA_TOTAL_NUMBERS, Math.round(params.gradeSize))
  );
  const safeK = clampLotinhaSize(Math.min(safeV, params.gameSize));
  const stake = clampLotinhaStake(safeK, params.stake ?? 1);
  const safeG = Math.max(1, Math.min(200, Math.round(params.gameCount)));
  const e = Math.max(0, safeV - safeK);
  const maxDisjointGames = e > 0 ? Math.floor(safeV / e) : 1;
  const disjointGamesUsed =
    e === 0 ? 1 : params.useDisjoint ? Math.min(safeG, maxDisjointGames) : 1;

  const worstMissInGrade =
    e === 0 ? 0 : Math.min(e, Math.floor(LOTINHA_DRAW_SIZE / Math.max(1, disjointGamesUsed)));
  const guaranteedMinHitsInGrade = Math.max(0, LOTINHA_DRAW_SIZE - worstMissInGrade);
  const guaranteedMinHitsUniversal = Math.max(
    0,
    LOTINHA_DRAW_SIZE - (LOTINHA_TOTAL_NUMBERS - safeK)
  );
  const guaranteedPrizeInGrade = getLotinhaPrize(safeK, guaranteedMinHitsInGrade, stake);

  const pool =
    params.poolNums && params.poolNums.length >= safeV
      ? params.poolNums.slice(0, safeV)
      : Array.from({ length: safeV }, (_, i) => i + 1);

  const activeGames =
    params.games && params.games.length > 0
      ? params.games
      : generateLotinhaBatch({
          pool,
          gameSize: safeK,
          gameCount: safeG,
          mode: params.useDisjoint ? 'disjunto' : 'surpresinha',
          generationSeed: 0,
        });

  const G = activeGames.length;
  const membershipList: number[][] = Array.from({ length: 26 }, () => []);
  for (let gi = 0; gi < G; gi++) {
    for (const n of activeGames[gi]) {
      if (n >= 1 && n <= 25) membershipList[n].push(gi);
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

  const gradeWins: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };
  const uniWins: Record<LotinhaPrizeTier, number> = { 15: 0, 14: 0, 13: 0, 12: 0 };
  const hitCounts = new Uint8Array(G);

  const poolShuffle = [...pool];
  for (let t = 0; t < SIM_TRIALS; t++) {
    hitCounts.fill(0);
    for (let i = 0; i < LOTINHA_DRAW_SIZE; i++) {
      const j = i + Math.floor(nextRand() * (poolShuffle.length - i));
      const tmp = poolShuffle[i];
      poolShuffle[i] = poolShuffle[j];
      poolShuffle[j] = tmp;
      const list = membershipList[poolShuffle[i]];
      for (let li = 0; li < list.length; li++) hitCounts[list[li]]++;
    }
    let bestHit = 0;
    for (let gi = 0; gi < G; gi++) {
      if (hitCounts[gi] > bestHit) bestHit = hitCounts[gi];
    }
    if (bestHit >= 12) gradeWins[12]++;
    if (bestHit >= 13) gradeWins[13]++;
    if (bestHit >= 14) gradeWins[14]++;
    if (bestHit >= 15) gradeWins[15]++;
  }

  const uniShuffle = Array.from({ length: LOTINHA_TOTAL_NUMBERS }, (_, i) => i + 1);
  if (safeV < LOTINHA_TOTAL_NUMBERS) {
    for (let t = 0; t < SIM_TRIALS; t++) {
      hitCounts.fill(0);
      for (let i = 0; i < LOTINHA_DRAW_SIZE; i++) {
        const j = i + Math.floor(nextRand() * (LOTINHA_TOTAL_NUMBERS - i));
        const tmp = uniShuffle[i];
        uniShuffle[i] = uniShuffle[j];
        uniShuffle[j] = tmp;
        const list = membershipList[uniShuffle[i]];
        for (let li = 0; li < list.length; li++) hitCounts[list[li]]++;
      }
      let bestHit = 0;
      for (let gi = 0; gi < G; gi++) {
        if (hitCounts[gi] > bestHit) bestHit = hitCounts[gi];
      }
      if (bestHit >= 12) uniWins[12]++;
      if (bestHit >= 13) uniWins[13]++;
      if (bestHit >= 14) uniWins[14]++;
      if (bestHit >= 15) uniWins[15]++;
    }
  }

  const tiers: LotinhaGuaranteeTierRow[] = LOTINHA_PRIZE_TIERS.map((tier) => {
    const prizeValue = getLotinhaPrize(safeK, tier, stake);
    const isGuaranteedInGrade = guaranteedMinHitsInGrade >= tier;
    const rawNeed = params.useDisjoint
      ? getLotinhaDisjointGuaranteeGames(safeV, safeK, tier)
      : e === 0
        ? 1
        : null;

    let grade15Prob: number;
    if (isGuaranteedInGrade) {
      grade15Prob = 1;
    } else if (safeG === 1) {
      grade15Prob = conditionalLotinhaAtLeastProb(safeV, safeK, tier);
    } else {
      const mcProb = gradeWins[tier] / SIM_TRIALS;
      if (mcProb > 0) {
        grade15Prob = Math.min(0.999, mcProb);
      } else {
        const p1 = conditionalLotinhaAtLeastProb(safeV, safeK, tier);
        grade15Prob = Math.min(0.999, 1 - Math.pow(1 - p1, safeG));
      }
    }

    let universo25Prob: number;
    if (safeV >= LOTINHA_TOTAL_NUMBERS) {
      universo25Prob = grade15Prob;
    } else if (tier === 15) {
      universo25Prob = lotinhaGradeCaptureAtLeastProb(safeV, 15) * grade15Prob;
    } else if (safeG === 1) {
      universo25Prob = unconditionalLotinhaAtLeastProb(safeK, tier);
    } else {
      const mcUni = uniWins[tier] / SIM_TRIALS;
      if (mcUni > 0) {
        universo25Prob = Math.min(0.999, mcUni);
      } else {
        const p1 = unconditionalLotinhaAtLeastProb(safeK, tier);
        universo25Prob = Math.min(0.999, 1 - Math.pow(1 - p1, safeG));
      }
    }

    return {
      hits: tier,
      prizeValue,
      isPaid: prizeValue > 0,
      isGuaranteedInGrade,
      gamesNeededForGuarantee: rawNeed,
      missingGamesForGuarantee: rawNeed !== null ? Math.max(0, rawNeed - safeG) : null,
      grade15Prob,
      universo25Prob,
    };
  });

  let nextGuaranteeTarget: LotinhaCurrentGuarantee['nextGuaranteeTarget'] = null;
  if (params.useDisjoint && guaranteedMinHitsInGrade < 15) {
    const candidates = ([12, 13, 14, 15] as LotinhaPrizeTier[]).filter(
      (h) => h > guaranteedMinHitsInGrade
    );
    const paidFirst = candidates.filter((h) => getLotinhaPrize(safeK, h, stake) > 0);
    const ordered = [
      ...paidFirst,
      ...candidates.filter((h) => getLotinhaPrize(safeK, h, stake) === 0),
    ];
    for (const targetH of ordered) {
      const need = getLotinhaDisjointGuaranteeGames(safeV, safeK, targetH);
      if (need !== null && need > safeG && need <= 200) {
        nextGuaranteeTarget = {
          hits: targetH,
          totalGamesNeeded: need,
          extraGamesNeeded: need - safeG,
          prizeValue: getLotinhaPrize(safeK, targetH, stake),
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

