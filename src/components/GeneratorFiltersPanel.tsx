import { useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import type { GeneratorFilters } from '../types/lotomania';
import {
  DEFAULT_GENERATOR_FILTERS,
  STRICT_GENERATOR_FILTERS,
} from '../utils/lotomania';

interface GeneratorFiltersPanelProps {
  filters: GeneratorFilters;
  hasLatestDraw: boolean;
  onChange: (next: GeneratorFilters) => void;
  compact?: boolean;
}

function clampInt(val: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(val, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function GeneratorFiltersPanel({
  filters,
  hasLatestDraw,
  onChange,
  compact = false,
}: GeneratorFiltersPanelProps) {
  const [open, setOpen] = useState(false);

  const summary = filters.enabled
    ? `Pares ${filters.paresMin}–${filters.paresMax} · Soma ${filters.somaMin}–${filters.somaMax} · Mold. ${filters.molduraMin}–${filters.molduraMax} · Seq. ≤ ${filters.maxSequencia}${
        filters.useRepetidas && hasLatestDraw
          ? ` · Rep. ${filters.repetidasMin}–${filters.repetidasMax}`
          : ''
      }`
    : 'Desativados';

  return (
    <div className={`${compact ? 'pt-3 border-t border-slate-200 dark:border-slate-800' : 'py-3 border-y border-slate-200 dark:border-slate-800'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 select-none shrink-0">
            <input
              type="checkbox"
              checked={filters.enabled}
              onChange={(e) => {
                const checked = e.target.checked;
                onChange({ ...filters, enabled: checked });
                if (checked) setOpen(true);
              }}
              className="h-4 w-4 accent-[#EA6A00] rounded"
            />
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#EA6A00] dark:text-orange-400" aria-hidden="true" />
            Filtros automáticos
          </label>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate hidden sm:inline">
            {summary}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white whitespace-nowrap shrink-0"
        >
          {open ? 'Ocultar faixas' : 'Configurar'}
          {open ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {open && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">Perfis rápidos:</span>
            <button
              type="button"
              onClick={() =>
                onChange({ ...DEFAULT_GENERATOR_FILTERS, enabled: true })
              }
              className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700 text-[#141923] dark:text-slate-100 font-medium"
            >
              Padrão equilibrado
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...STRICT_GENERATOR_FILTERS,
                  useRepetidas: hasLatestDraw,
                })
              }
              className="px-2 py-0.5 rounded border border-[#FED7AA] dark:border-orange-800/70 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 text-[#B04A00] dark:text-orange-300 font-medium"
            >
              Rigoroso
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_GENERATOR_FILTERS, enabled: false })}
              className="px-2 py-0.5 text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white"
            >
              Desativar
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
            {/* Pares */}
            <div>
              <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Pares (0–50)
              </div>
              <div className="flex items-center gap-1 font-mono tabular-nums">
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={filters.paresMin}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      paresMin: clampInt(e.target.value, 0, 50, 23),
                    })
                  }
                  aria-label="Mínimo de pares"
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={filters.paresMax}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      paresMax: clampInt(e.target.value, 0, 50, 27),
                    })
                  }
                  aria-label="Máximo de pares"
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
              </div>
            </div>

            {/* Soma */}
            <div>
              <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Soma total
              </div>
              <div className="flex items-center gap-1 font-mono tabular-nums">
                <input
                  type="number"
                  step={50}
                  min={1225}
                  max={3725}
                  value={filters.somaMin}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      somaMin: clampInt(e.target.value, 1225, 3725, 2250),
                    })
                  }
                  aria-label="Soma mínima"
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="number"
                  step={50}
                  min={1225}
                  max={3725}
                  value={filters.somaMax}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      somaMax: clampInt(e.target.value, 1225, 3725, 2700),
                    })
                  }
                  aria-label="Soma máxima"
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
              </div>
            </div>

            {/* Moldura */}
            <div>
              <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Moldura (0–36)
              </div>
              <div className="flex items-center gap-1 font-mono tabular-nums">
                <input
                  type="number"
                  min={0}
                  max={36}
                  value={filters.molduraMin}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      molduraMin: clampInt(e.target.value, 0, 36, 15),
                    })
                  }
                  aria-label="Mínimo na moldura"
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="number"
                  min={0}
                  max={36}
                  value={filters.molduraMax}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      molduraMax: clampInt(e.target.value, 0, 36, 21),
                    })
                  }
                  aria-label="Máximo na moldura"
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
              </div>
            </div>

            {/* Maior sequência */}
            <div>
              <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Máx. seguidos
              </div>
              <div className="flex items-center gap-1.5 font-mono tabular-nums">
                <span className="text-slate-400">≤</span>
                <input
                  type="number"
                  min={2}
                  max={15}
                  value={filters.maxSequencia}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      maxSequencia: clampInt(e.target.value, 2, 15, 6),
                    })
                  }
                  aria-label="Máximo de dezenas seguidas"
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
              </div>
            </div>

            {/* Repetidas do último */}
            <div className="col-span-2 sm:col-span-1">
              <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1 select-none">
                <input
                  type="checkbox"
                  disabled={!hasLatestDraw}
                  checked={filters.useRepetidas && hasLatestDraw}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      useRepetidas: e.target.checked,
                    })
                  }
                  className="h-3.5 w-3.5 accent-[#EA6A00] rounded"
                />
                Rep. último
              </label>
              <div className="flex items-center gap-1 font-mono tabular-nums">
                <input
                  type="number"
                  min={0}
                  max={20}
                  disabled={!hasLatestDraw || !filters.useRepetidas}
                  value={filters.repetidasMin}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      repetidasMin: clampInt(e.target.value, 0, 20, 8),
                    })
                  }
                  aria-label="Mínimo de repetidas do último concurso"
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs disabled:opacity-45 focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  disabled={!hasLatestDraw || !filters.useRepetidas}
                  value={filters.repetidasMax}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      enabled: true,
                      repetidasMax: clampInt(e.target.value, 0, 20, 12),
                    })
                  }
                  aria-label="Máximo de repetidas do último concurso"
                  className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded text-xs disabled:opacity-45 focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            Quando não for possível atingir 100% das faixas (por exemplo, com muitas travas), o gerador seleciona a combinação mais próxima.
          </p>
        </div>
      )}
    </div>
  );
}
