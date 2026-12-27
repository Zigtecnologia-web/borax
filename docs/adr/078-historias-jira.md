# 078 — Histórias e subtarefas do Jira

Uma conclusão pessoal podia ocultar uma história aberta para a equipe. Esta decisão substitui a regra de conclusão local da ADR 077 para itens importados.

O Jira determina a conclusão pela categoria do status. Na migração, itens antigos aguardam nova leitura para confirmar a conclusão. A sincronização também consulta chaves conhecidas que saíram da busca de demandas abertas. Uma falha de leitura preserva os últimos dados disponíveis.

A Central separa progresso das subtarefas, estado da conversa e horas pessoais. As sugestões do agente são rascunhos. A publicação exige revisão e confirmação na conexão MCP.

## Critérios de aceite

- A história continua aberta quando o agente termina ou uma subtarefa é concluída.
- A criação informa a história pai. Sem suporte a esse vínculo, o envio é bloqueado.
- Uma transição só altera o status exibido após uma leitura do Jira.
- A migração mantém as conclusões de tarefas locais, checklists e vínculos.

## Apresentação na lista

O status do Jira ocupa a direita do cartão. O estado da conversa fica ao lado do agente. Ao terminar uma resposta, o agente mostra “Aguardando revisão” com uma marca de verificação. As tarefas locais mantêm a apresentação anterior.
