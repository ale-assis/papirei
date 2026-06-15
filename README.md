# 📆 Papirei — Cronograma Dinâmico de Estudos

O **Papirei** é uma aplicação web moderna, interativa e responsiva projetada especificamente para estudantes organizarem sua preparação para concursos públicos e vestibulares. O sistema é baseado em ciclos de estudo adaptativos e no inovador **Sistema de Interleaving por Temperatura**, que separa o avanço teórico da revisão ativa para maximizar a retenção de longo prazo.

---

## 🧭 O Método Papirei

O aplicativo foi projetado para seguir à risca as regras de um ciclo de estudos inteligente, eliminando a rigidez dos cronogramas tradicionais e blindando a memória contra a curva do esquecimento.

### 1. Arquitetura do Ciclo: Blocos e Disciplinas
* **Divisão em Blocos:** Concursos com editais extensos são divididos em blocos de até 6 disciplinas cada (ex: Bloco 1 para base/jurídica, Bloco 2 para específicas/exatas) para manter o foco direcionado.
* **Ciclo por Assunto:** Em cada disciplina do bloco ativo, seleciona-se **1 assunto formal** por ciclo para ser estudado de forma aprofundada.
* **Carga Horária Balanceada:** Sessões dedicadas de até 90 minutos de teoria + 90 minutos de questões por disciplina.

### 2. O Rodízio de Disciplinas (Regra de Substituição)
A regra de ouro do rodízio é: **uma disciplina só sai quando o assunto acaba, e a nova só entra no dia seguinte**.
* **Sem sobrecarga cognitiva:** Impede que o estudante estude 3 ou mais disciplinas novas em um único dia. Se você finalizar o assunto da Disciplina 1 hoje, a Disciplina 3 entra no lugar dela apenas amanhã.

### 3. Duas Dimensões Independentes
Para evitar que disciplinas estudadas no início do ciclo sejam esquecidas ao avançar no edital, o estudo é dividido em duas frentes:

| Dimensão | Fluxo | Direção do Ciclo | Foco |
| :--- | :--- | :--- | :--- |
| **Dimensão 1: Teoria** | Avanço de conteúdo novo | Horário ($D1 \rightarrow D2 \rightarrow D3$) | Leitura, videoaulas, resumos e flashcards novos. |
| **Dimensão 2: Revisão Ativa** | Manutenção da memória | Anti-horário ($D6 \rightarrow D5 \rightarrow D4$) | Questões, caderno de erros e revisão espaçada. |

### 4. Sistema de Temperatura (Kanban de Revisão)
O Kanban de temperaturas mapeia o estado atual da memória do estudante com base na disciplina teórica ativa:
* 🔥 **Quente:** A disciplina que está sendo estudada atualmente na teoria. Como o conteúdo está fresco e recebendo atenção direta, ela tem prioridade mínima de revisão.
* 🟡 **Morna:** A última disciplina estudada e a próxima a ser iniciada na teoria. Estão em estado intermediário de retenção.
* 🔵 **Fria:** As disciplinas que estão há mais tempo sem contato teórico. **Têm prioridade máxima para a realização de questões e revisão ativa.**

> [!TIP]
> A teoria avança para frente, as revisões caminham no sentido contrário. Isso cria um efeito contínuo de recuperação de memória que garante que você nunca perca o contato com uma matéria.

---

## 🛠️ Funcionalidades do Aplicativo

* **📊 Dashboard Analítico:** Painel com estatísticas ao vivo do progresso dos blocos, ciclo atual, total de redações escritas e erros catalogados no caderno de erros.
* **📅 Semana Atual Interativa:** Agenda de 7 dias com suporte a três modos de rodízio:
  1. *2 disciplinas/dia:* Alternância clássica com substituição no dia seguinte ao concluir o assunto.
  2. *1 disciplina/dia:* Alternância diária entre duas matérias.
  3. *Contínuo:* Estudo focado em uma única matéria até a conclusão total do assunto antes de migrar para a próxima.
  * O domingo é fixado automaticamente como o dia da **Redação** (Teoria + Escrita + Correção).
