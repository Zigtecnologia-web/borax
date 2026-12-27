# 075 · BÓRAX prevalece

Aceita em 21/12/2026. Revisa as decisões [069](069-prioridade-mcp.md) e [073](073-lista-de-servicos.md).

## Decisão

Quando um serviço existe no BÓRAX e no agente, a regra é fixa. Com o servidor do BÓRAX conectado no projeto, o chat usa o do BÓRAX e a origem equivalente do agente fica suspensa. Com ele desconectado, o chat usa a conexão do agente.

Saem o bloco Usar no chat, com Um só e Os dois, e a opção Manter conta separada em Avançado → Contas e diagnóstico. Essa seção passa a só listar as origens equivalentes. Continua possível marcar outro servidor do agente como equivalente.

O Rust recusa regras de origem com a política allow na fronteira IPC e ignora as que foram gravadas antes. O campo exception sai do inventário dos agentes.

## Limites

Duas contas diferentes do mesmo serviço não ficam disponíveis juntas no chat enquanto o BÓRAX estiver conectado.

## Aceite

- Detalhes do servidor sem Usar no chat.
- Avançado sem a opção Manter conta separada.
- Uma exceção allow gravada antes não impede a suspensão.
- mcp_rule recusa origem com allow.
