import type {
  BacktestRow,
  BalanceStats,
  CoverageReport,
  DrawRecord,
  FechamentoPreset,
  FechamentoPresetId,
  FechamentoResult,
  GeneratorFilters,
  GradeMode,
  PrizeTier,
  QuadrantMeta,
  SavedGame,
} from '../types/lotomania';

export const TOTAL_NUMBERS = 100;
export const BET_SIZE = 50;
export const DRAW_SIZE = 20;
export const DEFAULT_BET_PRICE = 3.0;

export const GRADE_OPTIONS: {
  mode: GradeMode;
  label: string;
  blocks: number;
  shortDesc: string;
}[] = [
  { mode: 2, label: 'Padrão 2×2', blocks: 4, shortDesc: '4 blocos (5×5)' },
  { mode: 3, label: 'Grade 3×3', blocks: 9, shortDesc: '9 blocos' },
  { mode: 4, label: 'Grade 4×4', blocks: 16, shortDesc: '16 blocos' },
  { mode: 5, label: 'Grade 5×5', blocks: 25, shortDesc: '25 blocos (2×2)' },
];

export const FECHAMENTO_PRESETS: FechamentoPreset[] = [
  {
    id: '55-11',
    label: '55 dezenas em 11 jogos',
    shortLabel: '55 nº · 11 jogos',
    dezenasCount: 55,
    jogosCount: 11,
    groupCount: 11,
    groupSize: 5,
    excludedGroupsPerGame: 1,
    garantiaMinima: 19,
    minAcertosPara15: 16,
    garantiaTexto: 'Garante mín. 19 pts',
    garantiasPorAcerto: [
      { acertosNoGrupo: 20, minimoGarantido: 19 },
      { acertosNoGrupo: 19, minimoGarantido: 18 },
      { acertosNoGrupo: 18, minimoGarantido: 17 },
      { acertosNoGrupo: 17, minimoGarantido: 16 },
      { acertosNoGrupo: 16, minimoGarantido: 15 },
    ],
    descricao:
      'Divide 55 dezenas em 11 grupos de 5 (A–K) e exclui 1 grupo por jogo. Garante 19+ acertos se as 20 estiverem nas 55 — e já garante mínimo de 15 acertos mesmo acertando só 16 das 20 sorteadas.',
  },
  {
    id: '60-6',
    label: '60 dezenas em 6 jogos',
    shortLabel: '60 nº · 6 jogos',
    dezenasCount: 60,
    jogosCount: 6,
    groupCount: 6,
    groupSize: 10,
    excludedGroupsPerGame: 1,
    garantiaMinima: 17,
    minAcertosPara15: 17,
    garantiaTexto: 'Garante mín. 17 pts',
    garantiasPorAcerto: [
      { acertosNoGrupo: 20, minimoGarantido: 17 },
      { acertosNoGrupo: 19, minimoGarantido: 16 },
      { acertosNoGrupo: 18, minimoGarantido: 15 },
      { acertosNoGrupo: 17, minimoGarantido: 15 },
      { acertosNoGrupo: 16, minimoGarantido: 14 },
    ],
    descricao:
      'Divide 60 dezenas em 6 grupos de 10 (A–F) e combina 5 por jogo. Garante 17+ acertos com 20 nas 60 — e já garante mínimo de 15 acertos mesmo acertando apenas 17 das 20 sorteadas.',
  },
  {
    id: '65-13',
    label: '65 dezenas em 13 jogos',
    shortLabel: '65 nº · 13 jogos',
    dezenasCount: 65,
    jogosCount: 13,
    groupCount: 13,
    groupSize: 5,
    excludedGroupsPerGame: 3,
    garantiaMinima: 16,
    minAcertosPara15: 19,
    garantiaTexto: 'Garante mín. 16 pts',
    garantiasPorAcerto: [
      { acertosNoGrupo: 20, minimoGarantido: 16 },
      { acertosNoGrupo: 19, minimoGarantido: 15 },
      { acertosNoGrupo: 18, minimoGarantido: 14 },
      { acertosNoGrupo: 17, minimoGarantido: 14 },
      { acertosNoGrupo: 16, minimoGarantido: 13 },
    ],
    descricao:
      'Divide 65 dezenas em 13 grupos de 5 (A–M) em rotação simétrica, excluindo 3 por jogo. Garante 16+ acertos com 20 nas 65 e mínimo de 15 acertos mesmo com 19 das 20 sorteadas.',
  },
  {
    id: '70-7',
    label: '70 dezenas em 7 jogos',
    shortLabel: '70 nº · 7 jogos',
    dezenasCount: 70,
    jogosCount: 7,
    groupCount: 7,
    groupSize: 10,
    excludedGroupsPerGame: 2,
    garantiaMinima: 15,
    minAcertosPara15: 20,
    garantiaTexto: 'Garante mín. 15 pts',
    garantiasPorAcerto: [
      { acertosNoGrupo: 20, minimoGarantido: 15 },
      { acertosNoGrupo: 19, minimoGarantido: 14 },
      { acertosNoGrupo: 18, minimoGarantido: 13 },
      { acertosNoGrupo: 17, minimoGarantido: 13 },
      { acertosNoGrupo: 16, minimoGarantido: 12 },
    ],
    descricao:
      'Divide 70 dezenas em 7 grupos de 10 (A–G) em ciclo equilibrado, mantendo 5 grupos por jogo. Opção mais econômica para 70 dezenas: se as 20 sorteadas estiverem nas 70, garante no mínimo 15 acertos.',
  },
  {
    id: '70-21',
    label: '70 dezenas em 21 jogos',
    shortLabel: '70 nº · 21 jogos',
    dezenasCount: 70,
    jogosCount: 21,
    groupCount: 7,
    groupSize: 10,
    excludedGroupsPerGame: 2,
    garantiaMinima: 15,
    minAcertosPara15: 19,
    garantiaTexto: 'Garante mín. 15 pts',
    garantiasPorAcerto: [
      { acertosNoGrupo: 20, minimoGarantido: 15 },
      { acertosNoGrupo: 19, minimoGarantido: 15 },
      { acertosNoGrupo: 18, minimoGarantido: 14 },
      { acertosNoGrupo: 17, minimoGarantido: 13 },
      { acertosNoGrupo: 16, minimoGarantido: 12 },
    ],
    descricao:
      'Divide 70 dezenas em 7 grupos de 10 (A–G) e gera todas as 21 combinações possíveis de 5 grupos. Garante mínimo de 15 acertos mesmo acertando 19 das 20 sorteadas (com 20, amplia muito as chances de 16–20).',
  },
  {
    id: '75-30',
    label: '75 dezenas em 30 jogos',
    shortLabel: '75 nº · 30 jogos',
    dezenasCount: 75,
    jogosCount: 30,
    groupCount: 15,
    groupSize: 5,
    excludedGroupsPerGame: 5,
    garantiaMinima: 15,
    minAcertosPara15: 20,
    garantiaTexto: 'Garante mín. 15 pts',
    garantiasPorAcerto: [
      { acertosNoGrupo: 20, minimoGarantido: 15 },
      { acertosNoGrupo: 19, minimoGarantido: 14 },
      { acertosNoGrupo: 18, minimoGarantido: 13 },
      { acertosNoGrupo: 17, minimoGarantido: 12 },
      { acertosNoGrupo: 16, minimoGarantido: 11 },
    ],
    descricao:
      'Divide 75 dezenas em 15 grupos de 5 (A–O) com matriz combinatória dupla (cada dezena aparece exatamente em 20 dos 30 jogos). Se as 20 sorteadas estiverem nas 75, garante 100% no mínimo 15 acertos (com maioria entre 16 e 18).',
  },
];

