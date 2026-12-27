# 080 — Quem reportou e quem recebeu a demanda

O modo compacto do MCP pode omitir quem reportou. O BÓRAX solicita a visão completa quando disponível e inclui reporter e assignee nas consultas de lista e detalhe.

Quando faltam fotos, getPeopleInfo consulta até dez contas distintas por vez. O vínculo usa o identificador da conta. O BÓRAX grava na tarefa apenas os nomes e endereços de imagem validados desses perfis. Além do serviço de avatares da Atlassian, a regra da ADR 079 passa a aceitar o caminho de avatar do Gravatar com hash hexadecimal e opção de erro 404, sem redirecionamento.

## Critérios de aceite

- Exibir “Reportado por” e “Atribuído a” com nome e foto ou iniciais independentes.
- Manter os nomes quando a consulta de perfil falhar e impedir a troca de fotos se a resposta vier em outra ordem.
- Distinguir os registros antigos sem sincronização da falta de atribuição.

A visão completa também traz descrições extensas. A validação aceita até 256 KiB por descrição do Jira e mantém 64 KiB para tarefas locais. O teste cobre 83.549 bytes e a rejeição acima do limite.
