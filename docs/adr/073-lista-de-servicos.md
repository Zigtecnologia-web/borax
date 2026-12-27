# 073 · Lista de serviços

Aceita em 21/12/2026. Revisa as decisões [069](069-prioridade-mcp.md), [071](071-conexoes-dos-agentes.md) e [072](072-conexoes-enxutas.md).

## Decisão

A tela Conexões vira uma lista única de serviços com busca e os filtros Todos, Conectados e Pendentes. Cada linha mostra logo, nome, origem, um estado e no máximo uma ação. Os agentes que recebem o serviço aparecem sob o estado. Os conectores nunca autorizados ficam em Disponíveis para conectar, recolhidos, e aparecem na busca. A chave do projeto sai da linha e vai para os detalhes como Usar neste projeto.

Quando o serviço existe no BÓRAX e no agente, os detalhes mostram Usar no chat com duas opções. Um só, o padrão, usa o servidor do BÓRAX quando ele está conectado no projeto e a origem do agente quando não está. Os dois grava a exceção de outra conta para todas as origens equivalentes, com as mesmas regras da decisão 069. O botão É outra conta deixa de existir. O controle por origem continua em Avançado.

O Rust só suspende uma origem do agente enquanto o servidor equivalente do BÓRAX está conectado no projeto. A verificação acontece a cada mensagem do chat e a cada leitura das conexões dos agentes.

## Limites

Um servidor conectado durante a resposta só suspende a origem do agente a partir da próxima mensagem. Nesse intervalo, as ferramentas podem aparecer duplicadas.

## Aceite

- Buscar por nome ou origem e filtrar por estado.
- Uma linha por serviço, com a origem do agente unida ao servidor do BÓRAX equivalente.
- Sem o BÓRAX conectado, a linha indica a origem em uso e o chat a recebe.
- Usar no chat grava a exceção para todas as origens equivalentes somente após o clique.
