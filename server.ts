import express from 'express';
import type { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface NormalizedDraw {
  concurso: number;
  data: string;
  dezenas: number[];
  acumulado: boolean;
  valorEstimadoProximo: number | null;
  proximoConcurso: number | null;
  fonte: string;
}

interface CompactHistoryDraw {
  concurso: number;
  data: string;
  dezenas: number[];
}

const BROWSER_HEADERS: Record<string, string> = {
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const ALLOWED_HISTORY_URL = 'https://loteriascaixa-api.herokuapp.com/api/lotomania';
const ALLOWED_SORTEONLINE_LATEST_URL = 'https://www.sorteonline.com.br/lotomania/resultados';

const ALLOWED_LOTOFACIL_HISTORY_URL = 'https://loteriascaixa-api.herokuapp.com/api/lotofacil';
const ALLOWED_LOTOFACIL_SORTEONLINE_LATEST_URL =
  'https://www.sorteonline.com.br/lotofacil/resultados';

const ALLOWED_MEGASENA_HISTORY_URL = 'https://loteriascaixa-api.herokuapp.com/api/megasena';
const ALLOWED_MEGASENA_SORTEONLINE_LATEST_URL =
  'https://www.sorteonline.com.br/mega-sena/resultados';

const HISTORY_CACHE_TTL_MS = 5 * 60 * 1000;
let historyCache: {
  draws: CompactHistoryDraw[];
  fonte: string;
  fetchedAt: string;
  expiresAt: number;
} | null = null;

let lotofacilHistoryCache: {
  draws: CompactHistoryDraw[];
  fonte: string;
  fetchedAt: string;
  expiresAt: number;
} | null = null;

let megasenaHistoryCache: {
  draws: CompactHistoryDraw[];
  fonte: string;
  fetchedAt: string;
  expiresAt: number;
} | null = null;

// Retains newly published draws discovered from real-time sources before full-history mirrors catch up
const discoveredDraws = new Map<number, CompactHistoryDraw>();
const discoveredLotofacilDraws = new Map<number, CompactHistoryDraw>();
const discoveredMegasenaDraws = new Map<number, CompactHistoryDraw>();

interface UpstreamDef {
  name: string;
  buildUrl: (concurso: number | null) => string;
  extraHeaders?: Record<string, string>;
}

const ALLOWED_UPSTREAMS: ReadonlyArray<UpstreamDef> = [
  {
    name: 'Caixa Econômica Federal',
    buildUrl: (c) =>
      c === null
        ? 'https://servicebus2.caixa.gov.br/portaldeloterias/api/lotomania'
        : `https://servicebus2.caixa.gov.br/portaldeloterias/api/lotomania/${c}`,
    extraHeaders: {
      Referer: 'https://loterias.caixa.gov.br/',
      Origin: 'https://loterias.caixa.gov.br',
    },
  },
  {
    name: 'API Loterias (espelho público)',
    buildUrl: (c) =>
      c === null
        ? 'https://loteriascaixa-api.herokuapp.com/api/lotomania/latest'
        : `https://loteriascaixa-api.herokuapp.com/api/lotomania/${c}`,
  },
  {
    name: 'Guidi Loterias (espelho público)',
    buildUrl: (c) =>
      c === null
        ? 'https://api.guidi.dev.br/loteria/lotomania/ultimo'
        : `https://api.guidi.dev.br/loteria/lotomania/${c}`,
  },
];

const ALLOWED_LOTOFACIL_UPSTREAMS: ReadonlyArray<UpstreamDef> = [
  {
    name: 'Caixa Econômica Federal',
    buildUrl: (c) =>
      c === null
        ? 'https://servicebus2.caixa.gov.br/portaldeloterias/api/lotofacil'
        : `https://servicebus2.caixa.gov.br/portaldeloterias/api/lotofacil/${c}`,
    extraHeaders: {
      Referer: 'https://loterias.caixa.gov.br/',
      Origin: 'https://loterias.caixa.gov.br',
    },
  },
  {
    name: 'API Loterias (espelho público)',
    buildUrl: (c) =>
      c === null
        ? 'https://loteriascaixa-api.herokuapp.com/api/lotofacil/latest'
        : `https://loteriascaixa-api.herokuapp.com/api/lotofacil/${c}`,
  },
  {
    name: 'Guidi Loterias (espelho público)',
    buildUrl: (c) =>
      c === null
        ? 'https://api.guidi.dev.br/loteria/lotofacil/ultimo'
        : `https://api.guidi.dev.br/loteria/lotofacil/${c}`,
  },
];

const ALLOWED_MEGASENA_UPSTREAMS: ReadonlyArray<UpstreamDef> = [
  {
    name: 'Caixa Econômica Federal',
    buildUrl: (c) =>
      c === null
        ? 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena'
        : `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/${c}`,
    extraHeaders: {
      Referer: 'https://loterias.caixa.gov.br/',
      Origin: 'https://loterias.caixa.gov.br',
    },
  },
  {
    name: 'API Loterias (espelho público)',
    buildUrl: (c) =>
      c === null
        ? 'https://loteriascaixa-api.herokuapp.com/api/megasena/latest'
        : `https://loteriascaixa-api.herokuapp.com/api/megasena/${c}`,
  },
  {
    name: 'Guidi Loterias (espelho público)',
    buildUrl: (c) =>
      c === null
        ? 'https://api.guidi.dev.br/loteria/megasena/ultimo'
        : `https://api.guidi.dev.br/loteria/megasena/${c}`,
  },
];

// Simple in-memory short response cache to avoid hammering external endpoints
const responseCache = new Map<string, { data: NormalizedDraw; expiresAt: number }>();
const lotofacilResponseCache = new Map<string, { data: NormalizedDraw; expiresAt: number }>();
const megasenaResponseCache = new Map<string, { data: NormalizedDraw; expiresAt: number }>();
const LATEST_CACHE_TTL_MS = 2 * 60 * 1000;
const SINGLE_DRAW_CACHE_TTL_MS = 30 * 60 * 1000;

const BRT_DATE_FORMATTER = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

function formatUtcTimestampToBrtDate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  // e.g. "2026-12-08 00:00:00" (UTC) -> "07/12/2026" in America/Sao_Paulo
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) return '';
  return BRT_DATE_FORMATTER.format(parsed);
}

function extractValidDezenasRange(
  raw: unknown,
  minVal: number,
  maxVal: number,
  expectedSize: number
): number[] | null {
  if (!Array.isArray(raw)) return null;
  const set = new Set<number>();
  for (const item of raw) {
    const str = String(item).trim();
    if (!/^\d{1,2}$/.test(str)) continue;
    const n = Number.parseInt(str, 10);
    if (Number.isInteger(n) && n >= minVal && n <= maxVal) {
      set.add(n);
    }
  }
  if (set.size !== expectedSize) return null;
  return Array.from(set).sort((a, b) => a - b);
}

