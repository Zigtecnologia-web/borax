# 091 · Páginas na resposta com show_page

**Estado**: implementada em 23/12/2026. Falta conferir na janela nativa, com um turno real do Claude Code e do Codex.

## Contexto

A [ADR 090](090-diagramas-mermaid.md) cobre diagramas simples em blocos Mermaid. O werk (n8n-io/werk) vai além com `show_page`: o agente escreve uma página sobre um kit de componentes, o app desenha a página fora da vista, verifica o que uma pessoa veria e só então mostra. O BÓRAX não controla o loop do agente, mas já entrega ferramentas aos CLIs pelo servidor MCP `borax_session` de cada turno ([ADR 017](017-mcp-agentes.md)).

## Decisão

- **Ferramenta.** O Broker de `mcp/runtime.rs` oferece `show_page` (`pages.rs`) além das ferramentas de servidores conectados. O canal de cada turno passa a subir mesmo sem conexões MCP. Se a configuração do usuário já tiver um servidor `borax_session`, um turno sem conexões segue sem páginas, sem erro. No Claude Code, a ferramenta vai em `--allowedTools`: mostrar uma página isolada não lê nem altera nada, então não pede aprovação. As instruções de uso vão nas `instructions` do servidor e na descrição da ferramenta, com o modo de uso do kit.
- **Entrada.** O Rust valida `title` (1 a 100 caracteres), `group` (até 100) e `html` (até 200 KB) e recusa campos desconhecidos. A página fica em `turn_pages` (migração 016), primeiro com `shown=0`.
- **Isolamento.** As páginas são servidas pelo esquema `borax-page://localhost/<id>`, num iframe `sandbox="allow-scripts"` sem `allow-same-origin`. O CSP da página (cabeçalho e meta, antes de qualquer conteúdo) só executa o script do kit, por nonce, e bloqueia rede, frames, formulários e imagens externas. Scripts do agente não rodam: ele descreve diagramas, sequências e gráficos em blocos `<script type="application/json" data-kit>`, que o kit desenha. O CSP da janela ganha `frame-src borax-page:`.
- **Kit.** `src/pagekit` é compilado à parte, num único `dist/pagekit.js` (Mermaid 13, layout ELK, gráficos próprios em SVG, Inter embutida), servido em `/kit.js`. Ele recebe da janela as variáveis do tema, informa a altura e transforma cliques em `data-open` (abrir arquivo, validado como caminho relativo) e `data-ask` (preencher o rascunho) em mensagens. A janela aceita só mensagens do próprio iframe.
- **Verificação.** O Rust emite `page-check`; `PageChecker` desenha a página fora da vista, na largura da coluna do chat, e devolve o relatório do kit por `page_report`, aceito só da janela principal e com tamanho limitado. O kit aponta erros de bloco, diagramas com mais de 14 caixas ou encolhidos abaixo de 80%, texto cortado, contraste abaixo de 3:1, página mais larga que a coluna e página vazia. O Rust soma cores fixas no HTML e scripts que não vão rodar. A regra é a do werk: erro de desenho sempre recusa; problemas menores recusam uma vez por `group`, e na segunda chamada a página aparece como está. Sem resposta em 12 s, a página aparece e o agente fica sabendo que ela não foi verificada.
- **Exibição.** `get_turns` inclui as páginas mostradas de cada turno; uma versão nova do mesmo `group` substitui a anterior no turno. `PageFrame` mostra a página na resposta com um botão para ampliar.

## Alternativas

- Executar o HTML do agente com scripts próprios, como no werk. Recusado: mesmo isolada, a página teria código arbitrário dentro do app. Os blocos JSON cobrem os usos do kit.
- Janela invisível do Tauri para a verificação. Recusada: a página teria acesso ao IPC do app. O iframe isolado na própria janela não tem.

## Consequências

Cada turno abre o canal MCP do BÓRAX, um processo leve a mais. O kit tem cerca de 4 MB, carregado só dentro das páginas. Páginas mais ricas que os blocos do kit precisam de HTML e CSS estáticos. Durante o desenvolvimento com Vite, o kit vem de `dist/pagekit.js` (rode `npm run build` antes). O teste `tests/page-kit.mjs` usa um servidor local no lugar do esquema `borax-page://`, com o mesmo modelo de documento e o mesmo CSP; a ida e volta pelo MCP e pela janela nativa não tem teste automático.
