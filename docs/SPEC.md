# BÓRAX · Especificação funcional

Referência do código 1.4.9 em 30/12/2026, com macOS como referência e suporte experimental a Windows e Linux. A [ADR 111](adr/111-lab-e-mcp-multiplataforma.md) detalha o Device Lab e a ponte MCP nos três sistemas. A versão identifica a árvore de desenvolvimento. Consulte o [guia de uso](GUIA.md) para instalação e operação, a [arquitetura](../ARCHITECTURE.md) para os contratos internos e o [roteiro de testes](../DEVELOPMENT.md) para reproduzir as verificações.

A [especificação original do Dev Studio](SPEC-v1.md) registra a intenção inicial. O [histórico de entregas](../ROADMAP.md) e os [planos de produto](PLANO-PRODUTO.md) incluem propostas e resultados de versões anteriores.

## Navegação e escopo

A janela principal abre em **Início**. A barra lateral agrupa as páginas abaixo. Com a navegação recolhida, a barra vira uma faixa só com os ícones das páginas, e o nome aparece ao passar o mouse ([ADR 106](adr/106-menu-recolhido-em-icones.md)).

| Área | Página | Comportamento observável |
| --- | --- | --- |
| Início | Início | Exibe boas-vindas e configuração inicial quando necessária. Sem projetos, oferece **Criar meu primeiro projeto** (só com o nome, em Documentos › BÓRAX) e a abertura de pasta. Com projetos, mostra **Continue de onde parou**: o projeto, as últimas conversas, **Nova conversa** e as tarefas em aberto. |
| Workspace | Projetos | Único lugar com a lista completa: cria, abre, favorita, mostra no Finder e remove o cadastro. A barra lateral mostra só os favoritos. Abrir um projeto mostra a página dele: descrição, tecnologias, linguagens, comandos, versão, Git, o harness de IA (instruções, o que cada agente enxerga, permissões e verificações) e o trabalho em andamento. |
| Workspace | Conversas | Sem projeto ativo, mostra **Ir para Projetos**. Com projeto ativo, abre o chat desse projeto. |
| Workspace | Tarefas | Organiza demandas locais e importadas do Jira por projeto, com datas, checklist e conversa vinculada. |
| Workspace | Agentes | Consulta as instalações e contas de Claude Code e Codex e oferece ações de configuração conforme o estado de cada CLI. |
| Desenvolvimento | Terminal | Abre abas de shell na raiz ou em uma subpasta do projeto ativo. |
| Desenvolvimento | Versionamento Git | Encontra a branch de cada tarefa, mostra o que falta para subir e reúne alterações, histórico e pull requests. Permite commit, envio, atualização, branches e cópias isoladas, sempre com confirmação. |
| Desenvolvimento | Docker Monitor | Consulta o contexto Docker local, filtra containers e mostra estado, duração e métricas disponíveis. Permite iniciar e parar containers e iniciar ambientes locais reconhecidos. |
| Desenvolvimento | MCP Plugins | Cadastra servidores globais, gerencia conexões e define acesso por projeto e perfil. |
| Testes | Device Lab | Abre uma URL local em Chromium isolado, com perfis de telefone e tablet, rotação, zoom, toque, captura, [gravação em MP4](adr/052-video-device-lab.md) e janela destacável. |
| Configurações | Configurações | Controla tema, [idioma](adr/118-idioma-da-interface.md), visibilidade de Alterações e do Bori, uso de chaves exportadas pelo shell e voz. |

O painel **Contexto** reúne **Arquivos**, **Alterações** e **Atividade**. O Device Lab usa esse espaço para ajustes de emulação e o Docker Monitor para detalhes do container. Em **Dispositivo → Moldura**, escolha Realista (padrão), Minimalista ou Somente tela. As cores disponíveis variam por modelo e a escolha vale para a janela destacada. As confirmações de captura e gravação oferecem [Incluir moldura do dispositivo](adr/061-exportar-moldura.md), marcado por padrão. A de gravação também oferece a [velocidade do vídeo](adr/110-velocidade-do-video.md), 1x ou 2x. A [aparência](adr/053-molduras-device-lab.md) não modifica a página emulada. A visibilidade e a largura dos painéis são preferências locais.

O botão de [atualizações](adr/097-atualizacoes.md) fica junto à voz, indica uma versão disponível e abre detalhes, progresso e confirmação após o reinício.

## Central de tarefas

A [Central](adr/077-tarefas.md) agrupa as tarefas por atenção, atraso, hoje, próximas, sem data e concluídas. A busca considera título, descrição e chave Jira. Os filtros separam situação, status do Jira, origem e agente da conversa atual. O [filtro de status](adr/085-equipe-e-status-jira.md) agrupa os status usados por categoria e aceita vários ao mesmo tempo. Sem o painel direito, o clique na tarefa abre os detalhes em uma janela de diálogo.

