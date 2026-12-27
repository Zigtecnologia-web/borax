# 019 · Perguntas estruturadas no turno

Substitui a ADR 018. O conteúdo de uma mensagem não determina se o Bórax apresenta um formulário. Uma lista pode ser uma explicação. Uma pergunta pode estar em qualquer idioma.

O adaptador de origem converte um pedido interativo em uma sequência ordenada de campos com identificador, rótulo, opções, descrições, seleção múltipla e possibilidade de escrever uma resposta. O React recebe somente esse contrato. Para incluir outra origem, o adaptador deve fornecer os campos e traduzir a resposta para seu protocolo. O texto do chat permanece intacto.

O ciclo de espera usa o estado existente do turno. Uma solicitação com campos aceita apenas reply_turn. A autorização de ferramentas continua em decide_turn. No IPC o Rust compara a chave e o turno com o pedido pendente, valida os valores contra o esquema e repete a verificação no processo antes de consumir a solicitação. A recusa é explícita. Campos declarados secretos são rejeitados. Não há mecanismo confiável para classificar dados confidenciais pelo rótulo. A interface orienta a não inserir segredos.

## Critérios de aceite

- Mensagens, inclusive listas e perguntas anteriores, nunca criam campos por inferência.
- A mesma interface serve a pedidos com rótulos arbitrários, texto, seleção única, seleção múltipla ou resposta personalizada.
- Responder retoma o pedido original. O aplicativo não inicia um novo turno nem modifica o rascunho.
- Respostas repetidas, inválidas ou de outro pedido não autorizam operações. Uma autorização genérica não responde a um formulário.
- Testes usam eventos sintéticos e processo local isolado. O suporte depende de o protocolo da origem expor a interação. Não há suporte direto à elicitação de servidores MCP nesta etapa.
