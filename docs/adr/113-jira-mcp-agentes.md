# 113 · Jira em Tarefas pelas conexões MCP dos agentes

## Decisão

Ao abrir a importação do Jira, o BÓRAX procura ferramentas no catálogo do projeto e nos CLIs oficiais do Claude Code e Codex. A seleção identifica a origem. Uma conexão compatível precisa anunciar atlassianUserInfo, getAccessibleAtlassianResources e searchJiraIssuesUsingJql no mesmo servidor. Um app listado sem ferramentas disponíveis não basta. A [prioridade do BÓRAX](075-borax-prevalece.md) continua valendo para origens equivalentes.

O Rust usa mcp_status e mcp_call do Claude com check_permissions obrigatório. No Codex usa uma thread efêmera, mcpServerStatus/list e mcpServer/tool/call. Nenhum turno é enviado ao modelo. Não há serviço adicional, login do produto ou cópia de credenciais para o banco. A interface recebe somente o catálogo filtrado e o resultado das chamadas. O Claude pode omitir o esquema de parâmetros. Nesse caso, funcionalidades como criar subtarefas dependem de o conector informar os campos necessários.

As chamadas passam pela lista de operações Jira. O Claude decide se uma consulta precisa de aprovação. O Codex pede confirmação de leitura no BÓRAX por conexão. Publicações sempre passam por revisão. Sem autorização válida, a sincronização em segundo plano pede atualização manual. Cada agente mantém um processo por vez, isolado pelo projeto, com validade de dois minutos de inatividade. A troca de projeto descarta a autorização anterior.

Os IDs positivos continuam identificando os cadastros do BÓRAX. Para os agentes, o identificador negativo é derivado do agente e do nome exato do servidor, dentro do intervalo inteiro seguro do JavaScript. O ID não concede permissão. O processo precisa anunciar a ferramenta e a origem deve estar liberada no projeto. Não há migração de esquema. Ao trocar explicitamente o conector para o mesmo site, conta e projeto, a importação conserva o ID local de uma demanda com o mesmo ID remoto. Históricos já separados não são mesclados.

## Aceite

- Com apenas uma conexão compatível, selecioná-la. Com várias, identificar a origem e manter a escolha do usuário.
- Consultar conta e sites, importar com paginação e atualizar pelo vínculo salvo. Interromper em caso de conta diferente ou recusa.
- Não combinar ferramentas de perfis diferentes. Recusar servidores ambíguos e ferramentas ausentes.
- Verificar os CLIs reais com servidor e perfis temporários. Testar as três origens com IPC simulado em Chromium e WebKit. Conferir a troca de origem em SQLite isolado.

## Visibilidade em Tarefas

Ao entrar em Tarefas, voltar à janela, atualizar a lista ou receber uma mudança MCP, o botão Jira aparece ao lado de Nova tarefa somente se um catálogo do projeto oferecer as três ferramentas da importação no mesmo servidor e perfil. O botão usa a logo do Jira. Cadastros desconectados, vínculos e tarefas salvas não bastam. A troca de projeto descarta respostas atrasadas.

A consulta começa no BÓRAX e só verifica os CLIs se necessário. Ela consulta os catálogos sem executar ferramentas do Jira ou renovar autorizações temporárias. A verificação de conta continua na importação. Os testes cobrem ausência de conexão, reconexão e visibilidade com cada origem isolada.