export function getPresetById(id: FechamentoPresetId): FechamentoPreset {
  return FECHAMENTO_PRESETS.find((p) => p.id === id) ?? FECHAMENTO_PRESETS[0];
}

// 25 primes between 00 and 99
const PRIME_SET = new Set<number>([
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83,
  89, 97,
]);

export function isMoldura(n: number): boolean {
  const r = Math.floor(n / 10);
  const c = n % 10;
  return r === 0 || r === 9 || c === 0 || c === 9;
}

export function isPrimo(n: number): boolean {
  return PRIME_SET.has(n);
}

export function formatNum(n: number): string {
  return n.toString().padStart(2, '0');
}

export function formatCurrencyBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatGameList(nums: number[]): string {
  return [...nums]
    .sort((a, b) => a - b)
    .map(formatNum)
    .join(' ');
}

export function shuffle<T>(array: T[]): T[] {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

export function getDivisoesGrade(mode: GradeMode): [number, number][] {
  switch (mode) {
    case 2:
      return [
        [0, 4],
        [5, 9],
      ];
    case 3:
      return [
        [0, 2],
        [3, 6],
        [7, 9],
      ];
    case 4:
      return [
        [0, 1],
        [2, 4],
        [5, 7],
        [8, 9],
      ];
    case 5:
      return [
        [0, 1],
        [2, 3],
        [4, 5],
        [6, 7],
        [8, 9],
      ];
  }
}

export function getIndiceQuadranteGrade(n: number, mode: GradeMode): number {
  const r = Math.floor(n / 10);
  const c = n % 10;
  const divs = getDivisoesGrade(mode);
  let rIdx = 0;
  let cIdx = 0;
  for (let i = 0; i < divs.length; i++) {
    if (r >= divs[i][0] && r <= divs[i][1]) rIdx = i;
    if (c >= divs[i][0] && c <= divs[i][1]) cIdx = i;
  }
  return rIdx * divs.length + cIdx;
}

export function getQuadrantePadrao(n: number): 0 | 1 | 2 | 3 {
  const row = Math.floor(n / 10);
  const col = n % 10;
  if (row < 5 && col < 5) return 0; // Q1
  if (row < 5 && col >= 5) return 1; // Q2
  if (row >= 5 && col < 5) return 2; // Q3
  return 3; // Q4
}

export function getBorderEnds(mode: GradeMode): Set<number> {
  const divs = getDivisoesGrade(mode);
  return new Set(divs.slice(0, -1).map((d) => d[1]));
}

export function getQuadrantsMetadata(
  mode: GradeMode,
  selected: Set<number>
): QuadrantMeta[] {
  const totalQuads = mode * mode;
  const result: QuadrantMeta[] = Array.from({ length: totalQuads }, (_, q) => ({
    index: q,
    label: `Q${q + 1}`,
    rowIdx: Math.floor(q / mode),
    colIdx: q % mode,
    total: 0,
    selected: 0,
    numbers: [],
  }));

  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    const q = getIndiceQuadranteGrade(n, mode);
    result[q].total++;
    result[q].numbers.push(n);
    if (selected.has(n)) {
      result[q].selected++;
    }
  }
  return result;
}

export function allQuadrantIndices(mode: GradeMode): Set<number> {
  const set = new Set<number>();
  for (let i = 0; i < mode * mode; i++) set.add(i);
  return set;
}

function clampVolanteCount(value: number): number {
  if (!Number.isFinite(value)) return BET_SIZE;
  return Math.max(1, Math.min(TOTAL_NUMBERS, Math.round(value)));
}

