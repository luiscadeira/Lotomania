import { useMemo, useState } from 'react';
import {
  BarChart3,
  BookmarkPlus,
  Check,
  CheckCircle2,
  CloudDownload,
  Copy,
  Dices,
  Grid3x3,
  History,
  Loader2,
  Search,
  Trash2,
  Trophy,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type {
  BolaoRecord,
  CheckedGame,
  DrawRecord,
  FechamentoResult,
  SavedGame,
} from '../types/lotomania';
import {
  getAlternativaPrize,
  isAlternativaSavedGame,
  isAlternativaSavedGrade,
} from '../utils/alternativaSimulator';
import {
  BET_SIZE,
  DRAW_SIZE,
  TOTAL_NUMBERS,
  calcularBacktest,
  formatCurrencyBRL,
  formatGameList,
  formatNum,
  getEspelho,
  getFaixaPremio,
  parseNumeros,
  simularSorteio20,
} from '../utils/lotomania';
import { HistoricalSimulatorSection } from './HistoricalSimulatorSection';
import { NumberMatrix } from './NumberMatrix';

type FilterScope = 'todos' | 'volante' | 'fechamento' | 'salvos' | 'premiados';

const PRIZE_TIER_ORDER = [20, 19, 18, 17, 16, 15, 0] as const;

function parseBRLInput(raw: string): number {
  const clean = raw.replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number.parseFloat(clean);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

interface ConferidorTabProps {
  volanteSelected: Set<number>;
  fechamento: FechamentoResult | null;
  savedGames: SavedGame[];
  drawHistory: DrawRecord[];
  betPrice: number;
  drawInput: string;
  checkedDraw: number[] | null;
  activeDrawMeta: DrawRecord | null;
  onChangeDrawInput: (value: string) => void;
  onSetCheckedDraw: (nums: number[] | null, meta?: DrawRecord | null) => void;
  onSaveDrawToHistory: (record: Omit<DrawRecord, 'id' | 'savedAt'>) => DrawRecord;
  onDeleteDrawFromHistory: (id: string) => void;
  onClearDrawHistory: () => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
  onGoToTab: (tab: 'volante' | 'fechamento') => void;
  onAddBolao: (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => void;
  onOpenBoloes: () => void;
}

export function ConferidorTab({
  volanteSelected,
  fechamento,
  savedGames,
  drawHistory,
  betPrice,
  drawInput,
  checkedDraw,
  activeDrawMeta,
  onChangeDrawInput,
  onSetCheckedDraw,
  onSaveDrawToHistory,
  onDeleteDrawFromHistory,
  onClearDrawHistory,
  onCopyText,
  onNotify,
  onGoToTab,
  onAddBolao,
  onOpenBoloes,
}: ConferidorTabProps) {
  const isOnline = useOnlineStatus();
  const [showPicker, setShowPicker] = useState(false);
  const [scope, setScope] = useState<FilterScope>('todos');
  const [selectedPrizeTier, setSelectedPrizeTier] = useState<number | null>(null);
  const [concursoQuery, setConcursoQuery] = useState('');
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [showSaveForm, setShowSaveForm] = useState(false);
  const [manualConcurso, setManualConcurso] = useState('');
  const [manualDate, setManualDate] = useState('');
  const [showBacktest, setShowBacktest] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [showBolaoForm, setShowBolaoForm] = useState(false);
  const [stdPrizeDraft, setStdPrizeDraft] = useState('0,00');
  const [launchedBolaoKeys, setLaunchedBolaoKeys] = useState<Record<string, boolean>>({});

  const parsedDraw = useMemo(() => parseNumeros(drawInput), [drawInput]);
  const parsedDrawSet = useMemo(() => new Set(parsedDraw), [parsedDraw]);

  const allCandidateGames = useMemo(() => {
    const list: {
      id: string;
      titulo: string;
      categoria: 'volante' | 'fechamento' | 'salvos';
      categoriaLabel: string;
      nums: number[];
      isAlternativa?: boolean;
      isGrade?: boolean;
    }[] = [];

    if (volanteSelected.size > 0) {
      const principal = Array.from(volanteSelected).sort((a, b) => a - b);
      list.push({
        id: 'active-principal',
        titulo:
          volanteSelected.size === BET_SIZE
            ? 'Volante atual — Jogo Principal'
            : `Volante atual (${volanteSelected.size} ${volanteSelected.size === 1 ? 'dezena' : 'dezenas'})`,
        categoria: 'volante',
        categoriaLabel: 'Volante ativo',
        nums: principal,
      });
      if (volanteSelected.size === BET_SIZE) {
        const espelho = getEspelho(volanteSelected);
        list.push({
          id: 'active-espelho',
          titulo: 'Volante atual — Aposta-Espelho',
          categoria: 'volante',
          categoriaLabel: 'Volante ativo',
          nums: espelho,
        });
      }
    }

    if (fechamento) {
      fechamento.jogos.forEach((j) => {
        list.push({
          id: `active-${j.id}`,
          titulo: `Fechamento — ${j.titulo}`,
          categoria: 'fechamento',
          categoriaLabel: 'Fechamento ativo',
          nums: j.nums,
        });
      });
    }

    savedGames.forEach((sg) => {
      const isAlt = isAlternativaSavedGame(sg);
      const isGrade = isAlt && isAlternativaSavedGrade(sg);
      list.push({
        id: `saved-${sg.id}`,
        titulo: sg.titulo,
        categoria: 'salvos',
        categoriaLabel: isAlt ? (isGrade ? 'Grade Alternativa' : 'Alternativa') : 'Meus Jogos',
        nums: sg.nums,
        isAlternativa: isAlt,
        isGrade,
      });
    });

    return list;
  }, [volanteSelected, fechamento, savedGames]);

  const checkedSet = useMemo(
    () => (checkedDraw ? new Set(checkedDraw) : null),
    [checkedDraw]
  );

  interface ExtendedCheckedGame extends CheckedGame {
    isAlternativa?: boolean;
    isGrade?: boolean;
    altPrize?: number;
  }

  const results = useMemo<ExtendedCheckedGame[]>(() => {
    if (!checkedSet) return [];
    return allCandidateGames.map((g) => {
      const acertos = g.nums.filter((n) => checkedSet.has(n)).length;
      if (g.isAlternativa) {
        if (g.isGrade) {
          return {
            ...g,
            acertos,
            altPrize: 0,
            tier: {
              premiado: false,
              label: `Grade · ${acertos} de 20 sorteados`,
              curto: `${acertos} pts`,
            },
          };
        }
        const altPrize =
          g.nums.length >= BET_SIZE && g.nums.length <= 90
            ? getAlternativaPrize(g.nums.length, acertos)
            : 0;
        return {
          ...g,
          acertos,
          altPrize,
          tier: {
            premiado: altPrize > 0,
            label:
              altPrize > 0
                ? `Alternativa · ${formatCurrencyBRL(altPrize)}`
                : acertos === 0
                  ? '0 acertos'
                  : `${acertos} de 20 sorteados`,
            curto: altPrize > 0 ? formatCurrencyBRL(altPrize) : `${acertos} pts`,
          },
        };
      }
      const baseTier = getFaixaPremio(acertos);
      const tier =
        g.nums.length === BET_SIZE
          ? baseTier
          : {
              ...baseTier,
              premiado: false,
              label:
                acertos === 0
                  ? '0 acertos'
                  : `${acertos} de 20 sorteados`,
            };
      return {
        ...g,
        acertos,
        tier,
      };
    });
  }, [allCandidateGames, checkedSet]);

  const filteredResults = useMemo(() => {
    if (scope === 'todos') return results;
    if (scope === 'premiados') {
      return results.filter(
        (r) =>
          r.tier.premiado &&
          (selectedPrizeTier === null || r.acertos === selectedPrizeTier)
      );
    }
    return results.filter((r) => r.categoria === scope);
  }, [results, scope, selectedPrizeTier]);

  const awardedTierCards = useMemo(() => {
    if (results.length === 0) return [];
    const counts = new Map<number, number>();
    for (const r of results) {
      if (!r.tier.premiado) continue;
      counts.set(r.acertos, (counts.get(r.acertos) ?? 0) + 1);
    }
    return PRIZE_TIER_ORDER.map((hits) => ({
      hits,
      count: counts.get(hits) ?? 0,
      label: hits === 0 ? '0 acertos' : `${hits} acertos`,
      sublabel:
        hits === 20
          ? 'Prêmio máximo'
          : hits === 0
            ? 'Zero acertos'
            : `${hits} pts`,
    })).filter((item) => item.count > 0);
  }, [results]);

  const summary = useMemo(() => {
    if (results.length === 0) return null;
    const premiados = results.filter((r) => r.tier.premiado).length;
    const counts = results.map((r) => r.acertos);
    return {
      total: results.length,
      premiados,
      max: Math.max(...counts),
      min: Math.min(...counts),
    };
  }, [results]);

  const checkedFinancials = useMemo(() => {
    if (!checkedDraw || results.length === 0) return null;
    let stdBetCount = 0;
    let stdWinnerCount = 0;
    let altBetCount = 0;
    let altWinnerCount = 0;
    let altPrizeTotal = 0;

    for (const r of results) {
      if (r.isAlternativa) {
        if (r.isGrade) continue;
        altBetCount += 1;
        if ((r.altPrize ?? 0) > 0) {
          altWinnerCount += 1;
          altPrizeTotal += r.altPrize ?? 0;
        }
      } else {
        stdBetCount += 1;
        if (r.tier.premiado) {
          stdWinnerCount += 1;
        }
      }
    }

    const totalPlayableCount = stdBetCount + altBetCount;
    const totalCost = stdBetCount * betPrice + altBetCount * 1.0;

    return {
      stdBetCount,
      stdWinnerCount,
      altBetCount,
      altWinnerCount,
      altPrizeTotal,
      totalPlayableCount,
      totalCost,
    };
  }, [checkedDraw, results, betPrice]);

  const activeBolaoKey = checkedDraw && checkedFinancials
    ? `${activeDrawMeta?.id ?? checkedDraw.join(',')}:${checkedFinancials.stdBetCount}:${checkedFinancials.altBetCount}:${checkedFinancials.altPrizeTotal}`
    : '';

  function commitCheckedToBolao(stdPrizeValue: number) {
    if (!checkedDraw || !checkedFinancials || checkedFinancials.totalPlayableCount === 0) {
      return;
    }
    const contestNum =
      activeDrawMeta?.concurso !== null && activeDrawMeta?.concurso !== undefined
        ? String(activeDrawMeta.concurso)
        : '';
    const contestLabel = activeDrawMeta?.label || 'Sorteio conferido';
    const dateStr = activeDrawMeta?.data || new Date().toLocaleDateString('pt-BR');

    if (checkedFinancials.stdBetCount > 0) {
      onAddBolao({
        modalidade: 'lotomania',
        titulo:
          checkedFinancials.altBetCount > 0
            ? `Lotomania · ${contestLabel}`
            : `Conferência · ${contestLabel}`,
        concurso: contestNum,
        data: dateStr,
        jogosCount: checkedFinancials.stdBetCount,
        incluirEspelho: false,
        valorAposta: betPrice,
        premioRecebido: Math.max(0, stdPrizeValue),
        participantes: [],
        nota:
          checkedFinancials.stdWinnerCount > 0
            ? `${checkedFinancials.stdWinnerCount} jogo(s) premiado(s) no Conferidor`
            : `Conferência de ${checkedFinancials.stdBetCount} aposta(s) no Conferidor`,
      });
    }

    if (checkedFinancials.altBetCount > 0) {
      onAddBolao({
        modalidade: 'lotomania',
        titulo: `Alternativa · ${contestLabel}`,
        concurso: contestNum,
        data: dateStr,
        jogosCount: checkedFinancials.altBetCount,
        incluirEspelho: false,
        valorAposta: 1.0,
        premioRecebido: checkedFinancials.altPrizeTotal,
        participantes: [],
        nota: `${checkedFinancials.altWinnerCount} premiado(s) · ${checkedFinancials.altBetCount} aposta(s) Alternativa`,
      });
    }

    if (activeBolaoKey) {
      setLaunchedBolaoKeys((prev) => ({ ...prev, [activeBolaoKey]: true }));
    }
    setShowBolaoForm(false);
    setStdPrizeDraft('0,00');
  }

  function handleQuickSendToBolao() {
    if (!checkedFinancials || checkedFinancials.totalPlayableCount === 0) return;
    if (checkedFinancials.stdWinnerCount > 0) {
      setShowBolaoForm((v) => !v);
      return;
    }
    commitCheckedToBolao(0);
  }

  const candidateCountById = useMemo(
    () => new Map(allCandidateGames.map((g) => [g.id, g.nums.length])),
    [allCandidateGames]
  );

  const backtestRows = useMemo(() => {
    if (!showBacktest || drawHistory.length === 0 || allCandidateGames.length === 0) {
      return [];
    }
    return calcularBacktest(allCandidateGames, drawHistory);
  }, [showBacktest, drawHistory, allCandidateGames]);

  async function fetchOfficialDraw(specificConcurso?: string) {
    if (!isOnline) {
      setFetchError('Sem conexão com a internet. Cole as 20 dezenas manualmente ou use o histórico salvo.');
      onNotify('Você está offline. Use o histórico salvo ou digite as dezenas.', 'warning');
      return;
    }

    const trimmed = specificConcurso?.trim() ?? '';
    if (trimmed && !/^\d{1,5}$/.test(trimmed)) {
      setFetchError('Informe apenas os números do concurso (ex.: 2710).');
      return;
    }

    setIsFetching(true);
    setFetchError(null);

    try {
      const url = trimmed
        ? `/api/lotomania/resultado?concurso=${encodeURIComponent(trimmed)}`
        : `/api/lotomania/resultado?refresh=1&_t=${Date.now()}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || !data || !Array.isArray(data.dezenas) || data.dezenas.length !== DRAW_SIZE) {
        const msg =
          (data && typeof data.error === 'string' && data.error) ||
          'Não foi possível obter o resultado oficial agora. Tente colar as 20 dezenas manualmente.';
        setFetchError(msg);
        onNotify(msg, 'warning');
        return;
      }

      const dezenas: number[] = data.dezenas
        .map((n: unknown) => Number(n))
        .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 99)
        .sort((a: number, b: number) => a - b);

      if (dezenas.length !== DRAW_SIZE) {
        setFetchError('Resposta incompleta da API oficial.');
        return;
      }

      const saved = onSaveDrawToHistory({
        concurso: typeof data.concurso === 'number' ? data.concurso : null,
        label:
          typeof data.concurso === 'number'
            ? `Concurso ${data.concurso}`
            : 'Resultado oficial',
        data: typeof data.data === 'string' ? data.data : '',
        dezenas,
        acumulado: Boolean(data.acumulado),
        valorEstimadoProximo:
          typeof data.valorEstimadoProximo === 'number' ? data.valorEstimadoProximo : null,
        proximoConcurso:
          typeof data.proximoConcurso === 'number' ? data.proximoConcurso : null,
        origem: 'oficial',
        fonte: typeof data.fonte === 'string' ? data.fonte : undefined,
      });

      onChangeDrawInput(formatGameList(dezenas));
      if (allCandidateGames.length > 0) {
        onSetCheckedDraw(dezenas, saved);
        setScope('todos');
        setSelectedPrizeTier(null);
        onNotify(
          `${saved.label}${saved.data ? ` (${saved.data})` : ''} carregado e conferido.`,
          'success'
        );
      } else {
        onSetCheckedDraw(null, saved);
        onNotify(`${saved.label} salvo no histórico.`, 'success');
      }
      setConcursoQuery('');
    } catch {
      const msg =
        'Falha de conexão ao buscar o resultado oficial. Você pode digitar ou colar as 20 dezenas normalmente.';
      setFetchError(msg);
      onNotify(msg, 'warning');
    } finally {
      setIsFetching(false);
    }
  }

  function handleCheck() {
    if (parsedDraw.length !== DRAW_SIZE) {
      onNotify(
        `Informe exatamente 20 números sorteados (você informou ${parsedDraw.length}).`,
        'warning'
      );
      return;
    }
    if (allCandidateGames.length === 0) {
      onNotify('Gere um jogo no Volante ou no Fechamento antes de conferir.', 'warning');
      return;
    }
    onSetCheckedDraw(parsedDraw, null);
    setScope('todos');
    setSelectedPrizeTier(null);
    onNotify(`${allCandidateGames.length} jogo(s) conferido(s).`, 'success');
  }

  function handleSimulate() {
    const draw = simularSorteio20();
    onChangeDrawInput(formatGameList(draw));
    setFetchError(null);
    if (allCandidateGames.length === 0) {
      onSetCheckedDraw(null, null);
      onNotify('Sorteio simulado. Gere um jogo primeiro para conferir.', 'info');
      return;
    }
    onSetCheckedDraw(draw, null);
    onNotify('Sorteio aleatório simulado e jogos conferidos.', 'info');
  }

  function handleSaveManualDraw() {
    if (parsedDraw.length !== DRAW_SIZE) {
      onNotify('Informe exatamente 20 dezenas para salvar no histórico.', 'warning');
      return;
    }
    const cleanNum = manualConcurso.trim();
    const concursoNum =
      /^\d{1,5}$/.test(cleanNum) ? Number.parseInt(cleanNum, 10) : null;
    const label = concursoNum
      ? `Concurso ${concursoNum}`
      : cleanNum || `Sorteio ${new Date().toLocaleDateString('pt-BR')}`;

    const saved = onSaveDrawToHistory({
      concurso: concursoNum,
      label,
      data: manualDate.trim() || new Date().toLocaleDateString('pt-BR'),
      dezenas: parsedDraw,
      origem: 'manual',
    });

    if (allCandidateGames.length > 0) {
      onSetCheckedDraw(parsedDraw, saved);
    }
    setManualConcurso('');
    setManualDate('');
    setShowSaveForm(false);
    onNotify(`"${saved.label}" salvo no histórico.`, 'success');
  }

  function handleLoadFromHistory(record: DrawRecord) {
    onChangeDrawInput(formatGameList(record.dezenas));
    setFetchError(null);
    if (allCandidateGames.length > 0) {
      onSetCheckedDraw(record.dezenas, record);
      setScope('todos');
      onNotify(`${record.label} carregado e conferido.`, 'info');
    } else {
      onSetCheckedDraw(null, record);
      onNotify(`${record.label} preenchido no campo.`, 'info');
    }
  }

  function handleClear() {
    onChangeDrawInput('');
    onSetCheckedDraw(null, null);
    setFetchError(null);
  }

  function handleTogglePicker(n: number) {
    const next = new Set(parsedDraw);
    if (next.has(n)) {
      next.delete(n);
    } else {
      if (next.size >= DRAW_SIZE) {
        onNotify('Um sorteio da Lotomania possui exatamente 20 números.', 'warning');
        return;
      }
      next.add(n);
    }
    const sorted = Array.from(next).sort((a, b) => a - b);
    onChangeDrawInput(formatGameList(sorted));
    if (sorted.length === DRAW_SIZE && allCandidateGames.length > 0) {
      onSetCheckedDraw(sorted, null);
    } else if (checkedDraw) {
      onSetCheckedDraw(null, null);
    }
  }

  const filterButtons: { id: FilterScope; label: string; count: number }[] = [
    { id: 'todos', label: 'Todos', count: results.length },
    {
      id: 'premiados',
      label: 'Premiados',
      count: results.filter((r) => r.tier.premiado).length,
    },
    {
      id: 'volante',
      label: 'Volante',
      count: results.filter((r) => r.categoria === 'volante').length,
    },
    {
      id: 'fechamento',
      label: 'Fechamento',
      count: results.filter((r) => r.categoria === 'fechamento').length,
    },
    {
      id: 'salvos',
      label: 'Salvos',
      count: results.filter((r) => r.categoria === 'salvos').length,
    },
  ];

  const isExact20 = parsedDraw.length === DRAW_SIZE;

  return (
    <div className="space-y-6">
      {/* OFFICIAL FETCH + DRAW INPUT PANEL */}
      <section
        aria-labelledby="conferidor-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1
              id="conferidor-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Conferidor e resultados oficiais
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
              Busque o último concurso oficial da Lotomania, cole os 20 números ou teste seus jogos contra o histórico salvo.
            </p>
          </div>
          <div className="font-mono tabular-nums text-sm shrink-0">
            <span
              className={`text-lg font-bold ${
                isExact20
                  ? 'text-[#15803D] dark:text-emerald-400'
                  : parsedDraw.length > DRAW_SIZE
                    ? 'text-red-700 dark:text-rose-300'
                    : 'text-[#B04A00] dark:text-orange-300'
              }`}
            >
              {parsedDraw.length}
            </span>
            <span className="text-slate-400"> / {DRAW_SIZE} sorteados</span>
          </div>
        </div>

        {/* Official lookup bar */}
        <div className="py-3.5 border-b border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center gap-2">
          <button
            type="button"
            disabled={isFetching || !isOnline}
            onClick={() => fetchOfficialDraw()}
            className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white dark:text-[#141923] bg-[#141923] dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isFetching ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Buscar último oficial
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (concursoQuery.trim()) fetchOfficialDraw(concursoQuery);
            }}
            className="flex items-center gap-1.5 w-full sm:w-auto"
          >
            <input
              type="text"
              inputMode="numeric"
              maxLength={5}
              value={concursoQuery}
              onChange={(e) => setConcursoQuery(e.target.value.replace(/\D/g, ''))}
              placeholder="Nº concurso"
              aria-label="Número do concurso para buscar"
              className="flex-1 sm:w-28 px-2.5 py-2 text-xs sm:text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
            />
            <button
              type="submit"
              disabled={isFetching || !isOnline || !concursoQuery.trim()}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Buscar
            </button>
          </form>

          {!isOnline && (
            <span className="inline-flex items-center gap-1 text-xs text-[#92400E] dark:text-amber-300 sm:ml-auto">
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              Offline — conferência manual e histórico ativos
            </span>
          )}
        </div>

        {fetchError && (
          <p role="alert" className="mt-2.5 text-xs font-medium text-[#B45309] dark:text-amber-400">
            {fetchError}
          </p>
        )}

        <div className="mt-4">
          <label
            htmlFor="input-sorteio"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
          >
            Dezenas do concurso (00 a 99)
          </label>
          <textarea
            id="input-sorteio"
            rows={2}
            value={drawInput}
            onChange={(e) => onChangeDrawInput(e.target.value)}
            placeholder="Ex: 02 05 11 14 19 22 27 31 35 40 44 51 56 60 63 71 78 84 90 98"
            className="w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:ring-1 focus:ring-[#EA6A00] resize-y"
          />
          {parsedDraw.length > DRAW_SIZE && (
            <p className="mt-1 text-xs font-medium text-red-700 dark:text-rose-300">
              Você informou {parsedDraw.length} números. Remova {parsedDraw.length - DRAW_SIZE} para ficar com 20.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 mt-4 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0">
          <button
            type="button"
            onClick={handleCheck}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00]"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Conferir jogos ({allCandidateGames.length})
          </button>

          <button
            type="button"
            onClick={handleSimulate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Dices className="h-3.5 w-3.5" aria-hidden="true" />
            Simular sorteio
          </button>

          <button
            type="button"
            onClick={() => setShowPicker((v) => !v)}
            aria-expanded={showPicker}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              showPicker
                ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#15803D]/60 text-[#15803D] dark:text-emerald-400'
                : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80'
            }`}
          >
            <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
            {showPicker ? 'Ocultar grade' : 'Marcar na grade'}
          </button>

          {isExact20 && (
            <button
              type="button"
              onClick={() => setShowSaveForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Salvar no histórico
            </button>
          )}

          {(drawInput.trim().length > 0 || checkedDraw) && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 hover:bg-red-50 dark:hover:bg-rose-950/45 rounded-lg transition-colors whitespace-nowrap shrink-0 sm:ml-auto"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Limpar
            </button>
          )}
        </div>

        {/* Inline save-to-history mini form */}
        {showSaveForm && isExact20 && (
          <div className="mt-4 pt-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-2.5">
            <div>
              <label
                htmlFor="manual-conc"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Nº ou rótulo do concurso
              </label>
              <input
                id="manual-conc"
                type="text"
                value={manualConcurso}
                onChange={(e) => setManualConcurso(e.target.value)}
                placeholder="Ex: 2710"
                className="w-36 px-2.5 py-1.5 text-sm bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-md focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
              />
            </div>
            <div>
              <label
                htmlFor="manual-date"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Data (opcional)
              </label>
              <input
                id="manual-date"
                type="text"
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                placeholder="Ex: 06/12/2026"
                className="w-36 px-2.5 py-1.5 text-sm bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-md focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
              />
            </div>
            <button
              type="button"
              onClick={handleSaveManualDraw}
              className="px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md whitespace-nowrap shrink-0"
            >
              Confirmar
            </button>
            <button
              type="button"
              onClick={() => setShowSaveForm(false)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white"
            >
              Cancelar
            </button>
          </div>
        )}

        {showPicker && (
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-[#141923] dark:text-slate-100">
                Toque nos 20 números sorteados
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {parsedDraw.length}/20 selecionados
              </span>
            </div>
            <div className="grid grid-cols-10 gap-1 max-w-xl">
              {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                const active = parsedDrawSet.has(n);
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleTogglePicker(n)}
                    className={`aspect-square min-h-[28px] sm:min-h-[36px] rounded-[4px] border font-mono tabular-nums text-[11px] sm:text-xs font-bold transition-colors ${
                      active
                        ? 'bg-[#15803D] text-white border-[#166534]'
                        : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#15803D]'
                    }`}
                  >
                    {formatNum(n)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ACTIVE CHECK RESULTS */}
      {allCandidateGames.length === 0 ? (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <h2 className="text-base font-bold text-[#141923] dark:text-slate-100">
            Nenhum jogo disponível para conferir
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Marque dezenas no Volante, gere um Fechamento ou salve jogos em Meus Jogos para conferir os resultados aqui.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => onGoToTab('volante')}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg whitespace-nowrap shrink-0"
            >
              Ir para o Volante
            </button>
            <button
              type="button"
              onClick={() => onGoToTab('fechamento')}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
            >
              Abrir Fechamento
            </button>
          </div>
        </section>
      ) : checkedDraw && checkedSet && summary ? (
        <section
          aria-labelledby="resultado-conferencia-heading"
          className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-6"
        >
          <div>
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 mb-2.5">
              <div>
                <h2
                  id="resultado-conferencia-heading"
                  className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100"
                >
                  {activeDrawMeta ? activeDrawMeta.label : 'Dezenas conferidas (20)'}
                </h2>
                {activeDrawMeta && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {activeDrawMeta.data && <span>{activeDrawMeta.data}</span>}
                    {activeDrawMeta.acumulado !== undefined && (
                      <>
                        {activeDrawMeta.data && <span aria-hidden="true"> · </span>}
                        <span>
                          {activeDrawMeta.acumulado ? 'Acumulado' : 'Teve ganhador'}
                        </span>
                      </>
                    )}
                    {activeDrawMeta.valorEstimadoProximo !== null &&
                      activeDrawMeta.valorEstimadoProximo !== undefined &&
                      activeDrawMeta.valorEstimadoProximo > 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>
                            Próx. estimado:{' '}
                            {formatCurrencyBRL(activeDrawMeta.valorEstimadoProximo)}
                          </span>
                        </>
                      )}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0 sm:shrink-0">
                {checkedFinancials && checkedFinancials.totalPlayableCount > 0 && (
                  launchedBolaoKeys[activeBolaoKey] ? (
                    <button
                      type="button"
                      onClick={onOpenBoloes}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Lançado · Ver saldo
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleQuickSendToBolao}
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
                    onCopyText(formatGameList(checkedDraw), 'Resultado sorteado copiado.')
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-[#141923] dark:hover:text-white rounded-md whitespace-nowrap shrink-0"
                >
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  Copiar resultado
                </button>
              </div>
            </div>

            {showBolaoForm && checkedFinancials && !launchedBolaoKeys[activeBolaoKey] && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitCheckedToBolao(parseBRLInput(stdPrizeDraft));
                }}
                className="mb-3 rounded-lg border border-[#FDBA74] bg-[#FFF8F1] dark:bg-orange-950/35 p-3 flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="font-bold text-[#141923] dark:text-slate-100">
                    Lançar resultado em Bolões e saldo
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                    Custo: <strong>{formatCurrencyBRL(checkedFinancials.totalCost)}</strong> ({checkedFinancials.totalPlayableCount} aposta{checkedFinancials.totalPlayableCount === 1 ? '' : 's'})
                    {checkedFinancials.altPrizeTotal > 0 && (
                      <> · Alternativa apurada: <strong className="text-[#15803D] dark:text-emerald-400">{formatCurrencyBRL(checkedFinancials.altPrizeTotal)}</strong></>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="block">
                    <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-200 mb-0.5">
                      Prêmio Lotomania ({checkedFinancials.stdWinnerCount} premiado{checkedFinancials.stdWinnerCount === 1 ? '' : 's'}) R$
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={stdPrizeDraft}
                      onChange={(e) => setStdPrizeDraft(e.target.value)}
                      placeholder="0,00"
                      className="w-28 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#131924] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#EA6A00]"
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
                    onClick={() => setShowBolaoForm(false)}
                    className="px-2 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white whitespace-nowrap"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            <NumberMatrix nums={checkedDraw} highlights={checkedSet} dense />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 dark:border-slate-800">
            <div className="py-3.5 pr-4 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">Jogos conferidos</div>
              <div className="mt-0.5 font-mono tabular-nums text-2xl font-bold text-[#141923] dark:text-slate-100">
                {summary.total}
              </div>
            </div>
            <div className="py-3.5 pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">Premiados (15–20 ou 0)</div>
              <div
                className={`mt-0.5 font-mono tabular-nums text-2xl font-bold ${
                  summary.premiados > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {summary.premiados}
              </div>
            </div>
            <div className="py-3.5 pr-4 lg:px-4 border-r border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">Maior acerto</div>
              <div
                className={`mt-0.5 font-mono tabular-nums text-2xl font-bold ${
                  summary.max >= 15 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {summary.max}
              </div>
            </div>
            <div className="py-3.5 pl-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Menor acerto</div>
              <div
                className={`mt-0.5 font-mono tabular-nums text-2xl font-bold ${
                  summary.min === 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {summary.min}
              </div>
            </div>
          </div>

          {awardedTierCards.length > 0 && (
            <div
              aria-label="Total de jogos premiados por faixa"
              className="rounded-xl border border-[#86EFAC] dark:border-emerald-700/70 bg-[#F0FDF4]/65 dark:bg-emerald-950/30 p-3.5 sm:p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#14532D] dark:text-emerald-200">
                  <Trophy className="h-4 w-4 text-[#15803D] dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  Premiação por faixa ({summary.premiados}{' '}
                  {summary.premiados === 1 ? 'jogo premiado' : 'jogos premiados'})
                </span>
                {selectedPrizeTier !== null && (
                  <button
                    type="button"
                    onClick={() => setSelectedPrizeTier(null)}
                    className="text-xs font-semibold text-[#15803D] dark:text-emerald-400 hover:underline"
                  >
                    Mostrar todas as faixas
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                {awardedTierCards.map((tier) => {
                  const isActiveTier =
                    scope === 'premiados' && selectedPrizeTier === tier.hits;
                  return (
                    <button
                      key={tier.hits}
                      type="button"
                      onClick={() => {
                        if (isActiveTier) {
                          setSelectedPrizeTier(null);
                        } else {
                          setScope('premiados');
                          setSelectedPrizeTier(tier.hits);
                        }
                      }}
                      aria-pressed={isActiveTier}
                      className={`text-left rounded-lg border p-2.5 sm:p-3 transition-colors ${
                        isActiveTier
                          ? 'bg-[#15803D] border-[#166534] text-white shadow-2xs'
                          : 'bg-white dark:bg-[#131924] border-[#86EFAC] dark:border-emerald-700/70 text-[#141923] dark:text-slate-100 hover:border-[#15803D]'
                      }`}
                    >
                      <div
                        className={`text-[11px] font-bold uppercase tracking-wide ${
                          isActiveTier ? 'text-emerald-100' : 'text-[#15803D] dark:text-emerald-400'
                        }`}
                      >
                        {tier.label}
                      </div>
                      <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-bold leading-none">
                        {tier.count}
                      </div>
                      <div
                        className={`mt-1 text-[11px] ${
                          isActiveTier ? 'text-emerald-50' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {tier.count === 1 ? 'jogo premiado' : 'jogos premiados'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Filtrar jogos conferidos"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 overflow-x-auto max-w-full"
            >
              {filterButtons.map((btn) => {
                const active = scope === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setScope(btn.id);
                      if (btn.id !== 'premiados') {
                        setSelectedPrizeTier(null);
                      }
                    }}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 font-semibold shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    {btn.label} ({btn.count})
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Faixas premiadas: 20, 19, 18, 17, 16, 15 ou 0 acertos.
            </span>
          </div>

          {filteredResults.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhum jogo encontrado neste filtro.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredResults.map((jogo) => (
                <article
                  key={jogo.id}
                  className={`py-4 first:pt-0 last:pb-0 ${
                    jogo.tier.premiado ? 'bg-[#F0FDF4]/60 dark:bg-emerald-950/30 -mx-4 px-4 sm:-mx-6 sm:px-6' : ''
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100 break-words">
                          {jogo.titulo}
                        </h3>
                        <span className="font-mono tabular-nums text-xs font-bold text-[#15803D] dark:text-emerald-400 whitespace-nowrap shrink-0">
                          {jogo.nums.length}{' '}
                          {jogo.nums.length === 1 ? 'dezena' : 'dezenas'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {jogo.categoriaLabel}
                        <span aria-hidden="true"> · </span>
                        <span
                          className={
                            jogo.tier.premiado ? 'text-[#15803D] dark:text-emerald-400 font-semibold' : ''
                          }
                        >
                          {jogo.tier.label}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono tabular-nums text-sm font-bold ${
                          jogo.tier.premiado ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                        }`}
                      >
                        {jogo.tier.premiado && (
                          <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        {jogo.acertos} {jogo.acertos === 1 ? 'acerto' : 'acertos'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(
                            formatGameList(jogo.nums),
                            `${jogo.titulo} copiado.`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap shrink-0"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copiar
                      </button>
                    </div>
                  </div>
                  <NumberMatrix nums={jogo.nums} highlights={checkedSet} dense />
                </article>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
          <h2 className="text-base font-bold text-[#141923] dark:text-slate-100">
            Pronto para conferir {allCandidateGames.length}{' '}
            {allCandidateGames.length === 1 ? 'jogo' : 'jogos'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Clique em &ldquo;Buscar último oficial&rdquo;, digite os 20 números acima ou simule um sorteio aleatório.
          </p>
        </section>
      )}

      {/* FULL HISTORICAL SIMULATOR (UP TO 3,007 OFFICIAL DRAWS) */}
      <HistoricalSimulatorSection
        games={allCandidateGames}
        localDrawHistory={drawHistory}
        betPrice={betPrice}
        onNotify={onNotify}
      />

      {/* DRAW HISTORY & BACKTEST PANEL */}
      <section
        aria-labelledby="historico-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="historico-heading"
              className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100 inline-flex items-center gap-2"
            >
              <History className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              Histórico de concursos salvos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {drawHistory.length}{' '}
              {drawHistory.length === 1 ? 'concurso salvo' : 'concursos salvos'} · O mais recente alimenta o indicador de repetidas no Volante.
            </p>
          </div>

          {drawHistory.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap sm:pb-0">
              {allCandidateGames.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowBacktest((v) => !v)}
                  aria-expanded={showBacktest}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    showBacktest
                      ? 'bg-[#FFF4EB] dark:bg-orange-950/35 border-[#EA6A00] text-[#B04A00] dark:text-orange-300'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-800 text-[#141923] dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                  {showBacktest
                    ? 'Ocultar simulação'
                    : `Testar no histórico (${drawHistory.length})`}
                </button>
              )}

              {confirmClearHistory ? (
                <div className="inline-flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onClearDrawHistory();
                      setConfirmClearHistory(false);
                      setShowBacktest(false);
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap shrink-0"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(false)}
                    className="px-2 py-1.5 text-xs text-slate-600 dark:text-slate-300"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearHistory(true)}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-red-700 whitespace-nowrap shrink-0"
                >
                  Limpar histórico
                </button>
              )}
            </div>
          )}
        </div>

        {/* Backtest performance table */}
        {showBacktest && backtestRows.length > 0 && (
          <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100 mb-2">
              Desempenho nos {drawHistory.length} concurso(s) salvos
            </h3>
            <div className="overflow-x-auto max-w-full">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-medium">
                    <th className="py-2 pr-4">Jogo</th>
                    <th className="py-2 px-2 text-right">Premiados</th>
                    <th className="py-2 px-2 text-right font-mono">0</th>
                    <th className="py-2 px-2 text-right font-mono">15</th>
                    <th className="py-2 px-2 text-right font-mono">16</th>
                    <th className="py-2 px-2 text-right font-mono">17</th>
                    <th className="py-2 px-2 text-right font-mono">18+</th>
                    <th className="py-2 px-2 text-right">Melhor</th>
                    <th className="py-2 pl-2 text-right">Média</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums font-mono">
                  {backtestRows.map((row) => {
                    const p18plus = row.faixas.p18 + row.faixas.p19 + row.faixas.p20;
                    return (
                      <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/80">
                        <td className="py-2.5 pr-4 font-sans font-medium text-[#141923] dark:text-slate-100 max-w-[260px]">
                          <div className="flex items-baseline gap-1.5 min-w-0">
                            <span className="truncate">{row.titulo}</span>
                            {candidateCountById.has(row.id) && (
                              <span className="font-mono text-[11px] font-bold text-[#15803D] dark:text-emerald-400 whitespace-nowrap shrink-0">
                                {candidateCountById.get(row.id)} nº
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right font-bold ${
                            row.totalPremiados > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {row.totalPremiados}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {row.faixas.zero}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {row.faixas.p15}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {row.faixas.p16}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {row.faixas.p17}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {p18plus}
                        </td>
                        <td className="py-2.5 px-2 text-right font-semibold text-[#141923] dark:text-slate-100">
                          {row.melhorAcerto}
                        </td>
                        <td className="py-2.5 pl-2 text-right text-slate-600 dark:text-slate-300">
                          {row.mediaAcertos.toFixed(1).replace('.', ',')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {drawHistory.length === 0 ? (
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-3">
            Nenhum concurso salvo ainda. Busque um resultado oficial acima ou cole 20 dezenas e clique em &ldquo;Salvar no histórico&rdquo;.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {drawHistory.map((item, idx) => (
              <div
                key={item.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-sm font-bold text-[#141923] dark:text-slate-100">
                    {item.label}
                    {idx === 0 && (
                      <span className="ml-2 text-xs font-medium text-[#15803D] dark:text-emerald-400">
                        · Referência no Volante
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.data || 'Sem data'}
                    <span aria-hidden="true"> · </span>
                    {item.origem === 'oficial' ? 'Oficial' : 'Manual'}
                    {item.fonte && (
                      <>
                        <span aria-hidden="true"> · </span>
                        {item.fonte}
                      </>
                    )}
                  </div>
                  <div className="mt-1.5 font-mono tabular-nums text-[11px] sm:text-xs text-slate-700 dark:text-slate-200 leading-relaxed break-words">
                    {formatGameList(item.dezenas)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleLoadFromHistory(item)}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap shrink-0"
                  >
                    Conferir
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteDrawFromHistory(item.id)}
                    aria-label={`Remover ${item.label}`}
                    className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-rose-950/45 rounded-md transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
