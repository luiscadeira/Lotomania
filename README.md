# Loterias — Mega-Sena, Lotomania & Lotofácil

Aplicativo web completo e progressivo (PWA) desenvolvido em **React 19**, **TypeScript**, **Tailwind CSS v4**, **Node.js (Express)** e **Firebase (Auth + Cloud Firestore)** para gerenciamento, análise estatística, fechamentos matemáticos, conferência oficial de resultados, modalidades alternativas, controle de bolões e saldo, e sincronização em nuvem entre navegador online, aplicativo instalado (PWA) e desktop.

---

## Módulos do Sistema

A plataforma é organizada em três grandes módulos independentes, acessíveis a partir da página inicial:

### 1. Módulo Mega-Sena
- **Volante Oficial (01 a 60)**: matriz 6×10 com marcação de dezenas, travas de **Fixar** e **Excluir**, preço oficial da Caixa (de 6 a 20 dezenas), geradores inteligentes (quentes, atrasadas, equilibradas e surpresinha) e gerador de **Fechamento Econômico** de bilhetes de 6 dezenas.
- **Alternativa da Mega-Sena**: 19 faixas de jogos de **7 a 45 dezenas** com tabela exata de premiação (para 6, 5 e 4 acertos), simuladores de garantia, backtest e exportação.
- **Estatísticas Oficiais**: frequência, atrasos, pares/ímpares, somas e histórico de concursos atualizado via API da Caixa.
- **Conferidor de Resultados**: apuração automática de Sena, Quina e Quadra por concurso (incluindo múltiplas combinações e prêmios).
- **Meus Jogos**: salvamento local e em nuvem de apostas oficiais e alternativas.

### 2. Módulo Lotomania
- **Volante Interativo (00 a 99)**: seleção manual ou por blocos, travas de fixas/excluídas, aposta-espelho, gerador estatístico base 50 nº e guia de preenchimento linha a linha.
- **Fechamentos Matemáticos**: 6 matrizes combinatórias (`55-11`, `60-6`, `65-13`, `70-7`, `70-21`, `75-30`) com garantias matemáticas e divisão de cotas.
- **Analisador & Alternativa**: estatísticas completas e grades de `50` a `100` dezenas com apostas de `50` a `90` dezenas.
- **0 Pontos & 19 Pontos**: estratégias avançadas para busca de zero acertos e 19 acertos.
- **Conferidor Histórico**: apuração simultânea contra o último concurso ou base local.

### 3. Módulo Lotofácil (com Lotinha)
- **Jogos Oficiais (Caixa)**: volante oficial de 15 a 20 dezenas, gerador equilibrado (8 ímpares / 7 pares), **Fechamento Econômico** de 15 números a partir de dezenas escolhidas e conferidor oficial para **15, 14, 13, 12 e 11 acertos** com prêmios fixos da Caixa (R$ 6, R$ 12, R$ 30) e rateio.
- **Jogos Alternativos (Lotinha)**: escolha de 15 a 23 dezenas com tabela de premiação própria e gerador estatístico.
- **Meus Jogos & Conferidor**: gerenciamento unificado de bilhetes e lançamento de prêmios em bolões.

---

## Carteira de Bolões & Saldo por Modalidade

O sistema conta com um painel unificado de **Bolões e saldo**:
- **Filtro por Modalidade**: alterne instantaneamente entre **Todas**, **Mega-Sena**, **Lotomania** e **Lotofácil**.
- **Saldo Separado**: indicador de total apostado, prêmios recebidos e saldo líquido por modalidade.
- **Controle de Cotas**: acompanhamento de participantes e pagamento de cotas com geração de mensagem pronta para envio no **WhatsApp**.
- **Retorno Direto**: ao lançar prêmios no Conferidor de qualquer módulo, o saldo é direcionado automaticamente para o bolão da respectiva modalidade.

---

## Tecnologias Utilizadas

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide React, Vite 8.
- **PWA**: `vite-plugin-pwa` (Workbox com suporte offline e instalação em Android, iOS e Desktop).
- **Backend / Proxy de Resultados**: Node.js, Express 4.21, TSX (`server.ts`).
- **Autenticação & Banco em Nuvem**: Firebase (`firebase/auth` + `firebase/firestore`) para sincronização em tempo real de jogos e bolões nas três modalidades.

---

## Estrutura do Projeto

```text
├── docs/                    # Documentação e capturas de tela
├── public/                  # Ícones e manifestos PWA
├── src/
│   ├── components/          # Módulos (MegaSenaModule, LotofacilModule, etc.) e abas/modais
│   ├── hooks/               # useOnlineStatus
│   ├── types/               # Tipagens TypeScript (lotomania.ts, lotofacil.ts, megasena.ts)
│   ├── utils/               # Motores combinatórios, analyzer, cloudSync e cache
│   ├── App.tsx              # Roteamento principal, submenus e sync na nuvem
│   ├── firebase.ts          # Inicialização Firebase Auth + Firestore com cache offline
│   └── main.tsx             # Ponto de entrada com ErrorBoundary e PWA
├── server.ts                # Servidor Express + endpoints /api/* (Mega-Sena, Lotomania, Lotofácil)
├── firebase-blueprint.json  # Schema das coleções Firestore
├── firestore.rules          # Regras de segurança do Firestore
└── vite.config.ts           # Configuração Vite + PWA
```

---

## Endpoints da API (`server.ts`)

- `GET /api/megasena/resultado` / `/historico`: consulta de concursos oficiais da Mega-Sena.
- `GET /api/lotomania/resultado` / `/historico`: consulta de concursos oficiais da Lotomania.
- `GET /api/lotofacil/resultado` / `/historico`: consulta de concursos oficiais da Lotofácil.

---

## Como Executar Localmente

1. **Clone o repositório**:
   ```bash
   git clone https://github.com/seu-usuario/loterias.git
   cd loterias
   ```

2. **Instale as dependências**:
   ```bash
   npm install
   ```

3. **Inicie o servidor de desenvolvimento**:
   ```bash
   npm run dev
   ```
   O aplicativo estará disponível em `http://localhost:3000`.

4. **Verificação de tipos e build de produção**:
   ```bash
   npm run lint
   npm run build
   ```

---

## Aviso Matemático

Todas as combinações de dezenas possuem a mesma probabilidade matemática por concurso. Este software tem caráter organizacional, estatístico e gerencial para estruturar apostas, fechamentos, conferência de bilhetes e controle financeiro de bolões dentro do orçamento definido pelo usuário.