function scoreBalance(nums: number[], targetCount: number = BET_SIZE): number {
  let pares = 0;
  let baixas = 0;
  const q = [0, 0, 0, 0];
  let moldura = 0;
  for (const n of nums) {
    if (n % 2 === 0) pares++;
    if (n < 50) baixas++;
    q[getQuadrantePadrao(n)]++;
    if (isMoldura(n)) moldura++;
  }
  if (targetCount === BET_SIZE) {
    const parityPenalty = Math.abs(pares - 25) * 10;
    const halfPenalty = Math.abs(baixas - 25) * 10;
    const quadPenalty = q.reduce((acc, v) => {
      if (v === 12 || v === 13) return acc;
      return acc + Math.min(Math.abs(v - 12), Math.abs(v - 13)) * 8;
    }, 0);
    const molduraPenalty = moldura >= 16 && moldura <= 20 ? 0 : Math.abs(moldura - 18);
    return parityPenalty + halfPenalty + quadPenalty + molduraPenalty;
  }

  const halfLow = Math.floor(targetCount / 2);
  const halfHigh = Math.ceil(targetCount / 2);
  const parityDiff =
    pares >= halfLow && pares <= halfHigh
      ? 0
      : Math.min(Math.abs(pares - halfLow), Math.abs(pares - halfHigh));
  const halfDiff =
    baixas >= halfLow && baixas <= halfHigh
      ? 0
      : Math.min(Math.abs(baixas - halfLow), Math.abs(baixas - halfHigh));
  const qLow = Math.floor(targetCount / 4);
  const qHigh = Math.ceil(targetCount / 4);
  const quadPenalty = q.reduce((acc, v) => {
    if (v >= qLow && v <= qHigh) return acc;
    return acc + Math.min(Math.abs(v - qLow), Math.abs(v - qHigh)) * 8;
  }, 0);
  const expectedMoldura = Math.round(targetCount * 0.36);
  const molduraTol = Math.max(1, Math.round(targetCount * 0.04));
  const molduraPenalty =
    Math.abs(moldura - expectedMoldura) <= molduraTol
      ? 0
      : Math.abs(moldura - expectedMoldura);
  return parityDiff * 10 + halfDiff * 10 + quadPenalty + molduraPenalty;
}

export interface IdealStatRanges {
  paresMin: number;
  paresMax: number;
  paresIdealLabel: string;
  metadesMin: number;
  metadesMax: number;
  metadesIdealLabel: string;
  quadMin: number;
  quadMax: number;
  quadIdealLabel: string;
  molduraMin: number;
  molduraMax: number;
  primosMin: number;
  primosMax: number;
  maxSequencia: number;
  somaMin: number;
  somaMax: number;
  repetidasMin: number;
  repetidasMax: number;
}

export function getIdealStatRanges(count: number): IdealStatRanges {
  const n = clampVolanteCount(count);
  if (n === BET_SIZE) {
    return {
      paresMin: 23,
      paresMax: 27,
      paresIdealLabel: '25 / 25',
      metadesMin: 23,
      metadesMax: 27,
      metadesIdealLabel: '25 / 25',
      quadMin: 11,
      quadMax: 14,
      quadIdealLabel: '12 ou 13',
      molduraMin: 15,
      molduraMax: 21,
      primosMin: 10,
      primosMax: 15,
      maxSequencia: 6,
      somaMin: 2250,
      somaMax: 2700,
      repetidasMin: 8,
      repetidasMax: 12,
    };
  }

  const halfLow = Math.floor(n / 2);
  const halfHigh = Math.ceil(n / 2);
  const halfTol = Math.max(1, Math.round(n * 0.05));
  const halfLabel = halfLow === halfHigh ? `${halfLow} / ${halfHigh}` : `${halfLow} / ${halfHigh}`;

  const qLow = Math.floor(n / 4);
  const qHigh = Math.ceil(n / 4);
  const qTol = Math.max(1, Math.ceil(n * 0.04));
  const quadLabel = qLow === qHigh ? `${qLow}` : `${qLow} ou ${qHigh}`;

  const moldExp = Math.round(n * 0.36);
  const moldTol = Math.max(1, Math.round(n * 0.06));
  const molduraMin = Math.max(0, moldExp - moldTol);
  const molduraMax = Math.min(36, n, moldExp + moldTol);

  const primExp = Math.round(n * 0.25);
  const primTol = Math.max(1, Math.round(n * 0.05));
  const primosMin = Math.max(0, primExp - primTol);
  const primosMax = Math.min(25, n, primExp + primTol);

  const maxSequencia = n <= 50 ? 6 : n <= 65 ? 8 : n <= 80 ? 12 : n;

  const somaExp = Math.round(n * 49.5);
  const somaTol = Math.max(80, Math.round(n * 4.5));
  const minPossibleSum = (n * (n - 1)) / 2;
  const maxPossibleSum = (n * (199 - n)) / 2;
  const somaMin = Math.max(minPossibleSum, Math.round((somaExp - somaTol) / 10) * 10);
  const somaMax = Math.min(maxPossibleSum, Math.round((somaExp + somaTol) / 10) * 10);

  const repExp = Math.round(n * 0.2);
  const repTol = Math.max(1, Math.round(n * 0.04));
  const repetidasMin = Math.max(0, repExp - repTol);
  const repetidasMax = Math.min(DRAW_SIZE, n, repExp + repTol);

  return {
    paresMin: Math.max(0, halfLow - halfTol),
    paresMax: Math.min(50, n, halfHigh + halfTol),
    paresIdealLabel: halfLabel,
    metadesMin: Math.max(0, halfLow - halfTol),
    metadesMax: Math.min(50, n, halfHigh + halfTol),
    metadesIdealLabel: halfLabel,
    quadMin: Math.max(0, qLow - qTol),
    quadMax: Math.min(25, n, qHigh + qTol),
    quadIdealLabel: quadLabel,
    molduraMin,
    molduraMax,
    primosMin,
    primosMax,
    maxSequencia,
    somaMin,
    somaMax,
    repetidasMin,
    repetidasMax,
  };
}

