import { useMemo } from 'react';
import { Flame, Snowflake } from 'lucide-react';
import type { GradeMode } from '../types/lotomania';
import type { PeriodAnalysis, QuadrantStat } from '../utils/analyzer';
import { computeQuadrantStats } from '../utils/analyzer';
import { GRADE_OPTIONS } from '../utils/lotomania';

interface QuadrantHeatmapSectionProps {
  analysis: PeriodAnalysis;
  gradeMode: GradeMode;
  highlightedGroupNums: Set<number> | null;
  highlightedGroupLabel: string | null;
  onChangeGrade: (mode: GradeMode) => void;
  onHighlightGroup: (nums: number[] | null, label: string | null) => void;
  onGenerateQuadSample: (quadStats: QuadrantStat[], direction: 'hot' | 'cold') => void;
}

function getDeviationTone(devPct: number, isActive: boolean): string {
  const ring = isActive ? 'ring-2 ring-[#141923] dark:ring-slate-100 z-10' : '';
  if (devPct >= 10) {
    return `bg-[#EA6A00] text-white border-[#C95800] ${ring}`;
  }
  if (devPct >= 4) {
    return `bg-[#FDBA74] dark:bg-orange-800/80 text-[#431407] dark:text-orange-100 border-[#FB923C] dark:border-orange-600 ${ring}`;
  }
  if (devPct > -4) {
    return `bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 ${ring}`;
  }
  if (devPct > -10) {
    return `bg-[#DBEAFE] dark:bg-blue-900/45 text-[#1E3A8A] dark:text-blue-100 border-[#93C5FD] ${ring}`;
  }
  return `bg-[#1D4ED8] text-white border-[#1E40AF] ${ring}`;
}

function formatSignedPct(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  const str = Math.abs(rounded).toFixed(1).replace('.', ',');
  if (rounded > 0.05) return `+${str}%`;
  if (rounded < -0.05) return `−${str}%`;
  return '0,0%';
}

