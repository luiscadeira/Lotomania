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
  duplicatesRemoved?: number;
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

function parseCsvRow(line: string, delimiter: ';' | ',' = ';'): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

function extractNumberTokens(text: string): number[] {
  const cleaned = text
    .replace(/\uFEFF/g, '')
    .replace(/\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)?/g, ' ')
    .replace(/R\$\s*[\d.,]+/gi, ' ')
    .replace(/(?<![\d/])\d{1,2}\/\d{1,2}\/\d{2,4}(?![\d/])/g, ' ')
    .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, ' ')
    .replace(/\d+[.,]\d+\s*%/g, ' ');

  const rawTokens = cleaned.match(/(?<!\d)\d{1,2}(?!\d)/g) ?? [];
  const nums: number[] = [];
  for (const tok of rawTokens) {
    const n = Number.parseInt(tok, 10);
    if (n >= 0 && n <= 99) nums.push(n);
  }
  return nums;
}

function splitInlineLabel(line: string): { label: string | null; body: string } {
  const trimmed = line.trim();

  // 1) Colon prefix: "Jogo 1: 00 02 ...", "#1: 00 02 ...", "1: 00 02 ..."
  const colonMatch = trimmed.match(/^([^:]{1,60}):\s*(.+)$/);
  if (colonMatch) {
    const candidateLabel = colonMatch[1].replace(/[*_~`]/g, '').trim();
    const body = colonMatch[2].trim();
    const hasLetters = /[a-zA-ZÀ-ÿ]{2,}/.test(candidateLabel);
    const isIndexTag = /^#?\d{1,3}$/.test(candidateLabel);
    if ((hasLetters || isIndexTag) && extractNumberTokens(body).length >= 5) {
      const cleanLabel = isIndexTag
        ? `Jogo #${candidateLabel.replace(/^#/, '')}`
        : candidateLabel.replace(/^\d+[\.\)\-]\s*/, '').trim();
      return { label: cleanLabel, body };
    }
  }

  // 2) Named prefix without colon: "Jogo 1 - 00 02 ...", "Aposta #2 | 00 02 ...", "Grupo 3  00 02 ..."
  const namedMatch = trimmed.match(
    /^[*_~`]*(?:jogo|aposta|bilhete|grupo|volante|cartela|combina[cç][aã]o)\s*(?:#?\s*\d{1,3})?[*_~`]*(?:\s*[-–—|)]\s*|\s{1,})(.+)$/i
  );
  if (namedMatch) {
    const body = namedMatch[1].trim();
    if (extractNumberTokens(body).length >= 5) {
      const rawPrefix = trimmed
        .slice(0, trimmed.length - namedMatch[1].length)
        .replace(/[*_~`\-–—|:)]+$/g, '')
        .replace(/^[*_~`]+/, '')
        .trim();
      return { label: rawPrefix || null, body };
    }
  }

  // 3) Hash index prefix: "#1 00 02 ...", "#2 - 00 02 ..."
  const hashMatch = trimmed.match(/^#\s*(\d{1,3})\s*(?:[-–—|.)]\s*|\s+)(.+)$/);
  if (hashMatch && extractNumberTokens(hashMatch[2]).length >= 5) {
    return { label: `Jogo #${hashMatch[1]}`, body: hashMatch[2].trim() };
  }

  // 4) Parenthesis index prefix: "1) 00 02 ...", "02) 00 01 ..."
  const parenMatch = trimmed.match(/^(\d{1,3})\)\s*(.+)$/);
  if (parenMatch && extractNumberTokens(parenMatch[2]).length >= 5) {
    return { label: `Jogo #${Number.parseInt(parenMatch[1], 10)}`, body: parenMatch[2].trim() };
  }

  // 5) Dot-space index prefix: "1. 00 02 ..." (skip dot-delimited lists like "01. 02. 03.")
  const dotMatch = trimmed.match(/^(\d{1,3})\.\s+(.+)$/);
  if (
    dotMatch &&
    !/\d\.\s*\d/.test(dotMatch[2]) &&
    extractNumberTokens(dotMatch[2]).length >= 5
  ) {
    return { label: `Jogo #${Number.parseInt(dotMatch[1], 10)}`, body: dotMatch[2].trim() };
  }

  // 6) Dash index prefix: "1 - 00 02 ..." (skip dash-delimited lists like "01 - 02 - 03")
  const dashMatch = trimmed.match(/^(\d{1,3})\s*[-–—|]\s+(.+)$/);
  if (
    dashMatch &&
    !/\d\s*[-–—|]\s*\d/.test(dashMatch[2]) &&
    extractNumberTokens(dashMatch[2]).length >= 5
  ) {
    return { label: `Jogo #${Number.parseInt(dashMatch[1], 10)}`, body: dashMatch[2].trim() };
  }

  return { label: null, body: line };
}