export const DEFAULT_GENERATOR_FILTERS: GeneratorFilters = {
  enabled: false,
  paresMin: 23,
  paresMax: 27,
  somaMin: 2250,
  somaMax: 2700,
  molduraMin: 15,
  molduraMax: 21,
  maxSequencia: 6,
  useRepetidas: false,
  repetidasMin: 8,
  repetidasMax: 12,
};

export const STRICT_GENERATOR_FILTERS: GeneratorFilters = {
  enabled: true,
  paresMin: 24,
  paresMax: 26,
  somaMin: 2350,
  somaMax: 2600,
  molduraMin: 16,
  molduraMax: 20,
  maxSequencia: 4,
  useRepetidas: true,
  repetidasMin: 8,
  repetidasMax: 12,
};

export function scoreFilterDistance(
  nums: number[],
  filters: GeneratorFilters,
  latestDrawSet?: Set<number> | null
): number {
  if (!filters.enabled) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  let pares = 0;
  let moldura = 0;
  let soma = 0;
  let rep = 0;
  let maxSeq = sorted.length > 0 ? 1 : 0;
  let curSeq = sorted.length > 0 ? 1 : 0;

  for (let i = 0; i < sorted.length; i++) {
    const n = sorted[i];
    if (n % 2 === 0) pares++;
    if (isMoldura(n)) moldura++;
    soma += n;
    if (latestDrawSet?.has(n)) rep++;
    if (i > 0) {
      if (n === sorted[i - 1] + 1) {
        curSeq++;
        if (curSeq > maxSeq) maxSeq = curSeq;
      } else {
        curSeq = 1;
      }
    }
  }

  let pen = 0;
  const pMin = Math.min(filters.paresMin, filters.paresMax);
  const pMax = Math.max(filters.paresMin, filters.paresMax);
  if (pares < pMin) pen += (pMin - pares) * 14;
  if (pares > pMax) pen += (pares - pMax) * 14;

  const sMin = Math.min(filters.somaMin, filters.somaMax);
  const sMax = Math.max(filters.somaMin, filters.somaMax);
  if (soma < sMin) pen += ((sMin - soma) / 25) * 8;
  if (soma > sMax) pen += ((soma - sMax) / 25) * 8;

  const mMin = Math.min(filters.molduraMin, filters.molduraMax);
  const mMax = Math.max(filters.molduraMin, filters.molduraMax);
  if (moldura < mMin) pen += (mMin - moldura) * 10;
  if (moldura > mMax) pen += (moldura - mMax) * 10;

  if (maxSeq > filters.maxSequencia) {
    pen += (maxSeq - filters.maxSequencia) * 18;
  }

  if (filters.useRepetidas && latestDrawSet && latestDrawSet.size === DRAW_SIZE) {
    const rMin = Math.min(filters.repetidasMin, filters.repetidasMax);
    const rMax = Math.max(filters.repetidasMin, filters.repetidasMax);
    if (rep < rMin) pen += (rMin - rep) * 12;
    if (rep > rMax) pen += (rep - rMax) * 12;
  }

  return pen;
}

export function passesGeneratorFilters(
  nums: number[],
  filters: GeneratorFilters,
  latestDrawSet?: Set<number> | null
): boolean {
  return scoreFilterDistance(nums, filters, latestDrawSet) === 0;
}

/**
 * Generates N (default 50) balanced numbers respecting optional fixed (always included),
 * excluded (never included), and custom statistical quality filters (applied when N === 50).
 */
