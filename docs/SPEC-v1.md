# SPECIFICAÇÃO TÉCNICA
# Dev Studio — Ambiente Desktop para Agentes de Programação

**Versão:** 1.0  
**Tipo:** Aplicação desktop  
**Plataforma inicial:** macOS (Apple Silicon e Intel)  
**Arquitetura:** Rust + Tauri + React + TypeScript  
**Agentes iniciais:** Claude Code e OpenAI Codex  
**Modelo de execução:** CLIs oficiais, sem integração direta com APIs de modelos.

---

# 1. Visão do produto

## 1.1. Conceito

O Dev Studio é um ambiente desktop para desenvolvimento de software assistido por agentes de inteligência artificial.

Seu principal objetivo é oferecer uma experiência de interação mais organizada, elegante e agradável do que a encontrada nos terminais tradicionais e nas interfaces convencionais de IDEs.

O aplicativo deverá permitir que o desenvolvedor inicie, gerencie e utilize diferentes agentes de programação, especialmente Claude Code e OpenAI Codex, aproveitando as instalações e autenticações oficiais dessas ferramentas.

O diferencial central não é executar os agentes. É proporcionar uma experiência superior de leitura, acompanhamento e organização do trabalho realizado por eles.

## 1.2. Problema que o produto pretende resolver

As interfaces tradicionais de agentes de programação apresentam algumas limitações:

- Respostas extensas e visualmente cansativas.
- Excesso de informações técnicas sem hierarquia visual.
- Dificuldade para acompanhar alterações realizadas nos projetos.
- Informações importantes misturadas com mensagens operacionais.
- Experiência de leitura pouco confortável.
- Dificuldade para acompanhar várias sessões simultaneamente.
- Dependência de interfaces de terminal ou IDEs tradicionais.

O Dev Studio deverá separar a execução dos agentes da apresentação das respostas.

O agente continua sendo responsável pelo raciocínio e pela execução das tarefas. O Dev Studio será responsável por organizar e apresentar as informações.

## 1.3. Princípios do produto

1. Leitura acima de aparência de terminal.
2. Interface minimalista, sem excesso de elementos.
3. Respeito integral às respostas originais dos agentes.
4. Nenhuma dependência obrigatória de APIs de modelos.
5. Execução local dos agentes.
6. Separação entre interface, execução e integração.
7. Suporte a múltiplos projetos e sessões.
8. Arquitetura preparada para novos agentes.
9. Baixo consumo de recursos sempre que possível.
10. Preservação dos mecanismos de autenticação e segurança das ferramentas oficiais.

---

# 2. Escopo funcional

O produto será dividido em oito módulos principais.

| Módulo | Responsabilidade |
|---|---|
| Projetos | Gerenciar projetos e diretórios locais |
| Agentes | Integrar Claude Code e Codex |
| Sessões | Criar, acompanhar e recuperar sessões |
| Conversas | Apresentar respostas de maneira elegante |
| Arquivos | Explorar e visualizar arquivos |
| Terminal | Executar comandos no ambiente local |
| Git | Consultar alterações e histórico |
| Configurações | Personalizar o aplicativo e os agentes |

---

# 3. Arquitetura tecnológica

## 3.1. Backend: Rust

Rust será responsável pelo núcleo da aplicação.

Responsabilidades:

- Gerenciamento dos processos dos agentes.
- Inicialização dos CLIs.
- Comunicação com processos externos.
- Gerenciamento de sessões.
- Gerenciamento de arquivos e diretórios.
- Integração com Git.
- Gerenciamento do terminal.
- Persistência local.
- Controle de permissões e segurança.
- Comunicação entre backend e frontend.

O Rust não deverá implementar comunicação própria com os modelos de inteligência artificial.

Ele deverá gerenciar os processos oficiais instalados no sistema operacional.

## 3.2. Desktop: Tauri

Tauri será responsável pela aplicação desktop.

Responsabilidades:

- Inicialização da aplicação.
- Gerenciamento das janelas.
- Integração entre frontend e backend.
- Sistema de eventos.
- Empacotamento e distribuição.
- Integração com recursos do sistema operacional.

## 3.3. Frontend: React + TypeScript

React e TypeScript serão utilizados para construir toda a experiência visual.

Responsabilidades:

- Interface de conversação.
- Renderização das respostas.
- Apresentação de Markdown.
- Visualização de código.
- Painéis de arquivos.
- Gerenciamento visual das sessões.
- Componentes de acompanhamento das atividades.
- Preferências de apresentação.

## 3.4. Componentes complementares

Tecnologias recomendadas:

