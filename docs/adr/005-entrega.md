# 005 · Leitura, terminal, Git e pacote local

1. Manter a prévia sanitizada. Restringir links a HTTP e HTTPS com confirmação e abertura no navegador do sistema. Anexar somente arquivos de texto selecionados, com tamanho limitado e origem indicada no prompt. Matemática usa KaTeX sem confiança em comandos HTML.
2. Ligar xterm.js a portable-pty. O Rust escolhe o shell e valida o diretório contra o projeto. O terminal é interativo e tem as permissões do usuário. A entrada vem da aba ativa. O processo e a saída não se misturam às sessões de agentes. Testar PTY, troca, resize e fechamento.
3. Consultar Git com argumentos fixos, caminhos literais e comandos sem escrita. Verificar alterações preparadas, locais e arquivos novos, além de repositórios sem commits. Isolar subprocessos e limitar saídas.
4. Gerar um aplicativo otimizado e um DMG para instalação local. Verificar arquitetura, integridade, abertura, recuperação do banco e memória em repouso. A publicação com Developer ID requer identidade válida e notarização.
