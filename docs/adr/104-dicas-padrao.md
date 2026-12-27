# 104 · Dica padrão em todos os controles

**Estado**: implementada em 27/12/2026.

## Contexto

A interface tinha três tipos de dica: o `title` nativo do navegador (lento, com outro visual e nem sempre exibido no WebKit), a dica estilizada só dos seletores do chat e uma dica própria nos botões do Device Lab. Botões só com ícone, como **Pasta da conversa**, às vezes ficavam sem dica visível.

## Decisão

- `Tooltips.tsx` é a única camada de dicas, montada uma vez em cada janela (`main.tsx`).
- O texto da dica vem, nessa ordem, de `data-tip`, de `title` ou do `aria-label` de um botão, link, aba ou seletor sem texto visível. Assim todo botão só com ícone tem dica, sem código por tela.
- No primeiro passar do mouse, o `title` vira `data-tip`, para o balão nativo não aparecer junto. Se o controle não tiver nome acessível, o texto também vira `aria-label`.
- Botões com texto visível não repetem o próprio nome. Para dar mais detalhes a eles, use `data-tip`.
- A dica aparece acima do controle, ou abaixo quando não cabe, sem passar da borda da janela. Some ao sair, ao clicar, com Esc, ao rolar e quando o controle abre uma lista (`aria-expanded`).
- O visual fica em `styles.css` (`.appTip`) e usa as cores do tema. Com movimento reduzido, aparece sem animação.
- Saem `HoverTip.tsx`, a dica própria de `LabButton.tsx` e os estilos `.hoverTip` e `.labTooltip`.

## Consequências

Um controle novo só precisa de um nome: `aria-label` nos botões de ícone ou `data-tip` para um texto diferente do nome.
