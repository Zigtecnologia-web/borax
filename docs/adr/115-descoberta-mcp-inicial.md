# 115 · Descoberta MCP ao ativar o projeto

## Decisão

Ao restaurar o último projeto ou ativar outro, o Início já pode precisar dos catálogos usados por Tarefas. A aplicação consulta o inventário de Claude e Codex em paralelo, sem esperar a abertura de MCP. Cada consulta usa o cache em memória do Rust por projeto e agente. Se o cache estiver vazio, o Início e a tela MCP compartilham a atualização em curso. A reconexão do BÓRAX segue as aprovações da [ADR 086](086-retomar-projeto.md).

A aplicação também verifica a compatibilidade do Jira pela [ADR 113](113-jira-mcp-agentes.md). O inventário geral não garante que as ferramentas necessárias estejam disponíveis. Essa verificação pode iniciar processos adicionais dos CLIs quando o catálogo local não basta. O resultado acompanha o projeto ativo e é reavaliado em mudanças MCP. A sondagem não chama ferramentas do Jira nem concede autorização.

## Aceite

- Na abertura com projeto restaurado, consultar os dois inventários e verificar o Jira ainda no Início. Sem projeto, aguardar a seleção para consultar os agentes.
- Abrir MCP durante a atualização sem duplicar a consulta do mesmo agente e projeto. Ignorar resultados de compatibilidade de projetos anteriores.
- Em Tarefas, mostrar Jira quando houver uma origem compatível, com a mesma altura de Nova tarefa. Remover o botão após detectar a desconexão.
