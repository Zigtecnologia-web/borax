# Plano · Primeiro uso sem configuração

Situação em 19/12/2026, versão 1.3.2. **Executado na versão 1.4.0** (veja Estado da execução, no fim). Objetivo: quem instala o BÓRAX chega à primeira resposta de um agente sem ler documentação, sem editar arquivos de configuração e sem usar o Terminal do Mac. A notarização fica fora deste plano.

## Princípios

1. **O BÓRAX conduz, o usuário confirma.** Cada etapa que falta vira um botão com o próximo passo. Nenhuma tela termina sem saída.
2. **Os CLIs oficiais continuam sendo a fonte.** Os CLIs não serão embutidos no pacote. A instalação e o login usam os comandos oficiais, executados pelo Rust e sempre visíveis ao usuário. O BÓRAX nunca vê nem grava credenciais.
3. **Um agente basta.** Quem tem só o Codex ou só o Claude usa o app normalmente. O outro aparece como opcional.
4. **Recursos opcionais não bloqueiam o essencial.** Docker, Device Lab, MCP, Git e Servidores verificam as próprias dependências quando são abertos e oferecem a correção ali mesmo.
5. **Os erros dizem o que fazer.** Cada falha conhecida tem um texto humano e uma ação.

## Como é hoje

- A tela Início não mostra o estado dos agentes. O usuário só descobre que falta algo ao tentar conversar. O composer fica desabilitado com o texto "Consulte Agentes".
- A tela Agentes mostra o estado e o comando `claude auth login` ou `codex login` como texto. O usuário precisa abrir o Terminal, digitar o comando e depois clicar em Verificar novamente.
- Quando o CLI não está instalado, aparece só "CLI não encontrado", sem instrução de instalação.
- O PATH é descoberto pelo shell de login e por pastas comuns. A lista já inclui `~/.local/bin`, `~/.npm-global/bin`, `~/.volta/bin`, `~/.bun/bin`, `~/.cargo/bin`, Homebrew e `Codex.app`.

## Problemas encontrados

Prioridade: **P0** impede o primeiro uso, **P1** gera atrito frequente, **P2** melhora a experiência.

