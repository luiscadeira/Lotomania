# Página 1 — Volante (`VolanteTab.tsx`)

[← Voltar ao README principal](../../README.md)

![Tela Volante — Sistema Lotomania](../imagens/01-volante.png)

A página **Volante** é a cartela interativa principal do **Sistema Lotomania**, permitindo montar jogos de 1 a 100 dezenas (padrão oficial de 50 dezenas) com análise estatística em tempo real e travas avançadas.

---

## Principais Funcionalidades

- **Grade completa de 00 a 99**:
  - Três modos de pincel (`VolanteBrushMode`): **Normal** (selecionar/desmarcar), **Fixar** (trava a dezena no jogo) e **Excluir** (impede a dezena de ser sorteada pelos geradores).
  - Ajuste livre da meta de dezenas (`targetCount`, de `1` a `100`) com atalhos rápidos (`50`, `55`, `60`, `65`, `70`, `75`, `80`) e ajuste automático excedente.
- **Seleção por Quadrantes / Blocos**:
  - Modos visuais configuráveis: **2×2 (4 blocos)**, **3×3 (9 blocos)**, **4×4 (16 blocos)** e **5×5 (25 blocos)**.
  - Distribuição equilibrada automática dentro apenas dos blocos marcados.
- **Geradores e Manipulação**:
  - **Gerar equilibrado**: cria combinação respeitando travas fixas/excluídas e equilíbrio de pares/ímpares, metades, quadrantes, linhas, colunas, moldura, primos e soma.
  - **Filtros avançados (`GeneratorFiltersPanel`)**: intervalos configuráveis de pares, soma, moldura, sequência máxima consecutiva e dezenas repetidas do último concurso.
  - **Completar restante**, **Inverter (Aposta-Espelho)** e **Limpar volante** (mantendo dezenas fixas).
- **Conferência rápida com o Último Concurso**:
  - Exibe ou destaca as 20 dezenas do concurso oficial mais recente diretamente na grade, com atualização sob demanda (`onRefreshLatestDraw`).
- **Integração com outras páginas**:
  - Salvar jogo principal, salvar aposta-espelho ou salvar o par completo diretamente em **Meus Jogos**.
  - Enviar pool selecionado diretamente para **Fechamento**, abrir no **Conferidor** ou iniciar o guia **Preencher volantes** (`FillTicketModal`).
