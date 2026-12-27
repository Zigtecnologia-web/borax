# 086 · Retomar o último projeto com o MCP dele

**Estado** — Implementada em 22/12/2026. Conferência na janela nativa pendente.

## Contexto

A cada abertura, o BÓRAX começava em Início, sem projeto selecionado, e cada servidor MCP exigia Conectar e a confirmação nativa de novo. Quem alterna entre projetos refazia esse caminho várias vezes por dia. Como há uma conexão ativa por cadastro (ADR 021), voltar a um projeto deixava o servidor em "Em outro projeto" até ser desconectado e reconectado à mão.

## Decisão

**Último projeto.** Na abertura, o BÓRAX reabre o projeto acessado por último. list_projects já vem ordenada por last_accessed_at, que é atualizado em activate_project e pick_project. Se a pasta não existir mais, o app fica em Início sem mostrar erro. Desde a [ADR 093](093-inicio-continuar.md), o app fica no Início também quando restaura o projeto.

**Aprovação lembrada por projeto.** Ao confirmar o início de um servidor em mcp_connect com projeto, o Rust grava a configuração resolvida em preferences, na chave mcp_resume, como um mapa de projeto → servidor → cadastro aprovado. O cadastro guarda campos públicos e a referência ao Chaves, sem segredos. Nome, descrição e início automático ficam de fora da comparação, pois não mudam o processo nem as credenciais. Teste e probe não são lembrados.

**Retomada sem pergunta.** Ao ativar um projeto, inclusive na restauração, o frontend chama mcp_resume. Para cada servidor lembrado, o Rust resolve o cadastro atual e só reconecta se ele for idêntico ao aprovado e estiver habilitado no projeto. Comando, argumentos, URL, ambiente, campos ou pasta diferentes apagam a lembrança e voltam a exigir a confirmação. Um servidor ligado a outro projeto é desconectado e passa para o projeto ativo, sem esquecer a aprovação do outro. Não há gravação ao fechar: a lembrança nasce na confirmação.

**Esquecer.** Desconectar à mão encerra a retomada daquele servidor no projeto. Desabilitar o servidor no projeto, mudar o destino ou remover o projeto também apagam a lembrança.

**Ordem no início.** useMcpStartup, que conecta os servidores com início automático, espera a restauração terminar. Assim, um servidor já retomado não é iniciado duas vezes nem gera outra confirmação.

## Consequências

Esta ADR altera a regra da ADR 021 de que iniciar o processo sempre exige uma conexão confirmada. A confirmação passa a valer por projeto, até a primeira mudança no destino. A troca de projeto pode encerrar uma conexão usada por um turno em andamento no projeto anterior. Credenciais OAuth vencidas continuam pedindo login como antes. A página inicial após restaurar é Projetos.

## Critérios de aceite

- Fechar com o projeto A selecionado e reabrir abre A, com os servidores MCP conectados antes, sem diálogo.
- Ir de A para B e voltar reconecta em cada projeto os servidores aprovados nele.
- Alterar o comando ou a URL de um servidor faz a próxima conexão pedir confirmação.
- Desconectar à mão impede a reconexão automática naquele projeto.
