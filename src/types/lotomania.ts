export type GradeMode = 2 | 3 | 4 | 5;

export type LotteryModality = 'lotomania' | 'lotofacil' | 'megasena';

export type ActiveModule = 'home' | LotteryModality;

export type TabId =
  | 'volante'
  | 'fechamento'
  | 'analisador'
  | 'imagem'
  | 'alternativa'
  | 'loto85'
  | 'pontos19'
  | 'zeropontos'
  | 'conferidor'
  | 'salvos';

export type VolanteBrushMode = 'normal' | 'fixar' | 'excluir';

export type FechamentoPresetId =
  | '55-11'
  | '60-6'
  | '65-13'
  | '70-7'
  | '70-21'
  | '75-30';

export interface FechamentoGuaranteeStep {
  acertosNoGrupo: number;
  minimoGarantido: number;
}

export interface FechamentoPreset {
  id: FechamentoPresetId;
  label: string;
  shortLabel: string;
  dezenasCount: number;
  jogosCount: number;
  groupCount: number;
  groupSize: number;
  excludedGroupsPerGame: number;
  garantiaMinima: number;
  minAcertosPara15: number;
  garantiaTexto: string;
  garantiasPorAcerto: FechamentoGuaranteeStep[];
  descricao: string;
}

export interface QuadrantMeta {
  index: number;
  label: string;
  rowIdx: number;
  colIdx: number;
  total: number;
  selected: number;
  numbers: number[];
}

export interface BalanceStats {
  total: number;
  pares: number;
  impares: number;
  paresOk: boolean;
  baixas: number;
  altas: number;
  metadesOk: boolean;
  quadrantes: [number, number, number, number];
  quadrantesOk: boolean;
  linhasCheias: number;
  colunasCheias: number;
  linhasOk: boolean;
  rowCounts: number[];
  colCounts: number[];
  // Advanced metrics
  moldura: number;
  miolo: number;
  molduraOk: boolean;
  primos: number;
  primosOk: boolean;
  maiorSequencia: number;
  paresConsecutivos: number;
  sequenciaOk: boolean;
  soma: number;
  somaOk: boolean;
  repetidasUltimo: number | null;
  repetidasOk: boolean;
}

export interface FechamentoGame {
  id: string;
  titulo: string;
  gruposLabel: string;
  grupoExcluido: string;
  nums: number[];
}

export interface FechamentoResult {
  presetId: FechamentoPresetId;
  dezenasEscolhidas: number[];
  grupos: {
    letra: string;
    nome: string;
    nums: number[];
  }[];
  jogos: FechamentoGame[];
  createdAt: string;
}

export type SavedGameOrigin = 'principal' | 'espelho' | 'fechamento' | 'manual';

export interface VolanteLoadMeta {
  origemLabel?: string;
  saveOrigin?: SavedGameOrigin;
  nota?: string;
}

export interface VolanteSourceMeta {
  titulo: string;
  origemLabel: string;
  saveOrigin: SavedGameOrigin;
  nota?: string;
}

export interface SavedGame {
  id: string;
  titulo: string;
  origem: SavedGameOrigin;
  nums: number[];
  nota?: string;
  createdAt: string;
}

export interface DrawRecord {
  id: string;
  concurso: number | null;
  label: string;
  data: string;
  dezenas: number[];
  acumulado?: boolean;
  valorEstimadoProximo?: number | null;
  proximoConcurso?: number | null;
  origem: 'oficial' | 'manual' | 'simulado';
  fonte?: string;
  savedAt: string;
}

export interface PrizeTier {
  premiado: boolean;
  label: string;
  curto: string;
}

export interface CheckedGame {
  id: string;
  titulo: string;
  categoria: 'volante' | 'fechamento' | 'salvos';
  categoriaLabel: string;
  nums: number[];
  acertos: number;
  tier: PrizeTier;
}

export interface BacktestRow {
  id: string;
  titulo: string;
  categoriaLabel: string;
  concursosTestados: number;
  totalPremiados: number;
  faixas: {
    zero: number;
    p15: number;
    p16: number;
    p17: number;
    p18: number;
    p19: number;
    p20: number;
  };
  melhorAcerto: number;
  menorAcerto: number;
  mediaAcertos: number;
}

export interface CoverageReport {
  frequencies: number[]; // length 100
  coveredCount: number;
  uncoveredNumbers: number[];
  maxFreq: number;
  mostFrequentNumbers: number[];
  avgOverlap: number | null;
  maxOverlap: number | null;
  minOverlap: number | null;
  gameCount: number;
}

export type ToastKind = 'success' | 'info' | 'warning';

export interface ToastMessage {
  id: number;
  text: string;
  kind: ToastKind;
}

export interface GeneratorFilters {
  enabled: boolean;
  paresMin: number;
  paresMax: number;
  somaMin: number;
  somaMax: number;
  molduraMin: number;
  molduraMax: number;
  maxSequencia: number;
  useRepetidas: boolean;
  repetidasMin: number;
  repetidasMax: number;
}

export interface BolaoParticipant {
  id: string;
  nome: string;
  cotas: number;
  pago: boolean;
}

export interface BolaoRecord {
  id: string;
  titulo: string;
  modalidade?: LotteryModality;
  concurso: string;
  data: string;
  jogosCount: number;
  incluirEspelho: boolean;
  valorAposta: number;
  premioRecebido: number;
  participantes: BolaoParticipant[];
  nota?: string;
  createdAt: string;
}

export interface TicketFillItem {
  id: string;
  titulo: string;
  subtitulo?: string;
  nums: number[];
  isMirror?: boolean;
}

export type Loto85Criterion = 'recente' | 'atrasada' | 'ambos' | 'eliminada';

export interface Loto85BacktestSummary {
  testedCount: number;
  hits20Count: number;
  hits19Count: number;
  hits18Count: number;
  avgHitsIn85: number;
  avgHitsIn15: number;
  coverage20Pct: number;
  coverage18PlusPct: number;
  randomHits20Count: number;
  randomAvgHits: number;
  netProfitAlt: number;
}

export interface Loto85SavedAnalysis {
  id: string;
  titulo: string;
  createdAt: string;
  referenceConcurso: number | null;
  referenceDate: string;
  recentDrawsCount: number;
  recentTargetCount: number;
  overdueTargetCount: number;
  selected85: number[];
  eliminated15: number[];
  recentOnlyNums: number[];
  overdueOnlyNums: number[];
  bothCriteriaNums: number[];
  criteriaSummary: string;
  avgDelaySelected: number;
  avgDelayEliminated: number;
  repeatsFromLastDraw: number;
  backtestSummary?: Loto85BacktestSummary | null;
}

