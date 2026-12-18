import { useMemo, useRef, useState } from 'react';
import { FileJson, MessageSquareText, Upload, X } from 'lucide-react';
import type { LotomaniaBackupPayload, ParsedTextGame } from '../utils/backup';
import { parseBackupJSON, parseGamesFromText } from '../utils/backup';
import { BET_SIZE, formatNum } from '../utils/lotomania';

type ImportMode = 'texto' | 'backup';

interface ImportBackupModalProps {
  onImportTextGames: (games: ParsedTextGame[]) => void;
  onRestoreBackup: (payload: LotomaniaBackupPayload, replaceExisting: boolean) => void;
  onClose: () => void;
}

export function ImportBackupModal({
  onImportTextGames,
  onRestoreBackup,
  onClose,
}: ImportBackupModalProps) {
  const [mode, setMode] = useState<ImportMode>('texto');
  const [rawText, setRawText] = useState('');
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupPreview, setBackupPreview] = useState<LotomaniaBackupPayload | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const detectedGames = useMemo(
    () => (mode === 'texto' && rawText.trim() ? parseGamesFromText(rawText) : []),
    [mode, rawText]
  );

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    setBackupPreview(null);

    if (file.size > 2 * 1024 * 1024) {
      setBackupError('Arquivo muito grande (limite de 2 MB).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.json')) {
        const res = parseBackupJSON(content);
        if (!res.ok) {
          setBackupError(res.error);
        } else {
          setBackupPreview(res.data);
        }
      } else {
        // .txt or .csv — switch straight to text preview
        setRawText(content);
        setMode('texto');
      }
    };
    reader.onerror = () => {
      setBackupError('Não foi possível ler o arquivo selecionado.');
    };
    reader.readAsText(file, 'utf-8');
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2
            id="import-modal-title"
            className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100"
          >
            Importar jogos ou restaurar backup
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar importador"
            className="p-1 text-slate-400 hover:text-[#141923] dark:hover:text-white rounded-md"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 pt-4">
          <div
            role="tablist"
            aria-label="Modo de importação"
            className="grid grid-cols-2 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'texto'}
              onClick={() => setMode('texto')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                mode === 'texto'
                  ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
              Colar do WhatsApp / texto
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'backup'}
              onClick={() => setMode('backup')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                mode === 'backup'
                  ? 'bg-white dark:bg-[#131924] text-[#141923] dark:text-slate-100 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
              }`}
            >
              <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
              Arquivo de backup (.json)
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {mode === 'texto' ? (
            <>
              <div>
                <label
                  htmlFor="import-text-area"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  Cole mensagens do WhatsApp, arquivos .txt/.csv ou listas (5 a 100 dezenas por jogo)
                </label>
                <textarea
                  id="import-text-area"
                  rows={6}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={`Exemplo:\n*1. Jogo Principal*\n00 02 04 07 09 ... (50, 60, 70 ou até 100 dezenas)\n\n*2. Grupo 65 nº*\n01,03,05,06,08,...`}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none resize-y"
                />
              </div>

              {rawText.trim().length > 0 && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                  <div className="text-xs font-semibold text-[#141923] dark:text-slate-100 tabular-nums">
                    {detectedGames.length > 0 ? (
                      <>
                        {detectedGames.length} jogo{detectedGames.length === 1 ? '' : 's'}{' '}
                        identificado{detectedGames.length === 1 ? '' : 's'}
                        {detectedGames.length === 1 && (
                          <span className="font-mono font-bold text-[#15803D] dark:text-emerald-400">
                            {' '}
                            · {detectedGames[0].nums.length}{' '}
                            {detectedGames[0].nums.length === 1 ? 'dezena' : 'dezenas'}
                          </span>
                        )}
                        :
                      </>
                    ) : (
                      'Nenhum jogo válido identificado ainda (informe ao menos 5 dezenas de 00 a 99 por jogo).'
                    )}
                  </div>
                  {detectedGames.length > 0 && (
                    <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 border-y border-slate-100 dark:border-slate-800/80">
                      {detectedGames.slice(0, 20).map((g, idx) => (
                        <div key={`${g.titulo}-${idx}`} className="py-1.5 text-xs">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-semibold text-[#141923] dark:text-slate-100 truncate">
                              {idx + 1}. {g.titulo}
                            </span>
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                              {g.nums.length > BET_SIZE && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded border bg-[#CCFBF1] dark:bg-teal-900/45 text-[#115E59] dark:text-teal-300 border-[#99F6E4] dark:border-teal-700/70">
                                  Alternativa
                                </span>
                              )}
                              <span className="font-mono font-bold text-[#15803D] dark:text-emerald-400 tabular-nums">
                                {g.nums.length}{' '}
                                {g.nums.length === 1 ? 'dezena' : 'dezenas'}
                              </span>
                            </span>
                          </div>
                          <div className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                            {g.nums.slice(0, 14).map(formatNum).join(' ')}
                            {g.nums.length > 14 ? ' …' : ''}
                          </div>
                          {g.duplicatesRemoved && g.duplicatesRemoved > 0 && (
                            <div className="text-[10.5px] font-medium text-[#B45309] dark:text-amber-400 mt-0.5 tabular-nums">
                              {g.duplicatesRemoved}{' '}
                              {g.duplicatesRemoved === 1
                                ? 'dezena repetida ignorada'
                                : 'dezenas repetidas ignoradas'}
                            </div>
                          )}
                        </div>
                      ))}
                      {detectedGames.length > 20 && (
                        <div className="py-1.5 text-[11px] text-slate-400">
                          + {detectedGames.length - 20} jogo(s) adicionais
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-6 text-center bg-slate-50/70 dark:bg-slate-800/60">
                <Upload className="h-6 w-6 text-slate-400 mx-auto" aria-hidden="true" />
                <p className="text-xs sm:text-sm font-semibold text-[#141923] dark:text-slate-100 mt-2">
                  Selecione um arquivo de backup (.json) ou lista (.txt / .csv)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Restaura jogos salvos, histórico de concursos, travas e registros de bolão.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.txt,.csv,application/json,text/plain,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 px-4 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-300 dark:border-slate-700 hover:border-[#EA6A00] rounded-lg transition-colors"
                >
                  Escolher arquivo
                </button>
              </div>

              {backupError && (
                <p role="alert" className="text-xs font-medium text-red-700 dark:text-rose-300">
                  {backupError}
                </p>
              )}

              {backupPreview && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3 text-xs">
                  <div className="font-bold text-[#15803D] dark:text-emerald-400">
                    Backup válido carregado:
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    <div>
                      Jogos salvos: <strong>{backupPreview.savedGames.length}</strong>
                    </div>
                    <div>
                      Bolões: <strong>{backupPreview.boloes.length}</strong>
                    </div>
                    <div>
                      Concursos salvos: <strong>{backupPreview.drawHistory.length}</strong>
                    </div>
                    <div>
                      Travas:{' '}
                      <strong>
                        {backupPreview.fixed.length}F / {backupPreview.excluded.length}E
                      </strong>
                    </div>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 select-none pt-1">
                    <input
                      type="checkbox"
                      checked={replaceExisting}
                      onChange={(e) => setReplaceExisting(e.target.checked)}
                      className="h-4 w-4 accent-[#EA6A00] rounded mt-0.5"
                    />
                    <span>
                      Substituir os dados atuais (se desmarcado, apenas mescla sem duplicar jogos)
                    </span>
                  </label>
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white"
          >
            Cancelar
          </button>

          {mode === 'texto' ? (
            <button
              type="button"
              disabled={detectedGames.length === 0}
              onClick={() => {
                onImportTextGames(detectedGames);
                onClose();
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] disabled:opacity-45 rounded-lg"
            >
              Importar {detectedGames.length > 0 ? `(${detectedGames.length})` : ''}
            </button>
          ) : (
            <button
              type="button"
              disabled={!backupPreview}
              onClick={() => {
                if (backupPreview) {
                  onRestoreBackup(backupPreview, replaceExisting);
                  onClose();
                }
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 rounded-lg"
            >
              {replaceExisting ? 'Substituir e restaurar' : 'Mesclar backup'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
