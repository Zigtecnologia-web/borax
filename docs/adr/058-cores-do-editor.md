# 058 · Cores da prévia e do editor

Decisão aceita em 21/12/2026.

A prévia e o editor usam a mesma instância do Lowlight, os mesmos nomes de linguagens e as classes de sintaxe do BÓRAX. As variáveis de tema definem o fundo, a fonte e as cores nos dois modos. O CodeMirror mantém os recursos de edição das gramáticas, como indentação e dobramento.

O editor aplica marcas aos blocos visíveis e reposiciona as marcas existentes durante a digitação. Após uma pausa de 80 ms, recalcula o realce sem substituir o texto. Arquivos sem linguagem reconhecida pela prévia aparecem em texto simples nos dois modos.

O teste de aceitação em tests/preview.mjs compara as cores computadas, a tipografia e o fundo em PHP e JavaScript nos temas claro e escuro. Também verifica o realce de um comentário inserido no editor e a ação de desfazer.
