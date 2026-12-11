# Sistema Lotomania

Aplicativo web completo e progressivo (PWA) desenvolvido em **React 19**, **TypeScript**, **Tailwind CSS v4**, **Node.js (Express)** e **Firebase (Auth + Cloud Firestore)** para geração, análise estatística, fechamentos matemáticos, conferência oficial, modalidade Alternativa, estudo de 0 Pontos, carteiras de bolões e sincronização em nuvem entre navegador online, aplicativo instalado (PWA) e desktop.

![Tela Principal — Volante do Sistema Lotomania](docs/imagens/01-volante.png)

---

## Páginas do Sistema (Documentação e Telas)

Cada página principal do aplicativo possui seu próprio README detalhado com captura de tela real, regras, funcionalidades, indicadores e integrações:

| # | Página | Tela | Componente Principal | Documentação |
| --- | --- | --- | --- | --- |
| 1 | **Volante** | ![Volante](docs/imagens/01-volante.png) | `src/components/VolanteTab.tsx` | [README da página Volante](docs/paginas/01-volante.md) |
| 2 | **Fechamento** | ![Fechamento](docs/imagens/02-fechamento.png) | `src/components/FechamentoTab.tsx` | [README da página Fechamento](docs/paginas/02-fechamento.md) |
| 3 | **Analisador** | ![Analisador](docs/imagens/03-analisador.png) | `src/components/AnalisadorTab.tsx` | [README da página Analisador](docs/paginas/03-analisador.md) |
| 4 | **Alternativa** | ![Alternativa](docs/imagens/04-alternativa.png) | `src/components/AlternativaTab.tsx` | [README da página Alternativa](docs/paginas/04-alternativa.md) |
| 5 | **19 pontos** | ![19 pontos](docs/imagens/05-19-pontos.png) | `src/components/Pontos19Tab.tsx` | [README da página 19 pontos](docs/paginas/05-19-pontos.md) |
| 6 | **0 Pontos** | ![0 Pontos](docs/imagens/06-0-pontos.png) | `src/components/ZeroPontosTab.tsx` | [README da página 0 Pontos](docs/paginas/06-0-pontos.md) |
| 7 | **Conferidor** | ![Conferidor](docs/imagens/07-conferidor.png) | `src/components/ConferidorTab.tsx` | [README da página Conferidor](docs/paginas/07-conferidor.md) |
| 8 | **Meus Jogos** | ![Meus Jogos](docs/imagens/08-meus-jogos.png) | `src/components/SalvosTab.tsx` | [README da página Meus Jogos](docs/paginas/08-meus-jogos.md) |

---

## Principais Recursos

- **Volante Interativo (00 a 99)**: seleção manual ou por blocos (2×2, 3×3, 4×4 e 5×5), travas de dezenas **Fixas** e **Excluídas**, filtros avançados de geração, aposta-espelho, campo com as dezenas selecionadas (**Copiar**, **WhatsApp** e `.txt`), atalho **Últimos 5 concursos**, gerador **50 nº (Últ. 5 + atrasadas)** na proporção real dos sorteios (33–35 dos últimos 5 + 15–17 atrasadas há 5+ concursos), envio direto para a **Grade Alternativa** ou **Fechamento** e guia para preencher volantes linha a linha.
- **Fechamentos Matemáticos**: 6 matrizes combinatórias (`55-11`, `60-6`, `65-13`, `70-7`, `70-21`, `75-30`) com garantias matemáticas detalhadas, controle de espelho, orçamento, divisão de cotas e exportação.
- **Analisador Histórico**: estatísticas de frequência, atraso, ciclos completos, mapa de quadrantes, repetições consecutivas, gerador por estratégias e analisador de dezenas por tamanho personalizado.
- **Modalidade Alternativa**: grades independentes de `50` a `100` dezenas (automática, personalizada pelo Volante ou via atalhos **Últ. 5 + atrasadas** de **80/85 nº** e expansão **Completar p/ 85**), apostas configuráveis de `50` a `90` dezenas (ou modo **Surpresinha** em `100` dezenas), valor fixo de `R$ 1,00` por jogo, painel de **garantia em tempo real** conforme grade/tamanho/quantidade de jogos, simulador mínimo/médio/máximo com exclusões disjuntas, backtest histórico e comparativo de ROI.
- **Gerador 19 Pontos**: otimização combinatória de conjuntos (`50` a `85` dezenas) com cálculo probabilístico, verificação de garantia exata de 19 acertos, ranqueamento estatístico e backtest histórico.
- **Módulo 0 Pontos**: lógica de conjuntos complementares (50 marcadas × 50 excluídas), exclusão automática do último concurso (**Não último concurso** / **Não últimos 2**), balanceamento por quadrantes (`12–13` por bloco) e avaliação histórica de zero acertos.
- **Conferidor & Simulador Histórico**: busca oficial via proxy (`/api/lotomania/resultado` e `/api/lotomania/historico`), conferência simultânea do volante, fechamento e jogos salvos, além de backtest completo em milhares de concursos.
- **Meus Jogos, Bolões & Nuvem**: sincronização em tempo real via **Firebase Auth (Google)** + **Cloud Firestore** com cache offline persistente (`localStorage` + IndexedDB) para exibir os mesmos jogos no navegador online, app PWA e desktop, importação/exportação (`.json`, `.txt`, `.csv`, WhatsApp e `Jogo Sistema`) e gestão de bolões.

