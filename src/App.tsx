import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BarChart3,
  Bookmark,
  CheckSquare,
  Cloud,
  CloudOff,
  Grid2x2,
  Layers,
  ShieldAlert,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { auth, signInWithGooglePopup, signOutFromCloud } from './firebase';
import {
  cloudClearAllSavedGames,
  cloudClearDraws,
  cloudDeleteBolao,
  cloudDeleteDraw,
  cloudDeleteSavedGame,
  cloudReplaceAllData,
  cloudSaveBolao,
  cloudSaveDraw,
  cloudSaveGames,
  cloudUpdateSavedGame,
  mergeLocalDataToCloud,
  subscribeUserCloudData,
} from './utils/cloudSync';
import { AnalisadorTab } from './components/AnalisadorTab';
import { AlternativaTab } from './components/AlternativaTab';
import { ZeroPontosTab } from './components/ZeroPontosTab';
import { ConferidorTab } from './components/ConferidorTab';
import { FechamentoTab } from './components/FechamentoTab';
import { FillTicketModal } from './components/FillTicketModal';
import { Pontos19Tab } from './components/Pontos19Tab';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SalvosTab } from './components/SalvosTab';
import { Toast } from './components/Toast';
import { VolanteTab } from './components/VolanteTab';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import type { HistoricalDraw } from './utils/analyzer';
import type { LotomaniaBackupPayload, ParsedTextGame } from './utils/backup';
import { buildBackupJSON, downloadFile } from './utils/backup';
import {
  readCachedOfficialHistory,
  writeCachedOfficialHistory,
} from './utils/historyCache';
import type {
  BolaoRecord,
  DrawRecord,
  FechamentoGame,
  FechamentoPresetId,
  FechamentoResult,
  GeneratorFilters,
  GradeMode,
  SavedGame,
  SavedGameOrigin,
  TabId,
  TicketFillItem,
  ToastKind,
  ToastMessage,
  VolanteBrushMode,
  VolanteLoadMeta,
  VolanteSourceMeta,
} from './types/lotomania';
import {
  BET_SIZE,
  DEFAULT_BET_PRICE,
  DEFAULT_GENERATOR_FILTERS,
  DRAW_SIZE,
  TOTAL_NUMBERS,
  allQuadrantIndices,
  completarRestante,
  formatNum,
  gerarJogoEquilibrado,
  gerarNosQuadrantes,
  getEspelho,
  getPresetById,
  montarFechamento,
} from './utils/lotomania';

const STORAGE_SAVED_KEY = 'lotomania_saved_games_v1';
const STORAGE_FECHAMENTO_KEY = 'lotomania_fechamento_v2';
const STORAGE_FECHAMENTO_LEGACY_KEY = 'lotomania_fechamento_v1';
const STORAGE_VOLANTE_KEY = 'lotomania_volante_v1';
const STORAGE_VOLANTE_TARGET_KEY = 'lotomania_volante_target_v1';
const STORAGE_VOLANTE_SOURCE_KEY = 'lotomania_volante_source_v1';
const STORAGE_FIXED_KEY = 'lotomania_fixed_v1';
const STORAGE_EXCLUDED_KEY = 'lotomania_excluded_v1';
const STORAGE_HISTORY_KEY = 'lotomania_draw_history_v1';
const STORAGE_PRICE_KEY = 'lotomania_bet_price_v1';
const STORAGE_BOLOES_KEY = 'lotomania_boloes_v1';
const STORAGE_FILTERS_KEY = 'lotomania_gen_filters_v1';

const VALID_PRESETS = new Set<FechamentoPresetId>([
  '55-11',
  '60-6',
  '65-13',
  '70-7',
  '70-21',
  '75-30',
]);

function isValidNumberArray(arr: unknown, maxLen: number): arr is number[] {
  return (
    Array.isArray(arr) &&
    arr.length <= maxLen &&
    arr.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 99)
  );
}

function readStoredNumberSet(key: string, maxLen: number): Set<number> {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidNumberArray(parsed, maxLen)) {
        return new Set(parsed);
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return new Set();
}

