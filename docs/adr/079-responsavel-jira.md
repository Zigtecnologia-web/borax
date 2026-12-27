# 079 — Responsável e foto do Jira

Cada demanda mostra seu próprio responsável. A lista e os detalhes usam o mesmo componente. Uma tarefa antiga aguarda sincronização até receber o campo de responsável. Uma atribuição vazia exibe “Sem responsável”.

O Rust aceita apenas imagens públicas HTTPS do serviço de avatares da Atlassian, sem credenciais, parâmetros ou redirecionamentos. O limite é 256 KiB. A política de conteúdo da janela permanece restrita. O SQLite guarda o endereço validado e a interface mantém imagens apenas em memória.

## Critérios de aceite

- Mostrar o nome mesmo quando o Jira não enviar uma foto.
- Usar as iniciais se a imagem falhar e um ícone quando não houver nome.
- Manter a atribuição da subtarefa independente da história.