export function QuadrantHeatmapSection({
  analysis,
  gradeMode,
  highlightedGroupLabel,
  onChangeGrade,
  onHighlightGroup,
  onGenerateQuadSample,
}: QuadrantHeatmapSectionProps) {
  const quadStats = useMemo(
    () => computeQuadrantStats(analysis, gradeMode),
    [analysis, gradeMode]
  );

  const rankedQuads = useMemo(
    () =>
      [...quadStats].sort(
        (a, b) => b.densityPct - a.densityPct || b.totalHits - a.totalHits
      ),
    [quadStats]
  );

  const topHotQuads = rankedQuads.slice(0, Math.min(4, Math.ceil(quadStats.length / 2)));
  const topColdQuads = [...rankedQuads]
    .reverse()
    .slice(0, Math.min(4, Math.ceil(quadStats.length / 2)));

  const maxRowHits = Math.max(1, ...analysis.rowStats.map((r) => r.totalHits));
  const maxColHits = Math.max(1, ...analysis.colStats.map((c) => c.totalHits));

  const gridCols =
    gradeMode === 2
      ? 'grid-cols-2'
      : gradeMode === 3
        ? 'grid-cols-3'
        : gradeMode === 4
          ? 'grid-cols-4'
          : 'grid-cols-5';

  function toggleGroup(nums: number[], label: string) {
    if (highlightedGroupLabel === label) {
      onHighlightGroup(null, null);
    } else {
      onHighlightGroup(nums, label);
    }
  }

  return (
    <section
      aria-labelledby="quad-sample-heading"
      className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-6"
    >
      {/* Header + Grade Mode */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2
            id="quad-sample-heading"
            className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
          >
            Amostra por quadrantes, linhas e finais
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Densidade normalizada pelo tamanho de cada bloco nos {analysis.drawCount}{' '}
            concursos analisados. Toque em um bloco para destacar na grade.
          </p>
        </div>

        <div
          role="radiogroup"
          aria-label="Grade de análise de quadrantes"
          className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80"
        >
          {GRADE_OPTIONS.map((opt) => {
            const active = gradeMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeGrade(opt.mode)}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                }`}
              >
                {opt.mode}×{opt.mode}
                <span className="hidden sm:inline text-slate-400 font-normal ml-1">
                  ({opt.blocks})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Spatial Quadrant Heatmap + Hot/Cold Action Split */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-6 items-start">
        <div>
          <div className={`grid ${gridCols} gap-1.5 sm:gap-2`}>
            {quadStats.map((q) => {
              const label = `Bloco ${q.label} (${gradeMode}×${gradeMode})`;
              const isActive = highlightedGroupLabel === label;
              return (
                <button
                  key={q.index}
                  type="button"
                  onClick={() => toggleGroup(q.numbers, label)}
                  aria-pressed={isActive}
                  className={`rounded-lg border p-2 sm:p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#141923] ${getDeviationTone(
                    q.densityPct,
                    isActive
                  )}`}
                >
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="font-mono text-xs sm:text-sm font-bold">
                      {q.label}
                    </span>
                    <span className="font-mono tabular-nums text-[10px] sm:text-xs font-bold">
                      {formatSignedPct(q.densityPct)}
                    </span>
                  </div>
                  <div className="mt-1 font-mono tabular-nums text-[11px] sm:text-xs opacity-90">
                    {q.avgPerDraw.toFixed(2).replace('.', ',')}/conc.
                  </div>
                  <div className="text-[10px] opacity-75 font-mono tabular-nums mt-0.5 hidden sm:block">
                    {q.totalHits}× · {q.cellCount} nº
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-[#EA6A00]" />
              Bem acima da média (≥ +10%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-[#FDBA74] dark:bg-orange-800/80" />
              Acima (+4% a +10%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700" />
              Neutro
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-[#1D4ED8]" />
              Bem abaixo (≤ −10%)
            </span>
          </div>
        </div>

        {/* 2-column Hot vs Cold Quadrant Summary (always 2 cols on mobile & desktop) */}
        <div className="grid grid-cols-2 border-y border-slate-200 dark:border-slate-800">
          <div className="py-3.5 pr-3 sm:pr-4 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3 min-w-0">
            <div>
              <div className="inline-flex items-center gap-1 text-xs font-bold text-[#B04A00] dark:text-orange-300">
                <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Onde mais sai</span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-xs font-mono tabular-nums">
                {topHotQuads.map((q) => (
                  <li key={q.index} className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        toggleGroup(
                          q.numbers,
                          `Bloco ${q.label} (${gradeMode}×${gradeMode})`
                        )
                      }
                      className="font-bold text-[#141923] dark:text-slate-100 hover:text-[#EA6A00] underline-offset-2 hover:underline"
                    >
                      {q.label}
                    </button>
                    <span className="text-[#B04A00] dark:text-orange-300 font-semibold">
                      {formatSignedPct(q.densityPct)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => onGenerateQuadSample(quadStats, 'hot')}
              className="w-full px-2.5 py-2 text-[11px] sm:text-xs font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors"
            >
              Amostra quentes
            </button>
          </div>

          <div className="py-3.5 pl-3 sm:pl-4 flex flex-col justify-between gap-3 min-w-0">
            <div>
              <div className="inline-flex items-center gap-1 text-xs font-bold text-[#1D4ED8] dark:text-blue-400">
                <Snowflake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Onde menos sai</span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-xs font-mono tabular-nums">
                {topColdQuads.map((q) => (
                  <li key={q.index} className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        toggleGroup(
                          q.numbers,
                          `Bloco ${q.label} (${gradeMode}×${gradeMode})`
                        )
                      }
                      className="font-bold text-[#141923] dark:text-slate-100 hover:text-[#1D4ED8] underline-offset-2 hover:underline"
                    >
                      {q.label}
                    </button>
                    <span className="text-[#1D4ED8] dark:text-blue-400 font-semibold">
                      {formatSignedPct(q.densityPct)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => onGenerateQuadSample(quadStats, 'cold')}
              className="w-full px-2.5 py-2 text-[11px] sm:text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors"
            >
              Amostra frias (0 pts)
            </button>
          </div>
        </div>
      </div>

      {/* Rows (Casas 00–99) & Columns (Finais 0–9) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-5 border-t border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-baseline justify-between mb-3">
            <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100">
              Linhas / Casas (00–09 a 90–99)
            </h3>
            <span className="text-[11px] text-slate-400 tabular-nums">
              Esperado: 2,00/conc.
            </span>
          </div>
          <div className="space-y-1.5">
            {analysis.rowStats.map((row) => {
              const label = `Linha ${row.label}`;
              const active = highlightedGroupLabel === label;
              const widthPct = (row.totalHits / maxRowHits) * 100;
              const barColor =
                row.deviationPct >= 5
                  ? 'bg-[#EA6A00]'
                  : row.deviationPct <= -5
                    ? 'bg-[#1D4ED8]'
                    : 'bg-slate-400';

              return (
                <button
                  key={row.index}
                  type="button"
                  onClick={() => toggleGroup(row.numbers, label)}
                  className={`w-full flex items-center gap-2.5 py-1 px-1.5 rounded-md text-xs transition-colors ${
                    active ? 'bg-slate-100 dark:bg-slate-800 ring-1 ring-slate-300 dark:ring-slate-700' : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="w-12 text-left font-mono tabular-nums font-semibold text-[#141923] dark:text-slate-100 shrink-0">
                    {row.label}
                  </span>
                  <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${barColor} rounded-full`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                  <span className="w-24 text-right font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
                    {row.avgPerDraw.toFixed(2).replace('.', ',')} ({row.totalHits}×)
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex items-baseline justify-between mb-3">
            <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100">
              Colunas / Finais (0 a 9)
            </h3>
            <span className="text-[11px] text-slate-400 tabular-nums">
              Esperado: 2,00/conc.
            </span>
          </div>
          <div className="space-y-1.5">
            {analysis.colStats.map((col) => {
              const label = col.label;
              const active = highlightedGroupLabel === label;
              const widthPct = (col.totalHits / maxColHits) * 100;
              const barColor =
                col.deviationPct >= 5
                  ? 'bg-[#EA6A00]'
                  : col.deviationPct <= -5
                    ? 'bg-[#1D4ED8]'
                    : 'bg-slate-400';

              return (
                <button
                  key={col.index}
                  type="button"
                  onClick={() => toggleGroup(col.numbers, label)}
                  className={`w-full flex items-center gap-2.5 py-1 px-1.5 rounded-md text-xs transition-colors ${
                    active ? 'bg-slate-100 dark:bg-slate-800 ring-1 ring-slate-300 dark:ring-slate-700' : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="w-14 text-left font-mono tabular-nums font-semibold text-[#141923] dark:text-slate-100 shrink-0">
                    {col.label}
                  </span>
                  <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${barColor} rounded-full`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                  <span className="w-24 text-right font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
                    {col.avgPerDraw.toFixed(2).replace('.', ',')} ({col.totalHits}×)
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top Parity & Repeat Patterns (2 columns always) */}
      <div className="grid grid-cols-2 pt-5 border-t border-slate-200 dark:border-slate-800">
        <div className="pr-3 sm:pr-6 border-r border-slate-200 dark:border-slate-800 min-w-0">
          <h3 className="text-xs sm:text-sm font-bold text-[#141923] dark:text-slate-100 mb-2.5">
            Pares / Ímpares mais frequentes
          </h3>
          <ul className="space-y-1.5 text-xs font-mono tabular-nums">
            {analysis.topParitySplits.map((s) => (
              <li key={s.label} className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#141923] dark:text-slate-100 truncate">{s.label}</span>
                <span className="text-slate-600 dark:text-slate-300 shrink-0">
                  {s.count}× ({s.pct.toFixed(0)}%)
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="pl-3 sm:pl-6 min-w-0">
          <h3 className="text-xs sm:text-sm font-bold text-[#141923] dark:text-slate-100 mb-2.5">
            Repetidas do anterior
          </h3>
          {analysis.topRepeatCounts.length > 0 ? (
            <ul className="space-y-1.5 text-xs font-mono tabular-nums">
              {analysis.topRepeatCounts.map((s) => (
                <li key={s.label} className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#141923] dark:text-slate-100 truncate">{s.label}</span>
                  <span className="text-slate-600 dark:text-slate-300 shrink-0">
                    {s.count}× ({s.pct.toFixed(0)}%)
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Necessário ao menos 2 concursos.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
