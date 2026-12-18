import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
} from 'lucide-react';
import type { AnalysisWindow, HistoricalDraw } from '../utils/analyzer';
import { formatNum } from '../utils/lotomania';

export interface ConsecutiveRepeatInfo {
  current: HistoricalDraw;
  prev: HistoricalDraw;
  repeated: number[];
}

interface DrawRepeatsSectionProps {
  allDraws: HistoricalDraw[]; // newest first (e.g., 3007, 3006, 3005...)
  activeDraws: HistoricalDraw[]; // current analysis window, newest first
  windowSize: AnalysisWindow;
  repeatFromPrevMap: Map<number, ConsecutiveRepeatInfo>;
  onHighlightGroup: (nums: number[] | null, label: string | null) => void;
  onCopyText: (text: string, label?: string) => void;
}

function getIntersection(a: number[], b: number[]): number[] {
  const setA = new Set(a);
  const out: number[] = [];
  for (let i = 0; i < b.length; i++) {
    if (setA.has(b[i])) out.push(b[i]);
  }
  return out.sort((x, y) => x - y);
}

function formatPtDec(n: number, digits = 2): string {
  return n.toFixed(digits).replace('.', ',');
}

function formatPct(count: number, total: number): string {
  if (total === 0) return '0%';
  const pct = (count / total) * 100;
  if (pct === 0) return '0%';
  if (pct < 0.1) return '<0,1%';
  return `${pct.toFixed(1).replace('.', ',')}%`;
}

