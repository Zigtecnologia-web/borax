# 076 · Autorizar conexões dos agentes

Aceita em 21/12/2026. Complementa as decisões [071](071-conexoes-dos-agentes.md) e [074](074-abas-de-conexoes.md).

## Decisão

Nos detalhes de uma conexão do agente que precisa de autorização ou falhou, aparece uma única ação à direita.

- Servidor local do Codex: **Autorizar** roda `codex mcp login <nome>` na pasta do projeto. O CLI abre o navegador e termina quando o login é concluído. Em seguida, o BÓRAX consulta o Codex de novo.
- Conector do claude.ai: **Abrir claude.ai** abre a página de conectores.
- App do ChatGPT: **Abrir ChatGPT** abre a página de conectores.

Depois de abrir uma página, o botão vira **Verificar**, que consulta o agente de novo.

Servidores locais e plugins do Claude Code mantêm a instrução de usar /mcp no Claude Code. O CLI não oferece login de MCP fora da interface interativa.

O Rust só aceita nomes presentes no config.toml do Codex, recusa apps do ChatGPT no login, permite um login por vez com limite de 5 minutos e abre apenas as duas páginas fixas. Nenhuma credencial passa pelo BÓRAX.

O estado auth passa a se chamar Não autorizado, para não repetir o texto da ação.

## Limites

O BÓRAX não acompanha o login feito no site. A confirmação depende de Verificar ou do botão de atualizar da aba.

## Aceite

- Conector de nuvem sem autorização mostra o botão de abrir o site e, depois do clique, Verificar.
- Servidor local do Codex sem autorização mostra Autorizar, que chama o login oficial e atualiza o Codex ao terminar.
- mcp_agent_page recusa destinos fora da lista.