| # | Pri. | Problema | Onde | Efeito para o usuário |
|---|---|---|---|---|
| 1 | P0 | Nenhum CLI instalado leva a um beco sem saída | `Agents` em Chat.tsx | O app abre e não conversa. Nenhuma instrução de instalação. |
| 2 | P0 | Login exige o Terminal do Mac e comando digitado | Chat.tsx:178-184 | Atrito alto para quem não usa terminal. A verificação seguinte é manual. |
| 3 | P0 | O PATH fica em cache até o app fechar (`OnceLock`) | process.rs:101 | Se o usuário instalar o CLI com o BÓRAX aberto, Verificar novamente continua mostrando "não encontrado" se a pasta for nova. Parece defeito. |
| 4 | P0 | Erros dos CLIs chegam crus ou genéricos | process.rs:212 descarta o stderr. mod.rs:319. claude.rs:227. codex.rs:121, 228 | Sessão expirada, limite do plano, conta sem acesso, sem rede e CLI antigo aparecem como "O CLI encerrou antes da conclusão" ou como texto técnico em inglês. |
| 5 | P0 | Não há verificação de versão mínima dos CLIs | adaptadores | O BÓRAX depende de `stream-json`, `--permission-prompt-tool stdio`, `auth status --json` e do App Server experimental do Codex. Um CLI antigo falha sem explicação. Uma atualização automática do CLI pode quebrar o app. Só `--system-prompt-snapshot` é detectado hoje (claude.rs:30). |
| 6 | P0 | Só o PATH é herdado do shell | process.rs:110 | Apps abertos pelo Finder não recebem as variáveis do `.zshrc`. Quem autentica por `ANTHROPIC_API_KEY`/`OPENAI_API_KEY`, usa proxy corporativo (`HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`), Bedrock/Vertex ou `CLAUDE_CONFIG_DIR`/`CODEX_HOME` vê "Login necessário" no BÓRAX mesmo com o CLI funcionando no terminal. |
| 7 | P1 | O estado dos agentes não aparece no Início nem na barra lateral | App.tsx:470 | O usuário não sabe se está pronto antes de abrir um projeto. |
| 8 | P1 | O agente selecionado pode ser o indisponível | Chat.tsx:791 | Quem tem só o Codex pode cair no Claude e ver o composer bloqueado. |
| 9 | P1 | Lacunas no PATH: nvm, fnm, asdf, mise e shells que não aceitam `-ilc` | process.rs:120-126 | CLIs instalados por npm sob nvm só são achados se o shell de login carregar o nvm. nushell e perfis lentos (mais de 8 s) caem no fallback. |
| 10 | P1 | CLI instalado via npm precisa de `node` no PATH | process.rs:165 | Se o `claude` ou o `codex` for um script com `#!/usr/bin/env node` e o Node não estiver no PATH reconstruído, o processo falha sem mensagem útil. |
| 11 | P1 | Mais de uma instalação do mesmo CLI | process.rs:145 | Vale a primeira do PATH, que pode ser uma versão antiga do npm em vez da nativa. A tela não mostra caminho nem versão. |
| 12 | P1 | Plano da conta inadequado | adaptadores | Conta Claude gratuita ou ChatGPT sem plano compatível falha depois do login. O usuário não entende por quê. |
| 13 | P1 | Git num Mac sem Command Line Tools | git.rs:28 usa `/usr/bin/git` | Num Mac novo, esse executável é um atalho que abre o diálogo de instalação do Xcode ao abrir o painel Git. O BÓRAX mostra "O Git não conseguiu ler o repositório". |
| 14 | P1 | Device Lab exige Chrome ou Playwright | lab/browser.rs:61 | A mensagem pede `npx playwright install chromium`, que exige Node e Terminal. |
| 15 | P2 | MCP via `npx` e Servidores via `npm` exigem Node | mcp/config.rs:169, servers.rs:271 | Falha genérica "Não foi possível iniciar o npm". |
| 16 | P2 | Assinatura ad hoc muda a cada build | DEVELOPMENT.md | O macOS esquece as permissões de Documentos e do microfone a cada atualização. Depende da assinatura, não da notarização. Registrado para decisão. |
| 17 | P2 | O BÓRAX não se atualiza sozinho | — | O usuário fica numa versão antiga e incompatível com CLIs novos (agrava o item 5). |

## Experiência proposta

### Primeira abertura: "Conectar um agente"

Quando nenhum agente estiver pronto, o Início exibe um cartão de configuração no lugar do Acesso rápido. Ele tem três passos por agente:

```
┌─ Conecte um agente para começar ───────────────────────────┐
│                                                             │
│  Claude Code          ● Pronto · v2.1.345                   │
│  Codex                ○ Não instalado                       │
│                       Precisa de uma conta ChatGPT Plus,    │
│                       Pro ou Business.                      │
│                       [ Instalar Codex ]                    │
│                                                             │
│  Um agente basta. Você pode conectar o outro depois.        │
└─────────────────────────────────────────────────────────────┘
```

| Estado detectado | Texto | Ação principal |
|---|---|---|
| Não instalado | "Não instalado" + plano de conta exigido | **Instalar** |
| Instalado, versão abaixo da mínima | "Versão 2.0.x · atualize para usar no BÓRAX" | **Atualizar** |
| Instalado, sem login | "Entre com sua conta" | **Entrar** |
| Login com plano sem acesso | "Sua conta não tem acesso ao Claude Code" | **Ver planos** (abre a página oficial) |
| Pronto | "Pronto · versão" | **Abrir projeto** |
| Indeterminado (timeout, shell quebrado) | "Não foi possível verificar" | **Tentar de novo** e **Ver detalhes** |

