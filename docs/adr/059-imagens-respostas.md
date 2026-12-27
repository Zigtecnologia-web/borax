# 059 · Galeria de imagens nas respostas

Decisão de 21/12/2026. O chat tratava imagens enviadas pela pessoa como anexos e reduzia imagens Markdown a uma legenda. O evento de geração do Codex podia terminar sem texto.

Os adaptadores Rust extraem o resultado de geração do Codex e blocos de imagem do Claude e de ferramentas. O coletor comum também resolve referências locais da resposta na pasta da sessão, com a validação do explorador. O Codex pode informar um arquivo em generated_images da própria thread pelo evento de geração. O aplicativo não varre a pasta, não baixa URLs e não aceita caminhos pelo comando de leitura de imagens.

A migração 013 guarda cópias em reply_images na transação de encerramento do turno. O histórico informa a quantidade e get_chat_image valida projeto, sessão, origem, turno e posição. A galeria usa o visualizador de anexos. A imagem ocupa espaço no SQLite local sem criptografia adicional. Uma referência pode apontar para um arquivo preexistente e não comprova autoria.

## Aceite

- Mostrar uma saída mesmo sem texto, separar anexos e respostas e eliminar duplicatas por conteúdo.
- Ampliar pelo teclado ou clique e fechar com Esc. Mostrar duas imagens sem transbordar a área do chat.
- Preservar a imagem após excluir o arquivo e reabrir o banco. Recusar outra sessão, outro projeto e links simbólicos.
- Limitar cada imagem a 5 MiB, cada galeria a 8 imagens e 20 MiB e cada turno a 32 tentativas de leitura local. Aceitar PNG, JPEG, GIF e WebP. Informar quando um evento de imagem ou imagem Markdown não gerar nenhuma prévia.
- Preservar o histórico antigo sem tentar reconstruir imagens a partir de arquivos que podem ter mudado.

[Prévia da galeria no WebKit](../preview/galeria-resposta.png) com IPC simulado e arte de referência do projeto.
