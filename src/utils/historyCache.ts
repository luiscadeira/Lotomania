import type { HistoricalDraw } from './analyzer';

export const OFFICIAL_HISTORY_STORAGE_KEY = 'lotomania_official_history_cache_v1';

export interface CachedOfficialHistory {
  draws: HistoricalDraw[];
  fonte: string;
  atualizadoEm: string;
}

export function readCachedOfficialHistory(): CachedOfficialHistory | null {
  try {
    const raw = localStorage.getItem(OFFICIAL_HISTORY_STORAGE_KEY);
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
        tuple[2].length === 20
      ) {
        draws.push({ concurso: tuple[0], data: tuple[1], dezenas: tuple[2] });
      }
    }
    if (draws.length === 0) return null;
    return {
      draws,
      fonte: typeof parsed.f === 'string' ? parsed.f : 'Cache local',
      atualizadoEm: typeof parsed.u === 'string' ? parsed.u : '',
    };
  } catch {
    return null;
  }
}

export function writeCachedOfficialHistory(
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
    localStorage.setItem(OFFICIAL_HISTORY_STORAGE_KEY, JSON.stringify(compact));
  };
  try {
    persist(draws);
  } catch {
    try {
      persist(draws.slice(0, 300));
    } catch {
      // ignore storage quota error
    }
  }
}

export function isCachedHistoryStale(
  cached: CachedOfficialHistory | null,
  maxAgeMs = 5 * 60 * 1000
): boolean {
  if (!cached || cached.draws.length === 0) return true;
  if (!cached.atualizadoEm) return true;
  const ts = Date.parse(cached.atualizadoEm);
  if (!Number.isFinite(ts)) return true;
  return Date.now() - ts > maxAgeMs;
}

export function mergeOfficialWithLocalDraws(
  officialDraws: HistoricalDraw[],
  localDraws: { concurso: number | null; data: string; dezenas: number[]; origem: string }[]
): HistoricalDraw[] {
  if (officialDraws.length === 0) {
    return localDraws.map((d, idx) => ({
      concurso: d.concurso ?? localDraws.length - idx,
      data: d.data,
      dezenas: d.dezenas,
    }));
  }

  let hasExtra = false;
  const existing = new Set<number>();
  for (let i = 0; i < officialDraws.length; i++) {
    existing.add(officialDraws[i].concurso);
  }

  const extras: HistoricalDraw[] = [];
  for (const d of localDraws) {
    if (
      d.origem !== 'simulado' &&
      d.concurso !== null &&
      Number.isInteger(d.concurso) &&
      d.concurso > 0 &&
      d.dezenas.length === 20 &&
      !existing.has(d.concurso)
    ) {
      existing.add(d.concurso);
      extras.push({ concurso: d.concurso, data: d.data, dezenas: d.dezenas });
      hasExtra = true;
    }
  }

  if (!hasExtra) return officialDraws;
  return [...extras, ...officialDraws].sort((a, b) => b.concurso - a.concurso);
}

