import type { HistoricalDraw } from './analyzer';
import type { MegaSenaSavedGame } from '../types/megasena';
import { analyzeMegaSenaDraws } from './megasenaAlternativa';

export const MEGASENA_TOTAL_NUMBERS = 60;
export const MEGASENA_DRAW_SIZE = 6;
export const MEGASENA_MIN_BET = 6;
export const MEGASENA_MAX_BET = 20;
export const MEGASENA_SIMPLE_BET_PRICE = 5.0;

export const MEGASENA_PRIZE_TIERS = [
  { hits: 6, label: 'Sena', desc: '6 acertos' },
  { hits: 5, label: 'Quina', desc: '5 acertos' },
  { hits: 4, label: 'Quadra', desc: '4 acertos' },
] as const;

export const MEGASENA_SAVED_GAMES_KEY = 'megasena_saved_games_v1';

export const MEGASENA_PRIMOS = new Set([
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59,
]);

export const MEGASENA_MOLDURA = new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
  11, 20, 21, 30, 31, 40, 41, 50,
  51, 52, 53, 54, 55, 56, 57, 58, 59, 60,
]);

export function formatMegaSenaNum(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatMegaSenaGameList(nums: number[]): string {
  return [...nums].sort((a, b) => a - b).map(formatMegaSenaNum).join(' ');
}

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const kk = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= kk; i++) {
    res = (res * (n - kk + i)) / i;
  }
  return Math.round(res);
}

export function getMegaSenaBetCount(size: number): number {
  if (size < MEGASENA_MIN_BET || size > MEGASENA_MAX_BET) return 1;
  return comb(size, MEGASENA_DRAW_SIZE);
}

export function getMegaSenaOfficialPrice(
  size: number,
  simpleBetPrice = MEGASENA_SIMPLE_BET_PRICE
): number {
  return getMegaSenaBetCount(size) * simpleBetPrice;
}

export interface MegaSenaOfficialEval {
  matched: number[];
  hits: number;
  senaTickets: number;
  quinaTickets: number;
  quadraTickets: number;
  hasPrize: boolean;
}

export function evalMegaSenaOfficialGame(
  gameNums: number[],
  drawNums: number[]
): MegaSenaOfficialEval {
  const drawSet = new Set(drawNums);
  const matched = gameNums.filter((n) => drawSet.has(n)).sort((a, b) => a - b);
  const hits = matched.length;
  const k = gameNums.length;

  const senaTickets = hits >= 6 ? comb(hits, 6) * comb(k - hits, 0) : 0;
  const quinaTickets = hits >= 5 ? comb(hits, 5) * comb(k - hits, 1) : 0;
  const quadraTickets = hits >= 4 ? comb(hits, 4) * comb(k - hits, 2) : 0;

  return {
    matched,
    hits,
    senaTickets,
    quinaTickets,
    quadraTickets,
    hasPrize: hits >= 4,
  };
}

export interface MegaSenaOfficialStats {
  total: number;
  pares: number;
  impares: number;
  baixas: number;
  altas: number;
  primos: number;
  moldura: number;
  soma: number;
  quadrantes: [number, number, number, number];
}

export function calcMegaSenaOfficialStats(nums: number[]): MegaSenaOfficialStats {
  let pares = 0;
  let baixas = 0;
  let primos = 0;
  let moldura = 0;
  let soma = 0;
  const quadrantes: [number, number, number, number] = [0, 0, 0, 0];

  for (const n of nums) {
    if (n < 1 || n > MEGASENA_TOTAL_NUMBERS) continue;
    if (n % 2 === 0) pares++;
    if (n <= 30) baixas++;
    if (MEGASENA_PRIMOS.has(n)) primos++;
    if (MEGASENA_MOLDURA.has(n)) moldura++;
    soma += n;

    const idx = n - 1;
    const row = Math.floor(idx / 10); // 0..5
    const col = idx % 10; // 0..9
    const q = (row < 3 ? 0 : 2) + (col < 5 ? 0 : 1);
    quadrantes[q]++;
  }

  return {
    total: nums.length,
    pares,
    impares: nums.length - pares,
    baixas,
    altas: nums.length - baixas,
    primos,
    moldura,
    soma,
    quadrantes,
  };
}

export type MegaSenaOfficialGenMode = 'equilibrado' | 'quentes' | 'atrasadas' | 'surpresinha';

