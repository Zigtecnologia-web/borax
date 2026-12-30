# BÓRAX

A [especificação funcional](docs/SPEC.md) descreve a interface atual. A janela Tauri 2 usa React 19 e TypeScript estrito. O Rust controla os processos, o acesso a arquivos, o SQLite e a integração com os CLIs oficiais.

## Da escolha da pasta ao primeiro turno

1. `src/App.tsx` escolhe entre `ChooseProject` e o chat conforme `ws.current`. `src/workspace.ts` ativa a pasta pelo identificador do projeto. Sem projeto, Conversas e Tarefas levam a Projetos, e `src/Home.tsx` monta o Início para continuar o trabalho ([ADR 093](docs/adr/093-inicio-continuar.md)). Abrir um projeto mostra `src/ProjectOverview.tsx`, alimentado por `overview.rs` ([ADR 095](docs/adr/095-pagina-do-projeto.md)). **Novo projeto** chama `create_project`, que cria a pasta em Documentos/BÓRAX sem diálogo ([ADR 092](docs/adr/092-criar-projeto-sem-dialogo.md)).
2. `src/ChatTabs.tsx` monta um `Chat` por aba aberta e guarda as abas por projeto enquanto o app roda ([ADR 098](docs/adr/098-abas-de-conversa.md)). `src/Chat.tsx` reúne o rascunho, a subpasta, o agente, o modelo e o modo de permissão. `src-tauri/src/chat.rs` valida o envio, associa a sessão ao projeto e gerencia os turnos. A tabela `sessions` exige `project_id`, `working_directory` e `agent`.
3. Os adaptadores em `src-tauri/src/agents` traduzem os protocolos de cada CLI. Os componentes recebem texto, atividades, perguntas e aprovações em formatos comuns. A [ADR 047](docs/adr/047-selecao-modelo.md) detalha a escolha de modelo por agente.
4. O histórico local guarda o identificador externo usado na retomada. O recadastro da mesma raiz reassocia sessões em `projects.rs`. As revisões dependem do cadastro e são removidas com ele.

## Estrutura e contratos

A [ADR 029](docs/adr/029-identidade-local.md) separa a identidade da instalação de uso diário das prévias. profile_dir mantém o perfil local e a trava existentes.

- `src/App.tsx` coordena navegação, painel esquerdo, área de leitura e contexto. A [ADR 013](docs/adr/013-navegacao.md) descreve os grupos da navegação e a preferência collapsed. Componentes recebem estado e callbacks. CSS define cores, densidade e tipografia.
- `src/preferences.ts` gerencia as preferências da janela via IPC. `get_preferences()` retorna Preferences. `save_preferences({ preferences })` confirma gravação ou rejeita a promessa. Tema aceita system, light ou dark. Densidade aceita minimal, balanced ou dense. Ambos os painéis guardam visibilidade e largura em pontos CSS entre 190 e 360.
- `src-tauri/src/main.rs` resolve o diretório da aplicação, inicializa SQLite e registra os comandos IPC e coordena o ciclo de vida dos serviços locais. `storage.rs` valida tipos e limites, migra o esquema e grava o conjunto atomicamente. Erros de leitura não autorizam sobrescrita.
- `src-tauri/migrations` contém SQL versionado. O esquema atual é o 17. A migração 017 só remove, se existirem, as tabelas de um módulo de arquitetura descartado antes do lançamento, que chegou a builds locais. Em `Store::open_desktop`, bancos dos esquemas 5 a 16 recebem uma cópia antes da migração, sem sobrescrever uma cópia anterior.
- `docs/adr` registra decisões e alternativas. Testes ficam junto aos módulos.

## Tarefas

A [ADR 077](docs/adr/077-tarefas.md) descreve a retenção por pasta. tasks.rs valida list_tasks e save_task. A migração 014 cria tasks e task_sessions. A versão da tarefa é conferida e incrementada na mesma transação da criação do turno. As sessões antigas mantêm seus vínculos, e a de maior ID é a atual. Tasks.tsx acompanha chat-change e TaskJira.tsx usa mcp_chat para o catálogo, jira_read para leituras e mcp_execute com confirmação nativa para publicações. jira_apply persiste o vínculo e o lote em transação única e devolve as chaves ignoradas pela validação. JiraTeam.tsx monta a JQL da equipe, descobre os colegas pelo accountId e pagina a lista remota sem gravá-la. TaskStatus.tsx deriva o filtro de status dos dados sincronizados ([ADR 085](docs/adr/085-equipe-e-status-jira.md)). O perfil MCP selecionado precisa ter permissão para cada ferramenta.

