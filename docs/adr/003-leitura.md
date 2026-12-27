# 003 · Prévia de documentos e código

A prévia deve distinguir leitura de Markdown e código-fonte. React Markdown e remark-gfm geram elementos React com o HTML de entrada desativado. A interface preserva o acesso ao fonte original, exibe destinos de links por inspeção e evita navegação da WebView ou requisições de imagens externas.

Lowlight usa as gramáticas comuns de highlight.js, incluindo PHP e JavaScript. Os tokens são convertidos em elementos React, sem inserir HTML de arquivos. As cores têm alternativas para WebKit sem light-dark. Arquivos grandes são divididos em blocos, preferindo limites de linha. O realce pode perder o contexto de um comentário ou string entre blocos. A prévia mantém o texto e quebra linhas visualmente sem modificar o disco.
