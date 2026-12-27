# 007 · Anexos escolhidos no macOS

O clipe é uma seleção explícita de arquivo. O diálogo nativo entrega o caminho ao Rust. O frontend recebe somente o conteúdo, o nome relativo ou o nome externo e a indicação da origem. Não há comando IPC para abrir um caminho externo arbitrário. O explorador e a seleção de diretórios continuam restritos ao projeto. O leitor recusa links simbólicos diretos, arquivos especiais e itens internos do Git. Confere o identificador do arquivo depois de abrir e limita a leitura.

PDFKit extrai texto localmente. Imagens são identificadas pelo conteúdo, exibidas na prévia e validadas novamente no envio. O adaptador do Claude recebe blocos de imagem em base64 e o Codex recebe itens de imagem com URL de dados. A transcrição do Dev Studio armazena os nomes das imagens. O texto anexado integra a mensagem. A escolha não dispara um envio.
