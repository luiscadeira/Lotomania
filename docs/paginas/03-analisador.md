# Página 3 — Analisador (`AnalisadorTab.tsx`)

[← Voltar ao README principal](../../README.md)

![Tela Analisador — Sistema Lotomania](../imagens/03-analisador.png)

A página **Analisador** estuda o histórico oficial de concursos da Lotomania para identificar tendências estatísticas, atrasos, ciclos e padrões estruturais, além de gerar apostas baseadas nesses indicadores.

---

## Principais Funcionalidades

- **Janelas de análise configuráveis (`ANALYSIS_WINDOWS`)**:
  - Analisa últimos `10`, `20`, `50`, `100`, `200`, `500` concursos ou **Todos os concursos** disponíveis na base oficial + histórico local.
  - Botão **Último concurso** para destacar ou inspecionar imediatamente as 20 dezenas mais recentes e enviar para o **Conferidor**.
- **Grade Estatística Interativa (00 a 99)**:
  - Visualizações por **Frequência (Quentes/Frias)**, **Atraso atual** e **Tendência para 0 Pontos**.
  - Sobreposição visual com jogos do **Volante**, **Fechamento** ou **Meus Jogos** e divisão por grades (`2×2` a `5×5`).
- **Módulos Estatísticos Integrados**:
  - **Ciclos da Lotomania (`CyclePatternsSection`)**: acompanha dezenas faltantes para fechamento do ciclo atual e histórico de duração dos ciclos.
  - **Mapa de Quadrantes (`QuadrantHeatmapSection`)**: distribuição histórica nos quadrantes e linhas/colunas.
  - **Repetições entre Concursos (`DrawRepeatsSection`)**: quantidade de dezenas repetidas de um concurso para o seguinte.
  - **Analisador por Total de Dezenas (`CustomPoolAnalyzerSection`)**: permite montar grupos personalizados, testar desempenho histórico e enviar para **Fechamento** ou **Meus Jogos**.
- **Gerador Inteligente por Estratégias**:
  - Gera múltiplas combinações usando estratégias estatísticas (`SMART_STRATEGIES`) e filtros avançados, com avaliação histórica automática, exportação e salvamento em lote.
