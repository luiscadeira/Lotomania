# Página 6 — 0 Pontos (`ZeroPontosTab.tsx`)

[← Voltar ao README principal](../../README.md)

![Tela 0 Pontos — Sistema Lotomania](../imagens/06-0-pontos.png)

A página **0 Pontos** é um módulo especializado na faixa oficial de **zero acertos** da Lotomania, utilizando lógica de **conjuntos complementares**, estatísticas históricas de baixa incidência e filtros específicos para evitar dezenas repetidas dos concursos recentes.

---

## Lógica Matemática dos Conjuntos Complementares

Na Lotomania, cada aposta marca **Conjunto A (50 dezenas jogadas)** e deixa de fora o **Conjunto B (50 dezenas excluídas)**. O prêmio de **0 pontos** ocorre quando todas as 20 dezenas sorteadas caem exclusivamente no **Conjunto B**.

---

## Principais Funcionalidades

- **Estratégias Dedicadas a 0 Pontos (`ZERO_STRATEGIES`)**:
  - **Complemento frio**: prioriza as 50 dezenas com menor frequência histórica na janela escolhida.
  - **Máximo atraso**: combina dezenas ausentes há mais concursos com baixa incidência recente.
  - **Anti-último concurso**: mantém as 20 dezenas do último sorteio fora do jogo principal para evitar repetições consecutivas.
  - **Par complementar (50+50)**: gera jogo principal e seu espelho cobrindo integralmente as 100 dezenas.
- **Filtros Inteligentes na Geração**:
  - **Não último concurso**: garante que nenhuma das 20 dezenas do concurso mais recente entre na grade gerada.
  - **Não últimos 2**: exclui a união das dezenas sorteadas nos 2 últimos concursos.
  - **Equilibrar quadrantes (12–13/bloco)**: distribui os 50 números de forma homogênea entre os 4 quadrantes (`Q1`, `Q2`, `Q3`, `Q4`) para evitar concentração em blocos.
- **Avaliação Histórica e Último Concurso**:
  - Botão **Último concurso** para visualizar/destacar as 20 dezenas mais recentes no mapa de `00` a `99`.
  - Simula automaticamente quantas vezes cada jogo gerado teria feito **0 pontos**, 1 acerto, 2 acertos e média de acertos no histórico oficial, com salvamento direto em **Meus Jogos**.