* **🔄 Gerenciador de Blocos:** Acompanhe o ciclo atual de cada bloco. Digite o assunto estudado, marque-o como concluído para atualizar a barra de progresso do ciclo e avance para o próximo ciclo de estudos quando todas as disciplinas forem finalizadas.
* **🔥 Kanban de Temperatura (Revisão):** Interface Kanban visual que atualiza dinamicamente as categorias de temperatura (Quente, Morna, Fria) com base na disciplina de teoria selecionada, exibindo também a sugestão de revisão prioritária para o dia.
* **📝 Registro de Redações:** Registro e histórico de sessões de redação com data, tema proposto e nota opcional.
* **📓 Caderno de Erros:** Sistema robusto para registrar erros cometidos em questões (disciplina, assunto, descrição do erro e observações). Conta com filtros rápidos por disciplina e ordenação cronológica reversa.
* **⚙️ Painel de Configurações:**
  * Cadastro e customização de até 4 blocos e 6 disciplinas por bloco.
  * Ajuste do tempo padrão de teoria e questões (em minutos).
  * Importação e Exportação completa dos dados do usuário via arquivo **JSON**.
  * Reset geral de dados com modal de confirmação.
* **💾 Persistência Local:** Todos os dados são salvos de forma automática e persistente no navegador do usuário utilizando `localStorage`.

---

## 📂 Estrutura do Projeto

O repositório é composto por duas versões do projeto:

```text
papirei/
├── app/                  # Aplicativo Web Modular (Vite + JS + CSS Vanilla)
│   ├── src/
│   │   ├── components/   # Componentes JS que renderizam as páginas
│   │   │   ├── bloco.js
│   │   │   ├── config.js
│   │   │   ├── dashboard.js
│   │   │   ├── erros.js
│   │   │   ├── modal.js
│   │   │   ├── redacao.js
│   │   │   ├── revisao.js
│   │   │   ├── semana.js
│   │   │   └── sidebar.js
│   │   ├── styles/       # Estilos CSS separados por escopo
│   │   │   ├── cards.css
│   │   │   ├── forms.css
│   │   │   ├── index.css
│   │   │   ├── responsive.css
│   │   │   └── sidebar.css
│   │   ├── main.js       # Ponto de entrada do app
│   │   ├── router.js     # Gerenciamento de rotas e navegação SPA
│   │   └── state.js      # Estado centralizado da aplicação e helpers
│   ├── index.html        # Estrutura HTML base
│   └── package.json      # Dependências e scripts de desenvolvimento
│
├── planner.html          # Protótipo de rascunho offline (HTML/JS/CSS em arquivo único)
└── README.md             # Documentação do projeto
```

---

## 🚀 Como Executar o Projeto

O projeto oferece flexibilidade para desenvolvimento e uso cotidiano:

### Opção 1: Rodando a Versão Modular (Recomendada para uso geral)
A pasta `/app` contém a versão modular otimizada com Vite. Para iniciá-la localmente:

1. Certifique-se de ter o **Node.js** instalado na sua máquina.
2. Navegue até a pasta `app` pelo terminal:
   ```bash
   cd app
   ```
3. Instale as dependências necessárias:
   ```bash
   npm install
   ```
4. Inicie o servidor de desenvolvimento:
   ```bash
   npm run dev
   ```
5. O console exibirá um link local (geralmente `http://localhost:5173`). Abra este link no navegador para interagir com o Papirei.

### Opção 2: Versão Offline Standalone (`planner.html`)
Se você deseja utilizar a ferramenta sem precisar instalar o Node.js ou rodar servidores:
1. Vá até a raiz do projeto.
2. Abra o arquivo `planner.html` diretamente em qualquer navegador web de sua preferência.
3. Todas as funcionalidades de cronograma, estatísticas e persistência em `localStorage` funcionarão perfeitamente de forma independente.

---

## 💾 Integração com Revisões Externas (Anki & Remnote)
* **Flashcards (Anki/Remnote):** A revisão diária baseada no algoritmo **FSRS** deve ocorrer no início da sua sessão de estudos (limite de 40 minutos diários).
* **Caderno de Erros:** Use o caderno de erros integrado do Papirei ou integre as anotações ao seu caderno de erros no Remnote para revisões ativas periódicas. O Kanban de Temperaturas atua como guia para definir qual matéria priorizar quando houver múltiplos agendamentos no mesmo dia.