- **Instalar** e **Entrar** abrem um painel com o log do comando oficial, rodando num PTY gerenciado pelo Rust (reaproveita terminal.rs). O comando aparece por inteiro antes da confirmação. O login abre o navegador do sistema, como o CLI já faz.
- Quando o processo termina, o BÓRAX verifica de novo sozinho. Também verifica ao focar a janela. O usuário nunca precisa clicar em Verificar novamente no caminho feliz.
- Concluído o passo, o cartão some e o Bori comemora (a pose já existe).

### Indicador permanente

Um ponto na barra lateral, junto de Agentes, fica verde quando há pelo menos um agente pronto, âmbar quando há algo a fazer e cinza durante a verificação. O composer bloqueado mostra o botão da ação que falta (Entrar, Instalar ou Atualizar) em vez de "Consulte Agentes".

### Seleção automática

Se só um agente estiver pronto, ele vira o padrão das novas conversas. Se a preferência salva apontar para um agente indisponível, o seletor mostra o outro e um aviso discreto.

### Erros com ação

| Categoria | Sinais | Mensagem | Ação |
|---|---|---|---|
| Sessão expirada | 401, `/login`, `not logged in`, `invalid api key` | "Sua sessão no Claude Code expirou." | Entrar novamente |
| Limite do plano | `usage limit`, `rate limit`, 429 | "Você atingiu o limite do plano. Libera às 15h." (quando o CLI informar) | Trocar de agente |
| Sem acesso | `subscription`, `not available for your plan` | "Sua conta não inclui o Codex." | Ver planos |
| Sem rede ou proxy | `ENOTFOUND`, `ECONNREFUSED`, `certificate` | "Sem conexão com o serviço." | Tentar de novo |
| CLI incompatível | flag desconhecida, método JSON-RPC ausente | "Esta versão do Codex não é compatível." | Atualizar |
| Node ausente | `env: node: No such file or directory` | "O Codex instalado precisa do Node, que não foi encontrado." | Instalar versão sem Node ou Localizar Node |

O texto original continua disponível em "Detalhes técnicos", recolhido.

## Plano de execução

Cada etapa é uma entrega pequena, com ADR quando muda uma decisão, testes e atualização de ROADMAP/CHANGELOG, como pede o AGENTS.md.

### Etapa 1 · Diagnóstico confiável (itens 3, 9, 10, 11)

- Trocar o `OnceLock` do PATH por um cache invalidável. `agent_status` recebe `refresh: bool`. Verificar novamente e o foco da janela recalculam.
- Acrescentar pastas fixas: o `bin` da versão padrão do nvm (`~/.nvm/alias/default` resolvido), `~/.local/share/fnm/aliases/default/bin`, `~/.asdf/shims`, `~/.local/share/mise/shims`, `~/.npm-packages/bin`, `/opt/local/bin`.
- Se `-ilc` falhar ou passar do tempo, tentar `/bin/zsh -ilc` e depois `-lc`. Registrar qual caminho funcionou, sem conteúdo do perfil.
- `Availability` passa a trazer `path` e `version` (`--version`, até 2 s) e `alternatives` (outras cópias encontradas). Em scripts `#!/usr/bin/env node`, conferir se o `node` existe no PATH reconstruído e informar `needs_node`.
- **Aceite:** com fixtures em diretórios temporários, um executável criado depois da primeira consulta é achado na segunda. Nenhum executável vem do frontend. Testes com HOME falso para nvm, fnm, asdf e mise. O caso "script node sem node" é identificado.

### Etapa 2 · Versão mínima e capacidades (item 5)

