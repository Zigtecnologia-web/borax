# 047 · Seleção de modelo por agente

## Decisão

Claude Code e Codex têm catálogos independentes. Cada agente mantém uma única escolha para todos os projetos. O seletor grava o identificador nas preferências locais antes de qualquer envio. Escolher Padrão remove apenas o identificador daquele agente. A versão anterior guardava escolhas na memória da janela. O modelo relatado em uma resposta não indica se o usuário escolheu um identificador ou usou o padrão, por isso o histórico não é usado para inferir uma preferência inicial.

A posição de navegação de cada projeto fica em memória na janela. Ela identifica a conversa selecionada, inclusive Nova conversa, e o agente no seletor. O isolamento do histórico permanece vinculado à conversa original. Mensagens enfileiradas conservam as escolhas do envio.

O Rust valida o formato dos identificadores ao ler e salvar preferências, sem depender da disponibilidade dos CLIs. A validação do catálogo do agente permanece obrigatória no envio de um modelo explícito. Se ele estiver ausente, a interface mantém a escolha visível e bloqueia o envio até nova consulta bem-sucedida ou troca manual.

## Aceite

- Escolher antes de enviar, navegar pelo Início e voltar à mesma seleção.
- Preservar o modelo em Nova conversa, no seletor de histórico e em `/clear`.
- Alternar agentes, restaurar o padrão de um e preservar a escolha do outro.
- Reabrir o banco temporário e conferir as duas escolhas. Rejeitar identificadores inválidos.
- Simular catálogo fora do ar e modelo ausente. Impedir envio pelo botão e por Enter.
