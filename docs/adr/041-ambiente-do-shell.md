# 041 · Variáveis herdadas do shell

Decisão de 19/12/2026, aprovada pelo usuário. Apps abertos pelo Finder não recebem as variáveis do `.zshrc`. Quem usava proxy corporativo, Bedrock, Vertex ou chave de API exportada via "Login necessário" no BÓRAX, embora o CLI funcionasse no terminal.

## Decisão

- A leitura do shell de login (`$SHELL -ilc`) passa a coletar, além do PATH, uma lista fechada de variáveis com `env -0`. Se o shell falhar ou não aceitar `-ilc`, o BÓRAX tenta `/bin/zsh -ilc` e depois `$SHELL -lc`.
  - Rede: `HTTP(S)_PROXY`, `NO_PROXY`, `ALL_PROXY` (também em minúsculas), `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE` e `SSL_CERT_DIR`.
  - Configuração dos CLIs: `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `ANTHROPIC_BASE_URL`, `OPENAI_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `ANTHROPIC_VERTEX_PROJECT_ID`, `CLOUD_ML_REGION`, `GOOGLE_APPLICATION_CREDENTIALS`, `AWS_PROFILE`, `AWS_REGION` e `AWS_DEFAULT_REGION`.
  - Credenciais: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `OPENAI_API_KEY`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` e `AWS_SESSION_TOKEN`.
- As variáveis vão só para os processos dos agentes e para os comandos de configuração. O terminal interativo carrega o próprio perfil. MCP e Servidores recebem apenas o PATH.
- Os valores ficam em memória. Nunca vão para o frontend, logs, SQLite ou mensagens de erro. A tela mostra só a origem: "Chave de API do ambiente", "Conta Claude", "Conta ChatGPT" ou "Provedor de nuvem". A saída de `auth status` não é repassada, porque contém o e-mail e pode conter trechos da chave.
- Repassar o ambiente que o próprio usuário configurou não é coletar credenciais. Configurações → Agentes tem a opção para desligar o repasse das chaves (`ignoreShellKeys`).
- O PATH acrescenta pastas de gerenciadores de versão que o perfil pode não exportar: `~/.asdf/shims`, `~/.local/share/mise/shims`, os aliases padrão do fnm, `~/.npm-packages/bin`, `/opt/local/bin` e o `bin` da versão mais nova do nvm.
- Um script do npm (`#!/usr/bin/env node`) sem Node no PATH é ignorado em favor da próxima cópia. Se for a única, o estado `needs_node` oferece o instalador oficial sem Node.

## Aceite

Shell falso com `env -i` confere a lista fechada, a ordem do PATH, o nvm e o fallback de shell quebrado. A verificação de PATH alterado encontra um CLI criado depois da primeira consulta. O stderr dos agentes guarda só os últimos 8 KiB em memória, para classificar falhas, e nenhum trecho é gravado.
