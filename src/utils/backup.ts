import type {
  BolaoParticipant,
  BolaoRecord,
  DrawRecord,
  SavedGame,
  SavedGameOrigin,
} from '../types/lotomania';
import { BET_SIZE, DRAW_SIZE, TOTAL_NUMBERS, formatGameList, formatNum } from './lotomania';

export const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 2 * 1024 * 1024; // 2 MB guard
const MAX_IMPORT_GAMES = 500;
const MAX_IMPORT_DRAWS = 200;
const MAX_IMPORT_BOLOES = 200;

const VALID_ORIGINS = new Set<SavedGameOrigin>([
  'principal',
  'espelho',
  'fechamento',
  'manual',
]);

export interface LotomaniaBackupPayload {
  app: 'sistema-lotomania';
  version: number;
  exportedAt: string;
  betPrice: number;
  fixed: number[];
  excluded: number[];
  savedGames: SavedGame[];
  drawHistory: DrawRecord[];
  boloes: BolaoRecord[];
}

export interface ParsedTextGame {
  titulo: string;
  nums: number[];
  origem: SavedGameOrigin;
}

function sanitizeText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function sanitizeUniqueNumbers(arr: unknown, exactLen?: number, maxLen = 100): number[] | null {
  if (!Array.isArray(arr) || arr.length > maxLen) return null;
  const set = new Set<number>();
  for (const item of arr) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 99) {
      return null;
    }
    set.add(item);
  }
  if (exactLen !== undefined && set.size !== exactLen) return null;
  return Array.from(set).sort((a, b) => a - b);
}

export function buildBackupJSON(params: {
  betPrice: number;
  fixed: Set<number>;
  excluded: Set<number>;
  savedGames: SavedGame[];
  drawHistory: DrawRecord[];
  boloes: BolaoRecord[];
}): string {
  const payload: LotomaniaBackupPayload = {
    app: 'sistema-lotomania',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    betPrice: params.betPrice,
    fixed: Array.from(params.fixed).sort((a, b) => a - b),
    excluded: Array.from(params.excluded).sort((a, b) => a - b),
    savedGames: params.savedGames,
    drawHistory: params.drawHistory,
    boloes: params.boloes,
  };
  return JSON.stringify(payload, null, 2);
}

