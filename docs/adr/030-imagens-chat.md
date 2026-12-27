# 030 · Imagens nas conversas

A visualização amplia a ADR 007. Aceite em três etapas.

1. Exibir miniaturas no rascunho e na fila. Permitir abrir, ampliar e fechar sem enviar ou remover o anexo.
2. Gravar os bytes da imagem enviada na mesma transação do turno. Manter a ordem dos anexos e permitir a leitura após reabrir a conversa sem depender do original.
3. Isolar a leitura por projeto, conversa e mensagem. Carregar os bytes separadamente do histórico, sob demanda, sem repetir as imagens durante a resposta do agente.

O esquema 9 cria turn_images. O banco local contém as imagens sem criptografia adicional e recebe backup antes da migração. A fila guarda as imagens em memória até iniciar o turno. O contrato get_chat_image só aceita referências internas. Nenhum marcador de texto concede acesso a um arquivo. As mensagens anteriores à migração conservam o texto original.