function extractValidDezenas(raw: unknown): number[] | null {
  return extractValidDezenasRange(raw, 0, 99, 20);
}

function extractValidLotofacilDezenas(raw: unknown): number[] | null {
  return extractValidDezenasRange(raw, 1, 25, 15);
}

function extractValidMegasenaDezenas(raw: unknown): number[] | null {
  return extractValidDezenasRange(raw, 1, 60, 6);
}

function normalizePayload(
  payload: unknown,
  fonte: string,
  extractor: (raw: unknown) => number[] | null = extractValidDezenas
): NormalizedDraw | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;

  const rawConcurso = obj.numero ?? obj.concurso;
  const concurso =
    typeof rawConcurso === 'number'
      ? rawConcurso
      : typeof rawConcurso === 'string' && /^\d{1,5}$/.test(rawConcurso)
        ? Number.parseInt(rawConcurso, 10)
        : NaN;

  if (!Number.isInteger(concurso) || concurso < 1 || concurso > 99999) {
    return null;
  }

  const dezenas =
    extractor(obj.listaDezenas) ??
    extractor(obj.dezenas) ??
    extractor(obj.dezenasOrdemSorteio);

  if (!dezenas) return null;

  const rawDate = obj.dataApuracao ?? obj.data ?? '';
  const data = typeof rawDate === 'string' ? rawDate.slice(0, 32).trim() : '';

  const acumulado = Boolean(obj.acumulado);

  const rawEstimado = obj.valorEstimadoProximoConcurso ?? obj.valorEstimadoProximo;
  const valorEstimadoProximo =
    typeof rawEstimado === 'number' && Number.isFinite(rawEstimado) && rawEstimado >= 0
      ? rawEstimado
      : null;

  const rawProx = obj.numeroConcursoProximo ?? obj.proximoConcurso;
  const proximoConcurso =
    typeof rawProx === 'number' && Number.isInteger(rawProx) && rawProx > 0
      ? rawProx
      : null;

  return {
    concurso,
    data,
    dezenas,
    acumulado,
    valorEstimadoProximo,
    proximoConcurso,
    fonte,
  };
}

function rememberDiscoveredDraw(
  draw: { concurso: number; data: string; dezenas: number[] },
  targetMap: Map<number, CompactHistoryDraw> = discoveredDraws
): void {
  if (targetMap.size > 50) {
    const oldestKey = Math.min(...targetMap.keys());
    targetMap.delete(oldestKey);
  }
  targetMap.set(draw.concurso, {
    concurso: draw.concurso,
    data: draw.data,
    dezenas: draw.dezenas,
  });
}

function cacheNormalizedDraw(
  key: string,
  data: NormalizedDraw,
  ttlMs: number,
  targetCache: Map<string, { data: NormalizedDraw; expiresAt: number }> = responseCache
): void {
  if (targetCache.size >= 200) {
    const firstKey = targetCache.keys().next().value;
    if (firstKey !== undefined) targetCache.delete(firstKey);
  }
  targetCache.set(key, {
    data,
    expiresAt: Date.now() + ttlMs,
  });
}

async function fetchJsonUpstream(
  upstream: UpstreamDef,
  concurso: number | null,
  extractor: (raw: unknown) => number[] | null = extractValidDezenas,
  discoveredMap: Map<number, CompactHistoryDraw> = discoveredDraws
): Promise<{ data: NormalizedDraw | null; notFound: boolean }> {
  const targetUrl = upstream.buildUrl(concurso);
  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'application/json',
        ...(upstream.extraHeaders ?? {}),
      },
      signal: AbortSignal.timeout(7000),
    });

    if (res.status === 404) {
      return { data: null, notFound: true };
    }
    if (!res.ok) return { data: null, notFound: false };

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('json')) {
      return { data: null, notFound: false };
    }

    const json: unknown = await res.json();
    const normalized = normalizePayload(json, upstream.name, extractor);
    if (!normalized) return { data: null, notFound: false };
    if (concurso !== null && normalized.concurso !== concurso) {
      return { data: null, notFound: false };
    }
    rememberDiscoveredDraw(normalized, discoveredMap);
    return { data: normalized, notFound: false };
  } catch {
    return { data: null, notFound: false };
  }
}

/**
 * Fetches the latest official Lotomania draw from Sorte Online's structured Next.js page data.
 * Used in parallel as a fast real-time fallback when Caixa blocks cloud IPs and mirrors lag behind.
 */