- Tabela `MIN_VERSION` por agente no Rust, com a versão verificada em docs/CLI.md como piso inicial. Generalizar a detecção de flags por `--help` já usada em claude.rs:30. No Codex, usar a resposta de `initialize` e uma chamada `model/list` de prova.
- Novo estado `outdated` com o comando oficial de atualização: `claude update` no instalador nativo, `npm i -g` ou `brew upgrade` conforme a origem detectada pelo caminho.
- Script `scripts/check-cli-contract.sh` rodando os testes `real_` e `local_` contra as versões mais novas, para executar toda semana. Ele avisa antes que um usuário encontre a quebra.
- **ADR 039 · Compatibilidade de versões dos CLIs.**
- **Aceite:** um fixture que imprime versão antiga resulta em `outdated` sem abrir conversa. Um fixture sem a flag exigida resulta em `outdated` mesmo com versão alta.

### Etapa 3 · Instalar e entrar com um clique (itens 1, 2)

- Comando IPC `agent_setup { agent, action: install | update | login }`. O Rust monta o comando a partir de uma lista fechada, sem texto do frontend, e o executa num PTY dedicado. O frontend só recebe o log e o código de saída.
- Canais oficiais, por ordem de preferência:
  - Claude Code: instalador nativo oficial (não precisa de Node).
  - Codex: Homebrew, se houver. Senão, npm, se houver Node. Senão, um canal oficial sem Node, a confirmar na documentação da OpenAI na hora de implementar. Se nenhum existir, oferecer o download do Codex.app.
  - Login: `claude auth login` e `codex login`.
- Ao terminar, invalidar o cache do PATH e verificar de novo.
- O passo não pede senha. Se um canal exigir `sudo`, ele fica de fora.
- **ADR 040 · Instalação e login assistidos.** Registra que executar o instalador oficial com consentimento explícito não fere "use os CLIs oficiais" nem "nunca colete chaves".
- **Aceite:** testes com instaladores falsos em PATH isolado (sucesso, falha, cancelamento, sem rede). O comando exibido é igual ao executado. Encerrar a janela durante a instalação mata o grupo do processo. Verificação real opcional (`--ignored`) num usuário macOS descartável.

### Etapa 4 · Experiência de primeiro uso (itens 7, 8, 12)

- Cartão "Conecte um agente" no Início, indicador na barra lateral, composer com a ação que falta e seleção automática do agente pronto.
- Texto curto, antes de instalar, sobre o plano de conta exigido por cada agente, com link para a página oficial.
- **Aceite:** prévias Chromium/WebKit com IPC simulado nos seis estados da tabela, nos dois temas e nas larguras de 850 e 1250. Navegação por teclado e leitor de tela. Com Codex pronto e Claude ausente, a primeira conversa já abre no Codex.

### Etapa 5 · Erros com ação (item 4)

- Guardar em memória as últimas 8 KiB do stderr de cada processo de agente, sem persistir, e descartar ao fim do turno.
- Classificador puro em Rust (`agents/diagnosis.rs`): texto + código de saída → categoria. Só a categoria e a mensagem traduzida vão para o SQLite. O texto bruto aparece em Detalhes técnicos apenas enquanto a janela estiver aberta.
- **Aceite:** testes de tabela com mensagens reais coletadas das versões verificadas, uma por categoria. Nenhum trecho de stderr é gravado no banco.

### Etapa 6 · Ambiente do shell (item 6)

- Ao ler o PATH, ler também uma lista fechada de variáveis do shell de login: proxy (`HTTP(S)_PROXY`, `NO_PROXY`, `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`), configuração dos CLIs (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `ANTHROPIC_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `AWS_PROFILE`, `AWS_REGION`) e chaves de API (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`).
- Os valores ficam só em memória e são repassados apenas aos processos dos agentes. Nunca vão para o frontend, o log ou o SQLite. A tela Agentes mostra só "usando chave de API do ambiente".
- **ADR 041 · Variáveis herdadas do shell.** Decide se as chaves entram na lista. A recomendação é incluir, porque repassar o ambiente que o usuário já configurou não é coletar credenciais. Fica uma opção em Configurações para desligar.
- **Aceite:** com HOME e SHELL falsos, a variável definida no perfil chega ao fixture do agente e não aparece em nenhuma resposta IPC nem no banco.

