# 106 · Menu recolhido em ícones

**Estado**: implementada em 27/12/2026.

## Contexto

Ao ocultar a navegação, a barra lateral sumia por inteiro e a troca de página passava para o seletor **Página** do cabeçalho. Era preciso abrir uma lista para mudar de tela, e os ícones do menu deixavam de ajudar a reconhecer as páginas.

## Decisão

- Com `left.visible` falso, `App.tsx` mostra uma faixa de 56 px (`.sidebar.rail`) com a marca, o ícone de cada página na ordem do menu, os grupos separados por uma linha e **Configurações** no rodapé.
- Cada ícone é um botão com `aria-label` igual ao nome da página. A camada de dicas ([ADR 104](104-dicas-padrao.md)) mostra esse nome ao passar o mouse ou focar pelo teclado.
- `data-tip-side="right"` num ancestral faz a dica aparecer à direita do controle, centralizada na altura. A faixa usa isso para a dica não cobrir o ícone de cima. Se não couber à direita, volta à posição padrão.
- O ponto de estado dos agentes continua no ícone **Agentes**. Os favoritos de projeto e o recolhimento dos grupos ficam só no menu aberto.
- Saem o seletor **Página** e a marca pequena do cabeçalho, que repetiam a faixa.
- A preferência salva continua sendo `left.visible`; nada muda no formato gravado.

## Consequências

A faixa ocupa 56 px também com o menu recolhido. Uma página nova entra na faixa ao ser incluída em `pages` e `groups`.
