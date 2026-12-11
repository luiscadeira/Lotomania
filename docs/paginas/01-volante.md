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
  - **Últimos 5 concursos**: marca automaticamente na grade todas as dezenas sorteadas nos últimos 5 concursos oficiais (~67–70 dezenas) ajustando a meta do volante.
  - **50 nº (Últ. 5 + atrasadas)**: gera um volante equilibrado de 50 dezenas com 33–35 dezenas vindas dos últimos 5 concursos e 15–17 dezenas atrasadas há 5+ concursos, acompanhando a proporção real dos sorteios (~14 recentes + ~6 atrasadas) e respeitando travas fixas/excluídas.
  - **Filtros avançados (`GeneratorFiltersPanel`)**: intervalos configuráveis de pares, soma, moldura, sequência máxima consecutiva e dezenas repetidas do último concurso.
  - **Completar restante**, **Inverter (Aposta-Espelho)** e **Limpar volante** (mantendo dezenas fixas).
- **Campo das Dezenas Selecionadas & Exportação**:
  - Campo dedicado com a lista ordenada em tempo real das dezenas marcadas na grade e atalhos diretos para **Copiar**, enviar pelo **WhatsApp** e baixar em `.txt`.
- **Conferência rápida com o Último Concurso**:
  - Exibe ou destaca as 20 dezenas do concurso oficial mais recente diretamente na grade, com atualização sob demanda (`onRefreshLatestDraw`).
- **Integração com outras páginas**:
  - Salvar jogo principal, salvar aposta-espelho ou salvar o par completo diretamente em **Meus Jogos**.
  - Enviar pool selecionado diretamente para a **Grade Alternativa** (quando houver 50+ dezenas) ou para **Fechamento**, abrir no **Conferidor** ou iniciar o guia **Preencher volantes** (`FillTicketModal`).
