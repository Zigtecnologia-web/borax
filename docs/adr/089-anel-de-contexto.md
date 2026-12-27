# 089 · Anel de contexto e balão das mensagens

**Estado** — Implementada em 23/12/2026. Conferência na janela nativa pendente.

## Contexto

O medidor de contexto ocupava uma faixa acima do campo de mensagem, com relógio, barra de progresso e orientação. O pedido foi mostrar o uso como um anel ao lado do botão de enviar e abrir os detalhes ao clicar. As mensagens enviadas também passam a usar um balão cinza arredondado.

## Decisão

- O anel (`.meterRing`) fica na barra do campo, entre Parar e Enviar. O arco mostra a porcentagem usada, na cor do nível: lilás até 75%, amarelo até 90% e vermelho acima disso. Durante a resposta, o trilho pulsa (sem animação com movimento reduzido). O tooltip mostra a porcentagem e a orientação.
- O clique abre um painel em posição fixa na janela, acima do anel: porcentagem e tokens livres no topo, orientação à direita, linhas de Usado, Livre, Limite do modelo e Tempo, as explicações e as ações Compactar e Nova conversa. Escape, clique fora e redimensionar a janela fecham o painel.
- O Claude Code e o Codex informam só o total usado e o limite do modelo. A divisão por tipo (instruções do sistema, skills, ferramentas, MCP) não aparece porque os CLIs não a enviam, e o BÓRAX não inventa números.
- As mensagens enviadas usam `--chat-bubble` (#444444 no tema escuro, com texto branco), raio de 20px e corpo de 14px. O tema claro mantém o lilás suave.

## Consequências

O relógio e a orientação saem da vista permanente: ficam no tooltip e no painel. O teste de navegador (tests/composer.mjs) confere o anel ao lado de Enviar e o painel.
