import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  CheckSquare,
  Grid3x3,
  Sparkles,
} from 'lucide-react';
import type { BolaoRecord, ToastKind } from '../../types/lotomania';
import type { MegaSenaTabId } from '../../types/megasena';
import {
  MEGASENA_PRIZE_TIERS,
  MEGASENA_TOTAL_NUMBERS,
  readStoredMegaSenaSavedGames,
} from '../../utils/megasena';
import { readStoredMegaSenaAltSavedGames } from '../../utils/megasenaAlternativa';
import { MegaSenaAlternativaTab } from '../MegaSenaAlternativaTab';
import { MegaSenaOfficialTools } from '../MegaSenaOfficialTools';

interface MegaSenaModuleProps {
  activeTab: MegaSenaTabId;
  onChangeTab: (tab: MegaSenaTabId) => void;
  onCopyText: (text: string, label?: string) => void;
  onNotify: (text: string, kind?: ToastKind) => void;
  onAddBolao?: (record: Omit<BolaoRecord, 'id' | 'createdAt'>) => void;
  onOpenBoloes?: () => void;
  onSavedCountChange?: (count: number) => void;
}

export function MegaSenaModule({
  activeTab,
  onChangeTab,
  onCopyText,
  onNotify,
  onAddBolao,
  onOpenBoloes,
  onSavedCountChange,
}: MegaSenaModuleProps) {
  const [officialCount, setOfficialCount] = useState(
    () => readStoredMegaSenaSavedGames().length
  );
  const [altCount, setAltCount] = useState(
    () => readStoredMegaSenaAltSavedGames().length
  );

  useEffect(() => {
    const refreshCounts = () => {
      const off = readStoredMegaSenaSavedGames().length;
      const alt = readStoredMegaSenaAltSavedGames().length;
      setOfficialCount(off);
      setAltCount(alt);
      onSavedCountChange?.(off + alt);
    };
    window.addEventListener('loterias-storage-updated', refreshCounts);
    return () => {
      window.removeEventListener('loterias-storage-updated', refreshCounts);
    };
  }, [onSavedCountChange]);

  const handleAltSavedCountChange = useCallback(
    (count: number) => {
      const off = readStoredMegaSenaSavedGames().length;
      setOfficialCount(off);
      setAltCount(count);
      onSavedCountChange?.(off + count);
    },
    [onSavedCountChange]
  );

  const handleOfficialTotalCountChange = useCallback(
    (totalCount: number) => {
      setOfficialCount(readStoredMegaSenaSavedGames().length);
      setAltCount(readStoredMegaSenaAltSavedGames().length);
      onSavedCountChange?.(totalCount);
    },
    [onSavedCountChange]
  );

  const totalSavedCount = officialCount + altCount;

  if (activeTab === 'alternativa') {
    return (
      <MegaSenaAlternativaTab
        onCopyText={onCopyText}
        onNotify={onNotify}
        onAddBolao={onAddBolao}
        onOpenBoloes={onOpenBoloes}
        onSavedCountChange={handleAltSavedCountChange}
      />
    );
  }

  if (
    activeTab === 'volante' ||
    activeTab === 'analisador' ||
    activeTab === 'conferidor' ||
    activeTab === 'salvos'
  ) {
    return (
      <MegaSenaOfficialTools
        activeTab={activeTab}
        onChangeTab={onChangeTab}
        onCopyText={onCopyText}
        onNotify={onNotify}
        onAddBolao={onAddBolao}
        onOpenBoloes={onOpenBoloes}
        onSavedCountChange={handleOfficialTotalCountChange}
      />
    );
  }

  return (
    <div className="space-y-5">
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
        <div>
          <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#141923] dark:text-white">
            Mega-Sena · Visão Geral
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 max-w-2xl">
            Plataforma completa para a Mega-Sena Oficial da Caixa (6 a 20 dezenas, fechamentos econômicos, estatísticas e conferidor) e para a Alternativa (7 a 45 dezenas).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Universo oficial Caixa
            </div>
            <div className="mt-1 text-lg font-mono font-bold text-[#141923] dark:text-white">
              01 a {MEGASENA_TOTAL_NUMBERS} · 6 a 20 dez.
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Aposta simples R$ 5,00 (Sena, Quina e Quadra)
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Alternativa (7 a 45 dez.)
            </div>
            <div className="mt-1 text-lg font-mono font-bold text-[#009E4C] dark:text-emerald-400">
              19 faixas ativas
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Prêmios de R$ 2,20 a R$ 120.000,00 por bilhete
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-lg p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Jogos salvos na Mega-Sena
            </div>
            <div className="mt-1 text-lg font-mono font-bold text-[#141923] dark:text-white">
              {totalSavedCount} {totalSavedCount === 1 ? 'jogo' : 'jogos'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {officialCount} oficial(is) · {altCount} alternativa · {MEGASENA_PRIZE_TIERS.map((t) => t.label).join(' · ')}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {(
            [
              {
                id: 'alternativa',
                title: 'Alternativa (7–45)',
                desc: 'Gerador, analisador, simulador e tabela de prêmios de 7 a 45 dezenas.',
                icon: Sparkles,
              },
              {
                id: 'volante',
                title: 'Volante Oficial (6–20)',
                desc: 'Matriz 6×10 com Fixar/Excluir, preço Caixa, gerador e fechamentos econômicos.',
                icon: Grid3x3,
              },
              {
                id: 'analisador',
                title: 'Estatísticas Oficiais',
                desc: 'Frequência, atrasos, quentes/atrasadas e distribuição Pares/Ímpares.',
                icon: BarChart3,
              },
              {
                id: 'conferidor',
                title: 'Conferidor Caixa + Alt.',
                desc: 'Apuração automática de Sena, Quina e Quadra (incluindo múltiplas) por concurso.',
                icon: CheckSquare,
              },
              {
                id: 'salvos',
                title: `Meus Jogos (${totalSavedCount})`,
                desc: 'Gerencie jogos Oficiais e Alternativos salvos e exporte para WhatsApp/.txt/.csv.',
                icon: Bookmark,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeTab(item.id)}
                className="text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#009E4C] dark:hover:border-emerald-500 bg-white dark:bg-slate-900/40 transition-colors space-y-2"
              >
                <Icon
                  className="h-4 w-4 text-[#009E4C] dark:text-emerald-400"
                  aria-hidden="true"
                />
                <div className="text-sm font-bold text-[#141923] dark:text-white">
                  {item.title}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
