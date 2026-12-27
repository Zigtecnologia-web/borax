# Subagentes no chat

O usuário precisa reconhecer quando o agente principal delegou trabalho, acompanhar cada execução e identificar falhas sem abrir a saída técnica. A visualização é informativa. O BÓRAX não cria agentes nem aprova ações.

## Etapa 1 · Identificar

Conferir o contrato local de Codex e a [referência do Claude](https://code.claude.com/docs/en/agent-sdk/typescript#sdktaskstartedmessage). O Codex fornece estados por thread e eventos de colaboração. O Claude distingue tarefas locais de agente e de shell e pode relacionar a tarefa à chamada de ferramenta.

Aceite com fixtures de dois subagentes, chamada recusada, tarefa de shell, duplicação e evento atrasado. Nunca inferir quantidade pelo pedido, pelo texto da resposta ou pelo número de comandos. Encerrar a espera do coordenador não encerra os filhos.

## Etapa 2 · Acompanhar

Mostrar o total e o estado no próprio turno. Bori trabalha durante a coordenação e dá prioridade às decisões do usuário. A lista recolhível mostra cada subagente na ordem de descoberta, a descrição curta quando disponível e o último estado conhecido. Expandir uma linha mostra os eventos disponíveis daquele subagente.

Aceite com dois ativos, um finalizado, falha individual, espera por autorização e término do turno sem resultado. Ao reabrir, manter os registros e nunca exibir atividade ao vivo em turnos encerrados. Preservar o texto principal, a voz, os detalhes técnicos e o histórico anterior.

## Etapa 3 · Verificar

Testar isolamento por conversa, restauração do histórico, teclado, largura estreita, dois temas, movimento reduzido e mascote oculto. Executar as suítes locais e prévias com IPC simulado. Identificar separadamente verificações de contratos e turnos enviados aos serviços.

## Resultado em 19/12/2026

Implementado conforme a [ADR 045](adr/045-subagentes.md). A prévia simulada mostra dois subagentes no chat em uma janela de 850 pixels. O primeiro terminou e o segundo está rodando testes.

![Prévia clara](preview/subagentes-light.png)
![Prévia escura](preview/subagentes-dark.png)

A leitura do contrato TypeScript foi feita com o Codex 0.146.0 local. O Claude Code local informou 2.1.345. Os turnos exercitados foram simulados. Falta validar com as contas oficiais quais eventos cada configuração envia durante tarefas delegadas.