async function fetchLatestFromSorteOnline(): Promise<NormalizedDraw | null> {
  try {
    const res = await fetch(ALLOWED_SORTEONLINE_LATEST_URL, {
      method: 'GET',
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;

    const html = await res.text();
    const marker = '<script id="__NEXT_DATA__" type="application/json">';
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) return null;
    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf('</script>', jsonStart);
    if (endIdx === -1 || endIdx - jsonStart > 2_000_000) return null;

    const parsed = JSON.parse(html.slice(jsonStart, endIdx)) as {
      props?: {
        pageProps?: {
          result?: {
            data?: {
              contestNumber?: unknown;
              drawDateTime?: unknown;
              dozens?: unknown;
              awardRanges?: Array<{ range?: unknown; winners?: unknown }>;
            };
          };
          contests?:
            | Array<Record<string, unknown>>
            | { data?: Array<Record<string, unknown>> };
        };
      };
    };

    const pageProps = parsed?.props?.pageProps;
    const rd = pageProps?.result?.data;
    if (!rd) return null;

    const concurso =
      typeof rd.contestNumber === 'number'
        ? rd.contestNumber
        : typeof rd.contestNumber === 'string' && /^\d{1,5}$/.test(rd.contestNumber)
          ? Number.parseInt(rd.contestNumber, 10)
          : NaN;
    if (!Number.isInteger(concurso) || concurso < 1 || concurso > 99999) return null;

    const dezenas = extractValidDezenas(rd.dozens);
    if (!dezenas) return null;

    const data = formatUtcTimestampToBrtDate(rd.drawDateTime);

    const topTier = Array.isArray(rd.awardRanges)
      ? rd.awardRanges.find(
          (r) => typeof r?.range === 'string' && r.range.includes('20')
        )
      : undefined;
    let acumulado =
      topTier && typeof topTier.winners === 'number' ? topTier.winners === 0 : false;

    const contestList = Array.isArray(pageProps?.contests)
      ? pageProps.contests
      : Array.isArray(pageProps?.contests?.data)
        ? pageProps.contests.data
        : [];
    const lotoCard = contestList.find((c) => c?.lotterySlug === 'lotomania');

    let valorEstimadoProximo: number | null = null;
    let proximoConcurso: number | null = concurso + 1;
    if (lotoCard) {
      if (
        typeof lotoCard.prizeValue === 'number' &&
        Number.isFinite(lotoCard.prizeValue) &&
        lotoCard.prizeValue >= 0
      ) {
        valorEstimadoProximo = lotoCard.prizeValue;
      }
      if (
        typeof lotoCard.contestNumber === 'number' &&
        Number.isInteger(lotoCard.contestNumber) &&
        lotoCard.contestNumber > concurso
      ) {
        proximoConcurso = lotoCard.contestNumber;
      }
      if (typeof lotoCard.hasAccumulated === 'boolean' && !topTier) {
        acumulado = lotoCard.hasAccumulated;
      }
    }

    const normalized: NormalizedDraw = {
      concurso,
      data,
      dezenas,
      acumulado,
      valorEstimadoProximo,
      proximoConcurso,
      fonte: 'Resultado oficial Caixa (espelho tempo real)',
    };
    rememberDiscoveredDraw(normalized);
    return normalized;
  } catch {
    return null;
  }
}

async function fetchLotomaniaDraw(
  concurso: number | null,
  forceRefresh = false
): Promise<
  | {
      ok: true;
      data: NormalizedDraw;
    }
  | {
      ok: false;
      notFound: boolean;
    }
> {
  const cacheKey = concurso === null ? 'latest' : String(concurso);
  if (!forceRefresh) {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ok: true, data: cached.data };
    }
  }

  // For "latest", query all allowlisted sources in parallel and return the highest contest number
  if (concurso === null) {
    const [upstreamResults, realtimeLatest] = await Promise.all([
      Promise.all(ALLOWED_UPSTREAMS.map((u) => fetchJsonUpstream(u, null))),
      fetchLatestFromSorteOnline(),
    ]);

    const candidates: NormalizedDraw[] = [];
    for (const r of upstreamResults) {
      if (r.data) candidates.push(r.data);
    }
    if (realtimeLatest) candidates.push(realtimeLatest);

    if (candidates.length > 0) {
      // Highest contest number wins; prefer direct Caixa or JSON mirror on ties
      candidates.sort((a, b) => b.concurso - a.concurso);
      const best = candidates[0];
      cacheNormalizedDraw('latest', best, LATEST_CACHE_TTL_MS);
      cacheNormalizedDraw(String(best.concurso), best, SINGLE_DRAW_CACHE_TTL_MS);
      return { ok: true, data: best };
    }

    const stale = responseCache.get('latest');
    if (stale) return { ok: true, data: stale.data };
    return { ok: false, notFound: false };
  }

  // Specific contest requested
  let sawNotFound = false;
  for (const upstream of ALLOWED_UPSTREAMS) {
    const res = await fetchJsonUpstream(upstream, concurso);
    if (res.notFound) sawNotFound = true;
    if (res.data) {
      cacheNormalizedDraw(cacheKey, res.data, SINGLE_DRAW_CACHE_TTL_MS);
      return { ok: true, data: res.data };
    }
  }

  // Check if the real-time latest source has this exact contest (common on draw night)
  const realtimeLatest = await fetchLatestFromSorteOnline();
  if (realtimeLatest && realtimeLatest.concurso === concurso) {
    cacheNormalizedDraw(cacheKey, realtimeLatest, SINGLE_DRAW_CACHE_TTL_MS);
    return { ok: true, data: realtimeLatest };
  }

  // Check previously discovered real-time draws
  const remembered = discoveredDraws.get(concurso);
  if (remembered) {
    const data: NormalizedDraw = {
      concurso: remembered.concurso,
      data: remembered.data,
      dezenas: remembered.dezenas,
      acumulado: false,
      valorEstimadoProximo: null,
      proximoConcurso: remembered.concurso + 1,
      fonte: 'Resultado oficial Caixa (espelho tempo real)',
    };
    return { ok: true, data };
  }

  return { ok: false, notFound: sawNotFound };
}

