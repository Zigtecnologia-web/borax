# 040 · Instalação, atualização e login assistidos

Decisão de 19/12/2026. Objetivo: quem instala o BÓRAX chega à primeira resposta sem digitar comandos. Antes, a tela Agentes só mostrava "CLI não encontrado" ou o texto `claude auth login`, e a pessoa precisava abrir o Terminal do Mac.

## Decisão

- Os CLIs continuam sendo os oficiais e não são embutidos no pacote. O BÓRAX executa os comandos oficiais com o consentimento explícito do usuário. Isso não fere "use os CLIs oficiais" nem "nunca colete chaves". O login acontece no navegador, pelo próprio CLI, e o BÓRAX não vê nem grava credenciais.
- O comando IPC `start_setup` recebe só o agente e a ação (`install`, `update` ou `login`). O Rust monta o comando a partir de uma lista fechada em `agents/setup.rs`:
  - Instalar Claude Code: `curl -fsSL https://claude.ai/install.sh | bash`.
  - Instalar Codex: `curl -fsSL https://chatgpt.com/codex/install.sh | sh`, instalador standalone do [README oficial](https://github.com/openai/codex).
  - Atualizar: `<cli> update`. Entrar: `claude auth login` ou `codex login`, com o executável localizado pelo Rust.
- Os dois instaladores gravam em `~/.local/bin`, não pedem senha e não precisam de Node nem de Homebrew.
- O comando aparece por inteiro antes da confirmação. A execução usa um PTY dedicado, reaproveitando as abas de `terminal.rs` sem projeto (id −1), para que prompts do CLI possam ser respondidos. Fechar ou cancelar encerra o grupo do processo.
- Ao fim, o app relê o shell e verifica de novo. A volta do foco à janela também verifica, com intervalo mínimo de 20 segundos.

## Experiência

- Quando nenhum agente está pronto, o Início mostra o cartão "Conecte um agente para começar", com Instalar, Atualizar, Entrar ou Tentar de novo conforme o estado. O cartão avisa qual plano de conta cada agente exige e tem o link Ver planos. Um agente basta.
- Um ponto ao lado de Agentes na barra lateral fica âmbar sem agente pronto e verde com pelo menos um.
- O composer bloqueado mostra o estado e o atalho para a ação que falta, em vez de "Consulte Agentes". Sem conversa e sem escolha explícita, o seletor começa pelo agente pronto.
- Erros com ação (sessão expirada, CLI incompatível, Node ausente) ganham o botão Abrir Agentes.

## Aceite

Testes Rust do plano de comandos e do PTY com ambiente dos agentes. Vitest cobre os estados, a confirmação, o bloqueio de ações simultâneas, a nova verificação ao fim e a seleção automática no chat. `tests/agent-setup.mjs` confere o Início e Agentes no Chromium e no WebKit, nos dois temas, de 850 a 1600 px. A execução real dos instaladores não foi feita nesta máquina, que já tem os dois CLIs. Ela deve ser conferida num usuário macOS descartável.
