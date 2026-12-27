# 023 · Atualização explícita do pacote MCP

A descoberta da ADR 022 consulta o processo ativo. Uma publicação no npm só pode ser carregada ao iniciar outro processo. A ação **Atualizar versão e reiniciar** solicita ao npx a distribuição `latest` com preferência por consulta online. A referência é a tag do registro npm, independente da branch ou das tags Git.

O Rust identifica o comando npx com `-y` ou `--yes` seguido de nome simples ou com escopo, sem versão ou com `@latest`. Preserva os argumentos posteriores. Versões fixas, outras tags, URLs, caminhos locais, opções desconhecidas antes do pacote e HTTP ficam fora dessa ação. O IPC recebe um indicador opcional em mcp_connect e usa o cadastro e o projeto da conexão ativa.

A confirmação mostra os argumentos efetivos antes da parada. Cancelar preserva a sessão. O Rust confere a identidade da conexão e o cadastro novamente, aguarda o encerramento e inicia a descoberta normal. Falha após a parada exige reconectar. O comando original permanece salvo. A versão exibida vem do servidor e pode permanecer igual. O aplicativo não executa Git nem limpa o cache do npm.