## Projetos e arquivos

Conforme a [ADR 048](docs/adr/048-atualizacao-arquivos.md), chat.rs emite `files-change` após resultados de ferramentas que podem alterar arquivos e no fim do turno. workspace.ts agrupa os eventos por projeto ativo. Explorer.tsx relê a árvore e a prévia sem remontar os componentes.

A [ADR 002](docs/adr/002-projetos.md) estabelece a autorização de diretórios. Em Rust, projects.rs implementa pick_project, list_projects, activate_project, favorite_project e remove_project. O seletor entrega o caminho diretamente ao backend. O frontend recebe id ou null se houver cancelamento. O catálogo retorna os projetos por acesso decrescente.

files.rs recebe id e caminho relativo em list_files, read_file, detect_git e open_external. Busca, leitura e inspeção Git usam tarefas bloqueantes fora da thread gráfica. platform.rs isola a abertura pelo Finder e editor de texto. O metadado gitdir de worktrees é reconhecido sem seguir o endereço externo.

Conforme a [ADR 056](docs/adr/056-edicao-arquivos.md), FileEditor.tsx carrega CodeMirror sob demanda. Preview mantém o texto original e o rascunho. O Rust verifica o conteúdo antes de substituir o arquivo e emitir files-change. A proteção de saída usa editor_dirty e não bloqueia escritas dos agentes.

Em React, workspace.ts gerencia seleção, recarga e erros. Projects.tsx contém cadastro, favoritos e lista. Explorer.tsx busca cada nível da árvore quando expandido e descarta respostas obsoletas. Document.tsx carrega a prévia sob demanda e separa leitura de Markdown e fonte. Code.tsx e editorSyntax.ts compartilham o realce do Lowlight e a paleta da [ADR 058](docs/adr/058-cores-do-editor.md). Consulte a [ADR 003](docs/adr/003-leitura.md).

## Processos e conversas

A [ADR 065](docs/adr/065-recuperacao-login.md) descreve o diagnóstico do histórico, o status de saída do PTY de configuração e o reenvio via manage_queue. O Rust valida a identidade do turno mais recente antes de recuperar a mensagem e os anexos.

A [ADR 028](docs/adr/028-controles-em-execucao.md) separa o modo do turno da preferência por agente. set_turn_mode valida a identidade da execução Claude no Rust. O controlador correlaciona cada confirmação com a solicitação e publica live_mode em list_sessions. O canal de aprovação permanece independente.

A [ADR 027](docs/adr/027-fila-chat.md) define a fila por conversa em chat.rs. Jobs serializa o recebimento e a transição entre turnos. send_message valida e inicia ou enfileira. list_sessions devolve prévias, pausa e ID do último turno. manage_queue remove uma pendência ou retoma o processamento. Quando o turno muda, o chat reconcilia a página recente para incluir o fim da resposta anterior.

A [ADR 037](docs/adr/037-voz.md) descreve a leitura por voz. Em src-tauri/src/voice, content.rs prepara o texto, queue.rs ordena e descarta falas, mod.rs guarda configurações e estado e provider.rs isola say, System.Speech e espeak-ng. O dispatch de chat.rs traduz o Turn normalizado nos eventos internos da voz. voice.ts e VoiceControls.tsx mostram o estado no cabeçalho e em Configurações e enviam voice_control e voice_save. O evento voice-state sinaliza mudanças.

O módulo dictation.rs captura a fala com os frameworks de áudio e reconhecimento de fala do macOS. useDictation.ts acompanha as prévias e insere o resultado no rascunho. Consulte a [ADR 015](docs/adr/015-ditado.md).

O modo `plan` de PermissionMode marca um turno de planejamento ([ADR 050](docs/adr/050-plano-opcional.md)). Ele nunca vale como preferência nem como troca durante o turno. A coluna `turns.plan` guarda a marca. O Claude roda com `--permission-mode plan`, e o pedido ExitPlanMode é recusado automaticamente, com o plano guardado num bloco `plan`. O Codex roda com sandbox `read-only` e `approvalPolicy` `never`. A aprovação no Chat envia uma nova mensagem.

redact.rs mascara segredos com formato reconhecível antes de chat.rs gravar prompt, título, blocos e erro. A [ADR 049](docs/adr/049-redacao-e-autoria.md) registra a regra e os limites.

