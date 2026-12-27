# 006 · Tempo e contexto de conversa

O tempo usa o instante UTC de criação da sessão, criado no primeiro envio. Inclui pausas e períodos com a janela fechada. O relógio atualiza apenas o próprio componente.

A ocupação é uma estimativa da última resposta concluída. No Claude, somamos entrada, criação e leitura de cache e saída da última mensagem do agente principal. O limite vem de modelUsage do modelo correspondente. No Codex, usamos last.totalTokens e modelContextWindow da notificação de uso da conversa. As somas acumuladas de custo não medem a janela atual. A ausência de uma leitura válida deixa o indicador sem percentual.

Os limiares locais de 75% e 90% oferecem uma margem para o próximo pedido. O tempo não influencia a recomendação. A ação manual usa /compact no Claude e thread/compact/start no Codex. Exigimos confirmação do evento de compactação. O banco preserva a transcrição e o texto do rascunho permanece na interface. Ações automáticas dos próprios CLIs seguem as respectivas configurações.

## Atualização durante a resposta · 1.2.2

O Claude fornece amostras em message_start e message_delta. O Codex envia thread/tokenUsage/updated. A cada amostra, substituímos a estimativa anterior e zeramos os bytes pendentes. Entre amostras usamos aproximadamente um token para quatro bytes UTF-8 da mensagem e dos trechos recebidos. A estimativa pode omitir imagens, dados de ferramentas e instruções internas. A janela anterior serve de referência somente quando o modelo coincide. Antes de conhecer o limite mostramos somente tokens.

A tabela SQLite temporária live_usage isola o valor por turno durante a execução e a espera de autorização. A transação final descarta o valor temporário. Uma execução cancelada ou com erro mantém a última medição concluída. O mesmo canal de atualizações do texto transporta a leitura para a interface.
