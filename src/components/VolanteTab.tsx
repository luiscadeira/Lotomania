import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Dices,
  Download,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Grid2x2,
  History,
  Loader2,
  Lock,
  MessageCircle,
  Minus,
  MousePointerClick,
  Plus,
  RefreshCw,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DrawRecord,
  FechamentoPresetId,
  GeneratorFilters,
  GradeMode,
  SavedGameOrigin,
  TabId,
  TicketFillItem,
  VolanteBrushMode,
  VolanteSourceMeta,
} from '../types/lotomania';
import {
  BET_SIZE,
  FECHAMENTO_PRESETS,
  GRADE_OPTIONS,
  TOTAL_NUMBERS,
  buildGamesExportText,
  calcularEstatisticas,
  downloadTextFile,
  formatGameList,
  formatNum,
  getBorderEnds,
  getEspelho,
  getIdealStatRanges,
  getIndiceQuadranteGrade,
  getQuadrantsMetadata,
} from '../utils/lotomania';
import { GeneratorFiltersPanel } from './GeneratorFiltersPanel';
import { NumberMatrix } from './NumberMatrix';

const QUICK_TARGET_COUNTS = [50, 55, 60, 65, 70, 75, 80] as const;

const ORIGIN_CATEGORY_LABELS: Record<SavedGameOrigin, string> = {
  principal: 'Principal',
  espelho: 'Espelho',
  fechamento: 'Fechamento',
  manual: 'Manual',
};

interface VolanteTabProps {
  selected: Set<number>;
  targetCount: number;
  fixed: Set<number>;
  excluded: Set<number>;
  gradeMode: GradeMode;
  flaggedQuads: Set<number>;
  latestDraw: DrawRecord | null;
  isRefreshingLatestDraw: boolean;
  onRefreshLatestDraw: () => void;
  isLoadingLast5Draws?: boolean;
  onSelectLast5Draws?: () => void;
  onGenerateLast5Balanced50?: () => void;
  generatorFilters: GeneratorFilters;
  onChangeGeneratorFilters: (next: GeneratorFilters) => void;
  onChangeTargetCount: (next: number) => void;
  onTrimToTarget: () => void;
  onCellClick: (n: number, mode: VolanteBrushMode) => void;
  onClearLocks: () => void;
  onChangeGrade: (mode: GradeMode) => void;
  onToggleQuad: (q: number) => void;
  onSetAllQuads: (checked: boolean) => void;
  onGenerateInQuads: () => void;
  onGenerateBalanced: () => void;
  onCompleteRemaining: () => void;
  onInvertSelection: () => void;
  onClearVolante: () => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify?: (text: string, kind?: 'success' | 'info' | 'warning') => void;
  savedGamesCount: number;
  isCurrentSelectionSaved: boolean;
  sourceMeta: VolanteSourceMeta | null;
  onClearSourceMeta: () => void;
  onSaveGame: (
    titulo: string,
    nums: number[],
    origem: SavedGameOrigin,
    nota?: string
  ) => void;
  onSavePair: (
    principal: number[],
    espelho: number[],
    customMeta?: { titulo?: string; saveOrigin?: SavedGameOrigin; nota?: string }
  ) => void;
  onSendPoolToFechamento: (nums: number[], presetId: FechamentoPresetId) => void;
  onSendPoolToAlternativa?: (nums: number[]) => void;
  onGoToTab: (tab: TabId) => void;
  onGoToConferidor: () => void;
  onOpenTicketGuide: (items: TicketFillItem[], initialIndex?: number) => void;
}