**Preparar conversa** preenche um rascunho. O vínculo só é efetivado ao enviar. Uma resposta finalizada aparece para revisão até a conclusão da tarefa. Uma nova conversa substitui o atalho anterior e conserva a sessão antiga em Conversas. A remoção do cadastro mantém as tarefas para a mesma pasta.

Em **Tarefas**, o botão com a logo do Jira aparece ao lado de **Nova tarefa** quando há uma conexão MCP compatível no projeto. A importação reúne os MCP compatíveis do BÓRAX, Claude Code e Codex. Com uma única origem disponível, a seleção é automática. Os agentes precisam oferecer as ferramentas de consulta de conta, sites e demandas. O vínculo guarda a origem escolhida. Para autorizar outra conexão, use **Trocar**. Veja a [ADR 113](adr/113-jira-mcp-agentes.md).

Em **Importar do Jira**, a consulta da conta e dos sites começa automaticamente após a escolha da conexão. Se necessário, autorize a leitura e escolha o site. Com acesso à listagem, selecione o projeto pelo nome ou sigla. A busca local filtra os projetos carregados e **Carregar mais projetos** consulta a próxima página. Trocar o site, servidor ou perfil limpa a seleção. Sem ferramenta de listagem, informe a sigla manualmente.

**Importar tarefas** traz as demandas abertas atribuídas à conta ou relatadas por ela. A [janela de importação](adr/114-importacao-jira.md) mostra o progresso e permite repetir a consulta em caso de falha. Ao concluir, a Central mostra a lista sem filtros de tipo e status. Ao abrir o projeto ou Tarefas, o vínculo salvo permite atualizar as demandas com o MCP conectado. A regra Permitir dispensa novas confirmações de leitura. Se o servidor estiver desconectado, use **Reconectar Jira**. A lista salva permanece disponível. Atualizar preserva planejamento, checklist e horas locais. O Jira determina a conclusão de histórias e subtarefas. A [identificação do responsável](adr/079-responsavel-jira.md) inclui nome e foto ou iniciais na lista e nos detalhes. Os [dois papéis](adr/080-pessoas-jira.md) permitem pesquisar também por quem reportou. Os detalhes permitem navegar entre elas, preparar uma conversa com contexto e revisar sugestões antes de criar cada subtarefa. Demandas que saíram da busca permanecem salvas. Com o vínculo ativo, a Central atualiza a cada 5 minutos com a janela visível e ao voltar para ela. Uma demanda inválida é ignorada e informada, sem descartar as demais. A faixa de pessoas alterna entre **Minhas**, **Todos** e cada colega. As listas de Todos e dos colegas são consultadas no Jira em páginas, carregadas durante a rolagem, e não ficam salvas. **Trocar** muda o vínculo e **Desvincular** interrompe as atualizações. **Consultar e publicar** exige atualização da demanda e oferece as operações disponíveis na conexão. Confira o histórico remoto antes de repetir uma operação sem confirmação.

## Projeto, conversa e turno

Se o último envio falhar por autenticação, a conversa permite [entrar novamente](adr/065-recuperacao-login.md) e confirmar o reenvio da mensagem salva com imagens. O reenvio usa os seletores atuais e preserva o planejamento original. A fila pausada exige retomada explícita.

Um projeto corresponde a uma pasta local. É possível cadastrar uma pasta existente ou criar uma pasta vazia pelo seletor do macOS. **Toda conversa exige um projeto ativo**, inclusive para perguntas sem edição de arquivos. Não há conversa avulsa nem histórico geral entre projetos.