A [ADR 004](docs/adr/004-conversas.md) registra o fluxo de execução. Em src-tauri/src/agents, process.rs resolve o caminho usando o shell de login e diretórios comuns, sem aceitar executáveis do frontend. claude.rs e codex.rs traduzem JSON em mensagens, atividades e pedidos de autorização. O driver consome stdout em uma fila limitada, drena stderr sem persistir diagnósticos brutos e solicita interrupção antes de encerrar o grupo do processo.

chat.rs gerencia um canal de controle por turno. Cada sessão pertence a um projeto, uma raiz e um agente. SQLite impede mais de um turno ativo na mesma sessão. O aplicativo grava texto e atividades normalizados, preserva o identificador oficial e notifica a janela por chat-change. O envio inicial e as decisões ocorrem por comandos Tauri específicos. Uma trava local evita que outra instância marque turnos em curso como interrompidos. Ao reiniciar, execuções incompletas ficam marcadas como interrompidas e não são reenviadas automaticamente.

Conforme a [ADR 090](docs/adr/090-diagramas-mermaid.md), Reading passa os blocos mermaid para Diagram.tsx, que carrega o Mermaid 13 e o layout ELK sob demanda e usa as cores do tema. readingActions.ts liga a leitura ao app: abrir arquivo e escrever no rascunho. diagramShared.ts reúne o que Diagram.tsx e o kit de páginas usam em comum.

Conforme a [ADR 091](docs/adr/091-paginas-show-page.md), o Broker de mcp/runtime.rs oferece show_page a cada turno. pages.rs valida, guarda em turn_pages, pede a verificação (`page-check`, `page_report`) e serve `borax-page://` com CSP próprio. PageFrame.tsx mostra as páginas no chat e verifica cada uma fora da vista. src/pagekit é compilado à parte em dist/pagekit.js.

Chat.tsx consulta as últimas 20 interações e atualiza o turno mais recente durante a execução. A renderização usa o mesmo componente Reading do visualizador. O histórico mostra o texto e os resultados de ferramentas disponíveis. A retomada usa o id oficial. A migração 004 fixa a subpasta da sessão. O Rust valida a pasta em cada envio. Textos e conteúdo extraído de documentos entram no prompt. Imagens seguem pelo adaptador do agente e ficam associadas ao turno no histórico.

## Terminal e Git

A [ADR 005](docs/adr/005-entrega.md) registra a solução. Terminal.tsx mantém as abas montadas e usa xterm.js com ajuste de tamanho. terminal.rs possui um PTY por aba e um canal de saída por processo, encerra o grupo em primeiro plano e libera os recursos ao sair. git.rs executa o Git sem terminal, com limite de 2 MiB por saída e 15 segundos por consulta.

A página Git segue a [ADR 116](docs/adr/116-pagina-git.md). git/work.rs lê branches, histórico e diferenças e executa as ações confirmadas, uma por vez, com os hooks do projeto. git/assist.rs prepara o texto para os agentes e usa o `gh` para pull requests. Em React, src/git/model.ts liga branches a tarefas e calcula a etapa de cada uma, sem depender da interface.

## Riscos a verificar

- O PATH gráfico pode esconder instalações do shell. Validar em Intel e ARM.
- Permissões, streaming e retomada variam por versão e modo. Ver [investigação](docs/CLI.md).
- Limitar filas e renderização de históricos, medir memória separadamente dos filhos e testar cancelamento com subprocessos.
- Tratar Markdown como entrada não confiável. Restringir IPC, links e arquivos. Nunca coletar credenciais ou registrar prompts em logs de diagnóstico.

## Anexos

Conforme a [ADR 068](docs/adr/068-anexos-enviados.md), attachments/display.rs separa a apresentação de documentos para get_turns e list_sessions. O reenvio acessa o histórico original.

O [leitor de documentos](docs/adr/067-documentos-no-chat.md) executa o binário com --borax-read-attachment antes de iniciar a aplicação. attachments/reader.rs supervisiona o processo, office.rs extrai texto estruturado e pdf.rs usa PDFKit e Vision. O seletor devolve arquivos e avisos separados.

A [ADR 030](docs/adr/030-imagens-chat.md) define a persistência das imagens no esquema 9. O histórico e a fila informam apenas a quantidade. ChatImages.tsx busca os bytes das miniaturas visíveis por get_chat_image. O Rust valida projeto, conversa, origem e posição. A visualização usa o conteúdo selecionado e dispensa acesso ao arquivo original.

A [ADR 059](docs/adr/059-imagens-respostas.md) estende esse fluxo às respostas. agents/outputs.rs coleta imagens, chat.rs salva os bytes em reply_images ao encerrar o turno e ChatImages.tsx usa a origem reply. O [download](docs/adr/060-baixar-imagem.md) passa por save_chat_image em attachments.rs, com destino escolhido no seletor nativo.