function readStoredVolante(): Set<number> {
  try {
    const raw = localStorage.getItem(STORAGE_VOLANTE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidNumberArray(parsed, TOTAL_NUMBERS)) {
        return new Set(parsed);
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return new Set(gerarJogoEquilibrado().nums);
}

function readStoredVolanteTarget(fallbackSize: number): number {
  try {
    const raw = localStorage.getItem(STORAGE_VOLANTE_TARGET_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= TOTAL_NUMBERS) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return fallbackSize >= 1 && fallbackSize <= TOTAL_NUMBERS ? fallbackSize : BET_SIZE;
}

const VALID_SAVED_ORIGINS = new Set<SavedGameOrigin>([
  'principal',
  'espelho',
  'fechamento',
  'manual',
]);

function readStoredVolanteSource(): VolanteSourceMeta | null {
  try {
    const raw = localStorage.getItem(STORAGE_VOLANTE_SOURCE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VolanteSourceMeta>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.titulo === 'string' &&
      parsed.titulo.trim() &&
      typeof parsed.origemLabel === 'string' &&
      parsed.origemLabel.trim()
    ) {
      const saveOrigin: SavedGameOrigin =
        parsed.saveOrigin && VALID_SAVED_ORIGINS.has(parsed.saveOrigin)
          ? parsed.saveOrigin
          : 'principal';
      return {
        titulo: parsed.titulo.trim(),
        origemLabel: parsed.origemLabel.trim(),
        saveOrigin,
        nota: typeof parsed.nota === 'string' && parsed.nota.trim() ? parsed.nota.trim() : undefined,
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return null;
}

function readStoredSavedGames(): SavedGame[] {
  try {
    const raw = localStorage.getItem(STORAGE_SAVED_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is SavedGame =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as SavedGame).id === 'string' &&
            typeof (item as SavedGame).titulo === 'string' &&
            isValidNumberArray((item as SavedGame).nums, TOTAL_NUMBERS) &&
            (item as SavedGame).nums.length >= 1
        );
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return [];
}

function readStoredFechamento(): FechamentoResult | null {
  try {
    const raw = localStorage.getItem(STORAGE_FECHAMENTO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FechamentoResult>;
      if (
        parsed &&
        parsed.presetId &&
        VALID_PRESETS.has(parsed.presetId) &&
        Array.isArray(parsed.dezenasEscolhidas) &&
        Array.isArray(parsed.grupos) &&
        Array.isArray(parsed.jogos)
      ) {
        return parsed as FechamentoResult;
      }
    }
    // Migrate legacy v1 60-number fechamento if present
    const legacyRaw = localStorage.getItem(STORAGE_FECHAMENTO_LEGACY_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (
        legacy &&
        Array.isArray(legacy.dezenas60) &&
        Array.isArray(legacy.grupos) &&
        Array.isArray(legacy.jogos)
      ) {
        return {
          presetId: '60-6',
          dezenasEscolhidas: legacy.dezenas60,
          grupos: legacy.grupos,
          jogos: legacy.jogos,
          createdAt: legacy.createdAt ?? new Date().toISOString(),
        };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return null;
}

function readCachedLatestOfficialDraw(): DrawRecord | null {
  const cached = readCachedOfficialHistory();
  const top = cached?.draws[0];
  if (!top || top.dezenas.length !== DRAW_SIZE) return null;
  return {
    id: `official-${top.concurso}`,
    concurso: top.concurso,
    label: `Concurso ${top.concurso}`,
    data: top.data,
    dezenas: [...top.dezenas].sort((a, b) => a - b),
    origem: 'oficial',
    fonte: cached.fonte,
    savedAt: cached.atualizadoEm || new Date().toISOString(),
  };
}

function readStoredHistory(): DrawRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is DrawRecord =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as DrawRecord).id === 'string' &&
            typeof (item as DrawRecord).label === 'string' &&
            isValidNumberArray((item as DrawRecord).dezenas, DRAW_SIZE) &&
            (item as DrawRecord).dezenas.length === DRAW_SIZE
        );
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return [];
}

function readStoredPrice(): number {
  try {
    const raw = localStorage.getItem(STORAGE_PRICE_KEY);
    if (raw) {
      const n = Number.parseFloat(raw);
      if (Number.isFinite(n) && n > 0 && n <= 1000) return n;
    }
  } catch {
    // ignore
  }
  return DEFAULT_BET_PRICE;
}

function readStoredBoloes(): BolaoRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_BOLOES_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is BolaoRecord =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as BolaoRecord).id === 'string' &&
            typeof (item as BolaoRecord).titulo === 'string' &&
            typeof (item as BolaoRecord).jogosCount === 'number' &&
            Number.isFinite((item as BolaoRecord).jogosCount) &&
            typeof (item as BolaoRecord).valorAposta === 'number' &&
            Number.isFinite((item as BolaoRecord).valorAposta) &&
            typeof (item as BolaoRecord).premioRecebido === 'number' &&
            Number.isFinite((item as BolaoRecord).premioRecebido) &&
            Array.isArray((item as BolaoRecord).participantes)
        );
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return [];
}

function readStoredFilters(): GeneratorFilters {
  try {
    const raw = localStorage.getItem(STORAGE_FILTERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GeneratorFilters>;
      if (parsed && typeof parsed === 'object') {
        const d = DEFAULT_GENERATOR_FILTERS;
        const clamp = (v: unknown, min: number, max: number, fb: number) =>
          typeof v === 'number' && Number.isFinite(v)
            ? Math.max(min, Math.min(max, Math.round(v)))
            : fb;
        const paresMin = clamp(parsed.paresMin, 0, 50, d.paresMin);
        const paresMax = Math.max(paresMin, clamp(parsed.paresMax, 0, 50, d.paresMax));
        const somaMin = clamp(parsed.somaMin, 1225, 3725, d.somaMin);
        const somaMax = Math.max(somaMin, clamp(parsed.somaMax, 1225, 3725, d.somaMax));
        const molduraMin = clamp(parsed.molduraMin, 0, 36, d.molduraMin);
        const molduraMax = Math.max(
          molduraMin,
          clamp(parsed.molduraMax, 0, 36, d.molduraMax)
        );
        const repetidasMin = clamp(parsed.repetidasMin, 0, 20, d.repetidasMin);
        const repetidasMax = Math.max(
          repetidasMin,
          clamp(parsed.repetidasMax, 0, 20, d.repetidasMax)
        );
        return {
          enabled: Boolean(parsed.enabled),
          paresMin,
          paresMax,
          somaMin,
          somaMax,
          molduraMin,
          molduraMax,
          maxSequencia: clamp(parsed.maxSequencia, 2, 20, d.maxSequencia),
          useRepetidas: Boolean(parsed.useRepetidas),
          repetidasMin,
          repetidasMax,
        };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return DEFAULT_GENERATOR_FILTERS;
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('volante');
  const [selected, setSelected] = useState<Set<number>>(() => readStoredVolante());
  const [volanteTarget, setVolanteTarget] = useState<number>(() =>
    readStoredVolanteTarget(selected.size)
  );
  const [volanteSourceMeta, setVolanteSourceMeta] = useState<VolanteSourceMeta | null>(() =>
    readStoredVolanteSource()
  );
  const [fixed, setFixed] = useState<Set<number>>(() =>
    readStoredNumberSet(STORAGE_FIXED_KEY, TOTAL_NUMBERS)
  );
  const [excluded, setExcluded] = useState<Set<number>>(() =>
    readStoredNumberSet(STORAGE_EXCLUDED_KEY, TOTAL_NUMBERS - 1)
  );
  const [gradeMode, setGradeMode] = useState<GradeMode>(2);
  const [flaggedQuads, setFlaggedQuads] = useState<Set<number>>(() =>
    allQuadrantIndices(2)
  );
  const [fechamento, setFechamento] = useState<FechamentoResult | null>(() =>
    readStoredFechamento()
  );
  const [savedGames, setSavedGames] = useState<SavedGame[]>(() =>
    readStoredSavedGames()
  );
  const [drawHistory, setDrawHistory] = useState<DrawRecord[]>(() =>
    readStoredHistory()
  );
  const [betPrice, setBetPrice] = useState<number>(() => readStoredPrice());
  const [boloes, setBoloes] = useState<BolaoRecord[]>(() => readStoredBoloes());
  const [generatorFilters, setGeneratorFilters] = useState<GeneratorFilters>(() =>
    readStoredFilters()
  );
  const [ticketGuide, setTicketGuide] = useState<{
    items: TicketFillItem[];
    initialIndex: number;
  } | null>(null);

  const isOnline = useOnlineStatus();
  const [latestOfficialDraw, setLatestOfficialDraw] = useState<DrawRecord | null>(() =>
    readCachedLatestOfficialDraw()
  );
  const [isRefreshingLatestDraw, setIsRefreshingLatestDraw] = useState(false);

  const [drawInput, setDrawInput] = useState('');
  const [checkedDraw, setCheckedDraw] = useState<number[] | null>(null);
  const [activeDrawMeta, setActiveDrawMeta] = useState<DrawRecord | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const latestOfficialRef = useRef<DrawRecord | null>(latestOfficialDraw);
  latestOfficialRef.current = latestOfficialDraw;
  const savedGamesRef = useRef<SavedGame[]>(savedGames);
  savedGamesRef.current = savedGames;
  const boloesRef = useRef<BolaoRecord[]>(boloes);
  boloesRef.current = boloes;
  const drawHistoryRef = useRef<DrawRecord[]>(drawHistory);
  drawHistoryRef.current = drawHistory;
  const mergedUidRef = useRef<string | null>(null);

  const notify = useCallback((text: string, kind: ToastKind = 'info') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), text, kind });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (!user) {
        mergedUidRef.current = null;
        setIsCloudSyncing(false);
      }
    });
    return unsub;
  }, []);

  const cloudUid = cloudUser?.uid ?? null;

  useEffect(() => {
    if (!authReady || !cloudUid) return;
    let active = true;
    setIsCloudSyncing(true);

    const runInitialMerge = async () => {
      if (mergedUidRef.current !== cloudUid) {
        mergedUidRef.current = cloudUid;
        try {
          const res = await mergeLocalDataToCloud(
            cloudUid,
            savedGamesRef.current,
            boloesRef.current,
            drawHistoryRef.current
          );
          if (active && res.uploadedGames > 0) {
            notify(
              `${res.uploadedGames} jogo(s) deste dispositivo enviado(s) para a nuvem.`,
              'success'
            );
          }
        } catch (err) {
          console.error('Erro ao mesclar dados locais com a nuvem:', err);
        }
      }
    };

    void runInitialMerge();

    let firstGamesSnapshot = true;
    const unsubCloud = subscribeUserCloudData(cloudUid, {
      onSavedGames: (games) => {
        if (!active) return;
        setSavedGames(games);
        if (firstGamesSnapshot) {
          firstGamesSnapshot = false;
          setIsCloudSyncing(false);
        }
      },
      onBoloes: (cloudBoloes) => {
        if (!active) return;
        setBoloes(cloudBoloes);
      },
      onDrawHistory: (cloudDraws) => {
        if (!active) return;
        setDrawHistory(cloudDraws);
      },
      onError: (err) => {
        if (!active) return;
        setIsCloudSyncing(false);
        console.error('Erro na sincronização em tempo real:', err);
      },
    });

    return () => {
      active = false;
      unsubCloud();
    };
  }, [authReady, cloudUid, notify]);

  const handleSignInCloud = useCallback(async () => {
    setIsAuthLoading(true);
    try {
      const user = await signInWithGooglePopup();
      notify(
        `Conectado como ${user.email ?? user.displayName ?? 'usuário'}. Seus jogos agora sincronizam entre navegador, app e desktop.`,
        'success'
      );
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        notify('Login cancelado.', 'info');
      } else if (code === 'auth/popup-blocked') {
        notify(
          'O navegador bloqueou a janela de login. Permita pop-ups para conectar sua conta.',
          'warning'
        );
      } else {
        notify('Não foi possível conectar sua conta agora. Tente novamente.', 'warning');
      }
    } finally {
      setIsAuthLoading(false);
    }
  }, [notify]);

  const handleSignOutCloud = useCallback(async () => {
    setIsAuthLoading(true);
    try {
      await signOutFromCloud();
      notify('Conta desconectada. Seus jogos continuam salvos localmente offline.', 'info');
    } catch {
      notify('Não foi possível desconectar agora.', 'warning');
    } finally {
      setIsAuthLoading(false);
    }
  }, [notify]);

  const handleForceSyncCloud = useCallback(async () => {
    if (!cloudUid) return;
    if (!isOnline) {
      notify('Você está offline. A sincronização ocorrerá automaticamente ao reconectar.', 'warning');
      return;
    }
    setIsCloudSyncing(true);
    try {
      const res = await mergeLocalDataToCloud(
        cloudUid,
        savedGamesRef.current,
        boloesRef.current,
        drawHistoryRef.current
      );
      notify(
        res.uploadedGames > 0
          ? `Sincronizado! +${res.uploadedGames} jogo(s) enviado(s) para a nuvem.`
          : 'Tudo sincronizado entre navegador online, app e desktop.',
        'success'
      );
    } catch {
      notify('Não foi possível verificar a sincronização agora.', 'warning');
    } finally {
      setIsCloudSyncing(false);
    }
  }, [cloudUid, isOnline, notify]);

  const handleRefreshLatestDraw = useCallback(
    async (showToast = true) => {
      if (!isOnline) {
        if (showToast) {
          notify('Você está offline. Exibindo o último concurso salvo localmente.', 'warning');
        }
        return;
      }
      setIsRefreshingLatestDraw(true);
      try {
        const res = await fetch(`/api/lotomania/resultado?refresh=1&_t=${Date.now()}`, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        const data = await res.json().catch(() => null);
        if (
          !res.ok ||
          !data ||
          typeof data.concurso !== 'number' ||
          !Array.isArray(data.dezenas) ||
          data.dezenas.length !== DRAW_SIZE
        ) {
          if (showToast) {
            notify('Não foi possível atualizar o último concurso agora.', 'warning');
          }
          return;
        }
        const sorted: number[] = data.dezenas
          .map((n: unknown) => Number(n))
          .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 99)
          .sort((a: number, b: number) => a - b);
        if (sorted.length !== DRAW_SIZE) return;

        const nowIso = new Date().toISOString();
        const prevConcurso = latestOfficialRef.current?.concurso ?? 0;
        const fresh: DrawRecord = {
          id: `official-${data.concurso}`,
          concurso: data.concurso,
          label: `Concurso ${data.concurso}`,
          data: typeof data.data === 'string' ? data.data : '',
          dezenas: sorted,
          acumulado: Boolean(data.acumulado),
          valorEstimadoProximo:
            typeof data.valorEstimadoProximo === 'number'
              ? data.valorEstimadoProximo
              : null,
          proximoConcurso:
            typeof data.proximoConcurso === 'number' ? data.proximoConcurso : null,
          origem: 'oficial',
          fonte: typeof data.fonte === 'string' ? data.fonte : 'Resultado oficial Caixa',
          savedAt: nowIso,
        };

        setLatestOfficialDraw((curr) =>
          curr && curr.concurso !== null && curr.concurso > (fresh.concurso ?? 0)
            ? curr
            : fresh
        );

        // Keep shared official history cache in sync if this draw is newer
        const cached = readCachedOfficialHistory();
        if (cached && cached.draws.length > 0 && cached.draws[0].concurso < data.concurso) {
          writeCachedOfficialHistory(
            [{ concurso: data.concurso, data: fresh.data, dezenas: sorted }, ...cached.draws],
            cached.fonte,
            nowIso
          );
        }

        if (showToast) {
          const isNew = prevConcurso > 0 && data.concurso > prevConcurso;
          notify(
            isNew
              ? `Último concurso atualizado: ${data.concurso}${fresh.data ? ` (${fresh.data})` : ''}.`
              : `Volante já está no último concurso: ${data.concurso}${fresh.data ? ` (${fresh.data})` : ''}.`,
            'success'
          );
        }
      } catch {
        if (showToast) {
          notify('Falha de conexão ao buscar o último concurso.', 'warning');
        }
      } finally {
        setIsRefreshingLatestDraw(false);
      }
    },
    [isOnline, notify]
  );

  // Sync latest official draw automatically on mount / reconnect
  useEffect(() => {
    if (isOnline) {
      void handleRefreshLatestDraw(false);
    }
  }, [isOnline, handleRefreshLatestDraw]);

  // Also pick up any newer draw cached by Analisador / 19 pontos when returning to Volante or Salvos
  useEffect(() => {
    if (activeTab !== 'volante' && activeTab !== 'salvos') return;
    const fromCache = readCachedLatestOfficialDraw();
    if (!fromCache || fromCache.concurso === null) return;
    setLatestOfficialDraw((curr) =>
      !curr || curr.concurso === null || fromCache.concurso! > curr.concurso
        ? fromCache
        : curr
    );
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_VOLANTE_KEY,
        JSON.stringify(Array.from(selected).sort((a, b) => a - b))
      );
    } catch {
      // ignore quota errors
    }
  }, [selected]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_VOLANTE_TARGET_KEY, String(volanteTarget));
    } catch {
      // ignore quota errors
    }
  }, [volanteTarget]);

  useEffect(() => {
    try {
      if (volanteSourceMeta) {
        localStorage.setItem(
          STORAGE_VOLANTE_SOURCE_KEY,
          JSON.stringify(volanteSourceMeta)
        );
      } else {
        localStorage.removeItem(STORAGE_VOLANTE_SOURCE_KEY);
      }
    } catch {
      // ignore quota errors
    }
  }, [volanteSourceMeta]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_FIXED_KEY,
        JSON.stringify(Array.from(fixed).sort((a, b) => a - b))
      );
    } catch {
      // ignore
    }
  }, [fixed]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_EXCLUDED_KEY,
        JSON.stringify(Array.from(excluded).sort((a, b) => a - b))
      );
    } catch {
      // ignore
    }
  }, [excluded]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(savedGames));
    } catch {
      // ignore
    }
  }, [savedGames]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(drawHistory));
    } catch {
      // ignore
    }
  }, [drawHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PRICE_KEY, String(betPrice));
    } catch {
      // ignore
    }
  }, [betPrice]);

  useEffect(() => {
    try {
      if (fechamento) {
        localStorage.setItem(STORAGE_FECHAMENTO_KEY, JSON.stringify(fechamento));
      } else {
        localStorage.removeItem(STORAGE_FECHAMENTO_KEY);
      }
    } catch {
      // ignore
    }
  }, [fechamento]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_BOLOES_KEY, JSON.stringify(boloes));
    } catch {
      // ignore
    }
  }, [boloes]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_FILTERS_KEY, JSON.stringify(generatorFilters));
    } catch {
      // ignore
    }
  }, [generatorFilters]);

  const handleCopyText = useCallback(
    async (text: string, label = 'Dezenas copiadas para a área de transferência.') => {
      const ok = await copyToClipboard(text);
      if (ok) {
        notify(label, 'success');
      } else {
        notify(
          'Não foi possível copiar automaticamente. Selecione os números manualmente.',
          'warning'
        );
      }
    },
    [notify]
  );

  const handleChangeVolanteTarget = useCallback((nextTarget: number) => {
    if (!Number.isFinite(nextTarget)) return;
    const clamped = Math.max(1, Math.min(TOTAL_NUMBERS, Math.round(nextTarget)));
    setVolanteTarget(clamped);
  }, []);

  const handleTrimToTarget = useCallback(() => {
    if (selected.size <= volanteTarget) return;
    if (fixed.size > volanteTarget) {
      notify(
        `Você tem ${fixed.size} dezenas fixas, acima da meta de ${volanteTarget}. Destrave fixas primeiro.`,
        'warning'
      );
      return;
    }
    const fixedKeep = Array.from(selected).filter((n) => fixed.has(n));
    const removable = Array.from(selected)
      .filter((n) => !fixed.has(n))
      .sort((a, b) => a - b);
    const keepCount = volanteTarget - fixedKeep.length;
    const next = new Set([...fixedKeep, ...removable.slice(0, keepCount)]);
    const removed = selected.size - next.size;
    setSelected(next);
    notify(
      `${removed} ${removed === 1 ? 'dezena removida' : 'dezenas removidas'} para ajustar a ${volanteTarget}.`,
      'info'
    );
  }, [selected, fixed, volanteTarget, notify]);

  const handleCellClick = useCallback(
    (n: number, mode: VolanteBrushMode) => {
      if (mode === 'normal') {
        if (excluded.has(n)) {
          notify(
            `Dezena ${formatNum(n)} está excluída. Mude para "Excluir" para liberá-la.`,
            'warning'
          );
          return;
        }
        if (fixed.has(n)) {
          notify(
            `Dezena ${formatNum(n)} está fixada. Mude para "Fixar" para destravá-la.`,
            'info'
          );
          return;
        }
        const next = new Set(selected);
        if (next.has(n)) {
          next.delete(n);
          setSelected(next);
          return;
        }
        next.add(n);
        setSelected(next);
        if (next.size > volanteTarget) {
          setVolanteTarget(next.size);
        }
        return;
      }

      if (mode === 'fixar') {
        if (fixed.has(n)) {
          setFixed((prev) => {
            const next = new Set(prev);
            next.delete(n);
            return next;
          });
          return;
        }
        if (fixed.size >= TOTAL_NUMBERS) {
          notify('Todas as 100 dezenas já estão fixadas.', 'warning');
          return;
        }
        if (excluded.has(n)) {
          setExcluded((prev) => {
            const next = new Set(prev);
            next.delete(n);
            return next;
          });
        }
        const nextFixed = new Set(fixed);
        nextFixed.add(n);
        setFixed(nextFixed);

        if (!selected.has(n)) {
          const nextSel = new Set(selected);
          nextSel.add(n);
          setSelected(nextSel);
          if (nextSel.size > volanteTarget) {
            setVolanteTarget(nextSel.size);
          }
        }
        return;
      }

      // mode === 'excluir'
      if (excluded.has(n)) {
        setExcluded((prev) => {
          const next = new Set(prev);
          next.delete(n);
          return next;
        });
        return;
      }
      if (excluded.size >= TOTAL_NUMBERS - 1) {
        notify(
          'Limite de 99 dezenas excluídas atingido (é necessária ao menos 1 livre).',
          'warning'
        );
        return;
      }
      setExcluded((prev) => {
        const next = new Set(prev);
        next.add(n);
        return next;
      });
      if (fixed.has(n)) {
        setFixed((prev) => {
          const next = new Set(prev);
          next.delete(n);
          return next;
        });
      }
      setSelected((prev) => {
        if (!prev.has(n)) return prev;
        const next = new Set(prev);
        next.delete(n);
        return next;
      });
    },
    [selected, volanteTarget, fixed, excluded, notify]
  );

  const handleClearLocks = useCallback(() => {
    setFixed(new Set());
    setExcluded(new Set());
    notify('Todas as dezenas fixas e excluídas foram liberadas.', 'info');
  }, [notify]);

  const handleChangeGrade = useCallback((mode: GradeMode) => {
    setGradeMode(mode);
    setFlaggedQuads(allQuadrantIndices(mode));
  }, []);

  const handleToggleQuad = useCallback((q: number) => {
    setFlaggedQuads((prev) => {
      const next = new Set(prev);
      if (next.has(q)) next.delete(q);
      else next.add(q);
      return next;
    });
  }, []);

  const handleSetAllQuads = useCallback(
    (checked: boolean) => {
      setFlaggedQuads(checked ? allQuadrantIndices(gradeMode) : new Set());
    },
    [gradeMode]
  );

  const handleGenerateInQuads = useCallback(() => {
    const res = gerarNosQuadrantes(
      flaggedQuads,
      gradeMode,
      fixed,
      excluded,
      volanteTarget
    );
    if (!res.ok) {
      notify(res.error, 'warning');
      return;
    }
    setSelected(new Set(res.nums));
    setVolanteSourceMeta(null);
    const lockNote =
      fixed.size > 0 || excluded.size > 0 ? ' (respeitando travas)' : '';
    notify(
      `${res.nums.length} dezenas distribuídas entre ${flaggedQuads.size} quadrante(s) ${gradeMode}×${gradeMode}${lockNote}.`,
      'success'
    );
  }, [flaggedQuads, gradeMode, fixed, excluded, volanteTarget, notify]);

  const latestDraw = useMemo<DrawRecord | null>(() => {
    let best: DrawRecord | null = latestOfficialDraw;
    for (const item of drawHistory) {
      if (item.origem === 'simulado') continue;
      if (item.concurso !== null) {
        if (!best || best.concurso === null || item.concurso > best.concurso) {
          best = item;
        }
      } else if (!best) {
        best = item;
      }
    }
    return best ?? (drawHistory.length > 0 ? drawHistory[0] : null);
  }, [latestOfficialDraw, drawHistory]);

  const latestDrawDezenas = latestDraw ? latestDraw.dezenas : null;

  const handleGenerateBalanced = useCallback(() => {
    const available = TOTAL_NUMBERS - excluded.size;
    if (available < volanteTarget) {
      notify(
        `Com ${excluded.size} excluída${excluded.size === 1 ? '' : 's'} há apenas ${available} dezenas livres (meta atual: ${volanteTarget}).`,
        'warning'
      );
      return;
    }
    if (fixed.size > volanteTarget) {
      notify(
        `Você tem ${fixed.size} dezenas fixas, acima da meta de ${volanteTarget}. Aumente o total ou destrave fixas.`,
        'warning'
      );
      return;
    }
    const res = gerarJogoEquilibrado(
      fixed,
      excluded,
      generatorFilters,
      latestDrawDezenas,
      volanteTarget
    );
    setSelected(new Set(res.nums));
    setVolanteSourceMeta(null);
    if (volanteTarget === BET_SIZE && generatorFilters.enabled) {
      notify(
        res.matchedFilters
          ? 'Jogo equilibrado gerado dentro de todos os filtros ativos.'
          : 'Jogo mais próximo possível dos filtros ativos gerado.',
        res.matchedFilters ? 'success' : 'info'
      );
      return;
    }
    if (fixed.size > 0 || excluded.size > 0) {
      notify(
        res.exact
          ? `${res.nums.length} dezenas equilibradas geradas respeitando suas fixas e excluídas.`
          : `Melhor equilíbrio possível (${res.nums.length} dezenas) gerado com suas travas atuais.`,
        'success'
      );
    } else if (volanteTarget === BET_SIZE) {
      notify('Novo jogo 100% equilibrado gerado (25 pares / 25 ímpares).', 'success');
    } else {
      const pares = res.nums.filter((n) => n % 2 === 0).length;
      const impares = res.nums.length - pares;
      notify(
        `${res.nums.length} dezenas equilibradas geradas (${pares} pares / ${impares} ímpares).`,
        'success'
      );
    }
  }, [fixed, excluded, generatorFilters, latestDrawDezenas, volanteTarget, notify]);

  const handleQuickNewGame = useCallback(() => {
    const available = TOTAL_NUMBERS - excluded.size;
    if (available < volanteTarget || fixed.size > volanteTarget) {
      setActiveTab('volante');
      notify(
        available < volanteTarget
          ? `Apenas ${available} dezenas livres para a meta de ${volanteTarget}. Ajuste as excluídas ou o total.`
          : `Você tem ${fixed.size} dezenas fixas, acima da meta de ${volanteTarget}.`,
        'warning'
      );
      return;
    }
    const res = gerarJogoEquilibrado(
      fixed,
      excluded,
      generatorFilters,
      latestDrawDezenas,
      volanteTarget
    );
    setSelected(new Set(res.nums));
    setVolanteSourceMeta(null);
    setActiveTab('volante');
    if (volanteTarget === BET_SIZE && generatorFilters.enabled) {
      notify(
        res.matchedFilters
          ? 'Novo jogo gerado dentro dos filtros ativos.'
          : 'Novo jogo gerado (aproximação dos filtros ativos).',
        res.matchedFilters ? 'success' : 'info'
      );
      return;
    }
    notify(
      volanteTarget === BET_SIZE
        ? fixed.size > 0 || excluded.size > 0
          ? 'Novo jogo equilibrado gerado com suas travas.'
          : 'Novo jogo equilibrado gerado no volante.'
        : `${res.nums.length} dezenas equilibradas geradas no volante.`,
      'success'
    );
  }, [fixed, excluded, generatorFilters, latestDrawDezenas, volanteTarget, notify]);

  const handleCompleteRemaining = useCallback(() => {
    if (selected.size >= volanteTarget) return;
    const res = completarRestante(selected, excluded, volanteTarget);
    setSelected(new Set(res.nums));
    if (res.shortBy > 0) {
      notify(
        `Completado com ${res.nums.length} dezenas (faltaram ${res.shortBy} por causa das excluídas).`,
        'warning'
      );
    } else {
      notify(`Volante completado até ${res.nums.length} dezenas.`, 'info');
    }
  }, [selected, excluded, volanteTarget, notify]);

  const handleInvertSelection = useCallback(() => {
    if (selected.size === 0 || selected.size >= TOTAL_NUMBERS) return;
    const comp = getEspelho(selected);
    const hadLocks = fixed.size > 0 || excluded.size > 0;
    setSelected(new Set(comp));
    setVolanteTarget(comp.length);
    setVolanteSourceMeta((prev) => {
      if (!prev) return null;
      const prefix = 'Espelho — ';
      const isCurrentlyMirror = prev.titulo.startsWith(prefix);
      return {
        ...prev,
        titulo: isCurrentlyMirror
          ? prev.titulo.slice(prefix.length)
          : `${prefix}${prev.titulo}`,
        saveOrigin: prev.saveOrigin === 'espelho' ? 'principal' : 'espelho',
      };
    });
    if (hadLocks) {
      setFixed(new Set());
      setExcluded(new Set());
      notify(
        `Seleção invertida para ${comp.length} dezenas (travas anteriores removidas).`,
        'info'
      );
    } else if (comp.length === BET_SIZE) {
      notify('Seleção invertida para as 50 dezenas da aposta-espelho.', 'info');
    } else {
      notify(
        `Seleção invertida para as ${comp.length} dezenas complementares.`,
        'info'
      );
    }
  }, [selected, fixed, excluded, notify]);

  const handleClearVolante = useCallback(() => {
    setVolanteSourceMeta(null);
    if (fixed.size > 0) {
      setSelected(new Set(fixed));
      notify(
        `Volante limpo (${fixed.size} fixa${fixed.size === 1 ? '' : 's'} mantida${
          fixed.size === 1 ? '' : 's'
        }).`,
        'info'
      );
    } else {
      setSelected(new Set());
      notify('Volante limpo.', 'info');
    }
  }, [fixed, notify]);

  const handleSaveGame = useCallback(
    (titulo: string, nums: number[], origem: SavedGameOrigin, nota?: string) => {
      const sorted = Array.from(
        new Set(
          nums.filter((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 99)
        )
      ).sort((a, b) => a - b);
      if (sorted.length === 0) {
        notify('Selecione ao menos 1 dezena antes de salvar.', 'warning');
        return;
      }
      const signature = sorted.join(',');
      const cleanTitle = titulo.trim() || `Jogo (${sorted.length} dezenas)`;
      const existingGame = savedGames.find((g) => g.nums.join(',') === signature);
      if (existingGame) {
        const updatedItem: SavedGame = {
          ...existingGame,
          id: createId(),
          titulo: cleanTitle,
          origem,
          nota: nota ?? existingGame.nota,
          createdAt: new Date().toISOString(),
        };
        setSavedGames((prev) => [
          updatedItem,
          ...prev.filter((g) => g.id !== existingGame.id),
        ]);
        if (cloudUid) {
          void cloudDeleteSavedGame(cloudUid, existingGame.id).catch(() => {});
          void cloudSaveGames(cloudUid, [updatedItem]).catch(() =>
            notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning')
          );
        }
        notify(`"${cleanTitle}" atualizado no topo de Meus Jogos.`, 'success');
        return;
      }
      const next: SavedGame = {
        id: createId(),
        titulo: cleanTitle,
        origem,
        nums: sorted,
        nota: nota || undefined,
        createdAt: new Date().toISOString(),
      };
      setSavedGames((prev) => [next, ...prev]);
      if (cloudUid) {
        void cloudSaveGames(cloudUid, [next]).catch(() =>
          notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning')
        );
      }
      notify(`"${next.titulo}" salvo em Meus Jogos.`, 'success');
    },
    [savedGames, cloudUid, notify]
  );

  const isVolanteSaved = useMemo(() => {
    if (selected.size === 0 || savedGames.length === 0) return false;
    const sig = Array.from(selected)
      .sort((a, b) => a - b)
      .join(',');
    return savedGames.some((g) => g.nums.join(',') === sig);
  }, [selected, savedGames]);

  const handleSavePair = useCallback(
    (
      principal: number[],
      espelho: number[],
      customMeta?: { titulo?: string; saveOrigin?: SavedGameOrigin; nota?: string }
    ) => {
      const now = new Date().toISOString();
      const sigP = principal.join(',');
      const sigE = espelho.join(',');
      const existingSigs = new Set(savedGames.map((g) => g.nums.join(',')));

      const baseTitle = customMeta?.titulo?.trim();
      const principalTitle = baseTitle || 'Jogo Principal (Par Espelho)';
      const espelhoTitle = baseTitle
        ? `Espelho — ${baseTitle}`
        : 'Aposta-Espelho (Par Espelho)';
      const principalOrigin = customMeta?.saveOrigin ?? 'principal';

      const toAdd: SavedGame[] = [];
      if (!existingSigs.has(sigP)) {
        toAdd.push({
          id: createId(),
          titulo: principalTitle,
          origem: principalOrigin,
          nums: [...principal].sort((a, b) => a - b),
          nota: customMeta?.nota,
          createdAt: now,
        });
      }
      if (!existingSigs.has(sigE)) {
        toAdd.push({
          id: createId(),
          titulo: espelhoTitle,
          origem: 'espelho',
          nums: [...espelho].sort((a, b) => a - b),
          nota: baseTitle ? `Espelho de ${baseTitle}` : customMeta?.nota,
          createdAt: now,
        });
      }

      if (toAdd.length === 0) {
        notify('Este par de apostas já está salvo em Meus Jogos.', 'warning');
        return;
      }
      setSavedGames((prev) => [...toAdd, ...prev]);
      if (cloudUid) {
        void cloudSaveGames(cloudUid, toAdd).catch(() =>
          notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning')
        );
      }
      notify(
        toAdd.length === 2
          ? 'Par Principal + Espelho salvo em Meus Jogos.'
          : '1 aposta nova salva (a outra já existia).',
        'success'
      );
    },
    [savedGames, cloudUid, notify]
  );

  const handleSaveAllFechamento = useCallback(
    (games: FechamentoGame[], presetLabel: string) => {
      const now = new Date().toISOString();
      const existingSigs = new Set(savedGames.map((g) => g.nums.join(',')));
      const newItems: SavedGame[] = [];

      for (const g of games) {
        const sorted = [...g.nums].sort((a, b) => a - b);
        const sig = sorted.join(',');
        if (!existingSigs.has(sig)) {
          existingSigs.add(sig);
          newItems.push({
            id: createId(),
            titulo: `Fech. (${presetLabel}) — ${g.titulo}`,
            origem: 'fechamento',
            nums: sorted,
            nota: `Fora: Grupo(s) ${g.grupoExcluido}`,
            createdAt: now,
          });
        }
      }

      if (newItems.length === 0) {
        notify('Todos os jogos deste fechamento já estão salvos em Meus Jogos.', 'warning');
        return;
      }
      setSavedGames((prev) => [...newItems, ...prev]);
      if (cloudUid) {
        void cloudSaveGames(cloudUid, newItems).catch(() =>
          notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning')
        );
      }
      notify(
        `${newItems.length} jogo(s) do fechamento salvo(s) em Meus Jogos.`,
        'success'
      );
    },
    [savedGames, cloudUid, notify]
  );

  const handleSaveManyGames = useCallback(
    (games: { titulo: string; nums: number[]; origem: SavedGameOrigin; nota?: string }[]) => {
      const now = new Date().toISOString();
      const existingSigs = new Set(savedGames.map((g) => g.nums.join(',')));
      const newItems: SavedGame[] = [];

      for (const g of games) {
        const sorted = Array.from(
          new Set(
            g.nums.filter(
              (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 99
            )
          )
        ).sort((a, b) => a - b);
        const sig = sorted.join(',');
        if (sorted.length >= 1 && sorted.length <= TOTAL_NUMBERS && !existingSigs.has(sig)) {
          existingSigs.add(sig);
          newItems.push({
            id: createId(),
            titulo: g.titulo,
            origem: g.origem,
            nums: sorted,
            nota: g.nota,
            createdAt: now,
          });
        }
      }

      if (newItems.length === 0) {
        notify('Todos esses jogos já estão salvos em Meus Jogos.', 'warning');
        return;
      }
      setSavedGames((prev) => [...newItems, ...prev]);
      if (cloudUid) {
        void cloudSaveGames(cloudUid, newItems).catch(() =>
          notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning')
        );
      }
      notify(
        `${newItems.length} jogo${newItems.length === 1 ? '' : 's'} salvo${
          newItems.length === 1 ? '' : 's'
        } em Meus Jogos.`,
        'success'
      );
    },
    [savedGames, cloudUid, notify]
  );

  const handleDeleteSavedGame = useCallback(
    (id: string) => {
      setSavedGames((prev) => prev.filter((g) => g.id !== id));
      if (cloudUid) {
        void cloudDeleteSavedGame(cloudUid, id).catch(() => {});
      }
      notify('Jogo removido de Meus Jogos.', 'info');
    },
    [cloudUid, notify]
  );

  const handleClearAllSaved = useCallback(() => {
    const idsToDelete = savedGamesRef.current.map((g) => g.id);
    setSavedGames([]);
    if (cloudUid && idsToDelete.length > 0) {
      void cloudClearAllSavedGames(cloudUid, idsToDelete).catch(() => {});
    }
    notify('Todos os jogos salvos foram removidos.', 'info');
  }, [cloudUid, notify]);

  const handleUpdateSavedGame = useCallback(
    (id: string, titulo: string, nota: string) => {
      setSavedGames((prev) =>
        prev.map((g) =>
          g.id === id ? { ...g, titulo, nota: nota || undefined } : g
        )
      );
      if (cloudUid) {
        void cloudUpdateSavedGame(cloudUid, id, titulo, nota).catch(() => {});
      }
      notify('Jogo atualizado.', 'success');
    },
    [cloudUid, notify]
  );

  const handleLoadInVolante = useCallback(
    (nums: number[], label: string, meta?: VolanteLoadMeta) => {
      const nextSel = new Set(nums.slice(0, TOTAL_NUMBERS));
      // Clear locks that would conflict with the loaded numbers
      setExcluded((prev) => {
        const next = new Set(prev);
        nextSel.forEach((n) => next.delete(n));
        return next;
      });
      setFixed((prev) => {
        const next = new Set<number>();
        prev.forEach((n) => {
          if (nextSel.has(n)) next.add(n);
        });
        return next;
      });
      setSelected(nextSel);
      if (nextSel.size >= 1) {
        setVolanteTarget(nextSel.size);
      }
      const cleanLabel = label.trim() || `Jogo (${nextSel.size} dezenas)`;
      const origemLabel = meta?.origemLabel?.trim() || 'Outra página';
      setVolanteSourceMeta({
        titulo: cleanLabel,
        origemLabel,
        saveOrigin: meta?.saveOrigin ?? 'principal',
        nota: meta?.nota?.trim() || undefined,
      });
      setActiveTab('volante');
      notify(
        `"${cleanLabel}" (${origemLabel}) carregado no volante (${nextSel.size} dezenas).`,
        'info'
      );
    },
    [notify]
  );

  const handleSendPoolToFechamento = useCallback(
    (nums: number[], presetId: FechamentoPresetId, sourceLabel = 'Analisador') => {
      const preset = getPresetById(presetId);
      const result = montarFechamento(presetId, nums);
      setFechamento(result);
      setActiveTab('fechamento');
      notify(
        `Fechamento ${preset.shortLabel} montado com as ${nums.length} dezenas do ${sourceLabel}.`,
        'success'
      );
    },
    [notify]
  );

  const handleSaveDrawToHistory = useCallback(
    (record: Omit<DrawRecord, 'id' | 'savedAt'>): DrawRecord => {
      const sorted = [...record.dezenas].sort((a, b) => a - b);
      const sig = sorted.join(',');

      let existingMatch: DrawRecord | undefined;
      for (const item of drawHistory) {
        if (record.concurso !== null && item.concurso === record.concurso) {
          existingMatch = item;
          break;
        }
        if (item.dezenas.join(',') === sig && item.label === record.label) {
          existingMatch = item;
          break;
        }
      }

      if (existingMatch) {
        const updated: DrawRecord = {
          ...existingMatch,
          ...record,
          dezenas: sorted,
          savedAt: new Date().toISOString(),
        };
        setDrawHistory((prev) => {
          const without = prev.filter((p) => p.id !== existingMatch!.id);
          return [updated, ...without].sort((a, b) => {
            if (a.concurso !== null && b.concurso !== null) return b.concurso - a.concurso;
            return b.savedAt.localeCompare(a.savedAt);
          });
        });
        if (cloudUid) {
          void cloudSaveDraw(cloudUid, updated).catch(() => {});
        }
        return updated;
      }

      const created: DrawRecord = {
        ...record,
        id: createId(),
        dezenas: sorted,
        savedAt: new Date().toISOString(),
      };
      setDrawHistory((prev) => {
        const next = [created, ...prev].slice(0, 100);
        return next.sort((a, b) => {
          if (a.concurso !== null && b.concurso !== null) return b.concurso - a.concurso;
          return b.savedAt.localeCompare(a.savedAt);
        });
      });
      if (cloudUid) {
        void cloudSaveDraw(cloudUid, created).catch(() => {});
      }
      return created;
    },
    [drawHistory, cloudUid]
  );

  const handleDeleteDrawFromHistory = useCallback(
    (id: string) => {
      setDrawHistory((prev) => prev.filter((item) => item.id !== id));
      if (cloudUid) {
        void cloudDeleteDraw(cloudUid, id).catch(() => {});
      }
      notify('Concurso removido do histórico.', 'info');
    },
    [cloudUid, notify]
  );

  const handleClearDrawHistory = useCallback(() => {
    const idsToDelete = drawHistoryRef.current.map((d) => d.id);
    setDrawHistory([]);
    if (cloudUid && idsToDelete.length > 0) {
      void cloudClearDraws(cloudUid, idsToDelete).catch(() => {});
    }
    notify('Histórico de concursos limpo.', 'info');
  }, [cloudUid, notify]);

  const handleSetCheckedDraw = useCallback(
    (nums: number[] | null, meta: DrawRecord | null = null) => {
      setCheckedDraw(nums);
      setActiveDrawMeta(meta);
    },
    []
  );

  const handleSendDrawToConferidor = useCallback(
    (draw: HistoricalDraw) => {
      const sorted = [...draw.dezenas].sort((a, b) => a - b);
      const saved = handleSaveDrawToHistory({
        concurso: draw.concurso,
        label: `Concurso ${draw.concurso}`,
        data: draw.data,
        dezenas: sorted,
        origem: 'oficial',
      });
      setDrawInput(sorted.map(formatNum).join(' '));
      setCheckedDraw(sorted);
      setActiveDrawMeta(saved);
      setActiveTab('conferidor');
      notify(`Concurso ${draw.concurso} carregado no Conferidor.`, 'success');
    },
    [handleSaveDrawToHistory, notify]
  );

  const handleOpenTicketGuide = useCallback(
    (items: TicketFillItem[], initialIndex = 0) => {
      if (items.length === 0) return;
      const safeIdx = Math.max(0, Math.min(items.length - 1, initialIndex));
      setTicketGuide({ items, initialIndex: safeIdx });
    },
    []
  );

  const handleExportBackup = useCallback(() => {
    const json = buildBackupJSON({
      betPrice,
      fixed,
      excluded,
      savedGames,
      drawHistory,
      boloes,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(
      `backup-sistema-lotomania-${stamp}.json`,
      json,
      'application/json;charset=utf-8'
    );
    notify(
      `Backup baixado (${savedGames.length} jogos, ${drawHistory.length} concursos e ${boloes.length} bolões).`,
      'success'
    );
  }, [betPrice, fixed, excluded, savedGames, drawHistory, boloes, notify]);

  const handleImportTextGames = useCallback(
    (games: ParsedTextGame[]) => {
      handleSaveManyGames(
        games.map((g) => ({
          titulo: g.titulo,
          nums: g.nums,
          origem: g.origem,
          nota: 'Importado de texto',
        }))
      );
    },
    [handleSaveManyGames]
  );

  const handleRestoreBackup = useCallback(
    (payload: LotomaniaBackupPayload, replaceExisting: boolean) => {
      if (replaceExisting) {
        const oldGameIds = savedGamesRef.current.map((g) => g.id);
        const oldBolaoIds = boloesRef.current.map((b) => b.id);
        const oldDrawIds = drawHistoryRef.current.map((d) => d.id);
        setSavedGames(payload.savedGames);
        setDrawHistory(payload.drawHistory);
        setBoloes(payload.boloes);
        setFixed(new Set(payload.fixed));
        setExcluded(new Set(payload.excluded));
        setBetPrice(payload.betPrice);
        if (cloudUid) {
          void cloudReplaceAllData(
            cloudUid,
            oldGameIds,
            oldBolaoIds,
            oldDrawIds,
            payload.savedGames,
            payload.boloes,
            payload.drawHistory
          ).catch(() => {});
        }
        notify(
          `Backup restaurado: ${payload.savedGames.length} jogos, ${payload.drawHistory.length} concursos e ${payload.boloes.length} bolões.`,
          'success'
        );
        return;
      }

      const existingGameSigs = new Set(savedGames.map((g) => g.nums.join(',')));
      const incomingGames: SavedGame[] = [];
      for (const g of payload.savedGames) {
        const sorted = [...g.nums].sort((a, b) => a - b);
        const sig = sorted.join(',');
        if (!existingGameSigs.has(sig)) {
          existingGameSigs.add(sig);
          incomingGames.push({ ...g, id: createId(), nums: sorted });
        }
      }
      if (incomingGames.length > 0) {
        setSavedGames([...incomingGames, ...savedGames]);
        if (cloudUid) {
          void cloudSaveGames(cloudUid, incomingGames).catch(() => {});
        }
      }

      const existingDrawKeys = new Set(
        drawHistory.map((d) =>
          d.concurso !== null ? `c:${d.concurso}` : `s:${d.dezenas.join(',')}`
        )
      );
      const incomingDraws: DrawRecord[] = [];
      for (const d of payload.drawHistory) {
        const sorted = [...d.dezenas].sort((a, b) => a - b);
        const key =
          d.concurso !== null ? `c:${d.concurso}` : `s:${sorted.join(',')}`;
        if (!existingDrawKeys.has(key)) {
          existingDrawKeys.add(key);
          incomingDraws.push({ ...d, id: createId(), dezenas: sorted });
        }
      }
      if (incomingDraws.length > 0) {
        setDrawHistory(
          [...incomingDraws, ...drawHistory]
            .slice(0, 200)
            .sort((a, b) => {
              if (a.concurso !== null && b.concurso !== null) return b.concurso - a.concurso;
              return b.savedAt.localeCompare(a.savedAt);
            })
        );
        if (cloudUid) {
          for (const d of incomingDraws) {
            void cloudSaveDraw(cloudUid, d).catch(() => {});
          }
        }
      }

      const existingBolaoIds = new Set(boloes.map((b) => b.id));
      const incomingBoloes: BolaoRecord[] = [];
      for (const b of payload.boloes) {
        if (!existingBolaoIds.has(b.id)) {
          existingBolaoIds.add(b.id);
          incomingBoloes.push(b);
        }
      }
      if (incomingBoloes.length > 0) {
        setBoloes([...incomingBoloes, ...boloes]);
        if (cloudUid) {
          for (const b of incomingBoloes) {
            void cloudSaveBolao(cloudUid, b).catch(() => {});
          }
        }
      }

      notify(
        `Backup mesclado: +${incomingGames.length} jogo(s), +${incomingDraws.length} concurso(s) e +${incomingBoloes.length} bolão(ões).`,
        'success'
      );
    },
    [savedGames, drawHistory, boloes, cloudUid, notify]
  );

  const handleAddBolao = useCallback(
    (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => {
      const created: BolaoRecord = {
        ...record,
        id: createId(),
        createdAt: new Date().toISOString(),
      };
      setBoloes((prev) => [created, ...prev]);
      if (cloudUid) {
        void cloudSaveBolao(cloudUid, created).catch(() => {});
      }
      notify(`"${created.titulo}" registrado no controle de saldo.`, 'success');
    },
    [cloudUid, notify]
  );

  const handleUpdateBolao = useCallback(
    (record: BolaoRecord) => {
      setBoloes((prev) => prev.map((b) => (b.id === record.id ? record : b)));
      if (cloudUid) {
        void cloudSaveBolao(cloudUid, record).catch(() => {});
      }
    },
    [cloudUid]
  );

  const handleDeleteBolao = useCallback(
    (id: string) => {
      setBoloes((prev) => prev.filter((b) => b.id !== id));
      if (cloudUid) {
        void cloudDeleteBolao(cloudUid, id).catch(() => {});
      }
      notify('Registro removido do controle de bolões.', 'info');
    },
    [cloudUid, notify]
  );

  const handleRegisterBolaoFromFechamento = useCallback(
    (data: {
      titulo: string;
      concurso: string;
      jogosCount: number;
      incluirEspelho: boolean;
      valorAposta: number;
      cotas: number;
      nota?: string;
    }) => {
      const count = Math.min(50, Math.max(0, data.cotas));
      const participantes =
        count > 1
          ? Array.from({ length: count }, (_, idx) => ({
              id: createId(),
              nome: `Participante ${idx + 1}`,
              cotas: 1,
              pago: idx === 0,
            }))
          : [];
      const created: BolaoRecord = {
        id: createId(),
        titulo: data.titulo,
        concurso: data.concurso,
        data: new Date().toLocaleDateString('pt-BR'),
        jogosCount: data.jogosCount,
        incluirEspelho: data.incluirEspelho,
        valorAposta: data.valorAposta,
        premioRecebido: 0,
        participantes,
        nota: data.nota,
        createdAt: new Date().toISOString(),
      };
      setBoloes((prev) => [created, ...prev]);
      if (cloudUid) {
        void cloudSaveBolao(cloudUid, created).catch(() => {});
      }
      notify(
        `"${created.titulo}" registrado em Meus Jogos → Bolões e saldo.`,
        'success'
      );
    },
    [cloudUid, notify]
  );

  const navItems: {
    id: TabId;
    label: string;
    mobileLabel: string;
    icon: typeof Grid2x2;
  }[] = [
    { id: 'volante', label: 'Volante', mobileLabel: 'Volante', icon: Grid2x2 },
    { id: 'fechamento', label: 'Fechamento', mobileLabel: 'Fechar', icon: Layers },
    { id: 'analisador', label: 'Analisador', mobileLabel: 'Analisar', icon: BarChart3 },
    { id: 'alternativa', label: 'Alternativa', mobileLabel: 'Altern.', icon: Sparkles },
    { id: 'pontos19', label: '19 pontos', mobileLabel: '19 pts', icon: Trophy },
    { id: 'zeropontos', label: '0 Pontos', mobileLabel: '0 Pts', icon: ShieldAlert },
    { id: 'conferidor', label: 'Conferidor', mobileLabel: 'Conferir', icon: CheckSquare },
    {
      id: 'salvos',
      label: savedGames.length > 0 ? `Meus Jogos (${savedGames.length})` : 'Meus Jogos',
      mobileLabel: savedGames.length > 0 ? `Salvos (${savedGames.length})` : 'Salvos',
      icon: Bookmark,
    },
  ];

  return (
    <>
    <div className="app-main-shell min-h-screen flex flex-col bg-[#F5F6F8] text-[#141923]">
      {/* TOP BAR: strict 3-zone single-row contract */}
      <header className="no-print bg-white border-b border-slate-200 md:sticky md:top-0 z-30">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 lg:gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('volante')}
            className="font-display text-base sm:text-lg font-extrabold tracking-tight text-[#141923] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00]"
          >
            Sistema <span className="text-[#EA6A00]">Lotomania</span>
          </button>

          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-3.5 lg:gap-5 xl:gap-6 h-full"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative h-full inline-flex items-center text-[13px] lg:text-sm font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00] ${
                    active
                      ? 'text-[#141923] font-semibold'
                      : 'text-slate-600 hover:text-[#141923]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#EA6A00]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('salvos')}
              title={
                cloudUser
                  ? `Sincronizado na nuvem (${cloudUser.email ?? 'Google'})`
                  : 'Conectar conta Google para sincronizar Meus Jogos'
              }
              aria-label={
                cloudUser
                  ? 'Sincronizado na nuvem'
                  : 'Sincronizar jogos na nuvem'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                cloudUser
                  ? 'text-[#15803D] bg-[#F0FDF4] border-[#86EFAC] hover:bg-[#DCFCE7]'
                  : 'text-slate-600 bg-white border-slate-200 hover:border-[#EA6A00] hover:text-[#141923]'
              }`}
            >
              {cloudUser ? (
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden xl:inline">
                {cloudUser ? 'Nuvem' : 'Sincronizar'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleQuickNewGame}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00]"
            >
              Gerar jogo
            </button>
          </div>
        </div>
      </header>

      {/* Print-only header */}
      <div className="hidden print-only px-6 pt-4 pb-2 border-b border-black">
        <h1 className="text-lg font-bold">Sistema Lotomania — Apostas</h1>
        <p className="text-xs">Impresso em {new Date().toLocaleString('pt-BR')}</p>
      </div>

      {/* MAIN CONTENT */}
      <main className="flex-1 w-full max-w-[1240px] mx-auto px-3 sm:px-6 py-5 sm:py-7 pb-20 md:pb-10">
        {activeTab === 'volante' && (
          <VolanteTab
            selected={selected}
            targetCount={volanteTarget}
            fixed={fixed}
            excluded={excluded}
            gradeMode={gradeMode}
            flaggedQuads={flaggedQuads}
            latestDraw={latestDraw}
            isRefreshingLatestDraw={isRefreshingLatestDraw}
            onRefreshLatestDraw={() => void handleRefreshLatestDraw(true)}
            generatorFilters={generatorFilters}
            onChangeGeneratorFilters={setGeneratorFilters}
            onChangeTargetCount={handleChangeVolanteTarget}
            onTrimToTarget={handleTrimToTarget}
            onCellClick={handleCellClick}
            onClearLocks={handleClearLocks}
            onChangeGrade={handleChangeGrade}
            onToggleQuad={handleToggleQuad}
            onSetAllQuads={handleSetAllQuads}
            onGenerateInQuads={handleGenerateInQuads}
            onGenerateBalanced={handleGenerateBalanced}
            onCompleteRemaining={handleCompleteRemaining}
            onInvertSelection={handleInvertSelection}
            onClearVolante={handleClearVolante}
            onCopyText={handleCopyText}
            onNotify={notify}
            savedGamesCount={savedGames.length}
            isCurrentSelectionSaved={isVolanteSaved}
            sourceMeta={volanteSourceMeta}
            onClearSourceMeta={() => setVolanteSourceMeta(null)}
            onSaveGame={handleSaveGame}
            onSavePair={handleSavePair}
            onSendPoolToFechamento={(nums, presetId) =>
              handleSendPoolToFechamento(nums, presetId, 'Volante')
            }
            onGoToTab={setActiveTab}
            onGoToConferidor={() => setActiveTab('conferidor')}
            onOpenTicketGuide={handleOpenTicketGuide}
          />
        )}

        {activeTab === 'fechamento' && (
          <FechamentoTab
            volanteSelected={selected}
            volanteFixed={fixed}
            volanteExcluded={excluded}
            fechamento={fechamento}
            betPrice={betPrice}
            onChangeBetPrice={setBetPrice}
            onSetFechamento={setFechamento}
            onCopyText={handleCopyText}
            onNotify={notify}
            onLoadInVolante={handleLoadInVolante}
            onSaveGame={handleSaveGame}
            onSaveAllGames={handleSaveAllFechamento}
            onOpenTicketGuide={handleOpenTicketGuide}
            onRegisterBolao={handleRegisterBolaoFromFechamento}
          />
        )}

        {activeTab === 'analisador' && (
          <AnalisadorTab
            volanteSelected={selected}
            volanteFixed={fixed}
            volanteExcluded={excluded}
            fechamento={fechamento}
            savedGames={savedGames}
            latestDraw={latestDraw}
            localDrawHistory={drawHistory}
            generatorFilters={generatorFilters}
            onChangeGeneratorFilters={setGeneratorFilters}
            onLoadInVolante={handleLoadInVolante}
            onSendPoolToFechamento={handleSendPoolToFechamento}
            onSaveGame={handleSaveGame}
            onSaveManyGames={handleSaveManyGames}
            onCopyText={handleCopyText}
            onNotify={notify}
            onSendDrawToConferidor={handleSendDrawToConferidor}
            onOpenTicketGuide={handleOpenTicketGuide}
          />
        )}

        {activeTab === 'alternativa' && (
          <AlternativaTab
            volanteSelected={selected}
            volanteFixed={fixed}
            volanteExcluded={excluded}
            fechamento={fechamento}
            savedGames={savedGames}
            latestDraw={latestDraw}
            localDrawHistory={drawHistory}
            generatorFilters={generatorFilters}
            onChangeGeneratorFilters={setGeneratorFilters}
            onLoadInVolante={handleLoadInVolante}
            onSendPoolToFechamento={handleSendPoolToFechamento}
            onSaveGame={handleSaveGame}
            onSaveManyGames={handleSaveManyGames}
            onCopyText={handleCopyText}
            onNotify={notify}
            onSendDrawToConferidor={handleSendDrawToConferidor}
            onOpenTicketGuide={handleOpenTicketGuide}
          />
        )}

        {activeTab === 'zeropontos' && (
          <ZeroPontosTab
            volanteSelected={selected}
            volanteFixed={fixed}
            volanteExcluded={excluded}
            fechamento={fechamento}
            savedGames={savedGames}
            latestDraw={latestDraw}
            localDrawHistory={drawHistory}
            generatorFilters={generatorFilters}
            onChangeGeneratorFilters={setGeneratorFilters}
            onLoadInVolante={handleLoadInVolante}
            onSendPoolToFechamento={handleSendPoolToFechamento}
            onSaveGame={handleSaveGame}
            onSaveManyGames={handleSaveManyGames}
            onCopyText={handleCopyText}
            onNotify={notify}
            onSendDrawToConferidor={handleSendDrawToConferidor}
            onOpenTicketGuide={handleOpenTicketGuide}
          />
        )}

        {activeTab === 'pontos19' && (
          <Pontos19Tab
            volanteSelected={selected}
            volanteFixed={fixed}
            fechamento={fechamento}
            latestDraw={latestDraw}
            localDrawHistory={drawHistory}
            betPrice={betPrice}
            onChangeBetPrice={setBetPrice}
            onLoadInVolante={handleLoadInVolante}
            onSaveGame={handleSaveGame}
            onSaveManyGames={handleSaveManyGames}
            onCopyText={handleCopyText}
            onNotify={notify}
            onOpenTicketGuide={handleOpenTicketGuide}
          />
        )}

        {activeTab === 'conferidor' && (
          <ConferidorTab
            volanteSelected={selected}
            fechamento={fechamento}
            savedGames={savedGames}
            drawHistory={drawHistory}
            betPrice={betPrice}
            drawInput={drawInput}
            checkedDraw={checkedDraw}
            activeDrawMeta={activeDrawMeta}
            onChangeDrawInput={setDrawInput}
            onSetCheckedDraw={handleSetCheckedDraw}
            onSaveDrawToHistory={handleSaveDrawToHistory}
            onDeleteDrawFromHistory={handleDeleteDrawFromHistory}
            onClearDrawHistory={handleClearDrawHistory}
            onCopyText={handleCopyText}
            onNotify={notify}
            onGoToTab={setActiveTab}
          />
        )}

        {activeTab === 'salvos' && (
          <SalvosTab
            savedGames={savedGames}
            boloes={boloes}
            betPrice={betPrice}
            latestDraw={latestDraw}
            drawHistory={drawHistory}
            cloudUser={cloudUser}
            isCloudSyncing={isCloudSyncing}
            isAuthLoading={isAuthLoading}
            onSignInCloud={() => void handleSignInCloud()}
            onSignOutCloud={() => void handleSignOutCloud()}
            onForceSyncCloud={() => void handleForceSyncCloud()}
            onDeleteGame={handleDeleteSavedGame}
            onClearAll={handleClearAllSaved}
            onUpdateGame={handleUpdateSavedGame}
            onLoadInVolante={handleLoadInVolante}
            onCopyText={handleCopyText}
            onNotify={notify}
            onGoToTab={setActiveTab}
            onSaveDrawToHistory={handleSaveDrawToHistory}
            onOpenDrawInConferidor={(draw) => {
              const sorted = [...draw.dezenas].sort((a, b) => a - b);
              setDrawInput(sorted.map(formatNum).join(' '));
              setCheckedDraw(sorted);
              setActiveDrawMeta(draw);
              setActiveTab('conferidor');
              notify(`${draw.label} aberto no Conferidor.`, 'info');
            }}
            onExportBackup={handleExportBackup}
            onImportTextGames={handleImportTextGames}
            onRestoreBackup={handleRestoreBackup}
            onAddBolao={handleAddBolao}
            onUpdateBolao={handleUpdateBolao}
            onDeleteBolao={handleDeleteBolao}
            onOpenTicketGuide={handleOpenTicketGuide}
          />
        )}
      </main>

      {/* QUIET FOOTER WITH DISCLAIMER & IN-APP INSTALL ACTION */}
      <footer className="no-print border-t border-slate-200 bg-white/80 pb-16 md:pb-0">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 leading-relaxed">
          <p className="text-center sm:text-left max-w-3xl">
            Todas as combinações de 50 números possuem a mesma probabilidade matemática (1 em 11.372.635 para 20 ou 0 acertos). Este aplicativo organiza suas apostas para evitar padrões visuais óbvios e estruturar fechamentos dentro do seu orçamento.
          </p>
          <PWAInstallButton
            onInstalled={() =>
              notify('Aplicativo instalado na tela inicial.', 'success')
            }
          />
        </div>
      </footer>

      {/* MOBILE BOTTOM NAVIGATION (56px, well under 15% viewport sticky cap) */}
      <nav
        aria-label="Navegação móvel"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white border-t border-slate-200 flex items-stretch overflow-x-auto"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(item.id)}
              className={`min-w-[44px] flex-1 flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums px-0.5 ${
                active ? 'text-[#EA6A00] font-semibold' : 'text-slate-500'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="truncate max-w-[54px]">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      <OfflineIndicator />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>

    {ticketGuide && (
      <FillTicketModal
        items={ticketGuide.items}
        initialIndex={ticketGuide.initialIndex}
        onClose={() => setTicketGuide(null)}
      />
    )}
    </>
  );
}
