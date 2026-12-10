# Página 4 — Alternativa (`AlternativaTab.tsx`)

[← Voltar ao README principal](../../README.md)

![Tela Alternativa — Sistema Lotomania](../imagens/04-alternativa.png)

A página **Alternativa** é um módulo independente que mantém a experiência visual e ferramentas do analisador principal, porém configurado com as regras de **grade variável**, **apostas de 50 a 90 dezenas**, **custo fixo de R$ 1,00 por jogo** e **tabela exclusiva de premiação da modalidade Alternativa**.

---

## Regras e Configurações

- **Grade base configurável**: seleção de `50` a `100` dezenas (de `00` a `99`) no mapa estatístico ou manualmente.
- **Tamanho de cada jogo**: qualquer valor inteiro entre **50 e 90 dezenas** (validado para não ultrapassar o total disponível na grade selecionada).
- **Modos de entrada**:
  - **Estratégia** (baseada em frequência/atraso da janela histórica),
  - **Surpresinha** (geração aleatória dentro da grade),
  - **Importar / Digitar** (colar linhas de jogos manualmente ou de arquivos).
- **Custo fixo por jogo**: **R$ 1,00** por aposta gerada/analisada, com cálculo automático de custo total, prêmios por faixa, lucro/prejuízo estimado e retorno financeiro (ROI) contra o histórico.

---

## Tabela Fixa de Premiações (por quantidade de dezenas e acertos)

| Dezenas no Jogo | 20 Acertos | 19 Acertos | 18 Acertos | 17 Acertos |
| --- | --- | --- | --- | --- |
| **50 dezenas** | R$ 50.000,00 | R$ 3.000,00 | R$ 300,00 | R$ 60,00 |
| **55 dezenas** | R$ 15.500,00 | R$ 3.500,00 | R$ 300,00 | R$ 50,00 |
| **60 dezenas** | R$ 10.050,00 | R$ 650,00 | R$ 60,00 | R$ 15,00 |
| **65 dezenas** | R$ 2.210,00 | R$ 100,00 | R$ 15,00 | R$ 5,00 |
| **70 dezenas** | R$ 605,00 | R$ 50,00 | R$ 10,00 | — |
| **75 dezenas** | R$ 321,00 | R$ 3,00 | R$ 1,00 | — |
| **80 dezenas** | R$ 86,00 | — | — | — |
| **85 dezenas** | R$ 19,00 | — | — | — |
| **90 dezenas** | R$ 5,00 | — | — | — |

> As faixas não listadas na tabela acima são consideradas sem premiação. Jogos com valores intermediários utilizam a faixa imediatamente aplicável da tabela de referência.
