import { ArrowUpRight, Flame, Link2, RotateCcw } from 'lucide-react';
import type { CyclePatternsAnalysis } from '../utils/analyzer';
import { formatNum } from '../utils/lotomania';

interface CyclePatternsSectionProps {
  data: CyclePatternsAnalysis;
  onHighlightGroup: (nums: number[] | null, label: string | null) => void;
  onInspectNum: (n: number) => void;
  onLoadMissingInVolante: (missing: number[]) => void;
}

export function CyclePatternsSection({
  data,
  onHighlightGroup,
  onInspectNum,
  onLoadMissingInVolante,
}: CyclePatternsSectionProps) {
  const progressPct = Math.min(100, (data.appearedCount / 100) * 100);
  const streakNums = data.activeStreaks.map((s) => s.num);

  return (
    <section
      aria-labelledby="ciclo-padroes-heading"
      className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200">
        <div>
          <h2
            id="ciclo-padroes-heading"
            className="text-base sm:text-lg font-bold tracking-tight text-[#141923] inline-flex items-center gap-2"
          >
            <RotateCcw className="h-4 w-4 text-[#EA6A00]" aria-hidden="true" />
            Ciclo das dezenas, sequências e duplas
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
            Um ciclo fecha quando todas as 100 dezenas (00 a 99) já foram sorteadas pelo menos uma vez.
          </p>
        </div>
        {data.completedCyclesCount > 0 && (
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {data.completedCyclesCount} ciclos fechados na base
          </span>
        )}
      </div>

      {/* 4-column hairline KPI strip (always 2 cols on mobile) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 pb-1">
        <div className="py-2.5 pr-3 sm:pr-4 border-b lg:border-b-0 border-r border-slate-200 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500">
            Ciclo #{data.cycleNumber}
          </div>
          <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923]">
            {data.appearedCount}
            <span className="text-slate-400 text-xs sm:text-sm font-normal"> / 100</span>
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {data.startConcurso !== null
              ? `desde conc. ${data.startConcurso}`
              : '—'}
          </div>
        </div>

        <div className="py-2.5 pl-3 sm:pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500">
            Faltam para fechar
          </div>
          <div
            className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold ${
              data.justClosed ? 'text-[#15803D]' : 'text-[#B04A00]'
            }`}
          >
            {data.justClosed ? 'Fechou!' : `${data.missingNumbers.length} nº`}
          </div>
          <div className="text-[11px] text-slate-400">
            {data.justClosed ? 'novo ciclo no próx.' : 'ainda não saíram'}
          </div>
        </div>

        <div className="py-2.5 pr-3 sm:pr-4 lg:px-4 border-r border-slate-200 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500">
            Duração atual
          </div>
          <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923]">
            {data.drawsInCycle}{' '}
            <span className="text-slate-400 text-xs font-normal">
              {data.drawsInCycle === 1 ? 'conc.' : 'concs.'}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {progressPct.toFixed(0)}% concluído
          </div>
        </div>

        <div className="py-2.5 pl-3 sm:pl-4 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500">
            Média histórica
          </div>
          <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923]">
            {data.avgCycleLength !== null
              ? `${data.avgCycleLength.toFixed(1).replace('.', ',')} `
              : '—'}
            {data.avgCycleLength !== null && (
              <span className="text-slate-400 text-xs font-normal">concs.</span>
            )}
          </div>
          {data.minCycleLength !== null && data.maxCycleLength !== null && (
            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
              mín. {data.minCycleLength} · máx. {data.maxCycleLength}
            </div>
          )}
        </div>
      </div>

      {/* Cycle progress hairline bar & missing numbers */}
      <div className="space-y-2.5 pb-4 border-b border-slate-200">
        <div
          className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden"
          aria-hidden="true"
        >
          <div
            className="h-full bg-[#EA6A00] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-xs font-semibold text-[#141923]">
            {data.justClosed
              ? 'Ciclo fechado no último concurso — todas as 100 dezenas saíram.'
              : `Dezenas faltantes do ciclo (${data.missingNumbers.length})`}
          </span>
          {!data.justClosed && data.missingNumbers.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() =>
                  onHighlightGroup(
                    data.missingNumbers,
                    `Faltantes do ciclo #${data.cycleNumber} (${data.missingNumbers.length} nº)`
                  )
                }
                className="font-semibold text-[#B04A00] hover:underline whitespace-nowrap"
              >
                Destacar na grade
              </button>
              <button
                type="button"
                onClick={() => onLoadMissingInVolante(data.missingNumbers)}
                className="inline-flex items-center gap-1 font-semibold text-[#141923] hover:text-[#EA6A00] whitespace-nowrap"
              >
                Usar no volante
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {!data.justClosed && data.missingNumbers.length > 0 && (
          <div className="flex flex-wrap gap-1.5 font-mono tabular-nums text-xs">
            {data.missingNumbers.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onInspectNum(n)}
                className="px-2 py-1 rounded-md bg-[#FFF4EB] text-[#7C2D00] border border-[#FED7AA] hover:border-[#EA6A00] font-bold transition-colors"
              >
                {formatNum(n)}
              </button>
            ))}
          </div>
        )}

        {data.recentCycles.length > 0 && (
          <p className="text-[11px] text-slate-500 font-mono tabular-nums pt-0.5">
            Últimos ciclos fechados:{' '}
            {data.recentCycles
              .map(
                (c) => `#${c.cycleNumber} (${c.length} concs., ${c.startConcurso}–${c.endConcurso})`
              )
              .join(' · ')}
          </p>
        )}
      </div>

      {/* 2-column split: Active consecutive streaks + Top co-occurring pairs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Active streaks */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h3 className="text-xs sm:text-sm font-bold text-[#141923] inline-flex items-center gap-1.5">
              <Flame className="h-3.5 w-3.5 text-[#EA6A00]" aria-hidden="true" />
              Saídas consecutivas ativas ({data.activeStreaks.length})
            </h3>
            {streakNums.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onHighlightGroup(
                    streakNums,
                    `Em sequência ativa (${streakNums.length} nº)`
                  )
                }
                className="text-[11px] font-semibold text-[#B04A00] hover:underline whitespace-nowrap"
              >
                Ver na grade
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mb-3">
            Dezenas que saíram nos últimos concursos seguidos — útil para acompanhar momento ou evitar na busca por <strong className="text-[#141923]">0 pontos</strong>.
          </p>

          {data.activeStreaks.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">
              Nenhuma dezena saiu em 2 ou mais concursos seguidos no último sorteio.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-x-4 divide-y divide-slate-100 border-t border-slate-100">
              {data.activeStreaks.map((item) => (
                <button
                  key={item.num}
                  type="button"
                  onClick={() => onInspectNum(item.num)}
                  className="py-2 flex items-center justify-between text-xs hover:bg-slate-50 px-1.5 rounded transition-colors font-mono tabular-nums"
                >
                  <span className="font-bold text-[#141923]">
                    {formatNum(item.num)}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      item.streak >= 3 ? 'text-[#B04A00]' : 'text-slate-600'
                    }`}
                  >
                    {item.streak} seguidos
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Top pairs in window */}
        <div className="md:border-l md:border-slate-200 md:pl-6">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h3 className="text-xs sm:text-sm font-bold text-[#141923] inline-flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
              Duplas que mais saem juntas
            </h3>
            <span className="text-[11px] text-slate-400 font-mono tabular-nums">
              {data.pairWindowCount} conc.
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mb-3">
            Pares mais frequentes na janela selecionada. Toque em qualquer dupla para destacá-la na grade 10×10.
          </p>

          {data.topPairs.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">
              Carregue ao menos 2 concursos para calcular pares frequentes.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-x-4 divide-y divide-slate-100 border-t border-slate-100">
              {data.topPairs.map((pair) => (
                <button
                  key={`${pair.a}-${pair.b}`}
                  type="button"
                  onClick={() =>
                    onHighlightGroup(
                      [pair.a, pair.b],
                      `Dupla ${formatNum(pair.a)} & ${formatNum(pair.b)} (${pair.count}×)`
                    )
                  }
                  className="py-2 flex items-center justify-between text-xs hover:bg-slate-50 px-1.5 rounded transition-colors font-mono tabular-nums"
                >
                  <span className="font-bold text-[#141923]">
                    {formatNum(pair.a)} · {formatNum(pair.b)}
                  </span>
                  <span className="text-[11px] text-slate-600">
                    {pair.count}×{' '}
                    <span className="text-slate-400">
                      ({pair.pct.toFixed(0)}%)
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