1. Antes do primeiro envio, a pessoa pode escolher uma subpasta, o agente, o modelo e as permissões. O primeiro envio cria a sessão. A pasta e o agente pertencem à sessão.
2. Cada mensagem iniciada gera um turno. Uma sessão executa um turno por vez. Outras sessões podem trabalhar simultaneamente. A fila guarda até 20 mensagens por conversa, com limite agregado de 64 MiB em memória. Trocar de página preserva a fila. Fechar o app descarta as pendências. Várias conversas do projeto podem ficar abertas em [abas](adr/098-abas-de-conversa.md), até seis, cada uma com o próprio rascunho e o estado indicado na aba. Fechar uma aba não encerra a conversa.
3. O chat mostra texto progressivo, atividades, tempo, uso de contexto e os subagentes que o CLI informar. Uma pergunta estruturada abre um formulário. Um pedido de autorização permite aprovar uma vez ou recusar, inclusive para [ferramentas MCP](adr/117-autorizacoes-mcp.md). Pedidos simultâneos esperam em fila. Rascunhos, marcadores e leitura por MCP também podem ser liberados até o fim da conversa. Parar interrompe a execução e preserva o trabalho já realizado. Com o app em segundo plano, pedidos, perguntas, conclusões e falhas geram uma [notificação do sistema](adr/107-notificacoes-nativas.md) só com o nome da conversa. A volta ao app abre a conversa avisada.
4. Trocar o modelo vale para o próximo envio. Trocar o agente e enviar cria outra sessão na mesma pasta, sem transferir a conversa anterior. Cada agente tem suas próprias preferências de modelo e permissão, compartilhadas entre projetos.
5. A pessoa pode renomear, encerrar e reabrir conversas. A retomada depende do identificador e do histórico mantidos pelo CLI. Após reinício, turnos incompletos ficam interrompidos e exigem nova ação da pessoa.

