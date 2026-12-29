# 108 · Visualizador de código com números de linha e busca

**Estado**: implementada em 28/12/2026.

## Contexto

A prévia de um arquivo de código não numerava as linhas por padrão e não tinha busca. Só o modo **Editar** mostrava números e busca, e ainda oferecia substituir, o que não serve para quem só quer ler.

## Decisão

- **Código abre no mesmo editor, só leitura.** Arquivos que não são Markdown abrem na prévia com o CodeMirror da edição em modo somente leitura (`readOnly`, `aria-readonly`). Assim têm números de linha, realce e tipografia iguais aos da edição, e a rolagem é virtualizada em arquivos grandes. Markdown mantém os modos Leitura e Código-fonte.
- **Busca sem substituir.** O botão **Buscar** e o ⌘F abrem o painel de busca do CodeMirror. Em modo somente leitura, o painel não mostra os campos de substituição. A edição continua com buscar e substituir.
- `@codemirror/search` passa a ser dependência direta, na versão que já vinha com o `codemirror`, para abrir o painel pelo botão.

## Consequências

- A prévia de código deixa de ter a barra própria (copiar, numerar e quebrar linhas). Copiar continua pelo teclado. Linhas longas rolam na horizontal, como na edição. Blocos de código no chat e no Markdown não mudam.
- O cursor aparece no visualizador, porque o conteúdo precisa de foco para o ⌘F funcionar. O texto não pode ser alterado.
- Verificação: `Explorer.test.tsx` cobre somente leitura, números e busca sem substituir. `tests/preview.mjs` mede cores, tipografia e transbordo do visualizador e a rolagem até a linha 4.001, no Chromium e no WebKit.
