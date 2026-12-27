# 004 · Sessões e processos dos agentes

Em cada envio o Rust abre o CLI no projeto registrado, grava o identificador oficial e encerra o processo ao concluir. Mensagens seguintes usam a retomada oficial. Nenhuma conversa é reenviada como prompt. O frontend passa id, agente tipado e texto, sem binário, opções de shell ou caminhos livres.

Etapas de aceite

1. Descoberta do PATH, processo por execução, cancelamento e encerramento de grupos. Ensaiar com processos locais de teste.
2. Adaptar Claude stream-json e Codex App Server por stdio. Normalizar mensagens progressivas, atividade, autorização e conclusão. Validar com prompts sintéticos em diretório temporário. Uma confirmação só pode valer para a solicitação ativa.
3. Persistir sessões e turnos em SQLite, manter independência entre projetos, preservar o texto final e disponibilizar histórico limitado por página. Bloquear remoção do projeto em execução.
4. Adicionar conversa, troca de sessão, Markdown, histórico e controles ao aplicativo. Validar com fixtures e empacotar no macOS.

Riscos incluem mudanças nos protocolos, modelo indisponível, interrupção antes da criação de histórico remoto e exposição de credenciais. Não guardar fluxo de autenticação, ambiente ou stderr bruto. O histórico local pode conter conteúdo sensível das mensagens e resultados de ferramentas. Informar o usuário. Não alterar as configurações dos CLIs.
