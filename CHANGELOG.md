# Histórico

## 1.4.9 · 30/12/2026

- [Interface em português e inglês](docs/adr/118-idioma-da-interface.md). Em **Configurações → Idioma**, escolha Automático, Português ou English. A troca vale na hora e inclui mensagens, datas, notificações, diálogos e o ditado. Conversas, tarefas e respostas dos agentes não são traduzidas.

- [Autorizações de ferramentas MCP](docs/adr/117-autorizacoes-mcp.md) no Codex e no Claude Code. Corrigido o erro “Interação não suportada pelo BÓRAX” ao pedir o envio de um e-mail.

- Pedidos de autorização em linguagem comum. O e-mail aparece como prévia, com destinatários, assunto, mensagem e anexos, e o botão **Enviar e-mail**. O que é técnico fica em **Ver detalhes**.

- Vários pedidos ao mesmo tempo entram em uma fila e não encerram mais a conversa.

- **Permitir nesta conversa** para rascunhos, marcadores e leitura. Enviar e apagar continuam pedindo confirmação a cada vez.

- Formulários e links pedidos por servidores MCP aparecem na conversa. Pedidos de senha ou chave são recusados.

## 1.4.8 · 30/12/2026

- [Versionamento Git](docs/adr/116-pagina-git.md) no menu Desenvolvimento, no lugar da aba do Contexto. Encontra a branch de cada tarefa pelo código, link ou mensagem colada, mostra o que falta para subir e reúne commit, histórico, branches, pull requests, ajuda dos agentes e cópias isoladas. Os detalhes da tarefa mostram a branch e os commits dela.

- No menu Desenvolvimento, o item MCP agora se chama **MCP Plugins**, também no título da tela e nos avisos.

- O BÓRAX [identifica conexões MCP em segundo plano](docs/adr/115-descoberta-mcp-inicial.md) ao restaurar ou abrir um projeto. Em Tarefas, Jira e Nova tarefa têm a mesma altura.

- Corrigida a falha “Lista ausente na resposta do Jira” nas buscas que usam `issues.nodes`. A importação e a lista da equipe agora leem também a paginação por `pageInfo`. [ADR 114](docs/adr/114-importacao-jira.md).

- Em Tarefas, o botão com a logo do Jira aparece somente quando o BÓRAX detecta uma conexão MCP compatível no projeto.

- [Importação do Jira](docs/adr/114-importacao-jira.md) com consulta automática de conta e site, progresso por etapa e nova tentativa no mesmo projeto. A Central exibe os resultados sem filtros anteriores de tipo e status.

- Tarefas encontra servidores Jira compatíveis no BÓRAX, Claude Code e Codex. A importação usa a sessão MCP escolhida e não requer serviço próprio. [ADR 113](docs/adr/113-jira-mcp-agentes.md).

## Site · 29/12/2026

- Link para o site no topo do README e na seção Sobre do repositório.

