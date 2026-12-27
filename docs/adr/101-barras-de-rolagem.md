# 101 · Barras de rolagem finas no tom do tema

**Estado**: implementada em 27/12/2026.

## Contexto

As barras de rolagem usavam o padrão do sistema, largas e cinzas, e destoavam dos temas claro e escuro.

## Decisão

- Uma regra global em `styles.css` deixa todas as barras finas (8 px com 2 px de folga, polegar de 4 px) e arredondadas, com trilho transparente.
- O polegar usa a cor primária do tema com 32% de opacidade e sobe para 60% ao passar o mouse. As variáveis `--scrollbar-thumb` e `--scrollbar-thumb-hover` ficam em `:root`, `.studio` e `.opening`, para recalcular a cor quando o tema muda.
- O WebKit do Tauri usa `::-webkit-scrollbar`. Motores sem esse seletor recebem `scrollbar-width: thin` e `scrollbar-color`.
- Sai o `scrollbar-width: thin` avulso da barra de equipes do Jira, que impediria o estilo global no WebKit. A barra oculta do Device Lab continua oculta.

## Consequências

Nenhuma tela precisa estilizar a própria barra de rolagem.
