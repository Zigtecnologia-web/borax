# 002 · Diretórios locais na Fase 2

O seletor nativo rfd roda no Rust. Para criar um projeto a interface fornece apenas um nome simples e o usuário escolhe a pasta pai. Criar uma única pasta com create_dir evita mesclar ou substituir conteúdo. Para cadastrar uma pasta existente o usuário seleciona a própria raiz. Cancelar não altera o catálogo.

A tabela projects usa caminho canônico único, id estável, datas e favorito. Remover afeta apenas o catálogo. O explorador recebe id e caminho relativo, verifica a raiz e recusa links simbólicos. cap-std limita a leitura ao diretório aberto. Consultar nomes sob demanda e limitar busca e prévia evita carregar uma árvore inteira na WebView. A abertura externa fica na camada de plataforma e exige ação explícita. A detecção de Git inspeciona metadados locais sem executar comandos no repositório. Status e diff ficam na Fase 7.

Aceite em etapas
1. Migrar o banco v1 sem perder aparência, criar, abrir novamente, favoritar e desvincular sem apagar.
2. Validar caminhos, busca, binários, pastas ignoradas e repositórios aninhados em diretórios temporários.
3. Ligar ações e painel à navegação, testar cancelamento, troca de projeto e prévia. Gerar o pacote macOS.

## Identificação da raiz na aba Git

A aba distingue a raiz do projeto dos repositórios detectados em subpastas. O aviso sobre a ausência de Git na raiz depende do resultado da detecção local. Uma seleção manual não muda a classificação do projeto. A consulta em andamento e as falhas de leitura têm mensagens próprias. O aceite cobre raiz sem Git, raiz com Git, subpasta com Git e erro de consulta.

Na ausência de Git na raiz, uma linha segue a hierarquia visual de Atividade com ícone, nome do projeto e estado. Ela substitui o título repetido. As ações de pasta e atualização aparecem ao passar o mouse ou receber foco do teclado e ficam visíveis em dispositivos sem suporte a hover.
