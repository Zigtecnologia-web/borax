# Agentes oficiais · integração e verificações

As versões abaixo identificam os CLIs usados nas verificações de dezembro de 2026. A tela **Agentes** consulta as instalações da máquina.

## Claude Code 2.1.345

A [referência do CLI](https://code.claude.com/docs/en/cli-reference) e a ajuda instalada orientam a execução. O adaptador usa auth status --json, entrada e saída stream-json, mensagens parciais, controle stdio e --resume. O último texto integral substitui o trecho parcial. A decisão de autorização usa o identificador e os argumentos originais. O modo default conserva as políticas do CLI.

## Codex CLI 0.146.0

O [App Server](https://developers.openai.com/codex/app-server/) permite conversar por stdio, receber texto incremental e responder a solicitações do servidor. O adaptador usa login status, initialize, model/list, thread/start ou thread/resume, turn/start e turn/interrupt. O catálogo da conta testada indicou um modelo padrão diferente do configurado localmente. O configurado foi recusado pelo serviço. O padrão vem de model/list. O envio reutiliza o catálogo carregado na janela e consulta novamente apenas se faltar o padrão e não houver escolha explícita. Uma seleção explícita segue para thread/start ou thread/resume e turn/start, sem gravar configurações.

O sandbox inicial é read-only com aprovação on-request. Editar projeto seleciona workspace-write. A interface trata solicitações de execução de comandos e alterações de arquivo. O formulário do chat trata `item/tool/requestUserInput`. Aprovações de ferramentas, formulários e links MCP chegam por `mcpServer/elicitation/request` no Codex e por `elicitation` no Claude Code, e usam o cartão de autorização ou a Resposta guiada ([ADR 117](adr/117-autorizacoes-mcp.md)). Outras solicitações sem suporte encerram a operação sem conceder autorização.

## Validação e limites

Em diretórios temporários, os dois agentes responderam progressivamente e recuperaram um código após reiniciar o processo com o identificador oficial. Foram testadas também interrupções e recusas de escrita. Uma compilação Tauri de teste com banco separado exibiu respostas dos dois CLIs e alternou entre conversas. Os testes não confirmam todas as integrações MCP, Skills, nem concessões positivas para ações reais.

O aplicativo mantém mensagens, resultados disponíveis, permissões e erros em SQLite. Não copia arquivos de credenciais nem armazena respostas de autenticação. A saída de ferramentas pode conter segredos. O BÓRAX mascara formatos reconhecíveis antes de gravar ([ADR 049](adr/049-redacao-e-autoria.md)), mas os CLIs mantêm o conteúdo original nas próprias sessões. O BÓRAX não implementa as telas interativas completas dos CLIs. Use os CLIs oficiais na aba Terminal para interações incompatíveis. A recuperação de uma sessão depende da disponibilidade do histórico oficial.


## Catálogos

O comando agent_models recebe apenas o agente. O processo de consulta do Claude recebe control_request com initialize e devolve as opções de models. Apenas identificadores e rótulos de modelos são expostos, junto com a indicação do padrão. A escolha explícita é passada em --model, inclusive com --resume. Para o Codex, a consulta percorre model/list e acrescenta modelos GPT do catálogo embarcado com acesso não confirmado, conforme a [ADR 038](adr/038-modelos-codex.md). Os processos de consulta encerram após a resposta ou tempo limite. Uma seleção ausente usa o padrão. O envio de um modelo fora do catálogo carregado é rejeitado antes de iniciar um turno.

## Comandos e skills

Digite `/` no começo da mensagem. Use as setas para navegar, Tab ou clique para completar e Esc para fechar. Enter completa uma sugestão parcial ou envia um comando já digitado por inteiro. Use `/clear` para iniciar outra conversa e `/compact` para compactar uma sessão retomável.

No Claude Code, `/nome-da-skill argumentos` usa os comandos de initialize na pasta da conversa. No Codex, digite `$` no início ou após um espaço, por exemplo `Use $nome-da-skill para revisar os testes`. O [App Server](https://developers.openai.com/codex/app-server/) fornece skills/list e recebe os itens skill no turn/start. Nomes desconhecidos permanecem como texto. O comando Verificar novamente atualiza as sugestões. Consulte a [ADR 014](adr/014-comandos.md).

## MCP por processo

A [ADR 069](adr/069-prioridade-mcp.md) restringe origens sobrepostas pelo nome com --settings no Claude e -c no Codex. O filtro continua ativo quando não há ferramentas para a ponte.

O servidor temporário `borax_session` usa o executável do app com `--borax-mcp-stdio` e o caminho do socket privado. O prefixo da tool inclui o identificador do cadastro para distinguir nomes repetidos. O BÓRAX verifica colisões conhecidas e preserva arquivos existentes. Confira também as configurações próprias de cada CLI, que podem disponibilizar outros servidores fora do controle do app.

- [Claude Code](https://code.claude.com/docs/en/mcp) recebe JSON por `--mcp-config`.
- [Codex CLI](https://developers.openai.com/codex/mcp/) recebe configuração TOML por `-c` na inicialização de app-server.

## Perguntas durante o turno

O adaptador Claude trata [AskUserQuestion](https://code.claude.com/docs/en/agent-sdk/user-input) em can_use_tool e devolve o input com answers. O adaptador Codex trata item/tool/requestUserInput quando recebido e devolve o mapa por identificador descrito em ToolRequestUserInputResponse. O contrato experimental foi conferido com codex app-server generate-json-schema. Outros pedidos de servidor sem suporte permanecem bloqueados. Nenhuma skill precisa ser cadastrada na interface.

## Ajustes durante a execução

Em 18/12/2026, Claude Code 2.1.345 em diretório e perfil temporários confirmou initialize e set_permission_mode para acceptEdits e default via stream-json. Nenhum prompt de usuário foi enviado. O BÓRAX aguarda até oito segundos pela confirmação vinculada ao pedido. Veja a [referência do SDK Claude](https://code.claude.com/docs/en/agent-sdk/typescript).

No Codex CLI 0.146.0, o contrato gerado por codex app-server generate-ts define turn/steer para entrada adicional. A variante experimental thread/settings/update descreve as mudanças de sandbox e modelo para turnos seguintes. O BÓRAX envia a escolha na próxima abertura ou retomada pelo [App Server](https://developers.openai.com/codex/app-server/).

## Resumo para voz

Com a voz e a leitura de resumos habilitadas, o BÓRAX pede um bloco AUDIO_BRIEF ao fim de cada resposta. Claude Code 2.1.345 recebe o pedido por `--append-system-prompt`, com `--system-prompt-snapshot off`. Sem essa opção, `--resume` reaproveita o prompt gravado na primeira mensagem e descarta o texto novo. Em 19/12/2026, uma cópia `--fork-session` de uma conversa real confirmou o comportamento. Sem a opção, o modelo disse não ver a instrução. Com ela, respondeu com o bloco antes do checklist exigido pelo CLAUDE.md do usuário. No Codex 0.146.0, `codex app-server generate-ts` define `developerInstructions` em ThreadStartParams e ThreadResumeParams. O valor de `developer_instructions` do config.toml do usuário vem antes do texto do BÓRAX. O Codex não recebeu prompts reais nesta verificação. Consulte a [ADR 037](adr/037-voz.md).

## Detecção, instalação e login

A verificação lê o PATH e uma lista fechada de variáveis do shell de login, conforme a [ADR 041](adr/041-ambiente-do-shell.md). Ela escolhe a primeira cópia executável e lê `--version`. Depois confere as capacidades: a ajuda do Claude Code deve listar as opções dos adaptadores, e `codex app-server --help` deve responder. Por fim consulta `claude auth status --json` ou `codex login status`. O Codex 0.146.0 escreve o status no stderr. A origem da conta é resumida, sem repassar a saída. Consulte a [ADR 039](adr/039-compatibilidade-clis.md).

Instalação e login seguem a [ADR 040](adr/040-instalacao-assistida.md): `curl -fsSL https://claude.ai/install.sh | bash`, `curl -fsSL https://chatgpt.com/codex/install.sh | sh`, `claude update`, `codex update`, `claude auth login` e `codex login`, num PTY visível. O stderr de cada turno fica em memória, limitado a 8 KiB, e só serve para classificar a falha em `agents/diagnosis.rs`.
