# 060 · Baixar imagens do chat

Decisão de 21/12/2026. O botão de download fica ao lado da ampliação nas respostas e na barra do visualizador para todas as origens. O botão Ajustar repetia o estado inicial. A tecla 0 e o clique duplo mantêm o retorno à imagem inteira.

A janela principal envia ao Rust a imagem já carregada. O comando save_chat_image valida o limite de 5 MiB, a assinatura do formato e o MIME. Somente o seletor nativo fornece o destino. O Rust confere a extensão, grava em arquivo temporário na mesma pasta e substitui o destino ao concluir a escrita.

## Aceite

- Baixar sem abrir a imagem ou depois de mudar o zoom. Preservar o formato e todos os bytes originais.
- Cancelar sem gravar nem mostrar erro. Permitir repetir a operação depois de uma falha.
- Voltar ao enquadramento inicial pela tecla 0 ou pelo clique duplo após ampliar.