async function fetchBaseHistoryArray(): Promise<CompactHistoryDraw[] | null> {
  try {
    const res = await fetch(ALLOWED_HISTORY_URL, {
      method: 'GET',
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('json')) return null;

    const rawList: unknown = await res.json();
    if (!Array.isArray(rawList)) return null;

    const seen = new Set<number>();
    const parsed: CompactHistoryDraw[] = [];

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawNum = obj.concurso ?? obj.numero;
      const concurso =
        typeof rawNum === 'number'
          ? rawNum
          : typeof rawNum === 'string' && /^\d{1,5}$/.test(rawNum)
            ? Number.parseInt(rawNum, 10)
            : NaN;
      if (!Number.isInteger(concurso) || concurso < 1 || concurso > 99999) continue;
      if (seen.has(concurso)) continue;

      const dezenas =
        extractValidDezenas(obj.dezenas) ?? extractValidDezenas(obj.listaDezenas);
      if (!dezenas) continue;

      const rawDate = obj.data ?? obj.dataApuracao ?? '';
      const data = typeof rawDate === 'string' ? rawDate.slice(0, 24).trim() : '';

      seen.add(concurso);
      parsed.push({ concurso, data, dezenas });
    }

    return parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

async function fetchFullHistory(forceRefresh = false): Promise<
  | {
      ok: true;
      draws: CompactHistoryDraw[];
      fonte: string;
      fetchedAt: string;
    }
  | {
      ok: false;
    }
> {
  if (!forceRefresh && historyCache && historyCache.expiresAt > Date.now()) {
    return {
      ok: true,
      draws: historyCache.draws,
      fonte: historyCache.fonte,
      fetchedAt: historyCache.fetchedAt,
    };
  }

  // Fetch full historical mirror AND freshest real-time latest draw in parallel
  const [baseDraws, latestRes] = await Promise.all([
    fetchBaseHistoryArray(),
    fetchLotomaniaDraw(null, forceRefresh),
  ]);

  const byConcurso = new Map<number, CompactHistoryDraw>();

  // Seed with previous cache if the bulk mirror momentarily failed
  const sourceBase = baseDraws ?? historyCache?.draws ?? [];
  for (const d of sourceBase) {
    byConcurso.set(d.concurso, d);
  }

  const maxFromMirror = baseDraws
    ? baseDraws.reduce((mx, d) => (d.concurso > mx ? d.concurso : mx), 0)
    : 0;

  // Merge any previously discovered real-time draws not yet in the bulk mirror
  discoveredDraws.forEach((d, num) => {
    if (!byConcurso.has(num)) {
      byConcurso.set(num, d);
    }
  });

  let supplementedRealtime = false;
  if (latestRes.ok) {
    const latest = latestRes.data;
    if (!byConcurso.has(latest.concurso)) {
      byConcurso.set(latest.concurso, {
        concurso: latest.concurso,
        data: latest.data,
        dezenas: latest.dezenas,
      });
      supplementedRealtime = true;
    }

    // Backfill small gaps (up to 5 draws) if the bulk mirror lags by multiple contests
    if (maxFromMirror > 0 && latest.concurso - maxFromMirror > 1) {
      const gapStart = Math.max(maxFromMirror + 1, latest.concurso - 5);
      const missingNumbers: number[] = [];
      for (let c = gapStart; c < latest.concurso; c++) {
        if (!byConcurso.has(c)) missingNumbers.push(c);
      }
      if (missingNumbers.length > 0) {
        const gapResults = await Promise.all(
          missingNumbers.map((c) => fetchLotomaniaDraw(c, true))
        );
        for (const r of gapResults) {
          if (r.ok) {
            byConcurso.set(r.data.concurso, {
              concurso: r.data.concurso,
              data: r.data.data,
              dezenas: r.data.dezenas,
            });
            supplementedRealtime = true;
          }
        }
      }
    }
  }

  if (byConcurso.size === 0) {
    return { ok: false };
  }

  const merged = Array.from(byConcurso.values()).sort((a, b) => b.concurso - a.concurso);
  const fetchedAt = new Date().toISOString();
  const fonte = supplementedRealtime
    ? 'Histórico oficial Caixa + espelho tempo real'
    : 'Histórico oficial Caixa';

  historyCache = {
    draws: merged,
    fonte,
    fetchedAt,
    expiresAt: Date.now() + HISTORY_CACHE_TTL_MS,
  };

  return { ok: true, draws: merged, fonte, fetchedAt };
}

async function fetchLatestLotofacilFromSorteOnline(): Promise<NormalizedDraw | null> {
  try {
    const res = await fetch(ALLOWED_LOTOFACIL_SORTEONLINE_LATEST_URL, {
      method: 'GET',
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;

    const html = await res.text();
    const marker = '<script id="__NEXT_DATA__" type="application/json">';
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) return null;
    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf('</script>', jsonStart);
    if (endIdx === -1 || endIdx - jsonStart > 2_000_000) return null;

    const parsed = JSON.parse(html.slice(jsonStart, endIdx)) as {
      props?: {
        pageProps?: {
          result?: {
            data?: {
              contestNumber?: unknown;
              drawDateTime?: unknown;
              dozens?: unknown;
              awardRanges?: Array<{ range?: unknown; winners?: unknown }>;
            };
          };
          contests?:
            | Array<Record<string, unknown>>
            | { data?: Array<Record<string, unknown>> };
        };
      };
    };

    const pageProps = parsed?.props?.pageProps;
    const rd = pageProps?.result?.data;
    if (!rd) return null;

    const concurso =
      typeof rd.contestNumber === 'number'
        ? rd.contestNumber
        : typeof rd.contestNumber === 'string' && /^\d{1,5}$/.test(rd.contestNumber)
          ? Number.parseInt(rd.contestNumber, 10)
          : NaN;
    if (!Number.isInteger(concurso) || concurso < 1 || concurso > 99999) return null;

    const dezenas = extractValidLotofacilDezenas(rd.dozens);
    if (!dezenas) return null;

    const data = formatUtcTimestampToBrtDate(rd.drawDateTime);

    const topTier = Array.isArray(rd.awardRanges)
      ? rd.awardRanges.find(
          (r) => typeof r?.range === 'string' && r.range.includes('15')
        )
      : undefined;
    let acumulado =
      topTier && typeof topTier.winners === 'number' ? topTier.winners === 0 : false;

    const contestList = Array.isArray(pageProps?.contests)
      ? pageProps.contests
      : Array.isArray(pageProps?.contests?.data)
        ? pageProps.contests.data
        : [];
    const lotoCard = contestList.find((c) => c?.lotterySlug === 'lotofacil');

    let valorEstimadoProximo: number | null = null;
    let proximoConcurso: number | null = concurso + 1;
    if (lotoCard) {
      if (
        typeof lotoCard.prizeValue === 'number' &&
        Number.isFinite(lotoCard.prizeValue) &&
        lotoCard.prizeValue >= 0
      ) {
        valorEstimadoProximo = lotoCard.prizeValue;
      }
      if (
        typeof lotoCard.contestNumber === 'number' &&
        Number.isInteger(lotoCard.contestNumber) &&
        lotoCard.contestNumber > concurso
      ) {
        proximoConcurso = lotoCard.contestNumber;
      }
      if (typeof lotoCard.hasAccumulated === 'boolean' && !topTier) {
        acumulado = lotoCard.hasAccumulated;
      }
    }

    const normalized: NormalizedDraw = {
      concurso,
      data,
      dezenas,
      acumulado,
      valorEstimadoProximo,
      proximoConcurso,
      fonte: 'Resultado oficial Caixa (espelho tempo real)',
    };
    rememberDiscoveredDraw(normalized, discoveredLotofacilDraws);
    return normalized;
  } catch {
    return null;
  }
}

async function fetchLotofacilDraw(
  concurso: number | null,
  forceRefresh = false
): Promise<
  | {
      ok: true;
      data: NormalizedDraw;
    }
  | {
      ok: false;
      notFound: boolean;
    }
> {
  const cacheKey = concurso === null ? 'latest' : String(concurso);
  if (!forceRefresh) {
    const cached = lotofacilResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ok: true, data: cached.data };
    }
  }

  if (concurso === null) {
    const [upstreamResults, realtimeLatest] = await Promise.all([
      Promise.all(
        ALLOWED_LOTOFACIL_UPSTREAMS.map((u) =>
          fetchJsonUpstream(u, null, extractValidLotofacilDezenas, discoveredLotofacilDraws)
        )
      ),
      fetchLatestLotofacilFromSorteOnline(),
    ]);

    const candidates: NormalizedDraw[] = [];
    for (const r of upstreamResults) {
      if (r.data) candidates.push(r.data);
    }
    if (realtimeLatest) candidates.push(realtimeLatest);

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.concurso - a.concurso);
      const best = candidates[0];
      cacheNormalizedDraw('latest', best, LATEST_CACHE_TTL_MS, lotofacilResponseCache);
      cacheNormalizedDraw(
        String(best.concurso),
        best,
        SINGLE_DRAW_CACHE_TTL_MS,
        lotofacilResponseCache
      );
      return { ok: true, data: best };
    }

    const stale = lotofacilResponseCache.get('latest');
    if (stale) return { ok: true, data: stale.data };
    return { ok: false, notFound: false };
  }

  let sawNotFound = false;
  for (const upstream of ALLOWED_LOTOFACIL_UPSTREAMS) {
    const res = await fetchJsonUpstream(
      upstream,
      concurso,
      extractValidLotofacilDezenas,
      discoveredLotofacilDraws
    );
    if (res.notFound) sawNotFound = true;
    if (res.data) {
      cacheNormalizedDraw(cacheKey, res.data, SINGLE_DRAW_CACHE_TTL_MS, lotofacilResponseCache);
      return { ok: true, data: res.data };
    }
  }

  const realtimeLatest = await fetchLatestLotofacilFromSorteOnline();
  if (realtimeLatest && realtimeLatest.concurso === concurso) {
    cacheNormalizedDraw(cacheKey, realtimeLatest, SINGLE_DRAW_CACHE_TTL_MS, lotofacilResponseCache);
    return { ok: true, data: realtimeLatest };
  }

  const remembered = discoveredLotofacilDraws.get(concurso);
  if (remembered) {
    return {
      ok: true,
      data: {
        concurso: remembered.concurso,
        data: remembered.data,
        dezenas: remembered.dezenas,
        acumulado: false,
        valorEstimadoProximo: null,
        proximoConcurso: remembered.concurso + 1,
        fonte: 'Resultado oficial Caixa (espelho tempo real)',
      },
    };
  }

  return { ok: false, notFound: sawNotFound };
}