export function generateMegaSenaOfficialGame(
  size: number,
  mode: MegaSenaOfficialGenMode,
  fixed: number[],
  excluded: number[],
  draws: HistoricalDraw[]
): number[] {
  const safeSize = Math.max(MEGASENA_MIN_BET, Math.min(MEGASENA_MAX_BET, Math.round(size)));
  const excludedSet = new Set(excluded);
  const chosen = new Set<number>(fixed.filter((n) => !excludedSet.has(n)));

  const available: number[] = [];
  for (let n = 1; n <= MEGASENA_TOTAL_NUMBERS; n++) {
    if (!excludedSet.has(n) && !chosen.has(n)) available.push(n);
  }

  const shuffleArr = <T,>(arr: T[]) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  };

  if (mode === 'quentes' && draws.length > 0) {
    const analysis = analyzeMegaSenaDraws(draws, 'all');
    const ranked = analysis.hottest
      .map((s) => s.num)
      .filter((n) => !excludedSet.has(n) && !chosen.has(n));
    const topPool = shuffleArr(ranked.slice(0, Math.min(ranked.length, safeSize * 3)));
    for (const n of topPool) {
      if (chosen.size >= safeSize) break;
      chosen.add(n);
    }
  } else if (mode === 'atrasadas' && draws.length > 0) {
    const analysis = analyzeMegaSenaDraws(draws, 'all');
    const ranked = analysis.mostOverdue
      .map((s) => s.num)
      .filter((n) => !excludedSet.has(n) && !chosen.has(n));
    const topPool = shuffleArr(ranked.slice(0, Math.min(ranked.length, safeSize * 3)));
    for (const n of topPool) {
      if (chosen.size >= safeSize) break;
      chosen.add(n);
    }
  } else if (mode === 'equilibrado') {
    let bestCandidate: number[] | null = null;
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < 180; attempt++) {
      const trial = new Set(chosen);
      const shuffled = shuffleArr(available);
      for (const n of shuffled) {
        if (trial.size >= safeSize) break;
        trial.add(n);
      }
      const arr = Array.from(trial).sort((a, b) => a - b);
      const st = calcMegaSenaOfficialStats(arr);

      const targetEven = safeSize / 2;
      const targetLow = safeSize / 2;
      const targetSum = safeSize * 30.5;
      const qTarget = safeSize / 4;
      const qPenalty = st.quadrantes.reduce((acc, q) => acc + Math.abs(q - qTarget), 0);

      const score =
        100 -
        Math.abs(st.pares - targetEven) * 8 -
        Math.abs(st.baixas - targetLow) * 8 -
        qPenalty * 5 -
        Math.abs(st.soma - targetSum) * 0.35;

      if (score > bestScore) {
        bestScore = score;
        bestCandidate = arr;
      }
    }

    if (bestCandidate) return bestCandidate;
  }

  for (const n of shuffleArr(available)) {
    if (chosen.size >= safeSize) break;
    chosen.add(n);
  }
  return Array.from(chosen).sort((a, b) => a - b);
}

/**
 * Generates an economic Mega-Sena fechamento of 6-number games from a pool of 7..20 numbers,
 * balancing frequency of each pool number across tickets.
 */
export function generateMegaSenaFechamento(
  poolNums: number[],
  desiredGames = 10
): number[][] {
  const cleanPool = Array.from(
    new Set(poolNums.filter((n) => n >= 1 && n <= MEGASENA_TOTAL_NUMBERS))
  ).sort((a, b) => a - b);
  if (cleanPool.length < MEGASENA_MIN_BET) return [];
  if (cleanPool.length === MEGASENA_MIN_BET) return [cleanPool];

  const maxComb = comb(cleanPool.length, MEGASENA_MIN_BET);
  const count = Math.max(1, Math.min(30, desiredGames, maxComb));

  const usage = new Map<number, number>();
  for (const n of cleanPool) usage.set(n, 0);

  const seen = new Set<string>();
  const games: number[][] = [];

  for (let g = 0; g < count; g++) {
    let bestTicket: number[] | null = null;
    let bestPenalty = Infinity;

    for (let attempt = 0; attempt < 150; attempt++) {
      // Favor least-used pool numbers with random tie-break
      const ordered = [...cleanPool].sort((a, b) => {
        const diff = (usage.get(a) ?? 0) - (usage.get(b) ?? 0);
        return diff !== 0 ? diff : Math.random() - 0.5;
      });

      const candidateSet = new Set<number>();
      for (const n of ordered) {
        if (candidateSet.size >= MEGASENA_MIN_BET) break;
        if (attempt === 0 || Math.random() < 0.72) {
          candidateSet.add(n);
        }
      }
      for (const n of ordered) {
        if (candidateSet.size >= MEGASENA_MIN_BET) break;
        candidateSet.add(n);
      }

      const ticket = Array.from(candidateSet).sort((a, b) => a - b);
      const sig = ticket.join(',');
      if (seen.has(sig)) continue;

      const st = calcMegaSenaOfficialStats(ticket);
      const penalty =
        Math.abs(st.pares - 3) * 4 +
        Math.abs(st.baixas - 3) * 4 +
        st.quadrantes.filter((q) => q === 0).length * 3;

      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestTicket = ticket;
        if (penalty === 0) break;
      }
    }

    if (!bestTicket) break;
    seen.add(bestTicket.join(','));
    for (const n of bestTicket) usage.set(n, (usage.get(n) ?? 0) + 1);
    games.push(bestTicket);
  }

  return games;
}

export function readStoredMegaSenaSavedGames(): MegaSenaSavedGame[] {
  try {
    const raw = localStorage.getItem(MEGASENA_SAVED_GAMES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is MegaSenaSavedGame =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as MegaSenaSavedGame).id === 'string' &&
        typeof (item as MegaSenaSavedGame).titulo === 'string' &&
        Array.isArray((item as MegaSenaSavedGame).nums) &&
        (item as MegaSenaSavedGame).nums.length >= MEGASENA_MIN_BET &&
        (item as MegaSenaSavedGame).nums.length <= MEGASENA_MAX_BET
    );
  } catch {
    return [];
  }
}

export function writeStoredMegaSenaSavedGames(games: MegaSenaSavedGame[]): void {
  try {
    localStorage.setItem(MEGASENA_SAVED_GAMES_KEY, JSON.stringify(games));
  } catch {
    // ignore quota errors
  }
}
