import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  BookmarkPlus,
  ClipboardCheck,
  Copy,
  Dices,
  Layers,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import type { LotofacilTabId } from '../../types/lotofacil';
import type { BolaoRecord, ToastKind } from '../../types/lotomania';
import type { HistoricalDraw } from '../../utils/analyzer';
import { syncSaveLotofacilGamesToCloud } from '../../utils/cloudSync';
import { formatCurrencyBRL } from '../../utils/lotomania';
import {
  LOTINHA_TOTAL_NUMBERS,
  formatLotinhaGameList,
  formatLotinhaNum,
  readCachedLotofacilHistory,
} from '../../utils/lotinha';
import {
  CAIXA_LOTOFACIL_PRICES,
  evalLotofacilOfficialGame,
  generateLotofacilOfficialFechamento,
  readStoredLotofacilSavedGames,
  writeStoredLotofacilSavedGames,
  type LotofacilSavedGame,
} from '../../utils/lotofacilSalvos';
import { LotinhaTab } from '../LotinhaTab';
import { LotofacilAnalisadorTab } from '../LotofacilAnalisadorTab';
import { LotofacilSalvosTab } from '../LotofacilSalvosTab';

interface LotofacilModuleProps {
  activeTab: LotofacilTabId;
  onChangeTab: (tab: LotofacilTabId) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: ToastKind) => void;
  onAddBolao?: (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => void;
  onOpenBoloes?: () => void;
  onSavedCountChange?: (count: number) => void;
}

function parseLotofacilManualDraw(raw: string): number[] | null {
  const tokens = raw.match(/\d{1,2}/g);
  if (!tokens) return null;
  const set = new Set<number>();
  for (const t of tokens) {
    const n = Number.parseInt(t, 10);
    if (n >= 1 && n <= LOTINHA_TOTAL_NUMBERS) set.add(n);
  }
  if (set.size !== 15) return null;
  return Array.from(set).sort((a, b) => a - b);
}

