import { ArrowRight, Clover, Grid2x2, Grid3x3 } from 'lucide-react';
import type { ActiveModule } from '../types/lotomania';

interface HomePageProps {
  onSelectModule: (mod: Exclude<ActiveModule, 'home'>) => void;
  lotomaniaSavedCount: number;
  lotinhaSavedCount: number;
  megasenaSavedCount: number;
  latestLotomaniaConcurso: number | null;
  latestLotofacilConcurso: number | null;
  latestMegasenaConcurso?: number | null;
}

export function HomePage({
  onSelectModule,
  lotomaniaSavedCount,
  lotinhaSavedCount,
  megasenaSavedCount,
  latestLotomaniaConcurso,
  latestLotofacilConcurso,
  latestMegasenaConcurso,
}: HomePageProps) {
  const cards: {
    id: Exclude<ActiveModule, 'home'>;
    title: string;
    description: string;
    icon: typeof Clover;
    specs: string;
    statusText: string;
    ctaLabel: string;
    iconBoxClass: string;
    hoverBorderClass: string;
    ctaClass: string;
    topStripeClass: string;
    focusRingClass: string;
  }[] = [
    {
      id: 'megasena',
      title: 'Mega-Sena',
      description: 'Análise, estatísticas e geração de jogos.',
      icon: Clover,
      specs: '01 a 60 · Alternativa (7 a 45 dezenas) · Sena, Quina e Quadra',
      statusText: [
        megasenaSavedCount > 0
          ? `${megasenaSavedCount} jogo(s) salvo(s)`
          : 'Módulo Alternativa ativo',
        latestMegasenaConcurso ? `Conc. ${latestMegasenaConcurso}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      ctaLabel: 'Abrir Mega-Sena',
      iconBoxClass:
        'bg-[#ECFDF5] text-[#009E4C] border-[#A7F3D0] dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800/70',
      hoverBorderClass:
        'hover:border-[#009E4C] dark:hover:border-emerald-500',
      ctaClass: 'text-[#009E4C] dark:text-emerald-400',
      topStripeClass: 'bg-[#009E4C]',
      focusRingClass: 'focus-visible:outline-[#009E4C]',
    },
    {
      id: 'lotomania',
      title: 'Lotomania',
      description: 'Análise, estatísticas e geração de jogos.',
      icon: Grid2x2,
      specs: '00 a 99 · 50 dezenas · Quadrantes, Fechamentos e Alternativa',
      statusText: [
        lotomaniaSavedCount > 0
          ? `${lotomaniaSavedCount} jogo(s) salvo(s)`
          : '8 ferramentas ativas',
        latestLotomaniaConcurso ? `Conc. ${latestLotomaniaConcurso}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      ctaLabel: 'Abrir Lotomania',
      iconBoxClass:
        'bg-[#FFF4EB] text-[#EA6A00] border-[#FED7AA] dark:bg-orange-950/60 dark:text-orange-400 dark:border-orange-800/70',
      hoverBorderClass:
        'hover:border-[#EA6A00] dark:hover:border-orange-500',
      ctaClass: 'text-[#B04A00] dark:text-orange-400',
      topStripeClass: 'bg-[#EA6A00]',
      focusRingClass: 'focus-visible:outline-[#EA6A00]',
    },
    {
      id: 'lotofacil',
      title: 'Lotofácil',
      description: 'Análise, estatísticas e geração de jogos.',
      icon: Grid3x3,
      specs: '01 a 25 · Lotinha (15 a 23 dezenas) · Desdobramentos e Simulador',
      statusText: [
        lotinhaSavedCount > 0
          ? `${lotinhaSavedCount} jogo(s) salvo(s)`
          : 'Módulo Lotinha ativo',
        latestLotofacilConcurso ? `Conc. ${latestLotofacilConcurso}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      ctaLabel: 'Abrir Lotofácil',
      iconBoxClass:
        'bg-purple-50 text-[#7E22CE] border-purple-200 dark:bg-purple-950/60 dark:text-purple-400 dark:border-purple-800/70',
      hoverBorderClass:
        'hover:border-[#7E22CE] dark:hover:border-purple-500',
      ctaClass: 'text-[#7E22CE] dark:text-purple-400',
      topStripeClass: 'bg-[#7E22CE]',
      focusRingClass: 'focus-visible:outline-[#7E22CE]',
    },
  ];

  return (
    <div className="space-y-8 py-4 sm:py-8">
      {/* HERO HEADER */}
      <section className="text-center max-w-2xl mx-auto space-y-2.5 px-2">
        <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#141923] dark:text-white">
          LOTERIAS
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          Plataforma de gerenciamento, análise e geração de jogos.
        </p>
      </section>

      {/* THREE MODALITY CARDS */}
      <section
        aria-label="Modalidades disponíveis"
        className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6 items-stretch"
      >
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectModule(card.id)}
              className={`group relative text-left bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-7 flex flex-col justify-between gap-6 transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md dark:hover:shadow-black/40 focus-visible:outline-2 focus-visible:outline-offset-2 ${card.hoverBorderClass} ${card.focusRingClass}`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 left-6 right-6 h-[3px] rounded-b-full opacity-90 ${card.topStripeClass}`}
              />

              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${card.iconBoxClass}`}
                  >
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </div>
                </div>

                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[#141923] dark:text-white">
                    {card.title}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {card.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <div>{card.specs}</div>
                  <div className="font-medium text-slate-600 dark:text-slate-300">
                    {card.statusText}
                  </div>
                </div>
              </div>

              <div
                className={`inline-flex items-center gap-1.5 text-sm font-bold whitespace-nowrap ${card.ctaClass}`}
              >
                <span>{card.ctaLabel}</span>
                <ArrowRight
                  className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </div>
            </button>
          );
        })}
      </section>
    </div>
  );
}
