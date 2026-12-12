import type { HistoricalDraw } from './analyzer';
import {
  LOTINHA_SAVED_GAMES_KEY,
  LOTINHA_TOTAL_NUMBERS,
  getLotinhaPrize,
  type LotinhaGameSize,
} from './lotinha';

export const LOTOFACIL_SAVED_GAMES_KEY = 'lotofacil_saved_games_v1';
const LOTOFACIL_LOTINHA_SYNC_KEY = 'lotofacil_lotinha_synced_v1';

export type LotofacilGameOrigin = 'lotinha' | 'desdobramento' | 'surpresinha' | 'manual';

export interface LotofacilSavedGame {
  id: string;
  titulo: string;
  nums: number[]; // 15..23 dezenas entre 1 e 25
  stake: number;
  origin?: LotofacilGameOrigin;
  nota?: string;
  createdAt: string;
}

export const CAIXA_LOTOFACIL_PRICES: Record<number, number> = {
  15: 3,
  16: 48,
  17: 408,
  18: 2448,
  19: 11628,
  20: 46512,
};

export const CAIXA_LOTOFACIL_FIXED_PRIZES: Record<11 | 12 | 13, number> = {
  11: 6,
  12: 12,
  13: 30,
};

/** Reference estimates for variable Caixa tiers (14 and 15 hits) */
export const CAIXA_LOTOFACIL_REF_14 = 1800;
export const CAIXA_LOTOFACIL_REF_15 = 1500000;

function combInt(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= kk; i++) {
    res = (res * (n - kk + i)) / i;
  }
  return Math.round(res);
}

export interface LotofacilOfficialEvaluation {
  hits: number;
  matched: number[];
  tierCounts: Record<15 | 14 | 13 | 12 | 11, number>;
  fixedPrize: number;
  estimatedTotalPrize: number;
  hasPrize: boolean;
}

/**
 * Evaluates a Caixa official Lotofácil ticket (15..20 numbers) against a 15-number draw,
 * computing exact combinatorial multiple wins for 11, 12, 13, 14 and 15 acertos.
 */
export function evalLotofacilOfficialGame(
  gameNums: number[],
  drawNums: number[]
): LotofacilOfficialEvaluation {
  const drawSet = new Set(drawNums);
  const matched = gameNums.filter((n) => drawSet.has(n));
  const hits = matched.length;
  const k = Math.max(15, Math.min(20, gameNums.length));
  const misses = Math.max(0, k - hits);

  const tierCounts: Record<15 | 14 | 13 | 12 | 11, number> = {
    15: 0,
    14: 0,
    13: 0,
    12: 0,
    11: 0,
  };

  for (const tier of [15, 14, 13, 12, 11] as const) {
    if (hits >= tier && misses >= 15 - tier) {
      tierCounts[tier] = combInt(hits, tier) * combInt(misses, 15 - tier);
    }
  }

  const fixedPrize =
    tierCounts[11] * CAIXA_LOTOFACIL_FIXED_PRIZES[11] +
    tierCounts[12] * CAIXA_LOTOFACIL_FIXED_PRIZES[12] +
    tierCounts[13] * CAIXA_LOTOFACIL_FIXED_PRIZES[13];

  const estimatedTotalPrize =
    fixedPrize +
    tierCounts[14] * CAIXA_LOTOFACIL_REF_14 +
    tierCounts[15] * CAIXA_LOTOFACIL_REF_15;

  const hasPrize = hits >= 11;

  return {
    hits,
    matched,
    tierCounts,
    fixedPrize,
    estimatedTotalPrize,
    hasPrize,
  };
}

/**
 * Generates an economic Lotofácil fechamento of 15-number tickets
 * covering a pool of 16..22 selected numbers with balanced frequency.
 */
export function generateLotofacilOfficialFechamento(
  poolNums: number[],
  desiredGames: number
): number[][] {
  const pool = Array.from(
    new Set(poolNums.filter((n) => n >= 1 && n <= LOTINHA_TOTAL_NUMBERS))
  ).sort((a, b) => a - b);

  if (pool.length < 15) return [];
  if (pool.length === 15) return [pool];

  const targetCount = Math.max(1, Math.min(40, desiredGames));
  const usage = new Map<number, number>();
  for (const n of pool) usage.set(n, 0);

  const seen = new Set<string>();
  const games: number[][] = [];
  let attempts = 0;

  while (games.length < targetCount && attempts < targetCount * 35) {
    attempts++;
    // Sort pool preferring least-used numbers with slight tie-breaker rotation
    const scored = pool.map((n, idx) => ({
      num: n,
      score: (usage.get(n) ?? 0) * 10 + ((idx + attempts * 3) % pool.length) * 0.05 + Math.random() * 0.6,
    }));
    scored.sort((a, b) => a.score - b.score);

    const pick = scored
      .slice(0, 15)
      .map((s) => s.num)
      .sort((a, b) => a - b);

    const sig = pick.join(',');
    if (seen.has(sig)) continue;

    seen.add(sig);
    games.push(pick);
    for (const n of pick) {
      usage.set(n, (usage.get(n) ?? 0) + 1);
    }
  }

  return games;
}