- Vite: compilação e desenvolvimento frontend.
- SQLite: persistência local.
- xterm.js: renderização do terminal.
- Markdown: apresentação das respostas.
- Shiki ou equivalente: destaque de sintaxe.
- Monaco Editor ou editor mais leve: visualização e edição de arquivos, se necessário.
- Git CLI: integração com repositórios.

As dependências deverão ser avaliadas considerando tamanho, desempenho, manutenção e compatibilidade com macOS.

---

# 4. Arquitetura geral

A aplicação deverá possuir uma arquitetura modular.

```text
DEV STUDIO
│
├── FRONTEND
│   ├── React
│   ├── TypeScript
│   ├── Design System
│   ├── Conversation Renderer
│   ├── Markdown Renderer
│   ├── Code Renderer
│   ├── Project Explorer
│   ├── Session Manager
│   └── Terminal Interface
│
├── TAURI
│   ├── Commands
│   ├── Events
│   └── Application Lifecycle
│
├── RUST CORE
│   ├── Project Manager
│   ├── Agent Manager
│   ├── Session Manager
│   ├── Process Manager
│   ├── Event Normalizer
│   ├── Terminal Manager
│   ├── Git Manager
│   ├── File Manager
│   └── Persistence
│
├── AGENT ADAPTERS
│   ├── Claude Adapter
│   ├── Codex Adapter
│   └── Future Adapters
│
└── OPERATING SYSTEM
    ├── Claude Code CLI
    ├── OpenAI Codex CLI
    ├── Shell
    ├── Git
    └── Project Files
```

## 4.1. Separação de responsabilidades

O frontend não deverá executar processos diretamente.

O frontend solicita operações ao backend Rust.

O backend é responsável por iniciar e controlar os processos.

Os adaptadores deverão converter os eventos específicos de cada agente para um formato interno comum.

O frontend deverá trabalhar com esse formato interno, sem depender diretamente das particularidades do Claude ou Codex.

---

# 5. Integração com Claude Code

## 5.1. Objetivo

Permitir iniciar o Claude Code utilizando o CLI oficial instalado no computador.

Exemplo de execução:

```bash
claude
```

A aplicação deverá identificar a instalação existente e permitir inicializar o agente dentro de um projeto selecionado.

## 5.2. Autenticação

O Dev Studio não deverá implementar autenticação própria para o Claude.

Deverá utilizar a autenticação já configurada pelo usuário na ferramenta oficial.

Requisitos:

- Não solicitar API Key.
- Não armazenar credenciais.
- Não substituir arquivos de configuração do Claude.
- Respeitar a conta e a assinatura utilizadas pelo CLI.
- Permitir verificar se o CLI está instalado.
- Informar quando a autenticação ainda não estiver configurada.

## 5.3. Comunicação

O adaptador deverá investigar e implementar os mecanismos oficiais de comunicação disponíveis no Claude Code.

Prioridade:

1. Saída estruturada em JSON ou eventos.
2. Streaming de eventos.
3. Identificação de mensagens do assistente.
4. Identificação de chamadas e resultados de ferramentas.
5. Identificação de alterações e operações.
6. Identificação do encerramento da tarefa.

Quando necessário, deverá utilizar uma sessão interativa com PTY.

O adaptador não deverá depender exclusivamente da interpretação de texto visual do terminal.

## 5.4. Recursos

- Iniciar sessão.
- Enviar mensagens.
- Receber respostas progressivamente.
- Identificar conclusão de respostas.
- Cancelar operações.
- Recuperar sessões quando suportado.
- Consultar informações de execução.
- Identificar arquivos alterados quando houver eventos ou evidências disponíveis.
- Preservar o acesso aos recursos oficiais do Claude Code, incluindo MCP e Skills.

---

# 6. Integração com OpenAI Codex

## 6.1. Objetivo

Permitir iniciar o Codex utilizando seu CLI oficial.

Exemplo:

```bash
codex
```

A aplicação deverá identificar a instalação e inicializar o agente no diretório do projeto selecionado.

## 6.2. Autenticação

O aplicativo deverá utilizar o mecanismo oficial de autenticação do Codex.

Requisitos:

- Não solicitar API Key.
- Não armazenar credenciais.
- Não substituir configurações oficiais.
- Respeitar a conta e o plano utilizados pelo usuário.
- Identificar quando o CLI não estiver autenticado.

## 6.3. Comunicação

O adaptador deverá investigar os mecanismos oficiais de comunicação do Codex.

Prioridade:

