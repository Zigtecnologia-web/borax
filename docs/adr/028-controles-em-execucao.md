# 028 · Seletores durante a execução

Aceite em duas etapas. Permitir escolher permissões e modelo durante o processamento e escolher outro agente sem cancelar a resposta ou alterar os itens já enviados. Permitir também alterar permissões do turno Claude identificado, com confirmação pelo protocolo da CLI e sem responder a aprovações pendentes.

O Codex instalado define o isolamento ao abrir ou retomar a conversa. O novo modo vale para os próximos envios. A mudança de modelo também vale no próximo envio para os dois agentes. Trocar o agente prepara uma sessão separada na mesma pasta. As decisões, perguntas e a parada continuam ligadas ao turno original.

Para Claude, set_turn_mode confere projeto, sessão, turno, agente e modo. O canal do turno envia set_permission_mode e correlaciona o retorno pelo ID da requisição. A interface separa a preferência do modo confirmado e informa rejeição ou ausência de confirmação. As mensagens da fila mantêm as opções escolhidas ao enviar.
