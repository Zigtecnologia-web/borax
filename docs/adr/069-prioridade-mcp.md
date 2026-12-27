# 069 · Prioridade das origens MCP no chat

Aceita em 21/12/2026. Complementa as decisões [017](017-mcp-agentes.md), [021](021-mcp-global.md) e [066](066-acesso-ferramentas-mcp.md).

## Decisão

A cada mensagem, o Rust verifica os vínculos habilitados no projeto antes de selecionar ferramentas. Reserva para o BÓRAX as origens potencialmente equivalentes do agente, mesmo sem conexão ativa ou regra de liberação. A perda da conexão, a recusa e a revogação não provocam nova tentativa pela origem nativa. A ponte continua verificando as permissões na chamada. O Terminal e os processos iniciados fora do chat mantêm suas próprias configurações.

Uma coincidência de nome, destino HTTPS sem consulta ou comando com os mesmos argumentos indica possível sobreposição. Para mcp.atlassian.com, considerar também as rotas V1 e V2 e o nome conhecido do conector Rovo do claude.ai. Essas pistas não identificam conta nem site. Até a revisão, suspender o candidato no chat. A pessoa pode marcar mesma conta e site, declarar outro nome equivalente ou confirmar uma conta, site ou serviço independente. Manter os serviços exclusivos do agente. Se dois vínculos afetarem o mesmo nome, uma suspensão prevalece.

A regra usa mcp_rules com tipo origin, identificador exato e escopo de projeto, cadastro e agente. O valor ask mantém a revisão pendente, deny reserva a origem e allow registra a exceção confirmada. Nenhum deles concede acesso a tools. Mudanças valem no próximo turno. Desabilitar o vínculo interrompe a gestão dessa origem no projeto. Rever a exceção se a conta do agente mudar sob o mesmo nome.

## Controles e limites

O Claude Code recebe deniedMcpServers por --settings. O Codex recebe a opção enabled=false por -c para cada servidor identificado em config.toml. Não copiar comandos externos para a ponte nem escrever preferências do CLI. A configuração ilegível impede iniciar o turno protegido. As fontes inspecionadas são os arquivos de usuário e da hierarquia do projeto. Plugins, conectores de nuvem com nomes desconhecidos e serviços acessados por outros meios podem escapar à detecção. O Claude aceita nomes adicionais. No Codex, validar a presença da chave antes de aplicar a opção.

A autenticação mostra somente sinais reconhecidos do mcp-remote, sem guardar a saída bruta. Uma sessão em cache pode não produzir sinal. O catálogo conectado, as permissões da próxima mensagem, a última consulta do agente e a origem de uma chamada são evidências separadas. Nenhuma delas comprova autorização remota para uma operação específica.

## Aceite

- Suspender candidatos mesmo sem ponte. Manter o servidor exclusivo e preservar a configuração original.
- Isolar perfis e projetos. Exigir confirmação para liberar uma origem independente. Recusar curingas e identificadores que alterariam a estrutura da opção.
- Conferir a revogação após a listagem com servidor local controlado e preservar aprovações.
- Testar os dois CLIs com configurações temporárias. No Codex um servidor desabilitado pode continuar listado com zero ferramentas.
