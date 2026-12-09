# Sistema Lotomania

Aplicativo web completo e progressivo (PWA) desenvolvido em **React**, **TypeScript**, **Tailwind CSS** e **Node.js (Express)** para gestão, análise estatística, fechamentos matemáticos, conferência de resultados e simulação de apostas da **Lotomania**.

![Captura de Tela do Sistema Lotomania](src/assets/images/lotomania_app_screenshot_1796820552879.jpg)

---

## 🚀 Principais Recursos

1. **Volante Interativo (1 a 100 dezenas)**:
   - Seleção flexível de dezenas com análise estatística em tempo real (pares/ímpares, baixas/altas, quadrantes 2×2 a 5×5 e moldura).
   - Travas de dezenas **Fixas** e **Excluídas**.
   - Geração automática de jogos equilibrados e cálculo do complemento (aposta-espelho).
   - Botão para salvar o jogo atual diretamente em **Meus Jogos** com contagem exata e salvamento por tamanho personalizado.

2. **Fechamentos Matemáticos**:
   - Reduções de 55, 60, 65, 70 ou 75 dezenas em apostas de 50 dezenas com garantia matemática comprovada de 15+ acertos (incluindo exclusão de grupos e exportação).

3. **Analisador de Dezenas & Padrões**:
   - Estatísticas de atraso, ciclos da Lotomania, repetidas do concurso anterior e análise de dezenas quentes/frias.

4. **Gerador para 19 Pontos (Padrão 60/70 dezenas)**:
   - Filtros avançados para montar desdobramentos focados em premiar nas faixas superiores.

5. **Conferidor Offline & API Oficial**:
   - Consulta automática do último concurso oficial da Caixa Econômica Federal (com fallback para APIs públicas e Sorte Online).
   - Conferência instantânea de centenas de jogos salvos contra o resultado sorteado.
   - Simulador histórico completo de alto desempenho para testar qualquer cartela contra milhares de sorteios anteriores.

6. **Meus Jogos & Bolões**:
   - Armazenamento local persistente e exportação/importação por arquivo de backup (`.json`) ou **texto/WhatsApp** (suportando listas e jogos de 1 a 100 dezenas com detecção e remoção inteligente de duplicadas).
   - Carteira de bolões e divisão de cotas.

7. **PWA (Progressive Web App)**:
   - Suporte completo para instalação na tela inicial de celulares (Android e iOS) e funcionamento offline.

---

## 🛠️ Tecnologias Utilizadas

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Vite.
- **Backend / API Proxy**: Node.js, Express 4.21, TSX.
- **Testes e Qualidade**: Vitest / TypeScript strict mode.

---

## 📦 Como Executar o Projeto Localmente

1. **Clone o repositório**:
   ```bash
   git clone https://github.com/seu-usuario/sistema-lotomania.git
   cd sistema-lotomania
   ```

2. **Instale as dependências**:
   ```bash
   npm install
   ```

3. **Inicie o servidor de desenvolvimento**:
   ```bash
   npm run dev
   ```
   O aplicativo estará rodando em `http://localhost:3000`.

4. **Gerar build de produção**:
   ```bash
   npm run build
   ```

---

## 📄 Licença

Este projeto é de uso pessoal e educacional. Sinta-se à vontade para contribuir, sugerir melhorias ou adaptar para suas estratégias.