O chat aceita texto, código, imagens e [documentos](adr/067-documentos-no-chat.md) XLSX, XLS, ODS, CSV, DOCX, PPTX e PDF. Uma seleção mista preserva os arquivos válidos. Após o envio, [o chat exibe a pergunta e os nomes dos documentos](adr/068-anexos-enviados.md), inclusive ao reabrir a conversa. O [guia de conversa](GUIA.md#como-conversar) detalha os formatos e limites. O ditado insere texto no rascunho. A leitura por voz pode anunciar resumos, perguntas e avisos. A apresentação de Markdown inclui tabelas, fórmulas, [diagramas Mermaid](adr/090-diagramas-mermaid.md) com zoom e exportação, [páginas mostradas pelo agente](adr/091-paginas-show-page.md) e blocos de código com cópia, numeração e quebra de linha.

Ao fim de cada novo turno, a [galeria da resposta](adr/059-imagens-respostas.md) mostra imagens recebidas ou referenciadas localmente. Clique para ampliar, pressione 0 para voltar ao enquadramento inicial e Esc para fechar. Use [Baixar](adr/060-baixar-imagem.md) na galeria ou na janela ampliada para salvar a imagem original.

## Integrações e permissões

A tela Conexões lista os servidores do BÓRAX e as [conexões próprias dos agentes](adr/071-conexoes-dos-agentes.md) em [abas BÓRAX, Claude e Codex](adr/074-abas-de-conexoes.md), com cartões, busca e filtros por aba. A [consulta aos agentes](adr/115-descoberta-mcp-inicial.md) começa em segundo plano ao restaurar ou abrir o projeto, sem precisar visitar MCP. No chat, o botão **Ferramentas** resume o que o agente recebe. Quando o serviço se repete, [vale o do BÓRAX enquanto ele estiver conectado](adr/075-borax-prevalece.md). Desconectado, vale o do agente. Não há exceção por origem. Conexões dos agentes sem autorização podem ser [autorizadas pelo navegador](adr/076-autorizar-conexoes-dos-agentes.md) a partir dos detalhes. A [prioridade MCP](adr/069-prioridade-mcp.md) vale a partir da próxima mensagem.

- **Claude Code e Codex** usam os executáveis oficiais e as contas configuradas neles. A disponibilidade de modelos, comandos e modos depende do CLI e da conta. A pessoa revisa o comando de instalação antes de executá-lo. Consulte os [protocolos e limitações](CLI.md).
- **MCP** aceita processos STDIO e servidores Streamable HTTP por HTTPS. O vínculo com o projeto, o perfil e as regras controlam ferramentas, prompts e recursos. Uma conexão ativa por cadastro. O app [reabre o último projeto](adr/086-retomar-projeto.md) e reconecta sem pergunta os servidores já aprovados nele, enquanto o destino não mudar. O Inspector permite chamadas manuais. Os perfis disponíveis são Claude Code, Codex CLI e Inspector. O [resumo de acesso](adr/066-acesso-ferramentas-mcp.md) distingue a conexão das ferramentas disponíveis por agente no chat.
- **Terminal e servidores** executam processos com os privilégios da conta local. A saída do terminal fica separada das mensagens. As abas sobrevivem à navegação. Scripts iniciados pelo painel são encerrados com o app.
- **Device Lab** permite [iniciar um servidor](adr/062-servidores-device-lab.md) do projeto com confirmação, acompanhar a nova porta e abrir a aplicação. O botão junto à URL dá acesso aos scripts, instâncias e logs do projeto. O [ambiente](adr/063-ambiente-device-lab.md) descobre aplicações nas subpastas e permite selecionar scripts e portas, definir a ordem de início e escolher a aplicação do dispositivo. Na modal, o cabeçalho fica fixo durante a rolagem e o botão de cada aplicação alterna entre **Iniciar** e **Parar**. A abertura manual de URLs e o início conjunto ficam na tela principal do Device Lab. O Device Lab emula aparelhos em Chromium, inclusive nos perfis de iPhone. Ao compartilhar, o QR Code abre ampliado. Fechar a modal ou pressionar Esc mantém o link ativo. O botão de QR Code da barra reabre a mesma modal, onde é possível copiar o link. Parar ou sair da página encerra o compartilhamento. Com a página oculta e sem aparelho destacado, a transmissão pausa e a sessão encerra após cinco minutos. O retorno reabre a URL num perfil temporário novo, com o [login mantido](adr/109-login-entre-sessoes-do-lab.md) em memória até **Encerrar sessão**.

## O que mudou nos arquivos

| Consulta | Origem e limites |
| --- | --- |
| Arquivos | Árvore, busca e [edição de texto](adr/056-edicao-arquivos.md) em UTF-8 até 1 MiB. Código abre só leitura, com números de linha e busca sem substituir ([ADR 108](adr/108-visualizador-de-codigo.md)). **Editar** abre o código e ⌘S salva. Alterações externas atualizam a leitura e preservam rascunhos. **Fechar arquivo** encerra a prévia sem mudar o projeto ativo. |
| Git | [Página própria](adr/116-pagina-git.md) com diferenças desde o último commit, histórico pesquisável e o caminho de cada branch até a principal. Sem envio forçado, reset ou rebase. |
| Alterações | Compara textos elegíveis no início e no fim do turno, inclusive sem Git. Edições concorrentes podem aparecer. Arquivos sem edição registrada pelo agente no turno aparecem como Autoria incerta. Uma captura parcial ou ausente limita a revisão. |
| Atividade | Mostra o estado das conversas abertas do projeto. O detalhe do turno e dos subagentes aparece no chat. |

A Central de Alterações pode pedir a um agente uma sugestão de mensagem de commit após revisão dos trechos. A pessoa pode copiar o resultado. A Central não reverte arquivos nem executa commits. Para isso, use a página Versionamento Git. Ocultar a aba mantém a captura local.

## Persistência e remoção

O SQLite local guarda preferências, projetos, sessões, turnos, imagens, cadastro e regras MCP e revisões. Mensagens e imagens ficam sem criptografia adicional. Segredos com formato reconhecível são mascarados antes de gravar ([ADR 049](adr/049-redacao-e-autoria.md)). Os serviços dos agentes podem receber o conteúdo enviado. Use apenas pastas e integrações de confiança.

Para remover um cadastro, feche os terminais do projeto, encerre as execuções e esvazie as filas. A pasta permanece no disco. Cadastrar a mesma raiz recupera as conversas. As revisões do projeto são removidas junto com o cadastro. Os cadastros globais de servidores MCP permanecem.

## Critérios de aceite e cobertura

| Cenário | Resultado esperado | Verificação no repositório |
| --- | --- | --- |
| Abrir Conversas sem projeto | Mostrar o seletor. Alinhar nome e caminho ao lado do ícone, arredondar o item no hover e separar as ações da lista. | [App.test.tsx](../src/App.test.tsx) e [preview.mjs](../tests/preview.mjs) |
| Enviar e acompanhar | Manter sessão e fila isoladas, preservar aprovações e mostrar progresso conforme os eventos recebidos. | [Chat.test.tsx](../src/Chat.test.tsx), [TurnProgress.test.tsx](../src/TurnProgress.test.tsx) e [chat.rs](../src-tauri/src/chat.rs) |
| Consultar arquivos e revisar | Atualizar a árvore e manter a comparação histórica mesmo após uma nova edição no disco. | [Explorer.test.tsx](../src/Explorer.test.tsx), [changes.mjs](../tests/changes.mjs) e [review.rs](../src-tauri/src/review.rs) |
| Reabrir um perfil | Migrar o banco compatível e preservar a cópia da versão anterior quando aplicável. | [storage.rs](../src-tauri/src/storage.rs) |
| Usar ferramentas auxiliares | Conferir os estados do monitor, a navegação do Lab e os vínculos MCP. | [docker.mjs](../tests/docker.mjs), [device-lab.mjs](../tests/device-lab.mjs) e [mcp-global.mjs](../tests/mcp-global.mjs) |

As prévias de navegador usam IPC simulado. Os testes Rust usam também processos controlados, arquivos e bancos temporários. A validação em contas, hardware e serviços reais tem roteiros separados em [Desenvolvimento](../DEVELOPMENT.md).
