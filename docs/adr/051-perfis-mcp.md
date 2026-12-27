# 051 · Perfis MCP após a retirada do OpenCode

O Terminal abre o shell do projeto. O MCP mantém Claude Code, Codex CLI e Inspector.

Se a preferência salva apontar para OpenCode, o seletor volta ao padrão Codex CLI. O Rust ignora as regras do perfil retirado ao ler os vínculos e recusa novas concessões para ele. Nenhuma permissão muda de perfil.

O aceite exige que uma base antiga abra com as demais preferências intactas e que uma regra antiga de permissão não autorize nenhum dos três perfis. Os testes usam SQLite temporário e conferem o seletor com IPC simulado.
