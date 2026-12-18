import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  Bookmark,
  CheckSquare,
  Cloud,
  CloudOff,
  Clover,
  Grid2x2,
  Grid3x3,
  Home,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Trophy,
} from 'lucide-react';
import { auth, signInWithGooglePopup, signOutFromCloud } from './firebase';
import {
  addKnownCloudGameIds,
  addPendingDeleteGameIds,
  addPendingDeleteLoto85Ids,
  addUnsyncedLocalGameIds,
  clearAllPendingDeleteGameIds,
  cloudClearAllSavedGames,
  cloudClearDraws,
  cloudDeleteBolao,
  cloudDeleteDraw,
  cloudDeleteLoto85Analysis,
  cloudDeleteSavedGame,
  cloudReplaceAllData,
  cloudSaveBolao,
  cloudSaveDraw,
  cloudSaveGames,
  cloudSaveLoto85Analysis,
  cloudUpdateSavedGame,
  flushPendingLoto85Deletes,
  flushPendingSavedGameDeletes,
  mergeLocalDataToCloud,
  readKnownCloudGameIds,
  readPendingClearGamesBefore,
  readPendingDeleteGameIds,
  readPendingDeleteLoto85Ids,
  readUnsyncedLocalGameIds,
  removeKnownCloudGameIds,
  removePendingDeleteGameIds,
  removePendingDeleteLoto85Ids,
  removeUnsyncedLocalGameIds,
  sanitizeFirestoreId,
  setPendingClearGamesBefore,
  subscribeUserCloudData,
} from './utils/cloudSync';
import { AnalisadorTab } from './components/AnalisadorTab';
import { AlternativaTab } from './components/AlternativaTab';
import { Loto85Tab } from './components/Loto85Tab';
import { ZeroPontosTab } from './components/ZeroPontosTab';
import { ConferidorTab } from './components/ConferidorTab';
import { FechamentoTab } from './components/FechamentoTab';
import { FillTicketModal } from './components/FillTicketModal';
import { HomePage } from './components/HomePage';
import { ImagemTab } from './components/ImagemTab';
import { LotofacilModule } from './components/modules/LotofacilModule';
import { MegaSenaModule } from './components/modules/MegaSenaModule';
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
  isCachedHistoryStale,
  mergeOfficialWithLocalDraws,
  readCachedOfficialHistory,
  writeCachedOfficialHistory,
} from './utils/historyCache';
import type { BolaoModalityFilter } from './components/BolaoWalletSection';
import { readCachedLotofacilHistory } from './utils/lotinha';
import {
  readStoredLotofacilSavedGames,
  writeStoredLotofacilSavedGames,
} from './utils/lotofacilSalvos';
import {
  readStoredMegaSenaSavedGames,
  writeStoredMegaSenaSavedGames,
} from './utils/megasena';
import {
  readCachedMegaSenaHistory,
  readStoredMegaSenaAltSavedGames,
  writeStoredMegaSenaAltSavedGames,
} from './utils/megasenaAlternativa';
import {
  readStoredLoto85Analyses,
  writeStoredLoto85Analyses,
} from './utils/loto85';
import type { LotofacilTabId } from './types/lotofacil';
import type { MegaSenaTabId } from './types/megasena';
import type {
  ActiveModule,
  BolaoRecord,
  DrawRecord,
  FechamentoGame,
  FechamentoPresetId,
  FechamentoResult,
  GeneratorFilters,
  GradeMode,
  Loto85SavedAnalysis,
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
  getQuadrantePadrao,
  montarFechamento,
  shuffle,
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

function filterPendingDeletedSavedGames(games: SavedGame[]): SavedGame[] {
  const pendingDeletes = readPendingDeleteGameIds();
  const clearBefore = readPendingClearGamesBefore();
  if (pendingDeletes.size === 0 && !clearBefore) return games;
  return games.filter((g) => {
    if (
      pendingDeletes.has(g.id) ||
      pendingDeletes.has(sanitizeFirestoreId(g.id, 'game'))
    ) {
      return false;
    }
    if (clearBefore && g.createdAt <= clearBefore) {
      return false;
    }
    return true;
  });
}

function readStoredSavedGames(): SavedGame[] {
  try {
    const raw = localStorage.getItem(STORAGE_SAVED_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (item): item is SavedGame =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as SavedGame).id === 'string' &&
            typeof (item as SavedGame).titulo === 'string' &&
            isValidNumberArray((item as SavedGame).nums, TOTAL_NUMBERS) &&
            (item as SavedGame).nums.length >= 1
        );
        return filterPendingDeletedSavedGames(valid);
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

type VolantePresetKey = 'lastDraw' | 'last5' | 'frias15' | 'quentes15';

function computeLastDrawNums(draws: HistoricalDraw[]): number[] {
  const top = draws[0];
  if (!top || !Array.isArray(top.dezenas)) return [];
  return Array.from(
    new Set(top.dezenas.filter((n) => Number.isInteger(n) && n >= 0 && n < TOTAL_NUMBERS))
  ).sort((a, b) => a - b);
}

function computeLast5DrawsNums(draws: HistoricalDraw[]): number[] {
  const last5 = draws.slice(0, 5);
  const set = new Set<number>();
  for (const d of last5) {
    for (const n of d.dezenas) {
      if (Number.isInteger(n) && n >= 0 && n < TOTAL_NUMBERS) {
        set.add(n);
      }
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

function compute15FriasNums(draws: HistoricalDraw[]): number[] {
  if (draws.length === 0) return [];
  const atrasoMap = new Map<number, number>();
  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    let delay = draws.length;
    for (let i = 0; i < draws.length; i++) {
      if (draws[i].dezenas.includes(n)) {
        delay = i;
        break;
      }
    }
    atrasoMap.set(n, delay);
  }
  return Array.from({ length: TOTAL_NUMBERS }, (_, n) => n)
    .sort((a, b) => (atrasoMap.get(b) ?? 0) - (atrasoMap.get(a) ?? 0) || a - b)
    .slice(0, 15);
}

function compute15QuentesExcludingLastNums(draws: HistoricalDraw[]): number[] {
  if (draws.length === 0) return [];
  const lastDrawSet = new Set(draws[0]?.dezenas ?? []);
  const freqMap = new Map<number, number>();
  for (let n = 0; n < TOTAL_NUMBERS; n++) freqMap.set(n, 0);
  const windowDraws = draws.slice(0, 30);
  for (const d of windowDraws) {
    for (const n of d.dezenas) {
      if (n >= 0 && n < TOTAL_NUMBERS) {
        freqMap.set(n, (freqMap.get(n) ?? 0) + 1);
      }
    }
  }
  return Array.from({ length: TOTAL_NUMBERS }, (_, n) => n)
    .filter((n) => !lastDrawSet.has(n))
    .sort((a, b) => (freqMap.get(b) ?? 0) - (freqMap.get(a) ?? 0) || a - b)
    .slice(0, 15);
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

const STORAGE_THEME_KEY = 'loterias_theme_v1';

function readInitialTheme(): 'light' | 'dark' {
  try {
    const stored = localStorage.getItem(STORAGE_THEME_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export default function App() {
  const [activeModule, setActiveModule] = useState<ActiveModule>('home');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => readInitialTheme());
  const [activeTab, setActiveTab] = useState<TabId>('volante');
  const [lotofacilTab, setLotofacilTab] = useState<LotofacilTabId>('alternativos');
  const [megaSenaTab, setMegaSenaTab] = useState<MegaSenaTabId>('alternativa');
  const [lotofacilSavedCount, setLotofacilSavedCount] = useState<number>(
    () => readStoredLotofacilSavedGames().length
  );
  const [megaSenaSavedCount, setMegaSenaSavedCount] = useState<number>(
    () => readStoredMegaSenaSavedGames().length + readStoredMegaSenaAltSavedGames().length
  );
  const [salvosSubTab, setSalvosSubTab] = useState<'jogos' | 'boloes'>('jogos');
  const [boloesModalityFilter, setBoloesModalityFilter] =
    useState<BolaoModalityFilter>('todas');
  const [boloesReturnModule, setBoloesReturnModule] = useState<
    'lotomania' | 'lotofacil' | 'megasena' | null
  >(null);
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
  const [loto85Analyses, setLoto85Analyses] = useState<Loto85SavedAnalysis[]>(() => {
    const pending = readPendingDeleteLoto85Ids();
    return readStoredLoto85Analyses().filter(
      (a) => !pending.has(a.id) && !pending.has(sanitizeFirestoreId(a.id, 'l85'))
    );
  });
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
  const [isLoadingLast5Draws, setIsLoadingLast5Draws] = useState(false);
  const [officialHistoryTick, setOfficialHistoryTick] = useState(0);
  const [alternativaIncomingPool, setAlternativaIncomingPool] = useState<{
    nums: number[];
    token: number;
  } | null>(null);

  const [drawInput, setDrawInput] = useState('');
  const [checkedDraw, setCheckedDraw] = useState<number[] | null>(null);
  const [activeDrawMeta, setActiveDrawMeta] = useState<DrawRecord | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const selectedRef = useRef<Set<number>>(selected);
  selectedRef.current = selected;
  const volanteTargetRef = useRef<number>(volanteTarget);
  volanteTargetRef.current = volanteTarget;
  const [toggledPresets, setToggledPresets] = useState<Set<VolantePresetKey>>(
    () => new Set()
  );
  const toggledPresetsRef = useRef<Set<VolantePresetKey>>(toggledPresets);
  toggledPresetsRef.current = toggledPresets;
  const autoTargetFromPresetRef = useRef<number | null>(null);
  const latestOfficialRef = useRef<DrawRecord | null>(latestOfficialDraw);
  latestOfficialRef.current = latestOfficialDraw;
  const savedGamesRef = useRef<SavedGame[]>(savedGames);
  savedGamesRef.current = savedGames;
  const loto85AnalysesRef = useRef<Loto85SavedAnalysis[]>(loto85Analyses);
  loto85AnalysesRef.current = loto85Analyses;
  const boloesRef = useRef<BolaoRecord[]>(boloes);
  boloesRef.current = boloes;
  const drawHistoryRef = useRef<DrawRecord[]>(drawHistory);
  drawHistoryRef.current = drawHistory;
  const mergedUidRef = useRef<string | null>(null);
  const isOnlineRef = useRef<boolean>(isOnline);
  isOnlineRef.current = isOnline;
  const retryingDeleteFlushRef = useRef<boolean>(false);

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

  const handleSelectModule = useCallback((mod: ActiveModule) => {
    setActiveModule(mod);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        isDark
          ? '#0B0F17'
          : activeModule === 'megasena'
            ? '#009E4C'
            : activeModule === 'lotofacil'
              ? '#7E22CE'
              : '#EA6A00'
      );
    }
  }, [theme, activeModule]);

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
    const handleStorageChange = (e: StorageEvent) => {
      if (
        e.key === 'lotomania_pending_delete_games_v1' ||
        e.key === 'lotomania_pending_clear_games_before_v1'
      ) {
        setSavedGames((prev) => filterPendingDeletedSavedGames(prev));
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  useEffect(() => {
    if (!authReady || !cloudUid) return;
    let active = true;
    let unsubCloud: (() => void) | null = null;
    setIsCloudSyncing(true);

    const startSync = async () => {
      if (isOnlineRef.current) {
        try {
          await flushPendingSavedGameDeletes(cloudUid);
          await flushPendingLoto85Deletes(cloudUid);
        } catch (err) {
          console.error('Erro ao concluir exclusões pendentes na nuvem:', err);
        }

        if (active && mergedUidRef.current !== cloudUid) {
          try {
            const res = await mergeLocalDataToCloud(
              cloudUid,
              filterPendingDeletedSavedGames(savedGamesRef.current),
              boloesRef.current,
              drawHistoryRef.current,
              {
                lotofacilGames: readStoredLotofacilSavedGames(),
                megaSenaOfficialGames: readStoredMegaSenaSavedGames(),
                megaSenaAltGames: readStoredMegaSenaAltSavedGames(),
                loto85Analyses: loto85AnalysesRef.current,
                pendingDeleteGameIds: readPendingDeleteGameIds(),
                pendingClearGamesBefore: readPendingClearGamesBefore(),
                knownCloudGameIds: readKnownCloudGameIds(cloudUid),
              }
            );
            mergedUidRef.current = cloudUid;
            if (active && res.removedInCloudGameIds.length > 0) {
              const removedSet = new Set(res.removedInCloudGameIds);
              setSavedGames((prev) => prev.filter((g) => !removedSet.has(g.id)));
            }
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
      }

      if (!active) return;

      let firstGamesSnapshot = true;
      unsubCloud = subscribeUserCloudData(cloudUid, {
        onSavedGames: (games, meta) => {
          if (!active) return;
          const pendingDeletes = readPendingDeleteGameIds();
          const clearBefore = readPendingClearGamesBefore();

          const stillOnCloud = games.filter(
            (g) =>
              pendingDeletes.has(g.id) ||
              pendingDeletes.has(sanitizeFirestoreId(g.id, 'game')) ||
              (clearBefore !== null && g.createdAt <= clearBefore)
          );
          if (
            stillOnCloud.length > 0 &&
            isOnlineRef.current &&
            !meta.fromCache &&
            !retryingDeleteFlushRef.current
          ) {
            retryingDeleteFlushRef.current = true;
            void flushPendingSavedGameDeletes(cloudUid)
              .catch(() => {})
              .finally(() => {
                retryingDeleteFlushRef.current = false;
              });
          }

          const visibleCloudGames = filterPendingDeletedSavedGames(games);

          if (!meta.fromCache && !meta.hasPendingWrites) {
            addKnownCloudGameIds(
              cloudUid,
              visibleCloudGames.map((g) => g.id)
            );
            if (visibleCloudGames.length > 0) {
              removeUnsyncedLocalGameIds(visibleCloudGames.map((g) => g.id));
            }
            if (pendingDeletes.size > 0) {
              const onServerIds = new Set<string>();
              for (const g of games) {
                onServerIds.add(g.id);
                onServerIds.add(sanitizeFirestoreId(g.id, 'game'));
              }
              const confirmedGone = Array.from(pendingDeletes).filter(
                (id) => !onServerIds.has(id)
              );
              if (confirmedGone.length > 0) {
                removePendingDeleteGameIds(confirmedGone);
              }
            }
            if (clearBefore && !games.some((g) => g.createdAt <= clearBefore)) {
              setPendingClearGamesBefore(null);
            }
          }

          const unsyncedIds = readUnsyncedLocalGameIds();
          let finalGames = visibleCloudGames;
          if (unsyncedIds.size > 0) {
            const cloudIdSet = new Set(
              visibleCloudGames.flatMap((g) => [g.id, sanitizeFirestoreId(g.id, 'game')])
            );
            const cloudSigSet = new Set(visibleCloudGames.map((g) => g.nums.join(',')));
            const localOnly = filterPendingDeletedSavedGames(
              savedGamesRef.current.filter(
                (g) =>
                  (unsyncedIds.has(g.id) ||
                    unsyncedIds.has(sanitizeFirestoreId(g.id, 'game'))) &&
                  !cloudIdSet.has(g.id) &&
                  !cloudIdSet.has(sanitizeFirestoreId(g.id, 'game')) &&
                  !cloudSigSet.has(g.nums.join(','))
              )
            );
            if (localOnly.length > 0) {
              finalGames = [...localOnly, ...visibleCloudGames].sort((a, b) =>
                b.createdAt.localeCompare(a.createdAt)
              );
            }
          }

          setSavedGames(finalGames);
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
        onLotofacilGames: (cloudLotofacil) => {
          if (!active) return;
          writeStoredLotofacilSavedGames(cloudLotofacil);
          setLotofacilSavedCount(cloudLotofacil.length);
          window.dispatchEvent(new Event('loterias-storage-updated'));
        },
        onMegaSenaGames: (cloudOfficial, cloudAlternativa) => {
          if (!active) return;
          writeStoredMegaSenaSavedGames(cloudOfficial);
          writeStoredMegaSenaAltSavedGames(cloudAlternativa);
          setMegaSenaSavedCount(cloudOfficial.length + cloudAlternativa.length);
          window.dispatchEvent(new Event('loterias-storage-updated'));
        },
        onLoto85Analyses: (cloudL85, meta) => {
          if (!active) return;
          const pendingL85 = readPendingDeleteLoto85Ids();
          const visible = cloudL85.filter(
            (a) =>
              !pendingL85.has(a.id) &&
              !pendingL85.has(sanitizeFirestoreId(a.id, 'l85'))
          );
          if (!meta.fromCache && !meta.hasPendingWrites && pendingL85.size > 0) {
            const onServerIds = new Set<string>(
              cloudL85.flatMap((a) => [a.id, sanitizeFirestoreId(a.id, 'l85')])
            );
            const gone = Array.from(pendingL85).filter((id) => !onServerIds.has(id));
            if (gone.length > 0) removePendingDeleteLoto85Ids(gone);
          }
          setLoto85Analyses(visible);
        },
        onError: (err) => {
          if (!active) return;
          setIsCloudSyncing(false);
          console.error('Erro na sincronização em tempo real:', err);
        },
      });
    };

    void startSync();

    return () => {
      active = false;
      unsubCloud?.();
    };
  }, [authReady, cloudUid, notify]);

  useEffect(() => {
    if (!authReady || !cloudUid || !isOnline) return;
    let active = true;
    const syncPendingOnReconnect = async () => {
      try {
        await flushPendingSavedGameDeletes(cloudUid);
        await flushPendingLoto85Deletes(cloudUid);
      } catch {
        return;
      }
      if (!active) return;
      if (mergedUidRef.current !== cloudUid || readUnsyncedLocalGameIds().size > 0) {
        try {
          const res = await mergeLocalDataToCloud(
            cloudUid,
            filterPendingDeletedSavedGames(savedGamesRef.current),
            boloesRef.current,
            drawHistoryRef.current,
            {
              lotofacilGames: readStoredLotofacilSavedGames(),
              megaSenaOfficialGames: readStoredMegaSenaSavedGames(),
              megaSenaAltGames: readStoredMegaSenaAltSavedGames(),
              loto85Analyses: loto85AnalysesRef.current,
              pendingDeleteGameIds: readPendingDeleteGameIds(),
              pendingClearGamesBefore: readPendingClearGamesBefore(),
              knownCloudGameIds: readKnownCloudGameIds(cloudUid),
            }
          );
          mergedUidRef.current = cloudUid;
          if (active && res.removedInCloudGameIds.length > 0) {
            const removedSet = new Set(res.removedInCloudGameIds);
            setSavedGames((prev) => prev.filter((g) => !removedSet.has(g.id)));
          }
        } catch {
          // keep pending state for next retry
        }
      }
    };
    void syncPendingOnReconnect();
    return () => {
      active = false;
    };
  }, [authReady, cloudUid, isOnline]);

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
      await flushPendingSavedGameDeletes(cloudUid);
      await flushPendingLoto85Deletes(cloudUid);
      const res = await mergeLocalDataToCloud(
        cloudUid,
        filterPendingDeletedSavedGames(savedGamesRef.current),
        boloesRef.current,
        drawHistoryRef.current,
        {
          lotofacilGames: readStoredLotofacilSavedGames(),
          megaSenaOfficialGames: readStoredMegaSenaSavedGames(),
          megaSenaAltGames: readStoredMegaSenaAltSavedGames(),
          loto85Analyses: loto85AnalysesRef.current,
          pendingDeleteGameIds: readPendingDeleteGameIds(),
          pendingClearGamesBefore: readPendingClearGamesBefore(),
          knownCloudGameIds: readKnownCloudGameIds(cloudUid),
        }
      );
      mergedUidRef.current = cloudUid;
      if (res.removedInCloudGameIds.length > 0) {
        const removedSet = new Set(res.removedInCloudGameIds);
        setSavedGames((prev) =>
          filterPendingDeletedSavedGames(prev.filter((g) => !removedSet.has(g.id)))
        );
      }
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
        setOfficialHistoryTick((t) => t + 1);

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
    if (activeModule !== 'lotomania') return;
    if (activeTab !== 'volante' && activeTab !== 'salvos') return;
    setOfficialHistoryTick((t) => t + 1);
    const fromCache = readCachedLatestOfficialDraw();
    if (!fromCache || fromCache.concurso === null) return;
    setLatestOfficialDraw((curr) =>
      !curr || curr.concurso === null || fromCache.concurso! > curr.concurso
        ? fromCache
        : curr
    );
  }, [activeModule, activeTab]);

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
    writeStoredLoto85Analyses(loto85Analyses);
  }, [loto85Analyses]);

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

  const handleCompleteRemaining = useCallback(() => {
    if (selected.size >= volanteTarget) {
      notify(`O volante já possui ${selected.size} dezenas (meta: ${volanteTarget}).`, 'info');
      return;
    }
    const needed = volanteTarget - selected.size;
    const availablePool = Array.from({ length: TOTAL_NUMBERS }, (_, n) => n).filter(
      (n) => !selected.has(n) && !excluded.has(n)
    );
    if (availablePool.length < needed) {
      notify('Não há dezenas livres suficientes (considerando exclusões) para completar a meta.', 'warning');
      return;
    }
    const shuffled = [...availablePool].sort(() => Math.random() - 0.5);
    const added = shuffled.slice(0, needed);
    const nextSel = new Set(selected);
    added.forEach((n) => nextSel.add(n));
    setSelected(nextSel);
    notify(`${needed} ${needed === 1 ? 'dezena completada' : 'dezenas completadas'} aleatoriamente para atingir a meta de ${volanteTarget}.`, 'success');
  }, [selected, volanteTarget, excluded, notify]);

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
    setToggledPresets(new Set());
    autoTargetFromPresetRef.current = null;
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
    setToggledPresets(new Set());
    autoTargetFromPresetRef.current = null;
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
      setActiveModule('lotomania');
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
    setToggledPresets(new Set());
    autoTargetFromPresetRef.current = null;
    setSelected(new Set(res.nums));
    setVolanteSourceMeta(null);
    setActiveModule('lotomania');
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

  const loadMergedOfficialDraws = useCallback(async (): Promise<
    HistoricalDraw[]
  > => {
    const cached = readCachedOfficialHistory();
    const extraLocal = latestOfficialRef.current
      ? [latestOfficialRef.current, ...drawHistoryRef.current]
      : drawHistoryRef.current;

    let mergedOfficial = cached?.draws ?? [];
    let draws = mergeOfficialWithLocalDraws(mergedOfficial, extraLocal);

    if (
      isOnline &&
      (draws.length < 30 || isCachedHistoryStale(cached, 5 * 60 * 1000))
    ) {
      setIsLoadingLast5Draws(true);
      try {
        const res = await fetch('/api/lotomania/historico?limit=all', {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (res.ok && json && Array.isArray(json.concursos)) {
          const fetched: HistoricalDraw[] = [];
          for (const item of json.concursos) {
            if (
              item &&
              typeof item.concurso === 'number' &&
              Array.isArray(item.dezenas) &&
              item.dezenas.length === DRAW_SIZE
            ) {
              const dezenas = item.dezenas
                .map((n: unknown) => Number(n))
                .filter(
                  (n: number) => Number.isInteger(n) && n >= 0 && n <= 99
                )
                .sort((a: number, b: number) => a - b);
              if (dezenas.length === DRAW_SIZE) {
                fetched.push({
                  concurso: item.concurso,
                  data: typeof item.data === 'string' ? item.data : '',
                  dezenas,
                });
              }
            }
          }

          if (fetched.length > 0) {
            const byConcurso = new Map<number, HistoricalDraw>();
            for (const d of mergedOfficial) byConcurso.set(d.concurso, d);
            for (const d of fetched) byConcurso.set(d.concurso, d);
            mergedOfficial = Array.from(byConcurso.values()).sort(
              (a, b) => b.concurso - a.concurso
            );
            const nowIso = new Date().toISOString();
            writeCachedOfficialHistory(
              mergedOfficial,
              typeof json.fonte === 'string'
                ? json.fonte
                : cached?.fonte || 'Histórico oficial Caixa',
              typeof json.atualizadoEm === 'string' ? json.atualizadoEm : nowIso
            );
            setOfficialHistoryTick((t) => t + 1);
            draws = mergeOfficialWithLocalDraws(mergedOfficial, extraLocal);
          }
        }
      } catch {
        // Fallback to cached/local draws if available
      } finally {
        setIsLoadingLast5Draws(false);
      }
    }

    return draws;
  }, [isOnline]);

  const presetNumberGroups = useMemo(() => {
    const cached = readCachedOfficialHistory();
    const extraLocal = latestOfficialDraw
      ? [latestOfficialDraw, ...drawHistory]
      : drawHistory;
    const draws = mergeOfficialWithLocalDraws(cached?.draws ?? [], extraLocal);
    return {
      draws,
      lastDraw: computeLastDrawNums(draws),
      last5: computeLast5DrawsNums(draws),
      frias15: compute15FriasNums(draws),
      quentes15: compute15QuentesExcludingLastNums(draws),
    };
  }, [latestOfficialDraw, drawHistory, officialHistoryTick]);

  const isLastDrawSelected = useMemo(
    () =>
      presetNumberGroups.lastDraw.length > 0 &&
      presetNumberGroups.lastDraw.every((n) => selected.has(n)),
    [presetNumberGroups.lastDraw, selected]
  );

  const isLast5DrawsSelected = useMemo(
    () =>
      presetNumberGroups.last5.length > 0 &&
      presetNumberGroups.last5.every((n) => selected.has(n)),
    [presetNumberGroups.last5, selected]
  );

  const is15FriasSelected = useMemo(
    () =>
      presetNumberGroups.frias15.length > 0 &&
      presetNumberGroups.frias15.every((n) => selected.has(n)),
    [presetNumberGroups.frias15, selected]
  );

  const is15QuentesSelected = useMemo(
    () =>
      presetNumberGroups.quentes15.length > 0 &&
      presetNumberGroups.quentes15.every((n) => selected.has(n)),
    [presetNumberGroups.quentes15, selected]
  );

  const buildCombinedPresetMeta = useCallback(
    (
      sel: Set<number>,
      groups: Record<VolantePresetKey, number[]>,
      draws: HistoricalDraw[]
    ): VolanteSourceMeta | null => {
      const parts: string[] = [];
      const lastDraw = draws[0];
      if (groups.lastDraw.length > 0 && groups.lastDraw.every((n) => sel.has(n))) {
        parts.push(
          lastDraw?.concurso ? `Último Conc. ${lastDraw.concurso}` : 'Último Concurso'
        );
      } else if (groups.last5.length > 0 && groups.last5.every((n) => sel.has(n))) {
        const last5 = draws.slice(0, 5);
        const newestConc = last5[0]?.concurso;
        const oldestConc = last5[last5.length - 1]?.concurso;
        const rangeLabel =
          newestConc && oldestConc && newestConc !== oldestConc
            ? `${oldestConc}–${newestConc}`
            : newestConc
              ? `${newestConc}`
              : `${last5.length} conc.`;
        parts.push(`Últimos ${last5.length} conc. (${rangeLabel})`);
      }
      if (groups.quentes15.length > 0 && groups.quentes15.every((n) => sel.has(n))) {
        parts.push('15 Quentes');
      }
      if (groups.frias15.length > 0 && groups.frias15.every((n) => sel.has(n))) {
        parts.push('15 Frias');
      }
      if (parts.length === 0) return null;
      return {
        titulo: parts.join(' + '),
        origemLabel: 'Volante',
        saveOrigin: 'manual',
        nota: `${sel.size} dezenas selecionadas na grade (${parts.join(', ')})`,
      };
    },
    []
  );

  const togglePresetGroupOnVolante = useCallback(
    async (key: VolantePresetKey) => {
      const draws = await loadMergedOfficialDraws();
      if (draws.length === 0) {
        notify(
          'Nenhum concurso carregado ainda. Conecte-se à internet ou registre concursos no Conferidor.',
          'warning'
        );
        return;
      }

      const groups: Record<VolantePresetKey, number[]> = {
        lastDraw: computeLastDrawNums(draws),
        last5: computeLast5DrawsNums(draws),
        frias15: compute15FriasNums(draws),
        quentes15: compute15QuentesExcludingLastNums(draws),
      };

      const groupNums = groups[key];
      if (groupNums.length === 0) return;

      const lastDraw = draws[0];
      const last5 = draws.slice(0, 5);
      const newestConc = last5[0]?.concurso;
      const oldestConc = last5[last5.length - 1]?.concurso;
      const rangeLabel =
        newestConc && oldestConc && newestConc !== oldestConc
          ? `${oldestConc}–${newestConc}`
          : newestConc
            ? `${newestConc}`
            : `${last5.length} conc.`;

      const labelMap: Record<VolantePresetKey, string> = {
        lastDraw: lastDraw?.concurso
          ? `Último concurso (${lastDraw.concurso})`
          : 'Último concurso',
        last5: `Últimos ${last5.length} concursos (${rangeLabel})`,
        frias15: '15 Frias',
        quentes15: `15 Quentes (Sem Conc. ${lastDraw?.concurso ?? 'Último'})`,
      };
      const label = labelMap[key];

      const currentSelected = selectedRef.current;
      const isActive = groupNums.every((n) => currentSelected.has(n));

      if (isActive) {
        // Protect numbers belonging to other simultaneously active presets
        // (skip lastDraw protection when turning off last5 unless lastDraw was explicitly toggled on)
        const protectedNums = new Set<number>();
        const protectableKeys: VolantePresetKey[] = ['lastDraw', 'frias15', 'quentes15'];
        for (const otherKey of protectableKeys) {
          if (otherKey === key) continue;
          if (
            key === 'last5' &&
            otherKey === 'lastDraw' &&
            !toggledPresetsRef.current.has('lastDraw')
          ) {
            continue;
          }
          const otherNums = groups[otherKey];
          if (otherNums.length > 0 && otherNums.every((n) => currentSelected.has(n))) {
            for (const n of otherNums) protectedNums.add(n);
          }
        }

        const nextToggled = new Set(toggledPresetsRef.current);
        nextToggled.delete(key);
        toggledPresetsRef.current = nextToggled;
        setToggledPresets(nextToggled);
        const nextSel = new Set(currentSelected);
        let removedCount = 0;
        for (const n of groupNums) {
          if (!protectedNums.has(n) && nextSel.delete(n)) {
            removedCount++;
          }
        }

        setSelected(nextSel);
        setFixed((prev) => {
          if (prev.size === 0) return prev;
          const next = new Set<number>();
          prev.forEach((n) => {
            if (nextSel.has(n)) next.add(n);
          });
          return next;
        });

        if (
          autoTargetFromPresetRef.current !== null &&
          volanteTargetRef.current === autoTargetFromPresetRef.current &&
          nextSel.size <= BET_SIZE
        ) {
          autoTargetFromPresetRef.current = null;
          setVolanteTarget(BET_SIZE);
        }

        setVolanteSourceMeta(
          nextSel.size > 0 ? buildCombinedPresetMeta(nextSel, groups, draws) : null
        );
        notify(
          `${label}: ${removedCount} dezena${removedCount === 1 ? '' : 's'} desmarcada${removedCount === 1 ? '' : 's'} (${nextSel.size} na grade).`,
          'info'
        );
        return;
      }

      const nextToggled = new Set(toggledPresetsRef.current);
      nextToggled.add(key);
      toggledPresetsRef.current = nextToggled;
      setToggledPresets(nextToggled);
      const nextSel = new Set(currentSelected);
      let addedCount = 0;
      for (const n of groupNums) {
        if (!nextSel.has(n)) addedCount++;
        nextSel.add(n);
      }

      setExcluded((prev) => {
        let hasOverlap = false;
        for (const n of groupNums) {
          if (prev.has(n)) {
            hasOverlap = true;
            break;
          }
        }
        if (!hasOverlap) return prev;
        const next = new Set(prev);
        for (const n of groupNums) next.delete(n);
        return next;
      });

      setSelected(nextSel);
      if (nextSel.size > volanteTargetRef.current) {
        const nextTarget = nextSel.size <= BET_SIZE ? BET_SIZE : nextSel.size;
        autoTargetFromPresetRef.current = nextTarget > BET_SIZE ? nextTarget : null;
        setVolanteTarget(nextTarget);
      }

      setVolanteSourceMeta(buildCombinedPresetMeta(nextSel, groups, draws));
      notify(
        `${label}: +${addedCount} dezena${addedCount === 1 ? '' : 's'} marcada${addedCount === 1 ? '' : 's'} na grade (${nextSel.size} no volante).`,
        'success'
      );
    },
    [buildCombinedPresetMeta, loadMergedOfficialDraws, notify]
  );

  const handleToggleLastDraw = useCallback(
    () => togglePresetGroupOnVolante('lastDraw'),
    [togglePresetGroupOnVolante]
  );

  const handleSelectLast5Draws = useCallback(
    () => togglePresetGroupOnVolante('last5'),
    [togglePresetGroupOnVolante]
  );

  const handleGenerateLast5Balanced50 = useCallback(async () => {
    const draws = await loadMergedOfficialDraws();
    const last5 = draws.slice(0, 5);
    if (last5.length === 0) {
      notify(
        'Nenhum concurso carregado ainda. Conecte-se à internet ou registre concursos no Conferidor.',
        'warning'
      );
      return;
    }

    const recentSet = new Set<number>();
    for (const d of last5) {
      for (const n of d.dezenas) {
        if (Number.isInteger(n) && n >= 0 && n <= 99) {
          recentSet.add(n);
        }
      }
    }

    const atrasoMap = new Map<number, number>();
    for (let n = 0; n < TOTAL_NUMBERS; n++) {
      let delay = draws.length;
      for (let i = 0; i < draws.length; i++) {
        if (draws[i].dezenas.includes(n)) {
          delay = i;
          break;
        }
      }
      atrasoMap.set(n, delay);
    }

    const recentList = Array.from(recentSet).sort((a, b) => a - b);
    const outsideList = Array.from({ length: TOTAL_NUMBERS }, (_, n) => n)
      .filter((n) => !recentSet.has(n))
      .sort(
        (a, b) =>
          (atrasoMap.get(b) ?? 0) - (atrasoMap.get(a) ?? 0) || a - b
      );

    const fixedClean = Array.from(fixed).filter((n) => !excluded.has(n));
    const fixedRecent = fixedClean.filter((n) => recentSet.has(n));
    const fixedOutside = fixedClean.filter((n) => !recentSet.has(n));

    const availRecentFree = recentList.filter(
      (n) => !excluded.has(n) && !fixed.has(n)
    );
    const availOutsideFree = outsideList.filter(
      (n) => !excluded.has(n) && !fixed.has(n)
    );

    const totalAvail =
      fixedRecent.length +
      fixedOutside.length +
      availRecentFree.length +
      availOutsideFree.length;
    if (totalAvail < BET_SIZE) {
      notify(
        `Existem apenas ${totalAvail} dezenas disponíveis fora das excluídas (necessário 50).`,
        'warning'
      );
      return;
    }

    const maxRecentPossible = Math.min(
      fixedRecent.length + availRecentFree.length,
      BET_SIZE - fixedOutside.length
    );
    const minRecentPossible = Math.max(
      fixedRecent.length,
      BET_SIZE - (fixedOutside.length + availOutsideFree.length)
    );

    const proportionalRecent = Math.round(
      (BET_SIZE * recentSet.size) / TOTAL_NUMBERS
    );
    const desiredRecent = Math.min(35, Math.max(33, proportionalRecent));
    const targetRecent = Math.min(
      maxRecentPossible,
      Math.max(minRecentPossible, desiredRecent)
    );
    const targetOutside = BET_SIZE - targetRecent;

    const needRecent = Math.max(0, targetRecent - fixedRecent.length);
    const needOutside = Math.max(0, targetOutside - fixedOutside.length);

    // Prioritize overdue numbers (5+ draws) while leaving enough pool to balance parity/halves/quadrants
    const overduePoolSize = Math.min(
      availOutsideFree.length,
      Math.max(needOutside + 8, Math.ceil(availOutsideFree.length * 0.75))
    );
    const overduePriorityPool = availOutsideFree.slice(0, overduePoolSize);

    let bestSet: Set<number> | null = null;
    let bestScore = Infinity;

    for (let trial = 0; trial < 100; trial++) {
      const pickedRecent = shuffle(availRecentFree).slice(0, needRecent);
      const pickedOutside = shuffle(overduePriorityPool).slice(0, needOutside);
      const combined = [
        ...fixedRecent,
        ...fixedOutside,
        ...pickedRecent,
        ...pickedOutside,
      ];
      if (combined.length < BET_SIZE) continue;

      let pares = 0;
      let baixas = 0;
      const qCounts = [0, 0, 0, 0];
      let delayBonus = 0;

      for (const n of combined) {
        if (n % 2 === 0) pares++;
        if (n < 50) baixas++;
        qCounts[getQuadrantePadrao(n)]++;
        if (!recentSet.has(n)) {
          delayBonus += atrasoMap.get(n) ?? 0;
        }
      }

      const quadDev =
        Math.abs(qCounts[0] - 12.5) +
        Math.abs(qCounts[1] - 12.5) +
        Math.abs(qCounts[2] - 12.5) +
        Math.abs(qCounts[3] - 12.5);
      const score =
        Math.abs(pares - 25) * 3 +
        Math.abs(baixas - 25) * 2 +
        quadDev -
        delayBonus * 0.03;

      if (score < bestScore) {
        bestScore = score;
        bestSet = new Set(combined);
      }
    }

    if (!bestSet) return;

    let actualRecent = 0;
    let actualOutside = 0;
    bestSet.forEach((n) => {
      if (recentSet.has(n)) actualRecent++;
      else actualOutside++;
    });

    setToggledPresets(new Set());
    autoTargetFromPresetRef.current = null;
    setVolanteTarget(BET_SIZE);
    setSelected(bestSet);

    const newestConc = last5[0]?.concurso;
    const oldestConc = last5[last5.length - 1]?.concurso;
    const rangeLabel =
      newestConc && oldestConc && newestConc !== oldestConc
        ? `${oldestConc}–${newestConc}`
        : newestConc
          ? `${newestConc}`
          : `${last5.length} conc.`;

    setVolanteSourceMeta({
      titulo: `50 nº · Últ. 5 + atrasadas (${rangeLabel})`,
      origemLabel: 'Volante',
      saveOrigin: 'principal',
      nota: `${actualRecent} dos últimos ${last5.length} conc. + ${actualOutside} atrasadas (5+ conc.) · proporção real (~14+6)`,
    });

    notify(
      `50 dezenas geradas: ${actualRecent} dos últimos ${last5.length} conc. + ${actualOutside} atrasadas (5+ conc.).`,
      'success'
    );
  }, [excluded, fixed, loadMergedOfficialDraws, notify]);

  const handleSelect15Frias = useCallback(
    () => togglePresetGroupOnVolante('frias15'),
    [togglePresetGroupOnVolante]
  );

  const handleSelect15QuentesExcludingLast = useCallback(
    () => togglePresetGroupOnVolante('quentes15'),
    [togglePresetGroupOnVolante]
  );

  const handleApplyPastedGame = useCallback(
    (numbers: number[], options?: { append?: boolean }) => {
      if (numbers.length === 0) {
        notify('Nenhuma dezena válida (00 a 99) encontrada no texto colado.', 'warning');
        return;
      }

      const append = Boolean(options?.append);
      const nextSel = append
        ? new Set([...selected, ...numbers])
        : new Set(numbers);

      // Desbloqueia qualquer dezena que estivesse marcada como excluída
      setExcluded((prev) => {
        const next = new Set(prev);
        nextSel.forEach((n) => next.delete(n));
        return next;
      });

      // Mantém fixas apenas se pertencerem ao novo conjunto
      setFixed((prev) => {
        const next = new Set<number>();
        prev.forEach((n) => {
          if (nextSel.has(n)) next.add(n);
        });
        return next;
      });

      if (!append) {
        setToggledPresets(new Set());
        autoTargetFromPresetRef.current = null;
      }
      setSelected(nextSel);
      const newTarget = Math.max(1, Math.min(TOTAL_NUMBERS, nextSel.size));
      setVolanteTarget(newTarget);

      const title =
        nextSel.size === BET_SIZE
          ? 'Jogo Colado (50 dezenas)'
          : `Jogo Colado (${nextSel.size} dezenas)`;

      setVolanteSourceMeta({
        titulo: title,
        origemLabel: 'Volante',
        saveOrigin: 'manual',
        nota: `${nextSel.size} dezenas coladas manualmente no volante`,
      });

      notify(
        `${nextSel.size} ${nextSel.size === 1 ? 'dezena carregada' : 'dezenas carregadas'} e marcadas no volante com sucesso!`,
        'success'
      );
    },
    [selected, notify]
  );

  const handleInvertSelection = useCallback(() => {
    if (selected.size === 0 || selected.size >= TOTAL_NUMBERS) return;
    const comp = getEspelho(selected);
    const hadLocks = fixed.size > 0 || excluded.size > 0;
    setToggledPresets(new Set());
    autoTargetFromPresetRef.current = null;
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
    setToggledPresets(new Set());
    autoTargetFromPresetRef.current = null;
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
        addPendingDeleteGameIds([existingGame.id]);
        removeUnsyncedLocalGameIds([existingGame.id]);
        removePendingDeleteGameIds([updatedItem.id]);
        setSavedGames((prev) => [
          updatedItem,
          ...prev.filter((g) => g.id !== existingGame.id),
        ]);
        if (cloudUid && isOnlineRef.current) {
          void cloudDeleteSavedGame(cloudUid, existingGame.id).catch(() => {});
          void cloudSaveGames(cloudUid, [updatedItem])
            .then(() => {
              addKnownCloudGameIds(cloudUid, [updatedItem.id]);
            })
            .catch(() => {
              addUnsyncedLocalGameIds([updatedItem.id]);
              notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning');
            });
        } else {
          addUnsyncedLocalGameIds([updatedItem.id]);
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
      removePendingDeleteGameIds([next.id]);
      setSavedGames((prev) => [next, ...prev]);
      if (cloudUid && isOnlineRef.current) {
        void cloudSaveGames(cloudUid, [next])
          .then(() => {
            addKnownCloudGameIds(cloudUid, [next.id]);
          })
          .catch(() => {
            addUnsyncedLocalGameIds([next.id]);
            notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning');
          });
      } else {
        addUnsyncedLocalGameIds([next.id]);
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
      const addedIds = toAdd.map((g) => g.id);
      removePendingDeleteGameIds(addedIds);
      setSavedGames((prev) => [...toAdd, ...prev]);
      if (cloudUid && isOnlineRef.current) {
        void cloudSaveGames(cloudUid, toAdd)
          .then(() => {
            addKnownCloudGameIds(cloudUid, addedIds);
          })
          .catch(() => {
            addUnsyncedLocalGameIds(addedIds);
            notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning');
          });
      } else {
        addUnsyncedLocalGameIds(addedIds);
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
      const addedIds = newItems.map((g) => g.id);
      removePendingDeleteGameIds(addedIds);
      setSavedGames((prev) => [...newItems, ...prev]);
      if (cloudUid && isOnlineRef.current) {
        void cloudSaveGames(cloudUid, newItems)
          .then(() => {
            addKnownCloudGameIds(cloudUid, addedIds);
          })
          .catch(() => {
            addUnsyncedLocalGameIds(addedIds);
            notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning');
          });
      } else {
        addUnsyncedLocalGameIds(addedIds);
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
      const addedIds = newItems.map((g) => g.id);
      removePendingDeleteGameIds(addedIds);
      setSavedGames((prev) => [...newItems, ...prev]);
      if (cloudUid && isOnlineRef.current) {
        void cloudSaveGames(cloudUid, newItems)
          .then(() => {
            addKnownCloudGameIds(cloudUid, addedIds);
          })
          .catch(() => {
            addUnsyncedLocalGameIds(addedIds);
            notify('Salvo localmente, mas falhou ao enviar para a nuvem.', 'warning');
          });
      } else {
        addUnsyncedLocalGameIds(addedIds);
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
      addPendingDeleteGameIds([id]);
      removeUnsyncedLocalGameIds([id]);
      setSavedGames((prev) => prev.filter((g) => g.id !== id));
      if (cloudUid && isOnlineRef.current) {
        void cloudDeleteSavedGame(cloudUid, id).catch(() => {
          notify(
            'Jogo removido localmente; sincronizando exclusão na nuvem na próxima tentativa.',
            'warning'
          );
        });
      }
      notify('Jogo removido de Meus Jogos.', 'info');
    },
    [cloudUid, notify]
  );

  const handleClearAllSaved = useCallback(() => {
    const clearIso = new Date().toISOString();
    const idsToDelete = savedGamesRef.current.map((g) => g.id);
    setPendingClearGamesBefore(clearIso);
    if (idsToDelete.length > 0) {
      addPendingDeleteGameIds(idsToDelete);
      removeUnsyncedLocalGameIds(idsToDelete);
    }
    setSavedGames([]);
    if (cloudUid && isOnlineRef.current) {
      void cloudClearAllSavedGames(cloudUid, idsToDelete, clearIso)
        .then(() => {
          setPendingClearGamesBefore(null);
          if (idsToDelete.length > 0) {
            removePendingDeleteGameIds(idsToDelete);
          }
        })
        .catch(() => {
          notify(
            'Jogos removidos localmente; sincronizando limpeza na nuvem na próxima tentativa.',
            'warning'
          );
        });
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
      setActiveModule('lotomania');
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
      setActiveModule('lotomania');
      setActiveTab('fechamento');
      notify(
        `Fechamento ${preset.shortLabel} montado com as ${nums.length} dezenas do ${sourceLabel}.`,
        'success'
      );
    },
    [notify]
  );

  const handleSendPoolToAlternativa = useCallback(
    (nums: number[]) => {
      const sorted = Array.from(
        new Set(
          nums.filter(
            (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 99
          )
        )
      ).sort((a, b) => a - b);

      if (sorted.length < BET_SIZE) {
        notify(
          `Selecione de 50 a 100 dezenas para levar para a grade da Alternativa (atual: ${sorted.length}).`,
          'warning'
        );
        return;
      }

      setAlternativaIncomingPool({ nums: sorted, token: Date.now() });
      setActiveModule('lotomania');
      setActiveTab('alternativa');
      notify(
        `${sorted.length} dezenas levadas para a grade da Alternativa.`,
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
      setActiveModule('lotomania');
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
        games.map((g) => {
          const isAlternativa = g.nums.length > BET_SIZE;
          return {
            titulo: g.titulo,
            nums: g.nums,
            origem: g.origem,
            nota: isAlternativa
              ? `Alternativa (${g.nums.length} dezenas/jogo · Importado de texto)`
              : 'Importado de texto',
          };
        })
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
        const restoredIds = payload.savedGames.map((g) => g.id);
        setPendingClearGamesBefore(null);
        clearAllPendingDeleteGameIds();
        if (cloudUid) {
          removeKnownCloudGameIds(cloudUid, restoredIds);
        }
        addUnsyncedLocalGameIds(restoredIds);
        setSavedGames(payload.savedGames);
        setDrawHistory(payload.drawHistory);
        setBoloes(payload.boloes);
        setFixed(new Set(payload.fixed));
        setExcluded(new Set(payload.excluded));
        setBetPrice(payload.betPrice);
        if (cloudUid && isOnlineRef.current) {
          void cloudReplaceAllData(
            cloudUid,
            oldGameIds,
            oldBolaoIds,
            oldDrawIds,
            payload.savedGames,
            payload.boloes,
            payload.drawHistory
          )
            .then(() => {
              removeUnsyncedLocalGameIds(restoredIds);
              addKnownCloudGameIds(cloudUid, restoredIds);
            })
            .catch(() => {});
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
        const incomingIds = incomingGames.map((g) => g.id);
        removePendingDeleteGameIds(incomingIds);
        setSavedGames([...incomingGames, ...savedGames]);
        if (cloudUid && isOnlineRef.current) {
          void cloudSaveGames(cloudUid, incomingGames)
            .then(() => {
              addKnownCloudGameIds(cloudUid, incomingIds);
            })
            .catch(() => {
              addUnsyncedLocalGameIds(incomingIds);
            });
        } else {
          addUnsyncedLocalGameIds(incomingIds);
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
        modalidade: 'lotomania',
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

  const handleSaveLoto85Analysis = useCallback(
    (item: Omit<Loto85SavedAnalysis, 'id' | 'createdAt'>) => {
      const next: Loto85SavedAnalysis = {
        ...item,
        id: `l85-${createId()}`,
        createdAt: new Date().toISOString(),
      };
      removePendingDeleteLoto85Ids([next.id]);
      setLoto85Analyses((prev) => [next, ...prev]);
      if (cloudUid && isOnlineRef.current) {
        void cloudSaveLoto85Analysis(cloudUid, next).catch(() => {
          notify('Análise salva localmente; erro ao enviar para a nuvem.', 'warning');
        });
      }
      notify(`Análise "${next.titulo}" salva em Loto 85.`, 'success');
    },
    [cloudUid, notify]
  );

  const handleDeleteLoto85Analysis = useCallback(
    (id: string) => {
      addPendingDeleteLoto85Ids([id]);
      setLoto85Analyses((prev) => prev.filter((a) => a.id !== id));
      if (cloudUid && isOnlineRef.current) {
        void cloudDeleteLoto85Analysis(cloudUid, id).catch(() => {
          notify('Análise removida localmente; sincronizando exclusão na nuvem.', 'warning');
        });
      }
      notify('Análise Loto 85 excluída.', 'info');
    },
    [cloudUid, notify]
  );

  const lotomaniaNavItems: {
    id: TabId;
    label: string;
    mobileLabel: string;
    icon: typeof Grid2x2;
  }[] = [
    { id: 'volante', label: 'Volante', mobileLabel: 'Volante', icon: Grid2x2 },
    { id: 'fechamento', label: 'Fechamento', mobileLabel: 'Fechar', icon: Layers },
    { id: 'analisador', label: 'Analisador', mobileLabel: 'Analisar', icon: BarChart3 },
    { id: 'imagem', label: 'Imagem', mobileLabel: 'Imagem', icon: ImageIcon },
    { id: 'alternativa', label: 'Alternativa', mobileLabel: 'Altern.', icon: Sparkles },
    { id: 'loto85', label: 'Loto 85', mobileLabel: 'Loto 85', icon: Target },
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

  const lotofacilNavItems: {
    id: LotofacilTabId;
    label: string;
    mobileLabel: string;
    icon: typeof Sparkles;
  }[] = [
    {
      id: 'alternativos',
      label: 'Jogos Alternativos',
      mobileLabel: 'Alternat.',
      icon: Sparkles,
    },
    {
      id: 'oficiais',
      label: 'Jogos Oficiais',
      mobileLabel: 'Oficiais',
      icon: ShieldCheck,
    },
    {
      id: 'analisador',
      label: 'Analisador',
      mobileLabel: 'Analisar',
      icon: BarChart3,
    },
    {
      id: 'salvos',
      label:
        lotofacilSavedCount > 0 ? `Meus Jogos (${lotofacilSavedCount})` : 'Meus Jogos',
      mobileLabel:
        lotofacilSavedCount > 0 ? `Salvos (${lotofacilSavedCount})` : 'Salvos',
      icon: Bookmark,
    },
  ];

  const megaSenaNavItems: {
    id: MegaSenaTabId;
    label: string;
    mobileLabel: string;
    icon: typeof LayoutGrid;
  }[] = [
    {
      id: 'alternativa',
      label: 'Alternativa',
      mobileLabel: 'Alternat.',
      icon: Sparkles,
    },
    {
      id: 'visao-geral',
      label: 'Visão Geral',
      mobileLabel: 'Resumo',
      icon: LayoutGrid,
    },
    {
      id: 'volante',
      label: 'Volante',
      mobileLabel: 'Volante',
      icon: Grid3x3,
    },
    {
      id: 'analisador',
      label: 'Estatísticas',
      mobileLabel: 'Análise',
      icon: BarChart3,
    },
    {
      id: 'conferidor',
      label: 'Conferidor',
      mobileLabel: 'Conferir',
      icon: CheckSquare,
    },
    {
      id: 'salvos',
      label:
        megaSenaSavedCount > 0 ? `Meus Jogos (${megaSenaSavedCount})` : 'Meus Jogos',
      mobileLabel:
        megaSenaSavedCount > 0 ? `Salvos (${megaSenaSavedCount})` : 'Salvos',
      icon: Bookmark,
    },
  ];

  const activeModuleSubNav =
    activeModule === 'lotomania'
      ? {
          moduleName: 'Lotomania',
          ariaLabel: 'Ferramentas da Lotomania',
          brandTextClass: 'text-[#EA6A00] dark:text-orange-400',
          hoverTextClass: 'hover:text-[#EA6A00] dark:hover:text-orange-400',
          accentBarClass: 'bg-[#EA6A00]',
          focusOutlineClass: 'focus-visible:outline-[#EA6A00]',
          items: lotomaniaNavItems,
          currentTabId: activeTab,
          onSelectTab: (id: string) => setActiveTab(id as TabId),
        }
      : activeModule === 'lotofacil'
        ? {
            moduleName: 'Lotofácil',
            ariaLabel: 'Ferramentas da Lotofácil',
            brandTextClass: 'text-[#7E22CE] dark:text-purple-400',
            hoverTextClass: 'hover:text-[#7E22CE] dark:hover:text-purple-400',
            accentBarClass: 'bg-[#7E22CE]',
            focusOutlineClass: 'focus-visible:outline-[#7E22CE]',
            items: lotofacilNavItems,
            currentTabId: lotofacilTab,
            onSelectTab: (id: string) => setLotofacilTab(id as LotofacilTabId),
          }
        : activeModule === 'megasena'
          ? {
              moduleName: 'Mega-Sena',
              ariaLabel: 'Ferramentas da Mega-Sena',
              brandTextClass: 'text-[#009E4C] dark:text-emerald-400',
              hoverTextClass: 'hover:text-[#009E4C] dark:hover:text-emerald-400',
              accentBarClass: 'bg-[#009E4C]',
              focusOutlineClass: 'focus-visible:outline-[#009E4C]',
              items: megaSenaNavItems,
              currentTabId: megaSenaTab,
              onSelectTab: (id: string) => setMegaSenaTab(id as MegaSenaTabId),
            }
          : null;

  const moduleNavItems: {
    id: ActiveModule;
    label: string;
    mobileLabel: string;
    icon: typeof Home;
    accentBar: string;
    activeText: string;
  }[] = [
    {
      id: 'home',
      label: 'Página Inicial',
      mobileLabel: 'Início',
      icon: Home,
      accentBar: 'bg-[#141923] dark:bg-white',
      activeText: 'text-[#141923] dark:text-white',
    },
    {
      id: 'megasena',
      label: 'Mega-Sena',
      mobileLabel: 'Mega-Sena',
      icon: Clover,
      accentBar: 'bg-[#009E4C]',
      activeText: 'text-[#009E4C] dark:text-emerald-400',
    },
    {
      id: 'lotomania',
      label: 'Lotomania',
      mobileLabel: 'Lotomania',
      icon: Grid2x2,
      accentBar: 'bg-[#EA6A00]',
      activeText: 'text-[#EA6A00] dark:text-orange-400',
    },
    {
      id: 'lotofacil',
      label: 'Lotofácil',
      mobileLabel: 'Lotofácil',
      icon: Grid3x3,
      accentBar: 'bg-[#7E22CE]',
      activeText: 'text-[#7E22CE] dark:text-purple-400',
    },
  ];

  const homeOverviewCounts = useMemo(() => {
    const lotofacilGames = readStoredLotofacilSavedGames();
    const lotofacilCached = readCachedLotofacilHistory();
    const megasenaGames = readStoredMegaSenaSavedGames();
    const megasenaAltGames = readStoredMegaSenaAltSavedGames();
    const megasenaCached = readCachedMegaSenaHistory();
    return {
      lotinhaSavedCount: lotofacilGames.length,
      megasenaSavedCount: megasenaGames.length + megasenaAltGames.length,
      latestLotofacilConcurso: lotofacilCached?.draws[0]?.concurso ?? null,
      latestMegasenaConcurso: megasenaCached?.draws[0]?.concurso ?? null,
    };
  }, [activeModule, lotofacilSavedCount, megaSenaSavedCount]);

  return (
    <>
    <div className="app-main-shell min-h-screen flex flex-col bg-[#F5F6F8] dark:bg-[#0B0F17] text-[#141923] dark:text-slate-100 transition-colors duration-200">
      {/* TOP BAR: strict 3-zone single-row contract */}
      <header className="no-print bg-white dark:bg-[#131924] border-b border-slate-200 dark:border-slate-800 md:sticky md:top-0 z-30">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => handleSelectModule('home')}
            className="font-display text-base sm:text-lg font-extrabold tracking-tight text-[#141923] dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00]"
          >
            LOTERIAS
          </button>

          {/* Zone 2: 4 clean single-line module links */}
          <nav
            aria-label="Modalidades do sistema"
            className="hidden md:flex items-center gap-5 lg:gap-7 h-full overflow-x-auto"
          >
            {moduleNavItems.map((item) => {
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => handleSelectModule(item.id)}
                  className={`relative h-full inline-flex items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00] ${
                    active
                      ? `${item.activeText} font-bold`
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-0 left-0 right-0 h-[2px] ${item.accentBar}`}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Theme toggle + primary action */}
          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
              title={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {theme === 'dark' ? 'Claro' : 'Escuro'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!cloudUser) {
                  void handleSignInCloud();
                } else if (activeModule === 'lotomania' && activeTab !== 'salvos') {
                  setActiveTab('salvos');
                } else {
                  void handleForceSyncCloud();
                }
              }}
              disabled={isAuthLoading || isCloudSyncing}
              title={
                cloudUser
                  ? `Sincronizado na nuvem (${cloudUser.email ?? 'Google'}). Clique para sincronizar agora.`
                  : 'Conectar conta Google para sincronizar jogos das três modalidades'
              }
              aria-label={
                cloudUser
                  ? 'Sincronizado na nuvem'
                  : 'Sincronizar jogos na nuvem'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                cloudUser
                  ? 'text-[#15803D] bg-[#F0FDF4] border-[#86EFAC] hover:bg-[#DCFCE7] dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300'
                  : 'text-slate-600 dark:text-slate-200 bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-[#EA6A00] hover:text-[#141923] dark:hover:text-white'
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

            {activeModule === 'lotomania' ? (
              <button
                type="button"
                onClick={handleQuickNewGame}
                className="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00]"
              >
                Gerar jogo
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* UNIFIED MODULE SUB-NAVIGATION BAR (Desktop) */}
      {activeModuleSubNav && (
        <div className="no-print hidden md:block bg-white/95 dark:bg-[#131924]/95 border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-[1240px] mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => handleSelectModule('home')}
                className={`inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 ${activeModuleSubNav.hoverTextClass} transition-colors whitespace-nowrap shrink-0`}
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Página Inicial</span>
              </button>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                /
              </span>
              <span className={`text-xs font-bold whitespace-nowrap ${activeModuleSubNav.brandTextClass}`}>
                {activeModuleSubNav.moduleName}
              </span>
            </div>

            <nav
              aria-label={activeModuleSubNav.ariaLabel}
              className="flex items-center gap-3 lg:gap-5 h-full overflow-x-auto"
            >
              {activeModuleSubNav.items.map((item) => {
                const active = activeModuleSubNav.currentTabId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => activeModuleSubNav.onSelectTab(item.id)}
                    className={`relative h-full inline-flex items-center text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 ${activeModuleSubNav.focusOutlineClass} ${
                      active
                        ? 'text-[#141923] dark:text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                    {active && (
                      <span
                        aria-hidden="true"
                        className={`absolute bottom-0 left-0 right-0 h-[2px] ${activeModuleSubNav.accentBarClass}`}
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Print-only header */}
      <div className="hidden print-only px-6 pt-4 pb-2 border-b border-black">
        <h1 className="text-lg font-bold">
          {activeModule === 'lotofacil'
            ? 'Lotofácil — Lotinha'
            : activeModule === 'megasena'
              ? 'Mega-Sena — Apostas'
              : 'Sistema Lotomania — Apostas'}
        </h1>
        <p className="text-xs">Impresso em {new Date().toLocaleString('pt-BR')}</p>
      </div>

      {/* MAIN CONTENT */}
      <main className="flex-1 w-full max-w-[1240px] mx-auto px-3 sm:px-6 py-5 sm:py-7 pb-20 md:pb-10">
        {activeModule === 'home' && (
          <HomePage
            onSelectModule={(mod) => handleSelectModule(mod)}
            lotomaniaSavedCount={savedGames.length}
            lotinhaSavedCount={homeOverviewCounts.lotinhaSavedCount}
            megasenaSavedCount={homeOverviewCounts.megasenaSavedCount}
            latestLotomaniaConcurso={latestDraw?.concurso ?? null}
            latestLotofacilConcurso={homeOverviewCounts.latestLotofacilConcurso}
            latestMegasenaConcurso={homeOverviewCounts.latestMegasenaConcurso}
          />
        )}

        {activeModule === 'megasena' && (
          <MegaSenaModule
            activeTab={megaSenaTab}
            onChangeTab={setMegaSenaTab}
            onCopyText={handleCopyText}
            onNotify={notify}
            onAddBolao={handleAddBolao}
            onOpenBoloes={() => {
              setBoloesModalityFilter('megasena');
              setBoloesReturnModule('megasena');
              setSalvosSubTab('boloes');
              setActiveModule('lotomania');
              setActiveTab('salvos');
            }}
            onSavedCountChange={setMegaSenaSavedCount}
          />
        )}

        {activeModule === 'lotofacil' && (
          <LotofacilModule
            activeTab={lotofacilTab}
            onChangeTab={setLotofacilTab}
            onCopyText={handleCopyText}
            onNotify={notify}
            onAddBolao={handleAddBolao}
            onOpenBoloes={() => {
              setBoloesModalityFilter('lotofacil');
              setBoloesReturnModule('lotofacil');
              setSalvosSubTab('boloes');
              setActiveModule('lotomania');
              setActiveTab('salvos');
            }}
            onSavedCountChange={setLotofacilSavedCount}
          />
        )}

        {activeModule === 'lotomania' && (
          <>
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
                isLoadingLast5Draws={isLoadingLast5Draws}
                onToggleLastDraw={() => void handleToggleLastDraw()}
                isLastDrawSelected={isLastDrawSelected}
                onSelectLast5Draws={() => void handleSelectLast5Draws()}
                isLast5DrawsSelected={isLast5DrawsSelected}
                onGenerateLast5Balanced50={() => void handleGenerateLast5Balanced50()}
                onSelect15Frias={() => void handleSelect15Frias()}
                is15FriasSelected={is15FriasSelected}
                onSelect15QuentesExcludingLast={() => void handleSelect15QuentesExcludingLast()}
                is15QuentesSelected={is15QuentesSelected}
                presetGroupNums={presetNumberGroups}
                activePresetKeys={toggledPresets}
                onApplyPastedGame={handleApplyPastedGame}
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
                onSendPoolToAlternativa={handleSendPoolToAlternativa}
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

            {activeTab === 'imagem' && (
              <ImagemTab
                latestDraw={latestDraw}
                localDrawHistory={drawHistory}
                savedGames={savedGames}
                volanteSelected={selected}
                onLoadInVolante={handleLoadInVolante}
                onSaveGame={handleSaveGame}
                onSavePair={handleSavePair}
                onCopyText={handleCopyText}
                onNotify={notify}
                onGoToTab={setActiveTab}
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
                incomingPool={alternativaIncomingPool}
                onConsumeIncomingPool={() => setAlternativaIncomingPool(null)}
              />
            )}

            {activeTab === 'loto85' && (
              <Loto85Tab
                latestDraw={latestDraw}
                localDrawHistory={drawHistory}
                savedAnalyses={loto85Analyses}
                onSaveAnalysis={handleSaveLoto85Analysis}
                onDeleteAnalysis={handleDeleteLoto85Analysis}
                onCopyText={handleCopyText}
                onNotify={notify}
                onSendPoolToAlternativa={handleSendPoolToAlternativa}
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
                onAddBolao={handleAddBolao}
                onOpenBoloes={() => {
                  setBoloesModalityFilter('lotomania');
                  setBoloesReturnModule(null);
                  setSalvosSubTab('boloes');
                  setActiveTab('salvos');
                }}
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
                onSendToAlternativa={handleSendPoolToAlternativa}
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
                subTab={salvosSubTab}
                onChangeSubTab={setSalvosSubTab}
                boloesModalityFilter={boloesModalityFilter}
                onChangeBoloesModalityFilter={setBoloesModalityFilter}
                boloesReturnModule={boloesReturnModule}
                onReturnFromBoloes={(mod) => {
                  setBoloesReturnModule(null);
                  setActiveModule(mod);
                }}
              />
            )}
          </>
        )}
      </main>

      {/* QUIET FOOTER WITH DISCLAIMER & IN-APP INSTALL ACTION */}
      <footer className="no-print border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#131924]/80 pb-16 md:pb-0">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          <p className="text-center sm:text-left max-w-3xl">
            {activeModule === 'lotomania'
              ? 'Todas as combinações de 50 números possuem a mesma probabilidade matemática (1 em 11.372.635 para 20 ou 0 acertos). Este aplicativo organiza suas apostas para evitar padrões visuais óbvios e estruturar fechamentos dentro do seu orçamento.'
              : activeModule === 'lotofacil'
                ? 'Lotofácil & Lotinha (01 a 25): organize suas combinações de 15 a 23 dezenas, simule garantias combinatórias e confira resultados oficiais.'
                : activeModule === 'megasena'
                  ? 'Mega-Sena (01 a 60): estrutura preparada para análise estatística, volante interativo, geração e conferência de Sena, Quina e Quadra.'
                  : 'Plataforma unificada de análise estatística, fechamentos e gerenciamento de apostas para Mega-Sena, Lotomania e Lotofácil.'}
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
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white dark:bg-[#131924] border-t border-slate-200 dark:border-slate-800 flex items-stretch overflow-x-auto"
      >
        {activeModuleSubNav ? (
          <>
            <button
              type="button"
              onClick={() => handleSelectModule('home')}
              className="min-w-[46px] flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white border-r border-slate-200 dark:border-slate-800 whitespace-nowrap shrink-0 px-1.5"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>Início</span>
            </button>
            {activeModuleSubNav.items.map((item) => {
              const Icon = item.icon;
              const active = activeModuleSubNav.currentTabId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => activeModuleSubNav.onSelectTab(item.id)}
                  className={`min-w-[46px] flex-1 flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums px-0.5 ${
                    active
                      ? `${activeModuleSubNav.brandTextClass} font-semibold`
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span className="truncate max-w-[60px]">{item.mobileLabel}</span>
                </button>
              );
            })}
          </>
        ) : (
          moduleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleSelectModule(item.id)}
                className={`min-w-[60px] flex-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 px-1 ${
                  active
                    ? `${item.activeText} font-semibold`
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="truncate">{item.mobileLabel}</span>
              </button>
            );
          })
        )}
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