A [ADR 007](docs/adr/007-anexos.md) atualiza a seleção de anexos. O módulo attachments.rs separa a escolha explícita de um arquivo no macOS do acesso por caminho relativo no explorador.

## Device Lab

A [ADR 010](docs/adr/010-device-lab.md) registra a decisão. Em src-tauri/src/lab, browser.rs localiza e inicia o Chromium sem interface, com perfil temporário e CDP por pipe. emulation.rs valida o perfil e traduz os comandos de entrada. mod.rs mantém uma sessão por vez, aplica a emulação antes da navegação, restringe as requisições a endereços locais e transmite quadros, capturas e erros por canal. share.rs ([ADR 011](docs/adr/011-compartilhar-na-rede.md)) abre o proxy com token no IP privado do Mac e gera o QR Code para abrir a aplicação no celular. float.rs ([ADR 034](docs/adr/034-aparelho-flutuante.md)) abre a janela transparente `device` e desvia os quadros para ela. Com o Lab oculto e sem janela flutuante, o comando `screencast` pausa a transmissão sem encerrar a sessão. Após cinco minutos, DeviceLab.tsx encerra a sessão e reabre a URL na volta ([ADR 035](docs/adr/035-economia-device-lab.md)). state.rs ([ADR 109](docs/adr/109-login-entre-sessoes-do-lab.md)) leva cookies e armazenamento de uma sessão para a seguinte, só em memória.

A [ADR 111](docs/adr/111-lab-e-mcp-multiplataforma.md) descreve o suporte a macOS, Linux e Windows. os.rs concentra pastas, sorteio seguro e o encerramento de processos com os filhos. mcp/channel.rs abre o canal da ponte MCP em cada sistema.

Em src/device-lab, registry.ts contém os perfis de celulares e tablets, cada um com a própria moldura ([ADR 036](docs/adr/036-tablets.md)). DeviceFrame.tsx desenha a moldura, SettingsPanel.tsx ocupa o painel de contexto e DeviceLab.tsx controla a sessão. LabScreen.tsx repassa toque, teclado e rolagem nas duas janelas. FloatingDevice.tsx é o conteúdo da janela flutuante, escolhido em main.tsx pelo rótulo da janela. A escala visual fica separada do viewport lógico e do DPR.

## Identidade

A [ADR 008](docs/adr/008-borax.md) descreve a marca, os temas e a compatibilidade com o Dev Studio. Os tokens em src/tokens.css alimentam src/styles.css, src/chat.css e o terminal.

## Docker Monitor

As ADRs [025](docs/adr/025-iniciar-docker.md) e [026](docs/adr/026-parar-container.md) definem docker_action para iniciar o ambiente e iniciar ou parar containers. O mutex guarda o último contexto e socket consultados. Antes de executar a ação, o backend compara ambos com uma nova leitura e valida o ambiente ou o estado do container. O React suspende consultas durante a operação e atualiza a tabela ao terminar.

A [ADR 012](docs/adr/012-docker-monitor.md) registra a integração local. O comando docker_snapshot em src-tauri/src/docker.rs resolve o contexto, valida IDs e normaliza os resultados da CLI. Em src/docker.ts ficam o ciclo de consulta e o cálculo de duração. DockerMonitor.tsx usa o painel de contexto de App.tsx ou mostra os detalhes na própria área de leitura quando o painel está oculto.

## MCP

App.tsx inicia a [descoberta MCP](docs/adr/115-descoberta-mcp-inicial.md) por projeto. Connections.tsx compartilha atualizações em curso por agente e projeto. TaskJira.tsx mantém a disponibilidade do Jira enquanto o projeto estiver ativo.

origins.rs aplica a [prioridade por turno](docs/adr/069-prioridade-mcp.md) antes de criar a ponte. O IPC mcp_origins devolve somente nomes candidatos e mcp_rule grava a revisão do usuário.

A [ADR 016](docs/adr/016-mcp.md) descreve a fundação STDIO. Em src-tauri/src/mcp, config.rs valida e grava, client.rs negocia e descobre capacidades, mod.rs coordena processos e comandos por cadastro. src/mcp/McpManager.tsx usa mcp_servers, mcp_save, mcp_remove, mcp_connect, mcp_disconnect e mcp_refresh. O evento mcp-change sinaliza alterações assíncronas. A [ADR 017](docs/adr/017-mcp-agentes.md) descreve as fases 2 a 5. transport.rs resolve credenciais e restringe HTTPS. access.rs valida vínculos, regras e operações. runtime.rs expõe tools aos processos oficiais pelo canal local de channel.rs. ChatMcp.tsx prepara texto para revisão no compositor. O Explorer e o chat consultam o catálogo ativo e recebem eventos de atualização. O SQLite guarda vínculos e políticas, enquanto sessões remotas e atividade MCP ficam em memória.

