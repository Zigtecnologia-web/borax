# 017 · MCP por projeto e agente

Aceita em 18/12/2026. Complementa a [ADR 016](016-mcp.md).

## Contexto

Um mesmo servidor pode precisar de credenciais e regras diferentes em projetos distintos. Gravar a conexão original nas preferências dos CLIs permitiria chamadas fora do contexto autorizado e tornaria difícil desfazer alterações.

## Decisão

- Manter uma conexão ativa por cadastro. A conexão global serve à descoberta. Executar exige projeto, vínculo e regra válida. A regra específica prevalece sobre a categoria. O padrão é bloquear. Mudanças na configuração do servidor invalidam vínculos. Remover o vínculo elimina suas regras.
- Manter o transporte e as autorizações no Rust. Usar rmcp para cliente e servidor, Tokio para os canais assíncronos e reqwest com validação de destino para HTTP. Restringir a HTTPS público com IPv4, sem proxy e sem redirecionamento. Guardar referências no SQLite e resolver senhas genéricas pelo Security Framework. A criação e exclusão cabem ao Acesso às Chaves.
- Expor uma seleção de tools via servidor efêmero por turno ou aba, com diretório privado e socket Unix. Rever o acesso ao chamar. Separar descoberta, disponibilidade e resposta nas atividades. Manter as aprovações dos CLIs. Configurações próprias dos CLIs seguem sob controle do usuário.
- Tratar a saída do servidor como conteúdo externo. Prompts e resources no compositor exigem consulta e inserção explícitas. No Inspector sempre confirmar a execução de tools. Limitar reconexões sem repetir operações.
- Guardar a primeira cópia do banco dos esquemas 5 e 6 por VACUUM INTO antes da migração transacional. O arquivo temporário fica no mesmo diretório e é publicado sem sobrescrever outro backup.

## Consequências

Trocar o contexto ativo exige reconectar. Alterar a seleção de tools pode exigir novo turno ou nova aba. O socket privado limita acesso entre contas, sem isolar processos maliciosos sob o mesmo usuário. Processos locais precisam ser confiáveis. Não há fluxo OAuth, uso de endpoints privados nem renderização de anexos binários no compositor.

Referências consultadas incluem [versões MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning) e [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http).
