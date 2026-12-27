# 027 · Fila de mensagens por sessão

Aceite em duas etapas. Primeiro, receber mensagens durante execução ou aprovação e iniciar uma por vez, em ordem, após salvar a resposta anterior. Depois, mostrar as pendências, permitir a remoção individual e a retomada após parada ou erro.

O Rust controla a fila em memória pelo ID da sessão, validando projeto, agente e pasta. Cada envio guarda o conteúdo preparado, imagens, modelo e permissões. O próximo turno passa pela abertura normal no SQLite, com o identificador oficial atualizado e as aprovações próprias. A navegação não interrompe a fila. Ao fechar o app, pendências expiram sem reenvio automático. A fila aceita até 20 mensagens por sessão e 64 MiB de conteúdo pendente no aplicativo para limitar o uso de memória. Ao atingir o limite, o rascunho permanece editável.
