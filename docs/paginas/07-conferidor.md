# Página 7 — Conferidor (`ConferidorTab.tsx`)

[← Voltar ao README principal](../../README.md)

![Tela Conferidor — Sistema Lotomania](../imagens/07-conferidor.png)

A página **Conferidor** centraliza a apuração de resultados oficiais ou simulados para todos os jogos ativos no **Volante**, no **Fechamento** e em **Meus Jogos**, além de oferecer backtest histórico completo.

---

## Principais Funcionalidades

- **Busca Automática de Resultados Oficiais**:
  - Consulta o último concurso ou um número específico via `/api/lotomania/resultado`.
  - Permite também digitar/colar manualmente as 20 dezenas ou sortear um resultado simulado de 20 dezenas (`simularSorteio20`).
  - Salva resultados consultados no histórico local e sincroniza na nuvem quando conectado.
- **Conferência Unificada por Escopo**:
  - Confere simultaneamente jogos do **Volante**, do **Fechamento** e de **Meus Jogos**, com filtros por origem ou apenas **Premiados** (`0`, `15`, `16`, `17`, `18`, `19` ou `20` acertos).
  - Destaca exatamente as dezenas acertadas em cada cartela (`NumberMatrix`) e calcula investimento e faixas atingidas.
- **Simulador Histórico Completo (`HistoricalSimulatorSection.tsx`)**:
  - Permite rodar **backtest** das apostas contra centenas ou milhares de concursos oficiais anteriores (`calcularBacktest`), exibindo melhor acerto, menor acerto, média e distribuição completa por faixa (`0` e `15–20` pontos).