async function fetchBaseLotofacilHistoryArray(): Promise<CompactHistoryDraw[] | null> {
  try {
    const res = await fetch(ALLOWED_LOTOFACIL_HISTORY_URL, {
      method: 'GET',
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('json')) return null;

    const rawList: unknown = await res.json();
    if (!Array.isArray(rawList)) return null;

    const seen = new Set<number>();
    const parsed: CompactHistoryDraw[] = [];

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawNum = obj.concurso ?? obj.numero;
      const concurso =
        typeof rawNum === 'number'
          ? rawNum
          : typeof rawNum === 'string' && /^\d{1,5}$/.test(rawNum)
            ? Number.parseInt(rawNum, 10)
            : NaN;
      if (!Number.isInteger(concurso) || concurso < 1 || concurso > 99999) continue;
      if (seen.has(concurso)) continue;

      const dezenas =
        extractValidLotofacilDezenas(obj.dezenas) ??
        extractValidLotofacilDezenas(obj.listaDezenas);
      if (!dezenas) continue;

      const rawDate = obj.data ?? obj.dataApuracao ?? '';
      const data = typeof rawDate === 'string' ? rawDate.slice(0, 24).trim() : '';

      seen.add(concurso);
      parsed.push({ concurso, data, dezenas });
    }

    return parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

async function fetchFullLotofacilHistory(forceRefresh = false): Promise<
  | {
      ok: true;
      draws: CompactHistoryDraw[];
      fonte: string;
      fetchedAt: string;
    }
  | {
      ok: false;
    }
> {
  if (
    !forceRefresh &&
    lotofacilHistoryCache &&
    lotofacilHistoryCache.expiresAt > Date.now()
  ) {
    return {
      ok: true,
      draws: lotofacilHistoryCache.draws,
      fonte: lotofacilHistoryCache.fonte,
      fetchedAt: lotofacilHistoryCache.fetchedAt,
    };
  }

  const [baseDraws, latestRes] = await Promise.all([
    fetchBaseLotofacilHistoryArray(),
    fetchLotofacilDraw(null, forceRefresh),
  ]);

  const byConcurso = new Map<number, CompactHistoryDraw>();
  const sourceBase = baseDraws ?? lotofacilHistoryCache?.draws ?? [];
  for (const d of sourceBase) {
    byConcurso.set(d.concurso, d);
  }

  const maxFromMirror = baseDraws
    ? baseDraws.reduce((mx, d) => (d.concurso > mx ? d.concurso : mx), 0)
    : 0;

  discoveredLotofacilDraws.forEach((d, num) => {
    if (!byConcurso.has(num)) {
      byConcurso.set(num, d);
    }
  });

  let supplementedRealtime = false;
  if (latestRes.ok) {
    const latest = latestRes.data;
    if (!byConcurso.has(latest.concurso)) {
      byConcurso.set(latest.concurso, {
        concurso: latest.concurso,
        data: latest.data,
        dezenas: latest.dezenas,
      });
      supplementedRealtime = true;
    }

    if (maxFromMirror > 0 && latest.concurso - maxFromMirror > 1) {
      const gapStart = Math.max(maxFromMirror + 1, latest.concurso - 5);
      const missingNumbers: number[] = [];
      for (let c = gapStart; c < latest.concurso; c++) {
        if (!byConcurso.has(c)) missingNumbers.push(c);
      }
      if (missingNumbers.length > 0) {
        const gapResults = await Promise.all(
          missingNumbers.map((c) => fetchLotofacilDraw(c, true))
        );
        for (const r of gapResults) {
          if (r.ok) {
            byConcurso.set(r.data.concurso, {
              concurso: r.data.concurso,
              data: r.data.data,
              dezenas: r.data.dezenas,
            });
            supplementedRealtime = true;
          }
        }
      }
    }
  }

  if (byConcurso.size === 0) {
    return { ok: false };
  }

  const merged = Array.from(byConcurso.values()).sort((a, b) => b.concurso - a.concurso);
  const fetchedAt = new Date().toISOString();
  const fonte = supplementedRealtime
    ? 'Histórico oficial Lotofácil (Caixa + espelho tempo real)'
    : 'Histórico oficial Lotofácil (Caixa)';

  lotofacilHistoryCache = {
    draws: merged,
    fonte,
    fetchedAt,
    expiresAt: Date.now() + HISTORY_CACHE_TTL_MS,
  };

  return { ok: true, draws: merged, fonte, fetchedAt };
}

async function fetchLatestMegasenaFromSorteOnline(): Promise<NormalizedDraw | null> {
  try {
    const res = await fetch(ALLOWED_MEGASENA_SORTEONLINE_LATEST_URL, {
      method: 'GET',
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;

    const html = await res.text();
    const marker = '<script id="__NEXT_DATA__" type="application/json">';
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) return null;
    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf('</script>', jsonStart);
    if (endIdx === -1 || endIdx - jsonStart > 2_000_000) return null;

    const parsed = JSON.parse(html.slice(jsonStart, endIdx)) as {
      props?: {
        pageProps?: {
          result?: {
            data?: {
              contestNumber?: unknown;
              drawDateTime?: unknown;
              dozens?: unknown;
              awardRanges?: Array<{ range?: unknown; winners?: unknown }>;
            };
          };
          contests?:
            | Array<Record<string, unknown>>
            | { data?: Array<Record<string, unknown>> };
        };
      };
    };

    const pageProps = parsed?.props?.pageProps;
    const rd = pageProps?.result?.data;
    if (!rd) return null;

    const concurso =
      typeof rd.contestNumber === 'number'
        ? rd.contestNumber
        : typeof rd.contestNumber === 'string' && /^\d{1,5}$/.test(rd.contestNumber)
          ? Number.parseInt(rd.contestNumber, 10)
          : NaN;
    if (!Number.isInteger(concurso) || concurso < 1 || concurso > 99999) return null;

    const dezenas = extractValidMegasenaDezenas(rd.dozens);
    if (!dezenas) return null;

    const data = formatUtcTimestampToBrtDate(rd.drawDateTime);

    const topTier = Array.isArray(rd.awardRanges)
      ? rd.awardRanges.find(
          (r) => typeof r?.range === 'string' && (r.range.includes('6') || r.range.toLowerCase().includes('sena'))
        )
      : undefined;
    let acumulado =
      topTier && typeof topTier.winners === 'number' ? topTier.winners === 0 : false;

    const contestList = Array.isArray(pageProps?.contests)
      ? pageProps.contests
      : Array.isArray(pageProps?.contests?.data)
        ? pageProps.contests.data
        : [];
    const megaCard = contestList.find(
      (c) => c?.lotterySlug === 'mega-sena' || c?.lotterySlug === 'megasena'
    );

    let valorEstimadoProximo: number | null = null;
    let proximoConcurso: number | null = concurso + 1;
    if (megaCard) {
      if (
        typeof megaCard.prizeValue === 'number' &&
        Number.isFinite(megaCard.prizeValue) &&
        megaCard.prizeValue >= 0
      ) {
        valorEstimadoProximo = megaCard.prizeValue;
      }
      if (
        typeof megaCard.contestNumber === 'number' &&
        Number.isInteger(megaCard.contestNumber) &&
        megaCard.contestNumber > concurso
      ) {
        proximoConcurso = megaCard.contestNumber;
      }
      if (typeof megaCard.hasAccumulated === 'boolean' && !topTier) {
        acumulado = megaCard.hasAccumulated;
      }
    }

    const normalized: NormalizedDraw = {
      concurso,
      data,
      dezenas,
      acumulado,
      valorEstimadoProximo,
      proximoConcurso,
      fonte: 'Resultado oficial Caixa (espelho tempo real)',
    };
    rememberDiscoveredDraw(normalized, discoveredMegasenaDraws);
    return normalized;
  } catch {
    return null;
  }
}

async function fetchMegasenaDraw(
  concurso: number | null,
  forceRefresh = false
): Promise<
  | {
      ok: true;
      data: NormalizedDraw;
    }
  | {
      ok: false;
      notFound: boolean;
    }
> {
  const cacheKey = concurso === null ? 'latest' : String(concurso);
  if (!forceRefresh) {
    const cached = megasenaResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ok: true, data: cached.data };
    }
  }

  if (concurso === null) {
    const [upstreamResults, realtimeLatest] = await Promise.all([
      Promise.all(
        ALLOWED_MEGASENA_UPSTREAMS.map((u) =>
          fetchJsonUpstream(u, null, extractValidMegasenaDezenas, discoveredMegasenaDraws)
        )
      ),
      fetchLatestMegasenaFromSorteOnline(),
    ]);

    const candidates: NormalizedDraw[] = [];
    for (const r of upstreamResults) {
      if (r.data) candidates.push(r.data);
    }
    if (realtimeLatest) candidates.push(realtimeLatest);

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.concurso - a.concurso);
      const best = candidates[0];
      cacheNormalizedDraw('latest', best, LATEST_CACHE_TTL_MS, megasenaResponseCache);
      cacheNormalizedDraw(
        String(best.concurso),
        best,
        SINGLE_DRAW_CACHE_TTL_MS,
        megasenaResponseCache
      );
      return { ok: true, data: best };
    }

    const stale = megasenaResponseCache.get('latest');
    if (stale) return { ok: true, data: stale.data };
    return { ok: false, notFound: false };
  }

  let sawNotFound = false;
  for (const upstream of ALLOWED_MEGASENA_UPSTREAMS) {
    const res = await fetchJsonUpstream(
      upstream,
      concurso,
      extractValidMegasenaDezenas,
      discoveredMegasenaDraws
    );
    if (res.notFound) sawNotFound = true;
    if (res.data) {
      cacheNormalizedDraw(cacheKey, res.data, SINGLE_DRAW_CACHE_TTL_MS, megasenaResponseCache);
      return { ok: true, data: res.data };
    }
  }

  const realtimeLatest = await fetchLatestMegasenaFromSorteOnline();
  if (realtimeLatest && realtimeLatest.concurso === concurso) {
    cacheNormalizedDraw(cacheKey, realtimeLatest, SINGLE_DRAW_CACHE_TTL_MS, megasenaResponseCache);
    return { ok: true, data: realtimeLatest };
  }

  const remembered = discoveredMegasenaDraws.get(concurso);
  if (remembered) {
    return {
      ok: true,
      data: {
        concurso: remembered.concurso,
        data: remembered.data,
        dezenas: remembered.dezenas,
        acumulado: false,
        valorEstimadoProximo: null,
        proximoConcurso: remembered.concurso + 1,
        fonte: 'Resultado oficial Caixa (espelho tempo real)',
      },
    };
  }

  return { ok: false, notFound: sawNotFound };
}

