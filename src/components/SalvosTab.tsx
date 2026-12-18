import { type FormEvent, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowDownWideNarrow,
  ArrowUpRight,
  BarChart2,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  CloudOff,
  Copy,
  Download,
  FileJson,
  Grid2x2,
  History,
  Loader2,
  LogOut,
  MessageCircle,
  Pencil,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type {
  BolaoRecord,
  DrawRecord,
  SavedGame,
  SavedGameOrigin,
  TicketFillItem,
  VolanteLoadMeta,
} from '../types/lotomania';
import type { LotomaniaBackupPayload, ParsedTextGame } from '../utils/backup';
import { buildGamesCSV, downloadFile } from '../utils/backup';
import {
  readCachedOfficialHistory,
  writeCachedOfficialHistory,
} from '../utils/historyCache';
import {
  BET_SIZE,
  DRAW_SIZE,
  TOTAL_NUMBERS,
  buildBolaoWhatsAppText,
  buildGamesExportText,
  calcularCobertura,
  calcularEstatisticas,
  downloadTextFile,
  formatCurrencyBRL,
  formatDateTimeBR,
  formatGameList,
  formatNum,
  getFaixaPremio,
} from '../utils/lotomania';
import {
  ALTERNATIVA_PRIZES,
  ALTERNATIVA_TIERS,
  getAlternativaPrize,
  getAlternativaPrizeProfile,
  isAlternativaSavedGame,
  isAlternativaSavedGrade,
} from '../utils/alternativaSimulator';
import {
  BolaoWalletSection,
  type BolaoModalityFilter,
} from './BolaoWalletSection';
import { ImportBackupModal } from './ImportBackupModal';
import { NumberMatrix } from './NumberMatrix';

type SalvosSubTab = 'jogos' | 'boloes';

type OriginFilter = 'todos' | SavedGameOrigin | 'alternativa';

const PRIZE_TIER_ORDER = [20, 19, 18, 17, 16, 15, 0] as const;

const ORIGIN_LABELS: Record<SavedGameOrigin, string> = {
  principal: 'Principal',
  espelho: 'Espelho',
  fechamento: 'Fechamento',
  manual: 'Manual',
};

const isAlternativaGame = isAlternativaSavedGame;
const isAlternativaGrade = isAlternativaSavedGrade;

function parseBRLInput(raw: string): number {
  const clean = raw.replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number.parseFloat(clean);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

interface SalvosTabProps {
  savedGames: SavedGame[];
  boloes: BolaoRecord[];
  betPrice: number;
  latestDraw: DrawRecord | null;
  drawHistory: DrawRecord[];
  cloudUser: User | null;
  isCloudSyncing: boolean;
  isAuthLoading: boolean;
  onSignInCloud: () => void;
  onSignOutCloud: () => void;
  onForceSyncCloud: () => void;
  onDeleteGame: (id: string) => void;
  onClearAll: () => void;
  onUpdateGame: (id: string, titulo: string, nota: string) => void;
  onLoadInVolante: (nums: number[], label: string, meta?: VolanteLoadMeta) => void;
  onSendToAlternativa?: (nums: number[]) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
  onGoToTab: (tab: 'volante' | 'fechamento' | 'alternativa' | 'conferidor') => void;
  onSaveDrawToHistory: (record: Omit<DrawRecord, 'id' | 'savedAt'>) => DrawRecord;
  onOpenDrawInConferidor: (draw: DrawRecord) => void;
  onExportBackup: () => void;
  onImportTextGames: (games: ParsedTextGame[]) => void;
  onRestoreBackup: (payload: LotomaniaBackupPayload, replaceExisting: boolean) => void;
  onAddBolao: (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => void;
  onUpdateBolao: (record: BolaoRecord) => void;
  onDeleteBolao: (id: string) => void;
  onOpenTicketGuide: (items: TicketFillItem[], initialIndex?: number) => void;
  subTab?: SalvosSubTab;
  onChangeSubTab?: (next: SalvosSubTab) => void;
  boloesModalityFilter?: BolaoModalityFilter;
  onChangeBoloesModalityFilter?: (next: BolaoModalityFilter) => void;
  boloesReturnModule?: 'lotomania' | 'lotofacil' | 'megasena' | null;
  onReturnFromBoloes?: (mod: 'lotomania' | 'lotofacil' | 'megasena') => void;
}

export function SalvosTab({
  savedGames,
  boloes,
  betPrice,
  latestDraw,
  drawHistory,
  cloudUser,
  isCloudSyncing,
  isAuthLoading,
  onSignInCloud,
  onSignOutCloud,
  onForceSyncCloud,
  onDeleteGame,
  onClearAll,
  onUpdateGame,
  onLoadInVolante,
  onSendToAlternativa,
  onCopyText,
  onNotify,
  onGoToTab,
  onSaveDrawToHistory,
  onOpenDrawInConferidor,
  onExportBackup,
  onImportTextGames,
  onRestoreBackup,
  onAddBolao,
  onUpdateBolao,
  onDeleteBolao,
  onOpenTicketGuide,
  subTab: controlledSubTab,
  onChangeSubTab,
  boloesModalityFilter,
  onChangeBoloesModalityFilter,
  boloesReturnModule,
  onReturnFromBoloes,
}: SalvosTabProps) {
  const isOnline = useOnlineStatus();
  const [internalSubTab, setInternalSubTab] = useState<SalvosSubTab>('jogos');
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = onChangeSubTab ?? setInternalSubTab;
  const [showImportModal, setShowImportModal] = useState(false);
  const [query, setQuery] = useState('');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('todos');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [showCoverage, setShowCoverage] = useState(false);
  const [inspectedNum, setInspectedNum] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');

  // Inline contest checker state
  const [showContestChecker, setShowContestChecker] = useState(false);
  const [activeContest, setActiveContest] = useState<DrawRecord | null>(null);
  const [contestInput, setContestInput] = useState('');
  const [isLoadingContest, setIsLoadingContest] = useState(false);
  const [contestError, setContestError] = useState<string | null>(null);
  const [sortByHits, setSortByHits] = useState(false);
  const [onlyWinners, setOnlyWinners] = useState(false);
  const [savedSelectedPrizeTier, setSavedSelectedPrizeTier] = useState<number | null>(null);
  const [printAlternativaOnly, setPrintAlternativaOnly] = useState(false);
  const [showAltPrizeTable, setShowAltPrizeTable] = useState(false);
  const [showContestBolaoForm, setShowContestBolaoForm] = useState(false);
  const [contestStdPrizeDraft, setContestStdPrizeDraft] = useState('0,00');
  const [launchedBolaoKeys, setLaunchedBolaoKeys] = useState<Record<string, boolean>>({});

  // Grade 00-99 popup modal per saved game
  const [gradeModalGame, setGradeModalGame] = useState<SavedGame | null>(null);
  const [highlightContestInModal, setHighlightContestInModal] = useState(false);
  const [modalContest, setModalContest] = useState<DrawRecord | null>(null);
  const [modalContestInput, setModalContestInput] = useState('');
  const [isLoadingModalContest, setIsLoadingModalContest] = useState(false);
  const [modalContestError, setModalContestError] = useState<string | null>(null);

  useEffect(() => {
    const handleAfterPrint = () => setPrintAlternativaOnly(false);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  useEffect(() => {
    if (!gradeModalGame) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGradeModalGame(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [gradeModalGame]);

  // Sync automatically if latestDraw finishes loading while checker is open with no contest yet
  useEffect(() => {
    if (showContestChecker && !activeContest && latestDraw && !isLoadingContest) {
      setActiveContest(latestDraw);
      if (latestDraw.concurso !== null) {
        setContestInput(String(latestDraw.concurso));
      }
    }
  }, [showContestChecker, activeContest, latestDraw, isLoadingContest]);

  const activeContestSet = useMemo(
    () => (activeContest ? new Set(activeContest.dezenas) : null),
    [activeContest]
  );

  const modalGameSet = useMemo(
    () => (gradeModalGame ? new Set(gradeModalGame.nums) : null),
    [gradeModalGame]
  );

  const modalContestSet = useMemo(
    () => (modalContest ? new Set(modalContest.dezenas) : null),
    [modalContest]
  );

  function findLocalContest(concursoNum: number): DrawRecord | null {
    if (latestDraw && latestDraw.concurso === concursoNum && latestDraw.dezenas.length === DRAW_SIZE) {
      return latestDraw;
    }
    const fromHistory = drawHistory.find(
      (d) => d.origem !== 'simulado' && d.concurso === concursoNum && d.dezenas.length === DRAW_SIZE
    );
    if (fromHistory) return fromHistory;

    const cached = readCachedOfficialHistory();
    const fromCache = cached?.draws.find(
      (d) => d.concurso === concursoNum && d.dezenas.length === DRAW_SIZE
    );
    if (fromCache) {
      return {
        id: `official-${fromCache.concurso}`,
        concurso: fromCache.concurso,
        label: `Concurso ${fromCache.concurso}`,
        data: fromCache.data,
        dezenas: [...fromCache.dezenas].sort((a, b) => a - b),
        origem: 'oficial',
        fonte: cached?.fonte,
        savedAt: cached?.atualizadoEm || new Date().toISOString(),
      };
    }
    return null;
  }

  async function loadContest(specificConcurso?: number, forceRefresh = false) {
    setContestError(null);

    if (specificConcurso !== undefined && !forceRefresh) {
      const local = findLocalContest(specificConcurso);
      if (local) {
        setActiveContest(local);
        setContestInput(String(specificConcurso));
        return;
      }
    }

    if (specificConcurso === undefined && !forceRefresh && latestDraw) {
      setActiveContest(latestDraw);
      if (latestDraw.concurso !== null) {
        setContestInput(String(latestDraw.concurso));
      }
      return;
    }

    if (!isOnline) {
      const msg =
        specificConcurso !== undefined
          ? `Você está offline e o concurso ${specificConcurso} não está no cache local.`
          : 'Você está offline. Não foi possível buscar um novo concurso agora.';
      setContestError(msg);
      onNotify(msg, 'warning');
      return;
    }

    setIsLoadingContest(true);
    try {
      const url =
        specificConcurso !== undefined
          ? `/api/lotomania/resultado?concurso=${encodeURIComponent(String(specificConcurso))}`
          : `/api/lotomania/resultado?refresh=1&_t=${Date.now()}`;
      const res = await fetch(url, {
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
        const msg =
          (data && typeof data.error === 'string' && data.error) ||
          (specificConcurso !== undefined
            ? `Concurso ${specificConcurso} não encontrado.`
            : 'Não foi possível buscar o último concurso agora.');
        setContestError(msg);
        onNotify(msg, 'warning');
        return;
      }

      const sorted: number[] = data.dezenas
        .map((n: unknown) => Number(n))
        .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 99)
        .sort((a: number, b: number) => a - b);

      if (sorted.length !== DRAW_SIZE) {
        setContestError('Resposta incompleta da API oficial.');
        return;
      }

      const saved = onSaveDrawToHistory({
        concurso: data.concurso,
        label: `Concurso ${data.concurso}`,
        data: typeof data.data === 'string' ? data.data : '',
        dezenas: sorted,
        acumulado: Boolean(data.acumulado),
        valorEstimadoProximo:
          typeof data.valorEstimadoProximo === 'number' ? data.valorEstimadoProximo : null,
        proximoConcurso:
          typeof data.proximoConcurso === 'number' ? data.proximoConcurso : null,
        origem: 'oficial',
        fonte: typeof data.fonte === 'string' ? data.fonte : undefined,
      });

      const cached = readCachedOfficialHistory();
      if (cached && cached.draws.length > 0 && cached.draws[0].concurso < data.concurso) {
        writeCachedOfficialHistory(
          [{ concurso: data.concurso, data: saved.data, dezenas: sorted }, ...cached.draws],
          cached.fonte,
          new Date().toISOString()
        );
      }

      setActiveContest(saved);
      setContestInput(String(data.concurso));
      if (forceRefresh) {
        onNotify(
          `Concurso ${data.concurso}${saved.data ? ` (${saved.data})` : ''} conferido.`,
          'success'
        );
      }
    } catch {
      const msg = 'Falha de conexão ao consultar o concurso.';
      setContestError(msg);
      onNotify(msg, 'warning');
    } finally {
      setIsLoadingContest(false);
    }
  }

  function handleToggleContestChecker() {
    if (showContestChecker) {
      setShowContestChecker(false);
      setActiveContest(null);
      setContestError(null);
      setOnlyWinners(false);
      setSortByHits(false);
      setSavedSelectedPrizeTier(null);
      return;
    }
    setShowContestChecker(true);
    if (latestDraw) {
      setActiveContest(latestDraw);
      if (latestDraw.concurso !== null) {
        setContestInput(String(latestDraw.concurso));
      }
    } else {
      void loadContest(undefined, true);
    }
  }

  function handleContestSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = contestInput.trim();
    if (!trimmed) {
      void loadContest(undefined, true);
      return;
    }
    if (!/^\d{1,5}$/.test(trimmed)) {
      setContestError('Informe apenas os números do concurso (ex.: 3008).');
      return;
    }
    const num = Number.parseInt(trimmed, 10);
    if (num < 1) {
      setContestError('Informe um número de concurso válido.');
      return;
    }
    void loadContest(num, false);
  }

  function handleStepContest(delta: -1 | 1) {
    const base = activeContest?.concurso ?? latestDraw?.concurso;
    if (base === null || base === undefined) return;
    const next = base + delta;
    if (next < 1) return;
    if (latestDraw?.concurso && next > latestDraw.concurso) {
      void loadContest(undefined, true);
      return;
    }
    void loadContest(next, false);
  }

  function getDefaultModalContest(): DrawRecord | null {
    if (activeContest && activeContest.dezenas.length === DRAW_SIZE) {
      return activeContest;
    }
    if (latestDraw && latestDraw.dezenas.length === DRAW_SIZE) {
      return latestDraw;
    }
    const fromHistory = drawHistory.find(
      (d) => d.origem !== 'simulado' && d.dezenas.length === DRAW_SIZE
    );
    if (fromHistory) return fromHistory;
    const cached = readCachedOfficialHistory();
    const top = cached?.draws[0];
    if (top && top.dezenas.length === DRAW_SIZE) {
      return {
        id: `official-${top.concurso}`,
        concurso: top.concurso,
        label: `Concurso ${top.concurso}`,
        data: top.data,
        dezenas: [...top.dezenas].sort((a, b) => a - b),
        origem: 'oficial',
        fonte: cached?.fonte,
        savedAt: cached?.atualizadoEm || new Date().toISOString(),
      };
    }
    return null;
  }

  async function loadModalContest(specificConcurso?: number, forceRefresh = false) {
    setModalContestError(null);

    if (specificConcurso !== undefined && !forceRefresh) {
      const local = findLocalContest(specificConcurso);
      if (local) {
        setModalContest(local);
        setModalContestInput(String(specificConcurso));
        setHighlightContestInModal(true);
        return;
      }
    }

    if (specificConcurso === undefined && !forceRefresh && latestDraw) {
      setModalContest(latestDraw);
      if (latestDraw.concurso !== null) {
        setModalContestInput(String(latestDraw.concurso));
      }
      setHighlightContestInModal(true);
      return;
    }

    if (!isOnline) {
      const msg =
        specificConcurso !== undefined
          ? `Você está offline e o concurso ${specificConcurso} não está no cache local.`
          : 'Você está offline. Não foi possível buscar um novo concurso agora.';
      setModalContestError(msg);
      onNotify(msg, 'warning');
      return;
    }

    setIsLoadingModalContest(true);
    try {
      const url =
        specificConcurso !== undefined
          ? `/api/lotomania/resultado?concurso=${encodeURIComponent(String(specificConcurso))}`
          : `/api/lotomania/resultado?refresh=1&_t=${Date.now()}`;
      const res = await fetch(url, {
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
        const msg =
          (data && typeof data.error === 'string' && data.error) ||
          (specificConcurso !== undefined
            ? `Concurso ${specificConcurso} não encontrado.`
            : 'Não foi possível buscar o último concurso agora.');
        setModalContestError(msg);
        onNotify(msg, 'warning');
        return;
      }

      const sorted: number[] = data.dezenas
        .map((n: unknown) => Number(n))
        .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 99)
        .sort((a: number, b: number) => a - b);

      if (sorted.length !== DRAW_SIZE) {
        setModalContestError('Resposta incompleta da API oficial.');
        return;
      }

      const saved = onSaveDrawToHistory({
        concurso: data.concurso,
        label: `Concurso ${data.concurso}`,
        data: typeof data.data === 'string' ? data.data : '',
        dezenas: sorted,
        acumulado: Boolean(data.acumulado),
        valorEstimadoProximo:
          typeof data.valorEstimadoProximo === 'number' ? data.valorEstimadoProximo : null,
        proximoConcurso:
          typeof data.proximoConcurso === 'number' ? data.proximoConcurso : null,
        origem: 'oficial',
        fonte: typeof data.fonte === 'string' ? data.fonte : undefined,
      });

      const cached = readCachedOfficialHistory();
      if (cached && cached.draws.length > 0 && cached.draws[0].concurso < data.concurso) {
        writeCachedOfficialHistory(
          [{ concurso: data.concurso, data: saved.data, dezenas: sorted }, ...cached.draws],
          cached.fonte,
          new Date().toISOString()
        );
      }

      setModalContest(saved);
      setModalContestInput(String(data.concurso));
      setHighlightContestInModal(true);
    } catch {
      const msg = 'Falha de conexão ao consultar o concurso.';
      setModalContestError(msg);
      onNotify(msg, 'warning');
    } finally {
      setIsLoadingModalContest(false);
    }
  }

  function openGradeModal(game: SavedGame) {
    const initial = getDefaultModalContest();
    setGradeModalGame(game);
    setModalContest(initial);
    setModalContestInput(
      initial?.concurso !== null && initial?.concurso !== undefined
        ? String(initial.concurso)
        : ''
    );
    setModalContestError(null);
    setHighlightContestInModal(Boolean(activeContest));
  }

  function handleToggleModalContestHighlight() {
    if (highlightContestInModal) {
      setHighlightContestInModal(false);
      return;
    }
    if (modalContest) {
      setHighlightContestInModal(true);
      return;
    }
    void loadModalContest(undefined, true);
  }

  function handleModalContestSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = modalContestInput.trim();
    if (!trimmed) {
      void loadModalContest(undefined, true);
      return;
    }
    if (!/^\d{1,5}$/.test(trimmed)) {
      setModalContestError('Informe apenas os números do concurso (ex.: 2890).');
      return;
    }
    const num = Number.parseInt(trimmed, 10);
    if (num < 1) {
      setModalContestError('Informe um número de concurso válido.');
      return;
    }
    void loadModalContest(num, false);
  }

  function handleStepModalContest(delta: -1 | 1) {
    const base = modalContest?.concurso ?? latestDraw?.concurso;
    if (base === null || base === undefined) return;
    const next = base + delta;
    if (next < 1) return;
    if (latestDraw?.concurso && next > latestDraw.concurso) {
      void loadModalContest(undefined, true);
      return;
    }
    void loadModalContest(next, false);
  }

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    return savedGames.filter((g) => {
      if (originFilter === 'alternativa') {
        if (!isAlternativaGame(g)) return false;
      } else if (originFilter === 'manual') {
        if (g.origem !== 'manual' || isAlternativaGame(g)) return false;
      } else if (originFilter !== 'todos' && g.origem !== originFilter) {
        return false;
      }
      if (!q) return true;
      if (g.titulo.toLowerCase().includes(q)) return true;
      if (g.nota && g.nota.toLowerCase().includes(q)) return true;
      if (/^\d{1,2}$/.test(q)) {
        const target = parseInt(q, 10);
        return g.nums.includes(target);
      }
      return false;
    });
  }, [savedGames, query, originFilter]);

  function isGameWinner(g: SavedGame, hits: number): boolean {
    if (isAlternativaGame(g)) {
      if (isAlternativaGrade(g)) return false;
      return g.nums.length >= BET_SIZE && g.nums.length <= 90
        ? getAlternativaPrize(g.nums.length, hits) > 0
        : false;
    }
    return g.nums.length === BET_SIZE && getFaixaPremio(hits).premiado;
  }

  const contestSummary = useMemo(() => {
    if (!activeContestSet || filteredGames.length === 0) return null;
    const hitsById = new Map<string, number[]>();
    let premiados = 0;
    let max = -1;
    let maxIsWinner = false;
    let min = DRAW_SIZE + 1;
    let sum = 0;

    for (const g of filteredGames) {
      const matched = g.nums.filter((n) => activeContestSet.has(n));
      hitsById.set(g.id, matched);
      const count = matched.length;
      const winner = isGameWinner(g, count);
      if (winner) {
        premiados += 1;
      }
      if (count > max) {
        max = count;
        maxIsWinner = winner;
      } else if (count === max && winner) {
        maxIsWinner = true;
      }
      if (count < min) min = count;
      sum += count;
    }

    return {
      hitsById,
      total: filteredGames.length,
      premiados,
      max,
      maxIsWinner,
      min,
      avg: sum / filteredGames.length,
    };
  }, [activeContestSet, filteredGames]);

  const displayedGames = useMemo(() => {
    if (!contestSummary) return filteredGames;
    let base = onlyWinners
      ? filteredGames.filter((g) => {
          const hits = contestSummary.hitsById.get(g.id)?.length ?? 0;
          return isGameWinner(g, hits);
        })
      : filteredGames;

    if (savedSelectedPrizeTier !== null) {
      base = base.filter((g) => {
        const hits = contestSummary.hitsById.get(g.id)?.length ?? 0;
        return hits === savedSelectedPrizeTier && isGameWinner(g, hits);
      });
    }

    if (!sortByHits) return base;
    return [...base].sort((a, b) => {
      const ha = contestSummary.hitsById.get(a.id)?.length ?? 0;
      const hb = contestSummary.hitsById.get(b.id)?.length ?? 0;
      const pa = isGameWinner(a, ha) ? 1 : 0;
      const pb = isGameWinner(b, hb) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return hb - ha;
    });
  }, [filteredGames, contestSummary, onlyWinners, sortByHits, savedSelectedPrizeTier]);

  const savedAwardedTierCards = useMemo(() => {
    if (!contestSummary || filteredGames.length === 0) return [];
    const counts = new Map<number, number>();
    const altPrizeTotals = new Map<number, number>();
    for (const g of filteredGames) {
      const hits = contestSummary.hitsById.get(g.id)?.length ?? 0;
      if (isGameWinner(g, hits)) {
        counts.set(hits, (counts.get(hits) ?? 0) + 1);
        if (isAlternativaGame(g) && !isAlternativaGrade(g)) {
          const prize = getAlternativaPrize(g.nums.length, hits);
          if (prize > 0) {
            altPrizeTotals.set(hits, (altPrizeTotals.get(hits) ?? 0) + prize);
          }
        }
      }
    }
    return PRIZE_TIER_ORDER.map((hits) => ({
      hits,
      count: counts.get(hits) ?? 0,
      altPrizeTotal: altPrizeTotals.get(hits) ?? 0,
      label: hits === 0 ? '0 acertos' : `${hits} acertos`,
    })).filter((item) => item.count > 0);
  }, [contestSummary, filteredGames]);

  const filteredAlternativaBets = useMemo(
    () =>
      filteredGames.filter((g) => isAlternativaGame(g) && !isAlternativaGrade(g)),
    [filteredGames]
  );

  const alternativaPrizeBrackets = useMemo(() => {
    const byBracket = new Map<
      number,
      {
        matchedSize: number;
        betCount: number;
        sizesSet: Set<number>;
        entries: { hits: number; prizeValue: number }[];
      }
    >();
    for (const g of filteredAlternativaBets) {
      const profile = getAlternativaPrizeProfile(g.nums.length);
      if (!profile) continue;
      const existing = byBracket.get(profile.matchedSize);
      if (existing) {
        existing.betCount += 1;
        existing.sizesSet.add(g.nums.length);
      } else {
        byBracket.set(profile.matchedSize, {
          matchedSize: profile.matchedSize,
          betCount: 1,
          sizesSet: new Set([g.nums.length]),
          entries: profile.entries,
        });
      }
    }
    return Array.from(byBracket.values())
      .sort((a, b) => a.matchedSize - b.matchedSize)
      .map((item) => ({
        matchedSize: item.matchedSize,
        betCount: item.betCount,
        exactSizes: Array.from(item.sizesSet).sort((a, b) => a - b),
        entries: item.entries,
      }));
  }, [filteredAlternativaBets]);

  const alternativaContestSummary = useMemo(() => {
    if (!contestSummary || !activeContest || filteredAlternativaBets.length === 0) {
      return null;
    }
    let premiados = 0;
    let totalPrizeValue = 0;
    let maxHits = 0;
    const tierMap = new Map<number, { count: number; totalValue: number }>();

    for (const g of filteredAlternativaBets) {
      const hits = contestSummary.hitsById.get(g.id)?.length ?? 0;
      if (hits > maxHits) maxHits = hits;
      const prize = getAlternativaPrize(g.nums.length, hits);
      if (prize > 0) {
        premiados += 1;
        totalPrizeValue += prize;
        const prev = tierMap.get(hits) ?? { count: 0, totalValue: 0 };
        tierMap.set(hits, {
          count: prev.count + 1,
          totalValue: prev.totalValue + prize,
        });
      }
    }

    const totalCost = filteredAlternativaBets.length * 1.0;
    const netProfit = totalPrizeValue - totalCost;
    const tierCards = ALTERNATIVA_TIERS.map((hits) => {
      const entry = tierMap.get(hits);
      return {
        hits,
        count: entry?.count ?? 0,
        totalValue: entry?.totalValue ?? 0,
      };
    }).filter((item) => item.count > 0);

    return {
      betCount: filteredAlternativaBets.length,
      totalCost,
      premiados,
      totalPrizeValue,
      netProfit,
      maxHits,
      tierCards,
    };
  }, [contestSummary, activeContest, filteredAlternativaBets]);

  const contestFinancials = useMemo(() => {
    if (!contestSummary || !activeContest) return null;
    let stdBetCount = 0;
    let stdWinnerCount = 0;
    let altBetCount = 0;
    let altWinnerCount = 0;
    let altPrizeTotal = 0;

    for (const g of filteredGames) {
      const hits = contestSummary.hitsById.get(g.id)?.length ?? 0;
      if (isAlternativaGame(g)) {
        if (isAlternativaGrade(g)) continue;
        altBetCount += 1;
        const prize = getAlternativaPrize(g.nums.length, hits);
        if (prize > 0) {
          altWinnerCount += 1;
          altPrizeTotal += prize;
        }
      } else {
        stdBetCount += 1;
        if (g.nums.length === BET_SIZE && getFaixaPremio(hits).premiado) {
          stdWinnerCount += 1;
        }
      }
    }

    const totalPlayableCount = stdBetCount + altBetCount;
    const stdCost = stdBetCount * betPrice;
    const altCost = altBetCount * 1.0;
    const totalCostPlayable = stdCost + altCost;

    return {
      stdBetCount,
      stdWinnerCount,
      stdCost,
      altBetCount,
      altWinnerCount,
      altCost,
      altPrizeTotal,
      totalPlayableCount,
      totalCostPlayable,
    };
  }, [contestSummary, activeContest, filteredGames, betPrice]);

  const mainBolaoKey = activeContest && contestFinancials
    ? `main:${activeContest.id}:${originFilter}:${contestFinancials.stdBetCount}:${contestFinancials.altBetCount}:${contestFinancials.altPrizeTotal}`
    : '';
  const altBolaoKey = activeContest && alternativaContestSummary
    ? `alt:${activeContest.id}:${alternativaContestSummary.betCount}:${alternativaContestSummary.totalPrizeValue}`
    : '';

  function handleSendAlternativaSummaryToBolao() {
    if (!activeContest || !alternativaContestSummary || alternativaContestSummary.betCount === 0) {
      return;
    }
    const contestNum = activeContest.concurso !== null ? String(activeContest.concurso) : '';
    onAddBolao({
      modalidade: 'lotomania',
      titulo: `Alternativa · ${activeContest.label}`,
      concurso: contestNum,
      data: activeContest.data || new Date().toLocaleDateString('pt-BR'),
      jogosCount: alternativaContestSummary.betCount,
      incluirEspelho: false,
      valorAposta: 1.0,
      premioRecebido: alternativaContestSummary.totalPrizeValue,
      participantes: [],
      nota: `${alternativaContestSummary.premiados} premiado(s) · ${alternativaContestSummary.betCount} aposta(s) Alternativa`,
    });
    if (altBolaoKey) {
      setLaunchedBolaoKeys((prev) => ({ ...prev, [altBolaoKey]: true }));
    }
  }

  function commitMainContestToBolao(stdPrizeValue: number) {
    if (!activeContest || !contestFinancials || contestFinancials.totalPlayableCount === 0) {
      return;
    }
    const contestNum = activeContest.concurso !== null ? String(activeContest.concurso) : '';
    const dateStr = activeContest.data || new Date().toLocaleDateString('pt-BR');

    if (contestFinancials.stdBetCount > 0) {
      onAddBolao({
        modalidade: 'lotomania',
        titulo:
          contestFinancials.altBetCount > 0
            ? `Lotomania · ${activeContest.label}`
            : `Conferência · ${activeContest.label}`,
        concurso: contestNum,
        data: dateStr,
        jogosCount: contestFinancials.stdBetCount,
        incluirEspelho: false,
        valorAposta: betPrice,
        premioRecebido: Math.max(0, stdPrizeValue),
        participantes: [],
        nota:
          contestFinancials.stdWinnerCount > 0
            ? `${contestFinancials.stdWinnerCount} jogo(s) premiado(s) em Meus Jogos`
            : `Conferência de ${contestFinancials.stdBetCount} aposta(s) em Meus Jogos`,
      });
    }

    if (contestFinancials.altBetCount > 0) {
      onAddBolao({
        modalidade: 'lotomania',
        titulo: `Alternativa · ${activeContest.label}`,
        concurso: contestNum,
        data: dateStr,
        jogosCount: contestFinancials.altBetCount,
        incluirEspelho: false,
        valorAposta: 1.0,
        premioRecebido: contestFinancials.altPrizeTotal,
        participantes: [],
        nota: `${contestFinancials.altWinnerCount} premiado(s) · ${contestFinancials.altBetCount} aposta(s) Alternativa`,
      });
    }

    if (mainBolaoKey) {
      setLaunchedBolaoKeys((prev) => ({ ...prev, [mainBolaoKey]: true }));
    }
    if (altBolaoKey && contestFinancials.altBetCount > 0) {
      setLaunchedBolaoKeys((prev) => ({ ...prev, [altBolaoKey]: true }));
    }
    setShowContestBolaoForm(false);
    setContestStdPrizeDraft('0,00');
  }

  function handleQuickSendMainToBolao() {
    if (!contestFinancials || contestFinancials.totalPlayableCount === 0) return;
    if (contestFinancials.stdWinnerCount > 0) {
      setShowContestBolaoForm((v) => !v);
      return;
    }
    commitMainContestToBolao(0);
  }

  const coverage = useMemo(
    () => calcularCobertura(filteredGames),
    [filteredGames]
  );

  const inspectedGames = useMemo(() => {
    if (inspectedNum === null) return [];
    return filteredGames.filter((g) => g.nums.includes(inspectedNum));
  }, [filteredGames, inspectedNum]);

  function startEdit(game: SavedGame) {
    setEditingId(game.id);
    setEditTitle(game.titulo);
    setEditNote(game.nota ?? '');
  }

  function saveEdit(id: string) {
    const trimmed = editTitle.trim();
    if (!trimmed) {
      onNotify('O título do jogo não pode ficar vazio.', 'warning');
      return;
    }
    onUpdateGame(id, trimmed, editNote.trim());
    setEditingId(null);
  }

  function handleCopyAll() {
    if (filteredGames.length === 0) return;
    const text = filteredGames
      .map(
        (g, idx) =>
          `${idx + 1}. ${g.titulo}${g.nota ? ` (${g.nota})` : ''}\n${formatGameList(g.nums)}`
      )
      .join('\n\n');
    onCopyText(text, `${filteredGames.length} jogo(s) copiado(s).`);
  }

  function handleCopySystem() {
    if (filteredGames.length === 0) return;
    const text = filteredGames
      .map((g) => formatGameList(g.nums))
      .join('\n\n');
    onCopyText(text, 'Jogos copiados no padrão Jogo Sistema (sem textos).');
  }

  function handleCopyWhatsApp() {
    if (filteredGames.length === 0) return;
    const text = buildBolaoWhatsAppText({
      titulo: 'Meus Jogos — Lotomania',
      jogos: filteredGames.map((g) => ({ titulo: g.titulo, nums: g.nums })),
      incluirEspelho: false,
      valorAposta: betPrice,
      cotas: 1,
    });
    onCopyText(text, 'Apostas formatadas para WhatsApp copiadas.');
  }

  function handleExportTxt() {
    if (filteredGames.length === 0) return;
    const content = buildGamesExportText(
      'SISTEMA LOTOMANIA — MEUS JOGOS SALVOS',
      filteredGames
    );
    downloadTextFile('meus-jogos-lotomania.txt', content);
    onNotify('Arquivo meus-jogos-lotomania.txt baixado.', 'success');
  }

  function handleExportCsv() {
    if (filteredGames.length === 0) return;
    const csv = buildGamesCSV(filteredGames);
    downloadFile('meus-jogos-lotomania.csv', csv, 'text/csv;charset=utf-8');
    onNotify('Planilha meus-jogos-lotomania.csv baixada.', 'success');
  }

  function handleCopyAltWhatsApp() {
    if (displayedAlternativaGames.length === 0) return;
    const text = buildBolaoWhatsAppText({
      titulo: 'Loterias Alternativa — Meus Jogos',
      jogos: displayedAlternativaGames.map((g) => ({ titulo: g.titulo, nums: g.nums })),
      incluirEspelho: false,
      valorAposta: 1.0,
      cotas: 1,
    });
    onCopyText(text, 'Jogos da Alternativa formatados para WhatsApp copiados.');
  }

  function handleCopyAltAll() {
    if (displayedAlternativaGames.length === 0) return;
    const text = displayedAlternativaGames
      .map(
        (g, idx) =>
          `${idx + 1}. ${g.titulo}${g.nota ? ` (${g.nota})` : ''}\n${formatGameList(g.nums)}`
      )
      .join('\n\n');
    onCopyText(text, `${displayedAlternativaGames.length} item(ns) da Alternativa copiado(s).`);
  }

  function handleCopyAltSystem() {
    if (displayedAlternativaGames.length === 0) return;
    const text = displayedAlternativaGames
      .map((g) => formatGameList(g.nums))
      .join('\n\n');
    onCopyText(text, 'Jogos da Alternativa copiados no padrão Jogo Sistema (sem textos).');
  }

  function handleExportAltTxt() {
    if (displayedAlternativaGames.length === 0) return;
    const content = buildGamesExportText(
      'SISTEMA LOTOMANIA — LOTERIAS ALTERNATIVA',
      displayedAlternativaGames
    );
    downloadTextFile('meus-jogos-alternativa.txt', content);
    onNotify('Arquivo meus-jogos-alternativa.txt baixado.', 'success');
  }

  function handleExportAltCsv() {
    if (displayedAlternativaGames.length === 0) return;
    const csv = buildGamesCSV(displayedAlternativaGames);
    downloadFile('meus-jogos-alternativa.csv', csv, 'text/csv;charset=utf-8');
    onNotify('Planilha meus-jogos-alternativa.csv baixada.', 'success');
  }

  function handlePrintAlternativaOnly() {
    setPrintAlternativaOnly(true);
    window.requestAnimationFrame(() => {
      window.print();
    });
  }

  function openGuideForFiltered(startIndex: number) {
    if (filteredGames.length === 0) return;
    onOpenTicketGuide(
      filteredGames.map((g) => ({
        id: g.id,
        titulo: g.titulo,
        subtitulo: g.nota ?? ORIGIN_LABELS[g.origem],
        nums: g.nums,
        isMirror: g.origem === 'espelho',
      })),
      startIndex
    );
  }

  function handleUseUncoveredInVolante() {
    if (coverage.uncoveredNumbers.length === 0) return;
    const picked = coverage.uncoveredNumbers.slice(0, BET_SIZE);
    onLoadInVolante(
      picked,
      `De fora da cobertura (${picked.length} nº)`,
      {
        origemLabel: 'Meus Jogos',
        saveOrigin: 'manual',
        nota: `${picked.length} dezena(s) de fora da cobertura dos jogos salvos`,
      }
    );
  }

  function getHeatClass(freq: number, maxFreq: number, isInspected: boolean): string {
    const ring = isInspected ? 'ring-2 ring-[#141923] dark:ring-slate-100 z-10' : '';
    if (freq === 0) {
      return `bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 ${ring}`;
    }
    if (maxFreq <= 1) {
      return `bg-[#FFF4EB] dark:bg-orange-950/35 text-[#7C2D00] dark:text-orange-200 border-[#FDBA74] hover:border-[#EA6A00] ${ring}`;
    }
    const ratio = freq / maxFreq;
    if (ratio <= 0.34) {
      return `bg-[#FFF4EB] dark:bg-orange-950/35 text-[#7C2D00] dark:text-orange-200 border-[#FED7AA] dark:border-orange-800/70 hover:border-[#EA6A00] ${ring}`;
    }
    if (ratio <= 0.67) {
      return `bg-[#FDBA74] dark:bg-orange-800/80 text-[#431407] dark:text-orange-100 border-[#FB923C] dark:border-orange-600 hover:border-[#C95800] ${ring}`;
    }
    return `bg-[#EA6A00] text-white border-[#C95800] hover:bg-[#C95800] ${ring}`;
  }

  const filteredStandardCount = useMemo(
    () => filteredGames.filter((g) => !isAlternativaGame(g)).length,
    [filteredGames]
  );
  const filteredAltBetCount = useMemo(
    () => filteredGames.filter((g) => isAlternativaGame(g) && !isAlternativaGrade(g)).length,
    [filteredGames]
  );
  const totalCost = filteredStandardCount * betPrice + filteredAltBetCount * 1.0;

  const displayedStandardGames = useMemo(
    () => displayedGames.filter((g) => !isAlternativaGame(g)),
    [displayedGames]
  );
  const displayedAlternativaGames = useMemo(
    () => displayedGames.filter((g) => isAlternativaGame(g)),
    [displayedGames]
  );
  const displayedAltBetCount = useMemo(
    () => displayedAlternativaGames.filter((g) => !isAlternativaGrade(g)).length,
    [displayedAlternativaGames]
  );
  const displayedAltGradeCount =
    displayedAlternativaGames.length - displayedAltBetCount;

  const topControlsBar = (
    <section
      aria-label="Navegação e sincronização de Meus Jogos"
      className="no-print bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3"
    >
      {/* Row 1: Sub-tabs + Backup/Import */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Seção de Meus Jogos"
          className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 max-w-full overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'jogos'}
            onClick={() => setSubTab('jogos')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              subTab === 'jogos'
                ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
            }`}
          >
            Jogos salvos ({savedGames.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'boloes'}
            onClick={() => setSubTab('boloes')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              subTab === 'boloes'
                ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923] shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            Bolões e saldo ({boloes.length})
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0">
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:border-[#EA6A00] hover:bg-white dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Importar / Restaurar
          </button>
          <button
            type="button"
            onClick={onExportBackup}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
            Backup (.json)
          </button>
        </div>
      </div>

      {/* Row 2: Cloud sync compact strip */}
      <div
        className={`pt-3 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
          cloudUser ? 'border-[#DCFCE7] dark:border-emerald-800/60' : 'border-slate-100 dark:border-slate-800/80'
        }`}
      >
        <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
          {cloudUser ? (
            <Cloud className="h-4 w-4 text-[#15803D] dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          ) : (
            <CloudOff className="h-4 w-4 text-[#EA6A00] dark:text-orange-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          )}
          <div className="min-w-0 text-xs">
            {cloudUser ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-[#141923] dark:text-slate-100">
                  Sincronizado em todos os dispositivos
                </span>
                <span className="text-slate-500 dark:text-slate-400 truncate">
                  ({cloudUser.email ?? cloudUser.displayName ?? 'Google'} · cache offline ativo)
                </span>
                {isCloudSyncing && (
                  <span className="inline-flex items-center gap-1 text-[#15803D] dark:text-emerald-400 font-medium">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Atualizando…
                  </span>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-[#141923] dark:text-slate-100">
                  Sincronizar online, app e desktop
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  Conecte sua conta Google para manter seus jogos salvos em qualquer dispositivo.
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {cloudUser ? (
            <>
              <button
                type="button"
                onClick={onForceSyncCloud}
                disabled={isCloudSyncing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 border border-[#86EFAC] dark:border-emerald-700/70 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isCloudSyncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Sincronizar
              </button>
              <button
                type="button"
                onClick={onSignOutCloud}
                disabled={isAuthLoading}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:text-[#141923] dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/80 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sair
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onSignInCloud}
              disabled={isAuthLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isAuthLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Conectar Google
            </button>
          )}
        </div>
      </div>
    </section>
  );

  if (subTab === 'boloes') {
    return (
      <div className="space-y-4">
        {topControlsBar}
        <BolaoWalletSection
          boloes={boloes}
          betPrice={betPrice}
          defaultGamesCount={savedGames.length || 6}
          modalityFilter={boloesModalityFilter}
          onChangeModalityFilter={onChangeBoloesModalityFilter}
          returnModule={boloesReturnModule}
          onReturnToModule={onReturnFromBoloes}
          onAddBolao={onAddBolao}
          onUpdateBolao={onUpdateBolao}
          onDeleteBolao={onDeleteBolao}
          onCopyText={onCopyText}
          onNotify={onNotify}
        />
        {showImportModal && (
          <ImportBackupModal
            onImportTextGames={onImportTextGames}
            onRestoreBackup={onRestoreBackup}
            onClose={() => setShowImportModal(false)}
          />
        )}
      </div>
    );
  }

  if (savedGames.length === 0) {
    return (
      <div className="space-y-4">
        {topControlsBar}
        {cloudUser && isCloudSyncing ? (
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 sm:p-14 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#EA6A00] dark:text-orange-400 mx-auto" aria-hidden="true" />
            <h1 className="text-base font-bold text-[#141923] dark:text-slate-100 mt-3">
              Carregando jogos sincronizados…
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Buscando apostas salvas na sua conta Google ({cloudUser.email ?? 'nuvem'}).
            </p>
          </section>
        ) : (
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 sm:p-14 text-center">
            <h1 className="text-lg font-bold text-[#141923] dark:text-slate-100">
              {cloudUser
                ? 'Nenhum jogo salvo na sua conta ainda'
                : 'Nenhum jogo salvo neste dispositivo'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-md mx-auto">
              {cloudUser
                ? 'Salve apostas do Volante, Fechamento, Analisador, Alternativa ou 0 Pontos para vê-las automaticamente no navegador online, app e desktop.'
                : 'Salve apostas do Volante, Fechamento ou Analisador — ou conecte sua conta Google acima para acessar jogos salvos em outros dispositivos.'}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => onGoToTab('volante')}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Montar jogo no Volante
              </button>
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Importar jogos / backup
              </button>
              <button
                type="button"
                onClick={() => onGoToTab('fechamento')}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Gerar Fechamento
              </button>
            </div>
          </section>
        )}
        {showImportModal && (
          <ImportBackupModal
            onImportTextGames={onImportTextGames}
            onRestoreBackup={onRestoreBackup}
            onClose={() => setShowImportModal(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {topControlsBar}

      {/* COMPACT COVERAGE SUMMARY + EXPANDABLE 10x10 HEATMAP */}
      {filteredGames.length > 0 && (
        <section
          aria-labelledby="cobertura-heading"
          className="no-print bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2
                id="cobertura-heading"
                className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100 inline-flex items-center gap-1.5"
              >
                <BarChart2 className="h-4 w-4 text-[#EA6A00] dark:text-orange-400" aria-hidden="true" />
                Resumo e cobertura
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {filteredGames.length} {filteredGames.length === 1 ? 'jogo' : 'jogos'} · Custo estimado:{' '}
                <strong className="font-mono text-[#141923] dark:text-slate-100">
                  {formatCurrencyBRL(totalCost)}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowCoverage((v) => !v)}
              aria-expanded={showCoverage}
              className="px-2.5 py-1 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {showCoverage ? 'Ocultar mapa 00–99' : 'Ver mapa 00–99'}
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200 dark:border-slate-800 pt-2">
            <div className="py-1.5 pr-3 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Cobertura total</div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                {coverage.coveredCount}
                <span className="text-xs font-normal text-slate-400"> / 100</span>
              </div>
            </div>
            <div className="py-1.5 pl-3 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Dezenas de fora</div>
              <div
                className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold ${
                  coverage.uncoveredNumbers.length === 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#B04A00] dark:text-orange-300'
                }`}
              >
                {coverage.uncoveredNumbers.length}
              </div>
            </div>
            <div className="py-1.5 pr-3 lg:px-4 border-r border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Mais repetida</div>
              <div className="mt-0.5 font-mono tabular-nums text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100 truncate">
                {coverage.mostFrequentNumbers.length > 0
                  ? `${coverage.mostFrequentNumbers
                      .slice(0, 3)
                      .map(formatNum)
                      .join(', ')}${coverage.mostFrequentNumbers.length > 3 ? '…' : ''} (${
                      coverage.maxFreq
                    }×)`
                  : '—'}
              </div>
            </div>
            <div className="py-1.5 pl-3 lg:pl-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Sobreposição média</div>
              <div className="mt-0.5 font-mono tabular-nums text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100">
                {coverage.avgOverlap !== null
                  ? `${coverage.avgOverlap.toFixed(1).replace('.', ',')} nº`
                  : '—'}
                {coverage.minOverlap !== null && coverage.maxOverlap !== null && (
                  <span className="text-[11px] font-normal text-slate-400 ml-1.5">
                    (mín. {coverage.minOverlap} · máx. {coverage.maxOverlap})
                  </span>
                )}
              </div>
            </div>
          </div>

          {showCoverage && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-4">
              {/* 10×10 Heatmap Matrix */}
              <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-5 items-start">
                <div>
                  <div className="grid grid-cols-10 gap-1">
                    {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                      const freq = coverage.frequencies[n];
                      const isInspected = inspectedNum === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          onMouseEnter={() => setInspectedNum(n)}
                          onClick={() =>
                            setInspectedNum((curr) => (curr === n ? null : n))
                          }
                          aria-label={`Dezena ${formatNum(n)}: aparece em ${freq} jogo(s)`}
                          className={`rounded-[4px] border py-1 sm:py-1.5 flex flex-col items-center justify-center transition-colors font-mono tabular-nums leading-none ${getHeatClass(
                            freq,
                            coverage.maxFreq,
                            isInspected
                          )}`}
                        >
                          <span className="text-[11px] sm:text-xs font-bold">
                            {formatNum(n)}
                          </span>
                          <span className="text-[9px] sm:text-[10px] mt-0.5 opacity-85">
                            {freq}×
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700" />
                      0× (fora)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#FFF4EB] dark:bg-orange-950/35 border border-[#FED7AA] dark:border-orange-800/70" />
                      Baixa
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#FDBA74] dark:bg-orange-800/80 border border-[#FB923C] dark:border-orange-600" />
                      Média
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#EA6A00]" />
                      Alta ({coverage.maxFreq}×)
                    </span>
                  </div>
                </div>

                {/* Right detail readout: hovered number + uncovered numbers */}
                <div className="space-y-4 text-xs">
                  <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div className="font-semibold text-[#141923] dark:text-slate-100">
                      {inspectedNum !== null
                        ? `Dezena ${formatNum(inspectedNum)} · ${
                            coverage.frequencies[inspectedNum]
                          } de ${filteredGames.length} jogo(s)`
                        : 'Toque ou passe o mouse em uma dezena'}
                    </div>
                    {inspectedNum !== null ? (
                      inspectedGames.length > 0 ? (
                        <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                          Presente em:{' '}
                          {inspectedGames.map((g) => g.titulo).join(', ')}.
                        </p>
                      ) : (
                        <p className="text-[#B45309] dark:text-amber-400 mt-1">
                          Esta dezena não aparece em nenhum dos jogos exibidos.
                        </p>
                      )
                    ) : (
                      <p className="text-slate-500 dark:text-slate-400 mt-1">
                        Veja em quais apostas salvas cada número está presente.
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#141923] dark:text-slate-100">
                        Dezenas de fora ({coverage.uncoveredNumbers.length})
                      </span>
                      {coverage.uncoveredNumbers.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onCopyText(
                              formatGameList(coverage.uncoveredNumbers),
                              'Dezenas de fora copiadas.'
                            )
                          }
                          className="text-[#B04A00] dark:text-orange-300 font-medium hover:underline whitespace-nowrap shrink-0"
                        >
                          Copiar lista
                        </button>
                      )}
                    </div>
                    {coverage.uncoveredNumbers.length === 0 ? (
                      <p className="text-[#15803D] dark:text-emerald-400 font-medium mt-1">
                        Cobertura total! Todas as 100 dezenas (00 a 99) aparecem ao menos uma vez.
                      </p>
                    ) : (
                      <>
                        <p className="mt-1.5 font-mono tabular-nums text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                          {formatGameList(coverage.uncoveredNumbers)}
                        </p>
                        <button
                          type="button"
                          onClick={handleUseUncoveredInVolante}
                          className="mt-2.5 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          Montar jogo com as de fora
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* SAVED GAMES LIST PANEL */}
      <section
        aria-labelledby="salvos-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
      >
        {/* Header: Title + Primary Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1
              id="salvos-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Meus jogos salvos
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {savedGames.length}{' '}
              {savedGames.length === 1 ? 'aposta salva' : 'apostas salvas'} ·{' '}
              {cloudUser ? 'sincronizado na nuvem + offline' : 'salvo neste dispositivo · offline'}
            </p>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0 no-print">
            <button
              type="button"
              onClick={handleToggleContestChecker}
              aria-pressed={showContestChecker}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                showContestChecker
                  ? 'bg-[#15803D] border-[#166534] text-white'
                  : 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-700/70 text-[#15803D] dark:text-emerald-400 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50'
              }`}
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              {activeContest?.concurso !== null && activeContest?.concurso !== undefined
                ? `Concurso (${activeContest.concurso})`
                : latestDraw?.concurso !== null && latestDraw?.concurso !== undefined
                  ? `Concurso (${latestDraw.concurso})`
                  : 'Conferir concurso'}
            </button>
            <button
              type="button"
              onClick={() => openGuideForFiltered(0)}
              disabled={filteredGames.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Preencher volantes
            </button>
            <button
              type="button"
              onClick={() => onGoToTab('conferidor')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Conferir todos
            </button>
          </div>
        </div>

        {/* Utility / Export Strip */}
        <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0">
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              disabled={filteredGames.length === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              WhatsApp
            </button>
            <button
              type="button"
              onClick={handleCopyAll}
              disabled={filteredGames.length === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copiar todos
            </button>
            <button
              type="button"
              onClick={handleCopySystem}
              disabled={filteredGames.length === 0}
              title="Gerar e copiar jogos no formato de leitura do sistema (apenas números, sem títulos ou textos)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FDBA74] disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
              Jogo Sistema
            </button>
            <button
              type="button"
              onClick={handleExportTxt}
              disabled={filteredGames.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              .txt
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredGames.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              .csv
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Imprimir
            </button>
          </div>

          {confirmClearAll ? (
            <div className="inline-flex items-center gap-1.5 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  setConfirmClearAll(false);
                }}
                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap shrink-0"
              >
                Confirmar exclusão
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white whitespace-nowrap shrink-0"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-rose-950/45 rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Limpar tudo
            </button>
          )}
        </div>

        {/* Inline Contest Checker Strip */}
        {showContestChecker && (
          <div className="pb-4 border-b border-slate-200 dark:border-slate-800 space-y-3.5">
            <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <form
                onSubmit={handleContestSubmit}
                className="flex flex-wrap items-center gap-1.5"
              >
                <label
                  htmlFor="salvos-concurso-input"
                  className="text-xs font-semibold text-[#141923] dark:text-slate-100 mr-0.5"
                >
                  Conferir concurso
                </label>
                <div className="inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => handleStepContest(-1)}
                    disabled={
                      isLoadingContest ||
                      (activeContest?.concurso ?? latestDraw?.concurso ?? 1) <= 1
                    }
                    title="Concurso anterior"
                    aria-label="Concurso anterior"
                    className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 rounded-l-md border border-slate-200 dark:border-slate-800 transition-colors"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <input
                    id="salvos-concurso-input"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={5}
                    value={contestInput}
                    onChange={(e) => setContestInput(e.target.value.replace(/\D/g, ''))}
                    placeholder={
                      latestDraw?.concurso ? String(latestDraw.concurso) : 'Ex: 3008'
                    }
                    className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-center bg-white dark:bg-[#131924] border-y border-slate-200 dark:border-slate-800 text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#15803D]"
                  />
                  <button
                    type="button"
                    onClick={() => handleStepContest(1)}
                    disabled={isLoadingContest}
                    title="Próximo concurso"
                    aria-label="Próximo concurso"
                    className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 rounded-r-md border border-slate-200 dark:border-slate-800 transition-colors"
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={isLoadingContest}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {isLoadingContest ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Buscar
                </button>
                {latestDraw?.concurso !== null &&
                  latestDraw?.concurso !== undefined &&
                  activeContest?.concurso !== latestDraw.concurso && (
                    <button
                      type="button"
                      onClick={() => void loadContest(latestDraw.concurso!, false)}
                      disabled={isLoadingContest}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 border border-[#86EFAC] dark:border-emerald-700/70 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
                    >
                      Último ({latestDraw.concurso})
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => void loadContest(undefined, true)}
                  disabled={isLoadingContest}
                  title="Buscar o resultado oficial mais recente"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${isLoadingContest ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  Atualizar
                </button>
              </form>

              <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0">
                {activeContest && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSortByHits((v) => !v)}
                      aria-pressed={sortByHits}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        sortByHits
                          ? 'bg-[#141923] dark:bg-slate-100 border-[#141923] dark:border-slate-100 text-white dark:text-[#141923]'
                          : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                      }`}
                    >
                      <ArrowDownWideNarrow className="h-3.5 w-3.5" aria-hidden="true" />
                      Maior acerto
                    </button>
                    {contestSummary && (contestSummary.premiados > 0 || onlyWinners) && (
                      <button
                        type="button"
                        onClick={() => setOnlyWinners((v) => !v)}
                        aria-pressed={onlyWinners}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                          onlyWinners
                            ? 'bg-[#15803D] border-[#166534] text-white'
                            : 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-700/70 text-[#15803D] dark:text-emerald-400 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50'
                        }`}
                      >
                        <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                        Premiados ({contestSummary.premiados})
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={handleToggleContestChecker}
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white whitespace-nowrap shrink-0"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Fechar
                </button>
              </div>
            </div>

            {contestError && (
              <p className="text-xs text-[#B45309] dark:text-amber-400 font-medium no-print">
                {contestError}
              </p>
            )}

            {isLoadingContest && !activeContest && (
              <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5 no-print">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#15803D] dark:text-emerald-400" aria-hidden="true" />
                Buscando resultado oficial da Lotomania…
              </p>
            )}

            {activeContest && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-[#15803D] dark:text-emerald-400 tabular-nums">
                      {activeContest.label}
                    </span>
                    {activeContest.data && (
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                        {' '}
                        · {activeContest.data}
                      </span>
                    )}
                    <p className="mt-1 font-mono tabular-nums text-[12px] sm:text-[13px] font-semibold text-[#141923] dark:text-slate-100 tracking-tight break-words">
                      {activeContest.dezenas.map(formatNum).join(' ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0 sm:shrink-0 no-print">
                    {contestFinancials && contestFinancials.totalPlayableCount > 0 && (
                      launchedBolaoKeys[mainBolaoKey] ? (
                        <button
                          type="button"
                          onClick={() => setSubTab('boloes')}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Lançado · Ver saldo
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleQuickSendMainToBolao}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FDBA74] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                          Enviar p/ Bolões e saldo
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(
                          activeContest.dezenas.map(formatNum).join(' '),
                          `Dezenas do ${activeContest.label} copiadas.`
                        )
                      }
                      className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white underline underline-offset-2 whitespace-nowrap shrink-0"
                    >
                      Copiar sorteio
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDrawInConferidor(activeContest)}
                      className="text-xs font-semibold text-[#B04A00] dark:text-orange-300 hover:underline whitespace-nowrap shrink-0"
                    >
                      Abrir no Conferidor
                    </button>
                  </div>
                </div>

                {showContestBolaoForm && contestFinancials && !launchedBolaoKeys[mainBolaoKey] && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitMainContestToBolao(parseBRLInput(contestStdPrizeDraft));
                    }}
                    className="no-print rounded-lg border border-[#FDBA74] bg-[#FFF8F1] dark:bg-orange-950/35 p-3 flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="font-bold text-[#141923] dark:text-slate-100">
                        Lançar resultado em Bolões e saldo
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                        Custo: <strong>{formatCurrencyBRL(contestFinancials.totalCostPlayable)}</strong> ({contestFinancials.totalPlayableCount} aposta{contestFinancials.totalPlayableCount === 1 ? '' : 's'})
                        {contestFinancials.altPrizeTotal > 0 && (
                          <> · Alternativa apurada: <strong className="text-[#15803D] dark:text-emerald-400">{formatCurrencyBRL(contestFinancials.altPrizeTotal)}</strong></>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="block">
                        <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-200 mb-0.5">
                          Prêmio Lotomania ({contestFinancials.stdWinnerCount} premiado{contestFinancials.stdWinnerCount === 1 ? '' : 's'}) R$
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={contestStdPrizeDraft}
                          onChange={(e) => setContestStdPrizeDraft(e.target.value)}
                          placeholder="0,00"
                          className="w-28 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#EA6A00]"
                        />
                      </label>
                      <button
                        type="submit"
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md whitespace-nowrap shrink-0"
                      >
                        Confirmar lançamento
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowContestBolaoForm(false)}
                        className="px-2 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white whitespace-nowrap"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                {contestSummary && (
                  <div className="space-y-3 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                    <div className="grid grid-cols-2 lg:grid-cols-4">
                      <div className="py-1.5 pr-4 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Jogos conferidos</div>
                        <div className="font-mono tabular-nums text-lg font-bold text-[#141923] dark:text-slate-100">
                          {contestSummary.total}
                        </div>
                      </div>
                      <div className="py-1.5 pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {filteredStandardCount === 0 && filteredAltBetCount > 0
                            ? 'Premiados (Alternativa)'
                            : 'Premiados (15–20 ou 0)'}
                        </div>
                        <div
                          className={`font-mono tabular-nums text-lg font-bold ${
                            contestSummary.premiados > 0
                              ? 'text-[#15803D] dark:text-emerald-400'
                              : 'text-[#141923] dark:text-slate-100'
                          }`}
                        >
                          {contestSummary.premiados}
                        </div>
                      </div>
                      <div className="py-1.5 pr-4 lg:px-4 border-r border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Melhor acerto</div>
                        <div
                          className={`font-mono tabular-nums text-lg font-bold ${
                            contestSummary.maxIsWinner
                              ? 'text-[#15803D] dark:text-emerald-400'
                              : 'text-[#141923] dark:text-slate-100'
                          }`}
                        >
                          {contestSummary.max}
                          <span className="text-xs font-normal text-slate-400"> / 20</span>
                        </div>
                      </div>
                      <div className="py-1.5 pl-4">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Média de acertos</div>
                        <div className="font-mono tabular-nums text-lg font-bold text-[#141923] dark:text-slate-100">
                          {contestSummary.avg.toFixed(1).replace('.', ',')}
                          <span className="text-xs font-normal text-slate-400">
                            {' '}
                            · mín. {contestSummary.min}
                          </span>
                        </div>
                      </div>
                    </div>

                    {savedAwardedTierCards.length > 0 && (
                      <div
                        aria-label="Total de jogos salvos premiados por faixa"
                        className="rounded-xl border border-[#86EFAC] dark:border-emerald-700/70 bg-[#F0FDF4]/65 dark:bg-emerald-950/30 p-3 sm:p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#14532D] dark:text-emerald-200">
                            <Trophy className="h-3.5 w-3.5 text-[#15803D] dark:text-emerald-400 shrink-0" aria-hidden="true" />
                            Premiação por faixa ({contestSummary.premiados}{' '}
                            {contestSummary.premiados === 1 ? 'jogo premiado' : 'jogos premiados'})
                          </span>
                          {savedSelectedPrizeTier !== null && (
                            <button
                              type="button"
                              onClick={() => setSavedSelectedPrizeTier(null)}
                              className="text-xs font-semibold text-[#15803D] dark:text-emerald-400 hover:underline"
                            >
                              Mostrar todas as faixas
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                          {savedAwardedTierCards.map((tier) => {
                            const isActiveTier = savedSelectedPrizeTier === tier.hits;
                            return (
                              <button
                                key={tier.hits}
                                type="button"
                                onClick={() => {
                                  if (isActiveTier) {
                                    setSavedSelectedPrizeTier(null);
                                  } else {
                                    setSavedSelectedPrizeTier(tier.hits);
                                    setOnlyWinners(true);
                                  }
                                }}
                                aria-pressed={isActiveTier}
                                className={`text-left rounded-lg border p-2 transition-colors ${
                                  isActiveTier
                                    ? 'bg-[#15803D] border-[#166534] text-white shadow-2xs'
                                    : 'bg-white dark:bg-[#131924] border-[#86EFAC] dark:border-emerald-700/70 text-[#141923] dark:text-slate-100 hover:border-[#15803D]'
                                }`}
                              >
                                <div
                                  className={`text-[10px] font-bold uppercase tracking-wide ${
                                    isActiveTier ? 'text-emerald-100' : 'text-[#15803D] dark:text-emerald-400'
                                  }`}
                                >
                                  {tier.label}
                                </div>
                                <div className="mt-0.5 font-mono tabular-nums text-lg font-bold leading-none">
                                  {tier.count}
                                </div>
                                {tier.altPrizeTotal > 0 && (
                                  <div
                                    className={`mt-1 font-mono tabular-nums text-[10px] font-semibold ${
                                      isActiveTier ? 'text-emerald-100' : 'text-[#0F766E] dark:text-teal-400'
                                    }`}
                                  >
                                    {formatCurrencyBRL(tier.altPrizeTotal)} Alt.
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Search & Origin Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 no-print">
          <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-sm">
            <Search
              className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome, nota ou dezena (ex: 07)"
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
            />
          </div>

          <div
            role="tablist"
            aria-label="Filtrar por tipo de aposta"
            className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 overflow-x-auto max-w-full w-full sm:w-auto justify-between sm:justify-start"
          >
            {(
              [
                ['todos', 'Todos'],
                ['principal', 'Principal'],
                ['espelho', 'Espelho'],
                ['fechamento', 'Fechamento'],
                ['alternativa', 'Alternativa'],
                ['manual', 'Manual'],
              ] as [OriginFilter, string][]
            ).map(([key, label]) => {
              const active = originFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setOriginFilter(key)}
                  className={`px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? key === 'alternativa'
                        ? 'bg-[#0F766E] text-white font-semibold shadow-2xs'
                        : 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 font-semibold shadow-2xs'
                      : key === 'alternativa'
                        ? 'text-[#0F766E] dark:text-teal-400 hover:text-[#115E59]'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {displayedGames.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {onlyWinners && activeContest
              ? `Nenhum jogo salvo foi premiado no ${activeContest.label}.`
              : query.trim()
                ? `Nenhum jogo salvo corresponde à busca “${query}”.`
                : 'Nenhum jogo salvo nesta categoria.'}
          </div>
        ) : (
          <div className="space-y-6">
            {(() => {
              const renderGameCard = (game: SavedGame) => {
                const isAlt = isAlternativaGame(game);
                const isGradePool = isAlternativaGrade(game);
                const stats = calcularEstatisticas(new Set(game.nums));
                const isEditing = editingId === game.id;
                const matchedNums = contestSummary?.hitsById.get(game.id) ?? null;
                const hitCount = matchedNums !== null ? matchedNums.length : null;
                const hitTier = hitCount !== null ? getFaixaPremio(hitCount) : null;
                const altProfile =
                  isAlt && !isGradePool
                    ? getAlternativaPrizeProfile(game.nums.length)
                    : null;
                const altPrize =
                  altProfile && hitCount !== null
                    ? getAlternativaPrize(game.nums.length, hitCount)
                    : 0;
                const isAltWin = altPrize > 0;
                const isStdWin =
                  !isAlt && hitTier !== null && game.nums.length === BET_SIZE && hitTier.premiado;
                const isCheckingContest = Boolean(activeContest && hitCount !== null);
                const hasPrize = isStdWin || isAltWin;
                const isMutedNoPrize = isCheckingContest && !hasPrize;

                const isNumericSearch = /^\d{1,2}$/.test(query.trim());
                const searchedNumber = isNumericSearch ? parseInt(query.trim(), 10) : null;

                const matrixHighlights = activeContestSet
                  ? activeContestSet
                  : searchedNumber !== null
                    ? new Set([searchedNumber])
                    : inspectedNum !== null && game.nums.includes(inspectedNum)
                      ? new Set([inspectedNum])
                      : undefined;

                const cardFrameClass = isCheckingContest
                  ? hasPrize
                    ? 'border-2 border-[#15803D] dark:border-emerald-500 bg-[#F0FDF4]/60 dark:bg-emerald-950/30 shadow-2xs'
                    : 'border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/80'
                  : isAlt
                    ? 'border border-[#14B8A6] dark:border-teal-600/80 bg-white dark:bg-[#131924] shadow-2xs'
                    : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924]';

                return (
                  <article
                    key={game.id}
                    className={`rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-3 print-break-inside-avoid ${cardFrameClass}`}
                  >
                    <div className="space-y-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            placeholder="Nome do jogo"
                            className={`w-full px-2.5 py-1.5 text-sm font-semibold bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none ${
                              isAlt ? 'focus:border-[#0F766E]' : 'focus:border-[#EA6A00]'
                            }`}
                          />
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              placeholder="Nota opcional (ex: Concurso 2710)"
                              className={`flex-1 px-2.5 py-1 text-xs bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none ${
                                isAlt ? 'focus:border-[#0F766E]' : 'focus:border-[#EA6A00]'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => saveEdit(game.id)}
                              aria-label="Salvar edição"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#15803D] rounded-md whitespace-nowrap"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              OK
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              aria-label="Cancelar edição"
                              className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5 sm:gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              {isAlt && (
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded border shrink-0 ${
                                    isCheckingContest
                                      ? hasPrize
                                        ? 'bg-[#DCFCE7] dark:bg-emerald-900/40 text-[#15803D] dark:text-emerald-400 border-[#86EFAC] dark:border-emerald-700/70'
                                        : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                      : 'bg-[#CCFBF1] dark:bg-teal-900/45 text-[#115E59] dark:text-teal-300 border-[#99F6E4] dark:border-teal-700/70'
                                  }`}
                                >
                                  {isGradePool ? 'Grade' : 'Alternativa'}
                                </span>
                              )}
                              <h3
                                className={`text-sm font-bold leading-snug break-words min-w-0 ${
                                  isCheckingContest
                                    ? hasPrize
                                      ? 'text-[#14532D] dark:text-emerald-200'
                                      : 'text-slate-600 dark:text-slate-300'
                                    : isAlt
                                      ? 'text-[#115E59] dark:text-teal-300'
                                      : game.origem === 'espelho'
                                        ? 'text-[#1D4ED8] dark:text-blue-400'
                                        : 'text-[#141923] dark:text-slate-100'
                                }`}
                              >
                                {game.titulo}
                              </h3>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-xs font-bold whitespace-nowrap">
                              <span
                                className={
                                  isCheckingContest
                                    ? hasPrize
                                      ? 'text-[#15803D] dark:text-emerald-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                    : isAlt
                                      ? 'text-[#0F766E] dark:text-teal-400'
                                      : 'text-[#15803D] dark:text-emerald-400'
                                }
                              >
                                {game.nums.length} nº
                              </span>
                              {hitCount !== null && hitTier && (
                                <span
                                  className={
                                    hasPrize
                                      ? 'text-[#15803D] dark:text-emerald-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }
                                >
                                  · {hitCount}/20
                                  {isStdWin && (
                                    <span className="font-sans"> ({hitTier.curto})</span>
                                  )}
                                  {isAltWin && (
                                    <span className="font-sans">
                                      {' '}
                                      ({formatCurrencyBRL(altPrize)})
                                    </span>
                                  )}
                                </span>
                              )}
                            </div>
                          </div>

                          <p
                            className={`text-xs tabular-nums ${
                              isMutedNoPrize ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <span>
                              {isAlt
                                ? isGradePool
                                  ? 'Grade Alternativa'
                                  : 'Alternativa (R$ 1,00)'
                                : ORIGIN_LABELS[game.origem]}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span>
                              P/I {stats.pares}/{stats.impares}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span>Mold. {stats.moldura}</span>
                            <span aria-hidden="true"> · </span>
                            <span>
                              {/importad|backup/i.test(game.nota ?? '')
                                ? 'Importado em'
                                : 'Salvo em'}{' '}
                              {formatDateTimeBR(game.createdAt)}
                            </span>
                          </p>
                          {game.nota && (
                            <p
                              className={`text-xs leading-snug ${
                                isMutedNoPrize ? 'text-slate-400' : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {game.nota}
                            </p>
                          )}

                          {altProfile && altProfile.entries.length > 0 && (
                            <div
                              className={`mt-1.5 rounded-md border px-2.5 py-1.5 text-[11px] tabular-nums space-y-1 ${
                                isCheckingContest
                                  ? hasPrize
                                    ? 'bg-[#DCFCE7]/65 dark:bg-emerald-900/35 border-[#86EFAC] dark:border-emerald-700/70'
                                    : 'bg-slate-100/90 dark:bg-slate-800/90 border-slate-200 dark:border-slate-800'
                                  : 'bg-[#F0FDFA]/80 dark:bg-teal-950/35 border-[#CCFBF1] dark:border-teal-800/60'
                              }`}
                            >
                              {isAltWin && activeContest && (
                                <div className="flex items-center justify-between gap-2 font-bold text-[#15803D] dark:text-emerald-400">
                                  <span className="inline-flex items-center gap-1">
                                    <Trophy className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    Premiado ({hitCount} acertos)
                                  </span>
                                  <span className="font-mono">{formatCurrencyBRL(altPrize)}</span>
                                </div>
                              )}
                              <div
                                className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 ${
                                  isMutedNoPrize ? 'text-slate-500 dark:text-slate-400' : 'text-[#115E59] dark:text-teal-300'
                                }`}
                              >
                                <span
                                  className={`font-semibold text-[10px] uppercase tracking-wide ${
                                    isMutedNoPrize ? 'text-slate-500 dark:text-slate-400' : 'text-[#0F766E] dark:text-teal-400'
                                  }`}
                                >
                                  Prêmios ({altProfile.matchedSize} nº):
                                </span>
                                {altProfile.entries.map((entry) => {
                                  const hitMatched = isAltWin && hitCount === entry.hits;
                                  return (
                                    <span
                                      key={entry.hits}
                                      className={`font-mono ${
                                        hitMatched
                                          ? 'font-bold text-[#15803D] dark:text-emerald-400 underline underline-offset-2'
                                          : isMutedNoPrize
                                            ? 'text-slate-500 dark:text-slate-400'
                                            : 'text-[#115E59] dark:text-teal-300'
                                      }`}
                                    >
                                      {entry.hits}p: {formatCurrencyBRL(entry.prizeValue)}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <NumberMatrix
                        nums={game.nums}
                        variant={
                          isCheckingContest
                            ? hasPrize
                              ? 'winner'
                              : 'muted'
                            : isAlt
                              ? 'alternativa'
                              : game.origem === 'espelho'
                                ? 'mirror'
                                : 'default'
                        }
                        highlights={matrixHighlights}
                        dense
                      />
                    </div>

                    <div
                      className={`space-y-2 pt-2 border-t ${
                        isCheckingContest
                          ? hasPrize
                            ? 'border-[#BBF7D0] dark:border-emerald-800/70'
                            : 'border-slate-200 dark:border-slate-800'
                          : isAlt
                            ? 'border-[#CCFBF1] dark:border-teal-800/60'
                            : 'border-slate-100 dark:border-slate-800/80'
                      }`}
                    >
                      {matchedNums !== null && activeContest && (
                        <p className="text-[11px] leading-relaxed tabular-nums">
                          {matchedNums.length === 0 ? (
                            <span
                              className={`font-semibold ${
                                !isAlt && game.nums.length === BET_SIZE
                                  ? 'text-[#15803D] dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {!isAlt && game.nums.length === BET_SIZE
                                ? `0 dezenas acertadas no ${activeContest.label} — faixa premiada (0 pontos).`
                                : `0 dezenas acertadas no ${activeContest.label}.`}
                            </span>
                          ) : (
                            <>
                              <span
                                className={`font-semibold ${
                                  hasPrize ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                Acertadas ({matchedNums.length}):
                              </span>{' '}
                              <span
                                className={`font-mono ${
                                  hasPrize ? 'text-[#14532D] dark:text-emerald-200' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {matchedNums.map(formatNum).join(' ')}
                              </span>
                            </>
                          )}
                        </p>
                      )}

                      {searchedNumber !== null && (
                        <p
                          className={`text-[11px] font-medium ${
                            isAlt ? 'text-[#0F766E] dark:text-teal-400' : 'text-[#15803D] dark:text-emerald-400'
                          }`}
                        >
                          {activeContestSet
                            ? `Contém dezena ${formatNum(searchedNumber)} (${
                                activeContestSet.has(searchedNumber)
                                  ? `sorteada no ${activeContest?.label ?? 'concurso'}`
                                  : `não sorteada no ${activeContest?.label ?? 'concurso'}`
                              })`
                            : `Destacando dezena ${formatNum(searchedNumber)}`}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-1.5 no-print">
                        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0 min-w-0">
                          <button
                            type="button"
                            onClick={() => openGradeModal(game)}
                            title="Abrir grade 00 a 99 deste jogo salvo"
                            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/55 border border-[#86EFAC] dark:border-emerald-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <Grid2x2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Grade
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openGuideForFiltered(
                                filteredGames.findIndex((item) => item.id === game.id)
                              )
                            }
                            title="Modo preencher volante (linha por linha)"
                            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            Preencher
                          </button>
                          {isAlt && onSendToAlternativa && game.nums.length >= BET_SIZE ? (
                            <button
                              type="button"
                              onClick={() => onSendToAlternativa(game.nums)}
                              title="Abrir estas dezenas na grade da página Alternativa"
                              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-semibold text-[#0F766E] dark:text-teal-400 bg-[#F0FDFA] dark:bg-teal-950/40 hover:bg-[#CCFBF1] dark:hover:bg-teal-900/55 border border-[#99F6E4] dark:border-teal-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                            >
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                              Alternativa
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onLoadInVolante(game.nums, game.titulo, {
                                  origemLabel: 'Meus Jogos',
                                  saveOrigin: game.origem,
                                  nota:
                                    game.nota ??
                                    `Carregado de Meus Jogos (${ORIGIN_LABELS[game.origem]})`,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                            >
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                              Volante
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onCopyText(formatGameList(game.nums), `${game.titulo} copiado.`)
                            }
                            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            Copiar
                          </button>
                        </div>

                        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEdit(game)}
                            title="Renomear ou adicionar nota"
                            aria-label={`Editar ${game.titulo}`}
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteGame(game.id)}
                            title="Excluir jogo salvo"
                            aria-label={`Excluir ${game.titulo}`}
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-rose-950/45 rounded-md transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              };

              return (
                <>
                  {displayedStandardGames.length > 0 && (
                    <div
                      className={`space-y-3 ${printAlternativaOnly ? 'no-print' : ''}`}
                    >
                      {displayedAlternativaGames.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="text-xs sm:text-sm font-bold text-[#141923] dark:text-slate-100 uppercase tracking-wide">
                            Lotomania tradicional ({displayedStandardGames.length})
                          </h2>
                          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            {formatCurrencyBRL(displayedStandardGames.length * betPrice)}
                          </span>
                        </div>
                      )}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                        {displayedStandardGames.map((game) => renderGameCard(game))}
                      </div>
                    </div>
                  )}

                  {displayedAlternativaGames.length > 0 && (
                    <section
                      aria-labelledby="salvos-alternativa-heading"
                      className="rounded-xl border-2 border-[#99F6E4] dark:border-teal-700/70 bg-[#F0FDFA]/70 dark:bg-teal-950/30 p-3.5 sm:p-5 space-y-3.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2.5 border-b border-[#99F6E4]/80">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="inline-flex items-center justify-center h-7 w-7 rounded-lg bg-[#0F766E] text-white shrink-0">
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <h2
                              id="salvos-alternativa-heading"
                              className="text-sm sm:text-base font-bold text-[#115E59] dark:text-teal-300 leading-tight"
                            >
                              Loterias Alternativa ({displayedAlternativaGames.length})
                            </h2>
                            <p className="text-[11px] sm:text-xs text-[#0F766E] dark:text-teal-400 tabular-nums">
                              {displayedAltBetCount > 0 && (
                                <>
                                  {displayedAltBetCount}{' '}
                                  {displayedAltBetCount === 1 ? 'jogo' : 'jogos'} (R$ 1,00/aposta ·{' '}
                                  <strong className="font-mono">
                                    {formatCurrencyBRL(displayedAltBetCount)}
                                  </strong>
                                  )
                                </>
                              )}
                              {displayedAltBetCount > 0 && displayedAltGradeCount > 0 && ' · '}
                              {displayedAltGradeCount > 0 && (
                                <>
                                  {displayedAltGradeCount}{' '}
                                  {displayedAltGradeCount === 1 ? 'grade base' : 'grades base'}
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onGoToTab('alternativa')}
                          className="no-print self-start sm:self-auto inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#115E59] dark:text-teal-300 bg-white dark:bg-[#131924] hover:bg-[#CCFBF1] dark:hover:bg-teal-900/55 border border-[#5EEAD4] dark:border-teal-600/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          Ir para Alternativa
                        </button>
                      </div>

                      <div className="no-print flex items-center gap-1.5 overflow-x-auto max-w-full pb-2.5 sm:overflow-visible sm:flex-wrap border-b border-[#99F6E4]/60">
                        <button
                          type="button"
                          onClick={handleCopyAltWhatsApp}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          WhatsApp
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyAltAll}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#115E59] dark:text-teal-300 bg-white dark:bg-[#131924] hover:bg-[#CCFBF1] dark:hover:bg-teal-900/55 border border-[#99F6E4] dark:border-teal-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Copiar todos
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyAltSystem}
                          title="Gerar e copiar jogos da Alternativa no formato de leitura do sistema (apenas números, sem títulos ou textos)"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] dark:text-teal-400 bg-[#CCFBF1] dark:bg-teal-900/45 hover:bg-[#99F6E4] dark:hover:bg-teal-800/60 border border-[#5EEAD4] dark:border-teal-600/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                          Jogo Sistema
                        </button>
                        <button
                          type="button"
                          onClick={handleExportAltTxt}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#115E59] dark:text-teal-300 bg-white dark:bg-[#131924] hover:bg-[#CCFBF1] dark:hover:bg-teal-900/55 border border-[#99F6E4] dark:border-teal-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          .txt
                        </button>
                        <button
                          type="button"
                          onClick={handleExportAltCsv}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#115E59] dark:text-teal-300 bg-white dark:bg-[#131924] hover:bg-[#CCFBF1] dark:hover:bg-teal-900/55 border border-[#99F6E4] dark:border-teal-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          .csv
                        </button>
                        <button
                          type="button"
                          onClick={handlePrintAlternativaOnly}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#115E59] dark:text-teal-300 bg-white dark:bg-[#131924] hover:bg-[#CCFBF1] dark:hover:bg-teal-900/55 border border-[#99F6E4] dark:border-teal-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                          Imprimir
                        </button>
                      </div>

                      {/* Contest Payout Summary for Loterias Alternativa */}
                      {alternativaContestSummary && activeContest && (
                        <div
                          aria-label="Premiação e valores apurados na Loterias Alternativa"
                          className={`rounded-xl border p-3 sm:p-4 space-y-3 ${
                            alternativaContestSummary.totalPrizeValue > 0
                              ? 'bg-white dark:bg-[#131924] border-[#86EFAC] dark:border-emerald-700/70'
                              : 'bg-white/90 dark:bg-[#131924]/90 border-[#99F6E4] dark:border-teal-700/70'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#115E59] dark:text-teal-300">
                              <Trophy
                                className={`h-4 w-4 shrink-0 ${
                                  alternativaContestSummary.totalPrizeValue > 0
                                    ? 'text-[#15803D] dark:text-emerald-400'
                                    : 'text-[#0F766E] dark:text-teal-400'
                                }`}
                                aria-hidden="true"
                              />
                              Premiação Alternativa — {activeContest.label}
                            </span>
                            <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0 no-print">
                              {launchedBolaoKeys[altBolaoKey] ? (
                                <button
                                  type="button"
                                  onClick={() => setSubTab('boloes')}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  Lançado · Ver saldo
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={handleSendAlternativaSummaryToBolao}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-md transition-colors whitespace-nowrap shrink-0"
                                >
                                  <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                                  Lançar em Bolões e saldo
                                </button>
                              )}
                              {savedSelectedPrizeTier !== null && (
                                <button
                                  type="button"
                                  onClick={() => setSavedSelectedPrizeTier(null)}
                                  className="text-xs font-semibold text-[#0F766E] dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
                                >
                                  Mostrar todas as faixas
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200/80 dark:border-slate-800/80 pt-2">
                            <div className="py-1.5 pr-3 border-b lg:border-b-0 border-r border-slate-200/80 dark:border-slate-800/80">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">Jogos premiados</div>
                              <div
                                className={`font-mono tabular-nums text-base sm:text-lg font-bold ${
                                  alternativaContestSummary.premiados > 0
                                    ? 'text-[#15803D] dark:text-emerald-400'
                                    : 'text-[#141923] dark:text-slate-100'
                                }`}
                              >
                                {alternativaContestSummary.premiados}
                                <span className="text-xs font-normal text-slate-400">
                                  {' '}
                                  / {alternativaContestSummary.betCount}
                                </span>
                              </div>
                            </div>
                            <div className="py-1.5 pl-3 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-slate-800/80">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">Total em prêmios</div>
                              <div
                                className={`font-mono tabular-nums text-base sm:text-lg font-bold ${
                                  alternativaContestSummary.totalPrizeValue > 0
                                    ? 'text-[#15803D] dark:text-emerald-400'
                                    : 'text-[#141923] dark:text-slate-100'
                                }`}
                              >
                                {formatCurrencyBRL(alternativaContestSummary.totalPrizeValue)}
                              </div>
                            </div>
                            <div className="py-1.5 pr-3 lg:px-4 border-r border-slate-200/80 dark:border-slate-800/80">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">Investimento</div>
                              <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                                {formatCurrencyBRL(alternativaContestSummary.totalCost)}
                              </div>
                            </div>
                            <div className="py-1.5 pl-3 lg:pl-4">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">Saldo líquido</div>
                              <div
                                className={`font-mono tabular-nums text-base sm:text-lg font-bold ${
                                  alternativaContestSummary.netProfit >= 0
                                    ? 'text-[#15803D] dark:text-emerald-400'
                                    : 'text-[#141923] dark:text-slate-100'
                                }`}
                              >
                                {alternativaContestSummary.netProfit >= 0 ? '+' : ''}
                                {formatCurrencyBRL(alternativaContestSummary.netProfit)}
                              </div>
                            </div>
                          </div>

                          {alternativaContestSummary.tierCards.length > 0 && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                              {alternativaContestSummary.tierCards.map((tier) => {
                                const isActiveTier = savedSelectedPrizeTier === tier.hits;
                                return (
                                  <button
                                    key={tier.hits}
                                    type="button"
                                    onClick={() => {
                                      if (isActiveTier) {
                                        setSavedSelectedPrizeTier(null);
                                      } else {
                                        setSavedSelectedPrizeTier(tier.hits);
                                        setOnlyWinners(true);
                                      }
                                    }}
                                    aria-pressed={isActiveTier}
                                    className={`text-left rounded-lg border p-2.5 transition-colors ${
                                      isActiveTier
                                        ? 'bg-[#0F766E] border-[#115E59] text-white shadow-2xs'
                                        : 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-700/70 text-[#141923] dark:text-slate-100 hover:border-[#15803D]'
                                    }`}
                                  >
                                    <div
                                      className={`text-[10px] font-bold uppercase tracking-wide ${
                                        isActiveTier ? 'text-teal-100' : 'text-[#15803D] dark:text-emerald-400'
                                      }`}
                                    >
                                      {tier.hits} acertos · {tier.count}{' '}
                                      {tier.count === 1 ? 'jogo' : 'jogos'}
                                    </div>
                                    <div className="mt-0.5 font-mono tabular-nums text-base font-bold leading-tight">
                                      {formatCurrencyBRL(tier.totalValue)}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Prize reference strip according to saved Alternativa sizes & values */}
                      {alternativaPrizeBrackets.length > 0 && (
                        <div className="rounded-xl border border-[#99F6E4] dark:border-teal-700/70 bg-white/95 dark:bg-[#131924]/95 p-3 sm:p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#115E59] dark:text-teal-300">
                              Premiação conforme tamanho do jogo e valores (R$ 1,00/aposta)
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowAltPrizeTable((v) => !v)}
                              aria-expanded={showAltPrizeTable}
                              className="no-print text-[11px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
                            >
                              {showAltPrizeTable
                                ? 'Ocultar tabela completa'
                                : 'Tabela completa (50–90 nº)'}
                            </button>
                          </div>

                          <div className="space-y-1.5">
                            {alternativaPrizeBrackets.map((bracket) => (
                              <div
                                key={bracket.matchedSize}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F0FDFA] dark:bg-teal-950/40 border border-[#CCFBF1] dark:border-teal-800/60 px-2.5 py-1.5 text-xs tabular-nums"
                              >
                                <span className="font-semibold text-[#115E59] dark:text-teal-300 whitespace-nowrap">
                                  {bracket.exactSizes.map((s) => `${s} nº`).join(', ')}
                                  {bracket.exactSizes[0] !== bracket.matchedSize &&
                                    ` (faixa ${bracket.matchedSize} nº)`}
                                  <span className="font-normal text-[#0F766E] dark:text-teal-400">
                                    {' '}
                                    · {bracket.betCount}{' '}
                                    {bracket.betCount === 1 ? 'jogo' : 'jogos'}
                                  </span>
                                </span>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-[#141923] dark:text-slate-100">
                                  {bracket.entries.map((entry) => (
                                    <span key={entry.hits}>
                                      <strong className="text-[#0F766E] dark:text-teal-400">
                                        {entry.hits} pts:
                                      </strong>{' '}
                                      <span className="font-semibold text-[#15803D] dark:text-emerald-400">
                                        {formatCurrencyBRL(entry.prizeValue)}
                                      </span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>

                          {showAltPrizeTable && (
                            <div className="overflow-x-auto max-w-full pt-1 border-t border-[#CCFBF1] dark:border-teal-800/60">
                              <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                                <thead>
                                  <tr className="border-b border-[#99F6E4] dark:border-teal-700/70 font-sans text-[#0F766E] dark:text-teal-400">
                                    <th className="py-1.5 pr-2 text-left font-semibold">
                                      Dezenas / jogo
                                    </th>
                                    <th className="py-1.5 px-2 text-right font-semibold">20 pts</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">19 pts</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">18 pts</th>
                                    <th className="py-1.5 pl-2 text-right font-semibold">17 pts</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#CCFBF1]/70 dark:divide-teal-800/50">
                                  {Object.entries(ALTERNATIVA_PRIZES).map(([szStr, prizes]) => {
                                    const sz = Number(szStr);
                                    const hasSaved = alternativaPrizeBrackets.some(
                                      (b) => b.matchedSize === sz
                                    );
                                    return (
                                      <tr
                                        key={sz}
                                        className={
                                          hasSaved
                                            ? 'bg-[#CCFBF1]/45 dark:bg-teal-900/30 font-bold text-[#115E59] dark:text-teal-300'
                                            : 'text-slate-600 dark:text-slate-300'
                                        }
                                      >
                                        <td className="py-1.5 pr-2 font-sans whitespace-nowrap">
                                          <span className="font-mono font-bold">{sz}</span> nº
                                          {hasSaved && (
                                            <span className="ml-1 text-[10px] text-[#0F766E] dark:text-teal-400">
                                              (Nos seus jogos)
                                            </span>
                                          )}
                                        </td>
                                        <td
                                          className={`py-1.5 px-2 text-right ${
                                            prizes[20] ? 'text-[#15803D] dark:text-emerald-400 font-semibold' : 'text-slate-400'
                                          }`}
                                        >
                                          {prizes[20] ? formatCurrencyBRL(prizes[20]) : '—'}
                                        </td>
                                        <td
                                          className={`py-1.5 px-2 text-right ${
                                            prizes[19] ? 'text-[#15803D] dark:text-emerald-400 font-semibold' : 'text-slate-400'
                                          }`}
                                        >
                                          {prizes[19] ? formatCurrencyBRL(prizes[19]) : '—'}
                                        </td>
                                        <td
                                          className={`py-1.5 px-2 text-right ${
                                            prizes[18] ? 'text-[#15803D] dark:text-emerald-400 font-semibold' : 'text-slate-400'
                                          }`}
                                        >
                                          {prizes[18] ? formatCurrencyBRL(prizes[18]) : '—'}
                                        </td>
                                        <td
                                          className={`py-1.5 pl-2 text-right ${
                                            prizes[17] ? 'text-[#15803D] dark:text-emerald-400 font-semibold' : 'text-slate-400'
                                          }`}
                                        >
                                          {prizes[17] ? formatCurrencyBRL(prizes[17]) : '—'}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                        {displayedAlternativaGames.map((game) => renderGameCard(game))}
                      </div>
                    </section>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </section>

      {gradeModalGame && modalGameSet && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="grade-modal-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4"
          onClick={() => setGradeModalGame(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-xl bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Grid2x2 className="h-4 w-4 text-[#15803D] dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <h2
                    id="grade-modal-title"
                    className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100 truncate"
                  >
                    {gradeModalGame.titulo}
                  </h2>
                  <span className="font-mono tabular-nums text-xs font-bold text-[#15803D] dark:text-emerald-400">
                    {gradeModalGame.nums.length} nº
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Grade completa 00 a 99 — seu jogo marcado em verde
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGradeModalGame(null)}
                aria-label="Fechar grade"
                className="p-1.5 text-slate-400 hover:text-[#141923] dark:hover:text-white rounded-md shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5">
              {/* Concurso bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/60 p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleModalContestHighlight}
                    disabled={isLoadingModalContest}
                    aria-pressed={highlightContestInModal}
                    title={
                      highlightContestInModal
                        ? 'Clique para ocultar o grifado das dezenas sorteadas'
                        : 'Grifar as dezenas sorteadas do concurso na grade'
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 tabular-nums disabled:opacity-50 ${
                      highlightContestInModal
                        ? 'bg-amber-500 hover:bg-amber-600 border-amber-600 text-slate-950 shadow-xs'
                        : 'bg-white dark:bg-[#131924] border-amber-400 dark:border-amber-600 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                    }`}
                  >
                    {isLoadingModalContest ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {modalContest?.concurso !== null && modalContest?.concurso !== undefined
                      ? `Concurso (${modalContest.concurso})`
                      : 'Concurso'}
                  </button>

                  {highlightContestInModal && modalContest && modalContestSet && (() => {
                    const hits = gradeModalGame.nums.filter((n) => modalContestSet.has(n)).length;
                    const isAlt = isAlternativaGame(gradeModalGame);
                    const isAltPool = isAlternativaGrade(gradeModalGame);
                    const altPrize =
                      isAlt && !isAltPool
                        ? getAlternativaPrize(gradeModalGame.nums.length, hits)
                        : 0;
                    const stdTier =
                      !isAlt && gradeModalGame.nums.length === BET_SIZE
                        ? getFaixaPremio(hits)
                        : null;
                    const won = altPrize > 0 || Boolean(stdTier?.premiado);
                    return (
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-bold tabular-nums px-2 py-1 rounded-md border ${
                          won
                            ? 'bg-[#DCFCE7] dark:bg-emerald-900/45 border-[#86EFAC] dark:border-emerald-700 text-[#15803D] dark:text-emerald-300'
                            : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-700 text-[#141923] dark:text-slate-200'
                        }`}
                      >
                        {won && <Trophy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                        {hits}/20 acertos
                        {stdTier?.premiado ? ` · ${stdTier.curto}` : ''}
                        {altPrize > 0 ? ` · ${formatCurrencyBRL(altPrize)}` : ''}
                      </span>
                    );
                  })()}
                </div>

                <form
                  onSubmit={handleModalContestSubmit}
                  className="flex items-center gap-1.5 shrink-0"
                >
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => handleStepModalContest(-1)}
                      disabled={isLoadingModalContest}
                      title="Concurso anterior"
                      aria-label="Concurso anterior"
                      className="p-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131924] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-l-md disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={modalContestInput}
                      onChange={(e) => setModalContestInput(e.target.value)}
                      placeholder="Conc."
                      aria-label="Número do concurso para grifar na grade"
                      className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 border-y border-slate-300 dark:border-slate-700 focus:outline-none focus:border-amber-500 text-center"
                    />
                    <button
                      type="button"
                      onClick={() => handleStepModalContest(1)}
                      disabled={isLoadingModalContest}
                      title="Próximo concurso"
                      aria-label="Próximo concurso"
                      className="p-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131924] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-r-md disabled:opacity-40"
                    >
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={isLoadingModalContest}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Search className="h-3 w-3" aria-hidden="true" />
                    Buscar
                  </button>
                </form>
              </div>

              {modalContestError && (
                <p className="text-xs font-medium text-[#B45309] dark:text-amber-400">
                  {modalContestError}
                </p>
              )}

              {/* 00 to 99 Grid */}
              <div
                aria-label="Grade 00 a 99 do jogo salvo"
                className="grid grid-cols-10 gap-[3px] sm:gap-1.5 p-1.5 sm:p-2 bg-slate-200/80 dark:bg-slate-800/80 rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                  const inGame = modalGameSet.has(n);
                  const inContest =
                    highlightContestInModal && (modalContestSet?.has(n) ?? false);

                  let cellClass =
                    'bg-white dark:bg-[#131924] text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800';
                  if (inGame && inContest) {
                    cellClass =
                      'bg-[#15803D] text-white border-amber-400 ring-2 ring-inset ring-amber-300 shadow-xs';
                  } else if (inGame) {
                    cellClass =
                      'bg-[#15803D] text-white border-[#166534] shadow-2xs';
                  } else if (inContest) {
                    cellClass =
                      'bg-amber-100 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-500 underline decoration-amber-600 dark:decoration-amber-300 decoration-2';
                  }

                  return (
                    <div
                      key={n}
                      title={
                        inGame && inContest
                          ? `${formatNum(n)} — No seu jogo e sorteada no concurso`
                          : inGame
                            ? `${formatNum(n)} — Marcada no seu jogo`
                            : inContest
                              ? `${formatNum(n)} — Sorteada no concurso`
                              : formatNum(n)
                      }
                      className={`aspect-square min-h-[28px] sm:min-h-[38px] rounded-[4px] border font-mono tabular-nums font-bold text-[11px] sm:text-sm flex items-center justify-center relative select-none ${cellClass}`}
                    >
                      <span>{formatNum(n)}</span>
                      {inContest && (
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-[2px] left-1.5 right-1.5 h-[3px] rounded-full ${
                            inGame ? 'bg-amber-300' : 'bg-amber-500 dark:bg-amber-400'
                          }`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#15803D]" />
                  Marcada no seu jogo ({gradeModalGame.nums.length})
                </span>
                {highlightContestInModal && modalContest && modalContestSet && (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#15803D] ring-2 ring-amber-400" />
                      Acertadas no concurso (
                      {gradeModalGame.nums.filter((n) => modalContestSet.has(n)).length})
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-amber-200 dark:bg-amber-500/35 border border-amber-500" />
                      Sorteadas fora do jogo (
                      {modalContest.dezenas.filter((n) => !modalGameSet.has(n)).length})
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onCopyText(
                      formatGameList(gradeModalGame.nums),
                      `${gradeModalGame.titulo} copiado.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md transition-colors"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copiar dezenas
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetGame = gradeModalGame;
                    setGradeModalGame(null);
                    onLoadInVolante(targetGame.nums, targetGame.titulo, {
                      origemLabel: 'Meus Jogos',
                      saveOrigin: targetGame.origem,
                      nota:
                        targetGame.nota ??
                        `Carregado de Meus Jogos (${ORIGIN_LABELS[targetGame.origem]})`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 rounded-md transition-colors"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  Abrir no Volante
                </button>
              </div>
              <button
                type="button"
                onClick={() => setGradeModalGame(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#141923] dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 rounded-md transition-colors"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {showImportModal && (
        <ImportBackupModal
          onImportTextGames={onImportTextGames}
          onRestoreBackup={onRestoreBackup}
          onClose={() => setShowImportModal(false)}
        />
      )}
    </div>
  );
}
