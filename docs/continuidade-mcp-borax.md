# Prioridade do MCP do BÓRAX

A discussão foi concluída na [ADR 069](adr/069-prioridade-mcp.md), com a apresentação definida na [ADR 070](adr/070-mcp-simples.md). Esta nota guarda apenas o caso de origem e o que falta conferir.

## Caso relatado

No projeto Mais Estudo, o usuário autenticou o Jira do site sec-ba pelo BÓRAX e o navegador confirmou sucesso. O agente parecia não reconhecer a conexão. Em 21/12/2026, o Jira V2 do BÓRAX estava desconectado, o atlassian V2 do Claude Code aguardava autenticação e o Atlassian Rovo V1 do claude.ai estava conectado. Não foi confirmado se as três origens usam a mesma conta.

## Situação

- Decidido e implementado: no chat, o BÓRAX suspende as origens nativas possivelmente equivalentes enquanto o servidor do BÓRAX está conectado no projeto. Sem conexão, a origem nativa volta ao chat na mensagem seguinte ([ADR 073](adr/073-lista-de-servicos.md)). Não há exceção por origem ([ADR 075](adr/075-borax-prevalece.md)).
- Verificado em 21/12/2026 com testes automatizados, CLIs reais em configuração temporária e prévias com IPC simulado. Detalhes no [ROADMAP](../ROADMAP.md).

## Pendente

- Conferir na janela nativa a tela MCP e a suspensão durante um turno real.
- Reconectar o Jira do BÓRAX no Mais Estudo, revisar a origem Atlassian e confirmar que o agente recebe as ferramentas do borax_session sem pedir outro login.
- A [ADR 071](adr/071-conexoes-dos-agentes.md) mostra as conexões próprias dos agentes e estende a suspensão aos apps do ChatGPT no Codex. Conectores com nomes desconhecidos continuam fora da detecção automática.