export function downloadFile(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Neutralizes spreadsheet formula prefixes (=, +, -, @, tab, CR) so exported CSV
 * files are safe when opened in Excel or Google Sheets.
 */
function csvCell(value: string | number): string {
  const raw = String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildGamesCSV(games: SavedGame[]): string {
  const headers = ['Titulo', 'Origem', 'Nota', 'CriadoEm', 'Dezenas'];
  const rows = [headers.map(csvCell).join(';')];
  for (const g of games) {
    rows.push(
      [
        csvCell(g.titulo),
        csvCell(g.origem),
        csvCell(g.nota ?? ''),
        csvCell(g.createdAt),
        csvCell(formatGameList(g.nums)),
      ].join(';')
    );
  }
  return `\uFEFF${rows.join('\n')}`;
}

export function parseBackupJSON(
  raw: string
): { ok: true; data: LotomaniaBackupPayload } | { ok: false; error: string } {
  if (raw.length > MAX_BACKUP_BYTES) {
    return { ok: false, error: 'Arquivo muito grande (limite de 2 MB).' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Arquivo JSON inválido ou corrompido.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Formato de backup não reconhecido.' };
  }

  const obj = parsed as Record<string, unknown>;
  const nowIso = new Date().toISOString();

  const savedGames: SavedGame[] = [];
  if (Array.isArray(obj.savedGames)) {
    for (const item of obj.savedGames.slice(0, MAX_IMPORT_GAMES)) {
      if (!item || typeof item !== 'object') continue;
      const g = item as Record<string, unknown>;
      const nums = sanitizeUniqueNumbers(g.nums, undefined, TOTAL_NUMBERS);
      if (!nums || nums.length === 0) continue;
      const titulo = sanitizeText(g.titulo, 120, `Jogo importado #${savedGames.length + 1}`);
      const origemRaw = typeof g.origem === 'string' ? (g.origem as SavedGameOrigin) : 'manual';
      const origem: SavedGameOrigin = VALID_ORIGINS.has(origemRaw) ? origemRaw : 'manual';
      const nota = sanitizeText(g.nota, 200);
      const createdAt = sanitizeText(g.createdAt, 40, nowIso);
      savedGames.push({
        id: sanitizeText(g.id, 64, `imp-${Date.now()}-${savedGames.length}`),
        titulo,
        origem,
        nums,
        ...(nota ? { nota } : {}),
        createdAt,
      });
    }
  }

  const drawHistory: DrawRecord[] = [];
  if (Array.isArray(obj.drawHistory)) {
    for (const item of obj.drawHistory.slice(0, MAX_IMPORT_DRAWS)) {
      if (!item || typeof item !== 'object') continue;
      const d = item as Record<string, unknown>;
      const dezenas = sanitizeUniqueNumbers(d.dezenas, DRAW_SIZE, DRAW_SIZE);
      if (!dezenas) continue;
      const concurso =
        typeof d.concurso === 'number' &&
        Number.isInteger(d.concurso) &&
        d.concurso >= 1 &&
        d.concurso <= 99999
          ? d.concurso
          : null;
      drawHistory.push({
        id: sanitizeText(d.id, 64, `draw-${Date.now()}-${drawHistory.length}`),
        concurso,
        label: sanitizeText(
          d.label,
          80,
          concurso !== null ? `Concurso ${concurso}` : 'Sorteio importado'
        ),
        data: sanitizeText(d.data, 32),
        dezenas,
        origem: d.origem === 'oficial' || d.origem === 'simulado' ? d.origem : 'manual',
        fonte: sanitizeText(d.fonte, 80) || undefined,
        savedAt: sanitizeText(d.savedAt, 40, nowIso),
      });
    }
  }

  const boloes: BolaoRecord[] = [];
  if (Array.isArray(obj.boloes)) {
    for (const item of obj.boloes.slice(0, MAX_IMPORT_BOLOES)) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Record<string, unknown>;
      const titulo = sanitizeText(b.titulo, 120);
      if (!titulo) continue;
      const jogosCount =
        typeof b.jogosCount === 'number' && Number.isInteger(b.jogosCount) && b.jogosCount >= 1
          ? Math.min(500, b.jogosCount)
          : 1;
      const valorAposta =
        typeof b.valorAposta === 'number' && Number.isFinite(b.valorAposta) && b.valorAposta > 0
          ? Math.min(1000, b.valorAposta)
          : 3;
      const premioRecebido =
        typeof b.premioRecebido === 'number' &&
        Number.isFinite(b.premioRecebido) &&
        b.premioRecebido >= 0
          ? Math.min(1_000_000_000, b.premioRecebido)
          : 0;

      const participantes: BolaoParticipant[] = [];
      if (Array.isArray(b.participantes)) {
        for (const p of b.participantes.slice(0, 200)) {
          if (!p || typeof p !== 'object') continue;
          const po = p as Record<string, unknown>;
          const nome = sanitizeText(po.nome, 80);
          if (!nome) continue;
          const cotas =
            typeof po.cotas === 'number' && Number.isFinite(po.cotas) && po.cotas > 0
              ? Math.min(100, po.cotas)
              : 1;
          participantes.push({
            id: sanitizeText(po.id, 64, `p-${Date.now()}-${participantes.length}`),
            nome,
            cotas,
            pago: Boolean(po.pago),
          });
        }
      }

      boloes.push({
        id: sanitizeText(b.id, 64, `bol-${Date.now()}-${boloes.length}`),
        titulo,
        concurso: sanitizeText(b.concurso, 32),
        data: sanitizeText(b.data, 24),
        jogosCount,
        incluirEspelho: Boolean(b.incluirEspelho),
        valorAposta,
        premioRecebido,
        participantes,
        nota: sanitizeText(b.nota, 200) || undefined,
        createdAt: sanitizeText(b.createdAt, 40, nowIso),
      });
    }
  }

  const fixed = sanitizeUniqueNumbers(obj.fixed, undefined, TOTAL_NUMBERS) ?? [];
  const excludedRaw = sanitizeUniqueNumbers(obj.excluded, undefined, TOTAL_NUMBERS - 1) ?? [];
  const fixedSet = new Set(fixed);
  const excluded = excludedRaw.filter((n) => !fixedSet.has(n));

  const betPrice =
    typeof obj.betPrice === 'number' &&
    Number.isFinite(obj.betPrice) &&
    obj.betPrice > 0 &&
    obj.betPrice <= 1000
      ? obj.betPrice
      : 3;

  if (
    savedGames.length === 0 &&
    drawHistory.length === 0 &&
    boloes.length === 0 &&
    fixed.length === 0 &&
    excluded.length === 0
  ) {
    return {
      ok: false,
      error: 'Nenhum jogo, concurso ou bolão válido foi encontrado neste backup.',
    };
  }

  return {
    ok: true,
    data: {
      app: 'sistema-lotomania',
      version: typeof obj.version === 'number' ? obj.version : BACKUP_VERSION,
      exportedAt: sanitizeText(obj.exportedAt, 40, nowIso),
      betPrice,
      fixed,
      excluded,
      savedGames,
      drawHistory,
      boloes,
    },
  };
}

/**
 * Extracts one or multiple 50-number Lotomania games from WhatsApp messages,
 * exported .txt files, CSV rows, or plain text pasted by the user.
 */
export function parseGamesFromText(raw: string): ParsedTextGame[] {
  const safeRaw = raw.slice(0, 250_000);
  const lines = safeRaw.split(/\r?\n/);

  const detected: ParsedTextGame[] = [];
  const seenSigs = new Set<string>();

  let currentTitle = '';
  let bucket: number[] = [];
  let bucketSet = new Set<number>();

  const flushIfComplete = () => {
    if (bucketSet.size === BET_SIZE) {
      const sorted = Array.from(bucketSet).sort((a, b) => a - b);
      const sig = sorted.join(',');
      if (!seenSigs.has(sig)) {
        seenSigs.add(sig);
        const cleanTitle =
          currentTitle || `Jogo importado #${detected.length + 1}`;
        const isMirror = /espelho|frias|0\s*pts/i.test(cleanTitle);
        const isFech = /fech|grupo/i.test(cleanTitle);
        detected.push({
          titulo: cleanTitle.slice(0, 100),
          nums: sorted,
          origem: isMirror ? 'espelho' : isFech ? 'fechamento' : 'manual',
        });
      }
      bucket = [];
      bucketSet = new Set<number>();
      currentTitle = '';
    }
  };

  for (const rawLine of lines) {
    if (detected.length >= MAX_IMPORT_GAMES) break;
    const line = rawLine.trim();
    if (!line) {
      flushIfComplete();
      continue;
    }

    // Extract standalone 1-2 digit tokens representing 00..99 (ignoring decimals/currency/dates/long numbers)
    const strippedLine = line
      .replace(/R\$\s*[\d.,]+/gi, ' ')
      .replace(/\d{1,2}\/\d{1,2}\/\d{2,4}/g, ' ')
      .replace(/\d{1,2}:\d{2}(:\d{2})?/g, ' ');

    const tokens = strippedLine.match(/(?<![\d.,])\d{1,2}(?![\d.,])/g) ?? [];
    const letterCount = (line.replace(/[*_~`#]/g, '').match(/[a-zA-ZÀ-ÿ]/g) ?? []).length;

    // Heuristic: header line like "*1. Jogo Principal*" or "Jogo 3 (fora: A)"
    const looksLikeHeader =
      (tokens.length <= 4 && letterCount >= 3 && !/^(volantes|valor|custo|divis[aã]o|concurso|exportado|total de jogos)/i.test(line.replace(/[*_]/g, '').trim())) ||
      /^\*?\d+[\.\)\-]\s+[A-Za-zÀ-ÿ]/.test(line);

    if (looksLikeHeader) {
      flushIfComplete();
      if (bucketSet.size > 0 && bucketSet.size < 10) {
        // Drop tiny accidental numeric fragments from previous metadata line
        bucket = [];
        bucketSet = new Set<number>();
      }
      if (bucketSet.size === 0) {
        const cleaned = line
          .replace(/[*_~`]/g, '')
          .replace(/^\d+[\.\)\-]\s*/, '')
          .replace(/:\s*$/, '')
          .trim();
        if (cleaned.length >= 2) {
          currentTitle = cleaned;
        }
      }
      continue;
    }

    // Skip obvious metadata lines from WhatsApp summaries
    if (
      tokens.length < 5 &&
      /^(volantes|valor|custo|divis[aã]o|concurso|exportado|total de jogos|sistema lotomania)/i.test(
        line.replace(/[*_]/g, '').trim()
      )
    ) {
      continue;
    }

    // CSV-like line containing exactly 50 numbers in a single row
    if (tokens.length >= BET_SIZE) {
      const lineSet = new Set<number>();
      for (const tok of tokens) {
        const n = Number.parseInt(tok, 10);
        if (n >= 0 && n <= 99) lineSet.add(n);
        if (lineSet.size === BET_SIZE) break;
      }
      if (lineSet.size === BET_SIZE) {
        bucket = Array.from(lineSet);
        bucketSet = lineSet;
        if (!currentTitle) {
          const maybeCsvTitle = line.split(';')[0]?.replace(/^"|"$/g, '').replace(/^'/, '').trim();
          if (maybeCsvTitle && /[a-zA-ZÀ-ÿ]{2,}/.test(maybeCsvTitle) && maybeCsvTitle.length <= 80) {
            currentTitle = maybeCsvTitle;
          }
        }
        flushIfComplete();
        continue;
      }
    }

    // Accumulate multi-line game blocks (e.g. 5 rows of 10 numbers from .txt export)
    for (const tok of tokens) {
      const n = Number.parseInt(tok, 10);
      if (n >= 0 && n <= 99 && !bucketSet.has(n)) {
        bucketSet.add(n);
        bucket.push(n);
        if (bucketSet.size === BET_SIZE) {
          flushIfComplete();
        }
      }
    }
  }

  flushIfComplete();

  // Keep reference to bucket/formatNum tidy
  void bucket;
  void formatNum;

  return detected;
}
