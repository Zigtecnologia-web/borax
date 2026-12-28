# 074 · Abas de conexões

Aceita em 21/12/2026. Revisa a apresentação da decisão [073](073-lista-de-servicos.md).

## Decisão

A tela Conexões separa a lista em três abas: BÓRAX, a primeira e padrão, Claude e Codex. Cada aba mostra só as conexões daquela origem. A aba BÓRAX lista os servidores cadastrados. As abas Claude e Codex listam as conexões próprias do agente no projeto selecionado, sem as origens suspensas por um servidor equivalente do BÓRAX.

Cada conexão vira um cartão do mesmo tamanho em grade, com logo, nome e o estado em uma linha discreta. A origem fica na dica do cartão. A ação Conectar sai do cartão e fica apenas nos detalhes. Busca, filtros e Disponíveis para conectar valem para a aba ativa e voltam ao padrão na troca de aba. Ao trocar de aba, os detalhes passam ao primeiro cartão dela.

O campo de busca mantém a lupa e o texto na mesma linha.

## Limites

As abas Claude e Codex dependem de um projeto selecionado. Em Descoberta global, mostram um aviso para escolher um projeto.

## Aceite

- Três abas na ordem BÓRAX, Claude e Codex, com BÓRAX selecionada ao abrir.
- Cada aba lista somente as conexões da sua origem em cartões de mesmo tamanho.
- A busca filtra apenas a aba ativa, com a lupa alinhada ao texto.

## Cadastro vazio · 27/12/2026

O resultado vazio de `mcp_servers` pertence à aba BÓRAX. As três abas e o seletor de projeto continuam disponíveis. Trocar para uma aba vazia limpa os detalhes da conexão do agente anterior. O aceite cobre a seleção de um projeto sem servidores locais, a consulta aos dois agentes e a volta à aba BÓRAX sem detalhes residuais.
