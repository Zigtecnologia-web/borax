# 057 · Visibilidade de arquivos com prefixo `._`

O explorador aplica o filtro de prefixo `._` somente a arquivos regulares, tanto na árvore quanto na pesquisa recursiva. **Mostrar itens ignorados** revela esses arquivos, inclusive quando um projeto usa o prefixo para outra finalidade.

O teste em files.rs verifica que `.env`, `.env.local`, `.gitignore`, `.htaccess` e diretórios com prefixo `._` permanecem visíveis. A regra altera apenas a listagem. As exclusões anteriores, como `.DS_Store` e `.git`, continuam valendo.