export function LotofacilModule({
  activeTab,
  onChangeTab,
  onCopyText,
  onNotify,
  onAddBolao,
  onOpenBoloes,
  onSavedCountChange,
}: LotofacilModuleProps) {
  const isOnline = useOnlineStatus();
  const [officialSelected, setOfficialSelected] = useState<number[]>([]);
  const [savedCount, setSavedCount] = useState(
    () => readStoredLotofacilSavedGames().length
  );

  // Fechamento econômico (15 dezenas por bilhete a partir de 16..22 escolhidas)
  const [fechamentoDesiredCount, setFechamentoDesiredCount] = useState<number>(6);
  const [fechamentoGames, setFechamentoGames] = useState<number[][]>([]);

  // Conferidor Oficial Caixa (11 a 15 acertos)
  const [cachedHistory] = useState(() => readCachedLotofacilHistory());
  const [activeDraw, setActiveDraw] = useState<HistoricalDraw | null>(
    () => cachedHistory?.draws[0] ?? null
  );
  const [contestInput, setContestInput] = useState<string>(
    () => (cachedHistory?.draws[0] ? String(cachedHistory.draws[0].concurso) : '')
  );
  const [manualDrawText, setManualDrawText] = useState<string>(
    () =>
      cachedHistory?.draws[0]
        ? cachedHistory.draws[0].dezenas.map(formatLotinhaNum).join(' ')
        : ''
  );
  const [isLoadingContest, setIsLoadingContest] = useState(false);

  useEffect(() => {
    const refresh = () => {
      const len = readStoredLotofacilSavedGames().length;
      setSavedCount(len);
      onSavedCountChange?.(len);
    };
    window.addEventListener('loterias-storage-updated', refresh);
    return () => {
      window.removeEventListener('loterias-storage-updated', refresh);
    };
  }, [onSavedCountChange]);

  const handleSendToVolanteFromAnalyzer = (
    nums: number[],
    label: string,
    autoGenerateFechamento = false
  ) => {
    const clean = Array.from(
      new Set(nums.filter((n) => n >= 1 && n <= LOTINHA_TOTAL_NUMBERS))
    )
      .sort((a, b) => a - b)
      .slice(0, 22);
    setOfficialSelected(clean);
    if (autoGenerateFechamento && clean.length >= 16) {
      const generated = generateLotofacilOfficialFechamento(clean, fechamentoDesiredCount);
      setFechamentoGames(generated);
      onNotify(
        `${clean.length} dezenas de "${label}" carregadas e desdobradas em ${generated.length} bilhete(s) de 15 dezenas.`,
        'success'
      );
    } else {
      onNotify(`${clean.length} dezena(s) de "${label}" carregadas no Volante Oficial.`, 'success');
    }
    onChangeTab('oficiais');
  };

  const handleOpenDrawInConferidor = (draw: HistoricalDraw) => {
    const sorted = [...draw.dezenas].sort((a, b) => a - b);
    setActiveDraw({ ...draw, dezenas: sorted });
    setContestInput(String(draw.concurso));
    setManualDrawText(sorted.map(formatLotinhaNum).join(' '));
    onNotify(`Concurso ${draw.concurso} carregado no Conferidor Oficial.`, 'success');
    onChangeTab('oficiais');
  };

  const officialCost = useMemo(
    () => CAIXA_LOTOFACIL_PRICES[officialSelected.length] ?? null,
    [officialSelected.length]
  );

  const handleToggleOfficial = (n: number) => {
    setOfficialSelected((prev) => {
      if (prev.includes(n)) return prev.filter((x) => x !== n);
      if (prev.length >= 22) {
        onNotify('Selecione no máximo 22 dezenas no volante/desdobramento.', 'warning');
        return prev;
      }
      return [...prev, n].sort((a, b) => a - b);
    });
  };

  const handleSurpresinha = (targetSize: number) => {
    const pool = Array.from({ length: LOTINHA_TOTAL_NUMBERS }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    setOfficialSelected(pool.slice(0, targetSize).sort((a, b) => a - b));
  };

  const handleBalanced15 = () => {
    const evens = Array.from({ length: 12 }, (_, i) => (i + 1) * 2); // 12 pares (02..24)
    const odds = Array.from({ length: 13 }, (_, i) => i * 2 + 1); // 13 ímpares (01..25)
    const shuffle = (arr: number[]) => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };
    const pick = [...shuffle(evens).slice(0, 7), ...shuffle(odds).slice(0, 8)].sort(
      (a, b) => a - b
    );
    setOfficialSelected(pick);
    onNotify('Jogo equilibrado de 15 dezenas (8 ímpares · 7 pares) gerado.', 'success');
  };

  const handleSaveOfficial = () => {
    if (officialSelected.length < 15 || officialSelected.length > 20) {
      onNotify(
        'Aposta oficial simples/múltipla da Caixa aceita entre 15 e 20 dezenas. Para 21–22 dezenas use o Fechamento Econômico abaixo.',
        'warning'
      );
      return;
    }
    const existing = readStoredLotofacilSavedGames();
    const sorted = [...officialSelected].sort((a, b) => a - b);
    const stake = officialCost ?? 3;
    const sig = `${sorted.join(',')}|${stake}`;
    if (existing.some((g) => `${g.nums.join(',')}|${g.stake}` === sig)) {
      onNotify('Este jogo oficial já está salvo em Meus Jogos.', 'info');
      return;
    }
    const created: LotofacilSavedGame = {
      id: `lf-oficial-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      titulo: `Lotofácil Caixa (${sorted.length} nº)`,
      nums: sorted,
      stake,
      origin: 'manual',
      nota: `Jogo Oficial Caixa · ${sorted.length} dezenas (${formatCurrencyBRL(stake)})`,
      createdAt: new Date().toISOString(),
    };
    const next = [created, ...existing];
    writeStoredLotofacilSavedGames(next);
    syncSaveLotofacilGamesToCloud([created]);
    setSavedCount(next.length);
    onSavedCountChange?.(next.length);
    onNotify(`"${created.titulo}" salvo em Meus Jogos.`, 'success');
  };

  const handleGenerateFechamento = () => {
    const basePool =
      officialSelected.length >= 16
        ? officialSelected
        : Array.from({ length: 18 }, (_, i) => i + 1);
    if (officialSelected.length < 16) {
      setOfficialSelected(basePool);
    }
    const generated = generateLotofacilOfficialFechamento(
      basePool,
      fechamentoDesiredCount
    );
    setFechamentoGames(generated);
    onNotify(
      `Desdobramento econômico com ${generated.length} bilhete(s) de 15 dezenas gerado (${formatCurrencyBRL(generated.length * 3)}).`,
      'success'
    );
  };

  const handleSaveAllFechamento = () => {
    if (fechamentoGames.length === 0) return;
    const existing = readStoredLotofacilSavedGames();
    const existingSigs = new Set(
      existing.map((g) => `${[...g.nums].sort((a, b) => a - b).join(',')}|${g.stake}`)
    );
    const now = new Date().toISOString();
    const toAdd: LotofacilSavedGame[] = [];

    for (let idx = 0; idx < fechamentoGames.length; idx++) {
      const nums = fechamentoGames[idx];
      const sig = `${nums.join(',')}|3`;
      if (existingSigs.has(sig)) continue;
      existingSigs.add(sig);
      toAdd.push({
        id: `lf-desd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`,
        titulo: `Desdobramento Caixa #${idx + 1} (15 nº)`,
        nums,
        stake: 3,
        origin: 'desdobramento',
        nota: `Fechamento econômico oficial Caixa (R$ 3,00)`,
        createdAt: now,
      });
    }

    if (toAdd.length === 0) {
      onNotify('Todos os bilhetes deste desdobramento já estão salvos.', 'info');
      return;
    }

    const next = [...toAdd, ...existing];
    writeStoredLotofacilSavedGames(next);
    syncSaveLotofacilGamesToCloud(toAdd);
    setSavedCount(next.length);
    onSavedCountChange?.(next.length);
    onNotify(`${toAdd.length} bilhete(s) salvo(s) em Meus Jogos.`, 'success');
  };

  const handleLoadContest = async (specific?: number) => {
    if (!isOnline && specific === undefined) {
      onNotify('Você está offline. Use o cache ou digite as 15 dezenas.', 'warning');
      return;
    }
    if (specific !== undefined) {
      const cached = cachedHistory?.draws.find((d) => d.concurso === specific);
      if (cached) {
        setActiveDraw(cached);
        setContestInput(String(cached.concurso));
        setManualDrawText(cached.dezenas.map(formatLotinhaNum).join(' '));
        onNotify(`Concurso ${cached.concurso} carregado do cache.`, 'success');
        return;
      }
    }

    setIsLoadingContest(true);
    try {
      const qs =
        typeof specific === 'number'
          ? `?concurso=${encodeURIComponent(String(specific))}`
          : '?refresh=1';
      const res = await fetch(`/api/lotofacil/resultado${qs}`);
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
      setActiveDraw(draw);
      setContestInput(String(draw.concurso));
      setManualDrawText(draw.dezenas.map(formatLotinhaNum).join(' '));
      onNotify(`Concurso ${draw.concurso} carregado no Conferidor Oficial.`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao consultar concurso.',
        'warning'
      );
    } finally {
      setIsLoadingContest(false);
    }
  };

  const handleApplyManualDraw = () => {
    const parsed = parseLotofacilManualDraw(manualDrawText);
    if (!parsed) {
      onNotify('Informe exatamente 15 dezenas distintas entre 01 e 25.', 'warning');
      return;
    }
    setActiveDraw({
      concurso: activeDraw?.concurso ?? 0,
      data: activeDraw?.data ?? 'Manual',
      dezenas: parsed,
    });
    onNotify('Resultado manual de 15 dezenas aplicado.', 'success');
  };

  const conferidorRows = useMemo(() => {
    if (!activeDraw) return [];
    if (fechamentoGames.length > 0) {
      return fechamentoGames.map((nums, idx) => ({
        id: `desd-${idx}`,
        titulo: `Bilhete Desdobrado #${idx + 1}`,
        nums,
        stake: 3,
        ...evalLotofacilOfficialGame(nums, activeDraw.dezenas),
      }));
    }
    if (officialSelected.length >= 15 && officialSelected.length <= 20) {
      const stake = CAIXA_LOTOFACIL_PRICES[officialSelected.length] ?? 3;
      return [
        {
          id: 'volante-atual',
          titulo: `Volante Atual (${officialSelected.length} nº)`,
          nums: officialSelected,
          stake,
          ...evalLotofacilOfficialGame(officialSelected, activeDraw.dezenas),
        },
      ];
    }
    return [];
  }, [activeDraw, fechamentoGames, officialSelected]);

  const conferidorSummary = useMemo(() => {
    let totalInvested = 0;
    let totalFixedPrize = 0;
    let totalEstimatedPrize = 0;
    let winnersCount = 0;
    const totals: Record<15 | 14 | 13 | 12 | 11, number> = {
      15: 0,
      14: 0,
      13: 0,
      12: 0,
      11: 0,
    };
    for (const row of conferidorRows) {
      totalInvested += row.stake;
      totalFixedPrize += row.fixedPrize;
      totalEstimatedPrize += row.estimatedTotalPrize;
      if (row.hasPrize) winnersCount++;
      for (const tier of [15, 14, 13, 12, 11] as const) {
        totals[tier] += row.tierCounts[tier];
      }
    }
    return {
      totalInvested,
      totalFixedPrize,
      totalEstimatedPrize,
      winnersCount,
      totals,
    };
  }, [conferidorRows]);

  if (activeTab === 'alternativos') {
    return (
      <LotinhaTab
        onCopyText={onCopyText}
        onNotify={onNotify}
        onAddBolao={onAddBolao}
        onOpenBoloes={onOpenBoloes}
        onSavedCountChange={onSavedCountChange}
      />
    );
  }

  if (activeTab === 'analisador') {
    return (
      <LotofacilAnalisadorTab
        onSendToVolante={handleSendToVolanteFromAnalyzer}
        onOpenDrawInConferidor={handleOpenDrawInConferidor}
        onCopyText={onCopyText}
        onNotify={onNotify}
        onSavedCountChange={onSavedCountChange}
      />
    );
  }

  if (activeTab === 'salvos') {
    return (
      <LotofacilSalvosTab
        onCopyText={onCopyText}
        onNotify={onNotify}
        onAddBolao={onAddBolao}
        onOpenBoloes={onOpenBoloes}
        onSavedCountChange={onSavedCountChange}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* HEADER CARD */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800/75 text-[#7E22CE] dark:text-purple-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#141923] dark:text-white">
                Jogos Oficiais · Lotofácil (Caixa Econômica Federal)
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Volante oficial de 15 a 20 dezenas, fechamento econômico de 15 números e conferência oficial para 11, 12, 13, 14 e 15 acertos.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onChangeTab('alternativos')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#7E22CE] dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/70 hover:bg-purple-100 dark:hover:bg-purple-900/60 rounded-lg transition-colors whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Jogos Alternativos (Lotinha)</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('analisador')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Analisador</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('salvos')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap tabular-nums"
            >
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Meus Jogos ({savedCount})</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums text-xs">
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3.5 space-y-1">
            <div className="text-slate-500 dark:text-slate-400">Universo oficial</div>
            <div className="text-base font-mono font-bold text-[#141923] dark:text-white">
              01 a 25 · Sorteio 15 nº
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Grade 5×5 oficial da Caixa
            </div>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3.5 space-y-1">
            <div className="text-slate-500 dark:text-slate-400">Aposta oficial da Caixa</div>
            <div className="text-base font-mono font-bold text-[#7E22CE] dark:text-purple-400">
              15 a 20 dezenas
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Bilhete simples R$ 3,00 · Prêmios fixos de R$ 6 a R$ 30
            </div>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3.5 space-y-1">
            <div className="text-slate-500 dark:text-slate-400">Faixas premiadas</div>
            <div className="text-base font-bold text-[#141923] dark:text-white">
              15, 14, 13, 12 e 11 acertos
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              11 acertos R$ 6 · 12 acertos R$ 12 · 13 acertos R$ 30
            </div>
          </div>
        </div>
      </section>

      {/* VOLANTE OFICIAL & FECHAMENTO ECONÔMICO */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#141923] dark:text-white">
                Volante Oficial Caixa (01 a 25)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {officialSelected.length} dezenas selecionadas
                {officialCost !== null ? ` · Aposta oficial: ${formatCurrencyBRL(officialCost)}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleBalanced15}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#7E22CE] dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/70 rounded-lg whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Equilibrado 15 nº</span>
              </button>
              <button
                type="button"
                onClick={() => handleSurpresinha(15)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg whitespace-nowrap"
              >
                <Dices className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Surpresinha 15 nº</span>
              </button>
              <button
                type="button"
                onClick={() => handleSurpresinha(18)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg whitespace-nowrap"
              >
                <span>18 nº (Fechar)</span>
              </button>
              <button
                type="button"
                disabled={officialSelected.length === 0}
                onClick={() => {
                  setOfficialSelected([]);
                  setFechamentoGames([]);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:text-rose-600 disabled:opacity-45 rounded-lg whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpar</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2 max-w-md">
            {Array.from({ length: LOTINHA_TOTAL_NUMBERS }, (_, i) => i + 1).map((n) => {
              const active = officialSelected.includes(n);
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => handleToggleOfficial(n)}
                  className={`min-h-[46px] rounded-lg border font-mono text-sm font-bold tabular-nums transition-colors ${
                    active
                      ? 'bg-[#7E22CE] border-[#6B21A8] text-white'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-[#141923] dark:text-slate-100 hover:border-[#7E22CE]'
                  }`}
                >
                  {formatLotinhaNum(n)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={officialSelected.length < 15 || officialSelected.length > 20}
              onClick={handleSaveOfficial}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Salvar aposta oficial</span>
            </button>
            <button
              type="button"
              disabled={officialSelected.length === 0}
              onClick={() =>
                onCopyText(
                  formatLotinhaGameList(officialSelected),
                  'Dezenas oficiais da Lotofácil copiadas'
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copiar dezenas</span>
            </button>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs tabular-nums">
            {Object.entries(CAIXA_LOTOFACIL_PRICES).map(([qtd, price]) => {
              const isSelected = officialSelected.length === Number(qtd);
              return (
                <div
                  key={qtd}
                  className={`border rounded-lg px-3 py-2 ${
                    isSelected
                      ? 'bg-purple-50 dark:bg-purple-950/50 border-[#7E22CE]'
                      : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/70'
                  }`}
                >
                  <div className="text-slate-500 dark:text-slate-400">{qtd} dezenas</div>
                  <div className="font-mono font-bold text-[#141923] dark:text-white">
                    {formatCurrencyBRL(price)}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* FECHAMENTO ECONÔMICO OFICIAL (BILHETES DE 15 DEZENAS) */}
        <section className="lg:col-span-5 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-2.5">
            <Layers className="h-4 w-4 text-[#7E22CE] dark:text-purple-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#141923] dark:text-white">
                Fechamento Econômico (15 nº)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Desdobre 16 a 22 dezenas escolhidas no volante em bilhetes econômicos de 15 dezenas (R$ 3,00 cada).
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Quantidade de bilhetes de 15 dezenas
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[4, 6, 8, 12, 16].map((qty) => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setFechamentoDesiredCount(qty)}
                  className={`py-2 text-xs font-mono font-bold rounded-lg border transition-colors ${
                    fechamentoDesiredCount === qty
                      ? 'bg-[#7E22CE] border-[#6B21A8] text-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {qty}×
                </button>
              ))}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              Custo estimado do desdobramento:{' '}
              <strong className="font-mono text-[#141923] dark:text-white">
                {formatCurrencyBRL(fechamentoDesiredCount * 3)}
              </strong>{' '}
              (vs. {officialSelected.length >= 16 && officialSelected.length <= 20 ? formatCurrencyBRL(CAIXA_LOTOFACIL_PRICES[officialSelected.length]) : 'aposta única'})
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleGenerateFechamento}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7E22CE] hover:bg-[#6B21A8] rounded-lg transition-colors whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Gerar desdobramento</span>
            </button>
            {fechamentoGames.length > 0 && (
              <button
                type="button"
                onClick={handleSaveAllFechamento}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Salvar todos</span>
              </button>
            )}
          </div>

          {fechamentoGames.length > 0 && (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1 pt-2 border-t border-slate-200 dark:border-slate-800">
              {fechamentoGames.map((nums, idx) => (
                <div
                  key={idx}
                  className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-[#141923] dark:text-white">
                      Bilhete #{idx + 1} · R$ 3,00
                    </div>
                    <div className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums mt-0.5 break-words">
                      {formatLotinhaGameList(nums)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(formatLotinhaGameList(nums), `Bilhete #${idx + 1}`)
                    }
                    className="p-1.5 text-slate-500 hover:text-[#7E22CE] shrink-0"
                    title="Copiar bilhete"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* CONFERIDOR OFICIAL CAIXA (11 A 15 ACERTOS) */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ClipboardCheck className="h-5 w-5 text-[#7E22CE] dark:text-purple-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#141923] dark:text-white">
                Conferidor Oficial Caixa (11 a 15 acertos)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Apura 11, 12, 13, 14 e 15 acertos no volante selecionado ou no fechamento gerado acima.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={contestInput}
              onChange={(e) => setContestInput(e.target.value)}
              placeholder="Nº concurso"
              className="w-28 px-3 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-[#141923] dark:text-white"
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
              onClick={() => void handleLoadContest(undefined)}
              className="px-3 py-1.5 text-xs font-semibold text-[#7E22CE] dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/70 rounded-lg whitespace-nowrap"
            >
              Último sorteio
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={manualDrawText}
            onChange={(e) => setManualDrawText(e.target.value)}
            placeholder="Ou cole 15 dezenas (01 a 25) para conferir..."
            className="flex-1 px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-[#141923] dark:text-white"
          />
          <button
            type="button"
            onClick={handleApplyManualDraw}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap"
          >
            Aplicar dezenas
          </button>
        </div>

        {activeDraw && (
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <div className="text-xs font-bold text-[#141923] dark:text-white tabular-nums">
                  {activeDraw.concurso > 0
                    ? `Concurso ${activeDraw.concurso}${activeDraw.data ? ` (${activeDraw.data})` : ''}`
                    : 'Resultado manual (15 dezenas)'}
                </div>
                <div className="flex flex-wrap gap-1 font-mono text-xs tabular-nums">
                  {activeDraw.dezenas.map((n) => (
                    <span
                      key={n}
                      className="px-2 py-0.5 rounded bg-[#7E22CE] text-white font-bold"
                    >
                      {formatLotinhaNum(n)}
                    </span>
                  ))}
                </div>
              </div>

              {onAddBolao && conferidorRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const avgStake =
                      conferidorRows.length > 0
                        ? conferidorSummary.totalInvested / conferidorRows.length
                        : 3;
                    onAddBolao({
                      modalidade: 'lotofacil',
                      titulo:
                        activeDraw.concurso > 0
                          ? `Lotofácil Caixa · Conc. ${activeDraw.concurso}`
                          : 'Lotofácil Caixa · Conferência',
                      concurso: activeDraw.concurso > 0 ? String(activeDraw.concurso) : 'Manual',
                      data: activeDraw.data || new Date().toLocaleDateString('pt-BR'),
                      jogosCount: conferidorRows.length,
                      incluirEspelho: false,
                      valorAposta: Math.round(avgStake * 100) / 100,
                      premioRecebido: Math.round(conferidorSummary.totalEstimatedPrize * 100) / 100,
                      participantes: [],
                      nota: `Oficial Caixa · ${conferidorRows.length} bilhete(s) · 11ac:${conferidorSummary.totals[11]} 12ac:${conferidorSummary.totals[12]} 13ac:${conferidorSummary.totals[13]}`,
                    });
                    onNotify('Resultado oficial lançado em Bolões e saldo.', 'success');
                    onOpenBoloes?.();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg whitespace-nowrap"
                >
                  <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lançar em Bolões e saldo</span>
                </button>
              )}
            </div>

            {conferidorRows.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-3">
                Marque 15 a 20 dezenas no Volante acima ou gere um Desdobramento econômico para ver a apuração automática de 11 a 15 acertos aqui. Você também pode conferir todos os seus jogos salvos na aba Meus Jogos.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 tabular-nums text-xs">
                  {([15, 14, 13, 12, 11] as const).map((tier) => (
                    <div
                      key={tier}
                      className={`border rounded-lg p-2.5 ${
                        conferidorSummary.totals[tier] > 0
                          ? 'bg-[#F0FDF4] dark:bg-emerald-950/35 border-[#86EFAC] dark:border-emerald-700'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="text-slate-500 dark:text-slate-400">{tier} acertos</div>
                      <div className="font-mono text-base font-bold text-[#141923] dark:text-white">
                        {conferidorSummary.totals[tier]}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg">
                  <span>
                    Investido:{' '}
                    <strong className="font-mono text-[#141923] dark:text-white">
                      {formatCurrencyBRL(conferidorSummary.totalInvested)}
                    </strong>
                  </span>
                  <span>
                    Prêmios fixos (11–13):{' '}
                    <strong className="font-mono text-[#15803D] dark:text-emerald-400">
                      {formatCurrencyBRL(conferidorSummary.totalFixedPrize)}
                    </strong>
                  </span>
                  <span>
                    Estimado c/ 14–15:{' '}
                    <strong className="font-mono text-[#15803D] dark:text-emerald-400">
                      {formatCurrencyBRL(conferidorSummary.totalEstimatedPrize)}
                    </strong>
                  </span>
                </div>

                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {conferidorRows.map((row) => (
                    <div
                      key={row.id}
                      className={`p-3 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
                        row.hasPrize
                          ? 'bg-[#F0FDF4] dark:bg-emerald-950/35 border-[#86EFAC] dark:border-emerald-700'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#141923] dark:text-white">
                          {row.titulo} ·{' '}
                          <span className="font-mono">{row.hits} acerto(s)</span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 break-words">
                          {formatLotinhaGameList(row.nums)}
                        </div>
                      </div>
                      <div className="font-mono font-bold tabular-nums shrink-0 text-right">
                        {row.hasPrize ? (
                          <span className="text-[#15803D] dark:text-emerald-400">
                            {formatCurrencyBRL(row.estimatedTotalPrize)}
                          </span>
                        ) : (
                          <span className="text-slate-400">Não premiado</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