1. Eventos estruturados.
2. Streaming de eventos.
3. Identificação de mensagens.
4. Identificação de chamadas de ferramentas.
5. Identificação de operações realizadas.
6. Identificação da conclusão da tarefa.

A implementação deverá avaliar os modos de execução interativa e não interativa do Codex.

A comunicação estruturada deverá ser priorizada quando permitir uma experiência de conversa mais rica.

## 6.4. Recursos

- Iniciar sessões.
- Enviar instruções.
- Receber respostas progressivamente.
- Cancelar operações.
- Recuperar sessões quando suportado.
- Consultar atividades.
- Identificar arquivos alterados.
- Preservar as funcionalidades oficiais do Codex.

---

# 7. Camada de abstração dos agentes

Este é um dos componentes mais importantes da arquitetura.

Claude e Codex possuem implementações e formatos de comunicação diferentes.

O Dev Studio deverá criar uma camada de abstração para padronizar a experiência.

## 7.1. Interface conceitual

```rust
trait AgentAdapter {
    fn detect_installation(&self);
    fn check_authentication(&self);
    fn start_session(&self);
    fn send_message(&self);
    fn cancel_operation(&self);
    fn resume_session(&self);
}
```

O exemplo representa os contratos conceituais. A implementação deverá utilizar assinaturas assíncronas e tipos de erro adequados ao Rust.

## 7.2. Modelo interno de eventos

Todos os agentes deverão ser convertidos para um modelo interno.

Exemplo conceitual:

```json
{
  "session_id": "session-001",
  "agent": "claude",
  "event_type": "assistant_message",
  "content": {
    "format": "markdown",
    "text": "A análise do projeto foi concluída."
  },
  "timestamp": "2026-12-17T10:00:00Z"
}
```

Tipos de eventos:

- session_started
- assistant_message
- assistant_message_delta
- reasoning_status
- tool_started
- tool_completed
- file_changed
- command_started
- command_completed
- permission_requested
- usage_update
- operation_completed
- operation_failed
- session_ended

O modelo deverá ser extensível.

Não se deve inventar informações ausentes no evento original.

Quando uma informação não estiver disponível, ela deverá ser representada como desconhecida ou indisponível.

## 7.3. Preservação da resposta original

O aplicativo deverá preservar os dados originais recebidos do agente.

A camada de apresentação poderá organizar o conteúdo, mas não poderá alterar o significado da resposta.

Não deverá resumir, omitir ou reescrever automaticamente informações técnicas.

---

# 8. Sistema de apresentação das respostas

Este é o principal diferencial do Dev Studio.

A aplicação não deverá utilizar a aparência tradicional de terminal para apresentar as respostas dos agentes.

Deverá existir um mecanismo próprio de renderização.

## 8.1. Estilo editorial

A resposta deverá ser apresentada como um documento técnico bem organizado.

Características:

- Títulos com hierarquia visual.
- Parágrafos confortáveis.
- Listas organizadas.
- Tabelas bem formatadas.
- Blocos de código.
- Citações.
- Links.
- Destaque de informações importantes.
- Espaçamento adequado.
- Boa legibilidade.

A interface deverá evitar excesso de bordas, cartões e elementos decorativos.

## 8.2. Estilo workspace

Informações operacionais poderão ser apresentadas em componentes específicos.

Exemplos:

- Arquivos modificados.
- Comandos executados.
- Resultados dos testes.
- Alterações no Git.
- Etapas de execução.
- Erros encontrados.
- Solicitações de permissão.
- Indicadores de atividade.

Esses componentes deverão aparecer quando houver informações reais para apresentá-los.

Não transformar toda resposta em um dashboard.

## 8.3. Modelo híbrido

O padrão inicial deverá combinar os dois estilos.

Exemplo:

O agente apresenta uma explicação em formato editorial.

Quando mencionar arquivos modificados, o aplicativo poderá apresentar uma seção visual com os arquivos.

Quando executar testes, poderá apresentar o resultado em um componente próprio.

Quando apresentar código, deverá utilizar um bloco de código com destaque de sintaxe.

A interface deverá preservar a continuidade da conversa.

## 8.4. Renderização Markdown

Requisitos:

- CommonMark ou implementação compatível.
- Suporte a GFM.
- Tabelas.
- Listas.
- Títulos.
- Links.
- Blocos de código.
- Código inline.
- Citações.
- Checklists.
- Matemática, quando disponível.
- Streaming incremental.

## 8.5. Blocos de código

Cada bloco deverá oferecer:

- Destaque de sintaxe.
- Identificação da linguagem.
- Botão de copiar.
- Numeração opcional de linhas.
- Rolagem horizontal.
- Apresentação adequada de arquivos extensos.

