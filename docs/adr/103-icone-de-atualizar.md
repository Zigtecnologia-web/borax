# 103 · Ícone de atualizar gira até concluir

**Estado**: implementada em 27/12/2026.

## Contexto

Os botões de atualizar não mostravam que algo estava acontecendo. Só a lista de agentes do MCP e o Atualizar capacidades giravam, cada um com a sua regra de CSS.

## Decisão

- Todo ícone de atualizar usa `RefreshIcon.tsx`, que gira enquanto `spinning` estiver ativo. Ao terminar, completa a volta em andamento, então uma atualização instantânea ainda mostra uma volta inteira.
- A animação fica em `styles.css` (classe `refreshSpin`). Com movimento reduzido, o ícone não gira e fica esmaecido durante a atualização.
- Cada tela liga o giro com o estado que já tinha: verificação dos agentes, sincronização do Jira em Tarefas, Docker, MCP, servidores e recarga do Device Lab, e nova verificação de versão.
- No Explorer e no Git, o Atualizar só remontava as telas. O workspace ganha `refreshing`, ligado no clique e desligado por `settle()` quando a árvore, a lista de alterações ou a diferença terminam de carregar, com limite de 8 segundos.
- No Device Lab, Reiniciar gira só no servidor que está reiniciando.
- O ícone de girar a tela do Device Lab e o Tentar novamente da voz não são de atualizar e ficam como estão.

## Consequências

Um novo botão de atualizar deve usar `RefreshIcon` e passar o estado da sua operação.
