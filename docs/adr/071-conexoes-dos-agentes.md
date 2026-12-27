# 071 · Conexões dos agentes

Aceita em 21/12/2026. Amplia as decisões [069](069-prioridade-mcp.md) e [070](070-mcp-simples.md).

## Decisão

A tela MCP passa a se chamar Conexões e lista por serviço o que Claude e Codex podem acessar no projeto. Os servidores do BÓRAX continuam no topo, com ativação, conexão e acesso por agente. As conexões próprias dos agentes aparecem abaixo, agrupadas pelo nome do serviço. Os conectores sem autorização ficam recolhidos para não ocupar a lista.

O Rust consulta os CLIs oficiais somente quando a pessoa pede. No Claude Code, usa `claude mcp list` na pasta do projeto. No Codex, usa o app-server com `mcpServerStatus/list` e `app/list`, mantendo apenas os apps do ChatGPT acessíveis à conta. A consulta não executa ferramentas, não altera configurações e guarda o resultado somente em memória. Destinos aparecem sem consulta e comandos aparecem só pelo executável, sem argumentos.

O Codex passa a ter a mesma prioridade do Claude para apps do ChatGPT. Um app equivalente a um servidor do BÓRAX fica suspenso no chat com `-c apps.<id>.enabled=false`, apenas no processo da conversa. A regra de origem usa o identificador `app:<id>`. Confirmar outra conta grava a exceção do vínculo, como na decisão 069.

Os detalhes de cada servidor mostram quatro estados separados: autenticado, conectado, liberado para o agente e entregue ao agente. A mesma tela lista as origens equivalentes suspensas e permite confirmar outra conta. No chat, o botão Ferramentas resume o que o agente atual recebe na conversa, indica pendências e leva à tela Conexões.

## Limites

Os apps do Codex entram na detecção depois da primeira consulta da sessão do BÓRAX. Antes disso, só os servidores do config.toml são suspensos. A saída de `claude mcp list` é texto e pode mudar entre versões. Uma linha não reconhecida é ignorada. A consulta do Codex pode levar cerca de 30 segundos porque o catálogo de apps é paginado.

## Aceite

- Abrir a tela não consulta os agentes. A consulta só acontece pelo botão e mostra o progresso.
- Agrupar o mesmo serviço de origens diferentes em uma linha e recolher os conectores sem autorização.
- Mostrar as origens suspensas no servidor do BÓRAX e gravar a exceção somente após o clique.
- Suspender o app equivalente do Codex por processo, sem alterar a configuração do agente.
- Mostrar o painel do chat inteiro em janelas estreitas e levar à tela Conexões.
