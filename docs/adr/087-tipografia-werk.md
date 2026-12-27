# 087 · Tipografia no estilo do werk

**Estado** — Implementada em 23/12/2026. Conferência na janela nativa pendente.

## Contexto

O werk (n8n-io/werk) usa a Inter Variable, a mesma do BÓRAX, com ajustes de desenho no corpo do texto e a fonte monoespaçada do sistema. O pedido foi adotar essa tipografia no projeto inteiro sem mudar a logo.

## Decisão

- O corpo usa a Inter com `liga`, `cv11` (a de um andar) e `ss01` (dígitos abertos), suavização `antialiased` e `text-rendering: optimizeLegibility`, como no werk.
- `--mono` passa a ser `ui-monospace, "SF Mono", Menlo, Consolas, monospace`. A JetBrains Mono deixa de ser importada. O terminal reajusta o tamanho depois de `document.fonts.ready`.
- A palavra BÓRAX no cabeçalho da navegação volta aos valores padrão de `font-feature-settings`, suavização e renderização, e mantém o desenho anterior. O monograma é imagem e não muda.

## Consequências

Os textos, os números e o código mudam de aparência em todas as telas. A dependência `@fontsource-variable/jetbrains-mono` e a licença em `public/licenses` continuam no repositório, sem uso no pacote.
