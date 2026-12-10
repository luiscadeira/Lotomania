# Página 5 — 19 pontos (`Pontos19Tab.tsx`)

[← Voltar ao README principal](../../README.md)

![Tela 19 pontos — Sistema Lotomania](../imagens/05-19-pontos.png)

A página **19 pontos** é um planejador combinatório e estatístico dedicado a conjuntos de **50 a 85 dezenas** e carteiras de **1 a 100 jogos**, medindo garantias matemáticas exatas e probabilidades de atingir **19+ acertos** na Lotomania.

---

## Principais Funcionalidades

- **Configuração de Conjunto e Orçamento**:
  - Escolha do tamanho do conjunto (`50` a `85` dezenas, com atalhos `50`, `51`, `52`, `55`, `58`, `60`, `65`, `70`, `75`) e quantidade de jogos (`1` a `100` apostas de 50 dezenas).
  - Cálculo automático de investimento total baseado no valor da aposta (`betPrice`).
- **Garantias Matemáticas vs. Estimativas Probabilísticas**:
  - Verificação automática de garantia exata de **19 acertos** (`checkExact19Guarantee`, `maxPoolForExact19`, `theoreticalMinGamesFor19`).
  - Guia comparativo e matriz de referência (`poolSize` × `quantidade de jogos`) exibindo cobertura exata (`100%`) e probabilidade simulada (`simulateMatrixCoverage`).
- **Ranqueamento e Seleção Estatística (`src/utils/pontos19.ts`)**:
  - Modos de ranqueamento (`BEST_NUMBER_RANK_MODES`): escore combinado, maior frequência ou maior atraso na janela histórica selecionada.
  - Suporte a dezenas **Fixas**, importação do **Volante** ou **Fechamento**, colagem de texto e destaque do **Último concurso**.
- **Geração e Backtest Histórico**:
  - Gera matriz otimizada (`buildOptimized19Matrix`) reduzindo sobreposições e equilibrando quadrantes.
  - Testa os jogos gerados contra o histórico oficial (`evaluate19GamesOnHistory`) e permite salvar individualmente ou em lote em **Meus Jogos** ou abrir no **Preencher volantes**.
