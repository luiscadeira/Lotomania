import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Dices,
  Download,
  Grid3x3,
  Import,
  MessageCircle,
  RefreshCw,
  Shuffle,
  Trash2,
  Wallet,
} from 'lucide-react';
import type {
  FechamentoGame,
  FechamentoPresetId,
  FechamentoResult,
  TicketFillItem,
  VolanteLoadMeta,
} from '../types/lotomania';
import {
  FECHAMENTO_PRESETS,
  TOTAL_NUMBERS,
  buildBolaoWhatsAppText,
  buildGamesExportText,
  downloadTextFile,
  formatCurrencyBRL,
  formatGameList,
  formatNum,
  gerarDezenasEquilibradasParaFechamento,
  getPresetById,
  montarFechamento,
  parseNumeros,
  shuffle,
} from '../utils/lotomania';
import { NumberMatrix } from './NumberMatrix';

interface FechamentoTabProps {
  volanteSelected: Set<number>;
  volanteFixed: Set<number>;
  volanteExcluded: Set<number>;
  fechamento: FechamentoResult | null;
  betPrice: number;
  onChangeBetPrice: (price: number) => void;
  onSetFechamento: (result: FechamentoResult) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
  onLoadInVolante: (nums: number[], label: string, meta?: VolanteLoadMeta) => void;
  onSaveGame: (titulo: string, nums: number[], origem: 'fechamento') => void;
  onSaveAllGames: (games: FechamentoGame[], presetLabel: string) => void;
  onOpenTicketGuide: (items: TicketFillItem[], initialIndex?: number) => void;
  onRegisterBolao: (data: {
    titulo: string;
    concurso: string;
    jogosCount: number;
    incluirEspelho: boolean;
    valorAposta: number;
    cotas: number;
    nota?: string;
  }) => void;
}