- [Página do BÓRAX](https://zigtecnologia-web.github.io/borax/) com destaques, capturas do projeto fictício Trilhas e instaladores para macOS, Windows e Linux ([ADR 112](docs/adr/112-site-borax.md)).

## 1.4.7 · 29/12/2026

- [Device Lab e MCP no Linux e no Windows](docs/adr/111-lab-e-mcp-multiplataforma.md): o Lab abre o Chromium, baixa o navegador de teste e compartilha pelo QR Code, e os agentes recebem as ferramentas MCP e as páginas. Windows e Linux continuam experimentais. O WebKit de teste e o Simulador do iOS continuam só no macOS.

## 1.4.6 · 29/12/2026

- Fotos e vídeos do Device Lab já vêm com [Incluir moldura do dispositivo](docs/adr/061-exportar-moldura.md) marcado. Os avisos do Lab, como "Vídeo salvo.", somem sozinhos em vez de ficar na tela.

- [Velocidade do vídeo](docs/adr/110-velocidade-do-video.md): antes de gravar no Device Lab, escolha 1x ou 2x. Em 2x, o MP4 salvo tem metade da duração, sem perda de qualidade.

- [Login mantido no Device Lab](docs/adr/109-login-entre-sessoes-do-lab.md): comparar aparelhos, trocar um deles, mudar o motor ou voltar ao Lab não desloga mais a aplicação. **Encerrar sessão** apaga o login.

- O [teclado virtual](docs/adr/083-ambiente-teclado-console.md) do Device Lab centraliza as letras, alterna números, símbolos e maiúsculas e digita em campos com máscara, como CPF. Fotos e vídeos com moldura mostram as teclas.

- Fotos e vídeos do Device Lab com moldura usam [fundo preto](docs/adr/061-exportar-moldura.md) ao redor do aparelho.

- [Visualizador de código](docs/adr/108-visualizador-de-codigo.md): arquivos de código abrem com números de linha e **Buscar** (⌘F), sem substituir. **Editar** continua com buscar e substituir.

## 1.4.5 · 27/12/2026

- [Notificações do sistema](docs/adr/107-notificacoes-nativas.md): com o BÓRAX em segundo plano, o macOS, o Windows e o Linux avisam quando um agente pede aprovação ou faz uma pergunta, termina uma resposta ou falha. Clicar na notificação volta para a conversa. No macOS, o ícone no Dock mostra quantos pedidos aguardam você. Escolha os avisos em **Configurações → Notificações**.

- [Menu recolhido em ícones](docs/adr/106-menu-recolhido-em-icones.md): ao ocultar a navegação, o menu lateral fica como uma faixa estreita com os ícones das páginas. Passe o mouse para ver o nome. O seletor **Página** do cabeçalho deixa de existir.

- [Vídeos no chat](docs/adr/105-videos-como-arquivo-de-trabalho.md): o clipe aceita MOV, MP4, WebM, MKV e AVI de até 2 GiB. O vídeo não vai para o modelo: o BÓRAX copia o arquivo para anexos/ na pasta da conversa e o agente recebe o caminho para editá-lo, por exemplo com ffmpeg.

- [Conexões](docs/adr/074-abas-de-conexoes.md) mantém as abas BÓRAX, Claude e Codex visíveis em instalações sem servidores MCP cadastrados. Selecione um projeto para consultar os agentes.

## 1.4.4 · 27/12/2026

- [Dica padrão](docs/adr/104-dicas-padrao.md): todo botão só com ícone mostra o nome ao passar o mouse, com o mesmo visual em toda a interface, nas cores do tema.

- [Ícone de atualizar](docs/adr/103-icone-de-atualizar.md): em toda a interface, o ícone gira até a atualização terminar.

- A tela de nova conversa centraliza o Bori e os textos e deixa de mostrar as sugestões de pergunta.

- [Logos dos agentes](docs/adr/102-logos-dos-agentes.md): o Claude Code e o OpenAI Codex aparecem com o símbolo das suas marcas nas respostas, no seletor de agente e na configuração.

- [Barras de rolagem](docs/adr/101-barras-de-rolagem.md) finas, discretas e no tom da cor primária do tema.

- [Botão de fechar padronizado](docs/adr/100-botao-fechar.md): todo botão de fechar mostra só o ícone X, com o nome no passar do mouse. As listas clicáveis (Início, Projetos) ganham cantos arredondados e respiro ao passar o mouse. O Início passa a dizer "Seja bem-vindo ao BÓRAX".

- [Seletor de conversas com pesquisa](docs/adr/099-seletor-de-conversas.md): o histórico deixa de ser uma lista simples. Cada conversa mostra o título e, abaixo, o agente, a situação e a data. A lista é separada em em andamento, recentes e encerradas, tem busca sem acentos e pode ser usada pelo teclado.

- [Abas de conversa](docs/adr/098-abas-de-conversa.md): em Conversas, abra até seis conversas do projeto em abas e acompanhe o estado de cada uma (processando, aguardando decisão, com erro ou resposta nova). Trocar de aba mantém o rascunho. Fechar a aba não encerra a conversa.

- O README exibe a logo com o Bori nos temas claro e escuro e oferece o download do vídeo junto ao player do GitHub.

- O [README](README.md#instalação-no-macos) explica como instalar a versão Universal no macOS e conferir a arquitetura.

## 1.4.3 · 27/12/2026

- O aplicativo e o guia passam a consultar as [releases de borax](https://github.com/Zigtecnologia-web/borax/releases).

- [Atualizações assinadas](docs/adr/097-atualizacoes.md) na distribuição 1.4.3. O cabeçalho avisa sobre novas versões, acompanha o download e confirma a instalação depois de reiniciar.

- O README apresenta o BÓRAX com o Bori e a demonstração em vídeo. O [guia completo](docs/GUIA.md) reúne as instruções de uso.

- [Releases pelo GitHub Actions](docs/adr/096-releases.md) com DMG universal, instalador Windows x64, pacote Debian amd64 e somas SHA-256 para novas tags da master.

- Página do projeto: uma pasta com repositórios Git só nas subpastas (por exemplo `api/` e `front/`) mostrava "Sem repositório Git". Agora a página mostra a branch, as alterações e o último commit de cada repositório, e procura o CI nas mesmas subpastas.

- [Página do projeto](docs/adr/095-pagina-do-projeto.md): clicar num projeto mostra o que ele é (descrição, tecnologias, linguagens, comandos, versão e Git), o **Harness de IA** (instruções e tokens, o que cada agente enxerga, permissões, hooks, MCP, verificações e CI, com placar em ordem, atenção e faltando) e as conversas e tarefas. Tudo lido localmente, sem rede, sem executar nada e sem mostrar segredos.

- [Barra lateral só com favoritos](docs/adr/094-sem-recentes-na-barra.md): a lista de Recentes saiu do menu, porque o Início já retoma o último projeto e Projetos mostra todos.

- [Início para continuar, Projetos para administrar](docs/adr/093-inicio-continuar.md): sem projetos, o Início mostra só **Criar meu primeiro projeto**. Com projetos, mostra **Continue de onde parou**, com o projeto, as últimas conversas, **Nova conversa** e as tarefas em aberto. O app abre no Início. Conversas e Tarefas sem projeto mostram apenas **Ir para Projetos**, e o "Acesso rápido" saiu.

- [Criar projeto só com o nome](docs/adr/092-criar-projeto-sem-dialogo.md): **Novo projeto** pede apenas o nome e cria a pasta em Documentos › BÓRAX, sem janela de pastas. Se o nome já existir, um botão abre o projeto existente. **Criar em outro local…** mantém a escolha da pasta. Nomes iniciados por ponto são recusados e o limite do nome segue o do disco.

- [Diagramas Mermaid](docs/adr/090-diagramas-mermaid.md): enquanto a resposta escreve o diagrama, aparece um quadro "Gerando diagrama…" no lugar do código Mermaid. Corrigido o código que piscava ao clicar ou rolar a tela: o Markdown recriava os componentes a cada renderização e o diagrama era redesenhado do zero; agora os componentes são fixos e os desenhos prontos ficam em cache. Clicar numa caixa destaca ela, as setas e as caixas ligadas, e esmaece o resto.

- [Páginas na resposta](docs/adr/091-paginas-show-page.md): os agentes ganham a ferramenta `show_page` para mostrar diagramas, sequências, gráficos e comparações dentro da resposta. A página roda isolada, sem rede e sem scripts do agente, e é desenhada fora da vista antes de aparecer: com caixas demais, texto cortado, pouco contraste ou cores fixas, ela volta ao agente com o que corrigir.

- Diagramas Mermaid: ampliar em tela cheia com zoom, copiar o código e salvar como SVG ou PNG. Caixas com caminho de arquivo abrem o arquivo. Diagramas densos, pequenos ou com pouco contraste mostram uma dica, e no chat um botão pede o ajuste ao agente. Um diagrama inválido mostra o erro e pode pedir a correção. Os agentes recebem orientação para responder com diagramas legíveis.

- [Diagramas Mermaid](docs/adr/090-diagramas-mermaid.md) no chat e na leitura de Markdown: os blocos ```` ```mermaid ```` viram diagramas com layout ELK, nas cores do tema claro ou escuro. Um fluxograma largo demais é redesenhado de cima para baixo. Um botão mostra o código, e um diagrama inválido continua legível como código.

- [Anel de contexto](docs/adr/089-anel-de-contexto.md) ao lado do botão de enviar, no lugar da faixa com barra de progresso. O clique abre um painel com o uso, os tokens livres, o limite, o tempo da conversa e as ações de compactar e recomeçar. As mensagens enviadas aparecem em um balão cinza arredondado.

- [Tema escuro baseado no werk](docs/adr/088-tema-escuro-werk.md): cinzas neutros (#262626, #303030, #383838) no lugar dos tons arroxeados, com o mesmo lilás do BÓRAX. O contorno de foco ficou mais suave em toda a interface.

- O campo de mensagem tem uma borda discreta (#3c3c3c no tema escuro) e uma sombra leve puxada para baixo.

- O campo de mensagem usa o mesmo fundo #303030 da conversa no tema escuro (`--chat-composer`). Ferramentas, Agente, Modelo, Permissões e Planejar mostram só o ícone. Ao passar o mouse, ou ao chegar pelo teclado, um tooltip mostra o nome e a escolha atual. Ao clicar, a lista mostra as opções com a selecionada marcada.

- A área de Conversas tem fundo #303030 no tema escuro (`--chat-background` em tokens.css). No tema claro o fundo continua o mesmo.

- [Tipografia no estilo do werk](docs/adr/087-tipografia-werk.md): a Inter usa as variantes `cv11` e `ss01` com suavização antialiased, e o código passa à fonte monoespaçada do sistema (SF Mono). A logo BÓRAX mantém o desenho de antes.

- O BÓRAX [reabre o último projeto](docs/adr/086-retomar-projeto.md) ao iniciar e reconecta, em segundo plano e sem nova confirmação, os servidores MCP já aprovados naquele projeto. O mesmo vale ao trocar de projeto: cada um volta com os servidores dele. Se o destino de um servidor mudar, a confirmação volta a ser pedida. Desconectar à mão desliga a reconexão automática naquele projeto.

- Os filtros de Status e Épicos em Tarefas têm busca interna, sem acento e sem caixa, com foco ao abrir. O de épico virou um menu de escolha única que busca pela chave ou pelo título. Pessoa, aba, tipo, épico, origem e agente ficam guardados por projeto (como já acontecia com o status) e continuam ao sair e voltar para Tarefas.

- Tarefas lista o envolvimento de cada pessoa: Minhas e cada colega mostram as demandas atribuídas a ela ou reportadas por ela (JQL `assignee OR reporter`; a sincronização local também traz as que você reportou). Os cartões mostram as fotos do relator e do responsável, completadas por getPeopleInfo com cache por accountId; as iniciais aparecem só quando a pessoa não tem foto, e o círculo fica vazio enquanto a foto carrega. A faixa começa por Todos, seguida de Minhas. Novos filtros de tipo (Histórias e Tarefas) e de épico, na JQL remota e na lista local; o épico vem do campo parent de nível 1 e é herdado pelas subtarefas na sincronização.

- A faixa da equipe em Tarefas mostra as fotos, inclusive em Minhas. A busca v2 do Jira não envia avatarUrls, e agora as fotos são buscadas com getPeopleInfo, como na sincronização. A equipe também não aparecia quando a página abria antes de o servidor MCP conectar: a busca memorizava a visão compacta, que não traz o accountId. Agora isso só é memorizado com a ferramenta no catálogo, e a equipe é carregada de novo após cada sincronização.

- [Equipe e status do Jira](docs/adr/085-equipe-e-status-jira.md) em Tarefas. Uma faixa com fotos alterna entre Minhas, Todos e cada colega. As demandas dos outros são consultadas no Jira em tempo real, com rolagem infinita e detalhes somente leitura. Um novo filtro de status mostra os status do fluxo, agrupados por categoria. A Central atualiza o Jira a cada 5 minutos e ao voltar para a janela, mostra a hora da última atualização e ignora só a demanda inválida em vez de descartar o lote.

- Device Lab com [motor WebKit](docs/adr/082-webkit-e-simulador.md), o do Safari, além do Chromium, com download do WebKit de teste. Os perfis iOS abrem a página no Safari do Simulador do iOS quando o Xcode está instalado.

- [Ambiente, teclado virtual e console](docs/adr/083-ambiente-teclado-console.md): modo escuro, movimento reduzido, rede lenta ou offline, CPU lenta, idioma, fuso, localização e tamanho do texto. O teclado virtual abre ao focar um campo e encolhe a página. O console mostra erros, avisos e falhas de rede da página.

- [Mais notebooks e comparação](docs/adr/084-notebooks-e-comparacao.md): MacBook Pro 14″ e notebooks Windows HD e Full HD, com escalas de tela. A janela do navegador mostra a URL e pode ser redimensionada pelo canto. Três aparelhos lado a lado espelham rolagem e navegação. Um aparelho novo não exige mudança no Rust.

- O Device Lab simula o [MacBook Air M1](docs/adr/081-notebook-device-lab.md), no grupo Notebooks. A página roda como desktop em 1440 × 900 com DPR 2, sem toque e sem rotação. No modo navegador ficam de fora a barra de menus do macOS e a do Safari. A moldura tem tampa, câmera e base de alumínio, também na exportação e na janela flutuante.

- O painel de detalhes da tarefa deixa de ter o bloco Conversa (abrir conversa, objetivo, agente e Nova conversa). Cada história do Jira ganha no cartão um botão discreto que abre uma conversa nova com o rascunho "Analise essa história e me traga um parecer." e os dados da história. Subtarefas e tarefas locais não têm o botão.

- A descrição da tarefa na Central aparece formatada: negrito, listas, títulos e links do Markdown são renderizados em vez de mostrar os asteriscos. As quebras de linha simples vindas do Jira são preservadas, e o texto fica num bloco com tipografia própria do painel.

- O cartão de uma demanda do Jira reserva a direita para o status oficial. A indicação de revisão aparece junto ao agente da conversa.

- A [Central](docs/preview/historia-jira.png) distingue quem reportou a demanda e quem recebeu a atribuição. Cada pessoa tem foto ou iniciais.

- A [Central](docs/preview/historia-jira.png) mostra o nome e a foto pública do responsável por cada história e subtarefa do Jira, com iniciais quando a foto está indisponível.

- Histórias e subtarefas seguem o status do Jira. A migração remove as marcações locais de conclusão dos itens importados. A Central mostra responsáveis, progresso, conversas e horas locais. Cada criação ou transição no Jira exige revisão.

- [Filtros de Tarefas](docs/preview/filtros-1360.png) com foco único ao redor da busca, altura uniforme de 36 px e seletores de mesma largura. Na [janela estreita](docs/preview/filtros-850.png), a busca ocupa a primeira linha.

- [Sincronização de tarefas](docs/adr/077-tarefas.md) por projeto. A Central carrega as páginas de demandas em lote, fecha a janela e atualiza a lista ao reabrir. Consultas Jira já permitidas dispensam o diálogo do Inspector.

- [Projetos do Jira](docs/preview/jira-projetos.png) em Tarefas. A lista mostra nome e sigla, permite busca sem acentos e carrega outras páginas sob demanda. Perfis sem ferramenta de listagem ainda podem informar a sigla.

- Corrigida a consulta de conta, sites e demandas no Jira. A Central aceita o formato `data.accountId` e `data.resources[].cloudId` observado no MCP Atlassian v2 e mantém o formato anterior.

- [Central de tarefas](docs/PLANO-TAREFAS.md) com checklist, planejamento, filtros, vínculo a conversas e integração manual com Jira via MCP. O SQLite passa ao esquema 14. A integração foi testada com respostas simuladas.

- [Autorizar pelo BÓRAX](docs/adr/076-autorizar-conexoes-dos-agentes.md): nos detalhes de uma conexão do agente sem autorização, **Autorizar** roda o login oficial do Codex no navegador, e **Abrir claude.ai** ou **Abrir ChatGPT** leva à página de conectores, com **Verificar** em seguida.

- [BÓRAX prevalece](docs/adr/075-borax-prevalece.md): sai **Usar no chat** e a opção **Manter conta separada**. Com o servidor do BÓRAX conectado, vale o dele. Desconectado, vale a conexão do agente. Exceções salvas antes deixam de valer.

- [Abas de conexões](docs/adr/074-abas-de-conexoes.md): Conexões separa BÓRAX, Claude e Codex em abas, com cada conexão em um cartão de mesmo tamanho com logo e nome. A lupa da busca volta a ficar alinhada ao texto.

- [Lista de serviços](docs/adr/073-lista-de-servicos.md): Conexões ganha busca, filtros e uma linha por serviço. **Usar no chat** substitui **É outra conta**, e a conexão do agente volta ao chat enquanto o servidor equivalente do BÓRAX estiver desconectado.

- [Conexões enxutas](docs/adr/072-conexoes-enxutas.md): a tela consulta os agentes sozinha, mostra o logo de cada serviço e resume os detalhes em uma linha por agente.

- [Conexões dos agentes](docs/adr/071-conexoes-dos-agentes.md): a tela MCP mostra também os conectores do claude.ai, os servidores do Claude Code e do Codex e os apps do ChatGPT, agrupados por serviço. No chat, o botão **Ferramentas** resume o que o agente recebe. O Codex passa a suspender apps equivalentes aos do BÓRAX.

- [MCP simplificado](docs/adr/070-mcp-simples.md) com acesso de Claude e Codex na tabela e configurações técnicas em Avançado.

- [Prioridade MCP no chat](docs/adr/069-prioridade-mcp.md) com suspensão de origens duplicadas, confirmação de contas distintas e identificação da origem nas atividades.

- [Anexos enviados](docs/adr/068-anexos-enviados.md) aparecem pelo nome na conversa e na fila. A pergunta fica visível e o agente continua recebendo o texto extraído.

- [Anexos de documentos](docs/adr/067-documentos-no-chat.md) no chat para XLSX, XLS, ODS, CSV, DOCX, PPTX e PDF, com reconhecimento de texto nas páginas digitalizadas. Uma falha individual mantém os anexos válidos.

- A tela MCP [separa conexão de acesso no chat](docs/adr/066-acesso-ferramentas-mcp.md) e mostra quantas ferramentas cada agente pode usar com e sem aprovação.

- [Recuperação de login](docs/adr/065-recuperacao-login.md) no chat e em Agentes para Claude Code e Codex. O reenvio exige confirmação e preserva a fila pausada.

- A interface usa sempre a densidade Minimalista. A seção Densidade saiu de Configurações.

- O Device Lab usa localhost ao abrir automaticamente um servidor detectado em [::1], preservando a porta.

- A modal de servidores do Device Lab mantém o cabeçalho fixo e [alterna entre Iniciar e Parar](docs/adr/064-controle-servidores.md) em cada aplicação. O botão Adicionar aplicação foi removido. A abertura de URLs e o início do ambiente ficam na tela principal do Device Lab. O novo ícone mostra três servidores empilhados.

- O [ambiente do Device Lab](docs/adr/063-ambiente-device-lab.md) descobre aplicações em subpastas, vincula outros repositórios e lembra scripts, portas, ordem de início e aplicação a abrir.

- Removida a página Servidores do menu e do seletor de páginas. O gerenciamento continua disponível na modal do Device Lab.

- O [Device Lab](docs/adr/062-servidores-device-lab.md) inicia servidores do projeto em portas livres e abre a nova URL. O botão ao lado da URL permite consultar logs, abrir, reiniciar e parar instâncias. Servidores externos ficam protegidos contra encerramento pelo painel.

- No Device Lab, os botões de captura e gravação ficam juntos. O aviso “Captura salva.” desaparece após 3 segundos.

- No Device Lab, escolha [incluir a moldura do dispositivo](docs/adr/061-exportar-moldura.md) ao capturar um PNG ou gravar um MP4.

- O [tema claro](docs/adr/008-borax.md) usa fundo bege suave e o mesmo tom creme no menu e na área de Arquivos. A aparência escura permanece igual.

- [Baixar imagem](docs/adr/060-baixar-imagem.md) salva o original pela galeria ou pela janela de visualização. A tecla **0** substitui o botão **Ajustar**.

- As respostas do Claude Code e do Codex agora exibem [imagens em uma galeria](docs/adr/059-imagens-respostas.md), com ampliação e cópia no histórico local.

- Ao clicar em **Editar**, o código mantém as cores, o fundo e a tipografia da prévia. Veja a [ADR 058](docs/adr/058-cores-do-editor.md).

- O cabeçalho deixa de repetir os atalhos de Conversas e Device Lab. Ambas as páginas continuam disponíveis no menu principal e no seletor **Página**.

- A árvore e a busca ocultam arquivos com prefixo `._` até marcar **Mostrar itens ignorados**. Arquivos como `.env`, `.gitignore` e `.htaccess` continuam visíveis.

- **Editar** abre um editor com busca, realce e salvamento por ⌘S. O agente pode continuar sobre o conteúdo salvo. Alterações externas durante a edição preservam o rascunho. Veja a [ADR 056](docs/adr/056-edicao-arquivos.md).

- Na prévia, **Fechar arquivo** substitui **Projetos** e **Abrir no editor**. O projeto continua ativo.

- O Device Lab exibe o QR Code apenas na [modal de compartilhamento](docs/adr/054-modal-qr-device-lab.md). O botão da barra reabre a modal com o mesmo link e as opções **Copiar link** e **Parar**.

- O Device Lab oferece molduras Realista, Minimalista e Somente tela, com acabamentos por aparelho e sombra na janela destacada. Veja a [ADR 053](docs/adr/053-molduras-device-lab.md).

- A barra de status do Device Lab acompanha a hora local do Mac no painel e na janela destacada. O iPad também mostra a data atual.

- O Device Lab grava a aplicação em MP4 após confirmação e mostra o tempo no próprio botão. Veja a [ADR 052](docs/adr/052-video-device-lab.md).

- Os botões de ícone do Device Lab e da janela flutuante exibem dicas ao passar o ponteiro ou navegar pelo teclado. Esc fecha a dica.

- No Device Lab, o mesmo botão abre a aplicação e encerra a sessão, inclusive durante o carregamento.

- Removida a integração OpenCode do Terminal e do MCP. As permissões de Claude Code, Codex CLI e Inspector continuam independentes. Veja a [ADR 051](docs/adr/051-perfis-mcp.md).

- Vídeo de apresentação do BÓRAX, com exemplo ilustrativo, trilha original, capa e legenda para publicação.

- O botão **Planejar**, opcional e por conversa, pede ao agente um plano sem alterar arquivos. O plano aparece num cartão editável, e **Aprovar e executar** envia a versão aprovada como nova mensagem. O esquema 12 marca os turnos de planejamento. Veja a [ADR 050](docs/adr/050-plano-opcional.md).

- O histórico mascara segredos com formato reconhecível, como chaves de API, tokens Bearer, chaves privadas e atribuições como `password=`, antes de gravar o prompt, o título, as respostas e os erros. O texto enviado ao agente não muda. Veja a [ADR 049](docs/adr/049-redacao-e-autoria.md).

- A Central de Alterações marca como **Autoria incerta** os arquivos alterados no turno sem edição registrada pelo agente. Revisões anteriores não recebem a marca.

- Atualizamos o [guia de uso](docs/GUIA.md) e a [especificação funcional](docs/SPEC.md) com as telas, os limites e os fluxos do BÓRAX. A [proposta inicial do Dev Studio](docs/SPEC-v1.md) continua disponível para consulta.

- Em Conversas, os nomes e caminhos ficam alinhados ao lado das pastas. Os itens ganham cantos arredondados ao passar o mouse e há mais espaço antes dos botões de projeto.

- No Docker Monitor, os botões Iniciar e Parar têm a mesma largura e ficam alinhados à direita da coluna Estado.

- Projetos, Arquivos e Alterações usam o mesmo ícone de pasta aberta quando não há projeto cadastrado ou aberto.

- A aba Arquivos atualiza as pastas abertas, a busca e a prévia quando o agente cria ou edita arquivos. A seleção e o modo de leitura são preservados. Veja a [ADR 048](docs/adr/048-atualizacao-arquivos.md).

- A seleção de modelo persiste por agente ao navegar, criar conversas e reiniciar o BÓRAX. Se o catálogo não confirmar a escolha, o envio aguarda uma ação do usuário. Veja a [ADR 047](docs/adr/047-selecao-modelo.md).

- A aba Git mostra o nome do projeto e o estado “Sem repositório Git” ou “Git apenas em subpastas” no mesmo formato de Atividade.

- A Central de Alterações passou a ser somente para leitura. Removemos a reversão de arquivos e adicionamos **Mostrar Alterações** em Configurações → Contexto. A opção oculta a aba e os atalhos do chat sem interromper o histórico local.

- Alterações identifica o pedido de cada revisão, inclusive no histórico. Arquivos criados e excluídos abrem em uma coluna. A comparação de edições usa uma coluna com realce de sintaxe, adições em verde e remoções em vermelho. Nomes e linhas longas se ajustam à largura do painel e da revisão, sem rolagem horizontal. A lista abre o código diretamente e só exibe ações aplicáveis.

- Revisões sem arquivos deixaram de aparecer no chat e na aba Alterações, inclusive as parciais do histórico. Criar ou excluir um arquivo vazio continua visível.

- A Central de Alterações reúne as mudanças observadas por conversa e execução, inclusive sem Git. O chat abre a revisão no painel direito. O comparador destaca as diferenças e a sugestão de mensagem de commit tem prévia do envio ao agente. Veja a [ADR 046](docs/adr/046-central-alteracoes.md).

- O Bori informa quantos subagentes estão trabalhando no turno. A lista expansível mostra ações, conclusões, interrupções, falhas e resultados sem confirmação. Veja a [ADR 045](docs/adr/045-subagentes.md).

- O Bori acompanha leituras, buscas, edições, comandos, testes, verificações e respostas conforme os sinais dos agentes. O chat mostra o tempo total do turno e reúne detalhes e resultados em uma lista expansível. A migração preserva uma cópia do banco anterior. Veja a [ADR 044](docs/adr/044-atividade-bori.md).

- Documentadas oito propostas no [plano de produto](docs/PLANO-PRODUTO.md), com etapas e critérios de aceite para o [acompanhamento pelo Bori](docs/PLANO-BORI.md).

- No chat, o texto acompanha a pose do Bori com “Pensando” ou “Trabalhando”. Os três pontos se movem em sequência e ficam estáticos com movimento reduzido. Veja a [ADR 033](docs/adr/033-poses-bori.md).

- As opções de voz se expandem e recolhem suavemente ao alternar Habilitar voz. As linhas dos interruptores ganharam mais espaço e cantos arredondados. Desligar a voz logo após ajustar o volume ou a velocidade preserva os ajustes e mantém a voz desligada.

- Configurações ganhou interruptores em Mascote, Agentes e Voz. Densidade usa os mesmos botões de escolha de Tema. Veja a [ADR 043](docs/adr/043-interruptores.md).

## 1.4.0 · 19/12/2026

- **Primeiro uso sem configuração.** Quando nenhum agente está pronto, o Início mostra o cartão **Conecte um agente para começar**. Cada agente tem um botão com o próximo passo: **Instalar**, **Atualizar** ou **Entrar**. O BÓRAX mostra o comando oficial antes de executar e acompanha a saída na própria janela. Os instaladores oficiais não precisam de Node nem de Homebrew. O login abre o navegador. Ao terminar, o app verifica de novo sozinho. Um agente basta.
- A tela Agentes mostra versão, origem da conta e cópias duplicadas do CLI. Versões abaixo da testada recebem a recomendação de atualizar. Versões sem as opções exigidas pedem atualização antes de conversar.
- O BÓRAX encontra um CLI instalado com o app aberto. Ao voltar para a janela ou clicar em Verificar novamente, ele relê o shell. Também procura nas pastas do nvm, fnm, asdf e mise e ignora scripts do npm quando falta o Node.
- Proxy, Bedrock, Vertex e chaves de API exportadas no perfil do shell passam a valer nos agentes. As chaves ficam só em memória e podem ser desligadas em Configurações → Agentes.
- Erros dos agentes viram mensagens com a próxima ação: sessão expirada, limite do plano, conta sem acesso, falta de rede, CLI incompatível e Node ausente. O texto original fica em Detalhes técnicos.
- Um ponto ao lado de Agentes indica se há agente pronto. O chat começa pelo agente disponível e mostra o atalho para a ação que falta.
- O painel Git detecta a falta das Ferramentas de Linha de Comando da Apple e oferece o instalador oficial, sem disparar o diálogo do macOS ao abrir o app.
- O Device Lab oferece baixar o navegador de teste oficial do Google quando não há Chrome. MCP e Servidores avisam quando falta o Node.js.

## 1.3.2 · 19/12/2026

- O seletor do Codex inclui modelos GPT adicionais do CLI com a indicação “Acesso não confirmado”. O padrão continua vindo do catálogo visível e o seletor do Claude permanece independente.

- **Leitura por voz** opcional, desabilitada por padrão. Em Configurações → Voz, escolha o que ouvir: resumos das respostas, pedidos de aprovação e erros, perguntas e conclusões. Também é possível ajustar idioma, voz, velocidade e volume. O ícone no cabeçalho ativa, silencia, para, repete ou desativa a fala. A síntese usa a voz do próprio sistema, sem serviços externos. Claude Code e Codex recebem o pedido de um resumo curto para voz, que não aparece na conversa. Respostas sem resumo nunca são lidas inteiras.

- O Device Lab ganhou tablets: **iPad mini** e **Galaxy Tab S9**, com moldura, câmera e botões próprios em retrato e paisagem. O iPad se identifica como no Safari real, com User-Agent de Mac e toque.

- O Device Lab pausa a transmissão da tela quando você sai dele, a menos que o aparelho esteja destacado. Depois de cinco minutos fora, o Chromium é encerrado para liberar memória e a mesma URL reabre quando você volta. As imagens do Bori passaram para WebP, de 1,1 MB para 180 KB. No Início, a release ocupa 69 MB, antes 79 MB.

- O Device Lab ganhou **Destacar aparelho**. O aparelho abre numa janela flutuante sem bordas, no formato da moldura, que pode ser arrastada para outro monitor. Passe o mouse para ajustar o zoom, fixar no topo ou recolher. A barra do Lab continua controlando URL, modelo e rotação.

- O Bori aparece no Início e nas conversas, com sete poses da [prancha original](public/branding/borax-mascote-referencia.png). As animações respeitam a redução de movimento do sistema. Para ocultá-lo, acesse Configurações → Mascote.

- Imagens aparecem como miniaturas no rascunho, na fila e no histórico. Clique para ajustar o zoom. As novas imagens ficam salvas no banco local, com backup antes da migração do esquema 8.

- **Conversas** substitui **Sessões** no menu. O histórico, os botões e as mensagens do chat usam o mesmo termo.

- O BÓRAX Local ganhou uma instalação assinada em Aplicativos com identificador próprio para evitar pedidos alternados de acesso a Documentos entre versões e processos persistentes do Colima.

- Os seletores de permissões, modelo e agente ficam disponíveis durante a resposta. Claude Code recebe a mudança de permissão no turno atual. No Codex, o novo modo vale para o próximo envio.

- Durante uma resposta ou pedido de aprovação, Enter e a seta enviam novas mensagens para a fila da conversa. Você pode remover pendências e retomar a fila após interrupções.

- O botão **Parar** no Docker Monitor encerra o container escolhido e atualiza a lista.

- O Docker Monitor permite iniciar Colima e Docker Desktop quando reconhecidos e executar containers criados ou parados individualmente.

- O chat exibe o nome do prompt MCP e o andamento do pedido. A revisão é opcional e as instruções ficam recolhidas no histórico. Recursos continuam disponíveis para inserção manual.

- MCP ganhou **Atualizar versão e reiniciar** para pacotes npx sem versão fixa ou com @latest. A confirmação ocorre antes de encerrar a conexão atual.

- O botão Atualizar capacidades no MCP mostra o andamento da consulta, a hora de conclusão e se o catálogo mudou. Falhas aparecem junto às ações do servidor.

- MCP global com interruptor por projeto. Desabilitar preserva configurações e regras. Remover um projeto mantém o servidor disponível. A migração do esquema 7 guarda uma cópia de segurança e preserva os vínculos existentes.

- Seletores padronizados e modos de permissão salvos por agente. O MCP recupera o perfil de edição e mantém regras específicas de cada projeto.
- Terminal automático na raiz do projeto e painel Servidores com portas, parada e execução de scripts npm.
- Device Lab com URL sugerida, escolha entre portas, edição manual e execução contínua ao navegar. O Docker Monitor mantém os dados e filtros durante a reconexão.
- Chat com leituras agrupadas durante streaming, publicação antes da saída do processo e início do Codex sem consulta redundante de modelos.

- Resposta guiada durante o turno. Perguntas estruturadas usam campos e opções fornecidos pela origem, com envio e recusa separados das autorizações. Removida a interpretação de listas e palavras das mensagens.

- MCP em Desenvolvimento. Cadastro global, conexão manual STDIO, descoberta de tools, resources e prompts, atualização e diagnóstico local. Explorer e Inspector exibem detalhes, testam chamadas e mostram a atividade.
- Associação e permissões por projeto, agente e capacidade. Prompts com `/`, recursos com `@` e tools nos turnos do Claude e Codex e no Terminal com OpenCode.
- Streamable HTTP por HTTPS público, referências do Chaves, reconexão limitada e atualização do catálogo. O esquema 7 preserva os cadastros e cria uma cópia local ao migrar dos esquemas 5 e 6.

- Ditado local em português do Brasil na conversa com Claude e Codex. Pare para revisar o texto ou cancele para preservar o rascunho.

- Sugestões na conversa com `/` para comandos e skills do Claude e `$` para skills do Codex. Nos dois agentes, `/clear` abre uma conversa em branco e mantém o histórico.

- Menu lateral com Workspace, Desenvolvimento e Testes. O BÓRAX lembra os grupos recolhidos, mantém Configurações no rodapé e organiza também o seletor de página.

- Docker Monitor com contexto local, estados, busca, filtros, ordenação, tempo da execução, portas e métricas atuais. Detalhes no painel de contexto e atualização automática enquanto a página estiver visível.

- Device Lab: aplicações web locais em iPhone 16 Pro, iPhone 16, Galaxy S25 e Pixel 9, com molduras próprias, Dynamic Island, câmera, botões e barras do sistema.
- Viewport, densidade, User-Agent, toque, orientação e safe area aplicados de fato num Chromium isolado, sem virtualização.
- Retrato e paisagem na mesma sessão, zoom de 50% a 125% ou ajustado, grade, guia de área segura, URLs recentes e abertura no navegador.
- Modos Navegador, com a barra de status acima da página, e Tela cheia (PWA), com safe areas.
- Captura da área da aplicação, sem moldura, salva pela pasta screenshots do projeto.
- A página fica na origem informada e pode chamar APIs em outras portas locais. Endereços externos ficam bloqueados. A sessão é encerrada ao sair do módulo.
- Abrir no celular: QR Code na barra do Device Lab compartilha a aplicação local na rede Wi-Fi por um proxy com token, sem `--host` no servidor de desenvolvimento. A API local citada pela página (como `VITE_API_URL=http://localhost/v1`) passa pelo mesmo endereço, com cookies de sessão adaptados. Mantém o HMR e termina ao parar, sair do módulo ou fechar o aplicativo.

## 1.3.1 · 17/12/2026

- O clipe permite selecionar vários arquivos de uma vez no macOS, conferir cada prévia e remover itens antes de enviar.
- Cancelar a seleção mantém o rascunho. Nomes repetidos geram aviso e preservam o conteúdo já escolhido.

## 1.3.0 · 17/12/2026

- Dev Studio passa a se chamar BÓRAX. O instalador mantém o acesso aos projetos, às preferências e ao histórico local.
- Novo monograma cristalino, ícone para macOS, temas grafite e claro, Inter e JetBrains Mono incluídas no aplicativo.
- Verificações de contraste, carregamento, foco e redimensionamento no Chromium e WebKit.

## 1.2.2 · 17/12/2026

- Atualizações de contexto durante a resposta com estimativas de tokens entre medições dos agentes.
- Percentual com uma casa decimal quando há limite disponível. Alertas continuam visíveis durante a execução.
- Cancelamentos e erros restauram a última leitura concluída.

## 1.2.1 · 17/12/2026

- Correção do erro ao selecionar arquivos externos pelo clipe. O explorador continua limitado à raiz do projeto.
- Prévia e envio de imagens, extração de texto de PDF e mensagens com anexos sem instrução adicional.
- Arquivos externos identificados pelo nome, sem expor o caminho completo ao agente.

## 1.2.0 · 17/12/2026

- Tempo decorrido e estimativa de contexto acima do campo de mensagem.
- Sugestões de compactação e nova conversa. Compactação manual em Claude Code e Codex com preservação do rascunho e do histórico local.
- Migração SQLite v5 para conservar a leitura de contexto de cada sessão.

## 1.1.1 · 17/12/2026

- Barra de seleção unificada para agente, modelo e permissões, com ícones, divisórias e foco de teclado.
- Controles compactos em painéis estreitos. O estado da conexão fica ao lado da pasta, abaixo da mensagem.

## 1.1.0 · 17/12/2026

- Seletores de agente e modelo lado a lado com catálogos dos CLIs instalados.
- Troca de modelo na conversa atual e troca de agente com histórico separado a partir do próximo envio.
- Validação do identificador do modelo pelo catálogo do agente no Rust.

## 1.0.1 · 17/12/2026

- Seletor de permissões por conversa, com modos Automático e Aceitar edições para Claude Code e Editar projeto para Codex.
- O Rust valida a compatibilidade antes de iniciar a execução. As escolhas ficam na memória da janela. Novas conversas mantêm o padrão de aprovação.

## 1.0.0 · 17/12/2026

- Leitura de fórmulas, links com confirmação, numeração de linhas e quebra configurável.
- Seleção da pasta de trabalho e anexos de texto no chat. Migração SQLite v4.
- Terminal interativo com abas, redimensionamento e encerramento.
- Painel Git com seleção de repositório, alterações, diferenças e histórico.
- Aplicativo e DMG universais para macOS com assinatura ad hoc.

## 0.3.0 · 17/12/2026

- Conversas com Claude Code e Codex oficiais, verificação de autenticação, mensagens progressivas e retomada.
- Histórico por projeto, sessões simultâneas, renomeação, arquivamento e reabertura.
- Aprovações individuais, cancelamento, atividades expansíveis, Markdown e cópia de código.
- Migração SQLite v3. O histórico independe do cadastro do diretório.
- Testes dos adaptadores e integração real em pastas temporárias.

## 0.2.1 · 17/12/2026

- Markdown formatado com tabelas, listas de tarefas e alternância para o texto original.
- Quebra automática de linhas na prévia, incluindo links extensos e blocos de código.
- Destaque de sintaxe em PHP, JavaScript e outras linguagens nos temas claro e escuro. Realce progressivo para arquivos extensos e botão para copiar.
- Testes de regressão de cores e largura em Chromium com dados locais de teste.

## 0.2.0 · 17/12/2026

- Criação e seleção de pastas no macOS, recentes e favoritos em SQLite com migração da versão anterior.
- Árvore de diretórios, busca por nome, prévia de código, Finder e editor de texto.
- Detecção de repositórios Git e indicação de branch local.
- Restrições de caminho e tamanho, testes de disco e fluxos de interface.

## 0.1.0 · 17/12/2026

- Fundação macOS em Tauri 2, Rust, React e TypeScript.
- Início, navegação, painéis laterais e estados vazios em português.
- Tema, densidade e dimensões dos painéis persistidos em SQLite.
- Testes de componentes e armazenamento, especificação, roteiro e primeira decisão de arquitetura.