function inferOriginFromTitle(title: string, explicit?: string): SavedGameOrigin {
  if (explicit && VALID_ORIGINS.has(explicit as SavedGameOrigin)) {
    return explicit as SavedGameOrigin;
  }
  if (/espelho|complemento|frias|0\s*pts/i.test(title)) return 'espelho';
  if (/fech|grupo/i.test(title)) return 'fechamento';
  return 'manual';
}

const MIN_TEXT_GAME_NUMBERS = 5;

/**
 * Extracts one or multiple Lotomania games (from 5 up to 100 unique numbers each,
 * or 1–100 from structured CSV exports) from WhatsApp messages, exported .txt files,
 * CSV rows, comma-separated lists, or plain text pasted by the user.
 */
export function parseGamesFromText(raw: string): ParsedTextGame[] {
  const safeRaw = raw.replace(/^\uFEFF/, '').slice(0, 250_000);
  const lines = safeRaw.split(/\r?\n/);

  const detected: ParsedTextGame[] = [];
  const seenSigs = new Set<string>();

  let currentTitle = '';
  let currentExplicitOrigin: string | undefined;
  let bucketOrder: number[] = [];
  let bucketSet = new Set<number>();
  let bucketWasAscending = true;
  let bucketDuplicates = 0;

  const pushGame = (
    numsSet: Set<number>,
    title: string,
    explicitOrigin?: string,
    duplicatesRemoved = 0
  ) => {
    if (numsSet.size === 0 || numsSet.size > TOTAL_NUMBERS) return;
    if (detected.length >= MAX_IMPORT_GAMES) return;
    const sorted = Array.from(numsSet).sort((a, b) => a - b);
    const sig = sorted.join(',');
    if (seenSigs.has(sig)) return;
    seenSigs.add(sig);
    const cleanTitle = title.trim() || `Jogo importado #${detected.length + 1}`;
    detected.push({
      titulo: cleanTitle.slice(0, 100),
      nums: sorted,
      origem: inferOriginFromTitle(cleanTitle, explicitOrigin),
      ...(duplicatesRemoved > 0 ? { duplicatesRemoved } : {}),
    });
  };

  const resetBucket = (clearTitle = true) => {
    bucketOrder = [];
    bucketSet = new Set<number>();
    bucketWasAscending = true;
    bucketDuplicates = 0;
    if (clearTitle) {
      currentTitle = '';
      currentExplicitOrigin = undefined;
    }
  };

  const flushBucket = (minSize = MIN_TEXT_GAME_NUMBERS) => {
    if (bucketSet.size >= minSize) {
      pushGame(bucketSet, currentTitle, currentExplicitOrigin, bucketDuplicates);
      resetBucket(true);
    } else if (bucketSet.size > 0) {
      resetBucket(false);
    }
  };

  for (const rawLine of lines) {
    if (detected.length >= MAX_IMPORT_GAMES) break;
    const line = rawLine.trim();
    if (!line) {
      flushBucket();
      continue;
    }

    // Skip CSV header exported by buildGamesCSV
    const normalizedHeader = line.replace(/"/g, '').trim().toLowerCase();
    if (normalizedHeader === 'titulo;origem;nota;criadoem;dezenas') {
      flushBucket();
      continue;
    }

    // Structured semicolon CSV row exported by buildGamesCSV (5 columns)
    if (line.includes(';')) {
      const cols = parseCsvRow(line, ';').map((c) => c.replace(/^'/, '').trim());
      if (cols.length >= 5) {
        const csvNums = extractNumberTokens(cols[4]);
        const csvSet = new Set(csvNums);
        if (csvSet.size >= 1 && csvSet.size <= TOTAL_NUMBERS) {
          flushBucket();
          const csvTitle = sanitizeText(cols[0], 100, `Jogo importado #${detected.length + 1}`);
          pushGame(csvSet, csvTitle, cols[1].toLowerCase(), Math.max(0, csvNums.length - csvSet.size));
          continue;
        }
      }
    }

    // Standalone index marker line like "#1", "1.", "2)", "1 -", "Nº 1"
    const cleanMarker = line.replace(/[*_~`]/g, '').trim();
    const loneIndexMatch = cleanMarker.match(/^(?:#\s*(\d{1,3})|n[º°]\s*(\d{1,3})|(\d{1,3})\s*[\.\)\-:–—])$/i);
    if (loneIndexMatch) {
      const idxNum = loneIndexMatch[1] ?? loneIndexMatch[2] ?? loneIndexMatch[3];
      flushBucket();
      currentTitle = `Jogo #${Number.parseInt(idxNum, 10)}`;
      currentExplicitOrigin = undefined;
      continue;
    }

    // Support inline prefix like "Jogo 1: 00 02 ...", "1) 00 02 ...", "1. 00 02 ...", "Jogo 1 - 00 02 ..."
    const { label: inlineLabel, body } = splitInlineLabel(line);
    if (inlineLabel) {
      flushBucket();
      currentTitle = inlineLabel;
      currentExplicitOrigin = undefined;
    }

    const numsOnLine = extractNumberTokens(body);
    const letterCount = (
      body.replace(/[*_~`#]/g, '').match(/[a-zA-ZÀ-ÿ]/g) ?? []
    ).length;

    // Skip obvious metadata lines from WhatsApp / .txt summaries
    if (
      !inlineLabel &&
      numsOnLine.length < MIN_TEXT_GAME_NUMBERS &&
      /^(volantes|valor|custo|divis[aã]o|concurso|exportado|total de jogos|sistema lotomania|cotas|fora:|manual\s*[·|]|principal\s*[·|]|espelho\s*[·|]|fechamento\s*[·|]|importado de texto|salvo em|importado em)/i.test(
        line.replace(/[*_]/g, '').trim()
      )
    ) {
      continue;
    }

    // Header line like "*1. Jogo Principal*" or "Jogo 3 (65 dezenas)"
    const looksLikeHeader =
      !inlineLabel &&
      ((numsOnLine.length <= 4 && letterCount >= 3) ||
        (/^\*?\d+[\.\)\-]\s+[A-Za-zÀ-ÿ]/.test(line) && numsOnLine.length < MIN_TEXT_GAME_NUMBERS));

    if (looksLikeHeader) {
      // Ignore UI button labels accidentally copied from the app (e.g. "Volante", "Copiar")
      if (/^(volante|copiar|editar|excluir|salvar|p\/i|mold\.?)$/i.test(cleanMarker)) {
        continue;
      }
      flushBucket();
      const cleaned = line
        .replace(/[*_~`]/g, '')
        .replace(/^\d+[\.\)\-]\s*/, '')
        .replace(/:\s*$/, '')
        .trim();
      if (cleaned.length >= 2) {
        currentTitle = cleaned;
        currentExplicitOrigin = undefined;
      }
      continue;
    }

    if (numsOnLine.length === 0) continue;

    // Single-line full game (50..100 unique numbers on one row, or semicolon-labeled row)
    const uniqueOnLine = new Set(numsOnLine);
    if (uniqueOnLine.size >= BET_SIZE) {
      flushBucket();
      let rowTitle = currentTitle;
      if (!rowTitle && line.includes(';')) {
        const maybeCsvTitle = line
          .split(';')[0]
          ?.replace(/^"|"$/g, '')
          .replace(/^'/, '')
          .trim();
        if (maybeCsvTitle && /[a-zA-ZÀ-ÿ]{2,}/.test(maybeCsvTitle) && maybeCsvTitle.length <= 80) {
          rowTitle = maybeCsvTitle;
        }
      }
      pushGame(
        uniqueOnLine,
        rowTitle,
        currentExplicitOrigin,
        Math.max(0, numsOnLine.length - uniqueOnLine.size)
      );
      resetBucket(true);
      continue;
    }

    // Detect start of a new consecutive game when there is no blank line or header between games:
    // (1) 3+ numbers on this line already exist in the current bucket (>= 15 nums collected), or
    // (2) bucket has >= 20 numbers in strictly ascending order and this line restarts downward.
    if (bucketSet.size >= 15) {
      let overlap = 0;
      for (const n of uniqueOnLine) {
        if (bucketSet.has(n)) overlap++;
      }
      const lastInBucket = bucketOrder[bucketOrder.length - 1];
      const restartsDownward =
        bucketSet.size >= 20 &&
        bucketWasAscending &&
        numsOnLine.length >= 5 &&
        numsOnLine[0] < lastInBucket;

      if (overlap >= 3 || restartsDownward) {
        flushBucket();
      }
    }

    // Accumulate multi-line game block (e.g. 5–10 rows of 10 numbers, or vertical 1-number-per-line lists)
    for (const n of numsOnLine) {
      if (!bucketSet.has(n)) {
        if (bucketOrder.length > 0 && n < bucketOrder[bucketOrder.length - 1]) {
          bucketWasAscending = false;
        }
        bucketSet.add(n);
        bucketOrder.push(n);
        if (bucketSet.size === TOTAL_NUMBERS) {
          flushBucket();
        }
      } else {
        bucketDuplicates++;
      }
    }
  }

  flushBucket();

  // If no game reached MIN_TEXT_GAME_NUMBERS (e.g. user explicitly pasted 1–4 numbers alone),
  // keep reference tidy; formatNum remains available for other helpers.
  void formatNum;

  return detected;
}
