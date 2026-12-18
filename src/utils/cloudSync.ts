import {
  collection,
  deleteDoc,
  doc,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  BolaoRecord,
  DrawRecord,
  Loto85BacktestSummary,
  Loto85SavedAnalysis,
  LotteryModality,
  SavedGame,
  SavedGameOrigin,
} from '../types/lotomania';
import type { MegaSenaOfficialOrigin, MegaSenaSavedGame } from '../types/megasena';
import type { LotofacilGameOrigin, LotofacilSavedGame } from './lotofacilSalvos';
import type { MegaSenaAltSavedGame } from './megasenaAlternativa';

const VALID_ORIGINS = new Set<SavedGameOrigin>(['principal', 'espelho', 'fechamento', 'manual']);
const VALID_DRAW_ORIGINS = new Set<DrawRecord['origem']>(['oficial', 'manual', 'simulado']);
const VALID_MODALITIES = new Set<LotteryModality>(['lotomania', 'lotofacil', 'megasena']);
const VALID_LOTOFACIL_ORIGINS = new Set<LotofacilGameOrigin>([
  'lotinha',
  'desdobramento',
  'surpresinha',
  'manual',
]);
const VALID_MEGASENA_ORIGINS = new Set<MegaSenaOfficialOrigin>([
  'manual',
  'equilibrado',
  'surpresinha',
  'fechamento',
]);

export function inferBolaoModalidade(
  record: Pick<BolaoRecord, 'modalidade' | 'titulo' | 'nota'>
): LotteryModality {
  if (record.modalidade && VALID_MODALITIES.has(record.modalidade)) {
    return record.modalidade;
  }
  const combined = `${record.titulo} ${record.nota ?? ''}`.toLowerCase();
  if (combined.includes('mega-sena') || combined.includes('mega sena') || combined.includes('megasena')) {
    return 'megasena';
  }
  if (combined.includes('lotofácil') || combined.includes('lotofacil') || combined.includes('lotinha')) {
    return 'lotofacil';
  }
  return 'lotomania';
}

export function sanitizeFirestoreId(rawId: string, fallbackPrefix = 'item'): string {
  if (/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) return rawId;
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const STORAGE_PENDING_DELETE_GAMES_KEY = 'lotomania_pending_delete_games_v1';
const STORAGE_PENDING_CLEAR_GAMES_BEFORE_KEY = 'lotomania_pending_clear_games_before_v1';
const STORAGE_UNSYNCED_LOCAL_GAMES_KEY = 'lotomania_unsynced_local_games_v1';
const STORAGE_KNOWN_CLOUD_GAMES_PREFIX = 'lotomania_known_cloud_games_v1_';
const STORAGE_PENDING_DELETE_LOTO85_KEY = 'lotomania_pending_delete_loto85_v1';

function readIdSetFromStorage(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return new Set();
  }
}

function writeIdSetToStorage(key: string, set: Set<string>, maxItems = 1500): void {
  try {
    const arr = Array.from(set);
    const trimmed = arr.length > maxItems ? arr.slice(arr.length - maxItems) : arr;
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function readPendingDeleteGameIds(): Set<string> {
  return readIdSetFromStorage(STORAGE_PENDING_DELETE_GAMES_KEY);
}

export function addPendingDeleteGameIds(ids: string[]): Set<string> {
  const next = readPendingDeleteGameIds();
  for (const id of ids) {
    if (!id) continue;
    next.add(id);
    next.add(sanitizeFirestoreId(id, 'game'));
  }
  writeIdSetToStorage(STORAGE_PENDING_DELETE_GAMES_KEY, next, 2000);
  return next;
}

export function removePendingDeleteGameIds(ids: string[]): Set<string> {
  const next = readPendingDeleteGameIds();
  if (next.size === 0) return next;
  for (const id of ids) {
    if (!id) continue;
    next.delete(id);
    next.delete(sanitizeFirestoreId(id, 'game'));
  }
  writeIdSetToStorage(STORAGE_PENDING_DELETE_GAMES_KEY, next, 2000);
  return next;
}

export function clearAllPendingDeleteGameIds(): void {
  try {
    localStorage.removeItem(STORAGE_PENDING_DELETE_GAMES_KEY);
  } catch {
    // ignore
  }
}

export function readPendingClearGamesBefore(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_CLEAR_GAMES_BEFORE_KEY);
    return raw && raw.length >= 10 ? raw : null;
  } catch {
    return null;
  }
}

export function setPendingClearGamesBefore(iso: string | null): void {
  try {
    if (iso) {
      localStorage.setItem(STORAGE_PENDING_CLEAR_GAMES_BEFORE_KEY, iso);
    } else {
      localStorage.removeItem(STORAGE_PENDING_CLEAR_GAMES_BEFORE_KEY);
    }
  } catch {
    // ignore
  }
}

export function readUnsyncedLocalGameIds(): Set<string> {
  return readIdSetFromStorage(STORAGE_UNSYNCED_LOCAL_GAMES_KEY);
}

export function addUnsyncedLocalGameIds(ids: string[]): Set<string> {
  const next = readUnsyncedLocalGameIds();
  for (const id of ids) {
    if (!id) continue;
    next.add(id);
  }
  writeIdSetToStorage(STORAGE_UNSYNCED_LOCAL_GAMES_KEY, next, 1500);
  return next;
}

export function removeUnsyncedLocalGameIds(ids: string[]): Set<string> {
  const next = readUnsyncedLocalGameIds();
  if (next.size === 0) return next;
  for (const id of ids) {
    if (!id) continue;
    next.delete(id);
    next.delete(sanitizeFirestoreId(id, 'game'));
  }
  writeIdSetToStorage(STORAGE_UNSYNCED_LOCAL_GAMES_KEY, next, 1500);
  return next;
}

