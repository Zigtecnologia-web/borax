# 009 · Seleção múltipla de anexos

Aceita em 17/12/2026. Complementa a ADR 007.

O comando `choose_attachments` recebe o projeto e devolve uma lista na ordem fornecida pelo seletor nativo. Cancelar devolve uma lista vazia. O Rust lê em sequência apenas os arquivos escolhidos e interrompe a seleção se um item falhar ou o lote exceder os limites de texto ou imagens. O erro identifica o arquivo inválido pelo nome. A mensagem completa continua sujeita à validação no envio.

A interface preserva o rascunho, acrescenta os novos itens e avisa quando ignora um nome repetido na mesma origem. O primeiro item prevalece. A remoção é individual e o envio permanece explícito. Nenhuma permissão de diretório foi acrescentada.
