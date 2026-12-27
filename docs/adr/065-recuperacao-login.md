# 065 · Recuperação de login no chat

Decisão de 21/12/2026. O status local do CLI pode continuar positivo após a revogação de um token. O Rust classifica o erro de um turno com falha ao ler o histórico, inclusive para mensagens anteriores à atualização. A interface recebe uma ação comum aos dois agentes. O aviso da última falha observada fica em memória e não altera a configuração da conta.

O chat oferece o comando oficial da ADR 040 em uma janela de confirmação. O processo roda em PTY. A conclusão exige saída com sucesso e uma consulta de status iniciada após o término. Cancelar fecha o terminal. O BÓRAX não solicita senha, não implementa OAuth próprio e não desconecta contas automaticamente. O login pode afetar outras sessões do mesmo CLI. Os comandos instalados não fornecem uma ação específica de troca de conta. A escolha depende da página oficial.

## Aceite

- Reconhecer revogação, expiração, indisponibilidade de rede, bloqueio explícito da organização e limite de uso. Oferecer novo login também em Agentes quando o CLI se declara pronto.
- Permitir cancelar, adiar e reenviar por escolha explícita. Para o reenvio mostrar o modelo e modo selecionados, manter planejamento se o turno original era de planejamento e solicitar novas aprovações normalmente. A conta remota pode ter executado parte do pedido antes da falha.
- Validar sob o bloqueio da fila que a falha ainda é a última na conversa aberta do projeto. Reutilizar a mensagem salva com a redação de segredos já aplicada e suas imagens. Não consumir rascunhos nem retomar uma fila pausada. Não alterar o esquema.
- Cobertura com SQLite temporário, PTY local de teste e IPC simulado. O login com a conta real depende da interação no navegador.
