import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  MessageCircle,
  Plus,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import type { BolaoParticipant, BolaoRecord, LotteryModality } from '../types/lotomania';
import { inferBolaoModalidade } from '../utils/cloudSync';
import { formatCurrencyBRL } from '../utils/lotomania';

export type BolaoModalityFilter = 'todas' | LotteryModality;

const MODALITY_META: Record<
  LotteryModality,
  { label: string; textClass: string }
> = {
  megasena: {
    label: 'Mega-Sena',
    textClass: 'text-[#009E4C] dark:text-emerald-400',
  },
  lotomania: {
    label: 'Lotomania',
    textClass: 'text-[#EA6A00] dark:text-orange-400',
  },
  lotofacil: {
    label: 'Lotofácil',
    textClass: 'text-[#7E22CE] dark:text-purple-400',
  },
};

interface BolaoWalletSectionProps {
  boloes: BolaoRecord[];
  betPrice: number;
  defaultGamesCount: number;
  modalityFilter?: BolaoModalityFilter;
  onChangeModalityFilter?: (next: BolaoModalityFilter) => void;
  returnModule?: LotteryModality | null;
  onReturnToModule?: (mod: LotteryModality) => void;
  onAddBolao: (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => void;
  onUpdateBolao: (record: BolaoRecord) => void;
  onDeleteBolao: (id: string) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: 'success' | 'info' | 'warning') => void;
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseBRLInput(raw: string): number {
  const clean = raw.replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number.parseFloat(clean);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function bolaoTotalCost(b: BolaoRecord): number {
  const tickets = b.jogosCount * (b.incluirEspelho ? 2 : 1);
  return tickets * b.valorAposta;
}

function bolaoTotalShares(b: BolaoRecord): number {
  const sum = b.participantes.reduce((acc, p) => acc + p.cotas, 0);
  return sum > 0 ? sum : 1;
}

export function BolaoWalletSection({
  boloes,
  betPrice,
  defaultGamesCount,
  modalityFilter: controlledFilter,
  onChangeModalityFilter,
  returnModule,
  onReturnToModule,
  onAddBolao,
  onUpdateBolao,
  onDeleteBolao,
  onCopyText,
  onNotify,
}: BolaoWalletSectionProps) {
  const [internalFilter, setInternalFilter] = useState<BolaoModalityFilter>('todas');
  const modalityFilter = controlledFilter ?? internalFilter;
  const setModalityFilter = onChangeModalityFilter ?? setInternalFilter;

  const [showCreate, setShowCreate] = useState(false);
  const [formModalidade, setFormModalidade] = useState<LotteryModality>(() =>
    modalityFilter !== 'todas' ? modalityFilter : 'lotomania'
  );
  const [titulo, setTitulo] = useState('');
  const [concurso, setConcurso] = useState('');
  const [data, setData] = useState(() => new Date().toLocaleDateString('pt-BR'));
  const [jogosCount, setJogosCount] = useState(() => Math.max(1, defaultGamesCount || 6));
  const [incluirEspelho, setIncluirEspelho] = useState(false);
  const [valorApostaDraft, setValorApostaDraft] = useState(() =>
    betPrice.toFixed(2).replace('.', ',')
  );
  const [premioDraft, setPremioDraft] = useState('0,00');
  const [nomesDraft, setNomesDraft] = useState('');
  const [nota, setNota] = useState('');

  useEffect(() => {
    if (modalityFilter !== 'todas') {
      setFormModalidade(modalityFilter);
    }
  }, [modalityFilter]);

  // Per-bolao quick add participant input
  const [newMemberName, setNewMemberName] = useState<Record<string, string>>({});
  const [newMemberShares, setNewMemberShares] = useState<Record<string, string>>({});
  const [editingPrizeId, setEditingPrizeId] = useState<string | null>(null);
  const [prizeEditDraft, setPrizeEditDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const normalizedBoloes = useMemo(
    () =>
      boloes.map((b) => ({
        record: b,
        mod: inferBolaoModalidade(b),
      })),
    [boloes]
  );

  const perModality = useMemo(() => {
    const init = () => ({ count: 0, invested: 0, prizes: 0, balance: 0 });
    const stats: Record<LotteryModality, ReturnType<typeof init>> = {
      megasena: init(),
      lotomania: init(),
      lotofacil: init(),
    };
    for (const { record, mod } of normalizedBoloes) {
      const cost = bolaoTotalCost(record);
      stats[mod].count += 1;
      stats[mod].invested += cost;
      stats[mod].prizes += record.premioRecebido;
      stats[mod].balance += record.premioRecebido - cost;
    }
    return stats;
  }, [normalizedBoloes]);

  const filteredBoloes = useMemo(() => {
    if (modalityFilter === 'todas') return normalizedBoloes;
    return normalizedBoloes.filter((item) => item.mod === modalityFilter);
  }, [normalizedBoloes, modalityFilter]);

  const summary = useMemo(() => {
    let totalInvested = 0;
    let totalPrizes = 0;
    let totalCollected = 0;
    let totalPending = 0;
    let paidCount = 0;
    let memberCount = 0;

    for (const { record: b } of filteredBoloes) {
      const cost = bolaoTotalCost(b);
      totalInvested += cost;
      totalPrizes += b.premioRecebido;
      if (b.participantes.length > 0) {
        const shares = bolaoTotalShares(b);
        const perShare = cost / shares;
        for (const p of b.participantes) {
          memberCount++;
          const owed = p.cotas * perShare;
          if (p.pago) {
            totalCollected += owed;
            paidCount++;
          } else {
            totalPending += owed;
          }
        }
      }
    }

    return {
      totalInvested,
      totalPrizes,
      balance: totalPrizes - totalInvested,
      totalCollected,
      totalPending,
      paidCount,
      memberCount,
    };
  }, [filteredBoloes]);

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle =
      titulo.trim() ||
      `Bolão ${MODALITY_META[formModalidade].label} ${concurso.trim() ? `Conc. ${concurso.trim()}` : data}`;
    const parsedValor = parseBRLInput(valorApostaDraft);
    const safeValor = parsedValor > 0 && parsedValor <= 1000 ? parsedValor : betPrice;
    const parsedPremio = parseBRLInput(premioDraft);
    const safeJogos = Math.max(1, Math.min(500, Math.round(jogosCount) || 1));

    const participantes: BolaoParticipant[] = nomesDraft
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 100)
      .map((nome) => ({
        id: makeId(),
        nome: nome.slice(0, 80),
        cotas: 1,
        pago: false,
      }));

    onAddBolao({
      modalidade: formModalidade,
      titulo: cleanTitle.slice(0, 120),
      concurso: concurso.trim().slice(0, 32),
      data: data.trim().slice(0, 24) || new Date().toLocaleDateString('pt-BR'),
      jogosCount: safeJogos,
      incluirEspelho: formModalidade === 'lotomania' ? incluirEspelho : false,
      valorAposta: safeValor,
      premioRecebido: parsedPremio,
      participantes,
      nota: nota.trim().slice(0, 200) || undefined,
    });

    setTitulo('');
    setConcurso('');
    setPremioDraft('0,00');
    setNomesDraft('');
    setNota('');
    setShowCreate(false);
  }

  function handleTogglePaid(b: BolaoRecord, pId: string) {
    onUpdateBolao({
      ...b,
      participantes: b.participantes.map((p) =>
        p.id === pId ? { ...p, pago: !p.pago } : p
      ),
    });
  }

  function handleRemoveParticipant(b: BolaoRecord, pId: string) {
    onUpdateBolao({
      ...b,
      participantes: b.participantes.filter((p) => p.id !== pId),
    });
  }

  function handleAddParticipant(b: BolaoRecord) {
    const rawName = (newMemberName[b.id] ?? '').trim();
    if (!rawName) {
      onNotify('Informe o nome do participante.', 'warning');
      return;
    }
    const rawShares = Number.parseFloat((newMemberShares[b.id] ?? '1').replace(',', '.'));
    const cotas =
      Number.isFinite(rawShares) && rawShares > 0 ? Math.min(50, rawShares) : 1;

    onUpdateBolao({
      ...b,
      participantes: [
        ...b.participantes,
        { id: makeId(), nome: rawName.slice(0, 80), cotas, pago: false },
      ],
    });
    setNewMemberName((prev) => ({ ...prev, [b.id]: '' }));
    setNewMemberShares((prev) => ({ ...prev, [b.id]: '1' }));
  }

  function handleSavePrize(b: BolaoRecord) {
    const val = parseBRLInput(prizeEditDraft);
    onUpdateBolao({ ...b, premioRecebido: val });
    setEditingPrizeId(null);
    onNotify('Prêmio atualizado no registro do bolão.', 'success');
  }

  function handleCopyBilling(b: BolaoRecord) {
    const cost = bolaoTotalCost(b);
    const shares = bolaoTotalShares(b);
    const perShare = cost / shares;
    const tickets = b.jogosCount * (b.incluirEspelho ? 2 : 1);
    const modLabel = MODALITY_META[inferBolaoModalidade(b)].label;

    const lines: string[] = [
      `*${b.titulo}* (${modLabel})`,
      ...(b.concurso ? [`Concurso: ${b.concurso}${b.data ? ` (${b.data})` : ''}`] : [b.data]),
      `Apostas: ${tickets} volante${tickets === 1 ? '' : 's'} (${b.jogosCount} jogo${b.jogosCount === 1 ? '' : 's'}${b.incluirEspelho ? ' + espelho' : ''})`,
      `Total: *${formatCurrencyBRL(cost)}*`,
    ];

    if (b.participantes.length > 0) {
      lines.push(`Valor por cota: *${formatCurrencyBRL(perShare)}* (${shares} cota${shares === 1 ? '' : 's'})`);
      lines.push('');
      lines.push('*Participantes:*');
      for (const p of b.participantes) {
        const owed = p.cotas * perShare;
        const status = p.pago ? 'PAGO' : 'PENDENTE';
        const cotaTxt = p.cotas === 1 ? '' : ` (${p.cotas} cotas)`;
        lines.push(`• ${p.nome}${cotaTxt}: ${formatCurrencyBRL(owed)} — ${status}`);
      }
    }

    if (b.premioRecebido > 0) {
      lines.push('');
      lines.push(`Prêmio recebido: *${formatCurrencyBRL(b.premioRecebido)}*`);
      if (b.participantes.length > 0) {
        lines.push(`Prêmio por cota: *${formatCurrencyBRL(b.premioRecebido / shares)}*`);
      }
    }

    onCopyText(lines.join('\n'), 'Resumo de cobrança do bolão copiado para WhatsApp.');
  }

  const previewCost =
    Math.max(1, Math.round(jogosCount) || 1) *
    (formModalidade === 'lotomania' && incluirEspelho ? 2 : 1) *
    (parseBRLInput(valorApostaDraft) || betPrice);

  return (
    <section
      aria-labelledby="carteira-bolao-heading"
      className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          {returnModule && onReturnToModule && (
            <button
              type="button"
              onClick={() => onReturnToModule(returnModule)}
              className={`inline-flex items-center gap-1 text-xs font-semibold hover:underline mb-1 ${MODALITY_META[returnModule].textClass}`}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Voltar para {MODALITY_META[returnModule].label}</span>
            </button>
          )}
          <h2
            id="carteira-bolao-heading"
            className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] dark:text-slate-100 inline-flex items-center gap-2"
          >
            <Wallet className="h-5 w-5 text-[#EA6A00] dark:text-orange-400" aria-hidden="true" />
            Controle de bolões e saldo
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Registre gastos por concurso, filtre por modalidade e acompanhe o saldo separado de Mega-Sena, Lotomania e Lotofácil.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {showCreate ? 'Cancelar' : 'Novo registro / bolão'}
        </button>
      </div>

      {/* MODALITY FILTER TABS */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full">
          {(
            [
              { id: 'todas', label: `Todas (${boloes.length})`, activeClass: 'text-[#141923] dark:text-white' },
              {
                id: 'megasena',
                label: `Mega-Sena (${perModality.megasena.count})`,
                activeClass: 'text-[#009E4C] dark:text-emerald-400',
              },
              {
                id: 'lotomania',
                label: `Lotomania (${perModality.lotomania.count})`,
                activeClass: 'text-[#EA6A00] dark:text-orange-400',
              },
              {
                id: 'lotofacil',
                label: `Lotofácil (${perModality.lotofacil.count})`,
                activeClass: 'text-[#7E22CE] dark:text-purple-400',
              },
            ] as const
          ).map((tab) => {
            const active = modalityFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setModalityFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  active
                    ? `bg-white dark:bg-[#131924] shadow-2xs ${tab.activeClass}`
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SEPARATED BALANCES BY MODALITY (WHEN RECORDS EXIST) */}
      {boloes.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 tabular-nums text-xs">
          {(['megasena', 'lotomania', 'lotofacil'] as const).map((mod) => {
            const m = perModality[mod];
            const meta = MODALITY_META[mod];
            const selected = modalityFilter === mod;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => setModalityFilter(selected ? 'todas' : mod)}
                className={`text-left p-3 rounded-lg border transition-colors ${
                  selected
                    ? 'bg-slate-50 dark:bg-slate-800/80 border-slate-400 dark:border-slate-500'
                    : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`font-bold ${meta.textClass}`}>{meta.label}</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {m.count} {m.count === 1 ? 'registro' : 'registros'}
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Saldo
                  </span>
                  <span
                    className={`font-mono text-sm font-bold ${
                      m.balance >= 0
                        ? 'text-[#15803D] dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {formatCurrencyBRL(m.balance)}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 flex justify-between">
                  <span>Gasto: {formatCurrencyBRL(m.invested)}</span>
                  <span>Prêmio: {formatCurrencyBRL(m.prizes)}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* 4-column hairline KPI strip (for active filter) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 dark:border-slate-800 pb-1">
        <div className="py-2.5 pr-3 sm:pr-4 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Total apostado</div>
          <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100 truncate">
            {formatCurrencyBRL(summary.totalInvested)}
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {filteredBoloes.length} {filteredBoloes.length === 1 ? 'registro' : 'registros'}
          </div>
        </div>

        <div className="py-2.5 pl-3 sm:pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Prêmios recebidos</div>
          <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#15803D] dark:text-emerald-400 truncate">
            {formatCurrencyBRL(summary.totalPrizes)}
          </div>
          <div className="text-[11px] text-slate-400">acumulado</div>
        </div>

        <div className="py-2.5 pr-3 sm:pr-4 lg:px-4 border-r border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Saldo líquido</div>
          <div
            className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold truncate ${
              summary.balance >= 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-red-700 dark:text-rose-300'
            }`}
          >
            {formatCurrencyBRL(summary.balance)}
          </div>
          <div className="text-[11px] text-slate-400">prêmios − apostas</div>
        </div>

        <div className="py-2.5 pl-3 sm:pl-4 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Cotas pagas</div>
          <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] dark:text-slate-100 truncate">
            {summary.memberCount > 0
              ? `${summary.paidCount} / ${summary.memberCount}`
              : '—'}
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
            {summary.totalPending > 0
              ? `Falta ${formatCurrencyBRL(summary.totalPending)}`
              : summary.memberCount > 0
                ? 'Tudo quitado'
                : 'sem participantes'}
          </div>
        </div>
      </div>

      {/* Create form */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="py-4 border-b border-slate-200 dark:border-slate-800 space-y-3"
        >
          <div className="text-sm font-bold text-[#141923] dark:text-slate-100">
            Novo bolão ou aposta registrada
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <label className="block">
              <span className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Modalidade
              </span>
              <select
                value={formModalidade}
                onChange={(e) => setFormModalidade(e.target.value as LotteryModality)}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-[#141923] dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:border-[#EA6A00] focus:outline-none"
              >
                <option value="megasena">Mega-Sena</option>
                <option value="lotomania">Lotomania</option>
                <option value="lotofacil">Lotofácil</option>
              </select>
            </label>
            <label className="block sm:col-span-1">
              <span className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Nome / título</span>
              <input
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex: Bolão do escritório"
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg text-sm focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Concurso</span>
              <input
                type="text"
                value={concurso}
                onChange={(e) => setConcurso(e.target.value)}
                placeholder="Ex: 3008"
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg text-sm font-mono tabular-nums focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Data</span>
              <input
                type="text"
                value={data}
                onChange={(e) => setData(e.target.value)}
                placeholder="DD/MM/AAAA"
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg text-sm font-mono tabular-nums focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs items-end">
            <label className="block">
              <span className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Qtd. de jogos</span>
              <input
                type="number"
                min={1}
                max={500}
                value={jogosCount}
                onChange={(e) =>
                  setJogosCount(Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                }
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg text-sm font-mono tabular-nums focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Valor / volante (R$)</span>
              <input
                type="text"
                inputMode="decimal"
                value={valorApostaDraft}
                onChange={(e) => setValorApostaDraft(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg text-sm font-mono tabular-nums focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Prêmio recebido (R$)</span>
              <input
                type="text"
                inputMode="decimal"
                value={premioDraft}
                onChange={(e) => setPremioDraft(e.target.value)}
                placeholder="0,00"
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg text-sm font-mono tabular-nums focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            {formModalidade === 'lotomania' ? (
              <label className="inline-flex items-center gap-2 py-2 text-xs text-slate-700 dark:text-slate-200 select-none">
                <input
                  type="checkbox"
                  checked={incluirEspelho}
                  onChange={(e) => setIncluirEspelho(e.target.checked)}
                  className="h-4 w-4 accent-[#1D4ED8] rounded"
                />
                Com aposta-espelho (2×)
              </label>
            ) : (
              <div className="py-2 text-[11px] text-slate-400">
                Modalidade {MODALITY_META[formModalidade].label}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Participantes (opcional — separe por vírgula)
              </span>
              <input
                type="text"
                value={nomesDraft}
                onChange={(e) => setNomesDraft(e.target.value)}
                placeholder="Ex: Ana, Carlos, Lucas, Marina"
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg text-sm focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Observação (opcional)
              </span>
              <input
                type="text"
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                placeholder="Ex: Fechamento econômico (6 jogos)"
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg text-sm focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              Custo calculado:{' '}
              <strong className="font-mono text-[#141923] dark:text-slate-100">
                {formatCurrencyBRL(previewCost)}
              </strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#141923] dark:hover:text-white"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg"
              >
                Salvar registro
              </button>
            </div>
          </div>
        </form>
      )}

      {/* List of bolões */}
      {filteredBoloes.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <Users className="h-7 w-7 text-slate-300 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#141923] dark:text-slate-100">
            {modalityFilter === 'todas'
              ? 'Nenhum bolão ou aposta registrada ainda'
              : `Nenhum registro de ${MODALITY_META[modalityFilter].label} encontrado`}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Crie um registro acima ou lance diretamente pelo Conferidor para controlar gastos, cotas pagas e saldo líquido.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {filteredBoloes.map(({ record: b, mod }) => {
            const modMeta = MODALITY_META[mod];
            const cost = bolaoTotalCost(b);
            const tickets = b.jogosCount * (b.incluirEspelho ? 2 : 1);
            const shares = bolaoTotalShares(b);
            const perShare = cost / shares;
            const balance = b.premioRecebido - cost;
            const paidMembers = b.participantes.filter((p) => p.pago).length;
            const isEditingPrize = editingPrizeId === b.id;

            return (
              <article key={b.id} className="py-5 first:pt-1 last:pb-0 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-[#141923] dark:text-slate-100 break-words">
                      {b.titulo}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      <span className={`font-semibold ${modMeta.textClass}`}>
                        {modMeta.label}
                      </span>
                      <span aria-hidden="true"> · </span>
                      {b.concurso && <span>Conc. {b.concurso} · </span>}
                      <span>{b.data || 'Sem data'}</span>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {tickets} volante{tickets === 1 ? '' : 's'}
                        {b.incluirEspelho ? ' (c/ espelho)' : ''}
                      </span>
                      {b.participantes.length > 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={
                              paidMembers === b.participantes.length
                                ? 'text-[#15803D] dark:text-emerald-400 font-semibold'
                                : 'text-[#B04A00] dark:text-orange-300 font-medium'
                            }
                          >
                            {paidMembers}/{b.participantes.length} pago
                            {paidMembers === 1 ? '' : 's'}
                          </span>
                        </>
                      )}
                    </p>
                    {b.nota && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{b.nota}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopyBilling(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md whitespace-nowrap"
                    >
                      <MessageCircle className="h-3 w-3" aria-hidden="true" />
                      Cobrança
                    </button>

                    {confirmDeleteId === b.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteBolao(b.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-1 text-xs font-semibold text-white bg-red-600 rounded-md"
                        >
                          Excluir
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-1 text-xs text-slate-500 dark:text-slate-400"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(b.id)}
                        aria-label={`Remover ${b.titulo}`}
                        className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-rose-950/45 rounded-md"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Compact financial row (2 cols on mobile, 4 on desktop) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 py-2 border-y border-slate-100 dark:border-slate-800/80 text-xs font-mono tabular-nums">
                  <div>
                    <span className="font-sans text-[11px] text-slate-400 block">
                      Custo total
                    </span>
                    <strong className="text-[#141923] dark:text-slate-100">{formatCurrencyBRL(cost)}</strong>
                  </div>
                  <div>
                    <span className="font-sans text-[11px] text-slate-400 block">
                      Por cota ({shares})
                    </span>
                    <strong className="text-[#141923] dark:text-slate-100">
                      {formatCurrencyBRL(perShare)}
                    </strong>
                  </div>
                  <div>
                    <span className="font-sans text-[11px] text-slate-400 block">
                      Prêmio recebido
                    </span>
                    {isEditingPrize ? (
                      <div className="flex items-center gap-1 mt-0.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={prizeEditDraft}
                          onChange={(e) => setPrizeEditDraft(e.target.value)}
                          className="w-20 px-1.5 py-0.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-[#131924]"
                        />
                        <button
                          type="button"
                          onClick={() => handleSavePrize(b)}
                          className="px-1.5 py-0.5 text-[10px] font-sans font-semibold text-white bg-[#15803D] rounded"
                        >
                          OK
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPrizeId(b.id);
                          setPrizeEditDraft(
                            b.premioRecebido.toFixed(2).replace('.', ',')
                          );
                        }}
                        className="text-left font-bold text-[#15803D] dark:text-emerald-400 hover:underline"
                        title="Clique para editar o prêmio recebido"
                      >
                        {formatCurrencyBRL(b.premioRecebido)}{' '}
                        <span className="font-sans font-normal text-[10px] text-slate-400">
                          (editar)
                        </span>
                      </button>
                    )}
                  </div>
                  <div>
                    <span className="font-sans text-[11px] text-slate-400 block">
                      Saldo
                    </span>
                    <strong
                      className={balance >= 0 ? 'text-[#15803D] dark:text-emerald-400' : 'text-red-700 dark:text-rose-300'}
                    >
                      {formatCurrencyBRL(balance)}
                    </strong>
                  </div>
                </div>

                {/* Participants list */}
                <div className="space-y-1.5">
                  {b.participantes.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 divide-y divide-slate-100 dark:divide-slate-800/80">
                      {b.participantes.map((p) => {
                        const owed = p.cotas * perShare;
                        return (
                          <div
                            key={p.id}
                            className="py-1.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => handleTogglePaid(b, p.id)}
                              aria-pressed={p.pago}
                              className="flex items-center gap-2 min-w-0 text-left group"
                            >
                              <span
                                aria-hidden="true"
                                className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                  p.pago
                                    ? 'bg-[#15803D] border-[#166534] text-white'
                                    : 'bg-white dark:bg-[#131924] border-slate-300 dark:border-slate-700 group-hover:border-[#EA6A00]'
                                }`}
                              >
                                {p.pago && <Check className="h-3 w-3 stroke-[3]" />}
                              </span>
                              <span
                                className={`truncate font-medium ${
                                  p.pago
                                    ? 'text-slate-500 dark:text-slate-400 line-through'
                                    : 'text-[#141923] dark:text-slate-100'
                                }`}
                              >
                                {p.nome}
                              </span>
                              {p.cotas !== 1 && (
                                <span className="text-[10.5px] font-mono text-slate-400 shrink-0">
                                  ({p.cotas}×)
                                </span>
                              )}
                            </button>

                            <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                              <span
                                className={`text-[11px] font-semibold ${
                                  p.pago ? 'text-[#15803D] dark:text-emerald-400' : 'text-[#B04A00] dark:text-orange-300'
                                }`}
                              >
                                {formatCurrencyBRL(owed)}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveParticipant(b, p.id)}
                                aria-label={`Remover ${p.nome}`}
                                className="text-slate-300 hover:text-red-600 p-0.5"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Quick add participant inline row */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      value={newMemberName[b.id] ?? ''}
                      onChange={(e) =>
                        setNewMemberName((prev) => ({ ...prev, [b.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddParticipant(b);
                        }
                      }}
                      placeholder="Adicionar participante..."
                      className="flex-1 min-w-[120px] max-w-xs px-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-md focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                    />
                    <input
                      type="number"
                      min={0.5}
                      max={50}
                      step={0.5}
                      value={newMemberShares[b.id] ?? '1'}
                      onChange={(e) =>
                        setNewMemberShares((prev) => ({
                          ...prev,
                          [b.id]: e.target.value,
                        }))
                      }
                      aria-label="Quantidade de cotas"
                      title="Cotas"
                      className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-800/70 text-[#141923] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-md focus:bg-white dark:focus:bg-[#131924] focus:border-[#EA6A00] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddParticipant(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#141923] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
                    >
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Incluir
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
