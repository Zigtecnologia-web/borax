# 055 · Fechamento da prévia de arquivo

Decisão aceita em 20/12/2026.

A barra da prévia oferece apenas **Fechar arquivo**. A ação limpa o caminho selecionado sem acionar a navegação que reabre o painel de contexto. O projeto permanece ativo.

O teste em tests/preview.mjs verifica a ação única, o fechamento da prévia e a abertura de outro arquivo no mesmo projeto com IPC simulado.