export function DrawRepeatsSection({
  allDraws,
  activeDraws,
  windowSize,
  repeatFromPrevMap,
  onHighlightGroup,
  onCopyText,
}: DrawRepeatsSectionProps) {
  const [concAInput, setConcAInput] = useState<string>(() =>
    allDraws.length >= 2 ? String(allDraws[1].concurso) : ''
  );
  const [concBInput, setConcBInput] = useState<string>(() =>
    allDraws.length >= 1 ? String(allDraws[0].concurso) : ''
  );
  const [hasCustomPair, setHasCustomPair] = useState<boolean>(false);
  const [showUniqueNums, setShowUniqueNums] = useState<boolean>(false);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);

  // Sync default latest pair once official history finishes loading
  useEffect(() => {
    if (!hasCustomPair && allDraws.length >= 2) {
      setConcAInput(String(allDraws[1].concurso));
      setConcBInput(String(allDraws[0].concurso));
    }
  }, [allDraws, hasCustomPair]);

  const drawByNumber = useMemo(() => {
    const map = new Map<number, HistoricalDraw>();
    for (let i = 0; i < allDraws.length; i++) {
      map.set(allDraws[i].concurso, allDraws[i]);
    }
    return map;
  }, [allDraws]);

  const indexByNumber = useMemo(() => {
    const map = new Map<number, number>();
    for (let i = 0; i < allDraws.length; i++) {
      map.set(allDraws[i].concurso, i);
    }
    return map;
  }, [allDraws]);

  // All consecutive transitions inside activeDraws (using full history for the oldest draw's predecessor)
  const transitions = useMemo<ConsecutiveRepeatInfo[]>(() => {
    const list: ConsecutiveRepeatInfo[] = [];
    for (let i = 0; i < activeDraws.length; i++) {
      const info = repeatFromPrevMap.get(activeDraws[i].concurso);
      if (info) list.push(info);
    }
    return list;
  }, [activeDraws, repeatFromPrevMap]);

  // Window KPIs + repeat count histogram
  const stats = useMemo(() => {
    const counts = new Array<number>(21).fill(0);
    if (transitions.length === 0) {
      return {
        total: 0,
        avg: 0,
        min: 0,
        max: 0,
        minPair: null as ConsecutiveRepeatInfo | null,
        maxPair: null as ConsecutiveRepeatInfo | null,
        modeCount: 0,
        modeFreq: 0,
        counts,
        peakFreq: 0,
      };
    }

    let sum = 0;
    let min = 20;
    let max = 0;
    let minPair: ConsecutiveRepeatInfo | null = null;
    let maxPair: ConsecutiveRepeatInfo | null = null;

    for (let i = 0; i < transitions.length; i++) {
      const t = transitions[i];
      const c = t.repeated.length;
      counts[c]++;
      sum += c;
      if (c < min || minPair === null) {
        min = c;
        minPair = t;
      }
      if (c > max || maxPair === null) {
        max = c;
        maxPair = t;
      }
    }

    let modeCount = 0;
    let modeFreq = 0;
    for (let c = 0; c <= 20; c++) {
      if (counts[c] > modeFreq) {
        modeFreq = counts[c];
        modeCount = c;
      }
    }

    return {
      total: transitions.length,
      avg: sum / transitions.length,
      min,
      max,
      minPair,
      maxPair,
      modeCount,
      modeFreq,
      counts,
      peakFreq: modeFreq,
    };
  }, [transitions]);

  const parsedA = Number.parseInt(concAInput.trim(), 10);
  const parsedB = Number.parseInt(concBInput.trim(), 10);
  const drawA = Number.isFinite(parsedA) ? drawByNumber.get(parsedA) ?? null : null;
  const drawB = Number.isFinite(parsedB) ? drawByNumber.get(parsedB) ?? null : null;

  const comparison = useMemo(() => {
    if (!drawA || !drawB) return null;
    const repeated = getIntersection(drawA.dezenas, drawB.dezenas);
    const repSet = new Set(repeated);
    const onlyA = drawA.dezenas.filter((n) => !repSet.has(n)).sort((a, b) => a - b);
    const onlyB = drawB.dezenas.filter((n) => !repSet.has(n)).sort((a, b) => a - b);
    return { repeated, onlyA, onlyB };
  }, [drawA, drawB]);

  // Step through consecutive pairs (prev/next relative to drawB)
  const bIndex = drawB ? indexByNumber.get(drawB.concurso) ?? -1 : -1;
  const canStepNewer = bIndex > 0 && allDraws.length >= 2;
  const canStepOlder = bIndex >= 0 && bIndex + 2 < allDraws.length;

  function stepConsecutivePair(direction: 'newer' | 'older') {
    if (bIndex < 0) return;
    const nextBIdx = direction === 'newer' ? bIndex - 1 : bIndex + 1;
    const nextAIdx = nextBIdx + 1;
    if (nextBIdx < 0 || nextAIdx >= allDraws.length) return;
    setHasCustomPair(true);
    setConcAInput(String(allDraws[nextAIdx].concurso));
    setConcBInput(String(allDraws[nextBIdx].concurso));
  }

  function selectPair(prevConc: number, currConc: number) {
    setHasCustomPair(true);
    setConcAInput(String(prevConc));
    setConcBInput(String(currConc));
  }

  function resetToLatestPair() {
    if (allDraws.length < 2) return;
    setHasCustomPair(false);
    setConcAInput(String(allDraws[1].concurso));
    setConcBInput(String(allDraws[0].concurso));
  }

  if (allDraws.length < 2) {
    return null;
  }

  const latestPair = transitions.length > 0 ? transitions[0] : null;
  const isLatestSelected =
    latestPair !== null &&
    drawA?.concurso === latestPair.prev.concurso &&
    drawB?.concurso === latestPair.current.concurso;

  const displayLimit = showAllRows ? Math.min(transitions.length, 200) : 15;
  const visibleRows = transitions.slice(0, displayLimit);

  const histRows: { count: number; freq: number; relWidth: number }[] = [];
  for (let c = stats.min; c <= stats.max; c++) {
    const f = stats.counts[c];
    histRows.push({
      count: c,
      freq: f,
      relWidth: stats.peakFreq > 0 ? (f / stats.peakFreq) * 100 : 0,
    });
  }

  return (
    <section
      aria-labelledby="repetidas-sorteios-heading"
      className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2
            id="repetidas-sorteios-heading"
            className="text-base sm:text-lg font-bold tracking-tight text-[#141923] dark:text-slate-100"
          >
            Dezenas repetidas entre sorteios
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Veja quantas e quais dezenas se repetiram de um concurso para outro (ou compare quaisquer dois sorteios).
          </p>
        </div>
        <span className="text-xs text-slate-400 font-mono tabular-nums">
          Janela: {windowSize === 'all' ? `${stats.total.toLocaleString('pt-BR')} pares` : `${stats.total} pares`}
        </span>
      </div>

      {/* 4-Column Summary KPIs (2-col on mobile) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-4">
        <div>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Último ({latestPair ? `${latestPair.prev.concurso}→${latestPair.current.concurso}` : '—'})
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#15803D] dark:text-emerald-400">
            {latestPair ? latestPair.repeated.length : '—'}
            <span className="text-xs font-normal text-slate-400"> / 20</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {latestPair
              ? `${latestPair.repeated.length === 1 ? 'repetida' : 'repetidas'} · ${latestPair.current.data}`
              : '—'}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Média na janela</p>
          <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
            {formatPtDec(stats.avg, 2)}
            <span className="text-xs font-normal text-slate-400"> / 20</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Esperado ao acaso: 4,0
          </p>
        </div>

        <div>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Mín. / Máx. repetidas</p>
          <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
            {stats.min}
            <span className="text-slate-300 mx-1">/</span>
            {stats.max}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
            {stats.minPair && stats.maxPair
              ? `${stats.minPair.prev.concurso}→${stats.minPair.current.concurso} · ${stats.maxPair.prev.concurso}→${stats.maxPair.current.concurso}`
              : '—'}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Mais frequente</p>
          <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#141923] dark:text-slate-100">
            {stats.modeCount}
            <span className="text-xs font-normal text-slate-400"> rep.</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stats.modeFreq}× ({formatPct(stats.modeFreq, stats.total)})
          </p>
        </div>
      </div>

      {/* Direct Pair Comparator (ex: 3006 com 3007) */}
      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#141923] dark:text-slate-100">Comparar:</span>
            <label className="sr-only" htmlFor="rep-conc-a">
              Primeiro concurso
            </label>
            <input
              id="rep-conc-a"
              type="text"
              inputMode="numeric"
              value={concAInput}
              onChange={(e) => {
                setHasCustomPair(true);
                setConcAInput(e.target.value.replace(/\D/g, ''));
              }}
              placeholder="Ex: 3006"
              className="w-20 px-2.5 py-1.5 text-xs font-mono font-bold tabular-nums text-center text-[#141923] dark:text-slate-100 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
            />
            <span className="text-xs text-slate-400 inline-flex items-center gap-1">
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              com
            </span>
            <label className="sr-only" htmlFor="rep-conc-b">
              Segundo concurso
            </label>
            <input
              id="rep-conc-b"
              type="text"
              inputMode="numeric"
              value={concBInput}
              onChange={(e) => {
                setHasCustomPair(true);
                setConcBInput(e.target.value.replace(/\D/g, ''));
              }}
              placeholder="Ex: 3007"
              className="w-20 px-2.5 py-1.5 text-xs font-mono font-bold tabular-nums text-center text-[#141923] dark:text-slate-100 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
            />

            <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#131924]">
              <button
                type="button"
                onClick={() => stepConsecutivePair('older')}
                disabled={!canStepOlder}
                aria-label="Par de concursos anterior"
                title="Par anterior"
                className="px-2 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => stepConsecutivePair('newer')}
                disabled={!canStepNewer}
                aria-label="Próximo par de concursos"
                title="Próximo par"
                className="px-2 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 border-l border-slate-200 dark:border-slate-800"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {!isLatestSelected && latestPair && (
              <button
                type="button"
                onClick={resetToLatestPair}
                className="text-xs font-semibold text-[#15803D] dark:text-emerald-400 hover:underline underline-offset-2 whitespace-nowrap"
              >
                Último ({latestPair.prev.concurso}→{latestPair.current.concurso})
              </button>
            )}
          </div>

          {drawA && drawB && comparison && comparison.repeated.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onHighlightGroup(
                    comparison.repeated,
                    `Repetidas ${drawA.concurso} × ${drawB.concurso} (${comparison.repeated.length} nº)`
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Ver na grade
              </button>
              <button
                type="button"
                onClick={() =>
                  onCopyText(
                    comparison.repeated.map(formatNum).join(' '),
                    `${comparison.repeated.length} repetida(s) de ${drawA.concurso} × ${drawB.concurso} copiadas.`
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copiar
              </button>
            </div>
          )}
        </div>

        {/* Comparison readout */}
        {!drawA || !drawB ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            Informe dois números de concurso válidos entre{' '}
            <strong className="font-mono text-[#141923] dark:text-slate-100">
              {allDraws[allDraws.length - 1].concurso}
            </strong>{' '}
            e{' '}
            <strong className="font-mono text-[#141923] dark:text-slate-100">
              {allDraws[0].concurso}
            </strong>
            .
          </p>
        ) : drawA.concurso === drawB.concurso ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            Selecione dois concursos diferentes para comparar as dezenas repetidas.
          </p>
        ) : (
          comparison && (
            <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                  <strong className="text-[#141923] dark:text-slate-100 font-mono">
                    Conc. {drawA.concurso}
                  </strong>{' '}
                  ({drawA.data}) ×{' '}
                  <strong className="text-[#141923] dark:text-slate-100 font-mono">
                    Conc. {drawB.concurso}
                  </strong>{' '}
                  ({drawB.data})
                </span>
                <span className="font-mono tabular-nums text-sm font-bold text-[#15803D] dark:text-emerald-400">
                  {comparison.repeated.length}{' '}
                  {comparison.repeated.length === 1
                    ? 'dezena repetida'
                    : 'dezenas repetidas'}
                </span>
              </div>

              {comparison.repeated.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Nenhuma dezena repetiu entre estes dois concursos (20 dezenas novas).
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {comparison.repeated.map((n) => (
                    <span
                      key={n}
                      className="inline-flex items-center justify-center w-8 h-7 rounded-[4px] bg-[#15803D] text-white font-mono text-xs font-bold tabular-nums"
                    >
                      {formatNum(n)}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                <span className="tabular-nums">
                  {comparison.onlyA.length} saíram só no {drawA.concurso} ·{' '}
                  {comparison.onlyB.length} novas no {drawB.concurso}
                </span>
                <button
                  type="button"
                  onClick={() => setShowUniqueNums((v) => !v)}
                  className="font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white underline underline-offset-2"
                >
                  {showUniqueNums ? 'Ocultar não repetidas' : 'Ver não repetidas'}
                </button>
              </div>

              {showUniqueNums && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  <div>
                    <span className="font-sans font-semibold text-slate-500 dark:text-slate-400 block mb-0.5">
                      Só no {drawA.concurso} ({comparison.onlyA.length}):
                    </span>
                    <span className="leading-relaxed">
                      {comparison.onlyA.map(formatNum).join(' ')}
                    </span>
                  </div>
                  <div>
                    <span className="font-sans font-semibold text-slate-500 dark:text-slate-400 block mb-0.5">
                      Novas no {drawB.concurso} ({comparison.onlyB.length}):
                    </span>
                    <span className="leading-relaxed">
                      {comparison.onlyB.map(formatNum).join(' ')}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )
        )}
      </div>

      {/* Detail row: Sequential table + Repeat distribution histogram */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
        {/* Left: Consecutive contest-to-contest table */}
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#141923] dark:text-slate-100">
              Concurso a concurso
            </h3>
            <span className="text-[11px] text-slate-400">
              Clique em uma linha para comparar acima
            </span>
          </div>

          <div className="max-h-[340px] overflow-y-auto border-y border-slate-200 dark:border-slate-800">
            <table className="w-full text-xs border-collapse font-mono tabular-nums">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 z-10 border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-1.5 pr-2 text-left font-medium whitespace-nowrap">
                    Sorteios
                  </th>
                  <th className="py-1.5 px-2 text-left font-medium whitespace-nowrap hidden sm:table-cell">
                    Data
                  </th>
                  <th className="py-1.5 px-2 text-right font-medium whitespace-nowrap">
                    Repetidas
                  </th>
                  <th className="py-1.5 pl-2 text-left font-medium">
                    Dezenas repetidas
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {visibleRows.map((row) => {
                  const isActive =
                    drawA?.concurso === row.prev.concurso &&
                    drawB?.concurso === row.current.concurso;
                  const c = row.repeated.length;
                  return (
                    <tr
                      key={row.current.concurso}
                      onClick={() => selectPair(row.prev.concurso, row.current.concurso)}
                      className={`cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#141923] dark:text-slate-100'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <td className="py-2 pr-2 font-semibold text-[#141923] dark:text-slate-100 whitespace-nowrap">
                        {row.prev.concurso} → {row.current.concurso}
                      </td>
                      <td className="py-2 px-2 font-sans text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap hidden sm:table-cell">
                        {row.current.data}
                      </td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">
                        <strong
                          className={
                            c >= 6
                              ? 'text-[#EA6A00] dark:text-orange-400'
                              : c >= 4
                                ? 'text-[#15803D] dark:text-emerald-400'
                                : 'text-[#141923] dark:text-slate-100'
                          }
                        >
                          {c}
                        </strong>
                        <span className="text-[10.5px] text-slate-400 font-sans ml-1">
                          rep.
                        </span>
                      </td>
                      <td className="py-2 pl-2 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        {row.repeated.length > 0 ? (
                          row.repeated.map(formatNum).join(' ')
                        ) : (
                          <span className="font-sans text-slate-400">nenhuma</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {transitions.length > 15 && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                Mostrando {visibleRows.length} de {transitions.length.toLocaleString('pt-BR')} transições
              </span>
              <button
                type="button"
                onClick={() => setShowAllRows((v) => !v)}
                className="font-semibold text-[#141923] dark:text-slate-100 hover:text-[#EA6A00] underline underline-offset-2"
              >
                {showAllRows
                  ? 'Mostrar 15 mais recentes'
                  : `Ver até ${Math.min(transitions.length, 200)} pares`}
              </button>
            </div>
          )}
        </div>

        {/* Right: Histogram of repeat counts */}
        <div className="lg:col-span-5 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#141923] dark:text-slate-100">
              Distribuição das repetições
            </h3>
            <span className="text-[11px] text-slate-400 font-mono tabular-nums">
              {stats.total.toLocaleString('pt-BR')} pares
            </span>
          </div>

          <div className="space-y-1.5 pt-0.5">
            {histRows.map((row) => {
              const isMode = row.count === stats.modeCount && row.freq > 0;
              const isCurrent =
                comparison !== null &&
                drawA !== null &&
                drawB !== null &&
                drawA.concurso !== drawB.concurso &&
                comparison.repeated.length === row.count;
              return (
                <div
                  key={row.count}
                  className="grid grid-cols-[50px_1fr_82px] items-center gap-2 text-[11px] font-mono tabular-nums"
                >
                  <span
                    className={`text-right ${
                      isMode || isCurrent
                        ? 'font-bold text-[#141923] dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {row.count} rep.
                  </span>
                  <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-[3px] overflow-hidden">
                    {row.freq > 0 && (
                      <div
                        className={`h-full rounded-[3px] transition-all ${
                          isCurrent
                            ? 'bg-[#15803D]'
                            : isMode
                              ? 'bg-[#EA6A00]'
                              : 'bg-slate-400'
                        }`}
                        style={{ width: `${Math.max(2, row.relWidth)}%` }}
                      />
                    )}
                  </div>
                  <span className="text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    <strong className="text-[#141923] dark:text-slate-100">{row.freq}</strong>{' '}
                    <span className="text-slate-400">
                      ({formatPct(row.freq, stats.total)})
                    </span>
                  </span>
                </div>
              );
            })}
          </div>

          <p className="text-[11px] text-slate-400 pt-1 leading-relaxed">
            A barra em <span className="text-[#15803D] dark:text-emerald-400 font-semibold">verde</span> marca a quantidade repetida do par selecionado acima. Na Lotomania, em média 4 dezenas se repetem de um sorteio para o seguinte.
          </p>
        </div>
      </div>
    </section>
  );
}
