# 014 · Comandos e skills na conversa

Decisão aceita em 17/12/2026.

O campo de mensagem oferece sugestões por agente, projeto, subpasta e sessão. O Rust resolve o diretório cadastrado e consulta o CLI sob demanda. A janela recebe apenas nomes com prefixo. Respostas de consultas antigas são descartadas. O botão de verificação da conexão também atualiza o catálogo.

O comando isolado `/clear` abre uma conversa em branco no mesmo agente e diretório, preserva a seleção de modelo e restaura a aprovação manual. A conversa anterior continua acessível. A nova sessão só é persistida no próximo envio. Um rascunho existente ou anexos impedem a troca para evitar perda ou envio acidental. O comando `/compact` usa o fluxo de compactação existente.

Claude Code recebe o comando e os argumentos originais. O Codex recebe o texto e itens de skill para menções reconhecidas. O adaptador resolve os caminhos pelo próprio processo do turno. A janela não escolhe caminhos nem acessa instruções das skills. O conteúdo dos anexos de texto fica fora da busca por menções explícitas.

A interface de terminal continua disponível para fluxos interativos exclusivos dos CLIs. Uma sugestão depende do catálogo anunciado pela versão instalada.
