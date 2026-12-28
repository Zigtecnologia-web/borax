# 107 · Notificações nativas do sistema

**Estado**: implementada em 27/12/2026.

## Contexto

Com o BÓRAX em segundo plano, o pedido de aprovação, a pergunta do agente, o fim de uma resposta e uma falha só apareciam na janela. A voz ([ADR 037](037-voz.md)) já anunciava esses eventos, mas é opcional e exige estar perto do computador. Um turno parado à espera de aprovação passava despercebido.

## Decisão

- O Rust usa o plugin oficial `tauri-plugin-notification`: Central de Notificações no macOS, toasts no Windows e freedesktop/libnotify no Linux. O envio fica em `src-tauri/src/notifications.rs`. O frontend não recebe a permissão `notification:*`, e a capability continua igual.
- Eventos: pedido de aprovação, pergunta estruturada, resposta concluída e falha. Interromper o turno não gera aviso. Cada pedido avisa uma vez, pela mesma chave que a voz usa para não repetir o anúncio.
- O aviso só sai com a janela principal fora de foco. Com ela em foco, a própria tela já mostra o evento.
- O texto traz só o tipo do evento, o agente e o nome da conversa: no máximo 60 caracteres, sem quebras nem caracteres de controle. Nunca inclui comandos, respostas nem caminhos, porque o banner aparece também na tela bloqueada.
- Os turnos à espera de aprovação ou resposta formam o selo do ícone (`set_badge_count`). O selo aparece no Dock do macOS e em alguns ambientes Linux. O Windows não tem selo, e o erro é ignorado. Um pedido também chama `request_user_attention`: o Dock pula uma vez e a barra de tarefas pisca. Isso serve de aviso quando a notificação não pode ser mostrada.
- O plugin não informa o clique no desktop. Por isso o Rust guarda a última conversa avisada. Quando a janela volta ao foco, ele emite `notification-open` com projeto, conversa e agente. O frontend troca de projeto se preciso e abre a conversa em uma aba ([ADR 098](098-abas-de-conversa.md)). Um pedido respondido antes da volta deixa de abrir a conversa. O retorno vale uma vez.
- Em **Configurações → Notificações** há um interruptor para cada tipo: aprovações e perguntas, respostas concluídas e falhas. Todos vêm ligados. A preferência `notifications` só é gravada quando difere do padrão e recusa campos desconhecidos no IPC.

## Consequências

- No macOS, o banner obedece aos Ajustes do Sistema › Notificações. No Windows, o app precisa estar instalado (atalho e AppUserModelID). Em `tauri dev`, o aviso pode aparecer com outro nome ou não aparecer. No Linux, sem servidor de notificação, só o ícone chama atenção.
- Qualquer volta ao app logo após um aviso abre a conversa avisada, mesmo que a pessoa tenha voltado pelo Dock em vez de clicar na notificação. O editor com alterações não salvas continua protegido pelo `leave`.
- Verificação: os testes Rust cobrem a decisão (repetição, foco, preferências, selo e retorno) sem acessar o sistema. Vitest simula o evento `notification-open` e as preferências. A exibição real do banner é conferida manualmente em cada sistema (veja DEVELOPMENT.md).
