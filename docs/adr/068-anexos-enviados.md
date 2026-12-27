# 068 · Anexos enviados no chat

Decisão de 21/12/2026. A mensagem completa continua chegando ao agente e a cópia com mascaramento continua no SQLite para o histórico e o reenvio. Na consulta do chat, o Rust separa os nomes dos anexos e o texto da pergunta. A fila recebe uma prévia curta com pergunta e nomes. Nenhuma dessas apresentações alimenta o envio.

A leitura reconhece os blocos de anexo já usados pelo BÓRAX no fim do prompt. Nomes em JSON são decodificados e marcadores incompletos permanecem como texto. Um exemplo digitado manualmente que reproduza exatamente um bloco válido no fim da mensagem também pode aparecer como cartão. Não há migração. Quando há apenas anexos, a instrução padrão fica fora da bolha. Imagens com miniatura continuam na galeria.

Aceite com pergunta e documento, arquivo sem pergunta, vários anexos, nome com aspas, imagem e documento juntos, histórico reaberto, fila e reenvio após falha. A prévia do rascunho permanece disponível até enviar.
