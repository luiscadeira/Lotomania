import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  ClipboardCheck,
  Copy,
  Download,
  Loader2,
  MessageCircle,
  Pencil,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { BolaoRecord, ToastKind } from '../types/lotomania';
import type { HistoricalDraw } from '../utils/analyzer';
import {
  syncClearLotofacilGamesFromCloud,
  syncDeleteLotofacilGameFromCloud,
  syncSaveLotofacilGamesToCloud,
} from '../utils/cloudSync';
import { downloadTextFile, formatCurrencyBRL } from '../utils/lotomania';
import {
  formatLotinhaGameList,
  formatLotinhaNum,
  readCachedLotofacilHistory,
} from '../utils/lotinha';
import {
  evalLotofacilSavedGameAgainstDraw,
  readStoredLotofacilSavedGames,
  writeStoredLotofacilSavedGames,
  type LotofacilGameOrigin,
  type LotofacilSavedGame,
} from '../utils/lotofacilSalvos';

type OriginFilter = 'todos' | LotofacilGameOrigin;
const PRIZE_TIER_ORDER = [15, 14, 13, 12, 11, 0] as const;

interface LotofacilSalvosTabProps {
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: ToastKind) => void;
  onAddBolao?: (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => void;
  onOpenBoloes?: () => void;
  onSavedCountChange?: (count: number) => void;
}

