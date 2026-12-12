export type MegaSenaTabId =
  | 'visao-geral'
  | 'alternativa'
  | 'volante'
  | 'analisador'
  | 'conferidor'
  | 'salvos';

export type MegaSenaOfficialOrigin = 'manual' | 'equilibrado' | 'surpresinha' | 'fechamento';

export interface MegaSenaSavedGame {
  id: string;
  titulo: string;
  nums: number[];
  stake?: number;
  origin?: MegaSenaOfficialOrigin;
  nota?: string;
  createdAt: string;
}

export interface MegaSenaDrawRecord {
  concurso: number;
  data: string;
  dezenas: number[];
}
