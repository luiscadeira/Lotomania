import { formatNum } from '../utils/lotomania';

interface NumberMatrixProps {
  nums: number[];
  variant?: 'default' | 'mirror' | 'alternativa';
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
      className={`grid ${gridCols} border-t border-l border-slate-200 rounded-[4px] overflow-hidden bg-white`}
    >
      {nums.map((n) => {
        const isHit = highlights?.has(n) ?? false;
        let cellTone = 'text-[#141923] bg-white';
        if (isHit) {
          cellTone = 'bg-[#15803D] text-white font-bold';
        } else if (variant === 'mirror') {
          cellTone = 'bg-[#F5F8FF] text-[#1D4ED8]';
        } else if (variant === 'alternativa') {
          cellTone = 'bg-[#F0FDFA] text-[#0F766E]';
        }

        return (
          <span
            key={n}
            className={`font-mono tabular-nums font-semibold text-center border-r border-b border-slate-200 select-all ${paddingClass} ${cellTone}`}
          >
            {formatNum(n)}
          </span>
        );
      })}
    </div>
  );
}
