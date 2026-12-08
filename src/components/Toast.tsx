import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastMessage } from '../types/lotomania';

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  const icon =
    toast.kind === 'success' ? (
      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
    ) : toast.kind === 'warning' ? (
      <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
    ) : (
      <Info className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
    );

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-18 md:bottom-6 right-4 left-4 md:left-auto z-50 flex justify-center md:justify-end pointer-events-none"
    >
      <div className="pointer-events-auto flex items-center gap-3 bg-[#141923] text-white text-sm font-medium px-4 py-3 rounded-lg shadow-lg border border-slate-700/80 max-w-md transition-opacity duration-150">
        {icon}
        <span className="leading-snug">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fechar aviso"
          className="ml-1 p-1 rounded text-slate-400 hover:text-white transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