function parseLotofacilSavedArray(raw: string | null): LotofacilSavedGame[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LotofacilSavedGame =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as LotofacilSavedGame).id === 'string' &&
        typeof (item as LotofacilSavedGame).titulo === 'string' &&
        Array.isArray((item as LotofacilSavedGame).nums) &&
        (item as LotofacilSavedGame).nums.length >= 15 &&
        (item as LotofacilSavedGame).nums.length <= 23
    );
  } catch {
    return [];
  }
}

export function readStoredLotofacilSavedGames(): LotofacilSavedGame[] {
  try {
    const synced = localStorage.getItem(LOTOFACIL_LOTINHA_SYNC_KEY) === '1';
    if (synced) {
      const canonical = parseLotofacilSavedArray(
        localStorage.getItem(LOTOFACIL_SAVED_GAMES_KEY)
      );
      if (canonical.length > 0 || localStorage.getItem(LOTOFACIL_SAVED_GAMES_KEY) !== null) {
        return canonical;
      }
      return parseLotofacilSavedArray(localStorage.getItem(LOTINHA_SAVED_GAMES_KEY));
    }

    const fromLotofacil = parseLotofacilSavedArray(
      localStorage.getItem(LOTOFACIL_SAVED_GAMES_KEY)
    );
    const fromLotinha = parseLotofacilSavedArray(
      localStorage.getItem(LOTINHA_SAVED_GAMES_KEY)
    ).map((g) => ({ ...g, origin: g.origin ?? ('lotinha' as const) }));

    if (fromLotofacil.length === 0 && fromLotinha.length === 0) return [];

    const seenIds = new Set<string>();
    const seenSigs = new Set<string>();
    const merged: LotofacilSavedGame[] = [];

    for (const item of [...fromLotofacil, ...fromLotinha]) {
      const sig = `${[...item.nums].sort((a, b) => a - b).join(',')}|${item.stake}`;
      if (seenIds.has(item.id) || seenSigs.has(sig)) continue;
      seenIds.add(item.id);
      seenSigs.add(sig);
      merged.push(item);
    }

    localStorage.setItem(LOTOFACIL_SAVED_GAMES_KEY, JSON.stringify(merged));
    localStorage.setItem(LOTINHA_SAVED_GAMES_KEY, JSON.stringify(merged));
    localStorage.setItem(LOTOFACIL_LOTINHA_SYNC_KEY, '1');
    return merged;
  } catch {
    return [];
  }
}

export function writeStoredLotofacilSavedGames(games: LotofacilSavedGame[]): void {
  try {
    localStorage.setItem(LOTOFACIL_SAVED_GAMES_KEY, JSON.stringify(games));
    localStorage.setItem(LOTINHA_SAVED_GAMES_KEY, JSON.stringify(games));
    localStorage.setItem(LOTOFACIL_LOTINHA_SYNC_KEY, '1');
  } catch {
    // ignore quota errors
  }
}

export function evalLotofacilSavedGameAgainstDraw(
  game: LotofacilSavedGame,
  draw: HistoricalDraw
) {
  const isOfficial =
    (game.origin === 'manual' || game.origin === 'desdobramento') &&
    game.nums.length >= 15 &&
    game.nums.length <= 20;

  if (isOfficial) {
    const ev = evalLotofacilOfficialGame(game.nums, draw.dezenas);
    return {
      hits: ev.hits,
      matched: ev.matched,
      prize: ev.estimatedTotalPrize,
      hasPrize: ev.hasPrize,
      isOfficial: true as const,
      tierCounts: ev.tierCounts,
    };
  }

  const drawSet = new Set(draw.dezenas);
  const matched = game.nums.filter((n) => drawSet.has(n));
  const hits = matched.length;
  const prize = getLotinhaPrize(game.nums.length as LotinhaGameSize, hits, game.stake);
  return {
    hits,
    matched,
    prize,
    hasPrize: prize > 0,
    isOfficial: false as const,
    tierCounts: null,
  };
}