export function FechamentoTab({
  volanteSelected,
  volanteFixed,
  volanteExcluded,
  fechamento,
  betPrice,
  onChangeBetPrice,
  onSetFechamento,
  onCopyText,
  onNotify,
  onLoadInVolante,
  onSaveGame,
  onSaveAllGames,
  onOpenTicketGuide,
  onRegisterBolao,
}: FechamentoTabProps) {
  const [presetId, setPresetId] = useState<FechamentoPresetId>(
    fechamento?.presetId ?? '60-6'
  );
  const [inputText, setInputText] = useState<string>(() =>
    fechamento ? formatGameList(fechamento.dezenasEscolhidas) : ''
  );
  const [showPicker, setShowPicker] = useState(false);
  const [cotas, setCotas] = useState<number>(1);
  const [incluirEspelho, setIncluirEspelho] = useState<boolean>(false);
  const [concursoNota, setConcursoNota] = useState<string>('');
  const [priceDraft, setPriceDraft] = useState<string>(() =>
    betPrice.toFixed(2).replace('.', ',')
  );

  const preset = useMemo(() => getPresetById(presetId), [presetId]);
  const targetCount = preset.dezenasCount;

  const parsedNums = useMemo(() => parseNumeros(inputText), [inputText]);
  const parsedSet = useMemo(() => new Set(parsedNums), [parsedNums]);

  const activeResultPreset = useMemo(
    () => (fechamento ? getPresetById(fechamento.presetId) : preset),
    [fechamento, preset]
  );

  const gamesCountForCalc = fechamento ? fechamento.jogos.length : preset.jogosCount;
  const totalVolantes = gamesCountForCalc * (incluirEspelho ? 2 : 1);
  const totalCost = totalVolantes * betPrice;
  const safeCotas = Math.max(1, Math.min(200, cotas || 1));
  const perShare = totalCost / safeCotas;

  const ticketItems = useMemo<TicketFillItem[]>(() => {
    if (!fechamento) return [];
    return fechamento.jogos.map((jogo) => ({
      id: `fech-${jogo.id}`,
      titulo: jogo.titulo,
      subtitulo: `Fech. ${activeResultPreset.shortLabel} · Fora: Grupo(s) ${jogo.grupoExcluido}`,
      nums: jogo.nums,
    }));
  }, [fechamento, activeResultPreset.shortLabel]);

  function handleSelectPreset(nextId: FechamentoPresetId) {
    setPresetId(nextId);
  }

  function handlePriceChange(val: string) {
    setPriceDraft(val);
    const normalized = val.replace(',', '.').replace(/[^\d.]/g, '');
    const parsed = Number.parseFloat(normalized);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1000) {
      onChangeBetPrice(Math.round(parsed * 100) / 100);
    }
  }

  function handleGenerateAuto() {
    const canRespectLocks = TOTAL_NUMBERS - volanteExcluded.size >= targetCount;
    const dezenas = gerarDezenasEquilibradasParaFechamento(
      targetCount,
      canRespectLocks ? volanteFixed : new Set(),
      canRespectLocks ? volanteExcluded : new Set()
    );
    setInputText(formatGameList(dezenas));
    const result = montarFechamento(presetId, dezenas);
    onSetFechamento(result);
    if (!canRespectLocks && volanteExcluded.size > 0) {
      onNotify(
        `Fechamento ${preset.shortLabel} gerado (suas ${volanteExcluded.size} excluídas ultrapassam o limite para ${targetCount} dezenas).`,
        'info'
      );
    } else if (volanteFixed.size > 0 || volanteExcluded.size > 0) {
      onNotify(
        `Fechamento ${preset.shortLabel} gerado respeitando suas travas do volante.`,
        'success'
      );
    } else {
      onNotify(`Fechamento de ${preset.label} gerado com sucesso.`, 'success');
    }
  }

  function handleBuildFromInput() {
    if (parsedNums.length !== targetCount) {
      onNotify(
        `Informe exatamente ${targetCount} dezenas válidas de 00 a 99 (atual: ${parsedNums.length}).`,
        'warning'
      );
      return;
    }
    const result = montarFechamento(presetId, parsedNums);
    onSetFechamento(result);
    onNotify(`${preset.jogosCount} jogos montados com suas ${targetCount} dezenas.`, 'success');
  }

  function handleReshuffleGroups() {
    if (!fechamento) return;
    const result = montarFechamento(fechamento.presetId, fechamento.dezenasEscolhidas);
    onSetFechamento(result);
    onNotify('Grupos reembaralhados com as mesmas dezenas.', 'info');
  }

  function handleImportFromVolante() {
    if (volanteSelected.size === 0) {
      onNotify('Selecione dezenas no volante primeiro para importar.', 'warning');
      return;
    }
    const imported = Array.from(volanteSelected).sort((a, b) => a - b);
    setInputText(formatGameList(imported));
    setShowPicker(true);
    const falta = targetCount - imported.length;
    if (falta > 0) {
      onNotify(
        `${imported.length} dezenas importadas do volante. Escolha mais ${falta} para completar ${targetCount}.`,
        'info'
      );
    } else if (falta === 0) {
      onNotify(
        `${imported.length} dezenas importadas do volante. Pronto para montar os ${preset.jogosCount} jogos.`,
        'success'
      );
    } else {
      const excesso = Math.abs(falta);
      onNotify(
        `${imported.length} dezenas importadas do volante. Remova ${excesso} para ficar com ${targetCount}.`,
        'warning'
      );
    }
  }

  function handleCompleteToTarget() {
    const set = new Set(parsedNums);
    const pool: number[] = [];
    for (let i = 0; i < TOTAL_NUMBERS; i++) {
      if (!set.has(i) && !volanteExcluded.has(i)) pool.push(i);
    }
    // If excluded blocked too many, fall back to all remaining numbers
    if (set.size + pool.length < targetCount) {
      for (let i = 0; i < TOTAL_NUMBERS; i++) {
        if (!set.has(i) && !pool.includes(i)) pool.push(i);
      }
    }
    shuffle(pool);
    while (set.size < targetCount && pool.length > 0) {
      const next = pool.pop();
      if (next !== undefined) set.add(next);
    }
    const completed = Array.from(set).sort((a, b) => a - b);
    setInputText(formatGameList(completed));
    onNotify(
      `Dezenas completadas até ${targetCount}. Clique em "Usar minhas ${targetCount} dezenas" para montar os jogos.`,
      'info'
    );
  }

  function handleTogglePickerNumber(n: number) {
    const next = new Set(parsedNums);
    if (next.has(n)) {
      next.delete(n);
    } else {
      if (next.size >= targetCount) {
        onNotify(`Você já selecionou ${targetCount} dezenas.`, 'warning');
        return;
      }
      next.add(n);
    }
    setInputText(formatGameList(Array.from(next)));
  }

  function handleCopyAll() {
    if (!fechamento) return;
    const text = fechamento.jogos
      .map((j) => `${j.titulo}\n${formatGameList(j.nums)}`)
      .join('\n\n');
    onCopyText(text, `Todos os ${fechamento.jogos.length} jogos foram copiados.`);
  }

  function handleCopyWhatsApp() {
    if (!fechamento) {
      onNotify('Gere um fechamento primeiro para copiar o resumo do bolão.', 'warning');
      return;
    }
    const text = buildBolaoWhatsAppText({
      titulo: `Bolão Lotomania — ${activeResultPreset.label}`,
      concursoNota: concursoNota.trim() || undefined,
      jogos: fechamento.jogos,
      incluirEspelho,
      valorAposta: betPrice,
      cotas: safeCotas,
    });
    onCopyText(text, 'Resumo do bolão copiado pronto para colar no WhatsApp.');
  }

  function handleExportTxt() {
    if (!fechamento) return;
    const content = buildGamesExportText(
      `SISTEMA LOTOMANIA — FECHAMENTO ${activeResultPreset.label.toUpperCase()}`,
      fechamento.jogos.map((j) => ({
        titulo: j.titulo,
        nota: `Fora: Grupo(s) ${j.grupoExcluido}`,
        nums: j.nums,
      }))
    );
    downloadTextFile(`lotomania-fechamento-${activeResultPreset.id}.txt`, content);
    onNotify(`Arquivo lotomania-fechamento-${activeResultPreset.id}.txt baixado.`, 'success');
  }

  const isExact = parsedNums.length === targetCount;
  const remaining = Math.max(0, targetCount - parsedNums.length);

  return (
    <div className="space-y-6">
      {/* PRESET SELECTOR + INPUT PANEL */}
      <section
        aria-labelledby="fechamento-heading"
        className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1
              id="fechamento-heading"
              className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100"
            >
              Fechamentos matemáticos
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 max-w-3xl leading-relaxed">
              Todos os modelos abaixo possuem garantia matemática comprovada de{' '}
              <strong className="font-semibold text-[#15803D] dark:text-emerald-400">no mínimo 15 acertos</strong>{' '}
              (faixa premiada) quando as dezenas sorteadas estiverem dentro do seu grupo.
            </p>
          </div>
          <div className="font-mono tabular-nums text-sm shrink-0">
            <span
              className={`text-lg font-bold ${
                isExact
                  ? 'text-[#15803D] dark:text-emerald-400'
                  : parsedNums.length > targetCount
                    ? 'text-red-700 dark:text-rose-300'
                    : 'text-[#B04A00] dark:text-orange-300'
              }`}
            >
              {parsedNums.length}
            </span>
            <span className="text-slate-400"> / {targetCount} dezenas</span>
          </div>
        </div>

        {/* 6 Verified 15+ Preset buttons (2 cols mobile, 3 cols desktop) */}
        <div
          role="radiogroup"
          aria-label="Modelo de fechamento"
          className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-2.5 mt-4"
        >
          {FECHAMENTO_PRESETS.map((item) => {
            const active = item.id === presetId;
            const cost = item.jogosCount * betPrice;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => handleSelectPreset(item.id)}
                className={`text-left px-3 sm:px-3.5 py-2.5 sm:py-3 rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-[#EA6A00] min-w-0 ${
                  active
                    ? 'bg-[#FFF4EB] dark:bg-orange-950/35 border-[#EA6A00] text-[#141923] dark:text-slate-100'
                    : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span
                    className={`font-display text-xs sm:text-sm font-bold whitespace-nowrap ${
                      active ? 'text-[#B04A00] dark:text-orange-300' : 'text-[#141923] dark:text-slate-100'
                    }`}
                  >
                    {item.shortLabel}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {formatCurrencyBRL(cost)}
                  </span>
                </div>
                <div className="mt-1 inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
                  <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{item.garantiaTexto}</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums leading-tight">
                  15+ pts com{' '}
                  <strong className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {item.minAcertosPara15}/20
                  </strong>{' '}
                  no grupo
                </div>
              </button>
            );
          })}
        </div>

        <p className="mt-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {preset.descricao}
        </p>

        {/* Exact mathematical guarantee table for the selected preset */}
        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-[#141923] dark:text-slate-100">
              Garantia comprovada ({preset.shortLabel})
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Pior cenário possível · verde = faixa premiada (≥ 15 pts)
            </span>
          </div>
          <div className="grid grid-cols-5 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/50 dark:bg-slate-800/45 text-center">
            {preset.garantiasPorAcerto.map((step) => {
              const pays = step.minimoGarantido >= 15;
              return (
                <div
                  key={step.acertosNoGrupo}
                  className={`py-2 px-1 ${pays ? 'bg-[#F0FDF4]/80 dark:bg-emerald-950/35' : ''}`}
                >
                  <div className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Se {step.acertosNoGrupo} nas {preset.dezenasCount}
                  </div>
                  <div
                    className={`font-mono tabular-nums text-xs sm:text-sm font-bold mt-0.5 ${
                      pays ? 'text-[#15803D] dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    ≥ {step.minimoGarantido} pts
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 mt-4">
          <button
            type="button"
            onClick={handleGenerateAuto}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA6A00]"
          >
            <Dices className="h-4 w-4" aria-hidden="true" />
            Gerar {targetCount} equilibradas + {preset.jogosCount} jogos
          </button>

          <button
            type="button"
            onClick={handleBuildFromInput}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Usar minhas {targetCount} dezenas
          </button>

          <button
            type="button"
            onClick={handleImportFromVolante}
            disabled={volanteSelected.size === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/80 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Import className="h-3.5 w-3.5" aria-hidden="true" />
            Importar do volante ({volanteSelected.size})
          </button>

          <button
            type="button"
            onClick={() => setShowPicker((v) => !v)}
            aria-expanded={showPicker}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              showPicker
                ? 'bg-[#FFF4EB] dark:bg-orange-950/35 border-[#EA6A00]/60 text-[#B04A00] dark:text-orange-300'
                : 'bg-white dark:bg-[#131924] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80'
            }`}
          >
            <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
            {showPicker ? 'Ocultar grade' : 'Marcar na grade'}
          </button>
        </div>

        {/* Textarea input */}
        <div className="mt-4">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label htmlFor="input-fechamento" className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Suas {targetCount} dezenas (separadas por espaço, vírgula ou quebra de linha)
            </label>
            <div className="flex items-center gap-3 text-xs">
              {parsedNums.length > 0 && parsedNums.length < targetCount && (
                <button
                  type="button"
                  onClick={handleCompleteToTarget}
                  className="inline-flex items-center gap-1 font-medium text-[#B04A00] dark:text-orange-300 hover:underline whitespace-nowrap shrink-0"
                >
                  <Shuffle className="h-3 w-3" aria-hidden="true" />
                  Completar +{remaining}
                </button>
              )}
              {inputText.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setInputText('')}
                  className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-red-700 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  Limpar
                </button>
              )}
            </div>
          </div>
          <textarea
            id="input-fechamento"
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={`Digite ou cole ${targetCount} números (ex: 00 02 05 08 11 14...)`}
            className="w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:ring-1 focus:ring-[#EA6A00] resize-y"
          />
          {parsedNums.length > targetCount && (
            <p className="mt-1 text-xs font-medium text-red-700 dark:text-rose-300">
              Remova {parsedNums.length - targetCount} dezena(s) excedente(s) para ficar com exatamente {targetCount}.
            </p>
          )}
        </div>

        {/* Optional Interactive 10×10 picker */}
        {showPicker && (
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-[#141923] dark:text-slate-100">
                Seleção rápida das {targetCount} dezenas
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {parsedNums.length}/{targetCount} marcadas
              </span>
            </div>
            <div className="grid grid-cols-10 gap-1 max-w-xl">
              {Array.from({ length: TOTAL_NUMBERS }, (_, n) => {
                const active = parsedSet.has(n);
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleTogglePickerNumber(n)}
                    className={`aspect-square min-h-[28px] sm:min-h-[36px] rounded-[4px] border font-mono tabular-nums text-[11px] sm:text-xs font-bold transition-colors ${
                      active
                        ? 'bg-[#EA6A00] text-white border-[#C95800]'
                        : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#EA6A00]'
                    }`}
                  >
                    {formatNum(n)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* BOLÃO CALCULATOR (hairline separated, no nested card) */}
        <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h2 className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100">
              Calculadora de custo e bolão
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Base: {fechamento ? activeResultPreset.label : preset.label}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <label
                htmlFor="bet-price-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Valor por aposta (R$)
              </label>
              <input
                id="bet-price-input"
                type="text"
                inputMode="decimal"
                value={priceDraft}
                onChange={(e) => handlePriceChange(e.target.value)}
                onBlur={() => setPriceDraft(betPrice.toFixed(2).replace('.', ','))}
                className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
              />
            </div>

            <div>
              <label
                htmlFor="bolao-cotas"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Participantes (cotas)
              </label>
              <input
                id="bolao-cotas"
                type="number"
                min={1}
                max={200}
                value={cotas}
                onChange={(e) =>
                  setCotas(Math.max(1, Math.min(200, Number.parseInt(e.target.value, 10) || 1)))
                }
                className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
              />
            </div>

            <div>
              <label
                htmlFor="bolao-nota"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Concurso / nota (opcional)
              </label>
              <input
                id="bolao-nota"
                type="text"
                value={concursoNota}
                onChange={(e) => setConcursoNota(e.target.value)}
                placeholder="Ex: Conc. 2710 — Sexta"
                className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-[#141923] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00]"
              />
            </div>

            <label className="inline-flex items-center gap-2 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 select-none">
              <input
                type="checkbox"
                checked={incluirEspelho}
                onChange={(e) => setIncluirEspelho(e.target.checked)}
                className="h-4 w-4 accent-[#1D4ED8] rounded"
              />
              Incluir aposta-espelho (2×)
            </label>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 text-xs sm:text-sm tabular-nums">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Volantes: </span>
                <strong className="font-mono text-[#141923] dark:text-slate-100">{totalVolantes}</strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Custo total: </span>
                <strong className="font-mono text-base text-[#141923] dark:text-slate-100">
                  {formatCurrencyBRL(totalCost)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">
                  Por cota ({safeCotas}×):{' '}
                </span>
                <strong className="font-mono text-base text-[#B04A00] dark:text-orange-300">
                  {formatCurrencyBRL(perShare)}
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onRegisterBolao({
                    titulo: `Bolão ${fechamento ? activeResultPreset.shortLabel : preset.shortLabel}`,
                    concurso: concursoNota.trim(),
                    jogosCount: gamesCountForCalc,
                    incluirEspelho,
                    valorAposta: betPrice,
                    cotas: safeCotas,
                    nota: fechamento
                      ? `${activeResultPreset.label} (${activeResultPreset.garantiaTexto})`
                      : `${preset.label}`,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                Registrar no saldo
              </button>
              <button
                type="button"
                onClick={handleCopyWhatsApp}
                disabled={!fechamento}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Copiar p/ WhatsApp
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* GENERATED RESULTS */}
      {fechamento ? (
        <section
          aria-labelledby="grupos-heading"
          className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2
                id="grupos-heading"
                className="text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100"
              >
                {activeResultPreset.label}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {activeResultPreset.groupCount} grupos de {activeResultPreset.groupSize} dezenas
                <span aria-hidden="true"> · </span>
                {fechamento.jogos.length} volantes de 50 dezenas
                <span aria-hidden="true"> · </span>
                {activeResultPreset.garantiaTexto}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              <button
                type="button"
                onClick={() => onOpenTicketGuide(ticketItems, 0)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141923] dark:text-slate-100 bg-white dark:bg-[#131924] border border-slate-300 dark:border-slate-700 hover:border-[#EA6A00] hover:text-[#B04A00] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Preencher volantes
              </button>
              <button
                type="button"
                onClick={handleReshuffleGroups}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Reembaralhar
              </button>
              <button
                type="button"
                onClick={handleCopyAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copiar todos
              </button>
              <button
                type="button"
                onClick={handleExportTxt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Exportar .txt
              </button>
              <button
                type="button"
                onClick={() =>
                  onSaveAllGames(fechamento.jogos, activeResultPreset.shortLabel)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 border border-[#FED7AA] dark:border-orange-800/70 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Salvar os {fechamento.jogos.length} jogos
              </button>
            </div>
          </div>

          {/* Groups breakdown */}
          <div>
            <h3 className="text-sm font-bold text-[#141923] dark:text-slate-100 mb-3">
              Divisão nos {fechamento.grupos.length} grupos de {activeResultPreset.groupSize}{' '}
              dezenas
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-x-4 gap-y-4">
              {fechamento.grupos.map((g) => (
                <div key={g.letra} className="space-y-1">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-bold text-[#141923] dark:text-slate-100">{g.nome}</span>
                    <span className="text-slate-400 font-mono tabular-nums">
                      {g.nums.length} nº
                    </span>
                  </div>
                  <NumberMatrix nums={g.nums} columns={5} dense />
                </div>
              ))}
            </div>
          </div>

          {/* Generated games */}
          <div className="pt-6 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-base font-bold text-[#141923] dark:text-slate-100 mb-4">
              {fechamento.jogos.length} jogos gerados (50 dezenas cada)
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-6">
              {fechamento.jogos.map((jogo, idx) => (
                <article
                  key={jogo.id}
                  className="pt-4 border-t border-slate-200 dark:border-slate-800 first:border-t-0 first:pt-0 lg:[&:nth-child(2)]:border-t-0 lg:[&:nth-child(2)]:pt-0 print-break-inside-avoid"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <h4 className="text-sm font-bold text-[#141923] dark:text-slate-100 truncate">
                          {jogo.titulo}
                        </h4>
                        <span className="font-mono tabular-nums text-xs font-bold text-[#15803D] dark:text-emerald-400 whitespace-nowrap shrink-0">
                          {jogo.nums.length} dezenas
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Exclui grupo(s): {jogo.grupoExcluido}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 no-print">
                      <button
                        type="button"
                        onClick={() => onOpenTicketGuide(ticketItems, idx)}
                        title="Abrir guia linha por linha para preencher este volante"
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <ClipboardCheck className="h-3 w-3" aria-hidden="true" />
                        Marcar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onLoadInVolante(
                            jogo.nums,
                            `Fech. ${activeResultPreset.dezenasCount} — ${jogo.titulo}`,
                            {
                              origemLabel: 'Fechamento',
                              saveOrigin: 'fechamento',
                              nota: `Fechamento ${activeResultPreset.shortLabel} · Exclui grupo(s) ${jogo.grupoExcluido}`,
                            }
                          )
                        }
                        title="Abrir no volante interativo"
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        Volante
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(formatGameList(jogo.nums), `${jogo.titulo} copiado.`)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copiar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSaveGame(
                            `Fech. ${activeResultPreset.dezenasCount} — ${jogo.titulo}`,
                            jogo.nums,
                            'fechamento'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#B04A00] dark:text-orange-300 bg-[#FFF4EB] dark:bg-orange-950/35 hover:bg-[#FFEDD5] dark:hover:bg-orange-900/45 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                        Salvar
                      </button>
                    </div>
                  </div>
                  <NumberMatrix nums={jogo.nums} dense />
                </article>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <h2 className="text-base font-bold text-[#141923] dark:text-slate-100">
            Nenhum fechamento gerado ainda
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Escolha entre 55, 60, 65, 70 ou 75 dezenas acima (todos com garantia comprovada de 15+ acertos) e clique em gerar para montar os grupos e os volantes de 50 dezenas.
          </p>
        </section>
      )}
    </div>
  );
}
