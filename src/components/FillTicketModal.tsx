import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import type { TicketFillItem } from '../types/lotomania';
import { formatNum } from '../utils/lotomania';

type RowDisplayMode = 'numbers' | 'grid';

interface FillTicketModalProps {
  items: TicketFillItem[];
  initialIndex?: number;
  onClose: () => void;
}

export function FillTicketModal({
  items,
  initialIndex = 0,
  onClose,
}: FillTicketModalProps) {
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, Math.min(items.length - 1, initialIndex))
  );
  const [displayMode, setDisplayMode] = useState<RowDisplayMode>('numbers');
  const [checkedByItem, setCheckedByItem] = useState<Record<string, number[]>>({});

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const current = items[activeIndex];
  const currentSet = useMemo(
    () => new Set(current?.nums ?? []),
    [current]
  );

  const rows = useMemo(() => {
    return Array.from({ length: 10 }, (_, r) => {
      const start = r * 10;
      const marked: number[] = [];
      for (let c = 0; c < 10; c++) {
        const n = start + c;
        if (currentSet.has(n)) marked.push(n);
      }
      return {
        index: r,
        label: `${formatNum(start)}–${formatNum(start + 9)}`,
        marked,
      };
    });
  }, [currentSet]);

  if (!current) return null;

  const checkedRows = new Set(checkedByItem[current.id] ?? []);
  const checkedNumsCount = rows.reduce(
    (acc, r) => (checkedRows.has(r.index) ? acc + r.marked.length : acc),
    0
  );
  const allRowsDone = checkedRows.size === 10;

  function toggleRow(rowIdx: number) {
    setCheckedByItem((prev) => {
      const curr = new Set(prev[current.id] ?? []);
      if (curr.has(rowIdx)) curr.delete(rowIdx);
      else curr.add(rowIdx);
      return { ...prev, [current.id]: Array.from(curr) };
    });
  }

  function resetCurrent() {
    setCheckedByItem((prev) => ({ ...prev, [current.id]: [] }));
  }

  function handlePrintCompact() {
    document.body.classList.add('printing-ticket-cards');
    const cleanup = () => {
      document.body.classList.remove('printing-ticket-cards');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    // Safety fallback if browser does not fire afterprint synchronously
    window.setTimeout(cleanup, 1500);
  }

  const accentText = current.isMirror ? 'text-[#1D4ED8] dark:text-blue-400' : 'text-[#B04A00] dark:text-orange-300';
  const accentBg = current.isMirror
    ? 'bg-[#1D4ED8] text-white border-[#1E40AF]'
    : 'bg-[#EA6A00] text-white border-[#C95800]';
  const accentSoft = current.isMirror
    ? 'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1E3A8A] dark:text-blue-100 border-[#BFDBFE] dark:border-blue-800/70'
    : 'bg-[#FFF4EB] dark:bg-orange-950/35 text-[#7C2D00] dark:text-orange-200 border-[#FED7AA] dark:border-orange-800/70';

  return (
    <>
      {/* Interactive Modal (screen only) */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="fill-ticket-title"
        className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-2xl max-h-[94vh] flex flex-col rounded-xl bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Guia para preencher volante físico
                {items.length > 1 && (
                  <span className="font-mono tabular-nums">
                    {' '}
                    · Cartão {activeIndex + 1} de {items.length}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 mt-0.5">
                <h2
                  id="fill-ticket-title"
                  className={`text-base sm:text-lg font-bold truncate ${accentText}`}
                >
                  {current.titulo}
                </h2>
                <span className="font-mono tabular-nums text-xs font-bold text-[#15803D] dark:text-emerald-400 whitespace-nowrap shrink-0">
                  {current.nums.length}{' '}
                  {current.nums.length === 1 ? 'dezena' : 'dezenas'}
                </span>
              </div>
              {current.subtitulo && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{current.subtitulo}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar guia de preenchimento"
              className="p-1.5 text-slate-400 hover:text-[#141923] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md shrink-0"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {/* Progress + view controls */}
          <div className="px-4 sm:px-6 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#141923] dark:text-slate-100">
              <span className={allRowsDone ? 'text-[#15803D] dark:text-emerald-400' : accentText}>
                {checkedRows.size}/10
              </span>{' '}
              <span className="font-sans font-normal text-slate-500 dark:text-slate-400">linhas</span>
              <span aria-hidden="true" className="text-slate-300 mx-1.5">
                ·
              </span>
              <span className={allRowsDone ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'}>
                {checkedNumsCount}/{current.nums.length}
              </span>{' '}
              <span className="font-sans font-normal text-slate-500 dark:text-slate-400">dezenas</span>
            </div>

            <div className="flex items-center gap-2">
              <div
                role="radiogroup"
                aria-label="Formato de exibição das linhas"
                className="inline-flex items-center p-0.5 bg-white dark:bg-[#131924] rounded-md border border-slate-200 dark:border-slate-800"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={displayMode === 'numbers'}
                  onClick={() => setDisplayMode('numbers')}
                  className={`px-2 py-1 text-[11px] font-semibold rounded whitespace-nowrap ${
                    displayMode === 'numbers'
                      ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923]'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Só marcadas
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={displayMode === 'grid'}
                  onClick={() => setDisplayMode('grid')}
                  className={`px-2 py-1 text-[11px] font-semibold rounded whitespace-nowrap ${
                    displayMode === 'grid'
                      ? 'bg-[#141923] dark:bg-slate-100 text-white dark:text-[#141923]'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  Posição 0–9
                </button>
              </div>

              {checkedRows.size > 0 && (
                <button
                  type="button"
                  onClick={resetCurrent}
                  title="Desmarcar todas as linhas"
                  className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={handlePrintCompact}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md whitespace-nowrap shrink-0"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                {items.length > 1 ? `Imprimir (${items.length})` : 'Imprimir'}
              </button>
            </div>
          </div>

          {/* Progress bar */}
          <div className="h-1 w-full bg-slate-100 dark:bg-slate-800 shrink-0" aria-hidden="true">
            <div
              className={`h-full transition-all duration-200 ${
                allRowsDone
                  ? 'bg-[#15803D]'
                  : current.isMirror
                    ? 'bg-[#1D4ED8]'
                    : 'bg-[#EA6A00]'
              }`}
              style={{ width: `${(checkedRows.size / 10) * 100}%` }}
            />
          </div>

          {/* Scrollable line-by-line body */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
            {rows.map((row) => {
              const done = checkedRows.has(row.index);
              return (
                <button
                  key={row.index}
                  type="button"
                  onClick={() => toggleRow(row.index)}
                  aria-pressed={done}
                  className={`w-full text-left px-4 sm:px-6 py-3 flex items-center gap-3 sm:gap-4 transition-colors ${
                    done
                      ? 'bg-[#F0FDF4]/80 dark:bg-emerald-950/35 opacity-60 hover:opacity-85'
                      : 'bg-white dark:bg-[#131924] hover:bg-slate-50 dark:hover:bg-slate-800/80'
                  }`}
                >
                  {/* Line check indicator */}
                  <span
                    aria-hidden="true"
                    className={`h-6 w-6 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      done
                        ? 'bg-[#15803D] border-[#166534] text-white'
                        : 'bg-white dark:bg-[#131924] border-slate-300 dark:border-slate-700 text-transparent'
                    }`}
                  >
                    <Check className="h-4 w-4 stroke-[3]" />
                  </span>

                  {/* Row label */}
                  <div className="w-16 sm:w-20 shrink-0 font-mono tabular-nums">
                    <div className="text-xs font-bold text-[#141923] dark:text-slate-100">{row.label}</div>
                    <div className="text-[10.5px] text-slate-400">
                      {row.marked.length} {row.marked.length === 1 ? 'nº' : 'nºs'}
                    </div>
                  </div>

                  {/* Numbers display */}
                  {displayMode === 'numbers' ? (
                    <div className="flex-1 flex flex-wrap gap-1.5 sm:gap-2 font-mono tabular-nums">
                      {row.marked.length === 0 ? (
                        <span className="text-xs font-sans text-slate-400 italic">
                          Nenhuma dezena nesta linha
                        </span>
                      ) : (
                        row.marked.map((n) => (
                          <span
                            key={n}
                            className={`px-2 sm:px-2.5 py-1 rounded-md border text-base sm:text-xl font-extrabold leading-none ${
                              done
                                ? 'bg-white dark:bg-[#131924] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 line-through'
                                : accentSoft
                            }`}
                          >
                            {formatNum(n)}
                          </span>
                        ))
                      )}
                    </div>
                  ) : (
                    <div className="flex-1 grid grid-cols-10 gap-1 font-mono tabular-nums">
                      {Array.from({ length: 10 }, (_, c) => {
                        const n = row.index * 10 + c;
                        const active = currentSet.has(n);
                        return (
                          <span
                            key={n}
                            className={`py-1.5 rounded border text-center text-xs sm:text-sm font-bold leading-none ${
                              active
                                ? done
                                  ? 'bg-[#15803D] text-white border-[#166534]'
                                  : accentBg
                                : 'bg-slate-50 dark:bg-slate-800/70 text-slate-300 border-slate-200/70 dark:border-slate-800/70'
                            }`}
                          >
                            {formatNum(n)}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Footer navigation */}
          <div className="px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
              Toque em cada linha assim que terminar de marcar no cartão de papel.
            </p>
            <div className="flex items-center gap-2 ml-auto w-full sm:w-auto justify-between sm:justify-end">
              {items.length > 1 && (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    disabled={activeIndex === 0}
                    onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 rounded-md"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex === items.length - 1}
                    onClick={() =>
                      setActiveIndex((i) => Math.min(items.length - 1, i + 1))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 rounded-md"
                  >
                    Próximo
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 text-xs font-semibold text-white dark:text-[#141923] bg-[#141923] dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white rounded-md whitespace-nowrap"
              >
                {allRowsDone ? 'Concluído' : 'Fechar'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Print-only compact ticket cards sheet */}
      <div className="ticket-print-sheet hidden p-4 bg-white text-black">
        <div className="pb-2 mb-3 border-b border-black flex items-baseline justify-between">
          <div className="text-sm font-bold">Sistema Lotomania — Cartões compactos</div>
          <div className="text-[10px]">
            {items.length} {items.length === 1 ? 'jogo' : 'jogos'} ·{' '}
            {new Date().toLocaleDateString('pt-BR')}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          {items.map((item, idx) => {
            const set = new Set(item.nums);
            return (
              <div
                key={item.id}
                className="border border-black p-2.5 print-break-inside-avoid"
              >
                <div className="flex items-baseline justify-between gap-2 pb-1.5 mb-1.5 border-b border-neutral-400">
                  <div className="text-xs font-bold truncate">
                    {idx + 1}. {item.titulo}
                  </div>
                  <div className="text-[10px] font-mono shrink-0">
                    {item.isMirror ? `ESPELHO · ${item.nums.length} nº` : `${item.nums.length} nº`}
                  </div>
                </div>
                <div className="grid grid-cols-10 gap-[2px] font-mono text-[9.5px]">
                  {Array.from({ length: 100 }, (_, n) => {
                    const marked = set.has(n);
                    return (
                      <div
                        key={n}
                        className={`text-center py-[3px] border leading-none ${
                          marked
                            ? 'bg-black text-white border-black font-bold'
                            : 'bg-white text-neutral-400 border-neutral-300'
                        }`}
                      >
                        {formatNum(n)}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