async function fetchBaseMegasenaHistoryArray(): Promise<CompactHistoryDraw[] | null> {
  try {
    const res = await fetch(ALLOWED_MEGASENA_HISTORY_URL, {
      method: 'GET',
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('json')) return null;

    const rawList: unknown = await res.json();
    if (!Array.isArray(rawList)) return null;

    const seen = new Set<number>();
    const parsed: CompactHistoryDraw[] = [];

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawNum = obj.concurso ?? obj.numero;
      const concurso =
        typeof rawNum === 'number'
          ? rawNum
          : typeof rawNum === 'string' && /^\d{1,5}$/.test(rawNum)
            ? Number.parseInt(rawNum, 10)
            : NaN;
      if (!Number.isInteger(concurso) || concurso < 1 || concurso > 99999) continue;
      if (seen.has(concurso)) continue;

      const dezenas =
        extractValidMegasenaDezenas(obj.dezenas) ??
        extractValidMegasenaDezenas(obj.listaDezenas);
      if (!dezenas) continue;

      const rawDate = obj.data ?? obj.dataApuracao ?? '';
      const data = typeof rawDate === 'string' ? rawDate.slice(0, 24).trim() : '';

      seen.add(concurso);
      parsed.push({ concurso, data, dezenas });
    }

    return parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

async function fetchFullMegasenaHistory(forceRefresh = false): Promise<
  | {
      ok: true;
      draws: CompactHistoryDraw[];
      fonte: string;
      fetchedAt: string;
    }
  | {
      ok: false;
    }
> {
  if (
    !forceRefresh &&
    megasenaHistoryCache &&
    megasenaHistoryCache.expiresAt > Date.now()
  ) {
    return {
      ok: true,
      draws: megasenaHistoryCache.draws,
      fonte: megasenaHistoryCache.fonte,
      fetchedAt: megasenaHistoryCache.fetchedAt,
    };
  }

  const [baseDraws, latestRes] = await Promise.all([
    fetchBaseMegasenaHistoryArray(),
    fetchMegasenaDraw(null, forceRefresh),
  ]);

  const byConcurso = new Map<number, CompactHistoryDraw>();
  const sourceBase = baseDraws ?? megasenaHistoryCache?.draws ?? [];
  for (const d of sourceBase) {
    byConcurso.set(d.concurso, d);
  }

  const maxFromMirror = baseDraws
    ? baseDraws.reduce((mx, d) => (d.concurso > mx ? d.concurso : mx), 0)
    : 0;

  discoveredMegasenaDraws.forEach((d, num) => {
    if (!byConcurso.has(num)) {
      byConcurso.set(num, d);
    }
  });

  let supplementedRealtime = false;
  if (latestRes.ok) {
    const latest = latestRes.data;
    if (!byConcurso.has(latest.concurso)) {
      byConcurso.set(latest.concurso, {
        concurso: latest.concurso,
        data: latest.data,
        dezenas: latest.dezenas,
      });
      supplementedRealtime = true;
    }

    if (maxFromMirror > 0 && latest.concurso - maxFromMirror > 1) {
      const gapStart = Math.max(maxFromMirror + 1, latest.concurso - 5);
      const missingNumbers: number[] = [];
      for (let c = gapStart; c < latest.concurso; c++) {
        if (!byConcurso.has(c)) missingNumbers.push(c);
      }
      if (missingNumbers.length > 0) {
        const gapResults = await Promise.all(
          missingNumbers.map((c) => fetchMegasenaDraw(c, true))
        );
        for (const r of gapResults) {
          if (r.ok) {
            byConcurso.set(r.data.concurso, {
              concurso: r.data.concurso,
              data: r.data.data,
              dezenas: r.data.dezenas,
            });
            supplementedRealtime = true;
          }
        }
      }
    }
  }

  if (byConcurso.size === 0) {
    return { ok: false };
  }

  const merged = Array.from(byConcurso.values()).sort((a, b) => b.concurso - a.concurso);
  const fetchedAt = new Date().toISOString();
  const fonte = supplementedRealtime
    ? 'Histórico oficial Mega-Sena (Caixa + espelho tempo real)'
    : 'Histórico oficial Mega-Sena (Caixa)';

  megasenaHistoryCache = {
    draws: merged,
    fonte,
    fetchedAt,
    expiresAt: Date.now() + HISTORY_CACHE_TTL_MS,
  };

  return { ok: true, draws: merged, fonte, fetchedAt };
}

function isRefreshRequested(req: Request): boolean {
  const raw = req.query.refresh;
  if (typeof raw !== 'string') return false;
  const v = raw.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/lotomania/resultado', async (req: Request, res: Response) => {
    const rawParam = req.query.concurso;
    const forceRefresh = isRefreshRequested(req);
    let concurso: number | null = null;

    if (rawParam !== undefined && rawParam !== '') {
      if (typeof rawParam !== 'string' || !/^\d{1,5}$/.test(rawParam.trim())) {
        res.status(400).json({
          error: 'Número de concurso inválido. Informe apenas dígitos (ex.: 3008).',
        });
        return;
      }
      const parsed = Number.parseInt(rawParam.trim(), 10);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 99999) {
        res.status(400).json({
          error: 'Número de concurso fora do intervalo permitido (1 a 99999).',
        });
        return;
      }
      concurso = parsed;
    }

    const result = await fetchLotomaniaDraw(concurso, forceRefresh);
    if (!result.ok) {
      if (result.notFound && concurso !== null) {
        res.status(404).json({
          error: `Concurso ${concurso} não encontrado na base oficial.`,
        });
        return;
      }
      res.status(503).json({
        error:
          'Não foi possível consultar o resultado oficial agora. Verifique sua conexão ou cole as 20 dezenas manualmente.',
      });
      return;
    }

    if (forceRefresh || concurso === null) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=300');
    }
    res.json(result.data);
  });

  app.get('/api/lotomania/historico', async (req: Request, res: Response) => {
    const rawLimit = req.query.limit;
    const forceRefresh = isRefreshRequested(req);
    let limit: number | 'all' = 100;

    if (rawLimit !== undefined && rawLimit !== '') {
      if (typeof rawLimit !== 'string') {
        res.status(400).json({ error: 'Parâmetro limit inválido.' });
        return;
      }
      const trimmed = rawLimit.trim().toLowerCase();
      if (trimmed === 'all' || trimmed === 'todos') {
        limit = 'all';
      } else if (/^\d{1,4}$/.test(trimmed)) {
        const parsed = Number.parseInt(trimmed, 10);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5000) {
          res.status(400).json({ error: 'Informe um limite entre 1 e 5000 ou "all".' });
          return;
        }
        limit = parsed;
      } else {
        res.status(400).json({ error: 'Parâmetro limit inválido.' });
        return;
      }
    }

    const result = await fetchFullHistory(forceRefresh);
    if (!result.ok) {
      res.status(503).json({
        error:
          'Não foi possível carregar o histórico oficial de concursos agora. Tente novamente em instantes.',
      });
      return;
    }

    const slice = limit === 'all' ? result.draws : result.draws.slice(0, limit);
    if (forceRefresh) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=60');
    }
    res.json({
      totalDisponivel: result.draws.length,
      retornados: slice.length,
      primeiroConcurso: result.draws[result.draws.length - 1]?.concurso ?? null,
      primeiroData: result.draws[result.draws.length - 1]?.data ?? '',
      ultimoConcurso: result.draws[0]?.concurso ?? null,
      ultimoData: result.draws[0]?.data ?? '',
      fonte: result.fonte,
      atualizadoEm: result.fetchedAt,
      concursos: slice,
    });
  });

  app.get('/api/lotofacil/resultado', async (req: Request, res: Response) => {
    const rawParam = req.query.concurso;
    const forceRefresh = isRefreshRequested(req);
    let concurso: number | null = null;

    if (rawParam !== undefined && rawParam !== '') {
      if (typeof rawParam !== 'string' || !/^\d{1,5}$/.test(rawParam.trim())) {
        res.status(400).json({
          error: 'Número de concurso inválido. Informe apenas dígitos (ex.: 3250).',
        });
        return;
      }
      const parsed = Number.parseInt(rawParam.trim(), 10);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 99999) {
        res.status(400).json({
          error: 'Número de concurso fora do intervalo permitido (1 a 99999).',
        });
        return;
      }
      concurso = parsed;
    }

    const result = await fetchLotofacilDraw(concurso, forceRefresh);
    if (!result.ok) {
      if (result.notFound && concurso !== null) {
        res.status(404).json({
          error: `Concurso ${concurso} da Lotofácil não encontrado na base oficial.`,
        });
        return;
      }
      res.status(503).json({
        error:
          'Não foi possível consultar o resultado oficial da Lotofácil agora. Tente novamente ou informe as 15 dezenas manualmente.',
      });
      return;
    }

    if (forceRefresh || concurso === null) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=300');
    }
    res.json(result.data);
  });

  app.get('/api/lotofacil/historico', async (req: Request, res: Response) => {
    const rawLimit = req.query.limit;
    const forceRefresh = isRefreshRequested(req);
    let limit: number | 'all' = 100;

    if (rawLimit !== undefined && rawLimit !== '') {
      if (typeof rawLimit !== 'string') {
        res.status(400).json({ error: 'Parâmetro limit inválido.' });
        return;
      }
      const trimmed = rawLimit.trim().toLowerCase();
      if (trimmed === 'all' || trimmed === 'todos') {
        limit = 'all';
      } else if (/^\d{1,4}$/.test(trimmed)) {
        const parsed = Number.parseInt(trimmed, 10);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5000) {
          res.status(400).json({ error: 'Informe um limite entre 1 e 5000 ou "all".' });
          return;
        }
        limit = parsed;
      } else {
        res.status(400).json({ error: 'Parâmetro limit inválido.' });
        return;
      }
    }

    const result = await fetchFullLotofacilHistory(forceRefresh);
    if (!result.ok) {
      res.status(503).json({
        error:
          'Não foi possível carregar o histórico oficial da Lotofácil agora. Tente novamente em instantes.',
      });
      return;
    }

    const slice = limit === 'all' ? result.draws : result.draws.slice(0, limit);
    if (forceRefresh) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=60');
    }
    res.json({
      totalDisponivel: result.draws.length,
      retornados: slice.length,
      primeiroConcurso: result.draws[result.draws.length - 1]?.concurso ?? null,
      primeiroData: result.draws[result.draws.length - 1]?.data ?? '',
      ultimoConcurso: result.draws[0]?.concurso ?? null,
      ultimoData: result.draws[0]?.data ?? '',
      fonte: result.fonte,
      atualizadoEm: result.fetchedAt,
      concursos: slice,
    });
  });

  app.get('/api/megasena/resultado', async (req: Request, res: Response) => {
    const rawParam = req.query.concurso;
    const forceRefresh = isRefreshRequested(req);
    let concurso: number | null = null;

    if (rawParam !== undefined && rawParam !== '') {
      if (typeof rawParam !== 'string' || !/^\d{1,5}$/.test(rawParam.trim())) {
        res.status(400).json({
          error: 'Número de concurso inválido. Informe apenas dígitos (ex.: 2800).',
        });
        return;
      }
      const parsed = Number.parseInt(rawParam.trim(), 10);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 99999) {
        res.status(400).json({
          error: 'Número de concurso fora do intervalo permitido (1 a 99999).',
        });
        return;
      }
      concurso = parsed;
    }

    const result = await fetchMegasenaDraw(concurso, forceRefresh);
    if (!result.ok) {
      if (result.notFound && concurso !== null) {
        res.status(404).json({
          error: `Concurso ${concurso} da Mega-Sena não encontrado na base oficial.`,
        });
        return;
      }
      res.status(503).json({
        error:
          'Não foi possível consultar o resultado oficial da Mega-Sena agora. Tente novamente ou informe as 6 dezenas manualmente.',
      });
      return;
    }

    if (forceRefresh || concurso === null) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=300');
    }
    res.json(result.data);
  });

  app.get('/api/megasena/historico', async (req: Request, res: Response) => {
    const rawLimit = req.query.limit;
    const forceRefresh = isRefreshRequested(req);
    let limit: number | 'all' = 100;

    if (rawLimit !== undefined && rawLimit !== '') {
      if (typeof rawLimit !== 'string') {
        res.status(400).json({ error: 'Parâmetro limit inválido.' });
        return;
      }
      const trimmed = rawLimit.trim().toLowerCase();
      if (trimmed === 'all' || trimmed === 'todos') {
        limit = 'all';
      } else if (/^\d{1,4}$/.test(trimmed)) {
        const parsed = Number.parseInt(trimmed, 10);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5000) {
          res.status(400).json({ error: 'Informe um limite entre 1 e 5000 ou "all".' });
          return;
        }
        limit = parsed;
      } else {
        res.status(400).json({ error: 'Parâmetro limit inválido.' });
        return;
      }
    }

    const result = await fetchFullMegasenaHistory(forceRefresh);
    if (!result.ok) {
      res.status(503).json({
        error:
          'Não foi possível carregar o histórico oficial da Mega-Sena agora. Tente novamente em instantes.',
      });
      return;
    }

    const slice = limit === 'all' ? result.draws : result.draws.slice(0, limit);
    if (forceRefresh) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=60');
    }
    res.json({
      totalDisponivel: result.draws.length,
      retornados: slice.length,
      primeiroConcurso: result.draws[result.draws.length - 1]?.concurso ?? null,
      primeiroData: result.draws[result.draws.length - 1]?.data ?? '',
      ultimoConcurso: result.draws[0]?.concurso ?? null,
      ultimoData: result.draws[0]?.data ?? '',
      fonte: result.fonte,
      atualizadoEm: result.fetchedAt,
      concursos: slice,
    });
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: { server: httpServer },
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Sistema Lotomania rodando na porta ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Erro ao iniciar servidor:', err);
  process.exit(1);
});
