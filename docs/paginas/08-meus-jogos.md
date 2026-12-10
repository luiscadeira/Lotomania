# Página 8 — Meus Jogos (`SalvosTab.tsx`)

[← Voltar ao README principal](../../README.md)

![Tela Meus Jogos — Sistema Lotomania](../imagens/08-meus-jogos.png)

A página **Meus Jogos** armazena e organiza todas as apostas salvas do sistema, com **sincronização em tempo real na nuvem** (para exibir os mesmos jogos no navegador online, aplicativo PWA e desktop), conferência rápida por concurso, análise de cobertura e gestão de bolões.

---

## Sincronização Online · App (PWA) · Desktop

- **Firebase Auth (Google) + Cloud Firestore (`src/firebase.ts`, `src/utils/cloudSync.ts`)**:
  - Ao conectar sua conta Google no banner superior de **Meus Jogos**, os jogos salvos (`savedGames`), bolões (`boloes`) e histórico de concursos (`drawHistory`) sincronizam em tempo real entre qualquer computador, navegador móvel e aplicativo instalado.
  - **Mesclagem automática ao conectar**: jogos criados offline ou antes do login são enviados automaticamente sem duplicação.
  - **Funcionamento Offline**: utiliza cache persistente do Firestore (IndexedDB) em conjunto com `localStorage`, mantendo todos os jogos acessíveis mesmo sem internet.

---

## Principais Funcionalidades

- **Sub-abas organizadas**:
  - **Jogos salvos**: listagem completa com busca por título, nota ou dezena, filtros por origem (**Todos**, **Principal**, **Espelho**, **Fechamento**, **Manual**), edição de título/nota e envio de volta ao **Volante**.
  - **Bolões e saldo (`BolaoWalletSection.tsx`)**: registro de bolões, controle de participantes, cotas pagas/pendentes, valor apostado, prêmios recebidos e texto pronto para WhatsApp.
- **Mapa de Cobertura e Sobreposição**:
  - Matriz `10×10` (`00–99`) mostrando quantas vezes cada dezena aparece nos jogos filtrados, sobreposição média entre cartelas e lista de dezenas não cobertas (com botão para montar novo jogo com as dezenas de fora).
- **Conferidor Rápido por Concurso**:
  - Permite navegar entre concursos (`anterior`, `próximo`, `último`, `buscar`), ordenar por **Maior acerto** e filtrar apenas **Premiados**.
- **Importação, Backup e Formatos de Saída**:
  - **Importar / Restaurar (`ImportBackupModal.tsx`)**: restauração de backup `.json` (mesclar ou substituir) ou colagem de listas de texto/WhatsApp com remoção de duplicadas.
  - **Exportação**: download `.txt`, `.csv`, `Backup (.json)`, cópia para WhatsApp, formato limpo **Jogo Sistema** (apenas dezenas), impressão e modal **Preencher volantes**.
