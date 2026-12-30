# 114 · Importar tarefas do Jira

A [ADR 113](113-jira-mcp-agentes.md) define as conexões disponíveis. A janela de importação consulta a conta automaticamente quando há uma única conexão ou uma escolha salva. A conexão pode exigir aprovação. Entre vários sites, usa o site vinculado ou aguarda a escolha. O usuário confirma o projeto antes de gravar o vínculo. A revisão de publicações continua separada.

## Critérios de aceite

- Com conexão e site únicos, a primeira escolha é o projeto. A ação mostra a sigla e o andamento. Em janela pequena, o erro e a ação permanecem juntos.
- Se o limite de resposta for atingido, tentar páginas menores na leitura. Não repetir escritas automaticamente. Uma página incompleta impede a gravação.
- Mostrar falhas na etapa correspondente e permitir nova tentativa sem perder a seleção. Se todas as demandas forem inválidas, preservar o vínculo anterior. Um resultado vazio válido permite vincular o projeto e avisa que a consulta não encontrou tarefas abertas.
- A contagem exclui os itens recusados. Ao concluir o vínculo, a Central volta a Minhas e limpa os filtros que poderiam ocultar os resultados, inclusive tipo e status. Atualizações periódicas preservam os filtros.