export function readKnownCloudGameIds(uid: string): Set<string> | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_KNOWN_CLOUD_GAMES_PREFIX}${uid}`);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return null;
  }
}

export function addKnownCloudGameIds(uid: string, ids: string[]): void {
  const existing = readKnownCloudGameIds(uid) ?? new Set<string>();
  for (const id of ids) {
    if (!id) continue;
    existing.add(id);
    existing.add(sanitizeFirestoreId(id, 'game'));
  }
  writeIdSetToStorage(`${STORAGE_KNOWN_CLOUD_GAMES_PREFIX}${uid}`, existing, 2000);
}

export function removeKnownCloudGameIds(uid: string, ids: string[]): void {
  const existing = readKnownCloudGameIds(uid);
  if (!existing) return;
  for (const id of ids) {
    if (!id) continue;
    existing.delete(id);
    existing.delete(sanitizeFirestoreId(id, 'game'));
  }
  writeIdSetToStorage(`${STORAGE_KNOWN_CLOUD_GAMES_PREFIX}${uid}`, existing, 2000);
}

export function readPendingDeleteLoto85Ids(): Set<string> {
  return readIdSetFromStorage(STORAGE_PENDING_DELETE_LOTO85_KEY);
}

export function addPendingDeleteLoto85Ids(ids: string[]): Set<string> {
  const next = readPendingDeleteLoto85Ids();
  for (const id of ids) {
    if (!id) continue;
    next.add(id);
    next.add(sanitizeFirestoreId(id, 'l85'));
  }
  writeIdSetToStorage(STORAGE_PENDING_DELETE_LOTO85_KEY, next, 1000);
  return next;
}

export function removePendingDeleteLoto85Ids(ids: string[]): Set<string> {
  const next = readPendingDeleteLoto85Ids();
  if (next.size === 0) return next;
  for (const id of ids) {
    if (!id) continue;
    next.delete(id);
    next.delete(sanitizeFirestoreId(id, 'l85'));
  }
  writeIdSetToStorage(STORAGE_PENDING_DELETE_LOTO85_KEY, next, 1000);
  return next;
}

function sanitizeNums(raw: unknown, maxLen: number, minVal = 0, maxVal = 99): number[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<number>();
  for (const v of raw) {
    if (typeof v === 'number' && Number.isInteger(v) && v >= minVal && v <= maxVal) {
      set.add(v);
    }
  }
  return Array.from(set).sort((a, b) => a - b).slice(0, maxLen);
}

function clampString(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.trim().slice(0, maxLen) || fallback;
}

function toValidIsoDate(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim().length >= 10 && raw.trim().length <= 40) {
    return raw.trim();
  }
  return new Date().toISOString();
}

function toSavedGamePayload(uid: string, game: SavedGame) {
  const id = sanitizeFirestoreId(game.id, 'game');
  const nums = sanitizeNums(game.nums, 100);
  const origem: SavedGameOrigin = VALID_ORIGINS.has(game.origem) ? game.origem : 'manual';
  const titulo = clampString(game.titulo, 120, `Jogo (${nums.length} dezenas)`);
  const createdAt = toValidIsoDate(game.createdAt);
  const nota = typeof game.nota === 'string' && game.nota.trim() ? game.nota.trim().slice(0, 250) : undefined;

  const base: Record<string, unknown> = {
    id,
    userId: uid,
    titulo,
    nums,
    origem,
    createdAt,
  };
  if (nota !== undefined) {
    base.nota = nota;
  }
  return { id, data: base };
}

function toLotofacilGamePayload(uid: string, game: LotofacilSavedGame) {
  const id = sanitizeFirestoreId(game.id, 'lf');
  const nums = sanitizeNums(game.nums, 23, 1, 25);
  const titulo = clampString(game.titulo, 120, `Lotofácil (${nums.length} dezenas)`);
  const stake =
    typeof game.stake === 'number' && Number.isFinite(game.stake) && game.stake >= 0
      ? Math.min(100000, Math.round(game.stake * 100) / 100)
      : 1;
  const createdAt = toValidIsoDate(game.createdAt);
  const base: Record<string, unknown> = {
    id,
    userId: uid,
    titulo,
    nums,
    stake,
    createdAt,
  };
  if (game.origin && VALID_LOTOFACIL_ORIGINS.has(game.origin)) {
    base.origin = game.origin;
  }
  if (typeof game.nota === 'string' && game.nota.trim()) {
    base.nota = game.nota.trim().slice(0, 250);
  }
  return { id, data: base };
}

export interface MegaSenaCloudRecord {
  id: string;
  titulo: string;
  nums: number[];
  stake: number;
  kind: 'oficial' | 'alternativa';
  origin?: MegaSenaOfficialOrigin;
  nota?: string;
  createdAt: string;
}

function toMegaSenaGamePayload(uid: string, game: MegaSenaCloudRecord) {
  const id = sanitizeFirestoreId(game.id, 'ms');
  const nums = sanitizeNums(game.nums, 45, 1, 60);
  const titulo = clampString(game.titulo, 120, `Mega-Sena (${nums.length} dezenas)`);
  const stake =
    typeof game.stake === 'number' && Number.isFinite(game.stake) && game.stake >= 0
      ? Math.min(100000, Math.round(game.stake * 100) / 100)
      : 5;
  const kind: 'oficial' | 'alternativa' = game.kind === 'alternativa' ? 'alternativa' : 'oficial';
  const createdAt = toValidIsoDate(game.createdAt);
  const base: Record<string, unknown> = {
    id,
    userId: uid,
    titulo,
    nums,
    stake,
    kind,
    createdAt,
  };
  if (game.origin && VALID_MEGASENA_ORIGINS.has(game.origin)) {
    base.origin = game.origin;
  }
  if (typeof game.nota === 'string' && game.nota.trim()) {
    base.nota = game.nota.trim().slice(0, 250);
  }
  return { id, data: base };
}

function toBolaoPayload(uid: string, record: BolaoRecord) {
  const id = sanitizeFirestoreId(record.id, 'bolao');
  const titulo = clampString(record.titulo, 120, 'Bolão');
  const modalidade = inferBolaoModalidade(record);
  const concurso = typeof record.concurso === 'string' ? record.concurso.slice(0, 40) : '';
  const data = typeof record.data === 'string' ? record.data.slice(0, 40) : '';
  const jogosCount = Number.isFinite(record.jogosCount)
    ? Math.max(1, Math.min(500, Math.round(record.jogosCount)))
    : 1;
  const valorAposta = Number.isFinite(record.valorAposta)
    ? Math.max(0, Math.min(100000, record.valorAposta))
    : 0;
  const premioRecebido = Number.isFinite(record.premioRecebido)
    ? Math.max(0, record.premioRecebido)
    : 0;
  const participantes = Array.isArray(record.participantes)
    ? record.participantes.slice(0, 100).map((p, idx) => ({
        id: sanitizeFirestoreId(String(p.id || `p-${idx}`), 'p'),
        nome: clampString(p.nome, 60, `Participante ${idx + 1}`),
        cotas: Number.isFinite(p.cotas) ? Math.max(1, Math.min(100, Math.round(p.cotas))) : 1,
        pago: Boolean(p.pago),
      }))
    : [];
  const nota = typeof record.nota === 'string' && record.nota.trim() ? record.nota.trim().slice(0, 250) : undefined;
  const createdAt = toValidIsoDate(record.createdAt);

  const base: Record<string, unknown> = {
    id,
    userId: uid,
    titulo,
    modalidade,
    concurso,
    data,
    jogosCount,
    incluirEspelho: Boolean(record.incluirEspelho),
    valorAposta,
    premioRecebido,
    participantes,
    createdAt,
  };
  if (nota !== undefined) {
    base.nota = nota;
  }
  return { id, data: base };
}

function toDrawPayload(uid: string, record: DrawRecord) {
  const id = sanitizeFirestoreId(record.id, 'draw');
  const dezenas = sanitizeNums(record.dezenas, 30);
  const label = clampString(record.label, 80, 'Concurso');
  const data = typeof record.data === 'string' ? record.data.slice(0, 40) : '';
  const origem: DrawRecord['origem'] = VALID_DRAW_ORIGINS.has(record.origem)
    ? record.origem
    : 'manual';
  const savedAt = toValidIsoDate(record.savedAt);

  const base: Record<string, unknown> = {
    id,
    userId: uid,
    label,
    data,
    dezenas,
    origem,
    savedAt,
  };
  if (record.concurso === null) {
    base.concurso = null;
  } else if (typeof record.concurso === 'number' && Number.isInteger(record.concurso) && record.concurso >= 1 && record.concurso <= 999999) {
    base.concurso = record.concurso;
  }
  if (typeof record.acumulado === 'boolean') {
    base.acumulado = record.acumulado;
  }
  if (record.valorEstimadoProximo === null) {
    base.valorEstimadoProximo = null;
  } else if (typeof record.valorEstimadoProximo === 'number' && Number.isFinite(record.valorEstimadoProximo) && record.valorEstimadoProximo >= 0) {
    base.valorEstimadoProximo = record.valorEstimadoProximo;
  }
  if (record.proximoConcurso === null) {
    base.proximoConcurso = null;
  } else if (typeof record.proximoConcurso === 'number' && Number.isInteger(record.proximoConcurso) && record.proximoConcurso >= 1 && record.proximoConcurso <= 999999) {
    base.proximoConcurso = record.proximoConcurso;
  }
  if (typeof record.fonte === 'string' && record.fonte.trim()) {
    base.fonte = record.fonte.trim().slice(0, 120);
  }
  return { id, data: base };
}

function parseSavedGameDoc(raw: Record<string, unknown>, docId?: string): SavedGame | null {
  const resolvedId = docId || (typeof raw.id === 'string' ? raw.id : '');
  if (!resolvedId || typeof raw.titulo !== 'string') return null;
  const nums = sanitizeNums(raw.nums, 100);
  if (nums.length === 0) return null;
  const origem = VALID_ORIGINS.has(raw.origem as SavedGameOrigin)
    ? (raw.origem as SavedGameOrigin)
    : 'manual';
  return {
    id: resolvedId,
    titulo: raw.titulo,
    origem,
    nums,
    nota: typeof raw.nota === 'string' && raw.nota ? raw.nota : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function parseLotofacilGameDoc(
  raw: Record<string, unknown>,
  docId?: string
): LotofacilSavedGame | null {
  const resolvedId = docId || (typeof raw.id === 'string' ? raw.id : '');
  if (!resolvedId || typeof raw.titulo !== 'string') return null;
  const nums = sanitizeNums(raw.nums, 23, 1, 25);
  if (nums.length < 15 || nums.length > 23) return null;
  const origin = VALID_LOTOFACIL_ORIGINS.has(raw.origin as LotofacilGameOrigin)
    ? (raw.origin as LotofacilGameOrigin)
    : 'lotinha';
  return {
    id: resolvedId,
    titulo: raw.titulo,
    nums,
    stake: typeof raw.stake === 'number' && Number.isFinite(raw.stake) ? raw.stake : 1,
    origin,
    nota: typeof raw.nota === 'string' && raw.nota ? raw.nota : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function parseMegaSenaGameDoc(
  raw: Record<string, unknown>,
  docId?: string
): MegaSenaCloudRecord | null {
  const resolvedId = docId || (typeof raw.id === 'string' ? raw.id : '');
  if (!resolvedId || typeof raw.titulo !== 'string') return null;
  const nums = sanitizeNums(raw.nums, 45, 1, 60);
  if (nums.length < 6 || nums.length > 45) return null;
  const kind: 'oficial' | 'alternativa' =
    raw.kind === 'alternativa' ? 'alternativa' : 'oficial';
  const origin = VALID_MEGASENA_ORIGINS.has(raw.origin as MegaSenaOfficialOrigin)
    ? (raw.origin as MegaSenaOfficialOrigin)
    : undefined;
  return {
    id: resolvedId,
    titulo: raw.titulo,
    nums,
    stake: typeof raw.stake === 'number' && Number.isFinite(raw.stake) ? raw.stake : 5,
    kind,
    origin,
    nota: typeof raw.nota === 'string' && raw.nota ? raw.nota : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function parseBolaoDoc(raw: Record<string, unknown>, docId?: string): BolaoRecord | null {
  const resolvedId = docId || (typeof raw.id === 'string' ? raw.id : '');
  if (!resolvedId || typeof raw.titulo !== 'string') return null;
  const modalidade = VALID_MODALITIES.has(raw.modalidade as LotteryModality)
    ? (raw.modalidade as LotteryModality)
    : undefined;
  return {
    id: resolvedId,
    titulo: raw.titulo,
    modalidade,
    concurso: typeof raw.concurso === 'string' ? raw.concurso : '',
    data: typeof raw.data === 'string' ? raw.data : '',
    jogosCount: typeof raw.jogosCount === 'number' ? raw.jogosCount : 1,
    incluirEspelho: Boolean(raw.incluirEspelho),
    valorAposta: typeof raw.valorAposta === 'number' ? raw.valorAposta : 0,
    premioRecebido: typeof raw.premioRecebido === 'number' ? raw.premioRecebido : 0,
    participantes: Array.isArray(raw.participantes) ? raw.participantes : [],
    nota: typeof raw.nota === 'string' && raw.nota ? raw.nota : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function parseDrawDoc(raw: Record<string, unknown>, docId?: string): DrawRecord | null {
  const resolvedId = docId || (typeof raw.id === 'string' ? raw.id : '');
  if (!resolvedId || typeof raw.label !== 'string') return null;
  const dezenas = sanitizeNums(raw.dezenas, 30);
  if (dezenas.length === 0) return null;
  const origem = VALID_DRAW_ORIGINS.has(raw.origem as DrawRecord['origem'])
    ? (raw.origem as DrawRecord['origem'])
    : 'manual';
  return {
    id: resolvedId,
    concurso: typeof raw.concurso === 'number' ? raw.concurso : null,
    label: raw.label,
    data: typeof raw.data === 'string' ? raw.data : '',
    dezenas,
    acumulado: typeof raw.acumulado === 'boolean' ? raw.acumulado : undefined,
    valorEstimadoProximo:
      typeof raw.valorEstimadoProximo === 'number' ? raw.valorEstimadoProximo : null,
    proximoConcurso: typeof raw.proximoConcurso === 'number' ? raw.proximoConcurso : null,
    origem,
    fonte: typeof raw.fonte === 'string' ? raw.fonte : undefined,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : new Date().toISOString(),
  };
}

function sanitizeBacktestSummary(
  raw: Loto85BacktestSummary | null | undefined
): Loto85BacktestSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const testedCount = Math.max(1, Math.min(10000, Math.round(Number(raw.testedCount) || 0)));
  if (!Number.isFinite(raw.testedCount) || raw.testedCount < 1) return null;
  const clampNum = (v: unknown, min: number, max: number, fallback = 0) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.max(min, Math.min(max, Math.round(v * 1000) / 1000))
      : fallback;
  return {
    testedCount,
    hits20Count: Math.max(0, Math.round(Number(raw.hits20Count) || 0)),
    hits19Count: Math.max(0, Math.round(Number(raw.hits19Count) || 0)),
    hits18Count: Math.max(0, Math.round(Number(raw.hits18Count) || 0)),
    avgHitsIn85: clampNum(raw.avgHitsIn85, 0, 20),
    avgHitsIn15: clampNum(raw.avgHitsIn15, 0, 20),
    coverage20Pct: clampNum(raw.coverage20Pct, 0, 100),
    coverage18PlusPct: clampNum(raw.coverage18PlusPct, 0, 100),
    randomHits20Count: Math.max(0, Math.round(Number(raw.randomHits20Count) || 0)),
    randomAvgHits: clampNum(raw.randomAvgHits, 0, 20),
    netProfitAlt:
      typeof raw.netProfitAlt === 'number' && Number.isFinite(raw.netProfitAlt)
        ? Math.round(raw.netProfitAlt * 100) / 100
        : 0,
  };
}

function toLoto85AnalysisPayload(uid: string, item: Loto85SavedAnalysis) {
  const id = sanitizeFirestoreId(item.id, 'l85');
  const selected85 = sanitizeNums(item.selected85, 85, 0, 99);
  const eliminated15 = sanitizeNums(item.eliminated15, 15, 0, 99);
  const recentOnlyNums = sanitizeNums(item.recentOnlyNums, 85, 0, 99);
  const overdueOnlyNums = sanitizeNums(item.overdueOnlyNums, 85, 0, 99);
  const bothCriteriaNums = sanitizeNums(item.bothCriteriaNums, 85, 0, 99);

  const recentDrawsCount = Math.max(1, Math.min(30, Math.round(Number(item.recentDrawsCount) || 5)));
  const overdueTargetCount = Math.max(0, Math.min(85, Math.round(Number(item.overdueTargetCount) || 15)));
  const recentTargetCount = 85 - overdueTargetCount;

  const titulo = clampString(item.titulo, 120, 'Loto 85 Inteligente');
  const createdAt = toValidIsoDate(item.createdAt);
  const referenceDate =
    typeof item.referenceDate === 'string' ? item.referenceDate.trim().slice(0, 40) : '';
  const criteriaSummary = clampString(
    item.criteriaSummary,
    250,
    `Últimos ${recentDrawsCount} conc. (${recentTargetCount}) + Atrasadas (${overdueTargetCount})`
  );
  const avgDelaySelected =
    typeof item.avgDelaySelected === 'number' && Number.isFinite(item.avgDelaySelected)
      ? Math.max(0, Math.min(10000, Math.round(item.avgDelaySelected * 100) / 100))
      : 0;
  const avgDelayEliminated =
    typeof item.avgDelayEliminated === 'number' && Number.isFinite(item.avgDelayEliminated)
      ? Math.max(0, Math.min(10000, Math.round(item.avgDelayEliminated * 100) / 100))
      : 0;
  const repeatsFromLastDraw = Math.max(
    0,
    Math.min(20, Math.round(Number(item.repeatsFromLastDraw) || 0))
  );

  const data: Record<string, unknown> = {
    id,
    userId: uid,
    titulo,
    createdAt,
    referenceDate,
    recentDrawsCount,
    recentTargetCount,
    overdueTargetCount,
    selected85,
    eliminated15,
    recentOnlyNums,
    overdueOnlyNums,
    bothCriteriaNums,
    criteriaSummary,
    avgDelaySelected,
    avgDelayEliminated,
    repeatsFromLastDraw,
  };

  if (item.referenceConcurso === null) {
    data.referenceConcurso = null;
  } else if (
    typeof item.referenceConcurso === 'number' &&
    Number.isInteger(item.referenceConcurso) &&
    item.referenceConcurso >= 1 &&
    item.referenceConcurso <= 999999
  ) {
    data.referenceConcurso = item.referenceConcurso;
  }

  const bt = sanitizeBacktestSummary(item.backtestSummary);
  if (bt) {
    data.backtestSummary = bt;
  }

  return { id, data };
}

function parseLoto85AnalysisDoc(
  raw: Record<string, unknown>,
  docId?: string
): Loto85SavedAnalysis | null {
  const resolvedId = docId || (typeof raw.id === 'string' ? raw.id : '');
  if (!resolvedId || typeof raw.titulo !== 'string') return null;
  const selected85 = sanitizeNums(raw.selected85, 85, 0, 99);
  const eliminated15 = sanitizeNums(raw.eliminated15, 15, 0, 99);
  if (selected85.length !== 85 || eliminated15.length !== 15) return null;

  const bt =
    raw.backtestSummary && typeof raw.backtestSummary === 'object'
      ? sanitizeBacktestSummary(raw.backtestSummary as Loto85BacktestSummary)
      : null;

  return {
    id: resolvedId,
    titulo: raw.titulo,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    referenceConcurso:
      typeof raw.referenceConcurso === 'number' && Number.isInteger(raw.referenceConcurso)
        ? raw.referenceConcurso
        : null,
    referenceDate: typeof raw.referenceDate === 'string' ? raw.referenceDate : '',
    recentDrawsCount:
      typeof raw.recentDrawsCount === 'number' ? Math.round(raw.recentDrawsCount) : 5,
    recentTargetCount:
      typeof raw.recentTargetCount === 'number' ? Math.round(raw.recentTargetCount) : 70,
    overdueTargetCount:
      typeof raw.overdueTargetCount === 'number' ? Math.round(raw.overdueTargetCount) : 15,
    selected85,
    eliminated15,
    recentOnlyNums: sanitizeNums(raw.recentOnlyNums, 85, 0, 99),
    overdueOnlyNums: sanitizeNums(raw.overdueOnlyNums, 85, 0, 99),
    bothCriteriaNums: sanitizeNums(raw.bothCriteriaNums, 85, 0, 99),
    criteriaSummary:
      typeof raw.criteriaSummary === 'string' ? raw.criteriaSummary : '',
    avgDelaySelected: typeof raw.avgDelaySelected === 'number' ? raw.avgDelaySelected : 0,
    avgDelayEliminated:
      typeof raw.avgDelayEliminated === 'number' ? raw.avgDelayEliminated : 0,
    repeatsFromLastDraw:
      typeof raw.repeatsFromLastDraw === 'number' ? Math.round(raw.repeatsFromLastDraw) : 0,
    backtestSummary: bt,
  };
}

export function subscribeUserCloudData(
  uid: string,
  callbacks: {
    onSavedGames: (
      games: SavedGame[],
      meta: { fromCache: boolean; hasPendingWrites: boolean }
    ) => void;
    onBoloes: (boloes: BolaoRecord[]) => void;
    onDrawHistory: (draws: DrawRecord[]) => void;
    onLotofacilGames?: (games: LotofacilSavedGame[]) => void;
    onMegaSenaGames?: (official: MegaSenaSavedGame[], alternativa: MegaSenaAltSavedGame[]) => void;
    onLoto85Analyses?: (
      analyses: Loto85SavedAnalysis[],
      meta: { fromCache: boolean; hasPendingWrites: boolean }
    ) => void;
    onError: (err: unknown) => void;
  }
): Unsubscribe {
  const gamesPath = `users/${uid}/savedGames`;
  const boloesPath = `users/${uid}/boloes`;
  const drawsPath = `users/${uid}/drawHistory`;
  const lotofacilPath = `users/${uid}/lotofacilGames`;
  const megaSenaPath = `users/${uid}/megaSenaGames`;
  const loto85Path = `users/${uid}/loto85Analyses`;

  const unsubGames = onSnapshot(
    query(collection(db, gamesPath), where('userId', '==', uid), limit(500)),
    (snap) => {
      const items: SavedGame[] = [];
      snap.forEach((docSnap) => {
        const parsed = parseSavedGameDoc(docSnap.data() as Record<string, unknown>, docSnap.id);
        if (parsed) items.push(parsed);
      });
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      callbacks.onSavedGames(items, {
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, gamesPath);
      } catch (wrapped) {
        callbacks.onError(wrapped);
      }
    }
  );

  const unsubBoloes = onSnapshot(
    query(collection(db, boloesPath), where('userId', '==', uid), limit(150)),
    (snap) => {
      const items: BolaoRecord[] = [];
      snap.forEach((docSnap) => {
        const parsed = parseBolaoDoc(docSnap.data() as Record<string, unknown>, docSnap.id);
        if (parsed) items.push(parsed);
      });
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      callbacks.onBoloes(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, boloesPath);
      } catch (wrapped) {
        callbacks.onError(wrapped);
      }
    }
  );

  const unsubDraws = onSnapshot(
    query(collection(db, drawsPath), where('userId', '==', uid), limit(150)),
    (snap) => {
      const items: DrawRecord[] = [];
      snap.forEach((docSnap) => {
        const parsed = parseDrawDoc(docSnap.data() as Record<string, unknown>, docSnap.id);
        if (parsed) items.push(parsed);
      });
      items.sort((a, b) => {
        if (a.concurso !== null && b.concurso !== null) return b.concurso - a.concurso;
        return b.savedAt.localeCompare(a.savedAt);
      });
      callbacks.onDrawHistory(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, drawsPath);
      } catch (wrapped) {
        callbacks.onError(wrapped);
      }
    }
  );

  const unsubLotofacil = callbacks.onLotofacilGames
    ? onSnapshot(
        query(collection(db, lotofacilPath), where('userId', '==', uid), limit(300)),
        (snap) => {
          const items: LotofacilSavedGame[] = [];
          snap.forEach((docSnap) => {
            const parsed = parseLotofacilGameDoc(
              docSnap.data() as Record<string, unknown>,
              docSnap.id
            );
            if (parsed) items.push(parsed);
          });
          items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          callbacks.onLotofacilGames?.(items);
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, lotofacilPath);
          } catch (wrapped) {
            callbacks.onError(wrapped);
          }
        }
      )
    : null;

  const unsubMegaSena = callbacks.onMegaSenaGames
    ? onSnapshot(
        query(collection(db, megaSenaPath), where('userId', '==', uid), limit(300)),
        (snap) => {
          const official: MegaSenaSavedGame[] = [];
          const alternativa: MegaSenaAltSavedGame[] = [];
          snap.forEach((docSnap) => {
            const parsed = parseMegaSenaGameDoc(
              docSnap.data() as Record<string, unknown>,
              docSnap.id
            );
            if (!parsed) return;
            if (parsed.kind === 'alternativa' && parsed.nums.length >= 7) {
              alternativa.push({
                id: parsed.id,
                titulo: parsed.titulo,
                nums: parsed.nums,
                stake: parsed.stake,
                nota: parsed.nota,
                createdAt: parsed.createdAt,
              });
            } else if (parsed.nums.length >= 6 && parsed.nums.length <= 20) {
              official.push({
                id: parsed.id,
                titulo: parsed.titulo,
                nums: parsed.nums,
                stake: parsed.stake,
                origin: parsed.origin,
                nota: parsed.nota,
                createdAt: parsed.createdAt,
              });
            }
          });
          official.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          alternativa.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          callbacks.onMegaSenaGames?.(official, alternativa);
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, megaSenaPath);
          } catch (wrapped) {
            callbacks.onError(wrapped);
          }
        }
      )
    : null;

  const unsubLoto85 = callbacks.onLoto85Analyses
    ? onSnapshot(
        query(collection(db, loto85Path), where('userId', '==', uid), limit(150)),
        (snap) => {
          const items: Loto85SavedAnalysis[] = [];
          snap.forEach((docSnap) => {
            const parsed = parseLoto85AnalysisDoc(
              docSnap.data() as Record<string, unknown>,
              docSnap.id
            );
            if (parsed) items.push(parsed);
          });
          items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          callbacks.onLoto85Analyses?.(items, {
            fromCache: snap.metadata.fromCache,
            hasPendingWrites: snap.metadata.hasPendingWrites,
          });
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, loto85Path);
          } catch (wrapped) {
            callbacks.onError(wrapped);
          }
        }
      )
    : null;

  return () => {
    unsubGames();
    unsubBoloes();
    unsubDraws();
    unsubLotofacil?.();
    unsubMegaSena?.();
    unsubLoto85?.();
  };
}

export async function mergeLocalDataToCloud(
  uid: string,
  localSavedGames: SavedGame[],
  localBoloes: BolaoRecord[],
  localDrawHistory: DrawRecord[],
  extra?: {
    lotofacilGames?: LotofacilSavedGame[];
    megaSenaOfficialGames?: MegaSenaSavedGame[];
    megaSenaAltGames?: MegaSenaAltSavedGame[];
    loto85Analyses?: Loto85SavedAnalysis[];
    pendingDeleteGameIds?: Set<string>;
    pendingClearGamesBefore?: string | null;
    knownCloudGameIds?: Set<string> | null;
  }
): Promise<{
  uploadedGames: number;
  uploadedBoloes: number;
  uploadedDraws: number;
  removedInCloudGameIds: string[];
}> {
  const gamesPath = `users/${uid}/savedGames`;
  const boloesPath = `users/${uid}/boloes`;
  const drawsPath = `users/${uid}/drawHistory`;
  const lotofacilPath = `users/${uid}/lotofacilGames`;
  const megaSenaPath = `users/${uid}/megaSenaGames`;
  const loto85Path = `users/${uid}/loto85Analyses`;

  let uploadedGames = 0;
  let uploadedBoloes = 0;
  let uploadedDraws = 0;
  const removedInCloudGameIds: string[] = [];

  try {
    const [cloudGamesSnap, cloudBoloesSnap, cloudDrawsSnap, cloudLfSnap, cloudMsSnap, cloudL85Snap] =
      await Promise.all([
        getDocsFromServer(
          query(collection(db, gamesPath), where('userId', '==', uid), limit(500))
        ),
        getDocsFromServer(
          query(collection(db, boloesPath), where('userId', '==', uid), limit(150))
        ),
        getDocsFromServer(
          query(collection(db, drawsPath), where('userId', '==', uid), limit(150))
        ),
        getDocsFromServer(
          query(collection(db, lotofacilPath), where('userId', '==', uid), limit(300))
        ),
        getDocsFromServer(
          query(collection(db, megaSenaPath), where('userId', '==', uid), limit(300))
        ),
        getDocsFromServer(
          query(collection(db, loto85Path), where('userId', '==', uid), limit(150))
        ),
      ]);

    const pendingDeleteGameIds = extra?.pendingDeleteGameIds ?? readPendingDeleteGameIds();
    const pendingClearBefore =
      extra?.pendingClearGamesBefore !== undefined
        ? extra.pendingClearGamesBefore
        : readPendingClearGamesBefore();
    const knownCloudGameIds =
      extra?.knownCloudGameIds !== undefined
        ? extra.knownCloudGameIds
        : readKnownCloudGameIds(uid);

    const existingGameIds = new Set<string>();
    const existingGameSigs = new Set<string>();
    const serverKnownGameIds: string[] = [];
    cloudGamesSnap.forEach((d) => {
      existingGameIds.add(d.id);
      const parsed = parseSavedGameDoc(d.data() as Record<string, unknown>, d.id);
      if (parsed) {
        if (!pendingDeleteGameIds.has(d.id) && !pendingDeleteGameIds.has(parsed.id)) {
          serverKnownGameIds.push(d.id);
        }
        existingGameSigs.add(parsed.nums.join(','));
      }
    });

    const existingBolaoIds = new Set<string>();
    cloudBoloesSnap.forEach((d) => existingBolaoIds.add(d.id));

    const existingDrawKeys = new Set<string>();
    cloudDrawsSnap.forEach((d) => {
      existingDrawKeys.add(`id:${d.id}`);
      const parsed = parseDrawDoc(d.data() as Record<string, unknown>, d.id);
      if (parsed) {
        existingDrawKeys.add(
          parsed.concurso !== null ? `c:${parsed.concurso}` : `s:${parsed.dezenas.join(',')}`
        );
      }
    });

    const existingLfIds = new Set<string>();
    const existingLfSigs = new Set<string>();
    cloudLfSnap.forEach((d) => {
      existingLfIds.add(d.id);
      const parsed = parseLotofacilGameDoc(d.data() as Record<string, unknown>, d.id);
      if (parsed) existingLfSigs.add(`${parsed.nums.join(',')}|${parsed.stake}`);
    });

    const existingMsIds = new Set<string>();
    const existingMsSigs = new Set<string>();
    cloudMsSnap.forEach((d) => {
      existingMsIds.add(d.id);
      const parsed = parseMegaSenaGameDoc(d.data() as Record<string, unknown>, d.id);
      if (parsed) existingMsSigs.add(`${parsed.kind}|${parsed.nums.join(',')}|${parsed.stake}`);
    });

    const pendingWrites: Array<{ path: string; id: string; data: Record<string, unknown> }> = [];
    const uploadedSavedGameIds: string[] = [];

    for (const g of localSavedGames) {
      const payload = toSavedGamePayload(uid, g);
      if (
        pendingDeleteGameIds.has(g.id) ||
        pendingDeleteGameIds.has(payload.id) ||
        (pendingClearBefore && g.createdAt <= pendingClearBefore)
      ) {
        continue;
      }
      const wasKnownInCloud =
        knownCloudGameIds !== null &&
        (knownCloudGameIds.has(g.id) || knownCloudGameIds.has(payload.id));
      if (wasKnownInCloud && !existingGameIds.has(payload.id)) {
        removedInCloudGameIds.push(g.id);
        continue;
      }
      if (payload.data && (payload.data.nums as number[]).length >= 1) {
        const sig = (payload.data.nums as number[]).join(',');
        if (!existingGameIds.has(payload.id) && !existingGameSigs.has(sig)) {
          existingGameIds.add(payload.id);
          existingGameSigs.add(sig);
          pendingWrites.push({ path: gamesPath, id: payload.id, data: payload.data });
          uploadedSavedGameIds.push(payload.id);
          uploadedGames += 1;
        }
      }
    }

    for (const g of extra?.lotofacilGames ?? []) {
      const payload = toLotofacilGamePayload(uid, g);
      const nums = payload.data.nums as number[];
      if (nums.length >= 15 && nums.length <= 23) {
        const sig = `${nums.join(',')}|${payload.data.stake}`;
        if (!existingLfIds.has(payload.id) && !existingLfSigs.has(sig)) {
          existingLfIds.add(payload.id);
          existingLfSigs.add(sig);
          pendingWrites.push({ path: lotofacilPath, id: payload.id, data: payload.data });
          uploadedGames += 1;
        }
      }
    }

    for (const g of extra?.megaSenaOfficialGames ?? []) {
      const payload = toMegaSenaGamePayload(uid, {
        id: g.id,
        titulo: g.titulo,
        nums: g.nums,
        stake: g.stake ?? 5,
        kind: 'oficial',
        origin: g.origin,
        nota: g.nota,
        createdAt: g.createdAt,
      });
      const nums = payload.data.nums as number[];
      if (nums.length >= 6 && nums.length <= 20) {
        const sig = `oficial|${nums.join(',')}|${payload.data.stake}`;
        if (!existingMsIds.has(payload.id) && !existingMsSigs.has(sig)) {
          existingMsIds.add(payload.id);
          existingMsSigs.add(sig);
          pendingWrites.push({ path: megaSenaPath, id: payload.id, data: payload.data });
          uploadedGames += 1;
        }
      }
    }

    for (const g of extra?.megaSenaAltGames ?? []) {
      const payload = toMegaSenaGamePayload(uid, {
        id: g.id,
        titulo: g.titulo,
        nums: g.nums,
        stake: g.stake,
        kind: 'alternativa',
        nota: g.nota,
        createdAt: g.createdAt,
      });
      const nums = payload.data.nums as number[];
      if (nums.length >= 7 && nums.length <= 45) {
        const sig = `alternativa|${nums.join(',')}|${payload.data.stake}`;
        if (!existingMsIds.has(payload.id) && !existingMsSigs.has(sig)) {
          existingMsIds.add(payload.id);
          existingMsSigs.add(sig);
          pendingWrites.push({ path: megaSenaPath, id: payload.id, data: payload.data });
          uploadedGames += 1;
        }
      }
    }

    for (const b of localBoloes) {
      const payload = toBolaoPayload(uid, b);
      if (!existingBolaoIds.has(payload.id)) {
        existingBolaoIds.add(payload.id);
        pendingWrites.push({ path: boloesPath, id: payload.id, data: payload.data });
        uploadedBoloes += 1;
      }
    }

    for (const d of localDrawHistory) {
      const payload = toDrawPayload(uid, d);
      const dez = payload.data.dezenas as number[];
      if (dez.length === 0) continue;
      const key = d.concurso !== null ? `c:${d.concurso}` : `s:${dez.join(',')}`;
      if (!existingDrawKeys.has(`id:${payload.id}`) && !existingDrawKeys.has(key)) {
        existingDrawKeys.add(`id:${payload.id}`);
        existingDrawKeys.add(key);
        pendingWrites.push({ path: drawsPath, id: payload.id, data: payload.data });
        uploadedDraws += 1;
      }
    }

    const existingL85Ids = new Set<string>();
    cloudL85Snap.forEach((d) => existingL85Ids.add(d.id));
    const pendingDeleteL85 = readPendingDeleteLoto85Ids();

    for (const a of extra?.loto85Analyses ?? []) {
      const payload = toLoto85AnalysisPayload(uid, a);
      if (pendingDeleteL85.has(a.id) || pendingDeleteL85.has(payload.id)) continue;
      const sel = payload.data.selected85 as number[];
      const elim = payload.data.eliminated15 as number[];
      if (sel.length === 85 && elim.length === 15 && !existingL85Ids.has(payload.id)) {
        existingL85Ids.add(payload.id);
        pendingWrites.push({ path: loto85Path, id: payload.id, data: payload.data });
      }
    }

    for (let i = 0; i < pendingWrites.length; i += 400) {
      const chunk = pendingWrites.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.set(doc(db, item.path, item.id), item.data);
      }
      await batch.commit();
    }

    addKnownCloudGameIds(uid, [...serverKnownGameIds, ...uploadedSavedGameIds]);
    if (uploadedSavedGameIds.length > 0) {
      removeUnsyncedLocalGameIds(uploadedSavedGameIds);
    }

    return { uploadedGames, uploadedBoloes, uploadedDraws, removedInCloudGameIds };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, gamesPath);
  }
}

export async function cloudSaveGames(uid: string, games: SavedGame[]): Promise<void> {
  if (games.length === 0) return;
  const path = `users/${uid}/savedGames`;
  try {
    for (let i = 0; i < games.length; i += 400) {
      const chunk = games.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const g of chunk) {
        const payload = toSavedGamePayload(uid, g);
        if ((payload.data.nums as number[]).length >= 1) {
          batch.set(doc(db, path, payload.id), payload.data);
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function cloudUpdateSavedGame(
  uid: string,
  id: string,
  titulo: string,
  nota?: string
): Promise<void> {
  const safeId = sanitizeFirestoreId(id, 'game');
  const path = `users/${uid}/savedGames/${safeId}`;
  try {
    const cleanTitle = clampString(titulo, 120, 'Jogo salvo');
    const cleanNota = typeof nota === 'string' && nota.trim() ? nota.trim().slice(0, 250) : '';
    await updateDoc(doc(db, `users/${uid}/savedGames`, safeId), {
      titulo: cleanTitle,
      nota: cleanNota,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cloudDeleteSavedGame(uid: string, id: string): Promise<void> {
  const safeId = sanitizeFirestoreId(id, 'game');
  const colPath = `users/${uid}/savedGames`;
  const path = `${colPath}/${safeId}`;
  try {
    await deleteDoc(doc(db, colPath, safeId));
    if (id && id !== safeId && !id.includes('/')) {
      await deleteDoc(doc(db, colPath, id)).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function cloudDeleteSavedGamesBatch(uid: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const colPath = `users/${uid}/savedGames`;
  const uniqueDocIds = Array.from(
    new Set(
      ids.flatMap((id) => {
        if (!id) return [];
        const safe = sanitizeFirestoreId(id, 'game');
        return safe !== id && !id.includes('/') ? [safe, id] : [safe];
      })
    )
  );
  try {
    for (let i = 0; i < uniqueDocIds.length; i += 400) {
      const chunk = uniqueDocIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const docId of chunk) {
        batch.delete(doc(db, colPath, docId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, colPath);
  }
}

export async function cloudClearAllSavedGames(
  uid: string,
  ids: string[] = [],
  onlyCreatedAtOrBeforeIso?: string | null
): Promise<void> {
  const path = `users/${uid}/savedGames`;
  try {
    if (ids.length > 0) {
      await cloudDeleteSavedGamesBatch(uid, ids);
    }

    // Delete every matching document on the server (handles >300 docs and orphaned doc IDs)
    const q = query(collection(db, path), where('userId', '==', uid), limit(400));
    while (true) {
      const snap = await getDocsFromServer(q);
      if (snap.empty) break;
      const toDeleteIds: string[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as Record<string, unknown>;
        const createdAt = typeof data.createdAt === 'string' ? data.createdAt : '';
        if (
          !onlyCreatedAtOrBeforeIso ||
          !createdAt ||
          createdAt <= onlyCreatedAtOrBeforeIso
        ) {
          toDeleteIds.push(docSnap.id);
        }
      });
      if (toDeleteIds.length === 0) break;
      const batch = writeBatch(db);
      for (const docId of toDeleteIds) {
        batch.delete(doc(db, path, docId));
      }
      await batch.commit();
      if (snap.size < 400 && toDeleteIds.length === snap.size) break;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function flushPendingSavedGameDeletes(uid: string): Promise<{
  clearedAll: boolean;
  deletedIds: string[];
}> {
  const clearBefore = readPendingClearGamesBefore();
  const pendingSet = readPendingDeleteGameIds();
  const pendingIds = Array.from(pendingSet);
  if (!clearBefore && pendingIds.length === 0) {
    return { clearedAll: false, deletedIds: [] };
  }

  if (clearBefore) {
    await cloudClearAllSavedGames(uid, pendingIds, clearBefore);
    setPendingClearGamesBefore(null);
    if (pendingIds.length > 0) {
      removePendingDeleteGameIds(pendingIds);
    }
    return { clearedAll: true, deletedIds: pendingIds };
  }

  await cloudDeleteSavedGamesBatch(uid, pendingIds);
  // Also ensure no server document whose internal `id` matches a pending delete survived under a different docSnap.id
  const gamesPath = `users/${uid}/savedGames`;
  const snap = await getDocsFromServer(
    query(collection(db, gamesPath), where('userId', '==', uid), limit(500))
  );
  const matchingServerDocIds: string[] = [];
  snap.forEach((docSnap) => {
    const data = docSnap.data() as Record<string, unknown>;
    const fieldId = typeof data.id === 'string' ? data.id : '';
    if (
      pendingSet.has(docSnap.id) ||
      (fieldId && (pendingSet.has(fieldId) || pendingSet.has(sanitizeFirestoreId(fieldId, 'game'))))
    ) {
      matchingServerDocIds.push(docSnap.id);
    }
  });
  if (matchingServerDocIds.length > 0) {
    await cloudDeleteSavedGamesBatch(uid, matchingServerDocIds);
  }
  removePendingDeleteGameIds(pendingIds);
  return { clearedAll: false, deletedIds: pendingIds };
}

/* ---------- LOTOFÁCIL CLOUD SYNC ---------- */

export function syncSaveLotofacilGamesToCloud(games: LotofacilSavedGame[]): void {
  const uid = auth.currentUser?.uid;
  if (!uid || games.length === 0) return;
  const path = `users/${uid}/lotofacilGames`;
  const run = async () => {
    for (let i = 0; i < games.length; i += 400) {
      const chunk = games.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const g of chunk) {
        const payload = toLotofacilGamePayload(uid, g);
        const nums = payload.data.nums as number[];
        if (nums.length >= 15 && nums.length <= 23) {
          batch.set(doc(db, path, payload.id), payload.data);
        }
      }
      await batch.commit();
    }
  };
  void run().catch((err) => console.error('Erro sync Lotofácil nuvem:', err));
}

export function syncDeleteLotofacilGameFromCloud(id: string): void {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeFirestoreId(id, 'lf');
  void deleteDoc(doc(db, `users/${uid}/lotofacilGames`, safeId)).catch((err) =>
    console.error('Erro delete Lotofácil nuvem:', err)
  );
}

export function syncClearLotofacilGamesFromCloud(ids: string[]): void {
  const uid = auth.currentUser?.uid;
  if (!uid || ids.length === 0) return;
  const path = `users/${uid}/lotofacilGames`;
  const run = async () => {
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, path, sanitizeFirestoreId(id, 'lf')));
      }
      await batch.commit();
    }
  };
  void run().catch((err) => console.error('Erro clear Lotofácil nuvem:', err));
}

/* ---------- MEGA-SENA CLOUD SYNC ---------- */

export function syncSaveMegaSenaGamesToCloud(games: MegaSenaCloudRecord[]): void {
  const uid = auth.currentUser?.uid;
  if (!uid || games.length === 0) return;
  const path = `users/${uid}/megaSenaGames`;
  const run = async () => {
    for (let i = 0; i < games.length; i += 400) {
      const chunk = games.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const g of chunk) {
        const payload = toMegaSenaGamePayload(uid, g);
        const nums = payload.data.nums as number[];
        if (nums.length >= 6 && nums.length <= 45) {
          batch.set(doc(db, path, payload.id), payload.data);
        }
      }
      await batch.commit();
    }
  };
  void run().catch((err) => console.error('Erro sync Mega-Sena nuvem:', err));
}

export function syncDeleteMegaSenaGameFromCloud(id: string): void {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeFirestoreId(id, 'ms');
  void deleteDoc(doc(db, `users/${uid}/megaSenaGames`, safeId)).catch((err) =>
    console.error('Erro delete Mega-Sena nuvem:', err)
  );
}

export function syncClearMegaSenaGamesFromCloud(ids: string[]): void {
  const uid = auth.currentUser?.uid;
  if (!uid || ids.length === 0) return;
  const path = `users/${uid}/megaSenaGames`;
  const run = async () => {
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, path, sanitizeFirestoreId(id, 'ms')));
      }
      await batch.commit();
    }
  };
  void run().catch((err) => console.error('Erro clear Mega-Sena nuvem:', err));
}

export async function cloudSaveBolao(uid: string, bolao: BolaoRecord): Promise<void> {
  const payload = toBolaoPayload(uid, bolao);
  const path = `users/${uid}/boloes/${payload.id}`;
  try {
    await setDoc(doc(db, `users/${uid}/boloes`, payload.id), payload.data);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function cloudDeleteBolao(uid: string, id: string): Promise<void> {
  const safeId = sanitizeFirestoreId(id, 'bolao');
  const path = `users/${uid}/boloes/${safeId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/boloes`, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function cloudSaveDraw(uid: string, draw: DrawRecord): Promise<void> {
  const payload = toDrawPayload(uid, draw);
  const path = `users/${uid}/drawHistory/${payload.id}`;
  try {
    await setDoc(doc(db, `users/${uid}/drawHistory`, payload.id), payload.data);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function cloudDeleteDraw(uid: string, id: string): Promise<void> {
  const safeId = sanitizeFirestoreId(id, 'draw');
  const path = `users/${uid}/drawHistory/${safeId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/drawHistory`, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function cloudClearDraws(uid: string, ids: string[]): Promise<void> {
  const path = `users/${uid}/drawHistory`;
  try {
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, path, sanitizeFirestoreId(id, 'draw')));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function cloudReplaceAllData(
  uid: string,
  oldGameIds: string[],
  oldBolaoIds: string[],
  oldDrawIds: string[],
  nextGames: SavedGame[],
  nextBoloes: BolaoRecord[],
  nextDraws: DrawRecord[]
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const existingGamesSnap = await getDocsFromServer(
      query(collection(db, `users/${uid}/savedGames`), where('userId', '==', uid), limit(500))
    );
    const deleteGameIds = new Set<string>(
      oldGameIds.map((id) => sanitizeFirestoreId(id, 'game'))
    );
    existingGamesSnap.forEach((d) => deleteGameIds.add(d.id));
    const nextGameDocIds = new Set(nextGames.map((g) => toSavedGamePayload(uid, g).id));

    const ops: Array<{ type: 'delete' | 'set'; col: string; id: string; data?: Record<string, unknown> }> = [];
    for (const id of deleteGameIds) {
      if (!nextGameDocIds.has(id)) {
        ops.push({ type: 'delete', col: `users/${uid}/savedGames`, id });
      }
    }
    for (const id of oldBolaoIds) ops.push({ type: 'delete', col: `users/${uid}/boloes`, id: sanitizeFirestoreId(id, 'bolao') });
    for (const id of oldDrawIds) ops.push({ type: 'delete', col: `users/${uid}/drawHistory`, id: sanitizeFirestoreId(id, 'draw') });

    for (const g of nextGames) {
      const p = toSavedGamePayload(uid, g);
      if ((p.data.nums as number[]).length >= 1) ops.push({ type: 'set', col: `users/${uid}/savedGames`, id: p.id, data: p.data });
    }
    for (const b of nextBoloes) {
      const p = toBolaoPayload(uid, b);
      ops.push({ type: 'set', col: `users/${uid}/boloes`, id: p.id, data: p.data });
    }
    for (const d of nextDraws) {
      const p = toDrawPayload(uid, d);
      if ((p.data.dezenas as number[]).length >= 1) ops.push({ type: 'set', col: `users/${uid}/drawHistory`, id: p.id, data: p.data });
    }

    for (let i = 0; i < ops.length; i += 400) {
      const chunk = ops.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, op.col, op.id);
        if (op.type === 'delete') batch.delete(ref);
        else if (op.data) batch.set(ref, op.data);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/* ---------- LOTO 85 INTELIGENTE CLOUD SYNC ---------- */

export async function cloudSaveLoto85Analysis(
  uid: string,
  analysis: Loto85SavedAnalysis
): Promise<void> {
  const payload = toLoto85AnalysisPayload(uid, analysis);
  const sel = payload.data.selected85 as number[];
  const elim = payload.data.eliminated15 as number[];
  if (sel.length !== 85 || elim.length !== 15) return;
  const path = `users/${uid}/loto85Analyses/${payload.id}`;
  try {
    await setDoc(doc(db, `users/${uid}/loto85Analyses`, payload.id), payload.data);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function cloudDeleteLoto85Analysis(uid: string, id: string): Promise<void> {
  const safeId = sanitizeFirestoreId(id, 'l85');
  const colPath = `users/${uid}/loto85Analyses`;
  const path = `${colPath}/${safeId}`;
  try {
    await deleteDoc(doc(db, colPath, safeId));
    if (id && id !== safeId && !id.includes('/')) {
      await deleteDoc(doc(db, colPath, id)).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function flushPendingLoto85Deletes(uid: string): Promise<string[]> {
  const pending = readPendingDeleteLoto85Ids();
  if (pending.size === 0) return [];
  const colPath = `users/${uid}/loto85Analyses`;
  const ids = Array.from(pending);
  try {
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        if (!id.includes('/')) {
          batch.delete(doc(db, colPath, sanitizeFirestoreId(id, 'l85')));
        }
      }
      await batch.commit();
    }
    removePendingDeleteLoto85Ids(ids);
    return ids;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, colPath);
  }
}