### Etapa 7 · Dependências dos recursos opcionais (itens 13, 14, 15)

- **Git:** antes de chamar `/usr/bin/git`, conferir `xcode-select -p`. Se faltar, o painel mostra "Instale as ferramentas de desenvolvedor da Apple" e um botão que roda `xcode-select --install`. Considerar também o `git` do Homebrew pelo PATH reconstruído.
- **Device Lab:** sem Chrome, oferecer "Baixar navegador de teste". O Rust baixa o chrome-headless-shell do canal oficial Chrome for Testing para a pasta de cache do app. Ele aceita só HTTPS no host oficial e informa o tamanho aproximado antes de baixar.
- **MCP e Servidores:** detectar Node e npm na abertura da tela e mostrar o estado com link para nodejs.org, em vez de falhar no clique.
- **Aceite:** fixtures com `xcode-select` falso, sem Node e sem Chrome. Nenhum diálogo do sistema aparece só por abrir o app.

### Etapa 8 · Atualização do BÓRAX (item 17, P2)

- Avaliar o plugin updater do Tauri, que tem chave de assinatura própria, independente da notarização. Isso mantém o usuário em uma versão compatível com os CLIs atuais. Decidir junto com o item 16 (assinatura estável preserva as permissões do macOS entre versões).

## Ordem sugerida

1 → 2 → 3 → 4 formam o caminho mínimo do "instalou e funciona". 5 e 6 eliminam as falhas que parecem defeito do app. 7 e 8 completam a experiência.

## Teste de aceitação do conjunto

Num usuário macOS novo, sem Homebrew, Node, Xcode CLT ou CLIs:

1. Abrir o BÓRAX pelo Finder.
2. Ver o cartão "Conecte um agente".
3. Instalar e entrar no Claude Code só com cliques e o login no navegador.
4. Abrir uma pasta e receber a primeira resposta.

Meta: menos de 3 minutos sem contar downloads, nenhum comando digitado e nenhum diálogo inesperado do sistema. Repetir com o Codex e com um usuário que já tinha os dois CLIs, para garantir que nada piora para quem já usa.

## Estado da execução · 1.4.0

| Etapa | Situação | Onde |
|---|---|---|
| 1 · Diagnóstico confiável | Entregue | agents/process.rs |
| 2 · Versão mínima e capacidades | Entregue. Versão antiga só recomenda atualizar; falta de capacidade bloqueia | ADR 039 |
| 3 · Instalar e entrar com um clique | Entregue com os instaladores oficiais sem Node | agents/setup.rs, terminal.rs, ADR 040 |
| 4 · Experiência de primeiro uso | Entregue | AgentSetup.tsx, agentStatus.ts, App.tsx, Chat.tsx |
| 5 · Erros com ação | Entregue. O stderr só classifica e nunca é gravado. O texto do adaptador, que já era exibido, fica em Detalhes técnicos | agents/diagnosis.rs |
| 6 · Ambiente do shell | Entregue, com as chaves ligadas por padrão e opção para desligar | ADR 041 |
| 7 · Dependências opcionais | Entregue: Git com Ferramentas da Apple, navegador de teste e aviso de Node | git.rs, lab/install.rs, Servers.tsx |
| 8 · Atualização do BÓRAX | Avaliada e adiada: exige endereço de publicação e chave do updater | ADR 042 |

Diferenças em relação ao plano: a versão mínima virou recomendação, para não bloquear quem tem as capacidades necessárias. O Codex usa o instalador standalone oficial em vez de Homebrew ou npm. A tela de detalhes técnicos mostra a mensagem do adaptador, nunca o stderr.

Pendente: o teste de aceitação num usuário macOS novo, com instaladores, login e download reais.