export function gerarJogoEquilibrado(
  fixed: Set<number> = new Set(),
  excluded: Set<number> = new Set(),
  filters?: GeneratorFilters,
  latestDrawDezenas?: number[] | null,
  targetCount: number = BET_SIZE
): { nums: number[]; exact: boolean; matchedFilters: boolean } {
  const target = clampVolanteCount(targetCount);
  const fixedArr = Array.from(fixed).filter((n) => !excluded.has(n));
  const needed = target - fixedArr.length;
  const activeFilter = target === BET_SIZE && filters?.enabled ? filters : undefined;
  const latestSet =
    latestDrawDezenas && latestDrawDezenas.length === DRAW_SIZE
      ? new Set(latestDrawDezenas)
      : null;

  if (needed <= 0) {
    const slice = fixedArr.slice(0, target).sort((a, b) => a - b);
    return {
      nums: slice,
      exact: scoreBalance(slice, target) === 0,
      matchedFilters: activeFilter
        ? passesGeneratorFilters(slice, activeFilter, latestSet)
        : true,
    };
  }

  // Fast exact path when generating standard 50 numbers with no locks and no custom filters
  if (target === BET_SIZE && fixedArr.length === 0 && excluded.size === 0 && !activeFilter) {
    for (let attempt = 0; attempt < 400; attempt++) {
      const qNums: [number[], number[], number[], number[]] = [[], [], [], []];
      for (let i = 0; i < TOTAL_NUMBERS; i++) qNums[getQuadrantePadrao(i)].push(i);
      qNums.forEach((arr) => shuffle(arr));

      const c0 = Math.random() < 0.5 ? 12 : 13;
      const c1 = 25 - c0;
      const c2 = Math.random() < 0.5 ? 12 : 13;
      const c3 = 25 - c2;
      const counts = [c0, c1, c2, c3];

      const temp: number[] = [];
      for (let q = 0; q < 4; q++) temp.push(...qNums[q].slice(0, counts[q]));
      const pares = temp.filter((n) => n % 2 === 0).length;
      if (pares === 25) {
        return { nums: temp.sort((a, b) => a - b), exact: true, matchedFilters: true };
      }
    }
  }

  // Constrained balanced search with fixed & excluded numbers
  const fixedSet = new Set(fixedArr);
  const qPools: [number[], number[], number[], number[]] = [[], [], [], []];
  const fixedPerQuad = [0, 0, 0, 0];
  for (const n of fixedArr) fixedPerQuad[getQuadrantePadrao(n)]++;

  let freeCount = 0;
  for (let i = 0; i < TOTAL_NUMBERS; i++) {
    if (!fixedSet.has(i) && !excluded.has(i)) {
      qPools[getQuadrantePadrao(i)].push(i);
      freeCount++;
    }
  }

  if (fixedArr.length + freeCount <= target) {
    const allSorted = [...fixedArr, ...qPools.flat()].sort((a, b) => a - b);
    return {
      nums: allSorted,
      exact: scoreBalance(allSorted, allSorted.length) <= 1,
      matchedFilters: activeFilter
        ? passesGeneratorFilters(allSorted, activeFilter, latestSet)
        : true,
    };
  }

  let bestNums: number[] = [];
  let bestScore = Number.POSITIVE_INFINITY;

  const attempts = target === BET_SIZE ? 550 : 350;
  for (let attempt = 0; attempt < attempts; attempt++) {
    let desired: [number, number, number, number];
    if (target === BET_SIZE) {
      const c0 = Math.random() < 0.5 ? 12 : 13;
      const c1 = 25 - c0;
      const c2 = Math.random() < 0.5 ? 12 : 13;
      const c3 = 25 - c2;
      desired = [c0, c1, c2, c3];
    } else {
      const halfLow = Math.floor(target / 2);
      const halfHigh = Math.ceil(target / 2);
      const topHalf = Math.random() < 0.5 ? halfLow : halfHigh;
      const botHalf = target - topHalf;
      const c0 = Math.random() < 0.5 ? Math.floor(topHalf / 2) : Math.ceil(topHalf / 2);
      const c1 = topHalf - c0;
      const c2 = Math.random() < 0.5 ? Math.floor(botHalf / 2) : Math.ceil(botHalf / 2);
      const c3 = botHalf - c2;
      desired = [
        Math.min(25, c0),
        Math.min(25, c1),
        Math.min(25, c2),
        Math.min(25, c3),
      ];
    }

    const addPerQuad = [0, 0, 0, 0];
    let assigned = 0;
    for (let q = 0; q < 4; q++) {
      const want = Math.max(0, desired[q] - fixedPerQuad[q]);
      const take = Math.min(want, qPools[q].length);
      addPerQuad[q] = take;
      assigned += take;
    }

    // Trim if assigned > needed
    const order = shuffle([0, 1, 2, 3]);
    while (assigned > needed) {
      let reduced = false;
      for (const q of order) {
        if (assigned > needed && addPerQuad[q] > 0) {
          addPerQuad[q]--;
          assigned--;
          reduced = true;
        }
      }
      if (!reduced) break;
    }

    // Fill if assigned < needed
    while (assigned < needed) {
      let added = false;
      for (const q of order) {
        if (assigned < needed && addPerQuad[q] < qPools[q].length) {
          addPerQuad[q]++;
          assigned++;
          added = true;
        }
      }
      if (!added) break;
    }

    const candidate = [...fixedArr];
    for (let q = 0; q < 4; q++) {
      if (addPerQuad[q] > 0) {
        const copy = shuffle([...qPools[q]]);
        candidate.push(...copy.slice(0, addPerQuad[q]));
      }
    }

    if (candidate.length !== target) continue;
    const filterPen = activeFilter
      ? scoreFilterDistance(candidate, activeFilter, latestSet) * 5
      : 0;
    const score = scoreBalance(candidate, target) + filterPen;
    if (score < bestScore) {
      bestScore = score;
      bestNums = candidate;
      if (filterPen === 0 && score === 0) break;
    }
  }

  if (bestNums.length === 0) {
    const allAvail = qPools.flat();
    shuffle(allAvail);
    bestNums = [...fixedArr, ...allAvail.slice(0, needed)];
  }

  const finalSorted = bestNums.sort((a, b) => a - b);
  return {
    nums: finalSorted,
    exact: scoreBalance(finalSorted, target) <= 1,
    matchedFilters: activeFilter
      ? passesGeneratorFilters(finalSorted, activeFilter, latestSet)
      : true,
  };
}

/**
 * Generates N (default 50) numbers distributed proportionally across flagged quadrants,
 * keeping all fixed numbers and skipping all excluded numbers.
 */
export function gerarNosQuadrantes(
  quadrantesFlegados: Set<number>,
  mode: GradeMode,
  fixed: Set<number> = new Set(),
  excluded: Set<number> = new Set(),
  targetCount: number = BET_SIZE
): { ok: true; nums: number[] } | { ok: false; error: string } {
  const target = clampVolanteCount(targetCount);
  if (quadrantesFlegados.size === 0) {
    return {
      ok: false,
      error: 'Marque pelo menos um quadrante antes de gerar as dezenas.',
    };
  }

  const escolhidos = new Set<number>();
  fixed.forEach((n) => {
    if (!excluded.has(n)) escolhidos.add(n);
  });

  if (escolhidos.size > target) {
    return {
      ok: false,
      error: `Você tem ${escolhidos.size} dezenas fixas, acima da meta de ${target}. Aumente o total ou destrave fixas.`,
    };
  }

  const orderedQuads = Array.from(quadrantesFlegados).sort((a, b) => a - b);
  const pools: number[][] = orderedQuads.map((q) => {
    const nums: number[] = [];
    for (let i = 0; i < TOTAL_NUMBERS; i++) {
      if (
        getIndiceQuadranteGrade(i, mode) === q &&
        !escolhidos.has(i) &&
        !excluded.has(i)
      ) {
        nums.push(i);
      }
    }
    return shuffle(nums);
  });

  const totalPool = pools.reduce((acc, p) => acc + p.length, 0);
  const totalPossivel = escolhidos.size + totalPool;

  if (totalPossivel < target) {
    const motivo =
      excluded.size > 0
        ? ` (considerando ${excluded.size} excluída${excluded.size === 1 ? '' : 's'})`
        : '';
    return {
      ok: false,
      error: `Disponíveis apenas ${totalPossivel} de ${target} dezenas nos blocos marcados${motivo}. Marque mais quadrantes ou libere excluídas.`,
    };
  }

  let idx = 0;
  let guard = 0;
  const maxGuard = TOTAL_NUMBERS * pools.length + 200;
  while (escolhidos.size < target && guard < maxGuard) {
    const pool = pools[idx % pools.length];
    if (pool.length > 0) {
      const picked = pool.pop();
      if (picked !== undefined) escolhidos.add(picked);
    }
    idx++;
    guard++;
  }

  return { ok: true, nums: Array.from(escolhidos).sort((a, b) => a - b) };
}