---

## Tecnologias Utilizadas

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide React, Vite 8.
- **PWA**: `vite-plugin-pwa` (Workbox com suporte offline e instalação em Android, iOS e Desktop).
- **Backend / Proxy de Resultados**: Node.js, Express 4.21, TSX (`server.ts`).
- **Autenticação & Banco em Nuvem**: Firebase (`firebase/auth` + `firebase/firestore`) com `firestore.rules` e `firebase-blueprint.json`.

---

## Estrutura do Projeto

```text
├── docs/
│   └── paginas/               # README individual de cada página do sistema
├── public/                    # Ícones e manifestos PWA
├── src/
│   ├── components/            # Páginas (VolanteTab, AlternativaTab, FechamentoTab, etc.) e modais
│   ├── hooks/                 # Hooks de rede (useOnlineStatus) e instalação PWA
│   ├── types/                 # Tipagens TypeScript (lotomania.ts)
│   ├── utils/                 # Motores matemáticos, alternativaSimulator, analyzer, cloudSync e cache
│   ├── App.tsx                # Navegação principal, estado compartilhado e sync em nuvem
│   ├── firebase.ts            # Inicialização Firebase Auth + Firestore com cache offline
│   └── main.tsx               # Ponto de entrada com ErrorBoundary e registro PWA
├── server.ts                  # Servidor Express + endpoints /api/lotomania/*
├── firebase-blueprint.json    # Schema das coleções Firestore
├── firestore.rules            # Regras de segurança do Firestore
└── vite.config.ts             # Configuração Vite + Tailwind + Workbox PWA
```

---

## Endpoints da API (`server.ts`)

- `GET /api/lotomania/resultado`: consulta o último sorteio oficial da Lotomania (ou `?concurso=XXXX` / `?refresh=1`) com fallback automático entre fontes oficiais e espelhos públicos.
- `GET /api/lotomania/historico`: retorna o histórico completo de concursos (`?limit=all` ou numérico, com opção `?refresh=1`) para análise estatística e backtest offline em cache.

---

## Como Executar Localmente

1. **Clone o repositório**:
   ```bash
   git clone https://github.com/seu-usuario/sistema-lotomania.git
   cd sistema-lotomania
   ```

2. **Instale as dependências**:
   ```bash
   npm install
   ```

3. **Configure o Firebase (opcional para sincronização em nuvem)**:
   - O arquivo `firebase-applet-config.json` contém a configuração web do projeto Firebase.
   - As regras de acesso às coleções `/users/{userId}/savedGames`, `/users/{userId}/boloes` e `/users/{userId}/drawHistory` estão definidas em `firestore.rules` (validáveis com `npx eslint firestore.rules`).

4. **Inicie o servidor de desenvolvimento**:
   ```bash
   npm run dev
   ```
   O aplicativo estará disponível em `http://localhost:3000`.

5. **Verificação de tipos e build de produção**:
   ```bash
   npm run lint
   npm run build
   ```

---

## Aviso Matemático

Todas as combinações de 50 dezenas na Lotomania possuem a mesma probabilidade matemática por concurso (1 em 11.372.635 para 20 ou 0 acertos). Este software tem caráter organizacional e estatístico para estruturar fechamentos, filtrar padrões e conferir apostas dentro do orçamento definido pelo usuário.
