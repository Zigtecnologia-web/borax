# 117 · Autorizações de ferramentas MCP

## Contexto

O Codex pede confirmação antes de usar ferramentas MCP que alteram algo, como enviar um e-mail. O pedido chega por `mcpServer/elicitation/request`. O BÓRAX não o reconhecia e encerrava o turno, embora a leitura funcionasse. O Claude Code tinha o mesmo limite para pedidos `elicitation`. Um segundo pedido simultâneo também encerrava o turno, e o cancelamento de um pedido do Claude apagava o que estivesse na tela.

## Decisão

- **Fila.** A conversa mostra um pedido por vez, na ordem de chegada, com a quantidade em espera. Até 32 pedidos esperam. O cancelamento usa o identificador do pedido.
- **Cartão.** O pedido usa linguagem comum e nunca mostra JSON por padrão. Um e-mail aparece como prévia, com destinatários, assunto, mensagem e anexos, e o botão **Enviar e-mail**. HTML vira texto, com o destino real dos links. Comandos, arquivos, páginas e outras ferramentas têm título e campos próprios. Identificadores, estruturas e opções incomuns ficam em **Ver detalhes**, recolhido. Só somem da tela o tipo do conteúdo e a opção de guardar em Enviados quando ligada. Um destinatário em formato desconhecido continua visível. O Rust traduz o formato de cada CLI.
- **Permitir nesta conversa.** Só aparece quando todas as palavras do nome da ferramenta estão em uma lista de rascunho, marcador e leitura. Enviar, apagar ou qualquer nome desconhecido pede confirmação a cada chamada. A permissão vale para a mesma ferramenta e conexão, fica em memória e termina ao encerrar a conversa ou fechar o app. Não vale no modo Planejar. O `persist` do Codex não é usado, pois cada mensagem abre outro processo. Não há permissão permanente.
- **Formulários MCP.** Usam a Resposta guiada, com tipos, limites, sugestões e campos opcionais. O Rust valida e converte a resposta.
- **Links MCP.** O cartão mostra site e endereço. O navegador só abre depois do clique, e somente HTTPS sem credenciais.
- **Recusas.** Formulários que pedem senha, chave ou outro segredo e formatos desconhecidos são recusados com o motivo na conversa. O turno continua.

## Limites

A lista de baixo risco avalia o nome da ferramenta, que é definido pelo servidor. Um servidor malicioso pode usar um nome enganoso, portanto a escolha continua sendo da pessoa. A detecção de segredos também usa os textos do formulário.

## Aceite

- Mostrar destinatário e assunto antes do envio. Enviar uma vez ao permitir e não enviar ao recusar.
- Receber três pedidos juntos, cancelar um da fila e decidir os demais em ordem.
- Permitir rascunhos em um turno e não perguntar no seguinte. Continuar perguntando ao enviar.
- `mcp_consent_fixture` executa os CLIs instalados com modelo e servidor de e-mail fictícios. Nenhum e-mail real é enviado.
