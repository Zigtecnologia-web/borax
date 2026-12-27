# Desenvolvimento do Dev Studio

Leia docs/SPEC.md, ROADMAP.md e ARCHITECTURE.md. Trabalhe em etapas pequenas com critérios de aceite explícitos e registre decisões relevantes em docs/adr. Atualize o histórico e os testes a cada entrega.

- Mantenha TypeScript estrito e componentes independentes dos formatos de cada CLI.
- Altere componentes visuais somente quando o usuário pedir explicitamente. Nesse caso, limite as alterações ao que foi solicitado.
- Restrinja acesso ao sistema operacional ao Rust. Valide a entrada na fronteira IPC e mantenha as permissões mínimas.
- Use os CLIs oficiais. Preserve o conteúdo, as aprovações e o isolamento das sessões. Nunca colete chaves ou senhas.
- Teste processos com fixtures isoladas. Identifique claramente verificações reais e simuladas.
- Execute as verificações de DEVELOPMENT.md. Informe as limitações que restarem.
