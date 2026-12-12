import {
  collection,
  deleteDoc,
  doc,
  getDocs,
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
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

function parseSavedGameDoc(raw: Record<string, unknown>): SavedGame | null {
  if (typeof raw.id !== 'string' || typeof raw.titulo !== 'string') return null;
  const nums = sanitizeNums(raw.nums, 100);
  if (nums.length === 0) return null;
  const origem = VALID_ORIGINS.has(raw.origem as SavedGameOrigin)
    ? (raw.origem as SavedGameOrigin)
    : 'manual';
  return {
    id: raw.id,
    titulo: raw.titulo,
    origem,
    nums,
    nota: typeof raw.nota === 'string' && raw.nota ? raw.nota : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function parseLotofacilGameDoc(raw: Record<string, unknown>): LotofacilSavedGame | null {
  if (typeof raw.id !== 'string' || typeof raw.titulo !== 'string') return null;
  const nums = sanitizeNums(raw.nums, 23, 1, 25);
  if (nums.length < 15 || nums.length > 23) return null;
  const origin = VALID_LOTOFACIL_ORIGINS.has(raw.origin as LotofacilGameOrigin)
    ? (raw.origin as LotofacilGameOrigin)
    : 'lotinha';
  return {
    id: raw.id,
    titulo: raw.titulo,
    nums,
    stake: typeof raw.stake === 'number' && Number.isFinite(raw.stake) ? raw.stake : 1,
    origin,
    nota: typeof raw.nota === 'string' && raw.nota ? raw.nota : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function parseMegaSenaGameDoc(raw: Record<string, unknown>): MegaSenaCloudRecord | null {
  if (typeof raw.id !== 'string' || typeof raw.titulo !== 'string') return null;
  const nums = sanitizeNums(raw.nums, 45, 1, 60);
  if (nums.length < 6 || nums.length > 45) return null;
  const kind: 'oficial' | 'alternativa' =
    raw.kind === 'alternativa' ? 'alternativa' : 'oficial';
  const origin = VALID_MEGASENA_ORIGINS.has(raw.origin as MegaSenaOfficialOrigin)
    ? (raw.origin as MegaSenaOfficialOrigin)
    : undefined;
  return {
    id: raw.id,
    titulo: raw.titulo,
    nums,
    stake: typeof raw.stake === 'number' && Number.isFinite(raw.stake) ? raw.stake : 5,
    kind,
    origin,
    nota: typeof raw.nota === 'string' && raw.nota ? raw.nota : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function parseBolaoDoc(raw: Record<string, unknown>): BolaoRecord | null {
  if (typeof raw.id !== 'string' || typeof raw.titulo !== 'string') return null;
  const modalidade = VALID_MODALITIES.has(raw.modalidade as LotteryModality)
    ? (raw.modalidade as LotteryModality)
    : undefined;
  return {
    id: raw.id,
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

function parseDrawDoc(raw: Record<string, unknown>): DrawRecord | null {
  if (typeof raw.id !== 'string' || typeof raw.label !== 'string') return null;
  const dezenas = sanitizeNums(raw.dezenas, 30);
  if (dezenas.length === 0) return null;
  const origem = VALID_DRAW_ORIGINS.has(raw.origem as DrawRecord['origem'])
    ? (raw.origem as DrawRecord['origem'])
    : 'manual';
  return {
    id: raw.id,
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

export function subscribeUserCloudData(
  uid: string,
  callbacks: {
    onSavedGames: (games: SavedGame[]) => void;
    onBoloes: (boloes: BolaoRecord[]) => void;
    onDrawHistory: (draws: DrawRecord[]) => void;
    onLotofacilGames?: (games: LotofacilSavedGame[]) => void;
    onMegaSenaGames?: (official: MegaSenaSavedGame[], alternativa: MegaSenaAltSavedGame[]) => void;
    onError: (err: unknown) => void;
  }
): Unsubscribe {
  const gamesPath = `users/${uid}/savedGames`;
  const boloesPath = `users/${uid}/boloes`;
  const drawsPath = `users/${uid}/drawHistory`;
  const lotofacilPath = `users/${uid}/lotofacilGames`;
  const megaSenaPath = `users/${uid}/megaSenaGames`;

  const unsubGames = onSnapshot(
    query(collection(db, gamesPath), where('userId', '==', uid), limit(300)),
    (snap) => {
      const items: SavedGame[] = [];
      snap.forEach((docSnap) => {
        const parsed = parseSavedGameDoc(docSnap.data() as Record<string, unknown>);
        if (parsed) items.push(parsed);
      });
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      callbacks.onSavedGames(items);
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
        const parsed = parseBolaoDoc(docSnap.data() as Record<string, unknown>);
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
        const parsed = parseDrawDoc(docSnap.data() as Record<string, unknown>);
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
            const parsed = parseLotofacilGameDoc(docSnap.data() as Record<string, unknown>);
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
            const parsed = parseMegaSenaGameDoc(docSnap.data() as Record<string, unknown>);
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

  return () => {
    unsubGames();
    unsubBoloes();
    unsubDraws();
    unsubLotofacil?.();
    unsubMegaSena?.();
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
  }
): Promise<{ uploadedGames: number; uploadedBoloes: number; uploadedDraws: number }> {
  const gamesPath = `users/${uid}/savedGames`;
  const boloesPath = `users/${uid}/boloes`;
  const drawsPath = `users/${uid}/drawHistory`;
  const lotofacilPath = `users/${uid}/lotofacilGames`;
  const megaSenaPath = `users/${uid}/megaSenaGames`;

  let uploadedGames = 0;
  let uploadedBoloes = 0;
  let uploadedDraws = 0;

  try {
    const [cloudGamesSnap, cloudBoloesSnap, cloudDrawsSnap, cloudLfSnap, cloudMsSnap] =
      await Promise.all([
        getDocs(query(collection(db, gamesPath), where('userId', '==', uid), limit(300))),
        getDocs(query(collection(db, boloesPath), where('userId', '==', uid), limit(150))),
        getDocs(query(collection(db, drawsPath), where('userId', '==', uid), limit(150))),
        getDocs(query(collection(db, lotofacilPath), where('userId', '==', uid), limit(300))),
        getDocs(query(collection(db, megaSenaPath), where('userId', '==', uid), limit(300))),
      ]);

    const existingGameIds = new Set<string>();
    const existingGameSigs = new Set<string>();
    cloudGamesSnap.forEach((d) => {
      existingGameIds.add(d.id);
      const parsed = parseSavedGameDoc(d.data() as Record<string, unknown>);
      if (parsed) existingGameSigs.add(parsed.nums.join(','));
    });

    const existingBolaoIds = new Set<string>();
    cloudBoloesSnap.forEach((d) => existingBolaoIds.add(d.id));

    const existingDrawKeys = new Set<string>();
    cloudDrawsSnap.forEach((d) => {
      existingDrawKeys.add(`id:${d.id}`);
      const parsed = parseDrawDoc(d.data() as Record<string, unknown>);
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
      const parsed = parseLotofacilGameDoc(d.data() as Record<string, unknown>);
      if (parsed) existingLfSigs.add(`${parsed.nums.join(',')}|${parsed.stake}`);
    });

    const existingMsIds = new Set<string>();
    const existingMsSigs = new Set<string>();
    cloudMsSnap.forEach((d) => {
      existingMsIds.add(d.id);
      const parsed = parseMegaSenaGameDoc(d.data() as Record<string, unknown>);
      if (parsed) existingMsSigs.add(`${parsed.kind}|${parsed.nums.join(',')}|${parsed.stake}`);
    });

    const pendingWrites: Array<{ path: string; id: string; data: Record<string, unknown> }> = [];

    for (const g of localSavedGames) {
      const payload = toSavedGamePayload(uid, g);
      if (payload.data && (payload.data.nums as number[]).length >= 1) {
        const sig = (payload.data.nums as number[]).join(',');
        if (!existingGameIds.has(payload.id) && !existingGameSigs.has(sig)) {
          existingGameIds.add(payload.id);
          existingGameSigs.add(sig);
          pendingWrites.push({ path: gamesPath, id: payload.id, data: payload.data });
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

    for (let i = 0; i < pendingWrites.length; i += 400) {
      const chunk = pendingWrites.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.set(doc(db, item.path, item.id), item.data);
      }
      await batch.commit();
    }

    return { uploadedGames, uploadedBoloes, uploadedDraws };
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
  const path = `users/${uid}/savedGames/${safeId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/savedGames`, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function cloudClearAllSavedGames(uid: string, ids: string[]): Promise<void> {
  const path = `users/${uid}/savedGames`;
  try {
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, path, sanitizeFirestoreId(id, 'game')));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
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
    const ops: Array<{ type: 'delete' | 'set'; col: string; id: string; data?: Record<string, unknown> }> = [];
    for (const id of oldGameIds) ops.push({ type: 'delete', col: `users/${uid}/savedGames`, id: sanitizeFirestoreId(id, 'game') });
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