## 8.6. Controle de densidade

O usuário poderá escolher:

- Minimalista.
- Equilibrado.
- Denso.

O modo equilibrado deverá ser o padrão.

## 8.7. Tema

Disponibilizar:

- Tema claro.
- Tema escuro.
- Seguir aparência do sistema.

O design deverá manter boa legibilidade em todos os temas.

---

# 9. Interface do aplicativo

## 9.1. Estrutura principal

A aplicação deverá utilizar uma interface dividida em três regiões.

```text
┌────────────────────────────────────────────────────┐
│ DEV STUDIO                     Configurações        │
├────────────┬───────────────────────────┬───────────┤
│            │                           │           │
│ Projetos   │       Conversação         │ Arquivos  │
│            │                           │           │
│ Sessões    │       Respostas           │ Alterações│
│            │                           │           │
│ Agentes    │       Código              │ Git       │
│            │                           │           │
│            │       Entrada             │           │
└────────────┴───────────────────────────┴───────────┘
```

As regiões deverão ser redimensionáveis e recolhíveis.

## 9.2. Menu lateral

Deverá conter:

- Projetos recentes.
- Projetos favoritos.
- Sessões abertas.
- Histórico de sessões.
- Agentes disponíveis.
- Configurações.

## 9.3. Área principal

Deverá apresentar:

- Conversa com o agente.
- Respostas renderizadas.
- Blocos de código.
- Componentes visuais.
- Indicadores de execução.
- Campo de entrada.

## 9.4. Painel lateral direito

Deverá apresentar informações contextuais.

Exemplos:

- Estrutura de arquivos.
- Arquivos modificados.
- Diferenças do Git.
- Informações da sessão.
- Atividades do agente.

O painel poderá ser ocultado para proporcionar uma experiência de leitura mais ampla.

## 9.5. Área de entrada

Deverá possuir:

- Campo de texto multilinha.
- Envio de mensagens.
- Suporte a múltiplas linhas.
- Anexos de arquivos, quando suportados.
- Seleção de agente.
- Indicador de agente ativo.
- Cancelamento da execução.

---

# 10. Gerenciamento de projetos

## 10.1. Cadastro

O usuário deverá poder adicionar qualquer diretório local como projeto.

Não exigir uma estrutura específica.

## 10.2. Informações

Cada projeto deverá armazenar:

- Nome.
- Caminho absoluto.
- Data de criação do cadastro.
- Último acesso.
- Agentes utilizados.
- Sessões relacionadas.

## 10.3. Funcionalidades

- Adicionar projeto.
- Remover projeto da lista.
- Abrir diretório.
- Abrir no gerenciador de arquivos.
- Identificar repositório Git.
- Consultar estrutura de diretórios.
- Alternar entre projetos.

Remover um projeto do Dev Studio não poderá apagar seus arquivos.

## 10.4. Múltiplos repositórios

O aplicativo deverá permitir trabalhar com projetos que possuam frontend e backend em repositórios separados.

O projeto poderá representar uma pasta principal contendo vários repositórios.

O agente deverá receber o diretório de trabalho apropriado conforme a sessão.

---

# 11. Gerenciamento de sessões

## 11.1. Conceito

Cada sessão representa uma interação independente entre o usuário e um agente em determinado contexto de projeto.

## 11.2. Funcionalidades

- Criar sessão.
- Selecionar agente.
- Renomear sessão.
- Encerrar sessão.
- Consultar histórico.
- Alternar entre sessões.
- Consultar estado da execução.
- Recuperar sessões quando suportado pelo CLI.

## 11.3. Estados

Uma sessão poderá apresentar os seguintes estados:

- Inicializando.
- Conectada.
- Aguardando instrução.
- Processando.
- Executando ferramenta.
- Aguardando autorização.
- Concluída.
- Interrompida.
- Com erro.

## 11.4. Sessões simultâneas

O sistema deverá permitir múltiplas sessões.

Exemplo:

```text
Projeto: mais-estudo

Claude
  ├── Implementação do backend
  └── Análise arquitetural

Codex
  ├── Revisão de código
  └── Execução de testes
```

As sessões deverão ser independentes.

Cada sessão deverá manter seu próprio processo, diretório de trabalho, identificadores e histórico.

O aplicativo não deverá compartilhar contexto entre agentes automaticamente.

---

# 12. Explorador de arquivos

O explorador deverá permitir navegar pelo projeto sem sair do aplicativo.

Funcionalidades:

- Listar diretórios.
- Listar arquivos.
- Expandir e recolher pastas.
- Visualizar arquivos.
- Visualizar código.
- Identificar extensões.
- Pesquisar arquivos.
- Consultar alterações.
- Abrir arquivos no editor padrão do sistema.

A navegação deverá ser rápida e não deverá carregar desnecessariamente o conteúdo de todos os arquivos.

Deverá respeitar arquivos e diretórios ignorados, como node_modules, vendor, .git e outros diretórios volumosos, com possibilidade de configuração.

O explorador não deverá modificar arquivos automaticamente.

---

# 13. Terminal integrado

O terminal será um recurso complementar.

Não será a interface principal de comunicação.

## 13.1. Objetivo

Permitir executar comandos diretamente no contexto do projeto.

Exemplos:

```bash
php artisan test

npm run build

git status

docker compose ps
```

## 13.2. Tecnologia

Avaliar xterm.js conectado a processos PTY controlados pelo backend Rust.

## 13.3. Funcionalidades

- Criar terminal.
- Encerrar terminal.
- Múltiplas abas.
- Selecionar diretório de trabalho.
- Histórico da sessão enquanto estiver ativa.
- Redimensionamento.
- Copiar e colar.
- Suporte a cores ANSI.
- Execução de comandos interativos.

O terminal deverá permitir iniciar manualmente os CLIs oficiais.

## 13.4. Separação

A saída do terminal deverá permanecer no terminal.

A apresentação estruturada dos agentes deverá permanecer na área de conversação.

Não misturar os dois fluxos indiscriminadamente.

---

# 14. Integração com Git

O aplicativo deverá oferecer uma visualização básica do estado dos repositórios.

Funcionalidades:

- Identificar repositórios.
- Mostrar branch atual.
- Consultar status.
- Listar arquivos modificados.
- Visualizar diff.
- Identificar arquivos adicionados.
- Identificar arquivos removidos.
- Consultar histórico recente.
- Abrir arquivos modificados.

Inicialmente, o aplicativo não precisará implementar um cliente Git completo.

Poderá utilizar o Git CLI instalado no sistema.

Operações destrutivas ou que alterem o histórico deverão exigir confirmação explícita.

O Dev Studio não deverá realizar commits automaticamente.

---

# 15. Persistência local

Utilizar SQLite para armazenar dados próprios do aplicativo.

## 15.1. Entidades iniciais

### Projects

- id
- name
- path
- created_at
- updated_at
- last_accessed_at

### Sessions

- id
- project_id
- agent_type
- external_session_id
- title
- status
- working_directory
- created_at
- updated_at

### Messages

- id
- session_id
- role
- content
- content_format
- created_at
- updated_at

### SessionEvents

- id
- session_id
- event_type
- payload
- created_at

### Preferences

- id
- key
- value

A estrutura deverá permitir evolução sem exigir alterações incompatíveis em todas as versões.

## 15.2. Histórico

O aplicativo deverá persistir o histórico necessário para recuperar a interface.

Não deverá assumir que o histórico local substitui o histórico oficial dos agentes.

A recuperação de uma sessão deverá respeitar os mecanismos de continuidade oferecidos por cada CLI.

---

# 16. Segurança

Segurança deverá ser considerada desde o início.

Requisitos:

1. Não armazenar API Keys dos agentes.
2. Não armazenar senhas.
3. Não acessar arquivos de credenciais sem necessidade.
4. Não executar comandos recebidos do frontend sem validação.
5. Não permitir acesso arbitrário a diretórios fora do escopo autorizado.
6. Utilizar permissões explícitas do Tauri.
7. Evitar exposição desnecessária de informações sensíveis nos logs.
8. Respeitar as permissões e políticas de execução dos agentes.
9. Não desabilitar mecanismos de confirmação das ferramentas oficiais.
10. Não utilizar modos de execução irrestritos por padrão.

## 16.1. Confirmação de ações

O Dev Studio não deverá aprovar automaticamente operações solicitadas pelos agentes.

Quando um agente solicitar autorização, a interface deverá apresentar a informação disponível e respeitar o mecanismo oficial de aprovação.

## 16.2. Proteção do frontend

O frontend deverá utilizar uma política de segurança adequada.

Não executar HTML arbitrário recebido dos agentes.

Markdown deverá ser renderizado com sanitização apropriada.

Links externos deverão ser tratados de maneira segura.

---

# 17. Gerenciamento de processos

Este módulo é crítico.

O aplicativo deverá controlar corretamente os processos iniciados.

Requisitos:

- Localizar executáveis.
- Resolver PATH do ambiente do usuário.
- Inicializar processos no diretório correto.
- Capturar stdout e stderr quando aplicável.
- Gerenciar stdin.
- Suportar streaming.
- Gerenciar PTY quando necessário.
- Identificar encerramento.
- Encerrar processos de maneira controlada.
- Evitar processos órfãos.
- Permitir múltiplos processos simultâneos.

A aplicação deverá distinguir:

1. Processo do agente.
2. Processo de terminal.
3. Processo auxiliar.

Cada processo deverá possuir identificação interna.

## 17.1. Ambiente macOS

O aplicativo deverá considerar que aplicações desktop podem receber um PATH diferente daquele encontrado em terminais abertos manualmente.

Deverá existir um mecanismo de descoberta dos executáveis.

Não depender exclusivamente de caminhos fixos como /usr/local/bin.

A descoberta deverá considerar instalações comuns em Apple Silicon e Intel, Homebrew, instalações do usuário e PATH configurado pelo shell.

O aplicativo não deverá modificar o ambiente do usuário silenciosamente.

---

# 18. Design System

A identidade visual deverá ser própria.

Não reproduzir a aparência do VS Code, Terminal, Cursor ou outras ferramentas.

## 18.1. Direção visual

Características:

- Minimalista.
- Elegante.
- Contemporânea.
- Foco em tipografia.
- Espaçamento generoso.
- Baixo ruído visual.
- Hierarquia clara.
- Animações discretas.
- Transições suaves.

## 18.2. Tipografia

Utilizar fontes com excelente legibilidade.

Avaliar:

- Inter.
- Geist.
- SF Pro.
- JetBrains Mono para código.

A fonte de código deverá ser diferente da fonte utilizada nos textos comuns.

## 18.3. Componentes

Criar componentes reutilizáveis:

- Message.
- MessageGroup.
- MarkdownBlock.
- CodeBlock.
- TableBlock.
- QuoteBlock.
- FileCard.
- FileChange.
- ToolExecution.
- TestResult.
- PermissionRequest.
- SessionHeader.
- AgentSelector.
- ProjectSelector.
- TerminalPanel.
- StatusIndicator.

## 18.4. Animações

Utilizar animações somente quando contribuírem para a compreensão.

Exemplos:

- Streaming de texto.
- Indicador de atividade.
- Expansão de componentes.
- Transição entre sessões.

Evitar animações constantes ou excessivas.

---

# 19. Desempenho

A aplicação deverá ser otimizada para computadores com recursos limitados.

O ambiente de desenvolvimento deverá considerar especialmente MacBooks com 8 GB de RAM.

Objetivos:

- Inicialização rápida.
- Baixo consumo de memória quando ocioso.
- Renderização incremental.
- Não bloquear a interface durante operações.
- Não carregar arquivos desnecessários.
- Limitar renderização de históricos extensos.
- Virtualizar listas grandes quando necessário.
- Liberar recursos de sessões encerradas.
- Evitar watchers excessivos de diretórios.
- Evitar múltiplas instâncias desnecessárias de WebView.

O consumo dos processos Claude Code, Codex e ferramentas externas deverá ser medido separadamente do consumo do Dev Studio.

Não estabelecer metas artificiais de memória sem medições em ambiente real.

---

# 20. Compatibilidade e evolução

## 20.1. Primeira plataforma

macOS.

Compatibilidade desejada:

- Apple Silicon.
- Intel, se suportado pelas dependências selecionadas.

## 20.2. Futuras plataformas

Preparar a arquitetura para:

- Linux.
- Windows.

Não implementar particularidades do macOS diretamente nos adaptadores de agentes.

Criar uma camada de abstração para diferenças entre sistemas operacionais, especialmente:

- Inicialização de processos.
- Gerenciamento de PTY.
- Localização de executáveis.
- Diretórios de configuração.
- Permissões.
- Encerramento de processos.

---

# 21. Testes

O projeto deverá possuir testes automatizados.

## 21.1. Backend Rust

Testar:

- Gerenciamento de processos.
- Gerenciamento de sessões.
- Normalização de eventos.
- Persistência.
- Descoberta de executáveis.
- Gerenciamento de arquivos.
- Tratamento de erros.
- Isolamento entre sessões.

## 21.2. Frontend

Testar:

- Renderização Markdown.
- Renderização de código.
- Componentes de mensagens.
- Streaming.
- Alternância de sessões.
- Navegação de projetos.
- Exibição de eventos.
- Temas.

## 21.3. Integração

Criar testes utilizando processos simulados.