export function LotofacilSalvosTab({
  onCopyText,
  onNotify,
  onAddBolao,
  onOpenBoloes,
  onSavedCountChange,
}: LotofacilSalvosTabProps) {
  const isOnline = useOnlineStatus();
  const [savedGames, setSavedGames] = useState<LotofacilSavedGame[]>(() =>
    readStoredLotofacilSavedGames()
  );

  const [query, setQuery] = useState('');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('todos');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');

  // Inline contest checker state
  const cachedHistory = readCachedLotofacilHistory();
  const defaultDraw = cachedHistory?.draws[0] ?? null;

  const [showContestChecker, setShowContestChecker] = useState(false);
  const [activeContest, setActiveContest] = useState<HistoricalDraw | null>(defaultDraw);
  const [contestInput, setContestInput] = useState(
    defaultDraw ? String(defaultDraw.concurso) : ''
  );
  const [isLoadingContest, setIsLoadingContest] = useState(false);
  const [contestError, setContestError] = useState<string | null>(null);
  const [sortByHits, setSortByHits] = useState(false);
  const [onlyWinners, setOnlyWinners] = useState(false);
  const [savedSelectedPrizeTier, setSavedSelectedPrizeTier] = useState<number | null>(null);

  useEffect(() => {
    const onStorageUpdated = () => {
      setSavedGames(readStoredLotofacilSavedGames());
    };
    window.addEventListener('loterias-storage-updated', onStorageUpdated);
    return () => {
      window.removeEventListener('loterias-storage-updated', onStorageUpdated);
    };
  }, []);

  useEffect(() => {
    writeStoredLotofacilSavedGames(savedGames);
    onSavedCountChange?.(savedGames.length);
  }, [savedGames, onSavedCountChange]);

  const handleLoadContest = async (specificConcurso?: number, forceRefresh = false) => {
    setContestError(null);
    if (specificConcurso !== undefined && !forceRefresh) {
      const found = cachedHistory?.draws.find((d) => d.concurso === specificConcurso);
      if (found) {
        setActiveContest(found);
        setContestInput(String(specificConcurso));
        return;
      }
    }

    if (!isOnline) {
      const msg = 'Você está offline. Usando concursos em cache local da Lotofácil.';
      setContestError(msg);
      onNotify(msg, 'warning');
      return;
    }

    setIsLoadingContest(true);
    try {
      const url =
        specificConcurso !== undefined
          ? `/api/lotofacil/resultado?concurso=${encodeURIComponent(String(specificConcurso))}`
          : '/api/lotofacil/resultado?refresh=1';
      const res = await fetch(url);
      const data = (await res.json()) as {
        concurso?: number;
        data?: string;
        dezenas?: number[];
        error?: string;
      };
      if (!res.ok || !data.concurso || !Array.isArray(data.dezenas)) {
        throw new Error(data.error ?? 'Concurso da Lotofácil não encontrado.');
      }
      const draw: HistoricalDraw = {
        concurso: data.concurso,
        data: data.data ?? '',
        dezenas: [...data.dezenas].sort((a, b) => a - b),
      };
      setActiveContest(draw);
      setContestInput(String(draw.concurso));
      onNotify(`Concurso ${draw.concurso} carregado para conferência.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao buscar concurso.';
      setContestError(msg);
      onNotify(msg, 'warning');
    } finally {
      setIsLoadingContest(false);
    }
  };

  const handleDelete = (id: string) => {
    setSavedGames((prev) => prev.filter((g) => g.id !== id));
    syncDeleteLotofacilGameFromCloud(id);
    onNotify('Jogo removido dos salvos.', 'info');
  };

  const handleClearAll = () => {
    const ids = savedGames.map((g) => g.id);
    setSavedGames([]);
    setConfirmClearAll(false);
    syncClearLotofacilGamesFromCloud(ids);
    onNotify('Todos os jogos salvos da Lotofácil foram removidos.', 'info');
  };

  const handleStartEdit = (g: LotofacilSavedGame) => {
    setEditingId(g.id);
    setEditTitle(g.titulo);
    setEditNote(g.nota ?? '');
  };

  const handleSaveEdit = (id: string) => {
    let updatedItem: LotofacilSavedGame | null = null;
    setSavedGames((prev) =>
      prev.map((g) => {
        if (g.id !== id) return g;
        updatedItem = {
          ...g,
          titulo: editTitle.trim() || g.titulo,
          nota: editNote.trim() ? editNote.trim() : undefined,
        };
        return updatedItem;
      })
    );
    if (updatedItem) {
      syncSaveLotofacilGamesToCloud([updatedItem]);
    }
    setEditingId(null);
    onNotify('Jogo atualizado.', 'success');
  };

  // Evaluation rows against activeContest
  const evaluatedRows = useMemo(() => {
    if (!activeContest) {
      return savedGames.map((g) => ({
        game: g,
        hits: 0,
        matched: [] as number[],
        prize: 0,
        hasPrize: false,
      }));
    }
    return savedGames.map((g) => {
      const ev = evalLotofacilSavedGameAgainstDraw(g, activeContest);
      return {
        game: g,
        ...ev,
      };
    });
  }, [activeContest, savedGames]);

  // Filtered rows
  const filteredRows = useMemo(() => {
    let rows = evaluatedRows;

    if (query.trim()) {
      const q = query.trim().toLowerCase();
      rows = rows.filter(
        ({ game }) =>
          game.titulo.toLowerCase().includes(q) ||
          (game.nota && game.nota.toLowerCase().includes(q)) ||
          game.nums.some((n) => formatLotinhaNum(n).includes(q))
      );
    }

    if (originFilter !== 'todos') {
      rows = rows.filter(({ game }) => (game.origin ?? 'lotinha') === originFilter);
    }

    if (showContestChecker && onlyWinners) {
      rows = rows.filter(({ hasPrize }) => hasPrize);
    }

    if (showContestChecker && savedSelectedPrizeTier !== null) {
      rows = rows.filter(({ hits, hasPrize }) => {
        if (savedSelectedPrizeTier === 0) return !hasPrize;
        return hits === savedSelectedPrizeTier;
      });
    }

    if (sortByHits) {
      rows = [...rows].sort((a, b) => b.hits - a.hits || b.prize - a.prize);
    }

    return rows;
  }, [evaluatedRows, originFilter, onlyWinners, query, savedSelectedPrizeTier, showContestChecker, sortByHits]);

  const summary = useMemo(() => {
    let totalInvested = 0;
    let totalPrize = 0;
    let winnersCount = 0;
    const tierCounts: Record<number, number> = { 15: 0, 14: 0, 13: 0, 12: 0, 11: 0, 0: 0 };

    for (const r of evaluatedRows) {
      totalInvested += r.game.stake;
      totalPrize += r.prize;
      if (r.hasPrize) winnersCount++;
      if (r.hasPrize && r.hits >= 11) {
        tierCounts[r.hits] = (tierCounts[r.hits] ?? 0) + 1;
      } else {
        tierCounts[0]++;
      }
    }

    return {
      totalInvested,
      totalPrize,
      netProfit: totalPrize - totalInvested,
      winnersCount,
      tierCounts,
    };
  }, [evaluatedRows]);

  const handleSendToBolao = () => {
    if (!onAddBolao || !activeContest) return;
    const avgStake =
      evaluatedRows.length > 0
        ? summary.totalInvested / evaluatedRows.length
        : 1;
    const label = `Lotofácil · Conc. ${activeContest.concurso}`;

    onAddBolao({
      modalidade: 'lotofacil',
      titulo: label,
      concurso: String(activeContest.concurso),
      data: activeContest.data || new Date().toLocaleDateString('pt-BR'),
      jogosCount: evaluatedRows.length,
      incluirEspelho: false,
      valorAposta: Math.round(avgStake * 100) / 100,
      premioRecebido: Math.round(summary.totalPrize * 100) / 100,
      participantes: [],
      nota: `Lotofácil Meus Jogos (${evaluatedRows.length} jogos · ${summary.winnersCount} premiado(s))`,
    });
    onNotify('Resultado lançado em Bolões e saldo.', 'success');
    onOpenBoloes?.();
  };

  const handleExportTxt = () => {
    if (savedGames.length === 0) return;
    const lines = savedGames.map(
      (g, idx) =>
        `${idx + 1}. ${g.titulo} (${formatCurrencyBRL(g.stake)}): ${formatLotinhaGameList(g.nums)}`
    );
    downloadTextFile(
      `lotofacil-meus-jogos-${new Date().toISOString().slice(0, 10)}.txt`,
      lines.join('\n')
    );
    onNotify('Jogos exportados em .txt.', 'success');
  };

  const handleExportCsv = () => {
    if (savedGames.length === 0) return;
    const header = 'ID;Titulo;DezenasQtd;ValorBilhete;Dezenas';
    const body = savedGames.map(
      (g) =>
        `"${g.id}";"${g.titulo}";${g.nums.length};"${formatCurrencyBRL(g.stake)}";"${formatLotinhaGameList(g.nums)}"`
    );
    downloadTextFile(
      `lotofacil-meus-jogos-${new Date().toISOString().slice(0, 10)}.csv`,
      [header, ...body].join('\n')
    );
    onNotify('Jogos exportados em .csv.', 'success');
  };

  const handleCopyAll = () => {
    if (savedGames.length === 0) return;
    const txt = savedGames
      .map((g) => `${g.titulo}: ${formatLotinhaGameList(g.nums)}`)
      .join('\n');
    onCopyText(txt, `${savedGames.length} jogo(s) da Lotofácil`);
  };

  const handleShareWhatsApp = () => {
    if (savedGames.length === 0) return;
    const txt = savedGames
      .map((g) => `*${g.titulo}* (${formatCurrencyBRL(g.stake)}): ${formatLotinhaGameList(g.nums)}`)
      .join('\n');
    onCopyText(txt, 'Texto formatado para WhatsApp');
  };

  return (
    <div className="space-y-6">
      {/* TOP HEADER & CONTROLS BAR */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#141923] dark:text-white">
              Meus Jogos · Lotofácil &amp; Lotinha ({savedGames.length})
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Gerencie seus jogos salvos da Lotofácil (15 a 23 dezenas), confira contra concursos oficiais e lance o saldo nos bolões.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowContestChecker((v) => !v);
                if (!activeContest && defaultDraw) {
                  setActiveContest(defaultDraw);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                showContestChecker
                  ? 'bg-[#7E22CE] text-white shadow-sm'
                  : 'text-[#7E22CE] dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/70 hover:bg-purple-100 dark:hover:bg-purple-900/50'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showContestChecker ? 'Ocultar Conferidor' : 'Conferir Jogos Salvos'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyAll}
              disabled={savedGames.length === 0}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copiar</span>
            </button>

            <button
              type="button"
              onClick={handleShareWhatsApp}
              disabled={savedGames.length === 0}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={handleExportTxt}
              disabled={savedGames.length === 0}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>.txt</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={savedGames.length === 0}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>.csv</span>
            </button>
          </div>
        </div>

        {/* SEARCH & FILTERS BAR */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquisar por título, nota ou dezenas..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-[#141923] dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'manual', label: 'Oficiais' },
                  { id: 'desdobramento', label: 'Desdobramentos' },
                  { id: 'lotinha', label: 'Lotinha' },
                  { id: 'surpresinha', label: 'Surpresinha' },
                ] as const
              ).map((tab) => {
                const active = originFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOriginFilter(tab.id)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#131924] text-[#7E22CE] dark:text-purple-400 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {savedGames.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg whitespace-nowrap"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Limpar tudo</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* CONTEST CHECKER PANEL (IF OPEN) */}
      {showContestChecker && (
        <section className="bg-white dark:bg-[#131924] border border-[#7E22CE]/40 dark:border-purple-800/70 rounded-xl p-4 sm:p-5 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#141923] dark:text-white">
                Conferência de Jogos Salvos · Lotofácil
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Jogos premiados ficam destacados em verde com o valor apurado; não premiados em cinza.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={contestInput}
                onChange={(e) => setContestInput(e.target.value)}
                placeholder="Nº concurso"
                className="w-32 px-3 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-[#141923] dark:text-white"
              />
              <button
                type="button"
                disabled={isLoadingContest || !contestInput.trim()}
                onClick={() =>
                  void handleLoadContest(Number.parseInt(contestInput.trim(), 10))
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] disabled:opacity-45 rounded-lg whitespace-nowrap"
              >
                {isLoadingContest ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Buscar</span>
              </button>
              <button
                type="button"
                disabled={isLoadingContest}
                onClick={() => void handleLoadContest(undefined, true)}
                className="px-3 py-1.5 text-xs font-semibold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/70 rounded-lg whitespace-nowrap"
              >
                Último
              </button>
            </div>
          </div>

          {contestError && (
            <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg px-3 py-2">
              {contestError}
            </div>
          )}

          {activeContest && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-bold text-[#141923] dark:text-white tabular-nums">
                    Concurso {activeContest.concurso}
                    {activeContest.data ? ` (${activeContest.data})` : ''}
                  </div>
                  <div className="flex flex-wrap gap-1 font-mono text-xs tabular-nums">
                    {activeContest.dezenas.map((n) => (
                      <span
                        key={n}
                        className="px-2 py-0.5 rounded bg-[#7E22CE] text-white font-bold"
                      >
                        {formatLotinhaNum(n)}
                      </span>
                    ))}
                  </div>
                </div>

                {onAddBolao && (
                  <button
                    type="button"
                    onClick={handleSendToBolao}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
                  >
                    <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Lançar prêmio em Bolões e saldo</span>
                  </button>
                )}
              </div>

              {/* KPI SUMMARY BAR */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl tabular-nums text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Jogos conferidos</span>
                  <strong className="text-sm text-[#141923] dark:text-white">
                    {savedGames.length} ({summary.winnersCount} premiado{summary.winnersCount === 1 ? '' : 's'})
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Investimento total</span>
                  <strong className="text-sm text-[#141923] dark:text-white">
                    {formatCurrencyBRL(summary.totalInvested)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Prêmio total apurado</span>
                  <strong className="text-sm text-[#15803D] dark:text-emerald-400">
                    {formatCurrencyBRL(summary.totalPrize)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Saldo líquido</span>
                  <strong
                    className={`text-sm ${
                      summary.netProfit >= 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {summary.netProfit >= 0 ? '+' : ''}
                    {formatCurrencyBRL(summary.netProfit)}
                  </strong>
                </div>
              </div>

              {/* TIER BREAKDOWN CHIPS */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOnlyWinners(false);
                    setSavedSelectedPrizeTier(null);
                  }}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                    !onlyWinners && savedSelectedPrizeTier === null
                      ? 'bg-[#7E22CE] text-white border-[#7E22CE]'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Todos ({savedGames.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOnlyWinners(true);
                    setSavedSelectedPrizeTier(null);
                  }}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                    onlyWinners
                      ? 'bg-[#15803D] text-white border-[#15803D]'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Premiados ({summary.winnersCount})
                </button>
                {PRIZE_TIER_ORDER.filter((t) => t >= 11).map((tier) => {
                  const count = summary.tierCounts[tier] ?? 0;
                  const active = savedSelectedPrizeTier === tier;
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => {
                        setSavedSelectedPrizeTier(active ? null : tier);
                        setOnlyWinners(false);
                      }}
                      className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-lg border transition-colors tabular-nums ${
                        active
                          ? 'bg-[#15803D] text-white border-[#15803D]'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {tier} acertos: {count}
                    </button>
                  );
                })}

                <div className="ml-auto flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sortByHits}
                      onChange={(e) => setSortByHits(e.target.checked)}
                      className="rounded accent-[#7E22CE]"
                    />
                    <span>Ordenar por acertos</span>
                  </label>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* SAVED GAMES CARDS GRID */}
      {filteredRows.length === 0 ? (
        <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
          <Bookmark className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
          <div className="text-sm font-bold text-[#141923] dark:text-white">
            Nenhum jogo salvo encontrado
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            Gere jogos na aba da Lotinha e clique em Salvar para acompanhá-los aqui.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredRows.map(({ game, hits, prize, hasPrize }) => {
            const isEditing = editingId === game.id;
            const drawSet = activeContest ? new Set(activeContest.dezenas) : null;

            return (
              <div
                key={game.id}
                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                  showContestChecker && activeContest
                    ? hasPrize
                      ? 'bg-[#F0FDF4] dark:bg-emerald-950/35 border-[#86EFAC] dark:border-emerald-700/80'
                      : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                    : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-700'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {isEditing ? (
                    <div className="flex-1 space-y-2">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-2.5 py-1 text-xs font-bold border rounded bg-white dark:bg-slate-800 text-[#141923] dark:text-white"
                        placeholder="Título do jogo"
                      />
                      <input
                        type="text"
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                        className="w-full px-2.5 py-1 text-xs border rounded bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                        placeholder="Anotação opcional"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 rounded"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(game.id)}
                          className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#7E22CE] rounded"
                        >
                          Salvar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#141923] dark:text-white truncate">
                        {game.titulo}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        <span className="font-semibold text-[#7E22CE] dark:text-purple-400">
                          {game.origin === 'manual'
                            ? 'Oficial Caixa'
                            : game.origin === 'desdobramento'
                              ? 'Desdobramento'
                              : game.origin === 'surpresinha'
                                ? 'Surpresinha'
                                : 'Lotinha'}
                        </span>
                        {' · '}
                        {game.nums.length} dezenas · Aposta {formatCurrencyBRL(game.stake)}
                        {game.nota ? ` · ${game.nota}` : ''}
                        {' · '}
                        {new Date(game.createdAt).toLocaleDateString('pt-BR')}
                      </div>
                    </div>
                  )}

                  {showContestChecker && activeContest && (
                    <div
                      className={`text-right text-xs font-bold tabular-nums ${
                        hasPrize ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <div>{hits} acerto(s)</div>
                      {hasPrize && <div>{formatCurrencyBRL(prize)}</div>}
                    </div>
                  )}
                </div>

                {/* GAME NUMBERS CHIPS */}
                <div className="flex flex-wrap gap-1 font-mono text-xs tabular-nums">
                  {game.nums.map((n) => {
                    const hit = drawSet ? drawSet.has(n) : false;
                    return (
                      <span
                        key={n}
                        className={`px-1.5 py-0.5 rounded border font-bold ${
                          hit
                            ? 'bg-[#7E22CE] border-[#6B21A8] text-white'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-[#141923] dark:text-slate-200'
                        }`}
                      >
                        {formatLotinhaNum(n)}
                      </span>
                    );
                  })}
                </div>

                {/* CARD FOOTER ACTIONS */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 text-xs">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(formatLotinhaGameList(game.nums), game.titulo)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-md"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>Copiar</span>
                    </button>
                    {!isEditing && (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(game)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-700 rounded-md"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        <span>Editar</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDelete(game.id)}
                    className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>Excluir</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CONFIRM CLEAR ALL MODAL */}
      {confirmClearAll && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-sm bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xl">
            <h4 className="text-base font-bold text-[#141923] dark:text-white">
              Limpar todos os jogos salvos?
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Esta ação apagará permanentemente todos os {savedGames.length} jogos salvos da Lotofácil neste navegador.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors"
              >
                Sim, apagar tudo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
