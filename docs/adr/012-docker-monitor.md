# 012 · Monitoramento local do Docker

Decisão aceita em 17/12/2026 para a primeira fase.

O BÓRAX consulta a CLI oficial em Rust. O acesso direto à API por socket é viável, mas exigiria resolver contextos, negociar versões e tratar HTTP no socket. A CLI já instalada faz esse trabalho. O custo é iniciar processos por amostra e receber métricas arredondadas.

O comando IPC docker_snapshot não recebe argumentos. A cada ciclo, context inspect identifica o contexto e o endpoint. Somente sockets Unix locais são aceitos. O backend fixa esse endpoint nas consultas do ciclo para impedir mistura de resultados ao trocar de contexto. O socket não chega à interface. O aplicativo não inicia serviços.

A listagem usa ps -a com formato explícito. A inspeção recebe lotes de até 256 IDs hexadecimais completos, validados no Rust. Apenas três labels Compose são consultadas. Os formatos excluem ambiente, comandos dos containers e demais labels. O processo não recebe entrada e o stderr é descartado. Cada saída tem limite de 4 MiB e o ciclo tem prazo de 10 segundos.

Uma única chamada stats --no-stream atende aos containers em execução. Falha de métricas mantém a lista disponível com aviso. Se a consulta principal falhar, a interface distingue a indisponibilidade dos resultados vazios e identifica dados anteriores. O frontend agenda a próxima consulta sem sobreposição e suspende o agendamento ao ocultar ou desmontar a página. Uma consulta iniciada pode terminar dentro do prazo. Não há armazenamento de amostras.

O tempo ativo usa StartedAt e o instante da consulta. Para execuções encerradas usa FinishedAt. Datas ausentes ou inconsistentes aparecem como traço. O contador de falhas inclui saídas com código diferente de zero, estado dead, reinício e saúde unhealthy. Pode coincidir com os demais contadores.