export function VolanteTab({
  selected,
  targetCount,
  fixed,
  excluded,
  gradeMode,
  flaggedQuads,
  latestDraw,
  isRefreshingLatestDraw,
  onRefreshLatestDraw,
  isLoadingLast5Draws = false,
  onSelectLast5Draws,
  onGenerateLast5Balanced50,
  generatorFilters,
  onChangeGeneratorFilters,
  onChangeTargetCount,
  onTrimToTarget,
  onCellClick,
  onClearLocks,
  onChangeGrade,
  onToggleQuad,
  onSetAllQuads,
  onGenerateInQuads,
  onGenerateBalanced,
  onCompleteRemaining,
  onInvertSelection,
  onClearVolante,
  onCopyText,
  onNotify,
  savedGamesCount,
  isCurrentSelectionSaved,
  sourceMeta,
  onClearSourceMeta,
  onSaveGame,
  onSavePair,
  onSendPoolToFechamento,
  onSendPoolToAlternativa,
  onGoToTab,
  onGoToConferidor,
  onOpenTicketGuide,
}: VolanteTabProps) {
  const [brushMode, setBrushMode] = useState<VolanteBrushMode>('normal');
  const [showMirrorOverlay, setShowMirrorOverlay] = useState(false);
  const [showLastDrawMarks, setShowLastDrawMarks] = useState(false);
  const [hoveredQuad, setHoveredQuad] = useState<number | null>(null);
  const [showRowColCounts, setShowRowColCounts] = useState(true);
  const [showComplementMatrix, setShowComplementMatrix] = useState(false);
  const [targetInput, setTargetInput] = useState(String(targetCount));
  const [saveTitle, setSaveTitle] = useState(() => sourceMeta?.titulo ?? '');

  useEffect(() => {
    setTargetInput(String(targetCount));
  }, [targetCount]);

  useEffect(() => {
    setSaveTitle(sourceMeta?.titulo ?? '');
  }, [sourceMeta]);

  function commitTargetInput(raw: string) {
    const parsed = Number.parseInt(raw.replace(/\D/g, ''), 10);
    if (Number.isNaN(parsed)) {
      setTargetInput(String(targetCount));
      return;
    }
    const clamped = Math.max(1, Math.min(TOTAL_NUMBERS, parsed));
    onChangeTargetCount(clamped);
    setTargetInput(String(clamped));
  }

  const latestDrawSet = useMemo(
    () => (latestDraw ? new Set(latestDraw.dezenas) : null),
    [latestDraw]
  );

  const stats = useMemo(
    () => calcularEstatisticas(selected, latestDraw?.dezenas ?? null),
    [selected, latestDraw]
  );
  const quadrants = useMemo(
    () => getQuadrantsMetadata(gradeMode, selected),
    [gradeMode, selected]
  );
  const borderEnds = useMemo(() => getBorderEnds(gradeMode), [gradeMode]);

  const totalQuads = gradeMode * gradeMode;
  const hasPartialQuads = flaggedQuads.size > 0 && flaggedQuads.size < totalQuads;

  // Count how many usable numbers exist considering fixed + flagged quads minus excluded
  const availableInFlagged = useMemo(() => {
    const usable = new Set<number>();
    fixed.forEach((n) => {
      if (!excluded.has(n)) usable.add(n);
    });
    for (const q of quadrants) {
      if (flaggedQuads.has(q.index)) {
        for (const n of q.numbers) {
          if (!excluded.has(n)) usable.add(n);
        }
      }
    }
    return usable.size;
  }, [quadrants, flaggedQuads, fixed, excluded]);

  const selectedSorted = useMemo(
    () => Array.from(selected).sort((a, b) => a - b),
    [selected]
  );
  const complemento = useMemo(() => getEspelho(selected), [selected]);

  const principal = useMemo(
    () => (selected.size === BET_SIZE ? selectedSorted : []),
    [selected.size, selectedSorted]
  );
  const espelho = useMemo(
    () => (selected.size === BET_SIZE ? complemento : []),
    [selected.size, complemento]
  );

  const matchingFechamentos = useMemo(
    () => FECHAMENTO_PRESETS.filter((p) => p.dezenasCount === selected.size),
    [selected.size]
  );

  const idealRanges = useMemo(
    () => getIdealStatRanges(selected.size > 0 ? selected.size : targetCount),
    [selected.size, targetCount]
  );

  const ticketPair = useMemo<TicketFillItem[]>(() => {
    if (principal.length !== BET_SIZE) return [];
    const activeTitle = saveTitle.trim() || sourceMeta?.titulo;
    return [
      {
        id: 'volante-principal',
        titulo: activeTitle || 'Jogo 1 · Principal',
        subtitulo: sourceMeta
          ? `Origem: ${sourceMeta.origemLabel} · 50 dezenas`
          : 'Volante interativo · 50 dezenas',
        nums: principal,
        isMirror: sourceMeta?.saveOrigin === 'espelho',
      },
      {
        id: 'volante-espelho',
        titulo: activeTitle ? `Espelho — ${activeTitle}` : 'Jogo 2 · Aposta-Espelho',
        subtitulo: sourceMeta
          ? `Complemento (${sourceMeta.origemLabel}) · 50 dezenas`
          : 'Complemento do volante · 50 dezenas',
        nums: espelho,
        isMirror: true,
      },
    ];
  }, [principal, espelho, saveTitle, sourceMeta]);

  const progressPct = Math.min(100, (selected.size / Math.max(1, targetCount)) * 100);
  const remaining = Math.max(0, targetCount - selected.size);
  const excess = Math.max(0, selected.size - targetCount);
  const hasLocks = fixed.size > 0 || excluded.size > 0;

  const quadGridCols =
    gradeMode === 2
      ? 'grid-cols-2'
      : gradeMode === 3
        ? 'grid-cols-3'
        : gradeMode === 4
          ? 'grid-cols-4'
          : 'grid-cols-5';

  const currentGradeInfo = GRADE_OPTIONS.find((g) => g.mode === gradeMode)!;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.12fr_0.88fr] gap-6 items-start">
      {/* LEFT PANEL: INTERACTIVE VOLANTE + LOCKS + QUADRANTES */}
      <section
        aria-labelledby="volante-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3">
          <div>
            <h1
              id="volante-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Volante interativo
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Escolha quantas dezenas quiser (1 a 100), trave fixas ou exclua números.
            </p>
          </div>
          <div className="text-right font-mono tabular-nums shrink-0">
            <span
              className={`text-xl sm:text-2xl font-bold ${
                selected.size === targetCount
                  ? 'text-[#15803D] dark:text-emerald-400'
                  : selected.size > targetCount
                    ? 'text-[#1D4ED8] dark:text-blue-400'
                    : 'text-[#B04A00] dark:text-orange-300'
              }`}
            >
              {selected.size}
            </span>
            <span className="text-sm text-slate-400 font-medium"> / {targetCount}</span>
          </div>
        </div>

        {/* Hairline completion bar */}
        <div
          className="h-1 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mb-3.5"
          aria-hidden="true"
        >
          <div
            className={`h-full transition-transform duration-200 origin-left ${
              selected.size === targetCount
                ? 'bg-[#15803D]'
                : selected.size > targetCount
                  ? 'bg-[#1D4ED8]'
                  : 'bg-[#EA6A00]'
            }`}
            style={{ transform: `scaleX(${progressPct / 100})` }}
          />
        </div>

        {/* Loaded game origin & title banner */}
        {sourceMeta && (
          <div className="mb-3.5 px-3 py-2 rounded-lg bg-[#FFF8F1] dark:bg-orange-950/35 border border-[#FED7AA] dark:border-orange-800/70 flex items-center justify-between gap-2">
            <div className="min-w-0 text-xs leading-snug">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[#141923] dark:text-slate-100">
                <span className="font-semibold text-[#B04A00] dark:text-orange-300">
                  De: {sourceMeta.origemLabel}
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-semibold truncate">{sourceMeta.titulo}</span>
              </div>
              {sourceMeta.nota && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                  {sourceMeta.nota}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClearSourceMeta}
              title="Desvincular nome e origem deste jogo"
              aria-label="Desvincular origem"
              className="p-1 text-slate-400 hover:text-[#141923] dark:hover:text-white rounded-md shrink-0"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Target Total of Numbers Selector (1–100) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="volante-target-input"
              className="text-xs font-semibold text-[#141923] dark:text-slate-100 whitespace-nowrap"
            >
              Total de dezenas
            </label>
            <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] overflow-hidden">
              <button
                type="button"
                onClick={() => onChangeTargetCount(targetCount - 1)}
                disabled={targetCount <= 1}
                aria-label="Diminuir total de dezenas"
                className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-[#141923] dark:hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <input
                id="volante-target-input"
                type="text"
                inputMode="numeric"
                aria-label="Quantidade desejada de dezenas (1 a 100)"
                value={targetInput}
                onChange={(e) => {
                  const raw = e.target.value.replace(/\D/g, '').slice(0, 3);
                  setTargetInput(raw);
                  const parsed = Number.parseInt(raw, 10);
                  if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= TOTAL_NUMBERS) {
                    onChangeTargetCount(parsed);
                  }
                }}
                onBlur={() => commitTargetInput(targetInput)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitTargetInput(targetInput);
                    (e.currentTarget as HTMLInputElement).blur();
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    onChangeTargetCount(targetCount + 1);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    onChangeTargetCount(targetCount - 1);
                  }
                }}
                className="w-11 py-1 text-center font-mono tabular-nums text-xs font-bold text-[#141923] dark:text-slate-100 border-x border-slate-200 dark:border-slate-800 focus:outline-none focus:bg-[#FFF8F1] dark:focus:bg-orange-950/40"
              />
              <button
                type="button"
                onClick={() => onChangeTargetCount(targetCount + 1)}
                disabled={targetCount >= TOTAL_NUMBERS}
                aria-label="Aumentar total de dezenas"
                className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-[#141923] dark:hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Atalhos de total de dezenas"
            >
              {QUICK_TARGET_COUNTS.map((qty) => {
                const active = targetCount === qty;
                return (
                  <button
                    key={qty}
                    type="button"
                    onClick={() => onChangeTargetCount(qty)}
                    title={
                      qty === BET_SIZE
                        ? '50 dezenas (aposta oficial da Lotomania)'
                        : `Definir meta para ${qty} dezenas`
                    }
                    className={`px-2 py-1 rounded-md border font-mono tabular-nums text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#141923] border-[#141923] text-white'
                        : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 hover:text-[#141923] dark:hover:text-white'
                    }`}
                  >
                    {qty}
                  </button>
                );
              })}
            </div>
          </div>

          {excess > 0 ? (
            <button
              type="button"
              onClick={onTrimToTarget}
              className="text-xs font-semibold text-[#B04A00] dark:text-orange-300 hover:underline underline-offset-2 whitespace-nowrap shrink-0 tabular-nums"
            >
              Reduzir p/ {targetCount} (−{excess})
            </button>
          ) : (
            <span className="text-[11px] text-slate-400 hidden sm:inline whitespace-nowrap">
              {targetCount === BET_SIZE
                ? 'Padrão oficial · clique livre até 100'
                : 'Clique livre até 100 nº'}
            </span>
          )}
        </div>

        {/* Brush Mode Row: Marcar / Fixar / Excluir */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800/80">
          <div
            role="radiogroup"
            aria-label="Modo de clique no volante"
            className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 overflow-x-auto max-w-full"
          >
            <button
              type="button"
              role="radio"
              aria-checked={brushMode === 'normal'}
              onClick={() => setBrushMode('normal')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                brushMode === 'normal'
                  ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
              }`}
            >
              <MousePointerClick className="h-3.5 w-3.5" aria-hidden="true" />
              Marcar
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={brushMode === 'fixar'}
              onClick={() => setBrushMode('fixar')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                brushMode === 'fixar'
                  ? 'bg-[#9A3412] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#9A3412]'
              }`}
            >
              <Lock className="h-3 w-3" aria-hidden="true" />
              Fixar{fixed.size > 0 ? ` (${fixed.size})` : ''}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={brushMode === 'excluir'}
              onClick={() => setBrushMode('excluir')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                brushMode === 'excluir'
                  ? 'bg-[#991B1B] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#991B1B]'
              }`}
            >
              <Ban className="h-3 w-3" aria-hidden="true" />
              Excluir{excluded.size > 0 ? ` (${excluded.size})` : ''}
            </button>
          </div>

          {hasLocks ? (
            <button
              type="button"
              onClick={onClearLocks}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 underline underline-offset-2 whitespace-nowrap shrink-0"
            >
              Limpar travas ({fixed.size + excluded.size})
            </button>
          ) : (
            <span className="text-xs text-slate-400 hidden sm:inline">
              {brushMode === 'fixar'
                ? 'Toque para travar dezenas obrigatórias'
                : brushMode === 'excluir'
                  ? 'Toque para bloquear dezenas'
                  : 'Fixas sempre entram · Excluídas ficam fora'}
            </span>
          )}
        </div>

        {/* Compact Grade Switcher + Overlay toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div
            role="radiogroup"
            aria-label="Divisão da grade do volante"
            className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80 overflow-x-auto max-w-full"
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
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#EA6A00] ${
                    active
                      ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                  }`}
                >
                  {opt.mode === 2 ? '2×2' : `${opt.mode}×${opt.mode}`}
                  <span className="hidden sm:inline text-slate-400 font-normal ml-1">
                    ({opt.blocks})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            {latestDraw && (
              <button
                type="button"
                onClick={() => setShowLastDrawMarks((v) => !v)}
                aria-pressed={showLastDrawMarks}
                title={`Destacar as 20 dezenas de ${latestDraw.label}${latestDraw.data ? ` (${latestDraw.data})` : ''}`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  showLastDrawMarks
                    ? 'bg-[#15803D] border-[#166534] text-white'
                    : 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-700/70 text-[#15803D] dark:text-emerald-400 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50'
                }`}
              >
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                {latestDraw.concurso !== null
                  ? `Último (${latestDraw.concurso})`
                  : 'Último'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowMirrorOverlay((v) => !v)}
              aria-pressed={showMirrorOverlay}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1D4ED8] ${
                showMirrorOverlay
                  ? 'bg-[#EFF6FF] dark:bg-blue-950/40 border-[#93C5FD] text-[#1D4ED8] dark:text-blue-400'
                  : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              {showMirrorOverlay ? (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Espelho
            </button>

            <button
              type="button"
              onClick={() => setShowRowColCounts((v) => !v)}
              aria-pressed={showRowColCounts}
              title="Mostrar contagem por linha e coluna"
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#EA6A00] ${
                showRowColCounts
                  ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-[#141923] dark:text-slate-100'
                  : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
              }`}
            >
              <Grid2x2 className="h-3.5 w-3.5" aria-hidden="true" />
              Contadores
            </button>
          </div>
        </div>

        {/* 10×10 VOLANTE GRID */}
        <div className="w-full">
          <div
            className={`grid ${
              showRowColCounts
                ? 'grid-cols-10 sm:grid-cols-[repeat(10,1fr)_26px]'
                : 'grid-cols-10'
            } gap-[2px] sm:gap-[3px] p-1 sm:p-1.5 bg-slate-200/75 dark:bg-slate-700/75 rounded-lg border border-slate-300 dark:border-slate-700`}
          >
            {Array.from({ length: 10 }, (_, r) => (
              <div key={`row-frag-${r}`} className="contents">
                {Array.from({ length: 10 }, (_, c) => {
                  const n = r * 10 + c;
                  const isFixed = fixed.has(n);
                  const isExcluded = excluded.has(n);
                  const isSelected = selected.has(n);
                  const isInLastDraw =
                    showLastDrawMarks && (latestDrawSet?.has(n) ?? false);
                  const qIdx = getIndiceQuadranteGrade(n, gradeMode);
                  const isQuadFlagged = flaggedQuads.has(qIdx);
                  const isQuadHovered = hoveredQuad === qIdx;
                  const hasBorderR = borderEnds.has(c);
                  const hasBorderB = borderEnds.has(r);

                  let cellClasses =
                    'bg-white dark:bg-[#131924] text-[#1F2937] dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#EA6A00] hover:text-[#B04A00]';

                  if (isExcluded) {
                    cellClasses =
                      'bg-slate-200 dark:bg-slate-700 text-slate-400 border-slate-300 dark:border-slate-700 line-through decoration-[#991B1B]/80 decoration-2 hover:border-[#991B1B]';
                  } else if (isFixed) {
                    cellClasses =
                      'bg-[#9A3412] text-white border-[#7C2D12] ring-1 ring-inset ring-amber-200/80 hover:bg-[#7C2D12]';
                  } else if (isSelected) {
                    cellClasses =
                      'bg-[#EA6A00] text-white border-[#C95800] shadow-2xs hover:bg-[#C95800]';
                  } else if (showMirrorOverlay) {
                    cellClasses =
                      'bg-[#EFF6FF] dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-400 border-[#BFDBFE] dark:border-blue-800/70 hover:border-[#1D4ED8]';
                  } else if (hasPartialQuads) {
                    if (isQuadFlagged) {
                      cellClasses =
                        'bg-[#FFF8EB] dark:bg-orange-950/35 text-[#78350F] dark:text-amber-200 border-[#F59E0B]/70 hover:border-[#EA6A00]';
                    } else {
                      cellClasses =
                        'bg-slate-50 dark:bg-slate-800/70 text-slate-400 border-slate-200/80 dark:border-slate-800/80 hover:text-slate-700 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600';
                    }
                  }

                  const hoverRing = isQuadHovered
                    ? 'ring-2 ring-inset ring-[#EA6A00]/80 z-10'
                    : '';

                  const divR = hasBorderR ? 'border-r-[2.5px] border-r-slate-700 dark:border-r-slate-500' : '';
                  const divB = hasBorderB ? 'border-b-[2.5px] border-b-slate-700 dark:border-b-slate-500' : '';

                  const stateLabel = isExcluded
                    ? ', excluída'
                    : isFixed
                      ? ', fixa e selecionada'
                      : isSelected
                        ? ', selecionada'
                        : '';

                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => onCellClick(n, brushMode)}
                      aria-pressed={
                        brushMode === 'fixar'
                          ? isFixed
                          : brushMode === 'excluir'
                            ? isExcluded
                            : isSelected
                      }
                      aria-label={`Dezena ${formatNum(n)}, quadrante ${qIdx + 1}${stateLabel}${
                        isInLastDraw ? ', saiu no último concurso' : ''
                      }`}
                      className={`aspect-square min-h-[30px] sm:min-h-[40px] rounded-[4px] border font-mono tabular-nums font-bold text-[11px] sm:text-sm flex items-center justify-center transition-[background-color,border-color,color,transform] duration-100 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#141923] relative select-none ${cellClasses} ${hoverRing} ${divR} ${divB}`}
                    >
                      <span>{formatNum(n)}</span>
                      {isFixed && (
                        <Lock
                          className="hidden sm:block h-2.5 w-2.5 absolute top-0.5 right-0.5 opacity-90 pointer-events-none"
                          aria-hidden="true"
                        />
                      )}
                      {isInLastDraw && (
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-[2px] left-1.5 right-1.5 h-[2.5px] rounded-full ${
                            isSelected || isFixed ? 'bg-emerald-200' : 'bg-[#15803D]'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
                {showRowColCounts && (
                  <span
                    title={`Linha ${r} (${formatNum(r * 10)}–${formatNum(r * 10 + 9)}): ${
                      stats.rowCounts[r]
                    } selecionadas`}
                    className={`hidden sm:flex items-center justify-center font-mono tabular-nums text-[11px] font-semibold select-none ${
                      stats.rowCounts[r] === 10
                        ? 'text-[#B45309] dark:text-amber-400 font-bold'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {stats.rowCounts[r]}
                  </span>
                )}
              </div>
            ))}

            {showRowColCounts && (
              <>
                {stats.colCounts.map((count, c) => (
                  <span
                    key={`col-c-${c}`}
                    title={`Coluna ${c}: ${count} selecionadas`}
                    className={`hidden sm:flex items-center justify-center h-5 font-mono tabular-nums text-[11px] font-semibold select-none ${
                      count === 10 ? 'text-[#B45309] dark:text-amber-400 font-bold' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {count}
                  </span>
                ))}
                <span className="hidden sm:block h-5" aria-hidden="true" />
              </>
            )}
          </div>

          {/* Quiet text legend (zero pills) */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#EA6A00]" />
              Selecionada ({selected.size})
            </span>
            {fixed.size > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#9A3412]" />
                Fixa ({fixed.size})
              </span>
            )}
            {excluded.size > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-slate-200 dark:bg-slate-700 border border-slate-400 dark:border-slate-600" />
                Excluída ({excluded.size})
              </span>
            )}
            {showLastDrawMarks && latestDraw && (
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <span className="inline-block h-[3px] w-3 rounded-full bg-[#15803D]" />
                {latestDraw.label}
                {latestDraw.data ? ` (${latestDraw.data})` : ''}
              </span>
            )}
            {showMirrorOverlay && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#EFF6FF] dark:bg-blue-950/40 border border-[#93C5FD]" />
                Espelho ({TOTAL_NUMBERS - selected.size})
              </span>
            )}
            <span className="ml-auto hidden sm:inline text-slate-400">
              {currentGradeInfo.label} · {currentGradeInfo.shortDesc}
            </span>
          </div>
        </div>

        {/* Main Volante Actions */}
        <div className="flex items-center gap-2 mt-4 overflow-x-auto pb-1 max-w-full sm:overflow-visible sm:flex-wrap">
          <button
            type="button"
            onClick={onGenerateBalanced}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00] tabular-nums"
          >
            <Dices className="h-4 w-4" aria-hidden="true" />
            {targetCount === BET_SIZE
              ? 'Gerar equilibrado'
              : `Gerar ${targetCount} equilibradas`}
          </button>

          <button
            type="button"
            onClick={onCompleteRemaining}
            disabled={selected.size >= targetCount}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#141923] tabular-nums"
          >
            <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            Completar{remaining > 0 && remaining < targetCount ? ` (+${remaining})` : ''}
          </button>

          <button
            type="button"
            onClick={onInvertSelection}
            disabled={selected.size === 0 || selected.size >= TOTAL_NUMBERS}
            title={
              selected.size === BET_SIZE
                ? 'Trocar as 50 selecionadas pelas 50 do espelho'
                : `Trocar as ${selected.size} selecionadas pelas ${TOTAL_NUMBERS - selected.size} complementares`
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-[#1D4ED8] dark:text-blue-400 bg-[#EFF6FF] dark:bg-blue-950/40 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/55 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
            Inverter
          </button>

          {onSelectLast5Draws && (
            <button
              type="button"
              onClick={onSelectLast5Draws}
              disabled={isLoadingLast5Draws}
              title="Selecionar na grade todas as dezenas sorteadas nos últimos 5 concursos"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold text-[#15803D] dark:text-emerald-400 bg-[#F0FDF4] dark:bg-emerald-950/40 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#86EFAC] dark:border-emerald-700/70 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isLoadingLast5Draws ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <History className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Últimos 5 concursos
            </button>
          )}

          {onGenerateLast5Balanced50 && (
            <button
              type="button"
              onClick={onGenerateLast5Balanced50}
              disabled={isLoadingLast5Draws}
              title="Gerar 50 dezenas equilibradas: 33–35 dos últimos 5 concursos + 15–17 atrasadas há 5+ concursos (proporção real ~14 recentes + ~6 atrasadas)"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FDBA74] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isLoadingLast5Draws ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              50 nº (Últ. 5 + atrasadas)
            </button>
          )}

          <button
            type="button"
            onClick={onClearVolante}
            disabled={selected.size === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 hover:bg-red-50 dark:hover:bg-rose-950/45 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 sm:ml-auto focus-visible:outline-2 focus-visible:outline-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Limpar
          </button>
        </div>

        {/* Selected numbers live field with Copiar / WhatsApp / .txt */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <label
              htmlFor="volante-selected-numbers-field"
              className="text-xs font-semibold text-[#141923] dark:text-slate-100 tabular-nums"
            >
              Dezenas selecionadas na grade ({selectedSorted.length})
            </label>
            <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:overflow-visible sm:flex-wrap shrink-0">
              <button
                type="button"
                disabled={selectedSorted.length === 0}
                onClick={() =>
                  onCopyText(
                    formatGameList(selectedSorted),
                    `${selectedSorted.length} ${
                      selectedSorted.length === 1 ? 'dezena copiada.' : 'dezenas copiadas.'
                    }`
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                Copiar
              </button>
              <button
                type="button"
                disabled={selectedSorted.length === 0}
                onClick={() => {
                  const title =
                    saveTitle.trim() ||
                    sourceMeta?.titulo ||
                    (selectedSorted.length === BET_SIZE
                      ? 'Volante Lotomania (50 dezenas)'
                      : `Volante Lotomania (${selectedSorted.length} dezenas)`);
                  const waText = [
                    `*${title}*`,
                    ...(sourceMeta ? [`Origem: ${sourceMeta.origemLabel}`] : []),
                    `Dezenas (${selectedSorted.length}):`,
                    formatGameList(selectedSorted),
                  ].join('\n');
                  onCopyText(waText, 'Dezenas formatadas para WhatsApp copiadas.');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <MessageCircle className="h-3 w-3" aria-hidden="true" />
                WhatsApp
              </button>
              <button
                type="button"
                disabled={selectedSorted.length === 0}
                onClick={() => {
                  const title =
                    saveTitle.trim() ||
                    sourceMeta?.titulo ||
                    `Volante Lotomania (${selectedSorted.length} dezenas)`;
                  const content = buildGamesExportText(
                    'SISTEMA LOTOMANIA — VOLANTE INTERATIVO',
                    [
                      {
                        titulo: title,
                        nums: selectedSorted,
                        nota:
                          sourceMeta?.nota ??
                          (sourceMeta ? `Origem: ${sourceMeta.origemLabel}` : undefined),
                      },
                    ]
                  );
                  const filename = `lotomania-volante-${selectedSorted.length}n.txt`;
                  downloadTextFile(filename, content);
                  onNotify?.(`Arquivo ${filename} baixado.`, 'success');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                .txt
              </button>
              {onSendPoolToAlternativa && (
                <button
                  type="button"
                  disabled={selectedSorted.length < BET_SIZE}
                  onClick={() => onSendPoolToAlternativa(selectedSorted)}
                  title={
                    selectedSorted.length < BET_SIZE
                      ? 'Selecione de 50 a 100 dezenas para levar para a grade da Alternativa'
                      : `Levar estas ${selectedSorted.length} dezenas para a grade da Alternativa`
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  Grade Alternativa
                </button>
              )}
            </div>
          </div>

          <textarea
            id="volante-selected-numbers-field"
            readOnly
            rows={selectedSorted.length > 50 ? 4 : 3}
            value={selectedSorted.length > 0 ? formatGameList(selectedSorted) : ''}
            placeholder="Nenhuma dezena selecionada na grade ainda."
            onFocus={(e) => {
              if (selectedSorted.length > 0) e.currentTarget.select();
            }}
            aria-label="Dezenas selecionadas na grade do volante"
            className="w-full px-3 py-2 text-xs font-mono tabular-nums leading-relaxed bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#EA6A00] resize-none"
          />
        </div>

        {/* Save current selection directly to Meus Jogos */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (selectedSorted.length === 0) return;
            const defaultTitle =
              selectedSorted.length === BET_SIZE
                ? 'Jogo Principal (Volante)'
                : `Jogo do Volante (${selectedSorted.length} ${
                    selectedSorted.length === 1 ? 'dezena' : 'dezenas'
                  })`;
            const chosenTitle = saveTitle.trim() || sourceMeta?.titulo || defaultTitle;
            const chosenOrigin = sourceMeta?.saveOrigin ?? 'principal';
            onSaveGame(chosenTitle, selectedSorted, chosenOrigin, sourceMeta?.nota);
            if (!sourceMeta) {
              setSaveTitle('');
            }
          }}
          className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
              maxLength={80}
              placeholder={
                selected.size === BET_SIZE
                  ? 'Nome do jogo (opcional) · ex.: Aposta principal'
                  : `Nome do jogo (opcional) · ${selected.size} ${
                      selected.size === 1 ? 'dezena' : 'dezenas'
                    }`
              }
              aria-label="Nome opcional para salvar o jogo em Meus Jogos"
              className="flex-1 min-w-[180px] px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#15803D]"
            />
            <button
              type="submit"
              disabled={selected.size === 0}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed tabular-nums ${
                isCurrentSelectionSaved
                  ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#86EFAC] dark:border-emerald-700/70 text-[#15803D] dark:text-emerald-400'
                  : 'bg-[#15803D] hover:bg-[#166534] border-[#15803D] text-white'
              }`}
            >
              {isCurrentSelectionSaved ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
              )}
              {isCurrentSelectionSaved
                ? 'Salvo em Meus Jogos'
                : `Salvar jogo (${selected.size} nº)`}
            </button>
            <button
              type="button"
              onClick={() => onGoToTab('salvos')}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white underline underline-offset-2 whitespace-nowrap shrink-0 tabular-nums"
            >
              Meus Jogos ({savedGamesCount})
            </button>
          </div>
          {sourceMeta && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Origem:{' '}
              <span className="font-semibold text-[#141923] dark:text-slate-100">
                {sourceMeta.origemLabel}
              </span>{' '}
              · Categoria ao salvar:{' '}
              <span className="font-semibold text-[#141923] dark:text-slate-100">
                {ORIGIN_CATEGORY_LABELS[sourceMeta.saveOrigin]}
              </span>
            </p>
          )}
        </form>

        {/* Automatic generator filters */}
        <div className="mt-4">
          <GeneratorFiltersPanel
            filters={generatorFilters}
            hasLatestDraw={Boolean(latestDraw)}
            onChange={onChangeGeneratorFilters}
            compact
          />
          {targetCount !== BET_SIZE && generatorFilters.enabled && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
              Os filtros numéricos acima se aplicam ao padrão oficial de 50 dezenas; para{' '}
              {targetCount} dezenas o gerador usa equilíbrio proporcional de pares, metades e
              quadrantes.
            </p>
          )}
        </div>

        {/* QUADRANT SELECTOR SECTION */}
        <div className="border-t border-slate-200 dark:border-slate-800 mt-6 pt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100">
                Seleção por quadrantes
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {flaggedQuads.size} de {totalQuads} blocos marcados
                <span aria-hidden="true"> · </span>
                <span
                  className={
                    availableInFlagged < targetCount
                      ? 'text-[#B45309] dark:text-amber-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-300'
                  }
                >
                  {availableInFlagged} dezenas disponíveis
                </span>
                {availableInFlagged < targetCount && (
                  <span className="text-[#B45309] dark:text-amber-400"> (mínimo {targetCount})</span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-medium">
              <button
                type="button"
                onClick={() => onSetAllQuads(true)}
                className="text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white underline underline-offset-2 whitespace-nowrap shrink-0"
              >
                Marcar todos
              </button>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <button
                type="button"
                onClick={() => onSetAllQuads(false)}
                className="text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white underline underline-offset-2 whitespace-nowrap shrink-0"
              >
                Desmarcar todos
              </button>
            </div>
          </div>

          <div
            className={`grid ${quadGridCols} gap-1.5`}
            onMouseLeave={() => setHoveredQuad(null)}
          >
            {quadrants.map((q) => {
              const checked = flaggedQuads.has(q.index);
              return (
                <button
                  key={q.index}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onMouseEnter={() => setHoveredQuad(q.index)}
                  onFocus={() => setHoveredQuad(q.index)}
                  onBlur={() => setHoveredQuad(null)}
                  onClick={() => onToggleQuad(q.index)}
                  className={`flex items-center justify-between gap-1 px-2 py-2 rounded-md border text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#EA6A00] ${
                    checked
                      ? 'bg-[#FFF4EB] dark:bg-orange-950/35 border-[#EA6A00]/70 text-[#7C2D00] dark:text-orange-200'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1 min-w-0">
                    <span
                      aria-hidden="true"
                      className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                        checked
                          ? 'bg-[#EA6A00] border-[#EA6A00] text-white'
                          : 'bg-white dark:bg-[#131924] border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <span className="font-mono text-[11px] sm:text-xs font-bold truncate">
                      {q.label}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-[10px] sm:text-[11px] opacity-85 shrink-0">
                    {q.selected}/{q.total}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={onGenerateInQuads}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#141923] hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141923] tabular-nums"
              >
                Gerar {targetCount} nos blocos marcados
              </button>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Respeita fixas e excluídas · distribuição proporcional.
              </span>
            </div>
          </div>
        </section>

        {/* RIGHT PANEL: BALANCE + ADVANCED STATS + PRINCIPAL / ESPELHO */}
        <section
          aria-labelledby="analise-heading"
          className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
        >
          <div className="flex items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
            <h2
              id="analise-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Análise de equilíbrio
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {selected.size === targetCount
                ? targetCount === BET_SIZE
                  ? 'Jogo completo'
                  : `${targetCount} dezenas completas`
                : excess > 0
                  ? `+${excess} acima da meta`
                  : `Faltam ${remaining} nº`}
            </span>
          </div>

        {/* Core 2×2 hairline metrics (always 2 columns, mobile & desktop) */}
        <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800">
          <div className="py-3 pr-3 sm:py-3.5 sm:pr-5 border-b border-r border-slate-200 dark:border-slate-800 min-w-0">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
              Pares / Ímpares
            </div>
            <div className="mt-1 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
              {stats.pares} <span className="text-slate-300 font-normal">/</span>{' '}
              {stats.impares}
            </div>
            <div className="mt-1.5 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
              <div
                className="bg-[#EA6A00] h-full"
                style={{
                  width: `${stats.total > 0 ? (stats.pares / stats.total) * 100 : 50}%`,
                }}
              />
              <div
                className="bg-slate-400 h-full"
                style={{
                  width: `${stats.total > 0 ? (stats.impares / stats.total) * 100 : 50}%`,
                }}
              />
            </div>
            <div
              className={`mt-1.5 inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium leading-tight ${
                stats.paresOk ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#B45309] dark:text-amber-400'
              }`}
            >
              {stats.paresOk ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {stats.paresOk
                  ? 'Equilíbrio ideal'
                  : `Ideal: ${idealRanges.paresIdealLabel}`}
              </span>
            </div>
          </div>

          <div className="py-3 pl-3 sm:py-3.5 sm:pl-5 border-b border-slate-200 dark:border-slate-800 min-w-0">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
              Baixas <span className="hidden sm:inline">(00–49) </span>/ Altas
              <span className="hidden sm:inline"> (50–99)</span>
            </div>
            <div className="mt-1 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100">
              {stats.baixas} <span className="text-slate-300 font-normal">/</span>{' '}
              {stats.altas}
            </div>
            <div className="mt-1.5 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
              <div
                className="bg-[#EA6A00] h-full"
                style={{
                  width: `${stats.total > 0 ? (stats.baixas / stats.total) * 100 : 50}%`,
                }}
              />
              <div
                className="bg-slate-400 h-full"
                style={{
                  width: `${stats.total > 0 ? (stats.altas / stats.total) * 100 : 50}%`,
                }}
              />
            </div>
            <div
              className={`mt-1.5 inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium leading-tight ${
                stats.metadesOk ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#B45309] dark:text-amber-400'
              }`}
            >
              {stats.metadesOk ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {stats.metadesOk
                  ? 'Equilíbrio ideal'
                  : `Ideal: ${idealRanges.metadesIdealLabel}`}
              </span>
            </div>
          </div>

          <div className="py-3 pr-3 sm:py-3.5 sm:pr-5 border-r border-slate-200 dark:border-slate-800 min-w-0">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
              Quadrantes (Q1–Q4)
            </div>
            <div className="mt-1 font-mono tabular-nums text-xs sm:text-base font-bold text-[#141923] dark:text-slate-100 flex items-center gap-1 sm:gap-1.5">
              {stats.quadrantes.map((val, idx) => (
                <span key={idx} className="inline-flex items-center gap-1 sm:gap-1.5">
                  <span>{val}</span>
                  {idx < 3 && (
                    <span className="text-slate-300 font-normal" aria-hidden="true">
                      |
                    </span>
                  )}
                </span>
              ))}
            </div>
            <div
              className={`mt-1.5 inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium leading-tight ${
                stats.quadrantesOk ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#B45309] dark:text-amber-400'
              }`}
            >
              {stats.quadrantesOk ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {stats.quadrantesOk
                  ? 'Bem distribuídos'
                  : `Ideal: ${idealRanges.quadIdealLabel}`}
              </span>
            </div>
          </div>

          <div className="py-3 pl-3 sm:py-3.5 sm:pl-5 min-w-0">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
              Linhas / Col. cheias
            </div>
            <div className="mt-1 font-mono tabular-nums text-xs sm:text-base font-bold text-[#141923] dark:text-slate-100">
              {stats.linhasCheias} lin.{' '}
              <span className="text-slate-300 font-normal">/</span>{' '}
              {stats.colunasCheias} col.
            </div>
            <div
              className={`mt-1.5 inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium leading-tight ${
                stats.linhasOk ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#B45309] dark:text-amber-400'
              }`}
            >
              {stats.linhasOk ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {stats.linhasOk ? 'Sem padrões óbvios' : 'Linha/col. cheia'}
              </span>
            </div>
          </div>
        </div>

        {/* Advanced Lotomania Metrics (2×2 compact hairline strip) */}
        <div className="pt-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-[#141923] dark:text-slate-100 mb-1">
            Indicadores avançados
          </div>
          <div className="grid grid-cols-2">
            <div className="py-2.5 pr-3 sm:pr-5 border-b border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Moldura / Miolo</div>
              <div className="font-mono tabular-nums text-sm font-bold text-[#141923] dark:text-slate-100 mt-0.5">
                {stats.moldura} <span className="text-slate-300 font-normal">/</span>{' '}
                {stats.miolo}
              </div>
              <div
                className={`text-[11px] font-medium mt-0.5 ${
                  stats.molduraOk ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {stats.molduraOk
                  ? `Na média (${idealRanges.molduraMin}–${idealRanges.molduraMax})`
                  : `Média: ${idealRanges.molduraMin}–${idealRanges.molduraMax} mold.`}
              </div>
            </div>

            <div className="py-2.5 pl-3 sm:pl-5 border-b border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Números primos</div>
              <div className="font-mono tabular-nums text-sm font-bold text-[#141923] dark:text-slate-100 mt-0.5">
                {stats.primos}{' '}
                <span className="text-slate-400 text-xs font-normal">de 25</span>
              </div>
              <div
                className={`text-[11px] font-medium mt-0.5 ${
                  stats.primosOk ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {stats.primosOk
                  ? `Na média (${idealRanges.primosMin}–${idealRanges.primosMax})`
                  : `Média: ${idealRanges.primosMin}–${idealRanges.primosMax}`}
              </div>
            </div>

            <div className="py-2.5 pr-3 sm:pr-5 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Maior sequência</div>
              <div className="font-mono tabular-nums text-sm font-bold text-[#141923] dark:text-slate-100 mt-0.5">
                {stats.maiorSequencia} seguidos
              </div>
              <div
                className={`text-[11px] font-medium mt-0.5 tabular-nums ${
                  stats.sequenciaOk ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#B45309] dark:text-amber-400'
                }`}
              >
                {stats.paresConsecutivos} pares consec.
                {idealRanges.maxSequencia < TOTAL_NUMBERS &&
                  ` · ideal ≤ ${idealRanges.maxSequencia}`}
              </div>
            </div>

            <div className="py-2.5 pl-3 sm:pl-5 min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Soma das dezenas</div>
              <div className="font-mono tabular-nums text-sm font-bold text-[#141923] dark:text-slate-100 mt-0.5">
                {stats.soma.toLocaleString('pt-BR')}
              </div>
              <div
                className={`text-[11px] font-medium mt-0.5 ${
                  stats.somaOk ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {stats.somaOk
                  ? 'Faixa ideal'
                  : `Média: ${idealRanges.somaMin.toLocaleString('pt-BR')}–${idealRanges.somaMax.toLocaleString('pt-BR')}`}
              </div>
            </div>
          </div>

          {/* Repeats from latest draw */}
          <div className="py-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            {latestDraw && stats.repetidasUltimo !== null ? (
              <>
                <div className="text-slate-600 dark:text-slate-300 tabular-nums">
                  Repetidas ({latestDraw.label}
                  {latestDraw.data ? ` · ${latestDraw.data}` : ''}):{' '}
                  <strong
                    className={`font-mono ${
                      stats.repetidasOk ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#141923] dark:text-slate-100'
                    }`}
                  >
                    {stats.repetidasUltimo} / 20
                  </strong>
                  <span className="text-slate-400">
                    {' '}
                    · média {idealRanges.repetidasMin}–{idealRanges.repetidasMax}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowLastDrawMarks((v) => !v)}
                    className="text-xs font-medium text-[#15803D] dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    {showLastDrawMarks ? 'Ocultar marcação' : 'Ver no volante'}
                  </button>
                  <button
                    type="button"
                    onClick={onRefreshLatestDraw}
                    disabled={isRefreshingLatestDraw}
                    title="Verificar se já saiu um concurso mais novo"
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#141923] dark:hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isRefreshingLatestDraw ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Atualizar
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="text-slate-500 dark:text-slate-400">
                  {isRefreshingLatestDraw
                    ? 'Buscando último concurso oficial…'
                    : 'Repetidas do último concurso: nenhum carregado'}
                </span>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={onRefreshLatestDraw}
                    disabled={isRefreshingLatestDraw}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] dark:text-emerald-400 hover:underline disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isRefreshingLatestDraw ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Atualizar
                  </button>
                  <button
                    type="button"
                    onClick={onGoToConferidor}
                    className="text-xs font-semibold text-[#B04A00] dark:text-orange-300 hover:underline whitespace-nowrap shrink-0"
                  >
                    Conferidor
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* PRINCIPAL & APOSTA-ESPELHO OUTPUT */}
        <div className="pt-5">
          {principal.length === BET_SIZE ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100">
                  Aposta principal e espelho
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    const activeTitle = saveTitle.trim() || sourceMeta?.titulo;
                    onSavePair(
                      principal,
                      espelho,
                      activeTitle || sourceMeta
                        ? {
                            titulo: activeTitle,
                            saveOrigin: sourceMeta?.saveOrigin ?? 'principal',
                            nota: sourceMeta?.nota,
                          }
                        : undefined
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#EA6A00]"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Salvar par
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-xs sm:text-sm font-semibold text-[#141923] dark:text-slate-100">
                    Jogo 1 · Principal{' '}
                    <span className="font-mono tabular-nums font-bold text-[#15803D] dark:text-emerald-400">
                      {principal.length} dezenas
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenTicketGuide(ticketPair, 0)}
                      title="Abrir guia linha por linha para preencher o volante"
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <ClipboardCheck className="h-3 w-3" aria-hidden="true" />
                      Preencher
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(formatGameList(principal), 'Jogo Principal copiado.')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      Copiar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const chosenTitle =
                          saveTitle.trim() ||
                          sourceMeta?.titulo ||
                          'Jogo Principal (Volante)';
                        onSaveGame(
                          chosenTitle,
                          principal,
                          sourceMeta?.saveOrigin ?? 'principal',
                          sourceMeta?.nota
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                      Salvar
                    </button>
                  </div>
                </div>
                <NumberMatrix nums={principal} />
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-xs sm:text-sm font-semibold text-[#1D4ED8] dark:text-blue-400">
                    Jogo 2 · Aposta-Espelho{' '}
                    <span className="font-mono tabular-nums font-bold text-[#15803D] dark:text-emerald-400">
                      {espelho.length} dezenas
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenTicketGuide(ticketPair, 1)}
                      title="Abrir guia linha por linha para preencher o espelho"
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D4ED8] dark:text-blue-400 bg-[#EFF6FF] dark:bg-blue-950/40 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/55 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <ClipboardCheck className="h-3 w-3" aria-hidden="true" />
                      Preencher
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(formatGameList(espelho), 'Aposta-Espelho copiada.')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      Copiar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const baseTitle = saveTitle.trim() || sourceMeta?.titulo;
                        const mirrorTitle = baseTitle
                          ? `Espelho — ${baseTitle}`
                          : 'Aposta-Espelho (Volante)';
                        const mirrorNote = baseTitle
                          ? sourceMeta
                            ? `Espelho de ${baseTitle} (${sourceMeta.origemLabel})`
                            : `Espelho de ${baseTitle}`
                          : undefined;
                        onSaveGame(mirrorTitle, espelho, 'espelho', mirrorNote);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D4ED8] dark:text-blue-400 bg-[#EFF6FF] dark:bg-blue-950/40 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/55 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                      Salvar
                    </button>
                  </div>
                </div>
                <NumberMatrix nums={espelho} variant="mirror" />
              </div>
            </div>
          ) : selected.size > 0 ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100 tabular-nums">
                    Seleção atual{' '}
                    <span className="font-mono font-bold text-[#15803D] dark:text-emerald-400">
                      {selected.size} {selected.size === 1 ? 'dezena' : 'dezenas'}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {selected.size > BET_SIZE
                      ? 'Salve em Meus Jogos ou desdobre em apostas de 50 nº no Fechamento ou 19 pontos.'
                      : 'Você pode salvar este grupo em Meus Jogos ou completar para 50 nº (aposta oficial).'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        formatGameList(selectedSorted),
                        `${selected.size} dezenas copiadas.`
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    Copiar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onSaveGame(
                        saveTitle.trim() ||
                          sourceMeta?.titulo ||
                          `Jogo do Volante (${selected.size} ${
                            selected.size === 1 ? 'dezena' : 'dezenas'
                          })`,
                        selectedSorted,
                        sourceMeta?.saveOrigin ?? 'principal',
                        sourceMeta?.nota
                      )
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      isCurrentSelectionSaved
                        ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#15803D] dark:text-emerald-400 border border-[#86EFAC] dark:border-emerald-700/70'
                        : 'bg-[#15803D] hover:bg-[#166534] text-white'
                    }`}
                  >
                    {isCurrentSelectionSaved ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                    )}
                    {isCurrentSelectionSaved ? 'Salvo' : 'Salvar'}
                  </button>
                  {remaining > 0 && (
                    <button
                      type="button"
                      onClick={onCompleteRemaining}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
                    >
                      <Shuffle className="h-3 w-3" aria-hidden="true" />
                      Completar (+{remaining})
                    </button>
                  )}
                  {excess > 0 && (
                    <button
                      type="button"
                      onClick={onTrimToTarget}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
                    >
                      Reduzir p/ {targetCount}
                    </button>
                  )}
                </div>
              </div>

              <NumberMatrix nums={selectedSorted} />

              {/* Direct actions for custom pool */}
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                {matchingFechamentos.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSendPoolToFechamento(selectedSorted, preset.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#141923] hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums"
                  >
                    Fechar em {preset.jogosCount} jogos
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ))}
                {selected.size > BET_SIZE && matchingFechamentos.length === 0 && (
                  <button
                    type="button"
                    onClick={() => onGoToTab('fechamento')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Fechamento
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                {selected.size >= BET_SIZE && (
                  <button
                    type="button"
                    onClick={() => onGoToTab('pontos19')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    19 pontos
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                {selected.size >= BET_SIZE && onSendPoolToAlternativa && (
                  <button
                    type="button"
                    onClick={() => onSendPoolToAlternativa(selectedSorted)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Grade Alternativa
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onGoToTab('analisador')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Analisar grupo
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                {complemento.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowComplementMatrix((v) => !v)}
                    className="ml-auto text-xs font-medium text-[#1D4ED8] dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 tabular-nums"
                  >
                    {showComplementMatrix
                      ? 'Ocultar complemento'
                      : `Ver complemento (${complemento.length})`}
                  </button>
                )}
              </div>

              {showComplementMatrix && complemento.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="text-xs sm:text-sm font-semibold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
                      Complemento{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        ({complemento.length}{' '}
                        {complemento.length === 1 ? 'dezena' : 'dezenas'} fora)
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(
                            formatGameList(complemento),
                            `Complemento (${complemento.length} dezenas) copiado.`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copiar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSaveGame(
                            `Complemento (${complemento.length} ${
                              complemento.length === 1 ? 'dezena' : 'dezenas'
                            })`,
                            complemento,
                            'espelho'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D4ED8] dark:text-blue-400 bg-[#EFF6FF] dark:bg-blue-950/40 hover:bg-[#DBEAFE] dark:hover:bg-blue-900/55 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                        Salvar
                      </button>
                    </div>
                  </div>
                  <NumberMatrix nums={complemento} variant="mirror" />
                </div>
              )}
            </div>
          ) : (
            <div className="py-10 text-center">
              <p className="text-sm font-semibold text-[#141923] dark:text-slate-100 tabular-nums">
                Nenhuma dezena marcada (meta: {targetCount})
              </p>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                Clique nas dezenas do volante (de 1 a 100) ou gere automaticamente conforme o
                total escolhido.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={onGenerateBalanced}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums"
                >
                  <Dices className="h-3.5 w-3.5" aria-hidden="true" />
                  Gerar {targetCount} equilibradas
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