export function completarRestante(
  selected: Set<number>,
  excluded: Set<number> = new Set(),
  targetCount: number = BET_SIZE
): { nums: number[]; added: number; shortBy: number } {
  const target = clampVolanteCount(targetCount);
  const result = new Set(selected);
  const before = result.size;
  const disponiveis: number[] = [];
  for (let i = 0; i < TOTAL_NUMBERS; i++) {
    if (!result.has(i) && !excluded.has(i)) disponiveis.push(i);
  }
  shuffle(disponiveis);
  while (result.size < target && disponiveis.length > 0) {
    const next = disponiveis.pop();
    if (next !== undefined) result.add(next);
  }
  const nums = Array.from(result).sort((a, b) => a - b);
  return {
    nums,
    added: nums.length - before,
    shortBy: Math.max(0, target - nums.length),
  };
}

export function getEspelho(selected: Set<number>): number[] {
  const espelho: number[] = [];
  for (let i = 0; i < TOTAL_NUMBERS; i++) {
    if (!selected.has(i)) espelho.push(i);
  }
  return espelho;
}

export function calcularEstatisticas(
  selected: Set<number>,
  ultimoConcursoDezenas?: number[] | null
): BalanceStats {
  const arr = Array.from(selected).sort((a, b) => a - b);
  const total = arr.length;
  let pares = 0;
  let baixas = 0;
  let moldura = 0;
  let primos = 0;
  let soma = 0;

  const quadrantes: [number, number, number, number] = [0, 0, 0, 0];
  const rowCounts = Array.from({ length: 10 }, () => 0);
  const colCounts = Array.from({ length: 10 }, () => 0);

  for (const n of arr) {
    if (n % 2 === 0) pares++;
    if (n < 50) baixas++;
    if (isMoldura(n)) moldura++;
    if (isPrimo(n)) primos++;
    soma += n;
    quadrantes[getQuadrantePadrao(n)]++;
    rowCounts[Math.floor(n / 10)]++;
    colCounts[n % 10]++;
  }

  const impares = total - pares;
  const altas = total - baixas;
  const miolo = total - moldura;

  const linhasCheias = rowCounts.filter((c) => c === 10).length;
  const colunasCheias = colCounts.filter((c) => c === 10).length;

  // Consecutive sequences
  let maiorSequencia = arr.length > 0 ? 1 : 0;
  let seqAtual = arr.length > 0 ? 1 : 0;
  let paresConsecutivos = 0;
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] === arr[i - 1] + 1) {
      seqAtual++;
      paresConsecutivos++;
      if (seqAtual > maiorSequencia) maiorSequencia = seqAtual;
    } else {
      seqAtual = 1;
    }
  }

  // Repeats from latest draw
  let repetidasUltimo: number | null = null;
  if (ultimoConcursoDezenas && ultimoConcursoDezenas.length === DRAW_SIZE) {
    const drawSet = new Set(ultimoConcursoDezenas);
    repetidasUltimo = arr.filter((n) => drawSet.has(n)).length;
  }

  const ranges = total > 0 ? getIdealStatRanges(total) : null;

  return {
    total,
    pares,
    impares,
    paresOk: Boolean(ranges && pares >= ranges.paresMin && pares <= ranges.paresMax),
    baixas,
    altas,
    metadesOk: Boolean(ranges && baixas >= ranges.metadesMin && baixas <= ranges.metadesMax),
    quadrantes,
    quadrantesOk: Boolean(
      ranges && quadrantes.every((v) => v >= ranges.quadMin && v <= ranges.quadMax)
    ),
    linhasCheias,
    colunasCheias,
    linhasOk: linhasCheias === 0 && colunasCheias === 0,
    rowCounts,
    colCounts,
    moldura,
    miolo,
    molduraOk: Boolean(ranges && moldura >= ranges.molduraMin && moldura <= ranges.molduraMax),
    primos,
    primosOk: Boolean(ranges && primos >= ranges.primosMin && primos <= ranges.primosMax),
    maiorSequencia,
    paresConsecutivos,
    sequenciaOk: Boolean(ranges && maiorSequencia <= ranges.maxSequencia),
    soma,
    somaOk: Boolean(ranges && soma >= ranges.somaMin && soma <= ranges.somaMax),
    repetidasUltimo,
    repetidasOk: Boolean(
      ranges &&
        repetidasUltimo !== null &&
        repetidasUltimo >= ranges.repetidasMin &&
        repetidasUltimo <= ranges.repetidasMax
    ),
  };
}

/**
 * Generates N balanced numbers across the 4 standard quadrants (respecting fixed/excluded if given).
 */
