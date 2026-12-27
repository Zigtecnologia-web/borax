# 088 · Tema escuro baseado no werk

**Estado** — Implementada em 23/12/2026. Conferência na janela nativa pendente.

## Contexto

O pedido foi basear o tema escuro no do werk (n8n-io/werk, `themes/n8n-dark.css`), sem perder o lilás do BÓRAX, e deixar o contorno de foco menos forte.

## Decisão

- Os neutros vêm dos tons oklch do werk, convertidos para hex: fundo e navegação #262626 (canvas, 27%), superfícies #303030 (surface, 31%), superfícies elevadas #383838 (surface-card), borda #474747 (hairline, branco a 15%), texto #e5e5e5, secundário #bbbbbb e apagado #989898.
- O lilás continua o mesmo: primária #8874c8, hover #9a86da e destaque #b7a5ee. O fundo suave lilás passa a #423c55 para continuar visível sobre o novo cinza.
- Sucesso, aviso, perigo e informação mantêm as cores do BÓRAX. O werk usa um cinza azulado para aviso e um rosa para a cor primária, que não combinam com o lilás.
- O terminal usa #1f1f1f, neutro como o resto.
- O foco usa `--focus-ring`, o destaque a 45% de opacidade, no lugar do destaque cheio. O botão primário usa branco a 55%. O tema claro segue a mesma regra com o lilás dele.

## Consequências

Os textos medidos sobre #262626 ficam entre 5,1 e 12 para 1. Sobre #303030, o vermelho de perigo fica em 4,4 para 1, um pouco abaixo de 4,5. A primária #8874c8, usada como texto, fica abaixo de 4,5 em qualquer dos fundos. O tema claro e o Device Lab mantêm as cores próprias.
