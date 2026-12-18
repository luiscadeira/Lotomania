import { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  onInstalled?: () => void;
}

export function PWAInstallButton({ onInstalled }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  async function handleInstallClick() {
    if (isInstallable) {
      const accepted = await install();
      if (accepted && onInstalled) onInstalled();
      return;
    }
    setShowGuide(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-300 dark:border-slate-700 hover:border-[#EA6A00] hover:text-[#B04A00] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#EA6A00]"
      >
        {isInstallable ? (
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {isIOS ? 'Instalar no iPhone' : 'Instalar app'}
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-white dark:bg-[#131924] p-6 border border-slate-200 dark:border-slate-800 shadow-xl text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h2
                id="pwa-guide-title"
                className="text-base font-bold text-[#141923] dark:text-slate-100"
              >
                {isIOS
                  ? 'Instalar no iPhone ou iPad'
                  : 'Instalar na tela inicial'}
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Fechar instruções"
                className="p-1 text-slate-400 hover:text-[#141923] dark:hover:text-white rounded-md"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
                <li>
                  Toque no botão <strong className="text-[#141923] dark:text-slate-100">Compartilhar</strong>{' '}
                  <Share className="inline h-3.5 w-3.5 -mt-0.5 text-slate-700 dark:text-slate-200" aria-hidden="true" />{' '}
                  na barra do Safari.
                </li>
                <li>
                  Role para baixo e toque em{' '}
                  <strong className="text-[#141923] dark:text-slate-100">Adicionar à Tela de Início</strong>.
                </li>
                <li>
                  Confirme tocando em <strong className="text-[#141923] dark:text-slate-100">Adicionar</strong>.
                </li>
              </ol>
            ) : (
              <ol className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
                <li>
                  Abra o menu do navegador (ícone de três pontos ou ícone de instalação na barra de endereços).
                </li>
                <li>
                  Selecione <strong className="text-[#141923] dark:text-slate-100">Instalar aplicativo</strong> ou{' '}
                  <strong className="text-[#141923] dark:text-slate-100">Adicionar à tela inicial</strong>.
                </li>
              </ol>
            )}

            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Depois de instalado, o gerador, os fechamentos, seus jogos salvos e o conferidor funcionam mesmo sem internet.
            </p>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-lg bg-[#141923] dark:bg-slate-100 py-2 text-sm font-semibold text-white dark:text-[#141923] hover:bg-slate-800 dark:hover:bg-white transition-colors"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-16 md:bottom-5 left-4 z-40 inline-flex items-center gap-2 rounded-lg bg-[#92400E] px-3 py-2 text-xs font-medium text-white shadow-md"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Modo offline — usando dados locais</span>
    </div>
  );
}
