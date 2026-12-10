# Página 2 — Fechamento (`FechamentoTab.tsx`)

[← Voltar ao README principal](../../README.md)

![Tela Fechamento — Sistema Lotomania](../imagens/02-fechamento.png)

A página **Fechamento** realiza reduções combinatórias de grupos maiores de dezenas para apostas oficiais de **50 dezenas**, com garantias matemáticas definidas por matriz e controle financeiro completo.

---

## Matrizes Disponíveis (`FECHAMENTO_PRESETS`)

| Código | Dezenas na Base | Jogos Gerados | Estrutura | Garantia Mínima (com 20 acertos na base) |
| --- | --- | --- | --- | --- |
| `55-11` | 55 dezenas | 11 jogos | 11 grupos de 5 (`A–K`), exclui 1 grupo/jogo | **19+ acertos** (garante 15+ mesmo com 16 na base) |
| `60-6` | 60 dezenas | 6 jogos | 6 grupos de 10 (`A–F`), exclui 1 grupo/jogo | **17+ acertos** (garante 15+ mesmo com 17 na base) |
| `65-13` | 65 dezenas | 13 jogos | 13 grupos de 5 (`A–M`), rotação simétrica | **16+ acertos** (garante 15+ mesmo com 19 na base) |
| `70-7` | 70 dezenas | 7 jogos | 7 grupos de 10 (`A–G`), ciclo econômico | **15+ acertos** |
| `70-21` | 70 dezenas | 21 jogos | Todas as 21 combinações de 5 dos 7 grupos | **15+ acertos** (garante 15+ mesmo com 19 na base) |
| `75-30` | 75 dezenas | 30 jogos | 15 grupos de 5 (`A–O`), matriz dupla | **15+ acertos** (cada dezena em 20 jogos) |

---

## Principais Funcionalidades

- **Importação flexível da base**:
  - Importar seleção atual do **Volante** (respeitando fixas/excluídas), colar dezenas manualmente ou gerar base equilibrada automática para o fechamento escolhido.
- **Simulador de custo e bolão**:
  - Configura valor unitário da aposta (`betPrice`), inclusão de **Aposta-Espelho** por jogo e divisão por **cotas**.
  - Registra o bolão diretamente em **Meus Jogos → Bolões e saldo**.
- **Exportação e Preenchimento**:
  - Salvar jogos individualmente ou em lote em **Meus Jogos**.
  - Copiar lista formatada para **WhatsApp**, baixar arquivo `.txt`, carregar qualquer jogo no **Volante** ou abrir o modal passo a passo **Preencher volantes**.
