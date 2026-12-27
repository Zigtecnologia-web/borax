# 048 · Atualização de Arquivos durante o turno

## Decisão

O Rust envia `files-change` à janela principal com o identificador do projeto quando uma nova atividade termina e pode ter gravado arquivos. O resultado genérico de uma ferramenta do Claude também conta, pois pode corresponder a uma edição. O fim de cada turno gera o mesmo aviso para cobrir gravações sem resultado explícito, falhas e interrupções.

A janela agrupa avisos do projeto ativo por 350 ms. A árvore e a prévia consultam novamente os comandos existentes, mantendo os dados visíveis até a resposta. O custo depende das pastas expandidas, da busca ativa e da prévia. O fluxo dispensa monitoramento recursivo em repouso e independe do histórico da Central de Alterações. Gravações externas fora dos turnos continuam disponíveis pelo botão Atualizar.

## Aceite

- Exibir um arquivo criado em uma pasta expandida e atualizar a busca sem perder o filtro.
- Reler o arquivo aberto preservando a seleção e o modo Código-fonte.
- Agrupar eventos em sequência e ignorar avisos de outro projeto.
- Conferir resultados sintéticos de Claude e Codex sem interpretar o texto da conversa.
