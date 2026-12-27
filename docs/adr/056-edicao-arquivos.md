# 056 · Edição local de um arquivo

Decisão aceita em 20/12/2026. Atualiza a [ADR 055](055-fechar-arquivo.md).

A prévia oferece **Editar** e **Fechar arquivo**. CodeMirror 6 e as gramáticas são carregados sob demanda. O rascunho fica em memória, separado do texto lido. A troca de página, projeto ou arquivo exige uma decisão quando há alterações pendentes. A janela principal informa ao Rust apenas se há alterações ao entrar e sair desse estado.

O comando save_file aceita o identificador do projeto, o caminho relativo, o texto original e a nova versão. O Rust verifica o destino, o limite de 1 MiB e a versão no disco. Salva em temporário na mesma pasta, preserva os bits comuns de permissão, sincroniza e confere novamente antes de renomear. Não edita links nem cria arquivos ausentes. O método não preserva atributos estendidos ou ACLs personalizadas. Outro processo ainda pode escrever no intervalo entre a conferência final e a renomeação.

Os agentes continuam a usar a pasta do projeto com as permissões da sessão. A gravação manual não envia prompts nem altera aprovações. Um evento files-change atualiza a leitura e o painel Git. Se a versão divergir durante a edição, o usuário pode consultar a versão do disco e copiar seu rascunho antes de recarregar. Não há mesclagem automática.

## Aceite

- Salvar pelo botão e por ⌘S, inclusive texto vazio e linhas CRLF.
- Aceitar uma edição posterior de um processo externo e recarregar sem perder rascunhos.
- Recusar uma gravação baseada em conteúdo desatualizado mesmo sem evento.
- Confirmar descarte ou salvar antes de mudar de arquivo e permitir cancelar a saída.
- Exercitar o disco em diretório temporário e o editor em Chromium e WebKit com IPC simulado.
