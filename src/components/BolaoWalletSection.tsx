import { useMemo, useState } from 'react';
import {
  Check,
  MessageCircle,
  Plus,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import type { BolaoParticipant, BolaoRecord } from '../types/lotomania';
import { formatCurrencyBRL } from '../utils/lotomania';

interface BolaoWalletSectionProps {
  boloes: BolaoRecord[];
  betPrice: number;
  defaultGamesCount: number;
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
  onAddBolao,
  onUpdateBolao,
  onDeleteBolao,
  onCopyText,
  onNotify,
}: BolaoWalletSectionProps) {
  const [showCreate, setShowCreate] = useState(false);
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

  // Per-bolao quick add participant input
  const [newMemberName, setNewMemberName] = useState<Record<string, string>>({});
  const [newMemberShares, setNewMemberShares] = useState<Record<string, string>>({});
  const [editingPrizeId, setEditingPrizeId] = useState<string | null>(null);
  const [prizeEditDraft, setPrizeEditDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const summary = useMemo(() => {
    let totalInvested = 0;
    let totalPrizes = 0;
    let totalCollected = 0;
    let totalPending = 0;
    let paidCount = 0;
    let memberCount = 0;

    for (const b of boloes) {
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
  }, [boloes]);

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = titulo.trim() || `Bolão ${concurso.trim() ? `Conc. ${concurso.trim()}` : data}`;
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
      titulo: cleanTitle.slice(0, 120),
      concurso: concurso.trim().slice(0, 32),
      data: data.trim().slice(0, 24) || new Date().toLocaleDateString('pt-BR'),
      jogosCount: safeJogos,
      incluirEspelho,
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

    const lines: string[] = [
      `*${b.titulo}*`,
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
    (incluirEspelho ? 2 : 1) *
    (parseBRLInput(valorApostaDraft) || betPrice);

  return (
    <section
      aria-labelledby="carteira-bolao-heading"
      className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2
            id="carteira-bolao-heading"
            className="text-lg sm:text-xl font-bold tracking-tight text-[#141923] inline-flex items-center gap-2"
          >
            <Wallet className="h-5 w-5 text-[#EA6A00]" aria-hidden="true" />
            Controle de bolões e saldo
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Registre gastos por concurso, controle quem já pagou a cota e acompanhe o saldo de prêmios.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#EA6A00] hover:bg-[#C95800] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {showCreate ? 'Cancelar' : 'Novo registro / bolão'}
        </button>
      </div>

      {/* 4-column hairline KPI strip (always 2 cols on mobile) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 pb-1">
        <div className="py-2.5 pr-3 sm:pr-4 border-b lg:border-b-0 border-r border-slate-200 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500">Total apostado</div>
          <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] truncate">
            {formatCurrencyBRL(summary.totalInvested)}
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {boloes.length} {boloes.length === 1 ? 'registro' : 'registros'}
          </div>
        </div>

        <div className="py-2.5 pl-3 sm:pl-4 lg:px-4 border-b lg:border-b-0 lg:border-r border-slate-200 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500">Prêmios recebidos</div>
          <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#15803D] truncate">
            {formatCurrencyBRL(summary.totalPrizes)}
          </div>
          <div className="text-[11px] text-slate-400">acumulado</div>
        </div>

        <div className="py-2.5 pr-3 sm:pr-4 lg:px-4 border-r border-slate-200 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500">Saldo líquido</div>
          <div
            className={`mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold truncate ${
              summary.balance >= 0 ? 'text-[#15803D]' : 'text-red-700'
            }`}
          >
            {formatCurrencyBRL(summary.balance)}
          </div>
          <div className="text-[11px] text-slate-400">prêmios − apostas</div>
        </div>

        <div className="py-2.5 pl-3 sm:pl-4 min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-500">Cotas pagas</div>
          <div className="mt-0.5 font-mono tabular-nums text-base sm:text-lg font-bold text-[#141923] truncate">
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
          className="py-4 border-b border-slate-200 space-y-3"
        >
          <div className="text-sm font-bold text-[#141923]">
            Novo bolão ou aposta registrada
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="block sm:col-span-1">
              <span className="block font-medium text-slate-600 mb-1">Nome / título</span>
              <input
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex: Bolão do escritório"
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 mb-1">Concurso</span>
              <input
                type="text"
                value={concurso}
                onChange={(e) => setConcurso(e.target.value)}
                placeholder="Ex: 3008"
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono tabular-nums focus:bg-white focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 mb-1">Data</span>
              <input
                type="text"
                value={data}
                onChange={(e) => setData(e.target.value)}
                placeholder="DD/MM/AAAA"
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono tabular-nums focus:bg-white focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs items-end">
            <label className="block">
              <span className="block font-medium text-slate-600 mb-1">Qtd. de jogos</span>
              <input
                type="number"
                min={1}
                max={500}
                value={jogosCount}
                onChange={(e) =>
                  setJogosCount(Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                }
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono tabular-nums focus:bg-white focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 mb-1">Valor / volante (R$)</span>
              <input
                type="text"
                inputMode="decimal"
                value={valorApostaDraft}
                onChange={(e) => setValorApostaDraft(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono tabular-nums focus:bg-white focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 mb-1">Prêmio recebido (R$)</span>
              <input
                type="text"
                inputMode="decimal"
                value={premioDraft}
                onChange={(e) => setPremioDraft(e.target.value)}
                placeholder="0,00"
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono tabular-nums focus:bg-white focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="inline-flex items-center gap-2 py-2 text-xs text-slate-700 select-none">
              <input
                type="checkbox"
                checked={incluirEspelho}
                onChange={(e) => setIncluirEspelho(e.target.checked)}
                className="h-4 w-4 accent-[#1D4ED8] rounded"
              />
              Com aposta-espelho (2×)
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="block font-medium text-slate-600 mb-1">
                Participantes (opcional — separe por vírgula)
              </span>
              <input
                type="text"
                value={nomesDraft}
                onChange={(e) => setNomesDraft(e.target.value)}
                placeholder="Ex: Ana, Carlos, Lucas, Marina"
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-slate-600 mb-1">
                Observação (opcional)
              </span>
              <input
                type="text"
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                placeholder="Ex: Fechamento 60 nº (6 jogos)"
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-[#EA6A00] focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-slate-600 tabular-nums">
              Custo calculado:{' '}
              <strong className="font-mono text-[#141923]">
                {formatCurrencyBRL(previewCost)}
              </strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-[#141923]"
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
      {boloes.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <Users className="h-7 w-7 text-slate-300 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#141923]">
            Nenhum bolão ou aposta registrada ainda
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Crie um registro para controlar gastos, acompanhar o pagamento de cada cota e enviar a cobrança pronta no WhatsApp.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200">
          {boloes.map((b) => {
            const cost = bolaoTotalCost(b);
            const tickets = b.jogosCount * (b.incluirEspelho ? 2 : 1);
            const shares = bolaoTotalShares(b);
            const perShare = cost / shares;
            const balance = b.premioRecebido - cost;
            const paidMembers = b.participantes.filter((p) => p.pago).length;
            const isEditingPrize = editingPrizeId === b.id;

            return (
              <article key={b.id} className="py-5 first:pt-1 last:pb-0 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-[#141923] truncate">
                      {b.titulo}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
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
                                ? 'text-[#15803D] font-semibold'
                                : 'text-[#B04A00] font-medium'
                            }
                          >
                            {paidMembers}/{b.participantes.length} pago
                            {paidMembers === 1 ? '' : 's'}
                          </span>
                        </>
                      )}
                    </p>
                    {b.nota && (
                      <p className="text-xs text-slate-600 mt-0.5">{b.nota}</p>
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
                          className="px-1.5 py-1 text-xs text-slate-500"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(b.id)}
                        aria-label={`Remover ${b.titulo}`}
                        className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Compact financial row (2 cols on mobile, 4 on desktop) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 py-2 border-y border-slate-100 text-xs font-mono tabular-nums">
                  <div>
                    <span className="font-sans text-[11px] text-slate-400 block">
                      Custo total
                    </span>
                    <strong className="text-[#141923]">{formatCurrencyBRL(cost)}</strong>
                  </div>
                  <div>
                    <span className="font-sans text-[11px] text-slate-400 block">
                      Por cota ({shares})
                    </span>
                    <strong className="text-[#141923]">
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
                          className="w-20 px-1.5 py-0.5 text-xs border border-slate-300 rounded bg-white"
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
                        className="text-left font-bold text-[#15803D] hover:underline"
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
                      className={balance >= 0 ? 'text-[#15803D]' : 'text-red-700'}
                    >
                      {formatCurrencyBRL(balance)}
                    </strong>
                  </div>
                </div>

                {/* Participants list */}
                <div className="space-y-1.5">
                  {b.participantes.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 divide-y divide-slate-100">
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
                                    : 'bg-white border-slate-300 group-hover:border-[#EA6A00]'
                                }`}
                              >
                                {p.pago && <Check className="h-3 w-3 stroke-[3]" />}
                              </span>
                              <span
                                className={`truncate font-medium ${
                                  p.pago
                                    ? 'text-slate-500 line-through'
                                    : 'text-[#141923]'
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
                                  p.pago ? 'text-[#15803D]' : 'text-[#B04A00]'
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
                      className="flex-1 min-w-[160px] max-w-xs px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-[#EA6A00] focus:outline-none"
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
                      className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-[#EA6A00] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddParticipant(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#141923] bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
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