export function gerarDezenasEquilibradasParaFechamento(
  targetCount: number,
  fixed: Set<number> = new Set(),
  excluded: Set<number> = new Set()
): number[] {
  const chosen = new Set<number>();
  fixed.forEach((n) => {
    if (!excluded.has(n) && chosen.size < targetCount) chosen.add(n);
  });

  const qNums: [number[], number[], number[], number[]] = [[], [], [], []];
  for (let i = 0; i < TOTAL_NUMBERS; i++) {
    if (!chosen.has(i) && !excluded.has(i)) {
      qNums[getQuadrantePadrao(i)].push(i);
    }
  }
  qNums.forEach((arr) => shuffle(arr));

  const qOrder = shuffle([0, 1, 2, 3]);
  let idx = 0;
  let guard = 0;
  while (chosen.size < targetCount && guard < 500) {
    const q = qOrder[idx % 4];
    if (qNums[q].length > 0) {
      const picked = qNums[q].pop();
      if (picked !== undefined) chosen.add(picked);
    }
    idx++;
    guard++;
  }

  return Array.from(chosen).sort((a, b) => a - b);
}

const GROUP_LETTERS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O',
];

// Two complementary Z_15 cyclic orbits forming an exact C(15, 10, 5) covering design
// (exhaustively verified over all integer compositions x in {0..5}^15 with sum(x) = 20:
// min excluded sum is always <= 5, proving >= 15 guaranteed hits across the 30 games).
const COVER_75_30_ORBITS: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 8],
  [0, 1, 4, 10, 12],
];

function buildExcludedGroupSets(preset: FechamentoPreset): number[][] {
  if (preset.id === '60-6') {
    // Preserve exact original ordering: Game 1 excludes F (5), ..., Game 6 excludes A (0)
    return Array.from({ length: 6 }, (_, i) => [5 - i]);
  }
  if (preset.id === '70-21') {
    // All C(7, 2) = 21 pairs of excluded groups
    const pairs: number[][] = [];
    for (let a = 0; a < 7; a++) {
      for (let b = a + 1; b < 7; b++) {
        pairs.push([a, b]);
      }
    }
    return pairs;
  }
  if (preset.id === '75-30') {
    const sets: number[][] = [];
    for (const rep of COVER_75_30_ORBITS) {
      for (let shift = 0; shift < 15; shift++) {
        sets.push(rep.map((v) => (v + shift) % 15).sort((a, b) => a - b));
      }
    }
    return sets;
  }
  // Cyclic balanced design (55-11, 65-13, 70-7)
  return Array.from({ length: preset.jogosCount }, (_, gameIdx) =>
    Array.from(
      { length: preset.excludedGroupsPerGame },
      (_, k) => (gameIdx + k) % preset.groupCount
    ).sort((a, b) => a - b)
  );
}

/**
 * Builds mathematical cyclic/combinatorial closure for the selected preset.
 */
export function montarFechamento(
  presetId: FechamentoPresetId,
  dezenasEscolhidas: number[]
): FechamentoResult {
  const preset = getPresetById(presetId);
  const sorted = [...dezenasEscolhidas].sort((a, b) => a - b);
  const pool = shuffle([...sorted]);

  const grupos = Array.from({ length: preset.groupCount }, (_, i) => {
    const letra = GROUP_LETTERS[i];
    return {
      letra,
      nome: `Grupo ${letra}`,
      nums: pool
        .slice(i * preset.groupSize, (i + 1) * preset.groupSize)
        .sort((a, b) => a - b),
    };
  });

  const excludedMatrix = buildExcludedGroupSets(preset);

  const jogos = excludedMatrix.map((excludedArr, gameIdx) => {
    const excludedSet = new Set(excludedArr);
    const includedIndices: number[] = [];
    const excludedLetters: string[] = [];
    for (let g = 0; g < preset.groupCount; g++) {
      if (excludedSet.has(g)) {
        excludedLetters.push(grupos[g].letra);
      } else {
        includedIndices.push(g);
      }
    }

    const includedLabel =
      includedIndices.length <= 6
        ? includedIndices.map((i) => grupos[i].letra).join(' + ')
        : `${includedIndices.length} grupos`;
    const excludedLabel = excludedLetters.join(', ');
    const titulo =
      preset.id === '60-6' || preset.id === '70-21'
        ? `Jogo ${gameIdx + 1} (${includedLabel})`
        : `Jogo ${gameIdx + 1} (fora: ${excludedLabel})`;

    const nums = includedIndices
      .flatMap((i) => grupos[i].nums)
      .sort((a, b) => a - b);

    return {
      id: `fech-${preset.id}-${gameIdx + 1}`,
      titulo,
      gruposLabel: includedLabel,
      grupoExcluido: excludedLabel,
      nums,
    };
  });

  return {
    presetId,
    dezenasEscolhidas: sorted,
    grupos,
    jogos,
    createdAt: new Date().toISOString(),
  };
}

export function simularSorteio20(): number[] {
  const all = Array.from({ length: TOTAL_NUMBERS }, (_, i) => i);
  shuffle(all);
  return all.slice(0, DRAW_SIZE).sort((a, b) => a - b);
}