Não exigir que Claude Code ou Codex estejam instalados para executar toda a suíte de testes.

Criar testes de integração específicos para cada agente, executados quando os CLIs estiverem disponíveis.

---

# 22. Estratégia de implementação

O desenvolvimento deverá ocorrer em etapas independentes.

Não tentar implementar todas as funcionalidades simultaneamente.

## Fase 1 — Fundação

Objetivo: criar a estrutura básica do aplicativo.

Entregas:

- Projeto Tauri.
- Backend Rust.
- Frontend React.
- TypeScript.
- Design System inicial.
- Estrutura modular.
- SQLite.
- Navegação principal.

Critério de conclusão: aplicativo inicializa e apresenta a interface principal.

## Fase 2 — Projetos e arquivos

Entregas:

- Cadastro de projetos.
- Navegação por diretórios.
- Visualização de arquivos.
- Detecção de Git.
- Persistência dos projetos.

Critério de conclusão: usuário consegue abrir e navegar em projetos locais.

## Fase 3 — Gerenciamento de processos

Entregas:

- Descoberta de executáveis.
- Inicialização de processos.
- Captura de saída.
- Comunicação stdin/stdout.
- Gerenciamento de encerramento.
- Gerenciamento de processos simultâneos.

Critério de conclusão: aplicativo consegue iniciar processos locais e controlar seu ciclo de vida.

## Fase 4 — Claude Code

Entregas:

- Detecção da instalação.
- Verificação de disponibilidade.
- Integração com mecanismos oficiais de autenticação.
- Adaptador Claude.
- Comunicação estruturada.
- Streaming.
- Sessões.
- Tratamento de erros.

Critério de conclusão: usuário consegue iniciar e utilizar Claude Code dentro do Dev Studio sem implementar API própria.

## Fase 5 — Codex

Entregas:

- Detecção da instalação.
- Verificação de disponibilidade.
- Adaptador Codex.
- Comunicação estruturada.
- Streaming.
- Sessões.
- Tratamento de erros.

Critério de conclusão: usuário consegue utilizar Codex dentro do aplicativo.

## Fase 6 — Experiência de leitura

Entregas:

- Renderizador Markdown.
- Blocos de código.
- Tabelas.
- Listas.
- Componentes de execução.
- Indicadores de atividade.
- Interface híbrida.
- Temas.

Critério de conclusão: respostas dos agentes são apresentadas sem aparência de terminal tradicional.

## Fase 7 — Terminal e Git

Entregas:

- Terminal integrado.
- Suporte a PTY.
- Múltiplas abas.
- Visualização de diff.
- Status Git.
- Arquivos modificados.

Critério de conclusão: usuário consegue realizar atividades operacionais sem sair do aplicativo.

## Fase 8 — Polimento e distribuição

Entregas:

- Otimização.
- Testes de estabilidade.
- Tratamento de erros.
- Instalador macOS.
- Ícone.
- Atualização de versão.
- Documentação.

Critério de conclusão: versão utilizável e distribuível.

---

# 23. Requisitos não funcionais

| ID | Requisito |
|---|---|
| RNF-001 | Interface não poderá bloquear durante execução de agentes |
| RNF-002 | Comunicação deverá suportar streaming |
| RNF-003 | Sessões deverão ser independentes |
| RNF-004 | Dados locais deverão persistir entre reinicializações |
| RNF-005 | Aplicativo não deverá exigir API de modelos |
| RNF-006 | Credenciais não deverão ser armazenadas pelo aplicativo |
| RNF-007 | Renderização deverá preservar o conteúdo original |
| RNF-008 | Arquitetura deverá permitir novos adaptadores |
| RNF-009 | O terminal deverá funcionar de maneira independente da conversa |
| RNF-010 | O sistema deverá tratar falhas de processos |
| RNF-011 | A interface deverá suportar tema claro e escuro |
| RNF-012 | O aplicativo deverá possuir testes automatizados |

---

# 24. Fora do escopo inicial

Não implementar na primeira versão:

- Editor de código completo.
- Implementação própria de modelos de IA.
- Consumo de API Anthropic.
- Consumo de API OpenAI.
- Gerenciamento de chaves de API.
- Sistema próprio de autenticação.
- Marketplace de agentes.
- Sincronização em nuvem.
- Colaboração em tempo real.
- Gerenciamento de servidores remotos.
- Execução de agentes em infraestrutura externa.
- Substituição do Git.
- Substituição de IDEs completas.

Esses recursos poderão ser considerados futuramente.

---

# 25. Critérios de aceitação do MVP

A primeira versão funcional deverá cumprir os seguintes requisitos:

- [ ] Instalar e abrir no macOS.
- [ ] Detectar Claude Code instalado.
- [ ] Detectar Codex instalado.
- [ ] Identificar a disponibilidade de autenticação.
- [ ] Cadastrar projetos locais.
- [ ] Iniciar Claude Code.
- [ ] Iniciar Codex.
- [ ] Enviar instruções aos agentes.
- [ ] Receber respostas progressivamente.
- [ ] Renderizar Markdown.
- [ ] Apresentar código com destaque de sintaxe.
- [ ] Organizar respostas em uma interface legível.
- [ ] Gerenciar múltiplas sessões.
- [ ] Manter o histórico local.
- [ ] Encerrar processos corretamente.
- [ ] Permitir abrir o terminal integrado.
- [ ] Preservar as autenticações oficiais.
- [ ] Não exigir API Key.

O MVP deverá ser considerado concluído somente após testar os dois agentes reais.

---

# 26. Diretrizes para desenvolvimento com Codex ou Claude Code

O desenvolvimento deverá seguir uma abordagem orientada a especificações (SDD).

Antes de implementar:

1. Analisar esta especificação.
2. Propor a estrutura de diretórios.
3. Definir os contratos dos módulos.
4. Identificar dependências.
5. Identificar riscos técnicos.
6. Definir critérios de aceitação.
7. Dividir a implementação em tarefas pequenas.

Não implementar tudo em uma única execução.

## Regras de engenharia

- Não introduzir abstrações sem necessidade.
- Não criar camadas arquiteturais apenas por formalidade.
- Manter responsabilidades claras.
- Evitar duplicação.
- Utilizar tipagem forte.
- Implementar tratamento de erros.
- Priorizar código legível.
- Não misturar regras de negócio com integração de sistema operacional.
- Não misturar renderização com gerenciamento de processos.
- Criar testes para comportamentos importantes.
- Não utilizar dados simulados como se fossem dados reais.
- Documentar decisões arquiteturais relevantes.

## Documentação obrigatória

Manter:

- README.md
- AGENTS.md
- ARCHITECTURE.md
- DEVELOPMENT.md
- ROADMAP.md
- CHANGELOG.md

Decisões arquiteturais relevantes deverão ser registradas em ADRs.

---

# 27. Principal risco técnico

O maior risco do projeto não está em Rust, React ou Tauri.

Está na integração com os CLIs oficiais.

Claude Code e Codex possuem seus próprios mecanismos de execução, interação, autenticação e gerenciamento de sessões.

O Dev Studio deverá investigar esses mecanismos antes de definir definitivamente os adaptadores.

É necessário validar:

1. Quais formatos estruturados cada CLI oferece.
2. Como enviar mensagens sem depender da interface TUI original.
3. Como receber eventos progressivamente.
4. Como manter o contexto de conversas.
5. Como recuperar sessões.
6. Como tratar solicitações de autorização.
7. Como distinguir mensagens, ferramentas e resultados.
8. Quais funcionalidades ficam disponíveis em cada modo de execução.

**Não assumir que uma saída JSON oferece automaticamente todas as funcionalidades de uma sessão interativa.**

Se determinado recurso não estiver disponível em um modo estruturado, deverá existir uma alternativa por PTY ou uma limitação documentada.

A aplicação deverá preservar o acesso à experiência oficial do CLI quando necessário.

---

# 28. Visão de futuro

O Dev Studio deverá evoluir para um ambiente independente de desenvolvimento assistido por agentes.

Possibilidades futuras:

- Suporte a outros agentes de programação.
- Gerenciamento avançado de múltiplos agentes.
- Comparação de respostas.
- Revisão de código entre agentes.
- Histórico visual de alterações.
- Workflows de desenvolvimento.
- Integração com MCP.
- Gerenciamento de Skills.
- Integração com SDD.
- Gerenciamento de tarefas.
- Perfis de trabalho por projeto.
- Execução em diferentes ambientes.

A arquitetura inicial deverá permitir essa evolução sem exigir a reconstrução do núcleo.

---

# 29. Definição de sucesso do produto

O Dev Studio terá cumprido seu principal objetivo quando o desenvolvedor puder passar horas trabalhando com Claude Code e Codex sem sentir que está lendo um terminal.

A experiência deverá ser:

- Natural.
- Organizada.
- Visualmente agradável.
- Tecnicamente confiável.
- Rápida.
- Confortável para leitura prolongada.

**O produto não pretende substituir os agentes. Pretende oferecer uma maneira melhor de trabalhar com eles.**