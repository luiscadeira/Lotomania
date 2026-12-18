import { useMemo, useState } from 'react';
import { BarChart3, CloudDownload, Loader2, RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { BacktestRow, DrawRecord } from '../types/lotomania';
import type { HistoricalDraw } from '../utils/analyzer';
import {
  readCachedOfficialHistory,
  writeCachedOfficialHistory,
} from '../utils/historyCache';
import { formatCurrencyBRL } from '../utils/lotomania';

type SimWindow = 10 | 50 | 100 | 500 | 'all' | 'local';
type SimCategoryFilter = 'todos' | 'volante' | 'fechamento' | 'salvos';

interface CandidateGame {
  id: string;
  titulo: string;
  categoria: 'volante' | 'fechamento' | 'salvos';
  categoriaLabel: string;
  nums: number[];
}

interface HistoricalSimulatorSectionProps {
  games: CandidateGame[];
  localDrawHistory: DrawRecord[];
  betPrice: number;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
}

interface EstimatedPrizes {
  zero: number;
  p15: number;
  p16: number;
  p17: number;
  p18: number;
  p19: number;
  p20: number;
}

// Conservative reference averages in BRL (editable by the user)
const DEFAULT_ESTIMATED_PRIZES: EstimatedPrizes = {
  zero: 120_000,
  p15: 9,
  p16: 35,
  p17: 180,
  p18: 2_200,
  p19: 38_000,
  p20: 2_500_000,
};

function runFastBacktest(
  games: CandidateGame[],
  draws: { dezenas: number[] }[]
): BacktestRow[] {
  const drawCount = draws.length;
  if (drawCount === 0 || games.length === 0) return [];

  // Bitmask / Uint8 lookup per game for blazing-fast 3,007-draw simulation
  const rows: BacktestRow[] = games.map((g) => {
    const mask = new Uint8Array(100);
    for (const n of g.nums) {
      if (n >= 0 && n < 100) mask[n] = 1;
    }
    const faixas = { zero: 0, p15: 0, p16: 0, p17: 0, p18: 0, p19: 0, p20: 0 };
    let totalPremiados = 0;
    let melhorAcerto = 0;
    let menorAcerto = 20;
    let somaAcertos = 0;

    for (let i = 0; i < drawCount; i++) {
      const dz = draws[i].dezenas;
      let hits = 0;
      for (let k = 0; k < dz.length; k++) {
        hits += mask[dz[k]];
      }
      somaAcertos += hits;
      if (hits > melhorAcerto) melhorAcerto = hits;
      if (hits < menorAcerto) menorAcerto = hits;

      if (hits === 0) {
        faixas.zero++;
        totalPremiados++;
      } else if (hits >= 15) {
        totalPremiados++;
        if (hits === 15) faixas.p15++;
        else if (hits === 16) faixas.p16++;
        else if (hits === 17) faixas.p17++;
        else if (hits === 18) faixas.p18++;
        else if (hits === 19) faixas.p19++;
        else if (hits === 20) faixas.p20++;
      }
    }

    return {
      id: g.id,
      titulo: g.titulo,
      categoriaLabel: g.categoriaLabel,
      concursosTestados: drawCount,
      totalPremiados,
      faixas,
      melhorAcerto,
      menorAcerto,
      mediaAcertos: somaAcertos / drawCount,
    };
  });

  return rows.sort(
    (a, b) =>
      b.totalPremiados - a.totalPremiados ||
      b.faixas.zero - a.faixas.zero ||
      b.melhorAcerto - a.melhorAcerto
  );
}

export function HistoricalSimulatorSection({
  games,
  localDrawHistory,
  betPrice,
  onNotify,
}: HistoricalSimulatorSectionProps) {
  const isOnline = useOnlineStatus();
  const [officialDraws, setOfficialDraws] = useState<HistoricalDraw[]>(
    () => readCachedOfficialHistory()?.draws ?? []
  );
  const [isLoading, setIsLoading] = useState(false);
  const [simWindow, setSimWindow] = useState<SimWindow>(() =>
    (readCachedOfficialHistory()?.draws.length ?? 0) > 0 ? 100 : 'local'
  );
  const [catFilter, setCatFilter] = useState<SimCategoryFilter>('todos');
  const [showFinancial, setShowFinancial] = useState(false);
  const [prizes, setPrizes] = useState<EstimatedPrizes>(DEFAULT_ESTIMATED_PRIZES);

  async function loadAllOfficial(switchToAll = false) {
    if (!isOnline) {
      onNotify('Você está offline. Conecte-se para baixar a base oficial.', 'warning');
      return;
    }
    setIsLoading(true);
    try {
      const res = await fetch(
        `/api/lotomania/historico?limit=all&refresh=1&_t=${Date.now()}`,
        {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !Array.isArray(json.concursos)) {
        const msg =
          (json && typeof json.error === 'string' && json.error) ||
          'Não foi possível baixar o histórico oficial agora.';
        onNotify(msg, 'warning');
        return;
      }
      const list: HistoricalDraw[] = json.concursos;
      setOfficialDraws(list);
      writeCachedOfficialHistory(
        list,
        typeof json.fonte === 'string' ? json.fonte : 'Histórico oficial Caixa',
        typeof json.atualizadoEm === 'string'
          ? json.atualizadoEm
          : new Date().toISOString()
      );
      if (switchToAll || simWindow === 'local') {
        setSimWindow('all');
      }
      const newest = list[0];
      onNotify(
        newest
          ? `${list.length.toLocaleString('pt-BR')} concursos prontos (último: ${newest.concurso}${newest.data ? ` em ${newest.data}` : ''}).`
          : `${list.length.toLocaleString('pt-BR')} concursos oficiais prontos para simulação.`,
        'success'
      );
    } catch {
      onNotify('Falha de conexão ao baixar o histórico oficial.', 'warning');
    } finally {
      setIsLoading(false);
    }
  }

  const filteredGames = useMemo(() => {
    if (catFilter === 'todos') return games;
    return games.filter((g) => g.categoria === catFilter);
  }, [games, catFilter]);

  const activeDraws = useMemo(() => {
    if (simWindow === 'local') {
      return localDrawHistory.map((d) => ({ dezenas: d.dezenas }));
    }
    if (simWindow === 'all') return officialDraws;
    return officialDraws.slice(0, simWindow);
  }, [simWindow, officialDraws, localDrawHistory]);

  const rows = useMemo(
    () => runFastBacktest(filteredGames, activeDraws),
    [filteredGames, activeDraws]
  );

  const gameCountById = useMemo(
    () => new Map(games.map((g) => [g.id, g.nums.length])),
    [games]
  );

  const totals = useMemo(() => {
    const t = {
      premiados: 0,
      zero: 0,
      p15: 0,
      p16: 0,
      p17: 0,
      p18: 0,
      p19: 0,
      p20: 0,
      melhor: 0,
      menor: 20,
    };
    for (const r of rows) {
      t.premiados += r.totalPremiados;
      t.zero += r.faixas.zero;
      t.p15 += r.faixas.p15;
      t.p16 += r.faixas.p16;
      t.p17 += r.faixas.p17;
      t.p18 += r.faixas.p18;
      t.p19 += r.faixas.p19;
      t.p20 += r.faixas.p20;
      if (r.melhorAcerto > t.melhor) t.melhor = r.melhorAcerto;
      if (r.menorAcerto < t.menor) t.menor = r.menorAcerto;
    }
    const simulatedCost = filteredGames.length * activeDraws.length * betPrice;
    const estimatedReturn =
      t.zero * prizes.zero +
      t.p15 * prizes.p15 +
      t.p16 * prizes.p16 +
      t.p17 * prizes.p17 +
      t.p18 * prizes.p18 +
      t.p19 * prizes.p19 +
      t.p20 * prizes.p20;
    return { ...t, simulatedCost, estimatedReturn, balance: estimatedReturn - simulatedCost };
  }, [rows, filteredGames.length, activeDraws.length, betPrice, prizes]);

  const windowOptions: { value: SimWindow; label: string; disabled?: boolean }[] = [
    { value: 10, label: '10', disabled: officialDraws.length === 0 },
    { value: 50, label: '50', disabled: officialDraws.length === 0 },
    { value: 100, label: '100', disabled: officialDraws.length === 0 },
    { value: 500, label: '500', disabled: officialDraws.length === 0 },
    {
      value: 'all',
      label:
        officialDraws.length > 0
          ? `Todos (${officialDraws.length.toLocaleString('pt-BR')})`
          : 'Todos',
      disabled: officialDraws.length === 0,
    },
    {
      value: 'local',
      label: `Salvos (${localDrawHistory.length})`,
      disabled: localDrawHistory.length === 0,
    },
  ];

  function updatePrize(key: keyof EstimatedPrizes, raw: string) {
    const clean = raw.replace(/[^\d.,]/g, '').replace(',', '.');
    const n = Number.parseFloat(clean);
    setPrizes((prev) => ({
      ...prev,
      [key]: Number.isFinite(n) && n >= 0 ? Math.min(100_000_000, n) : 0,
    }));
  }

  return (
    <section
      aria-labelledby="simulador-heading"
      className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2
            id="simulador-heading"
            className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100 inline-flex items-center gap-2"
          >
            <BarChart3 className="h-4 w-4 text-[#EA6A00] dark:text-orange-400" aria-hidden="true" />
            Simulador histórico completo
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Teste seus jogos contra até{' '}
            {officialDraws.length > 0
              ? officialDraws.length.toLocaleString('pt-BR')
              : '3.000+'}{' '}
            concursos oficiais e veja quantas vezes premiariam em cada faixa (0 e 15–20 pontos).
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading || !isOnline}
          onClick={() => void loadAllOfficial(officialDraws.length === 0)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
            officialDraws.length === 0
              ? 'bg-[#EA6A00] text-white hover:bg-[#C95800]'
              : 'bg-slate-100 dark:bg-slate-800 text-[#141923] dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          {isLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : officialDraws.length === 0 ? (
            <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {officialDraws.length === 0
            ? 'Baixar base oficial'
            : 'Atualizar base oficial'}
        </button>
      </div>

      {/* Controls: Window + Category */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="radiogroup"
          aria-label="Quantidade de concursos para simular"
          className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 overflow-x-auto max-w-full"
        >
          {windowOptions.map((opt) => {
            const active = simWindow === opt.value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={opt.disabled}
                onClick={() => setSimWindow(opt.value)}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums disabled:opacity-40 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-[#EA6A00] text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          <div
            role="tablist"
            aria-label="Filtrar jogos simulados"
            className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 overflow-x-auto max-w-full"
          >
            {(
              [
                ['todos', 'Todos'],
                ['volante', 'Volante'],
                ['fechamento', 'Fech.'],
                ['salvos', 'Salvos'],
              ] as [SimCategoryFilter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={catFilter === id}
                onClick={() => setCatFilter(id)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 ${
                  catFilter === id
                    ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 font-semibold shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowFinancial((v) => !v)}
            aria-expanded={showFinancial}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white underline underline-offset-2 whitespace-nowrap shrink-0"
          >
            {showFinancial ? 'Ocultar valores' : 'Estimar retorno (R$)'}
          </button>
        </div>
      </div>

      {/* Optional editable average prize estimator */}
      {showFinancial && (
        <div className="py-3 border-y border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#141923] dark:text-slate-100">
              Prêmio médio estimado por faixa (R$)
            </span>
            <button
              type="button"
              onClick={() => setPrizes(DEFAULT_ESTIMATED_PRIZES)}
              className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white"
            >
              Restaurar referência
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs font-mono tabular-nums">
            {(
              [
                ['zero', '0 pts'],
                ['p15', '15 pts'],
                ['p16', '16 pts'],
                ['p17', '17 pts'],
                ['p18', '18 pts'],
                ['p19', '19 pts'],
                ['p20', '20 pts'],
              ] as [keyof EstimatedPrizes, string][]
            ).map(([k, lbl]) => (
              <label key={k} className="block">
                <span className="block font-sans text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                  {lbl}
                </span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={prizes[k]}
                  onChange={(e) => updatePrize(k, e.target.value)}
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
              </label>
            ))}
          </div>
          <p className="text-[11px] text-slate-400">
            Valores apenas de referência (editáveis) — os prêmios oficiais variam conforme a arrecadação de cada concurso.
          </p>
        </div>
      )}

      {games.length === 0 ? (
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
          Monte um jogo no Volante, gere um Fechamento ou salve apostas para simular aqui.
        </p>
      ) : activeDraws.length === 0 ? (
        <div className="py-6 text-center space-y-2.5">
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            Baixe a base oficial (mais de 3.000 concursos, salva em cache offline) para testar seus jogos em segundos.
          </p>
          <button
            type="button"
            disabled={isLoading || !isOnline}
            onClick={() => void loadAllOfficial(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] disabled:opacity-45 rounded-lg"
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CloudDownload className="h-4 w-4" aria-hidden="true" />
            )}
            Carregar histórico oficial completo
          </button>
        </div>
      ) : filteredGames.length === 0 ? (
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
          Nenhum jogo disponível nesta categoria.
        </p>
      ) : (
        <>
          {/* 4-col hairline KPI strip (always 2 cols on mobile) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 dark:border-slate-800">
            <div className="py-3 pr-3 sm:pr-4 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                Testes executados
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                {(filteredGames.length * activeDraws.length).toLocaleString('pt-BR')}
              </div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                {filteredGames.length} jogo{filteredGames.length === 1 ? '' : 's'} ×{' '}
                {activeDraws.length.toLocaleString('pt-BR')} conc.
              </div>
            </div>

            <div className="py-3 pl-3 sm:pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                Total premiado
              </div>
              <div
                className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold ${
                  totals.premiados > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {totals.premiados.toLocaleString('pt-BR')}×
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                {totals.zero} com 0 pts · {totals.premiados - totals.zero} com 15+
              </div>
            </div>

            <div className="py-3 pr-3 sm:pr-4 lg:px-4 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                Extremos atingidos
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
                <span className={totals.menor === 0 ? 'text-[#1D4ED8] dark:text-blue-400' : ''}>
                  {totals.menor}
                </span>
                <span className="text-slate-300 font-normal"> a </span>
                <span className={totals.melhor >= 15 ? 'text-[#15803D] dark:text-emerald-400' : ''}>
                  {totals.melhor}
                </span>{' '}
                <span className="text-xs font-normal text-slate-400">pts</span>
              </div>
              <div className="text-[11px] text-slate-400">menor / maior acerto</div>
            </div>

            <div className="py-3 pl-3 sm:pl-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                {showFinancial ? 'Saldo estimado' : 'Custo simulado'}
              </div>
              <div
                className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold truncate ${
                  showFinancial
                    ? totals.balance >= 0
                      ? 'text-[#15803D] dark:text-emerald-400'
                      : 'text-red-700 dark:text-rose-300'
                    : 'text-[#141923] dark:text-slate-100'
                }`}
              >
                {showFinancial
                  ? formatCurrencyBRL(totals.balance)
                  : formatCurrencyBRL(totals.simulatedCost)}
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
                {showFinancial
                  ? `Prêmios ~ ${formatCurrencyBRL(totals.estimatedReturn)}`
                  : `${formatCurrencyBRL(betPrice)} / volante`}
              </div>
            </div>
          </div>

          {/* Full per-tier backtest table */}
          <div className="overflow-x-auto max-w-full">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-medium">
                  <th className="py-2 pr-3">Jogo</th>
                  <th className="py-2 px-2 text-right">Prem.</th>
                  <th className="py-2 px-1.5 text-right font-mono text-[#1D4ED8] dark:text-blue-400">0</th>
                  <th className="py-2 px-1.5 text-right font-mono">15</th>
                  <th className="py-2 px-1.5 text-right font-mono">16</th>
                  <th className="py-2 px-1.5 text-right font-mono">17</th>
                  <th className="py-2 px-1.5 text-right font-mono">18</th>
                  <th className="py-2 px-1.5 text-right font-mono">19</th>
                  <th className="py-2 px-1.5 text-right font-mono">20</th>
                  <th className="py-2 px-2 text-right">Mín/Máx</th>
                  <th className="py-2 pl-2 text-right">Média</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums font-mono">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/80">
                    <td className="py-2.5 pr-3 font-sans font-medium text-[#141923] dark:text-slate-100 max-w-[240px]">
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className="truncate">{row.titulo}</span>
                        {gameCountById.has(row.id) && (
                          <span className="font-mono text-[11px] font-bold text-[#15803D] dark:text-emerald-400 whitespace-nowrap shrink-0">
                            {gameCountById.get(row.id)} nº
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className={`py-2.5 px-2 text-right font-bold ${
                        row.totalPremiados > 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {row.totalPremiados}
                    </td>
                    <td
                      className={`py-2.5 px-1.5 text-right ${
                        row.faixas.zero > 0
                          ? 'text-[#1D4ED8] dark:text-blue-400 font-bold'
                          : 'text-slate-400'
                      }`}
                    >
                      {row.faixas.zero}
                    </td>
                    <td
                      className={`py-2.5 px-1.5 text-right ${
                        row.faixas.p15 > 0 ? 'text-[#141923] dark:text-slate-100 font-semibold' : 'text-slate-400'
                      }`}
                    >
                      {row.faixas.p15}
                    </td>
                    <td
                      className={`py-2.5 px-1.5 text-right ${
                        row.faixas.p16 > 0 ? 'text-[#141923] dark:text-slate-100 font-semibold' : 'text-slate-400'
                      }`}
                    >
                      {row.faixas.p16}
                    </td>
                    <td
                      className={`py-2.5 px-1.5 text-right ${
                        row.faixas.p17 > 0 ? 'text-[#15803D] dark:text-emerald-400 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {row.faixas.p17}
                    </td>
                    <td
                      className={`py-2.5 px-1.5 text-right ${
                        row.faixas.p18 > 0 ? 'text-[#15803D] dark:text-emerald-400 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {row.faixas.p18}
                    </td>
                    <td
                      className={`py-2.5 px-1.5 text-right ${
                        row.faixas.p19 > 0 ? 'text-[#15803D] dark:text-emerald-400 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {row.faixas.p19}
                    </td>
                    <td
                      className={`py-2.5 px-1.5 text-right ${
                        row.faixas.p20 > 0 ? 'text-[#B04A00] dark:text-orange-300 font-extrabold' : 'text-slate-400'
                      }`}
                    >
                      {row.faixas.p20}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                      {row.menorAcerto}/{row.melhorAcerto}
                    </td>
                    <td className="py-2.5 pl-2 text-right text-slate-600 dark:text-slate-300">
                      {row.mediaAcertos.toFixed(2).replace('.', ',')}
                    </td>
                  </tr>
                ))}
              </tbody>
              {rows.length > 1 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 dark:border-slate-800 font-mono font-bold text-[#141923] dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60">
                    <td className="py-2.5 pr-3 font-sans">Total ({rows.length} jogos)</td>
                    <td className="py-2.5 px-2 text-right text-[#15803D] dark:text-emerald-400">
                      {totals.premiados}
                    </td>
                    <td className="py-2.5 px-1.5 text-right text-[#1D4ED8] dark:text-blue-400">
                      {totals.zero}
                    </td>
                    <td className="py-2.5 px-1.5 text-right">{totals.p15}</td>
                    <td className="py-2.5 px-1.5 text-right">{totals.p16}</td>
                    <td className="py-2.5 px-1.5 text-right">{totals.p17}</td>
                    <td className="py-2.5 px-1.5 text-right">{totals.p18}</td>
                    <td className="py-2.5 px-1.5 text-right">{totals.p19}</td>
                    <td className="py-2.5 px-1.5 text-right">{totals.p20}</td>
                    <td className="py-2.5 px-2 text-right">
                      {totals.menor}/{totals.melhor}
                    </td>
                    <td className="py-2.5 pl-2 text-right text-slate-400">—</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <p className="text-[11px] text-slate-400">
            Nota: resultados passados servem apenas para inspeção histórica e não garantem premiação em concursos futuros.
          </p>
        </>
      )}
    </section>
  );
}
