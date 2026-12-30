# BÓRAX · 1.4.9

Aplicativo para conversar com Claude Code e OpenAI Codex em projetos locais.

[Releases](https://github.com/Zigtecnologia-web/borax/releases) · macOS universal (.dmg), Windows x64 (.exe) e Linux Debian/Ubuntu amd64 (.deb). O macOS é a plataforma de referência. Windows e Linux são experimentais. Consulte as [limitações por plataforma](adr/096-releases.md#limites) e o [guia de publicação](../DEVELOPMENT.md#releases-pelo-github-actions).

No Windows e no Linux, use o Device Lab com Chromium. No Windows, inicie o servidor do projeto por fora e cole a URL no Lab. Se o Ubuntu bloquear o navegador de teste, use o Google Chrome instalado por pacote. A [ponte MCP](adr/111-lab-e-mcp-multiplataforma.md) funciona nos três sistemas. O armazenamento de credenciais MCP, o WebKit de teste e o Simulador do iOS exigem macOS.

**Para conversar, selecione uma pasta.** Se ela já existe, use **Abrir projeto existente**. Você pode fazer perguntas sem criar uma pasta nova ou inicializar o Git. O chat sempre pertence a um projeto.

[Primeiros passos](#primeiros-passos) · [Conversas](#como-conversar) · [Revisão](#revisar-o-que-mudou) · [Mapa das telas](SPEC.md#navegação-e-escopo) · [Desenvolvimento](../DEVELOPMENT.md)

## Atualizar o BÓRAX

Ao lado da voz, a seta para baixo ganha um ponto quando há uma versão nova. Clique para conferir as novidades. Salve seu trabalho e selecione **Baixar e instalar**. A janela acompanha o download, a verificação e a instalação. O aplicativo reinicia e confirma **Instalação concluída** quando a nova versão abre.

Instale a edição de distribuição 1.4.3 ou posterior uma vez para receber as próximas atualizações. No macOS, abra a cópia em Aplicativos. No Linux, autorize o instalador pelo sistema. O BÓRAX Local mantém seu perfil separado.

## Tarefas por projeto

Abra **Workspace → Tarefas**, escolha uma pasta e clique em **Nova tarefa**. Em **Preparar conversa**, revise a mensagem, o agente, o modelo e as permissões. O vínculo é criado ao enviar. A lista permite concluir tarefas locais. Em histórias e subtarefas do Jira, o status vem da última consulta. Use **Consultar e publicar** para revisar uma mudança no Jira. Para consultar o Jira, use o botão **Jira** com uma conexão MCP compatível do BÓRAX. Veja a [prévia com dados simulados](preview/tarefas.png).

## Usar a versão instalada

Se você usa a variante **BÓRAX Local**, abra sempre a cópia de `~/Applications`. Ela usa o mesmo histórico da prévia BÓRAX Fila. Encerre a prévia antes de abrir a instalação local. O macOS pode pedir acesso a Documentos na primeira utilização de um projeto dessa pasta.

Para compilar a versão 1.4.9 localmente, siga as [instruções de desenvolvimento](#executar-em-desenvolvimento). No macOS, use `scripts/package-macos.sh` para gerar o pacote universal em `releases/`.

Conclua as tarefas e encerre o app com ⌘Q antes de trocar de versão. Evite abrir uma versão antiga no perfil já migrado. O BÓRAX não se atualiza automaticamente. Os botões de atualização em **Agentes** atualizam os CLIs.

[Início em tema escuro](preview/inicio-dark.png) · [Início em tema claro](preview/inicio-light.png)

## Primeiros passos

1. Abra o BÓRAX. Se nenhum agente estiver pronto, o Início mostra **Conecte um agente para começar**.
2. Clique em **Instalar** no Claude Code ou no Codex. O BÓRAX mostra o comando oficial e executa depois da sua confirmação. Acompanhe o progresso na própria janela.
3. Clique em **Entrar**. O navegador abre para você entrar na sua conta. Volte ao BÓRAX ao terminar.
4. Em **Conversas**, selecione uma pasta cadastrada ou use **Abrir projeto existente**. Para começar em uma pasta vazia, use **Novo projeto**.

O botão de painel à esquerda do cabeçalho recolhe o menu lateral para uma faixa só com ícones. Passe o mouse sobre um ícone para ver o nome da página.

Um agente conectado basta. Se o CLI já estiver instalado e autenticado, confira seu estado em **Agentes**. Os modelos e o acesso dependem da conta. Em **Configurações → Agentes**, escolha se o app pode usar chaves de API exportadas no shell. Nunca cole credenciais no chat.

## Como conversar

1. Consulte **Agentes** para ver versão, conta e estado de cada CLI. Os botões de cada agente instalam, atualizam ou abrem o login.
2. Abra uma pasta confiável e selecione **Conversas** no menu principal. Você também pode escolher o projeto nessa página.
3. Selecione o agente e o modelo nos dois menus abaixo da mensagem. **Enter** envia e **Shift + Enter** insere uma nova linha. O primeiro envio inicia a conversa.
4. Consulte as atividades expansíveis. Revise pedidos antes de usar **Permitir uma vez** ou **Recusar**. **Parar** interrompe a execução atual sem desfazer operações concluídas.
5. Use **Nova conversa** para começar com outro agente ou contexto. Troque de conversa no seletor superior: ele mostra as conversas em andamento, recentes e encerradas, e o campo de pesquisa procura pelo título, pelo agente ou pela pasta. A engrenagem permite renomear e encerrar. Conversas encerradas continuam no histórico e podem ser reabertas.

Para acompanhar várias conversas ao mesmo tempo, use o **+** na barra de abas acima do chat. Cada aba guarda o rascunho e mostra o estado da conversa: processando, aguardando decisão, com erro ou com resposta nova. Fechar uma aba não encerra a conversa, que continua no seletor. São até seis abas por projeto, mantidas enquanto o BÓRAX estiver aberto.

Enquanto o agente responde, use **Enter** ou a seta de envio para adicionar mensagens à fila da conversa. Elas seguem em ordem e aguardam as aprovações do turno atual. Use o **×** para remover uma pendência. Se você parar a execução ou ocorrer um erro, use **Retomar fila** quando quiser continuar. A fila continua ao trocar de página e expira ao fechar o BÓRAX. São até 20 mensagens por conversa e 64 MiB de conteúdo pendente no aplicativo.

Antes da primeira mensagem, o botão de pasta escolhe um subdiretório do projeto para a conversa. Clique no clipe e use **⌘ + clique** para selecionar vários arquivos ou **Shift + clique** para selecionar um intervalo. Você pode repetir a seleção em outras pastas. Arquivos com o mesmo nome e origem de um anexo existente são ignorados com aviso. Para arquivos externos, apenas o nome e o conteúdo selecionado são incluídos. O seletor não concede acesso à pasta. Clique na miniatura de uma imagem para ampliá-la no rascunho, na fila ou no histórico. Use **+** e **−** para mudar o zoom, **100%** para ver o tamanho original, **0** para ver a imagem inteira e **Esc** para fechar. Antes de enviar, clique no nome do anexo para conferir o texto extraído. Depois do envio, a conversa mostra o documento pelo nome. O conteúdo segue para o agente e permanece salvo com a mensagem. Se algum arquivo falhar, os válidos continuam na mensagem. Use **Remover** para tirar um anexo antes do envio.

Quando Claude Code ou Codex entrega imagens ou indica os arquivos na pasta da conversa, a galeria aparece abaixo da resposta. Clique para ampliar. Use **Baixar** na janela ampliada ou o ícone de download na galeria para escolher onde salvar o arquivo original. O histórico salva cópias locais em PNG, JPEG, GIF ou WebP, até 5 MiB por imagem, 8 imagens e 20 MiB por resposta. Se faltar uma imagem, peça ao agente o caminho do arquivo na pasta da conversa. O chat não baixa imagens externas automaticamente.

- Texto UTF-8 e código de até 240 KiB por arquivo. O limite da mensagem com os textos é 256 KiB.
- Excel (.xlsx e .xls), OpenDocument (.ods) e CSV UTF-8. Confira os dados na prévia. Planilhas incluem abas visíveis, com valores e fórmulas disponíveis sem recálculo. Linhas e colunas ocultas nessas abas podem aparecer.
- Word (.docx) e PowerPoint (.pptx). O chat inclui o texto do corpo e dos slides na ordem da apresentação. Para mostrar diagramas e imagens, anexe capturas.
- PDF com texto ou digitalizado. No macOS, páginas sem texto passam por reconhecimento local (OCR), até 12 por PDF. Confira os trechos marcados antes de enviar.
- Documentos de até 5 MiB e até 240 KiB de texto extraído por arquivo. O chat envia o texto, sem o arquivo original. Se exceder os limites, divida o documento. Selecione até 64 arquivos por vez.
- Imagens PNG, JPEG, GIF e WebP, até 5 MiB por mensagem. A interpretação depende do modelo selecionado.
- Vídeos MOV, MP4, WebM, MKV e AVI, até 2 GiB por arquivo e 4 GiB por mensagem. O modelo não assiste ao vídeo. Ao enviar, o BÓRAX copia o arquivo para a pasta anexos/ da conversa e o agente recebe o caminho para trabalhar nele, por exemplo para acelerar ou cortar com ffmpeg. Um vídeo que já está na pasta da conversa não é copiado. Se o projeto usa Git, inclua anexos/ no .gitignore ([ADR 105](adr/105-videos-como-arquivo-de-trabalho.md)).

As novas imagens ficam salvas com a mensagem no banco local, sem criptografia adicional. Você pode visualizá-las mesmo após mover o arquivo original. As conversas anteriores à atualização mantêm apenas os nomes das imagens. As imagens são transmitidas ao CLI ao enviar. O agente e seu serviço podem manter os conteúdos segundo as configurações da conta. Evite anexar dados sensíveis. Se enviar só anexos, o aplicativo pedirá uma análise do material.

Os CLIs usam as próprias contas e podem consumir a franquia do plano. Na opção Padrão, o Codex usa o modelo informado pelo catálogo oficial. Os agentes podem ler arquivos e enviar conteúdo ao serviço oficial segundo as políticas e ferramentas configuradas. Use projetos confiáveis e não inclua credenciais no chat.

Mensagens e atividades ficam em SQLite local sem criptografia adicional. Antes de gravar, o BÓRAX mascara formatos reconhecíveis de segredos, como chaves de API, tokens Bearer, chaves privadas e atribuições como `password=`. O texto enviado ao agente não muda, e um segredo sem formato reconhecível continua gravado. Veja a [ADR 049](adr/049-redacao-e-autoria.md). Remover a pasta da lista preserva as conversas, recuperadas ao cadastrar o mesmo caminho novamente. A continuidade depende do histórico oficial. Operações interativas ainda incompatíveis são interrompidas. Consulte as [limitações dos CLIs](CLI.md).

## Comandos, perguntas e voz

- Digite `/` no começo da mensagem para consultar comandos. Use `/clear` para começar outra conversa ou `/compact` para compactar uma sessão retomável. No Codex, digite `$` para consultar skills. Veja os [atalhos dos CLIs](CLI.md#comandos-e-skills).
- Quando o agente enviar uma pergunta estruturada, responda no formulário do chat. Pedidos de permissão têm controles próprios.
- Use **Ditar mensagem** para inserir a fala no rascunho. Revise o texto antes de enviar. O macOS pode pedir acesso ao microfone e ao reconhecimento de fala.
- Em **Configurações → Voz**, habilite a leitura, escolha o que ouvir e use **Testar voz**. A leitura de respostas usa o resumo enviado pelo agente. O menu de voz no cabeçalho permite interromper ou silenciar a fala.
- Em **Configurações → Notificações**, escolha quais avisos do sistema receber com o BÓRAX em segundo plano: aprovações e perguntas, respostas concluídas e falhas. Clique na notificação para voltar à conversa. No macOS, o Dock mostra quantos pedidos aguardam você. Se nada aparecer, confira os Ajustes do Sistema › Notificações › BÓRAX ([ADR 107](adr/107-notificacoes-nativas.md)).
- Em **Configurações → Mascote**, escolha se o Bori aparece no Início e no chat.

## Revisar o que mudou

**Atividade** mostra o agente e a situação de cada conversa aberta no projeto. **Alterações** mostra os arquivos modificados por pedido. Para ocultar a aba e os atalhos de revisão no chat, desative **Configurações → Contexto → Mostrar Alterações**. O registro local continua e a preferência vale para todos os projetos.

Clique em **Ver alterações** abaixo da resposta ou abra **Contexto → Alterações**. Use a data do pedido para consultar outro registro do projeto. Clique no nome do arquivo para ver o código. Escape fecha a revisão e mantém seu rascunho.

Se um pedido criou HelloWorld.java e o seguinte criou ConversorTemperatura.java, cada pedido mostra seu próprio arquivo em uma coluna. Se o segundo pedido editou HelloWorld.java, a revisão mostra o código em uma coluna. Linhas com − em vermelho saíram e linhas com + em verde entraram. O número indica a linha na versão nova, ou na anterior quando houve remoção. Linhas longas se ajustam à largura disponível e mantêm o número da linha original. Para um arquivo excluído, a revisão mostra o último conteúdo registrado antes da exclusão.

[Lista de arquivos](preview/alteracoes-dark.png) · [Arquivo criado](preview/arquivo-criado.png) · [Alteração de um trecho](preview/alteracoes-diff.png) · [Método adicionado em Java](preview/alteracoes-java.png)

O BÓRAX compara textos da pasta de trabalho no início e no fim do turno. A comparação inclui edições de outras pessoas ou programas no intervalo. Não comprova autoria. Um arquivo alterado sem edição registrada pelo agente no turno aparece com **Autoria incerta**. O Git e a área de preparação permanecem independentes. A revisão é somente para leitura.

Os registros ficam no banco local. Há limites de tempo, quantidade e tamanho. Arquivos ocultos, ignorados, binários, grandes ou com indicadores de credenciais podem ficar de fora. Pedidos antigos sem captura não têm comparação retroativa. A lista mantém até 30 revisões por projeto, com orçamento de 32 MiB. Remover o cadastro do projeto remove as revisões.

Quando todos os arquivos pendentes pertencem ao mesmo repositório Git, abra **Mensagem de commit** e confira os trechos antes de enviar. Escolha Claude Code ou Codex e clique em **Gerar sugestão**. O pedido usa a sua conta e considera os trechos exibidos na prévia. Revise e copie a mensagem. A Central não cria um commit. Para salvar no Git, use a página [Versionamento Git](#versionamento-git).

## Acompanhar subagentes

Quando o Claude ou o Codex confirma trabalho delegado, o Bori mostra quantos subagentes estão em execução. Abra **Subagentes** abaixo do indicador para ver os estados individuais. Abra uma linha para consultar os eventos recebidos e o tempo desde o início do turno. O agente principal fica fora da contagem.

O pedido de usar dois subagentes pode resultar em outra quantidade. A lista depende das informações enviadas pelo CLI. “Sem confirmação” indica que o resultado individual não foi informado. Conversas anteriores à atualização não ganham essa lista retroativamente.

## Trocar de agente ou modelo

![Seletores de agente, modelo e permissões](preview/chat-claro.png)

Em janelas estreitas, **Manual** corresponde a **Pedir aprovação**. Veja a [barra compacta no tema escuro](preview/chat-compacto.png).

Ao trocar só o modelo, a próxima mensagem continua na mesma conversa. O nome informado pelo agente aparece acima da resposta. A opção **Padrão** deixa a escolha com o agente.

Ao trocar de agente em uma conversa existente, o envio cria uma conversa separada na mesma pasta. Apenas a nova mensagem e os anexos selecionados seguem para o outro agente. O histórico anterior continua disponível no seletor superior. Para desistir da troca antes de enviar, volte ao agente anterior. Você pode fazer a troca durante uma execução. O agente anterior continua trabalhando. Parar e os pedidos de aprovação continuam ligados à conversa atual até você enviar a mensagem para o outro agente. O modelo escolhido vale para o próximo envio. As mensagens já na fila mantêm as opções originais.

Os modelos vêm dos CLIs instalados e variam conforme a conta. O BÓRAX salva localmente a escolha assim que você seleciona um modelo, mesmo antes do primeiro envio. Claude Code e Codex têm escolhas independentes, válidas em todos os projetos. Trocar de tela, abrir outra conversa, usar `/clear` ou reiniciar o aplicativo preserva a escolha de cada agente.

Se o modelo escolhido desaparecer da lista ou a consulta falhar, o envio aguarda sua decisão. Tente novamente, selecione outro modelo ou escolha **Padrão** para voltar a usar o padrão do agente.

## Tempo e contexto

A barra acima da mensagem conta o tempo desde o primeiro envio, incluindo pausas. Durante a geração, o indicador mostra a quantidade estimada de tokens e o percentual quando o limite do modelo é conhecido. O sinal ≈ identifica a estimativa. O aplicativo incorpora as medições intermediárias do agente e, entre elas, estima o texto em cerca de um token por quatro bytes. Imagens e dados internos podem não estar incluídos até a próxima medição. Ao concluir, o aplicativo substitui a estimativa pelos dados disponíveis do agente. Conversas anteriores à versão 1.2 e conversas sem dados suficientes mostram **Sem medição** até o agente enviar uma nova leitura.

Clique na barra para consultar os tokens, compactar ou criar outra conversa. A partir de 75% o aplicativo sugere compactar. A partir de 90% sugere abrir outra conversa se o assunto permitir. São orientações locais. A compactação usa o agente, pode consumir franquia e pode omitir detalhes. O histórico no BÓRAX continua disponível. Nenhuma dessas ações é disparada pelo indicador por conta própria.

## Reduzir pedidos de autorização

Na barra da mensagem, selecione **Pedir aprovação** para ver as alternativas. Você pode mudar de modo enquanto o agente trabalha. No Claude Code, confira o modo do turno atual na barra após a confirmação da CLI. Se o pedido falhar, a nova preferência continua selecionada para os próximos envios. No Codex, a mudança vale para o próximo envio. O BÓRAX lembra a escolha de cada agente entre projetos e após fechar a janela. Confira o modo antes de enviar uma mensagem em outro projeto. Para voltar ao padrão, selecione **Pedir aprovação**.

Quando o agente quer enviar um e-mail ou usar outra ferramenta MCP, confira os campos do pedido antes de clicar em **Enviar e-mail** ou **Permitir uma vez**. Rascunhos, marcadores e leitura também oferecem **Permitir nesta conversa**, que vale até encerrar a conversa ou fechar o app. Veja a [ADR 117](adr/117-autorizacoes-mcp.md).

## Planejar antes de executar

O botão **Planejar**, ao lado das permissões, é opcional e vale só para a conversa aberta. Ele começa desligado. Com ele ligado, o agente responde com um plano e não deve alterar arquivos: o Claude Code usa o próprio modo de planejamento e o Codex usa a sandbox somente leitura, sem pedir autorização.

O plano aparece em **Plano proposto**. Edite as etapas no campo e use **Aprovar e executar**. O BÓRAX envia a versão aprovada como nova mensagem na mesma conversa, com o modo de permissões escolhido. As aprovações de cada ação continuam valendo. Para desistir, não aprove. Se o planejamento alterar arquivos, o cartão avisa e a revisão fica em **Alterações**. O modo de planejamento do Claude Code permite comandos de shell que podem alterar arquivos. Veja a [ADR 050](adr/050-plano-opcional.md).

- **Automático** usa a avaliação do Claude Code para decidir sobre comandos e edições. Pode permitir ações sem perguntar ou bloquear pedidos. Depende da disponibilidade na conta e da versão do CLI.
- **Aceitar edições** permite ao Claude editar arquivos e executar operações comuns de arquivos. Outros comandos ainda podem exigir aprovação.
- **Editar projeto** permite ao Codex escrever na área de trabalho com aprovações sob demanda.

Use os modos de maior autonomia apenas em projetos confiáveis. A escolha não responde a pedidos pendentes. Consulte os [modos de permissão do Claude Code](https://code.claude.com/docs/en/permission-modes).

## Versionamento Git

Em **Desenvolvimento → Versionamento Git**, a página abre em **Tarefas e branches**.

- **Achar o que subir:** cole o código da tarefa, o link do Jira ou a mensagem inteira que você recebeu. O resultado mostra a branch, o que falta e o botão da próxima etapa. Tarefa sem branch oferece **Criar branch**, já com o código no nome.
- **Ligar branch e tarefa:** o BÓRAX lê o código no nome da branch e nos commits. Se houver só semelhança, aparece **Parece ser de**, com **Confirmar**. Para corrigir, use **⋯ → Vincular tarefa**.
- **Caminho:** Neste computador, No remoto, Em revisão e Na principal. Em **Subir para**, escolha a branch de comparação, como develop ou main. A etapa Em revisão depende do GitHub CLI.
- **Alterações:** marque os arquivos, escreva a mensagem ou peça uma sugestão e confirme o commit. Arquivos como .env começam desmarcados. O arquivo entra inteiro, mesmo que só parte dele tenha sido preparada no Terminal.
- **Histórico:** busque por mensagem, autor ou arquivo e abra o commit para ver as diferenças e as conversas que mexeram nos mesmos arquivos.
- **Pull requests:** no GitHub, instale o `gh` e entre com `gh auth login` no Terminal. Em outros serviços, **Pedir para subir** abre o navegador.
- **Cópia para um agente:** cria outra pasta com a branch, em `.worktrees`, para o agente trabalhar sem mexer nos seus arquivos abertos. Instale nela as dependências do projeto.

**Buscar novidades** consulta o remoto sem mudar seus arquivos. Conflitos, envio forçado e rebase ficam no Terminal. Para repositórios em subpastas mais profundas, use o botão de pasta.

## Projetos

- Em Início ou Projetos, clique em **Novo projeto**, informe o nome e clique em **Escolher local e criar**. Selecione a pasta pai e confirme no diálogo do macOS. O aplicativo cria uma pasta vazia, sem inicializar Git ou instalar dependências.
- Para uma pasta que já existe, use **Abrir projeto existente** e escolha a própria pasta. Abrir a mesma raiz atualiza o último acesso. Use a estrela para favoritar.
- Clique em um projeto recente ou favorito para ativá-lo. No painel direito, expanda pastas, pesquise por nome, atualize a árvore ou selecione um arquivo. Arquivos de código abrem com números de linha. **Buscar** ou ⌘F procura no arquivo, sem substituir. Clique em **Editar** para mudar o texto. Use **Salvar** ou ⌘S para gravar e **Concluir** para voltar à leitura. **Fechar arquivo** encerra a prévia e mantém o projeto ativo.
- Na lista, o ícone de olho abre a pasta no Finder. Antes de remover o cadastro, feche os terminais do projeto, encerre as execuções e esvazie as filas. A pasta e os arquivos permanecem no disco.
- O Git fica em página própria. Veja [Versionamento Git](#versionamento-git).

Depois de salvar, os agentes podem ler e modificar o arquivo conforme as permissões da conversa. Se o arquivo mudar enquanto você edita, consulte **Ver versão do disco**. Copie as partes do rascunho que quiser manter antes de confirmar **Recarregar do disco**. Rascunhos ficam apenas na memória.

A prévia aceita texto UTF-8 de até 1 MiB. Arquivos Markdown abrem em **Leitura**. Clique em **Código-fonte** para ver o conteúdo original. O código tem quebra visual de linha e realce progressivo em linguagens reconhecidas, incluindo PHP e JavaScript. As demais aparecem como texto simples. A leitura não executa HTML nem carrega imagens externas. A busca considera até 50 mil entradas e retorna até 300 resultados. Cada pasta lista até 5 mil itens. Links simbólicos e .git ficam ocultos. A árvore e a busca exibem arquivos como `.env`, `.gitignore` e `.htaccess`. **Mostrar itens ignorados** inclui arquivos com prefixo `._` e pastas como node_modules e vendor. A lista de exclusões é própria e não interpreta .gitignore.

Links HTTP e HTTPS pedem confirmação antes de abrir no navegador. A leitura inclui fórmulas matemáticas. Cada bloco de código permite copiar, numerar linhas e alternar a quebra automática.

## Terminal

Com um projeto ativo, escolha **Terminal**. O BÓRAX abre ou reutiliza uma aba na raiz do projeto. **Novo terminal** cria outra aba. O botão de pasta inicia outra aba em uma subpasta. As abas continuam funcionando durante a navegação. Use ⌘C com seleção para copiar e ⌘V para colar. Para fechar, use o X da aba e confirme **Encerrar**. Comandos usam as permissões da sua conta no Mac. O histórico do shell segue suas configurações. A saída do terminal fica separada do chat.

## Servidores e Docker

Abra o **Device Lab** com o projeto selecionado. O BÓRAX procura arquivos package.json na raiz e nas subpastas. Se houver uma única aplicação com um script de desenvolvimento sugerido, use **Iniciar servidor**. Para escolher o que executar, abra **Gerenciar servidores** ao lado da URL.

1. Para executar uma aplicação individualmente, clique em **Iniciar**. Ao reabrir a modal, use **Parar** na mesma linha para encerrar o servidor.
2. Marque os serviços desejados. Confira o gerenciador e escolha o script em cada lista, inclusive scripts personalizados. A porta é opcional.
3. Use as setas para ordenar o início e marque **Abrir no dispositivo** na aplicação que deseja visualizar.
4. Clique em **Salvar ambiente**. Na próxima vez, use **Iniciar ambiente** no dispositivo. Confirme cada script. O BÓRAX aguarda a porta de cada processo antes de iniciar o seguinte.

O BÓRAX reconhece npm, pnpm, Yarn e Bun pelo campo packageManager e pelos arquivos de lock. Instale o gerenciador e as dependências do projeto antes de iniciar. As escolhas ficam no BÓRAX. Desvincular uma pasta preserva os arquivos. Se um serviço falhar ou uma confirmação for cancelada, os serviços já iniciados continuam disponíveis na modal. A seleção de portas não altera a URL de API configurada no frontend.

Para gerenciar os servidores de outro projeto, selecione-o e abra o Device Lab. A modal permite parar ou reiniciar apenas os servidores iniciados pelo BÓRAX. Sair do aplicativo encerra essas instâncias. Os servidores externos continuam em execução.

A escolha de porta é automática para comandos diretos do Vite, Next.js, Astro, Angular CLI e Vue CLI. Outros scripts recebem a variável PORT. Scripts que fixam a porta, exigem parâmetros personalizados ou impedem uma segunda execução podem precisar de ajustes. Para HTTPS, informe o endereço completo manualmente.

Ao retornar ao **Docker Monitor**, a última tabela, os filtros e a seleção continuam disponíveis enquanto os dados são atualizados.

Se o contexto local estiver desconectado, clique em **Iniciar Colima** ou **Iniciar Docker Desktop**. O botão aparece quando o BÓRAX reconhece o contexto e o socket de uma instalação compatível. Para outros ambientes, inicie o serviço externamente e use **Tentar novamente**. Ao conectar, clique em **Iniciar** ao lado do estado de cada container criado ou parado. Use **Parar** ao lado de um container em execução para encerrar apenas aquele container. Após a atualização, **Iniciar** volta a ficar disponível se ele estiver parado. O Docker também pode reativar containers conforme as políticas de reinício já configuradas.

## Device Lab

Inicie o servidor de desenvolvimento da sua aplicação no terminal. Escolha **Device Lab** no menu principal. Confira a URL sugerida, selecione outra porta ou digite o endereço local e toque em ▶. Escolha o aparelho, gire a tela e ajuste o zoom pela barra superior. O painel à direita mostra viewport, tela, densidade e User-Agent. Nele você escolhe o modo **Navegador**, com a página abaixo da barra de status, ou **Tela cheia (PWA)**, com a página sob as barras, além de toque, área segura e grade. Clique na câmera e confirme em **Capturar** para salvar um PNG. Tanto na foto quanto no vídeo, **Incluir moldura do dispositivo** já vem marcado e mostra o aparelho e as barras do sistema. A área externa fica preta na foto e no vídeo. A opção **Somente tela** usa a moldura realista quando a moldura é incluída na exportação. Desmarque a caixa para salvar só a aplicação. Os avisos do Lab, como **Vídeo salvo.**, somem sozinhos em até seis segundos. Para fazer um vídeo, clique em **Gravar tela** ao lado da câmera e confirme em **Iniciar gravação**. Na confirmação, escolha a **Velocidade do vídeo**: em **2x**, o arquivo salvo tem metade do tempo gravado ([ADR 110](adr/110-velocidade-do-video.md)). O botão mostra o tempo real. Clique nele para parar e escolher onde salvar o MP4 sem áudio. O limite é de três minutos ou cerca de 48 MiB. Sair do Lab, destacar o aparelho ou encerrar a sessão também finaliza o vídeo. Cancelar o salvamento descarta a gravação. Use **Destacar aparelho** para acompanhar o teste enquanto trabalha em outra tela. Assim que o carregamento começa, o botão ▶ muda para ■ **Encerrar sessão**. O login da aplicação é mantido ao comparar aparelhos, trocar de aparelho ou de motor e voltar ao Lab. **Encerrar sessão** apaga esse login ([ADR 109](adr/109-login-entre-sessoes-do-lab.md)). Clique nele para fechar o navegador de teste ou pressione Enter no campo de URL para abrir outro endereço.

O botão de QR Code na barra abre a modal **Abrir no celular**. Use **Copiar link** para copiar o endereço. **Fechar** ou **Esc** mantém o acesso ativo. Clique no mesmo botão da barra para reabrir a modal. **Parar** ou sair da página encerra o compartilhamento. Se o aparelho estiver recolhido, a transmissão pausa. Após cinco minutos fora do Lab, a sessão é encerrada. Ao voltar, o app reabre a URL com um perfil novo, sem o estado anterior da página.

A aplicação roda num Chromium isolado, mesmo nos perfis de iPhone. A página fica na URL informada e pode chamar APIs em qualquer porta local, como `http://localhost:8000`. Endereços fora da máquina ficam bloqueados. O BÓRAX procura um navegador compatível na máquina, incluindo o Chrome instalado e o Chromium do Playwright. Se faltar um navegador, use **Baixar navegador de teste** e confirme em **Baixar agora**.

## Executar em desenvolvimento

Com Node 24, npm, Rust estável e Xcode Command Line Tools instalados, execute na raiz do projeto.

```sh
npm ci
npm run tauri dev
```

Em Configurações, escolha o tema e o idioma: Automático, Português ou English. Conversas, tarefas e respostas dos agentes não são traduzidas ([ADR 118](adr/118-idioma-da-interface.md)). A densidade da interface é sempre Minimalista. Arraste os divisores ou use as setas quando o divisor tiver foco. Os botões superiores recolhem os painéis. Com o menu oculto, use o seletor do cabeçalho para navegar.

O perfil padrão usa `~/Library/Application Support/app.devstudio.local/studio.sqlite3`. O **BÓRAX Local** mantém o perfil anterior em `~/Library/Application Support/app.borax.dockerqa025/`. O esquema atual é o 17. Ao abrir um banco dos esquemas 5 a 16, o app preserva uma cópia da versão de origem ao lado do banco, como `studio.v11.sqlite3`, se ela ainda não existir. Proteja as cópias como o histórico original.

Consulte [desenvolvimento](../DEVELOPMENT.md), [arquitetura](../ARCHITECTURE.md), [especificação](SPEC.md), [análise dos CLIs](CLI.md) e [histórico](../CHANGELOG.md).

## MCP

1. Abra **Desenvolvimento → MCP Plugins**, escolha o projeto e clique em **Adicionar servidor**. Informe o comando e um argumento por linha ou a URL HTTPS do servidor.
2. Ative o interruptor na coluna **Projeto** e clique em **Conectar**. Se a conexão estiver em outro projeto, desconecte primeiro.
3. Confira as colunas **Claude** e **Codex**. ✓ indica ferramentas disponíveis na próxima mensagem. Se aparecer **Bloqueado**, abra **Avançado**, escolha o perfil e revise as permissões. A primeira ativação não libera ferramentas automaticamente.
4. Na conversa desse projeto e agente, use `/` para prompts e `@` para recursos. Escolha com Tab. Para prompts, preencha os argumentos e use **Revisar instruções** se desejar. Ao enviar, o BÓRAX consulta o MCP e entrega as instruções ao agente. Para recursos, consulte o servidor, revise a origem e insira o conteúdo no rascunho. As ferramentas ficam disponíveis para o agente no próximo turno. Confira a atividade no MCP.
5. Em **Avançado**, para testes manuais, configure as permissões de **Inspector** e abra os detalhes de uma capacidade. Tools podem alterar dados. Templates exibem parâmetros para consulta.

**Atualizar capacidades** consulta o catálogo do processo em execução. Para um comando como `npx -y @sistemas/mcp`, clique em **Atualizar versão e reiniciar** e confira os argumentos antes de aprovar. O BÓRAX solicita `@latest` ao npm para essa conexão e exibe a versão anunciada pelo servidor. O cadastro permanece igual.

Use apenas campos públicos em argumentos, ambiente e headers X-*. Para credenciais, crie uma senha genérica chamada **BÓRAX MCP** no Acesso às Chaves e indique a conta no cadastro. O processo STDIO recebe a credencial na variável escolhida e roda com os privilégios locais. HTTP usa Bearer. Revise qualquer conteúdo antes de copiá-lo ao chat, pois mensagens enviadas entram no histórico.

