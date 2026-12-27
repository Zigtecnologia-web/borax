# 050 · Plano antes da execução (opcional)

Estado: **implementada em 19/12/2026**. Verificada com processos simulados, SQLite temporário e prévias em navegador. Falta o ensaio com as duas CLIs reais.

## Decisão

Uma conversa pode ser marcada para planejar antes de executar. A marcação é opcional, por conversa, e começa desligada. O botão **Planejar** fica ao lado das permissões. A escolha vale enquanto a janela está aberta e acompanha a conversa criada pela primeira mensagem. Ela não é gravada como preferência, para não ligar o planejamento em outras conversas.

Com a marcação, o pedido passa por dois turnos na mesma conversa:

1. **Turno de planejamento.** O envio usa o modo `plan`, que só vale para uma mensagem: `PermissionMode::validate` o recusa como preferência e como troca durante o turno, e `validate_message` o aceita no envio. O agente recebe o pedido precedido de uma instrução de planejamento. Comandos com `/` ou `$` seguem sem o prefixo para a CLI reconhecê-los. O histórico guarda o texto original da pessoa, e a coluna `turns.plan` (esquema 12) marca o turno.
   - **Claude Code:** roda com `--permission-mode plan`. Quando o Claude pede para sair do modo de planejamento (`ExitPlanMode`), o BÓRAX recusa automaticamente e guarda o plano num bloco `plan`. Assim a execução não começa no mesmo turno.
   - **Codex:** roda com sandbox `read-only` e `approvalPolicy` `never`. Comandos que precisariam gravar falham em vez de pedir autorização.
2. **Turno de execução.** O cartão **Plano proposto** mostra o plano num campo editável. **Aprovar e executar** envia a versão editada como nova mensagem na mesma conversa, com o modo de permissões escolhido para a conversa. As aprovações de cada ação continuam valendo.

O modo `plan` do Claude não é um sandbox: um comando de shell rodado durante o planejamento pode alterar arquivos. Por isso o cartão avisa quando a Central de Alterações registrou mudanças no turno de planejamento.

A instrução de planejamento vai no texto enviado à CLI, e não no prompt de sistema, porque o Claude Code pode regravar o `--append-system-prompt` e reenviá-lo ao retomar. Nesse caso, o turno de execução continuaria recebendo a ordem de só planejar.

## Aceite

- Conversas sem a marcação mantêm o comportamento atual, sem nenhuma etapa extra.
- Com a marcação, o envio usa o modo `plan`. Uma mensagem enfileirada sem a marcação segue o modo normal.
- O Claude recebe `--permission-mode plan`, o `ExitPlanMode` é recusado sem aprovação da pessoa e o plano fica num bloco `plan`. Fora do planejamento, o mesmo pedido continua sendo uma aprovação comum.
- O Codex recebe sandbox `read-only` e `approvalPolicy` `never`.
- O modo `plan` não pode virar preferência nem ser aplicado durante um turno.
- Editar o plano altera só a mensagem de execução, que vai com o modo de permissões da conversa.
- O cartão avisa quando o turno de planejamento alterou arquivos.
- Os testes `planning_turns_stay_read_only_and_hand_the_plan_to_borax`, `planning_prompt_wraps_requests_but_not_commands`, `planning_turns_are_marked_and_history_keeps_the_request`, `plan_upgrade_keeps_turns_as_ordinary_and_saves_a_schema_eleven_copy` e os três testes de Chat cobrem esses itens. As prévias `tests/composer.mjs`, `tests/identity.mjs` e `tests/changes.mjs` conferem a barra e o layout em Chromium e WebKit.

## Pendências

- Ensaio com as duas CLIs reais em pasta descartável. Confirmar que o Claude envia o `ExitPlanMode` com o campo `plan` pelo protocolo `stream-json` e encerra o turno após a recusa. Confirmar que o Codex devolve o plano em texto com a sandbox somente leitura. Confirmar que o turno de execução retoma a conversa com `--resume` no modo normal.
- Se o Claude não enviar o campo `plan`, o cartão usa o texto da resposta. Se ele não encerrar o turno após a recusa, a pessoa pode usar **Parar**.

## Limites

- Para pedidos pequenos, o planejamento acrescenta um turno sem ganho. Por isso começa desligado.
- O plano é o que o agente disse que faria. O app confere o resultado com a Central de Alterações, não com uma prova formal.
- Ferramentas MCP podem agir fora das regras de planejamento das CLIs.
- A marcação da conversa não sobrevive ao fechamento do app.
