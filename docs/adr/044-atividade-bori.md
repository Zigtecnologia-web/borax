# 044 · Atividade e duração por turno

O Rust traduz eventos dos agentes em metadados opcionais nos blocos existentes. O texto original continua disponível. Cada ação é correlacionada pelo identificador dentro do turno. Pedidos de intervenção e estados finais prevalecem sobre a atividade. Apenas deltas de texto em curso sinalizam resposta. Um comando ambíguo recebe uma descrição genérica.

O histórico usa o início da linha de turns, criado ao sair da fila. A migração 010 registra o fim em segundos Unix. O tempo inclui espera por decisões. Sem fim conhecido, inclusive após encerramento inesperado, o histórico omite a duração. A abertura desktop preserva uma cópia da base 9 antes de migrar.

O chat usa as poses existentes da ADR 033. O relógio fica fora da região de anúncios. A lista agrupa eventos sem duplicar saídas e mantém a ordem das respostas. O estado informado pelo agente indica atividade recente, sem garantia de que uma operação solicitada será autorizada ou terá sucesso.