## Resposta guiada

Os adaptadores Rust convertem pedidos de entrada para os campos definidos em agents/questions.rs. Chat.tsx encaminha o contrato ao ReplyForm.tsx sem interpretar o conteúdo. reply_turn valida a resposta antes de devolvê-la ao processo do turno. Consulte a [ADR 019](docs/adr/019-perguntas-estruturadas.md).

## Continuidade e servidores locais

A [ADR 020](docs/adr/020-continuidade.md) descreve a persistência por agente, o fluxo incremental do chat e o ciclo das telas. Em `src-tauri/src/servers.rs`, `dev_servers` associa portas ao grupo iniciado por `dev_script`. O comando `dev_logs` devolve a saída recente da instância. Os controles ficam na modal do Device Lab em `src/device-lab/ServerList.tsx`, com filtro pelo projeto ativo. A [ADR 062](docs/adr/062-servidores-device-lab.md) descreve o isolamento das instâncias e a escolha de portas.

A [ADR 063](docs/adr/063-ambiente-device-lab.md) detalha o ambiente por projeto. Em `src-tauri/src/servers/catalog.rs`, `dev_catalog` descobre aplicações, `dev_link` gerencia pastas autorizadas pelo seletor nativo e `dev_save` salva escolhas em SQLite. A consulta de portas é independente da varredura de arquivos. O hook `useEnvironment.ts` coordena a fila e confere o grupo de cada instância antes de abrir a URL.

A [ADR 113](docs/adr/113-jira-mcp-agentes.md) descreve a descoberta de servidores Jira em Tarefas. mcp/jira.rs consulta os processos isolados dos agentes. access.rs encaminha as operações aprovadas e tasks.rs preserva a identidade da demanda durante a troca explícita de conexão.

## Cadastro MCP global

O resumo em Access.tsx aplica as regras do vínculo ao catálogo da conexão para cada agente. A autorização continua em access.rs e runtime.rs, conforme a [ADR 066](docs/adr/066-acesso-ferramentas-mcp.md).

A [ADR 021](docs/adr/021-mcp-global.md) descreve o esquema 8. O comando mcp_link recebe o estado de habilitação ou as configurações locais. A gestão consulta todos os vínculos, enquanto o Rust filtra os habilitados antes de resolver conexões, oferecer ferramentas e autorizar chamadas. A troca de projeto não cria servidores.

## Atividade do turno

A [ADR 044](docs/adr/044-atividade-bori.md) define os metadados opcionais produzidos por agents/activity.rs e o relógio do turno. A migração 010 acrescenta finished_at. O início vem de turns.created_at. TurnProgress.tsx reúne os blocos de cada ação, controla o relógio e escolhe a frase e a pose juntas.

## Subagentes

Conforme a [ADR 045](docs/adr/045-subagentes.md), agents/workers.rs associa eventos de delegação ao turno no Rust e guarda estados e ações no campo opcional worker dos blocos. Os identificadores usados para roteamento ficam em memória. TurnProgress.tsx trata a lista separadamente da contagem das ferramentas e prioriza decisões e perguntas. O histórico anterior continua legível.

## Central de Alterações

A [ADR 046](docs/adr/046-central-alteracoes.md) descreve a comparação por turno. chat.rs registra sobreposição durante a criação do turno e envolve a execução do CLI com capturas em review.rs. A migração 011 guarda resumos e textos alterados. O histórico normal carrega apenas o resumo. O React usa list_reviews, review_files e review_diff para aprofundar a consulta. A revisão é somente para leitura. A preferência global hideChanges controla o painel e o contexto React do chat, sem interferir na captura local. review_message_preview e review_message usam a mesma representação e recusam um envio se ela tiver mudado. As sugestões usam o adaptador oficial numa pasta temporária, com turno separado. Changes.tsx preserva o chat montado e usa diálogos nativos de HTML para comparação e prévia de mensagem.

A [ADR 078](docs/adr/078-historias-jira.md) trata do status remoto. A migração 015 limpa marcações de conclusão locais em demandas importadas e cria task_time. TaskWork.tsx monta o contexto da conversa e JiraWorkflow.tsx prepara a criação com referência à história.
