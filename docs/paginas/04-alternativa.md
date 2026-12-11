# Página 4 — Alternativa (`AlternativaTab.tsx`)

[← Voltar ao README principal](../../README.md)

![Tela Alternativa — Sistema Lotomania](../imagens/04-alternativa.png)

A página **Alternativa** é um módulo independente que mantém a experiência visual e ferramentas do analisador principal, porém configurado com as regras de **grade variável**, **apostas de 50 a 90 dezenas**, **custo fixo de R$ 1,00 por jogo** e **tabela exclusiva de premiação da modalidade Alternativa**.

---

## Regras e Configurações

- **Grade base configurável**: seleção de `50` a `100` dezenas (de `00` a `99`) no mapa estatístico, manualmente ou importada direto da aba **Volante**.
- **Base Últimos 5 concursos + atrasadas**:
  - Atalhos para montar automaticamente grades de **80 nº** ou **85 nº** usando os últimos 5 concursos (~67–70 dezenas) completados com 10–15 das dezenas mais atrasadas de fora (em 85 nº, a chance de as 20 sorteadas caberem na grade sobe de 1 em 3.311 para 1 em 38).
  - Botão **Completar p/ 85** para expandir qualquer grade personalizada abaixo de 85 dezenas com as mais atrasadas.
- **Tamanho de cada jogo**: qualquer valor inteiro entre **50 e 90 dezenas** (validado para não ultrapassar a grade ativa no modo **Da grade**).
- **Modos de entrada**:
  - **Da grade** (combinações geradas por exclusões disjuntas / rotação dentro da grade selecionada),
  - **Surpresinha** (geração aleatória independente sobre todo o universo de 100 dezenas),
  - **Importar / Digitar** (colar linhas de jogos manualmente ou de arquivos).
- **Garantia em tempo real & Simuladores**:
  - Painel **Garantia para a combinação atual** mostrando em tempo real o prêmio/acerto mínimo garantido na grade, a chance de as 20 sorteadas caberem na grade, a chance de acertar dentro da grade e a probabilidade por concurso conforme **Dezenas na grade**, **Dezenas/jogo** e **Quantidade de jogos**.
  - Custo fixo de **R$ 1,00** por aposta com simulador de mínimo/médio/máximo para 100% de garantia, tabela histórica por faixa (com `—` nas faixas sem prêmio para o tamanho escolhido) e comparativo de ROI de `50` a `90` dezenas.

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
