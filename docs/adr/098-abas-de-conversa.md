# 098 · Abas de conversa

**Estado**: implementada em 27/12/2026. Os testes usam IPC simulado. Ainda falta conferir na janela nativa com dois agentes reais trabalhando ao mesmo tempo.

## Contexto

O backend já executa sessões em paralelo: cada sessão tem o próprio turno, a própria fila e as próprias aprovações ([ADR 027](027-fila-chat.md)). A tela, porém, mostrava uma conversa por vez. Para acompanhar outra conversa, era preciso trocá-la no seletor e perder de vista a anterior, junto com o rascunho dela. Um pedido de aprovação numa conversa fora da tela só aparecia como aviso dentro da conversa visível.

## Decisão

- **Barra de abas em Conversas.** `ChatTabs.tsx` monta um `Chat` por aba e esconde as inativas com `hidden`. Assim o rascunho, os anexos, a rolagem e o progresso continuam no lugar ao trocar de aba. As setas ←/→ trocam de aba quando o foco está numa delas.
- **Cada aba mostra a conversa e o estado dela**, lidos por `list_sessions` e atualizados pelo evento `chat-change`: processando, aguardando decisão, com erro, ou um ponto quando uma resposta termina enquanto a aba está oculta. O ponto some quando a aba é aberta.
- **+ abre uma aba com uma conversa nova.** A sessão nasce no primeiro envio, como antes. O seletor e o botão **Nova conversa** dentro da aba continuam trocando a conversa daquela aba.
- **A mesma conversa não aparece em duas abas.** Ao escolher no seletor, ou no aviso "Aguardando decisão", uma conversa que já está aberta em outra aba, o BÓRAX vai para essa aba (`claim` no `Chat`).
- **Fechar a aba não encerra a conversa.** Um turno em andamento continua, e a conversa segue no seletor e em Atividade. Fechar a última aba abre uma aba nova vazia.
- **Limite de 6 abas por projeto**, porque cada aba mantém listeners e consultas próprias. No limite, um pedido vindo do Início, de Tarefas ou da página do projeto ocupa a aba ativa.
- **As abas são guardadas por projeto enquanto o app está aberto** (mapa em `App.tsx`). Elas voltam ao trocar de página, mas não sobrevivem ao reinício. `chatPositions` passa a ser só um pedido de abertura: o `ChatTabs` o lê ao montar, abre a conversa numa aba (ou ativa a aba que já a mostra) e o apaga.

O backend não muda.

## Consequências

- Uma aba remontada (ao voltar de outra página) perde o rascunho, como acontecia antes com o chat único.
- Cada aba aberta faz as próprias consultas de modelos, comandos e histórico. O limite de 6 mantém esse custo pequeno.
- A divisão da tela em duas conversas lado a lado fica para uma etapa futura.
