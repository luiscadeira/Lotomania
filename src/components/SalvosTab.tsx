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
import { getAlternativaPrize } from '../utils/alternativaSimulator';
import { BolaoWalletSection } from './BolaoWalletSection';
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

function isAlternativaGame(game: SavedGame): boolean {
  return (
    /\balternativa\b/i.test(game.titulo) ||
    /\balternativa\b/i.test(game.nota ?? '')
  );
}

function isAlternativaGrade(game: SavedGame): boolean {
  if (!isAlternativaGame(game)) return false;
  return (
    /\bgrade\b/i.test(game.titulo) ||
    /\bgrade\b/i.test(game.nota ?? '') ||
    game.nums.length > 90
  );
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
}: SalvosTabProps) {
  const isOnline = useOnlineStatus();
  const [subTab, setSubTab] = useState<SalvosSubTab>('jogos');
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

  useEffect(() => {
    const handleAfterPrint = () => setPrintAlternativaOnly(false);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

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
    let min = DRAW_SIZE + 1;
    let sum = 0;

    for (const g of filteredGames) {
      const matched = g.nums.filter((n) => activeContestSet.has(n));
      hitsById.set(g.id, matched);
      const count = matched.length;
      if (isGameWinner(g, count)) {
        premiados += 1;
      }
      if (count > max) max = count;
      if (count < min) min = count;
      sum += count;
    }

    return {
      hitsById,
      total: filteredGames.length,
      premiados,
      max,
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
    for (const g of filteredGames) {
      const hits = contestSummary.hitsById.get(g.id)?.length ?? 0;
      if (isGameWinner(g, hits)) {
        counts.set(hits, (counts.get(hits) ?? 0) + 1);
      }
    }
    return PRIZE_TIER_ORDER.map((hits) => ({
      hits,
      count: counts.get(hits) ?? 0,
      label: hits === 0 ? '0 acertos' : `${hits} acertos`,
    })).filter((item) => item.count > 0);
  }, [contestSummary, filteredGames]);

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
    const ring = isInspected ? 'ring-2 ring-[#141923] z-10' : '';
    if (freq === 0) {
      return `bg-slate-50 text-slate-400 border-slate-200 hover:border-slate-400 ${ring}`;
    }
    if (maxFreq <= 1) {
      return `bg-[#FFF4EB] text-[#7C2D00] border-[#FDBA74] hover:border-[#EA6A00] ${ring}`;
    }
    const ratio = freq / maxFreq;
    if (ratio <= 0.34) {
      return `bg-[#FFF4EB] text-[#7C2D00] border-[#FED7AA] hover:border-[#EA6A00] ${ring}`;
    }
    if (ratio <= 0.67) {
      return `bg-[#FDBA74] text-[#431407] border-[#FB923C] hover:border-[#C95800] ${ring}`;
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
      className="no-print bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3"
    >
      {/* Row 1: Sub-tabs + Backup/Import */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Seção de Meus Jogos"
          className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80 max-w-full overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'jogos'}
            onClick={() => setSubTab('jogos')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              subTab === 'jogos'
                ? 'bg-[#141923] text-white shadow-2xs'
                : 'text-slate-600 hover:text-[#141923]'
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
                ? 'bg-[#141923] text-white shadow-2xs'
                : 'text-slate-600 hover:text-[#141923]'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            Bolões e saldo ({boloes.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] bg-slate-50 border border-slate-200 hover:border-[#EA6A00] hover:bg-white rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Importar / Restaurar
          </button>
          <button
            type="button"
            onClick={onExportBackup}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
            Backup (.json)
          </button>
        </div>
      </div>

      {/* Row 2: Cloud sync compact strip */}
      <div
        className={`pt-3 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
          cloudUser ? 'border-[#DCFCE7]' : 'border-slate-100'
        }`}
      >
        <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
          {cloudUser ? (
            <Cloud className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          ) : (
            <CloudOff className="h-4 w-4 text-[#EA6A00] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          )}
          <div className="min-w-0 text-xs">
            {cloudUser ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-[#141923]">
                  Sincronizado em todos os dispositivos
                </span>
                <span className="text-slate-500 truncate">
                  ({cloudUser.email ?? cloudUser.displayName ?? 'Google'} · cache offline ativo)
                </span>
                {isCloudSyncing && (
                  <span className="inline-flex items-center gap-1 text-[#15803D] font-medium">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Atualizando…
                  </span>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-[#141923]">
                  Sincronizar online, app e desktop
                </span>
                <span className="text-slate-500">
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#15803D] bg-[#F0FDF4] border border-[#86EFAC] hover:bg-[#DCFCE7] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:text-[#141923] hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
          <section className="bg-white border border-slate-200 rounded-xl p-10 sm:p-14 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#EA6A00] mx-auto" aria-hidden="true" />
            <h1 className="text-base font-bold text-[#141923] mt-3">
              Carregando jogos sincronizados…
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Buscando apostas salvas na sua conta Google ({cloudUser.email ?? 'nuvem'}).
            </p>
          </section>
        ) : (
          <section className="bg-white border border-slate-200 rounded-xl p-10 sm:p-14 text-center">
            <h1 className="text-lg font-bold text-[#141923]">
              {cloudUser
                ? 'Nenhum jogo salvo na sua conta ainda'
                : 'Nenhum jogo salvo neste dispositivo'}
            </h1>
            <p className="text-sm text-slate-500 mt-1.5 max-w-md mx-auto">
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
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-[#141923] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Importar jogos / backup
              </button>
              <button
                type="button"
                onClick={() => onGoToTab('fechamento')}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-[#141923] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
          className="no-print bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2
                id="cobertura-heading"
                className="text-sm sm:text-base font-bold text-[#141923] inline-flex items-center gap-1.5"
              >
                <BarChart2 className="h-4 w-4 text-[#EA6A00]" aria-hidden="true" />
                Resumo e cobertura
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {filteredGames.length} {filteredGames.length === 1 ? 'jogo' : 'jogos'} · Custo estimado:{' '}
                <strong className="font-mono text-[#141923]">
                  {formatCurrencyBRL(totalCost)}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowCoverage((v) => !v)}
              aria-expanded={showCoverage}
              className="px-2.5 py-1 text-xs font-semibold text-[#141923] bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {showCoverage ? 'Ocultar mapa 00–99' : 'Ver mapa 00–99'}
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200 pt-2">
            <div className="py-1.5 pr-3 border-b lg:border-b-0 border-r border-slate-200">
              <div className="text-[11px] text-slate-500">Cobertura total</div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923]">
                {coverage.coveredCount}
                <span className="text-xs font-normal text-slate-400"> / 100</span>
              </div>
            </div>
            <div className="py-1.5 pl-3 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200">
              <div className="text-[11px] text-slate-500">Dezenas de fora</div>
              <div
                className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold ${
                  coverage.uncoveredNumbers.length === 0 ? 'text-[#15803D]' : 'text-[#B04A00]'
                }`}
              >
                {coverage.uncoveredNumbers.length}
              </div>
            </div>
            <div className="py-1.5 pr-3 lg:px-4 border-r border-slate-200">
              <div className="text-[11px] text-slate-500">Mais repetida</div>
              <div className="mt-0.5 font-mono tabular-nums text-sm sm:text-base font-bold text-[#141923] truncate">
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
              <div className="text-[11px] text-slate-500">Sobreposição média</div>
              <div className="mt-0.5 font-mono tabular-nums text-sm sm:text-base font-bold text-[#141923]">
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
            <div className="pt-3 border-t border-slate-200 space-y-4">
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
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-slate-50 border border-slate-300" />
                      0× (fora)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#FFF4EB] border border-[#FED7AA]" />
                      Baixa
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#FDBA74] border border-[#FB923C]" />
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
                  <div className="pb-3 border-b border-slate-200">
                    <div className="font-semibold text-[#141923]">
                      {inspectedNum !== null
                        ? `Dezena ${formatNum(inspectedNum)} · ${
                            coverage.frequencies[inspectedNum]
                          } de ${filteredGames.length} jogo(s)`
                        : 'Toque ou passe o mouse em uma dezena'}
                    </div>
                    {inspectedNum !== null ? (
                      inspectedGames.length > 0 ? (
                        <p className="text-slate-600 mt-1 leading-relaxed">
                          Presente em:{' '}
                          {inspectedGames.map((g) => g.titulo).join(', ')}.
                        </p>
                      ) : (
                        <p className="text-[#B45309] mt-1">
                          Esta dezena não aparece em nenhum dos jogos exibidos.
                        </p>
                      )
                    ) : (
                      <p className="text-slate-500 mt-1">
                        Veja em quais apostas salvas cada número está presente.
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#141923]">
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
                          className="text-[#B04A00] font-medium hover:underline whitespace-nowrap shrink-0"
                        >
                          Copiar lista
                        </button>
                      )}
                    </div>
                    {coverage.uncoveredNumbers.length === 0 ? (
                      <p className="text-[#15803D] font-medium mt-1">
                        Cobertura total! Todas as 100 dezenas (00 a 99) aparecem ao menos uma vez.
                      </p>
                    ) : (
                      <>
                        <p className="mt-1.5 font-mono tabular-nums text-slate-600 leading-relaxed break-words">
                          {formatGameList(coverage.uncoveredNumbers)}
                        </p>
                        <button
                          type="button"
                          onClick={handleUseUncoveredInVolante}
                          className="mt-2.5 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#141923] bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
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
        className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4"
      >
        {/* Header: Title + Primary Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-200">
          <div>
            <h1
              id="salvos-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923]"
            >
              Meus jogos salvos
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
              {savedGames.length}{' '}
              {savedGames.length === 1 ? 'aposta salva' : 'apostas salvas'} ·{' '}
              {cloudUser ? 'sincronizado na nuvem + offline' : 'salvo neste dispositivo · offline'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={handleToggleContestChecker}
              aria-pressed={showContestChecker}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                showContestChecker
                  ? 'bg-[#15803D] border-[#166534] text-white'
                  : 'bg-[#F0FDF4] border-[#86EFAC] text-[#15803D] hover:bg-[#DCFCE7]'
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] bg-slate-100 hover:bg-slate-200 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
        <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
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
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copiar todos
            </button>
            <button
              type="button"
              onClick={handleCopySystem}
              disabled={filteredGames.length === 0}
              title="Gerar e copiar jogos no formato de leitura do sistema (apenas números, sem títulos ou textos)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#B04A00] bg-[#FFF4EB] hover:bg-[#FFEDD5] border border-[#FDBA74] disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
              Jogo Sistema
            </button>
            <button
              type="button"
              onClick={handleExportTxt}
              disabled={filteredGames.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              .txt
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredGames.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              .csv
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Imprimir
            </button>
          </div>

          {confirmClearAll ? (
            <div className="inline-flex items-center gap-1.5">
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
                className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-[#141923] whitespace-nowrap shrink-0"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Limpar tudo
            </button>
          )}
        </div>

        {/* Inline Contest Checker Strip */}
        {showContestChecker && (
          <div className="pb-4 border-b border-slate-200 space-y-3.5">
            <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
              <form
                onSubmit={handleContestSubmit}
                className="flex flex-wrap items-center gap-1.5"
              >
                <label
                  htmlFor="salvos-concurso-input"
                  className="text-xs font-semibold text-[#141923] mr-0.5"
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
                    className="p-1.5 text-slate-600 hover:text-[#141923] bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-l-md border border-slate-200 transition-colors"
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
                    className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-center bg-white border-y border-slate-200 text-[#141923] placeholder:text-slate-400 focus:outline-none focus:border-[#15803D]"
                  />
                  <button
                    type="button"
                    onClick={() => handleStepContest(1)}
                    disabled={isLoadingContest}
                    title="Próximo concurso"
                    aria-label="Próximo concurso"
                    className="p-1.5 text-slate-600 hover:text-[#141923] bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-r-md border border-slate-200 transition-colors"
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
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#15803D] bg-[#F0FDF4] border border-[#86EFAC] hover:bg-[#DCFCE7] rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
                    >
                      Último ({latestDraw.concurso})
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => void loadContest(undefined, true)}
                  disabled={isLoadingContest}
                  title="Buscar o resultado oficial mais recente"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${isLoadingContest ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  Atualizar
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                {activeContest && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSortByHits((v) => !v)}
                      aria-pressed={sortByHits}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        sortByHits
                          ? 'bg-[#141923] border-[#141923] text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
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
                            : 'bg-[#F0FDF4] border-[#86EFAC] text-[#15803D] hover:bg-[#DCFCE7]'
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
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-500 hover:text-[#141923] whitespace-nowrap shrink-0"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Fechar
                </button>
              </div>
            </div>

            {contestError && (
              <p className="text-xs text-[#B45309] font-medium no-print">
                {contestError}
              </p>
            )}

            {isLoadingContest && !activeContest && (
              <p className="text-xs text-slate-500 inline-flex items-center gap-1.5 no-print">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#15803D]" aria-hidden="true" />
                Buscando resultado oficial da Lotomania…
              </p>
            )}

            {activeContest && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-[#15803D] tabular-nums">
                      {activeContest.label}
                    </span>
                    {activeContest.data && (
                      <span className="text-slate-500 tabular-nums">
                        {' '}
                        · {activeContest.data}
                      </span>
                    )}
                    <p className="mt-1 font-mono tabular-nums text-[12px] sm:text-[13px] font-semibold text-[#141923] tracking-tight break-words">
                      {activeContest.dezenas.map(formatNum).join(' ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 no-print">
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(
                          activeContest.dezenas.map(formatNum).join(' '),
                          `Dezenas do ${activeContest.label} copiadas.`
                        )
                      }
                      className="text-xs font-medium text-slate-600 hover:text-[#141923] underline underline-offset-2 whitespace-nowrap"
                    >
                      Copiar sorteio
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDrawInConferidor(activeContest)}
                      className="text-xs font-semibold text-[#B04A00] hover:underline whitespace-nowrap"
                    >
                      Abrir no Conferidor
                    </button>
                  </div>
                </div>

                {contestSummary && (
                  <div className="space-y-3 pt-2.5 border-t border-slate-200">
                    <div className="grid grid-cols-2 lg:grid-cols-4">
                      <div className="py-1.5 pr-4 border-b lg:border-b-0 border-r border-slate-200">
                        <div className="text-[11px] text-slate-500">Jogos conferidos</div>
                        <div className="font-mono tabular-nums text-lg font-bold text-[#141923]">
                          {contestSummary.total}
                        </div>
                      </div>
                      <div className="py-1.5 pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200">
                        <div className="text-[11px] text-slate-500">Premiados (15–20 ou 0)</div>
                        <div
                          className={`font-mono tabular-nums text-lg font-bold ${
                            contestSummary.premiados > 0
                              ? 'text-[#15803D]'
                              : 'text-[#141923]'
                          }`}
                        >
                          {contestSummary.premiados}
                        </div>
                      </div>
                      <div className="py-1.5 pr-4 lg:px-4 border-r border-slate-200">
                        <div className="text-[11px] text-slate-500">Melhor acerto</div>
                        <div
                          className={`font-mono tabular-nums text-lg font-bold ${
                            getFaixaPremio(contestSummary.max).premiado
                              ? 'text-[#15803D]'
                              : 'text-[#141923]'
                          }`}
                        >
                          {contestSummary.max}
                          <span className="text-xs font-normal text-slate-400"> / 20</span>
                        </div>
                      </div>
                      <div className="py-1.5 pl-4">
                        <div className="text-[11px] text-slate-500">Média de acertos</div>
                        <div className="font-mono tabular-nums text-lg font-bold text-[#141923]">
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
                        className="rounded-xl border border-[#86EFAC] bg-[#F0FDF4]/65 p-3 sm:p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#14532D]">
                            <Trophy className="h-3.5 w-3.5 text-[#15803D] shrink-0" aria-hidden="true" />
                            Premiação por faixa ({contestSummary.premiados}{' '}
                            {contestSummary.premiados === 1 ? 'jogo premiado' : 'jogos premiados'})
                          </span>
                          {savedSelectedPrizeTier !== null && (
                            <button
                              type="button"
                              onClick={() => setSavedSelectedPrizeTier(null)}
                              className="text-xs font-semibold text-[#15803D] hover:underline"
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
                                    : 'bg-white border-[#86EFAC] text-[#141923] hover:border-[#15803D]'
                                }`}
                              >
                                <div
                                  className={`text-[10px] font-bold uppercase tracking-wide ${
                                    isActiveTier ? 'text-emerald-100' : 'text-[#15803D]'
                                  }`}
                                >
                                  {tier.label}
                                </div>
                                <div className="mt-0.5 font-mono tabular-nums text-lg font-bold leading-none">
                                  {tier.count}
                                </div>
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
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome, nota ou dezena (ex: 07)"
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-[#141923] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#EA6A00]"
            />
          </div>

          <div
            role="tablist"
            aria-label="Filtrar por tipo de aposta"
            className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80 overflow-x-auto max-w-full w-full sm:w-auto justify-between sm:justify-start"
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
                        : 'bg-white text-[#141923] font-semibold shadow-2xs'
                      : key === 'alternativa'
                        ? 'text-[#0F766E] hover:text-[#115E59]'
                        : 'text-slate-600 hover:text-[#141923]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {displayedGames.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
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
                const altPrize =
                  isAlt && !isGradePool && hitCount !== null && game.nums.length >= BET_SIZE && game.nums.length <= 90
                    ? getAlternativaPrize(game.nums.length, hitCount)
                    : 0;
                const isAltWin = altPrize > 0;
                const isStdWin =
                  !isAlt && hitTier !== null && game.nums.length === BET_SIZE && hitTier.premiado;

                const isNumericSearch = /^\d{1,2}$/.test(query.trim());
                const searchedNumber = isNumericSearch ? parseInt(query.trim(), 10) : null;

                const matrixHighlights = activeContestSet
                  ? activeContestSet
                  : searchedNumber !== null
                    ? new Set([searchedNumber])
                    : inspectedNum !== null && game.nums.includes(inspectedNum)
                      ? new Set([inspectedNum])
                      : undefined;

                return (
                  <article
                    key={game.id}
                    className={`rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-3 print-break-inside-avoid ${
                      isAlt
                        ? 'border border-[#5EEAD4] border-l-4 border-l-[#0F766E] bg-white shadow-2xs'
                        : 'border border-slate-200 bg-white'
                    }`}
                  >
                    <div className="space-y-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            placeholder="Nome do jogo"
                            className={`w-full px-2.5 py-1.5 text-sm font-semibold border border-slate-300 rounded-md focus:outline-none ${
                              isAlt ? 'focus:border-[#0F766E]' : 'focus:border-[#EA6A00]'
                            }`}
                          />
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              placeholder="Nota opcional (ex: Concurso 2710)"
                              className={`flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded-md focus:outline-none ${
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
                              className="p-1 text-slate-500 hover:text-slate-800"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              {isAlt && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded bg-[#CCFBF1] text-[#115E59] border border-[#99F6E4] shrink-0">
                                  {isGradePool ? 'Grade' : 'Alternativa'}
                                </span>
                              )}
                              <h3
                                className={`text-sm font-bold leading-snug break-words min-w-0 ${
                                  isAlt
                                    ? 'text-[#115E59]'
                                    : game.origem === 'espelho'
                                      ? 'text-[#1D4ED8]'
                                      : 'text-[#141923]'
                                }`}
                              >
                                {game.titulo}
                              </h3>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-xs font-bold whitespace-nowrap">
                              <span className={isAlt ? 'text-[#0F766E]' : 'text-[#15803D]'}>
                                {game.nums.length} nº
                              </span>
                              {hitCount !== null && hitTier && (
                                <span
                                  className={
                                    isStdWin || isAltWin || (isGradePool && hitCount === DRAW_SIZE)
                                      ? 'text-[#15803D]'
                                      : 'text-[#141923]'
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

                          <p className="text-xs text-slate-500 tabular-nums">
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
                            <p className="text-xs text-slate-600 leading-snug">{game.nota}</p>
                          )}
                        </div>
                      )}

                      <NumberMatrix
                        nums={game.nums}
                        variant={
                          isAlt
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
                        isAlt ? 'border-[#CCFBF1]' : 'border-slate-100'
                      }`}
                    >
                      {matchedNums !== null && activeContest && (
                        <p className="text-[11px] leading-relaxed tabular-nums">
                          {matchedNums.length === 0 ? (
                            <span
                              className={`font-semibold ${
                                !isAlt && game.nums.length === BET_SIZE
                                  ? 'text-[#15803D]'
                                  : 'text-slate-500'
                              }`}
                            >
                              {!isAlt && game.nums.length === BET_SIZE
                                ? `0 dezenas acertadas no ${activeContest.label} — faixa premiada (0 pontos).`
                                : `0 dezenas acertadas no ${activeContest.label}.`}
                            </span>
                          ) : (
                            <>
                              <span className="font-semibold text-[#15803D]">
                                Acertadas ({matchedNums.length}):
                              </span>{' '}
                              <span className="font-mono text-slate-700">
                                {matchedNums.map(formatNum).join(' ')}
                              </span>
                            </>
                          )}
                        </p>
                      )}

                      {searchedNumber !== null && (
                        <p
                          className={`text-[11px] font-medium ${
                            isAlt ? 'text-[#0F766E]' : 'text-[#15803D]'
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
                        <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              openGuideForFiltered(
                                filteredGames.findIndex((item) => item.id === game.id)
                              )
                            }
                            title="Modo preencher volante (linha por linha)"
                            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-semibold text-[#141923] bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            Preencher
                          </button>
                          {isAlt && onSendToAlternativa && game.nums.length >= BET_SIZE ? (
                            <button
                              type="button"
                              onClick={() => onSendToAlternativa(game.nums)}
                              title="Abrir estas dezenas na grade da página Alternativa"
                              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-semibold text-[#0F766E] bg-[#F0FDFA] hover:bg-[#CCFBF1] border border-[#99F6E4] rounded-md transition-colors whitespace-nowrap shrink-0"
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
                              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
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
                            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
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
                            className="p-1.5 text-slate-500 hover:text-[#141923] hover:bg-slate-100 rounded-md transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteGame(game.id)}
                            title="Excluir jogo salvo"
                            aria-label={`Excluir ${game.titulo}`}
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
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
                          <h2 className="text-xs sm:text-sm font-bold text-[#141923] uppercase tracking-wide">
                            Lotomania tradicional ({displayedStandardGames.length})
                          </h2>
                          <span className="text-xs text-slate-500 font-mono tabular-nums">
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
                      className="rounded-xl border-2 border-[#99F6E4] bg-[#F0FDFA]/70 p-3.5 sm:p-5 space-y-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#99F6E4]/80">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="inline-flex items-center justify-center h-7 w-7 rounded-lg bg-[#0F766E] text-white shrink-0">
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <h2
                              id="salvos-alternativa-heading"
                              className="text-sm sm:text-base font-bold text-[#115E59] leading-tight"
                            >
                              Loterias Alternativa ({displayedAlternativaGames.length})
                            </h2>
                            <p className="text-[11px] sm:text-xs text-[#0F766E] tabular-nums">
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
                          className="no-print inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#115E59] bg-white hover:bg-[#CCFBF1] border border-[#5EEAD4] rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          Ir para Alternativa
                        </button>
                      </div>

                      <div className="no-print flex flex-wrap items-center gap-1.5 pb-2.5 border-b border-[#99F6E4]/60">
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
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#115E59] bg-white hover:bg-[#CCFBF1] border border-[#99F6E4] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Copiar todos
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyAltSystem}
                          title="Gerar e copiar jogos da Alternativa no formato de leitura do sistema (apenas números, sem títulos ou textos)"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] bg-[#CCFBF1] hover:bg-[#99F6E4] border border-[#5EEAD4] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                          Jogo Sistema
                        </button>
                        <button
                          type="button"
                          onClick={handleExportAltTxt}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#115E59] bg-white hover:bg-[#CCFBF1] border border-[#99F6E4] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          .txt
                        </button>
                        <button
                          type="button"
                          onClick={handleExportAltCsv}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#115E59] bg-white hover:bg-[#CCFBF1] border border-[#99F6E4] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          .csv
                        </button>
                        <button
                          type="button"
                          onClick={handlePrintAlternativaOnly}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#115E59] bg-white hover:bg-[#CCFBF1] border border-[#99F6E4] rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                          Imprimir
                        </button>
                      </div>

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