export function parseNumeros(str: string): number[] {
  const matches = str.match(/\d+/g);
  if (!matches) return [];
  const set = new Set<number>();
  for (const m of matches) {
    if (m.length > 2 && parseInt(m, 10) > 99) continue;
    const n = parseInt(m, 10);
    if (n >= 0 && n <= 99) set.add(n);
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function getFaixaPremio(acertos: number): PrizeTier {
  if (acertos === 20) {
    return { premiado: true, label: 'Faixa principal (20 acertos)', curto: 'Prêmio máximo' };
  }
  if (acertos === 0) {
    return { premiado: true, label: 'Faixa premiada (0 acertos)', curto: 'Premiado (0)' };
  }
  if (acertos >= 15) {
    return {
      premiado: true,
      label: `Faixa premiada (${acertos} acertos)`,
      curto: 'Premiado',
    };
  }
  return {
    premiado: false,
    label: 'Fora das faixas de prêmio',
    curto: 'Não premiado',
  };
}

export function calcularBacktest(
  games: { id: string; titulo: string; categoriaLabel: string; nums: number[] }[],
  history: DrawRecord[]
): BacktestRow[] {
  if (history.length === 0) return [];
  const drawSets = history.map((h) => new Set(h.dezenas));

  return games.map((g) => {
    const faixas = { zero: 0, p15: 0, p16: 0, p17: 0, p18: 0, p19: 0, p20: 0 };
    let totalPremiados = 0;
    let melhorAcerto = 0;
    let menorAcerto = 20;
    let somaAcertos = 0;

    for (const dSet of drawSets) {
      let hits = 0;
      for (const n of g.nums) {
        if (dSet.has(n)) hits++;
      }
      somaAcertos += hits;
      if (hits > melhorAcerto) melhorAcerto = hits;
      if (hits < menorAcerto) menorAcerto = hits;

      if (hits === 0) {
        faixas.zero++;
        totalPremiados++;
      } else if (hits === 15) {
        faixas.p15++;
        totalPremiados++;
      } else if (hits === 16) {
        faixas.p16++;
        totalPremiados++;
      } else if (hits === 17) {
        faixas.p17++;
        totalPremiados++;
      } else if (hits === 18) {
        faixas.p18++;
        totalPremiados++;
      } else if (hits === 19) {
        faixas.p19++;
        totalPremiados++;
      } else if (hits === 20) {
        faixas.p20++;
        totalPremiados++;
      }
    }

    return {
      id: g.id,
      titulo: g.titulo,
      categoriaLabel: g.categoriaLabel,
      concursosTestados: history.length,
      totalPremiados,
      faixas,
      melhorAcerto,
      menorAcerto,
      mediaAcertos: somaAcertos / history.length,
    };
  });
}

export function calcularCobertura(games: SavedGame[]): CoverageReport {
  const frequencies = Array.from({ length: TOTAL_NUMBERS }, () => 0);
  for (const g of games) {
    for (const n of g.nums) {
      if (n >= 0 && n < TOTAL_NUMBERS) frequencies[n]++;
    }
  }

  let coveredCount = 0;
  let maxFreq = 0;
  const uncoveredNumbers: number[] = [];

  for (let n = 0; n < TOTAL_NUMBERS; n++) {
    if (frequencies[n] > 0) coveredCount++;
    else uncoveredNumbers.push(n);
    if (frequencies[n] > maxFreq) maxFreq = frequencies[n];
  }

  const mostFrequentNumbers: number[] = [];
  if (maxFreq > 0) {
    for (let n = 0; n < TOTAL_NUMBERS; n++) {
      if (frequencies[n] === maxFreq) mostFrequentNumbers.push(n);
    }
  }

  let avgOverlap: number | null = null;
  let maxOverlap: number | null = null;
  let minOverlap: number | null = null;

  if (games.length >= 2) {
    const sets = games.map((g) => new Set(g.nums));
    let sum = 0;
    let pairs = 0;
    let maxO = 0;
    let minO = TOTAL_NUMBERS;
    for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        let common = 0;
        for (const n of games[i].nums) {
          if (sets[j].has(n)) common++;
        }
        sum += common;
        pairs++;
        if (common > maxO) maxO = common;
        if (common < minO) minO = common;
      }
    }
    avgOverlap = pairs > 0 ? sum / pairs : null;
    maxOverlap = maxO;
    minOverlap = minO;
  }

  return {
    frequencies,
    coveredCount,
    uncoveredNumbers,
    maxFreq,
    mostFrequentNumbers,
    avgOverlap,
    maxOverlap,
    minOverlap,
    gameCount: games.length,
  };
}

export function buildBolaoWhatsAppText(params: {
  titulo: string;
  concursoNota?: string;
  jogos: { titulo: string; nums: number[] }[];
  incluirEspelho: boolean;
  valorAposta: number;
  cotas: number;
}): string {
  const { titulo, concursoNota, jogos, incluirEspelho, valorAposta, cotas } = params;
  const totalVolantes = jogos.length * (incluirEspelho ? 2 : 1);
  const totalCost = totalVolantes * valorAposta;
  const safeCotas = Math.max(1, cotas);
  const perShare = totalCost / safeCotas;

  const lines: string[] = [
    `*${titulo}*`,
    ...(concursoNota ? [`Concurso / obs.: ${concursoNota}`] : []),
    `Volantes: ${totalVolantes} (${jogos.length} jogo${jogos.length === 1 ? '' : 's'}${
      incluirEspelho ? ' + aposta-espelho' : ''
    })`,
    `Valor por aposta: ${formatCurrencyBRL(valorAposta)}`,
    `Custo total: *${formatCurrencyBRL(totalCost)}*`,
    ...(safeCotas > 1
      ? [`Divisão: ${safeCotas} cotas de *${formatCurrencyBRL(perShare)}*`]
      : []),
    '',
  ];

  jogos.forEach((g, idx) => {
    lines.push(`*${idx + 1}. ${g.titulo}*`);
    lines.push(formatGameList(g.nums));
    lines.push('');
  });

  return lines.join('\n').trim();
}

export function formatDateTimeBR(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildGamesExportText(
  header: string,
  games: { titulo: string; nums: number[]; nota?: string }[]
): string {
  const lines: string[] = [
    header,
    `Exportado em: ${new Date().toLocaleString('pt-BR')}`,
    `Total de jogos: ${games.length}`,
    '',
  ];
  games.forEach((g, idx) => {
    lines.push(`${idx + 1}. ${g.titulo}${g.nota ? ` — ${g.nota}` : ''}`);
    const sorted = [...g.nums].sort((a, b) => a - b).map(formatNum);
    for (let r = 0; r < sorted.length; r += 10) {
      lines.push(`   ${sorted.slice(r, r + 10).join('  ')}`);
    }
    lines.push('');
  });
  return lines.join('\n');
}
