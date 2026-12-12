import { formatNum } from '../utils/lotomania';

interface NumberMatrixProps {
  nums: number[];
  variant?: 'default' | 'mirror' | 'alternativa' | 'winner' | 'muted';
  highlights?: Set<number>;
  columns?: 5 | 10;
  dense?: boolean;
}

export function NumberMatrix({
  nums,
  variant = 'default',
  highlights,
  columns = 10,
  dense = false,
}: NumberMatrixProps) {
  const gridCols = columns === 5 ? 'grid-cols-5' : 'grid-cols-10';
  const paddingClass = dense ? 'py-1 text-[11px] sm:text-xs' : 'py-1.5 text-xs sm:text-[13px]';

  return (
    <div
      className={`grid ${gridCols} border-t border-l border-slate-200 dark:border-slate-800 rounded-[4px] overflow-hidden bg-white dark:bg-[#131924]`}
    >
      {nums.map((n) => {
        const isHit = highlights?.has(n) ?? false;
        let cellTone = 'text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924]';
        if (isHit) {
          cellTone =
            variant === 'muted'
              ? 'bg-slate-300 dark:bg-slate-600 text-[#141923] dark:text-slate-100 font-bold'
              : 'bg-[#15803D] text-white font-bold';
        } else if (variant === 'winner') {
          cellTone = 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#166534] dark:text-emerald-300';
        } else if (variant === 'muted') {
          cellTone = 'bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400';
        } else if (variant === 'mirror') {
          cellTone = 'bg-[#F5F8FF] dark:bg-blue-950/35 text-[#1D4ED8] dark:text-blue-400';
        } else if (variant === 'alternativa') {
          cellTone = 'bg-[#F0FDFA] dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-400';
        }

        return (
          <span
            key={n}
            className={`font-mono tabular-nums font-semibold text-center border-r border-b border-slate-200 dark:border-slate-800 select-all ${paddingClass} ${cellTone}`}
          >
            {formatNum(n)}
          </span>
        );
      })}
    </div>
  );
}
