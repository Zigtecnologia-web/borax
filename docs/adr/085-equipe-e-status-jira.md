# 085 · Equipe, status e atualização contínua do Jira

**Estado** — Implementada em 22/12/2026. Conferência na janela nativa com o Jira real pendente.

## Contexto

A Central só atualizava o Jira ao abrir a página. Uma demanda criada depois, como a ME-824 do Mais Estudo, só aparecia após uma nova abertura ou um clique em atualizar. Um único item inválido descartava o lote inteiro e mantinha a lista anterior sem aviso claro. Também não havia como filtrar pelos status do fluxo da equipe nem consultar as demandas dos colegas.

## Decisão

**Atualização contínua.** Com o vínculo ativo, a Central sincroniza a cada 5 minutos enquanto a janela está visível. Ela também sincroniza ao voltar para a janela, desde que a última atualização tenha mais de 1 minuto. A atualização automática continua em segundo plano e respeita a regra Perguntar, sem abrir diálogos. A linha do vínculo mostra a hora da última atualização bem-sucedida.

**Lote tolerante.** O frontend ignora a demanda que não puder ser interpretada e segue a paginação. jira_apply ignora o item que não passar na validação de prepare e devolve as chaves ignoradas. Uma demanda de outro projeto, a troca de vínculo e uma paginação incompleta continuam cancelando a transação inteira. A Central informa até três chaves ignoradas.

**Categoria do status.** A tarefa guarda a categoria oficial do status (new, indeterminate ou done) no campo category. O Rust aceita apenas esses valores ou vazio. O merge considera a categoria. Registros antigos recebem o valor na próxima sincronização.

**Filtro de status.** As opções vêm dos status das demandas, sem nomes fixos no código, agrupadas por categoria e com a contagem da lista local. O filtro aceita vários status. Com algum status marcado, tarefas locais ficam de fora. A escolha fica no localStorage por projeto. Criar uma tarefa ou navegar para uma tarefa escondida pelo filtro limpa a seleção.

**Equipe.** Uma faixa com as fotos mostra Minhas, Todos e os colegas. Os colegas são os responsáveis por até 150 demandas do projeto que estão abertas ou foram atualizadas nos últimos 30 dias. A identificação usa o accountId. A busca do Atlassian MCP v2 devolve só accountId e nome, sem avatarUrls, mesmo com view full. Por isso as fotos que faltam são buscadas com getPeopleInfo, em lotes de 10, da mesma forma que na sincronização. Se a busca de fotos falhar, a equipe aparece com as iniciais. A visão compacta da busca não traz o accountId. Por isso o suporte à view full só é memorizado quando a busca aparece no catálogo, e a equipe é carregada de novo após cada sincronização até encontrar alguém. Minhas mantém a lista local sincronizada, com planejamento, checklist e conversas. Todos e cada colega consultam o Jira em tempo real com searchJiraIssuesUsingJql, em páginas de 25 por nextPageToken, e carregam a próxima página ao se aproximar do fim da lista. A lista remota não é gravada no SQLite e mostra os detalhes como somente leitura, com Abrir no Jira e, se a demanda também estiver na lista local, Ver na minha lista.

A JQL remota é montada em JiraTeam.tsx. A sigla do projeto e o accountId são validados. Nomes de status vão entre aspas, com escape. A busca livre é reduzida a letras, números e espaços e enviada como text ~. Uma chave como ME-824 vira key =. As abas Ativas e Concluídas viram statusCategory. O Rust continua restringindo jira_read às ferramentas de leitura.

## Consequências

Cada página remota é uma ação manual e segue a regra do perfil MCP: Permitir dispensa o diálogo, Perguntar pede confirmação. A descoberta da equipe roda em segundo plano ao abrir a página. Se ela falhar, um botão permite repetir com confirmação. Os filtros Origem e Agentes não se aplicam à lista remota e ficam desabilitados nela.

## Critérios de aceite

- Uma demanda criada no Jira aparece em até 5 minutos, sem clique, com a janela visível.
- Uma demanda inválida não impede a atualização das demais, e a Central informa a chave dela.
- Marcar PARA FAZER mostra só esses itens. Um status novo aparece no filtro depois da próxima sincronização, sem mudança de código.
- Clicar em um colega lista apenas as demandas atribuídas a ele. Todos lista o projeto inteiro. A rolagem carrega as próximas páginas até Fim da lista.
