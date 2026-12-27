# Central de tarefas do BÓRAX

22/12/2026 · Fluxo local implementado. Consulta e publicação Jira disponíveis para validação com o conector real. A publicação foi exercitada apenas com simulação. Abaixo, as caixas indicam os itens validados na entrega.

[Prévia da Central](preview/tarefas.png) · [Nova tarefa](preview/tarefa-nova.png)

**Objetivo** — Escolher uma demanda local ou do Jira, delegar o trabalho a Claude Code ou Codex no projeto correto e revisar o resultado sem perder o vínculo com a conversa.

**Primeira entrega utilizável** — Etapas 1 a 3, sem dependência de uma conta externa. O piloto com Jira inclui a etapa 4. A etapa 5 introduz escrita remota em uma entrega separada. A [ADR 077](adr/077-tarefas.md) registra as decisões propostas. A referência é o [fluxo de tarefas do Werk](https://github.com/n8n-io/werk/blob/main/packages/host/src/todos/todo-service.ts).

## 1. Criar o registro local por projeto

- [x] Definir tipos TypeScript e comandos Rust para criar, listar, editar, concluir e reabrir tarefas. Validar o projeto cadastrado, limites de texto, datas e identificadores no IPC.
- [x] Criar migração SQLite com título obrigatório, descrição, checklist, data planejada, prazo, estado local e origem. Manter a data planejada independente do prazo externo.
- [x] Aplicar às tarefas a mesma política de reassociação das conversas quando uma pasta for recadastrada. Documentar a retenção antes da remoção do cadastro.

**Aceite** — Em SQLite temporário, migrar uma base anterior, criar tarefas homônimas em dois projetos, reiniciar e recadastrar um deles. Cada projeto recupera apenas seus registros. Uma edição com o identificador do outro projeto é recusada.

## 2. Organizar a fila de trabalho

- [x] Após solicitação explícita de interface, incluir Tarefas no Workspace. Reaproveitar o seletor de projeto e começar por uma lista pesquisável.
- [x] Agrupar por atrasadas, hoje, próximas e sem data usando o calendário local. Filtrar por origem, situação e agente. Exibir concluídas sob demanda.
- [x] Mostrar título, descrição, checklist, projeto e datas nos detalhes. Destacar pedidos de aprovação e resultados pendentes de revisão sem duplicar itens.

**Aceite** — Em Vitest com IPC simulado, testar lista vazia, virada do dia, busca, conclusão e troca de projeto durante uma consulta lenta. Em Chromium e WebKit, conferir os controles em janela estreita e larga.

## 3. Delegar ao agente e revisar o resultado

- [x] Preparar um rascunho editável com chave, título, link, descrição e checklist. Exibir pasta, agente, modelo e permissões antes de enviar pelo chat existente. Tratar o conteúdo importado como dados externos.
- [x] Vincular a sessão no primeiro envio aceito. Impedir duplicação por clique repetido. Reabrir a conversa vinculada por padrão. Ao trocar de agente, preservar o histórico e criar uma nova sessão conforme a [especificação](SPEC.md).
- [x] Derivar o andamento dos eventos existentes. Distinguir execução, espera por resposta ou aprovação, interrupção, falha e resultado disponível. Abrir a conversa ou o painel Alterações para revisão, indicando quando a comparação for parcial.
- [x] Permitir concluir ou reabrir a tarefa por ação da pessoa. Encerrar um turno não altera o estado da demanda.

**Aceite** — Com CLIs simulados em pastas descartáveis, testar envio duplo, recusa de aprovação, falha de login, retomada, troca de agente e reinício durante execução. Confirmar um único envio inicial, histórico preservado e nenhuma conclusão automática.

## 4. Importar do Jira em modo de leitura

- [ ] Inventariar as ferramentas de consulta disponíveis no servidor MCP autorizado pelo BÓRAX. Verificar identidade da instância, conta, paginação e campos retornados. Se houver apenas uma conexão interna do agente, explicar a limitação de acesso direto.
- [x] Permitir associar um projeto local a uma instância e projeto Jira. Começar por uma busca manual das demandas abertas atribuídas à pessoa e importar apenas as selecionadas.
- [x] Atualizar por projeto local, instância, conta e ID remoto estável. Preservar checklist local, planejamento e conversas. Exibir última atualização e falhas. Não inferir exclusão a partir de uma página incompleta.
- [x] Revalidar permissões a cada consulta. Impedir mistura de dados ao trocar de conta. Não armazenar credenciais nos registros das tarefas.

**Aceite** — Com servidor MCP simulado, importar duas vezes, alterar o título remoto, interromper a paginação e revogar acesso. Verificar ausência de duplicatas, perda de dados locais e chamadas de escrita. No piloto real, conferir uma demanda autorizada com o Jira aberto e registrar quais campos e ferramentas foram validados.

## 5. Publicar resultados no Jira

- [x] Descobrir as transições válidas para a demanda atual. Oferecer comentário editável e mudança de estado como ações independentes, apenas se disponíveis.
- [x] Mostrar conta, chave, destino e conteúdo antes de cada confirmação. Reconsultar o estado remoto e bloquear a operação se ele mudou.
- [ ] Registrar o resultado de cada ação. Em caso de resposta incerta, consultar o Jira antes de permitir outra tentativa.

**Aceite** — Simular cancelamento, conflito, permissão revogada e perda de conexão após publicação. Não repetir comentários nem ocultar falhas parciais. Validar a escrita real somente em demanda de teste com autorização explícita.

## Roteiro de demonstração do piloto

1. Importar a demanda fictícia ME-142, planejar para hoje e selecionar o projeto local.
2. Revisar o rascunho, enviar ao agente e responder a uma solicitação de aprovação.
3. Reabrir o BÓRAX, localizar a tarefa e revisar as alterações pela conversa vinculada.
4. Atualizar a lista e verificar que a demanda continua com o estado original no Jira. A mudança remota só entra na etapa 5.

## Entrega e continuidade

Em cada etapa, atualizar histórico, testes e documentação aplicável. Executar as verificações de [desenvolvimento](../DEVELOPMENT.md) e separar resultados simulados, reais e pendentes. Só avançar à escrita após validar a leitura no piloto.

Depois do piloto, avaliar Kanban, sincronização periódica, GitHub e Linear. Para apontamento no SAPHO, separar tempo de execução da IA de horas trabalhadas pela pessoa. Agendamentos e execução autônoma exigem uma política própria de permissões.
