# 024 · Prompts MCP no chat

Esta decisão atualiza o fluxo de prompts da ADR 017. Um prompt MCP entrega instruções. A execução do pedido fica a cargo do agente selecionado. Comandos nativos dos CLIs continuam no fluxo da ADR 014.

Ao escolher um prompt MCP pelo menu, o compositor mantém servidor, nome e argumentos separados do texto. A seleção é descartada na troca de projeto, agente, pasta ou sessão. É possível consultar as instruções antes de enviar. Enviar consulta o servidor com as permissões atuais. Se a resposta divergir da prévia, o envio para e o usuário pode revisar a mudança. Recursos continuam exigindo inserção explícita.

O pedido identifica o prompt, inclui o complemento do usuário e preserva as instruções no histórico. A janela recolhe as instruções e oferece acesso pelo resumo. O Rust exclui o trecho MCP da resolução explícita de skills do Codex. O estado de execução acompanha o turno, sem indicar que alguma ferramenta específica já foi usada. Aprovações, perguntas e erros têm prioridade.
