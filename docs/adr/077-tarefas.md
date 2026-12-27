# 077 · Vínculo entre tarefa, projeto e conversa

**Estado** — Implementada em 22/12/2026. Piloto real do Jira pendente conforme o [plano de tarefas](../PLANO-TAREFAS.md).

## Contexto

Uma demanda pode atravessar várias conversas e continuar aberta após o agente terminar. O Jira controla o fluxo da equipe. O BÓRAX já controla sessões, aprovações e acesso MCP por projeto.

## Decisão

Manter a tarefa e o histórico de vínculos no SQLite, com uma conversa atual por tarefa. Validar no Rust que tarefa e sessão pertencem ao mesmo projeto. Usar o chat existente para enviar o rascunho revisado. Preservar as permissões e a fila de cada sessão.

Separar planejamento local, estado remoto e execução do agente. Para tarefas do Jira, mostrar o estado recebido da origem. Guardar as escolhas locais separadamente para que uma atualização não as apague. Usar adaptadores por origem com capacidades explícitas de leitura e escrita, independentes dos formatos dos CLIs.

O caminho cadastrado é obtido do projeto no Rust. A remoção do cadastro preserva tarefas e vínculos para a mesma raiz. A identidade de uma demanda externa inclui servidor MCP, instância, conta e ID da demanda. Os resultados das chamadas ficam na atividade MCP durante a sessão. Sem confirmação, a pessoa precisa conferir a operação no Jira.

## Consequências

O fluxo local funciona sem Jira. Consultas e publicações dependem das capacidades disponíveis na conexão MCP do BÓRAX. A Central atualiza na abertura do projeto ou da página Tarefas quando a conexão está disponível. Uma resposta do agente, por si só, nunca publica um comentário ou altera o Jira pela Central.

## Compatibilidade com o Jira em 22/12/2026

A consulta real pelo Inspector mostrou que o Atlassian MCP v2 envia o JSON em um bloco de texto com a propriedade data. TaskJira.tsx remove esse nível antes de interpretar a resposta, lê a conta por accountId ou account_id e reconhece resources com cloudId e listas diretas com id. A ausência da identidade bloqueia a operação. Os testes reproduzem a estrutura com valores fictícios. A verificação real usou somente leituras de conta, sites e busca limitada a uma demanda.

## Seleção de projetos do Jira

Usar a listagem direta quando disponível. No MCP Atlassian v2, a consulta real de discover identificou listJiraProjects via executeRead. O BÓRAX pede 50 projetos por página com startAt e maxResults, respeita a política MCP e filtra os nomes e siglas em memória. O resultado de cada página é limitado ao servidor e site selecionados. A consulta de demandas revalida a conta e usa a sigla validada entre aspas na JQL. Uma falha da listagem oferece nova tentativa. A digitação manual fica disponível quando o perfil não expõe a ferramenta.

## Vínculo e atualização de tarefas em 22/12/2026

A Central usa jira_read apenas para consultas Jira validadas no Rust. executeRead fica restrita a listJiraProjects. A regra Permitir dispensa o diálogo extra do Inspector. A regra Perguntar continua válida na ação manual e interrompe a atualização em segundo plano sem abrir diálogos. Bloqueios, autorização inicial do servidor e confirmações de escrita continuam em vigor.

O vínculo jira.<projeto> em preferences guarda servidor, perfil, site, conta, projeto remoto e última atualização. A Central verifica a identidade antes e depois da paginação e grava o lote e o vínculo na mesma transação. Falha, página incompleta ou conflito de vínculo mantêm a versão anterior. A sincronização preserva os campos locais e não exclui nem conclui itens que saíram da consulta. Desvincular ou remover o cadastro interrompe a atualização, mantendo o histórico das tarefas.
