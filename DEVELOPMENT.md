# Desenvolvimento local

Ambiente de referência em Apple Silicon com Node 24.1, npm 11.3 e Rust 1.97.1. Use npm ci com o lockfile. O comando npm run tauri dev inicia o Vite na porta 1420 e o processo Rust. A abertura isolada do Vite não fornece IPC.

## Verificações na raiz

Para instalar a variante de uso diário desta máquina uma vez, execute `scripts/install-local-macos.sh`. O script usa tauri.local.conf.json e verifica a assinatura. BORAX_SIGN_IDENTITY seleciona uma identidade de assinatura existente. Sem ela a assinatura é ad hoc. Evite executar o pacote de compilação com o mesmo identificador. Use outro identificador para os testes e preserve o pacote instalado. O instalador recusa sobrescrita.

```sh
node tests/docs.mjs
npm test
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri build -- --debug --bundles app
open "src-tauri/target/debug/bundle/macos/BÓRAX.app"
```

Para reproduzir o pacote universal local em um Mac, execute os comandos abaixo. O script usa assinatura ad hoc, verifica as arquiteturas, a assinatura e a imagem e grava o DMG e seu SHA-256 em releases. Distribuição pública com Developer ID e notarização requer credenciais próprias.

```sh
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings
rustup target add aarch64-apple-darwin x86_64-apple-darwin
scripts/package-macos.sh
```

## Lab e MCP nos três sistemas

O workflow `platforms.yml` roda em cada pull request no macOS, no Ubuntu e no Windows ([ADR 111](docs/adr/111-lab-e-mcp-multiplataforma.md)). No executor macOS, o fluxo instala o Chromium headless com `npx --no-install playwright install chromium --only-shell`. No Windows e no Ubuntu usa o navegador do sistema. Os comandos equivalentes são:

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml -- os:: lab:: mcp:: platform::
cargo test --locked --manifest-path src-tauri/Cargo.toml lab_chromium -- --ignored --test-threads=1
```

## Jira pelos agentes

Após o build, execute `NO_SHOTS=1 node tests/tasks.mjs` e repita com `JIRA_SOURCE=claude` e `JIRA_SOURCE=codex`. O teste usa IPC simulado. Para testar os CLIs instalados com HOME temporário, Node e servidor MCP fictício, execute `cargo test --locked --manifest-path src-tauri/Cargo.toml jira_agent_fixture -- --ignored`. Não há consulta à Atlassian.

## Autorizações MCP

Com Claude Code, Codex CLI e Node instalados, execute `cargo test --locked --manifest-path src-tauri/Cargo.toml mcp_consent -- --ignored`. O teste usa os CLIs reais com modelo e servidor de e-mail fictícios. Nenhum e-mail é enviado.

## Idioma

Escreva o texto da tela em português dentro de `tr("…")` e a tradução em `src/i18n/en.json`. Para mensagens que chegam prontas do Rust, use `trm()`. No Rust, use `pick` ou `say!` só para o que aparece fora da janela ou vai para os agentes. `node scripts/i18n-scan.mjs` lista o que falta traduzir, e `npm test` falha se houver algum. Após o build, execute `node tests/i18n.mjs`, que usa IPC simulado em Chromium e WebKit ([ADR 118](docs/adr/118-idioma-da-interface.md)).

## Página Git

Após o build, execute `node tests/git.mjs`. O roteiro usa IPC simulado em Chromium e WebKit. Os testes Rust `git::` criam repositórios e um remoto local em pastas temporárias. Para conferir a leitura de um repositório real, sem alterá-lo, execute `BORAX_GIT_REPO=/caminho cargo test --locked --manifest-path src-tauri/Cargo.toml local_repository_real -- --ignored --nocapture`.

## Conferência da documentação

Execute `node tests/docs.mjs` na raiz. O teste compara a versão do [guia](docs/GUIA.md) e da [especificação](docs/SPEC.md) com package.json, o esquema com a última migração e a tabela de páginas com o menu de App.tsx. Também verifica links locais nos guias principais. Para mudanças de comportamento, confira a tela e o comando Rust correspondente. A [especificação original](docs/SPEC-v1.md) permanece como registro histórico.

## Teste manual

1. Verifique Início, os atalhos e os estados vazios.
2. Alterne o tema, confira o espaçamento Minimalista sem seletor de densidade, ajuste os painéis, oculte a navegação e use o seletor no cabeçalho.
3. Encerre com Command + Q e reabra. Compare preferências e larguras com as escolhidas. Sem projetos, a página inicial deve ser Início. Com projetos, o app abre no Início com o último acessado em **Continue de onde parou** ([ADR 093](docs/adr/093-inicio-continuar.md)) e os servidores MCP conectados nele voltam sem diálogo ([ADR 086](docs/adr/086-retomar-projeto.md)). Troque para outro projeto e volte para conferir a reconexão de cada um.
4. Restaure a aparência anterior.

Vitest usa IPC simulado. Cargo testa arquivos SQLite temporários reais. As suítes independem de credenciais e da instalação dos agentes.

## Tarefas

Após o build, execute `node tests/tasks.mjs`. Chromium e WebKit usam IPC, agentes e Jira simulados. O roteiro mede a barra de filtros em 850 e 1360 pixels, verifica o foco externo da busca e a navegação por Tab. Também gera capturas da Central em docs/preview, cria, conclui e reabre tarefas, confere a importação paginada, o fechamento da janela, a atualização na reabertura, o comentário simulado e o envio com vínculo. Vitest verifica agrupamento e respostas MCP. Cargo usa SQLite temporário real para testar isolamento, persistência, conflito e vínculo transacional sem iniciar agentes.

O roteiro também escolhe um colega na faixa de pessoas, confere a JQL por accountId, a segunda página carregada pela rolagem, os detalhes somente leitura, o filtro de status na JQL e na lista local e a volta para Minhas. JiraTeam.test.ts cobre a JQL, a descoberta da equipe, a categoria do status e o lote tolerante. Para a conferência real, abra Tarefas no Mais Estudo, crie ou atribua uma demanda de teste e confira a chegada em até 5 minutos. Depois escolha um colega e role até Fim da lista.

Confirme na simulação que uma história não tem controle de conclusão local, que a criação informa a chave pai e que uma transição só aparece após releitura.

No piloto nativo, cadastre uma pasta descartável, crie uma tarefa, reinicie e confira o checklist. Para validar o Jira, confira conta e instância, importe uma demanda autorizada duas vezes e compare com o serviço. Teste escrita apenas com autorização em uma demanda de teste.

## Verificação de projetos

Vitest simula criação, edição, busca e isolamento por projeto em Explorer.test.tsx. Após o build, rode `node tests/preview.mjs` e `BROWSER=webkit node tests/preview.mjs` para verificar o seletor de projetos em Conversas, criação e edição com IPC simulado no modo Código-fonte. Em um projeto descartável, expanda uma pasta e peça ao agente que crie um arquivo nela e atualize outro. Confira a lista e a prévia sem clicar em Atualizar.

1. Em uma área temporária, crie um projeto, favorite e reinicie. Reabra pela barra lateral.
2. Adicione um arquivo TypeScript e um diretório com Git ao projeto de teste. Atualize o painel e confira árvore, busca, prévia e aba Git.
3. Abra a mesma pasta pelo seletor. Confira a ausência de duplicação e a manutenção da estrela.
4. Em **Novo projeto**, digite um nome e clique em **Criar projeto**. Confirme a pasta em Documentos › BÓRAX sem diálogo. Repita o mesmo nome, use **Abrir “nome”** e confirme que o arquivo continua intacto e a lista não duplica. Teste também **Criar em outro local…** e cancele o diálogo.
5. Clique num projeto e confira a página dele: descrição, tecnologias, linguagens, Git e o harness. Num projeto descartável, crie `.claude/settings.json` com permissões e um `.mcp.json` com uma variável de ambiente e confira que a página mostra só as contagens, nunca o valor ([ADR 095](docs/adr/095-pagina-do-projeto.md)).
6. Remova o cadastro e verifique o conteúdo da pasta pelo Finder. As suítes automatizadas usam bancos e diretórios de teste isolados.

## Edição de arquivos

Os testes de prévia abaixo usam CodeMirror real e IPC simulado. Verificam salvamento, desfazer, refazer, busca, quebras CRLF, arquivo vazio, navegação e alteração concorrente com e sem aviso. A suíte Rust usa diretórios temporários e simula o agente por escrita local. Para a conferência nativa, em projeto descartável edite um arquivo, pressione ⌘S e confira o disco. Faça outra edição e use ⌘Q. Escolha voltar ao editor, confira o rascunho e descarte-o.

## Regressões na prévia

Execute `npx playwright install chromium` se o navegador de teste ainda não estiver disponível. Em seguida, rode `npm run test:preview`. O teste usa o frontend compilado com IPC simulado, mede as cores computadas e verifica o espaço ocupado pelo conteúdo nas larguras de 850 e 1250 pixels. Também verifica que o código abre só leitura com números de linha ([ADR 108](docs/adr/108-visualizador-de-codigo.md)) e o realce no fim de um arquivo de 4.001 linhas. Para validar no WebKit nativo, abra arquivos Markdown, PHP e JS, confira a leitura com os dois painéis laterais visíveis e use **Buscar** num arquivo de código.

Para executar a mesma matriz com WebKit, instale o navegador de teste com `npx playwright install webkit` e use `BROWSER=webkit npm run test:preview`.

## Diagramas

`npm run build && node tests/diagram.mjs` desenha diagramas reais no frontend compilado, com o CSP de tauri.conf.json e IPC simulado, nos temas claro e escuro. Confere que o fluxograma largo é girado e cabe sem encolher abaixo de 80%, que a saída não tem script nem link `javascript:`, que clicar numa caixa a destaca com as setas e esmaece o resto, que o diagrama inválido aparece como código e que não há erro de página nem violação de CSP. Usa WebKit por padrão; `BROWSER=chromium` troca o motor. Os testes de Diagram.test.tsx simulam o Mermaid e cobrem ampliar, copiar, salvar, caixas com arquivo, dicas, pedidos ao agente, o quadro de carregando durante o streaming, o cache sem piscar o código e a seleção por clique.

`npm run build && node tests/page-kit.mjs` testa o kit de páginas (ADR 091) no navegador. É uma verificação parcialmente simulada: um servidor local entrega cada página com o mesmo modelo de documento e o mesmo CSP de pages.rs. Confere os blocos (diagrama, gráficos, sequência) nos dois temas, as mensagens de clique, que scripts da página não rodam e que nenhum pedido de rede sai dela, e o relatório da verificação. `BROWSER=chromium` troca o motor. Na janela nativa, peça a um agente "mostre com show_page um diagrama do fluxo de envio de mensagem" e confira a página, o botão de ampliar e um clique em caixa com arquivo. Na janela nativa, peça a um agente um diagrama Mermaid e confira o desenho, o botão de código e a troca de tema.

## Notificações

A [ADR 107](docs/adr/107-notificacoes-nativas.md) é testada por `cargo test notifications`. A suíte usa fixtures sem acesso ao sistema e cobre o aviso único por pedido, o silêncio com a janela em foco, as preferências, o selo e a conversa aberta no retorno. App.test.tsx simula o evento `notification-open` e os interruptores. A exibição real é manual. No pacote instalado, inicie um turno com aprovação manual, mude para outro app e confira o banner e o selo do Dock. Clique no banner e confira que a conversa abre. Aprove, confira que o selo some e repita com uma resposta concluída. No Windows, teste com o instalador. No Linux, teste no GNOME e num ambiente sem servidor de notificação, onde só o ícone deve chamar atenção.

## Conversas e processos

Na [ADR 068](docs/adr/068-anexos-enviados.md), os testes de attachments::display validam os nomes e a fila. O teste de chat.rs verifica a leitura compacta e o reenvio em SQLite temporário. Chat.test.tsx e tests/chat-images.mjs usam IPC simulado para os cartões e a galeria.

Na [ADR 105](docs/adr/105-videos-como-arquivo-de-trabalho.md), os testes de attachments::video usam diretórios temporários reais para a cópia em anexos/, nomes repetidos, link simbólico e arquivo alterado. Chat.test.tsx simula o IPC de stage_videos. Para a conferência real, anexe um vídeo de mais de 5 MiB fora do projeto, peça ao Claude Code e ao Codex para acelerá-lo 2x e confira o arquivo em anexos/ e o resultado gerado.

A [ADR 067](docs/adr/067-documentos-no-chat.md) cobre anexos. Rode `cargo test --locked --manifest-path src-tauri/Cargo.toml --test documents` para verificar a execução do leitor sobre amostras sintéticas em tests/fixtures/office. No macOS, a leitura de PDF e o OCR usam os frameworks locais. Depois do build, `node tests/chat-images.mjs` verifica a prévia e a seleção mista com IPC simulado. Nenhum desses testes envia arquivos a agentes.

Para conferir a [recuperação de login](docs/adr/065-recuperacao-login.md), execute as suítes de Chat, AgentSetup, chat.rs, diagnosis.rs e terminal.rs. Em perfil descartável com conta de teste, cancele antes de entrar e depois conclua o login pelo navegador. Confirme que a mensagem só é repetida por clique e a fila permanece pausada.

A [galeria](docs/adr/059-imagens-respostas.md) usa eventos simulados em agents/outputs.rs, arquivos e SQLite temporários em chat.rs e IPC simulado nas duas prévias de composer. Confira também com cada agente em projeto descartável. Peça duas imagens, amplie uma delas, feche com Esc, remova o arquivo de teste e reabra a conversa.

Planejamento ([ADR 050](docs/adr/050-plano-opcional.md)): planning_turns_stay_read_only_and_hand_the_plan_to_borax confere os argumentos do Claude, a recusa automática do ExitPlanMode e a sandbox do Codex. planning_turns_are_marked_and_history_keeps_the_request confere a marca no SQLite temporário. Os testes de Chat simulam o botão e a aprovação. Em pasta descartável, com contas reais, ligue **Planejar**, peça uma mudança pequena e confira que nenhum arquivo mudou e que o plano aparece no cartão. Edite uma etapa, aprove e confira que a execução segue a versão editada. Repita com o Codex.

O teste live_mode_requires_matching_confirmation_without_answering_approval usa um processo isolado com uma aprovação pendente e confirmações simuladas de sucesso e recusa. live_permissions_are_scoped_to_the_exact_claude_turn cobre o vínculo da execução. As prévias de composer exercitam os três seletores durante o processamento com IPC simulado.

Os testes Rust da fila usam SQLite temporário e simulam as transições dos turnos sem chamar os agentes. Vitest simula envio durante uma aprovação e reconciliação do histórico. Após o build, execute as duas prévias de composer para enviar e remover uma mensagem enquanto a execução está ativa. Na janela de teste, confira a ordem após mudar de conversa e a pausa ao pressionar Parar.

A suíte normal utiliza processos locais de teste e bancos temporários. Para executar os cinco testes opcionais com contas oficiais já autenticadas, use `cargo test --manifest-path src-tauri/Cargo.toml --locked real_ -- --ignored --nocapture`. Os testes enviam prompts sintéticos aos serviços, consomem a franquia das contas e solicitam recusas de escrita em pastas descartáveis.

Confira a aba Agentes, inicie sessões separadas em uma pasta confiável, acompanhe as respostas e verifique a troca entre elas. Teste o botão Parar. Reabra o aplicativo e confira a retomada. Não execute em paralelo duas versões apontando para o mesmo banco. A versão 1.2 usa user_version 5. A migração preserva as sessões e o instante do primeiro envio. O teste de migração usa uma base temporária.

## Barra da conversa

Após npm run build, execute `node tests/composer.mjs` e `BROWSER=chromium node tests/composer.mjs`. A verificação usa IPC simulado em seis larguras, nos dois temas. Mede o espaço dos rótulos, confere as áreas clicáveis e a ordem de foco pelo teclado. Para gerar prévias locais em /tmp, acrescente SHOTS=1 ao ambiente.

## Identidade visual

Após a compilação, execute `node tests/identity.mjs` com Chromium e WebKit instalados. O teste usa IPC simulado e verifica carregamento, contraste, foco, seleção, botões desabilitados, navegação e dimensões dos painéis. Com `SHOTS=1`, atualiza as prévias da página inicial em docs/preview. Para regenerar os ícones a partir de src/mark.svg, rode `scripts/icon.sh`.

Se o Dev Studio ou o BÓRAX estiver aberto, use uma cópia isolada para o teste nativo. Compile com `npm run tauri build -- --debug --bundles app --config '{"identifier":"app.borax.visualtest130"}'`. O pacote universal de distribuição mantém a identificação original.

## Seleção múltipla

Execute `node tests/chat-images.mjs` após o build. Chromium e WebKit usam uma imagem PNG gerada em memória e IPC simulado para testar miniaturas, ampliação, tecla 0, clique duplo, download, cancelamento, falha de gravação, Escape e retorno à conversa. O Rust testa a migração do esquema 8 com SQLite temporário, recuperação após reinício, fila, ordem, recusa de IDs incompatíveis e reversão da transação em caso de imagem inválida.

Em projeto temporário, use o clipe para selecionar dois arquivos juntos com ⌘ ou Shift. Verifique as duas prévias, cancele uma nova seleção e remova um item. O teste de Chat usa IPC simulado para conferir o envio único, sem consumir créditos. Os testes Rust leem arquivos temporários reais e cobrem limites combinados, ordem e privacidade dos caminhos externos.

## Device Lab

Execute `cargo test --manifest-path src-tauri/Cargo.toml --locked servers::catalog` para verificar raízes temporárias, persistência em SQLite, diretórios ignorados, links, portas e dois processos Node reais em repositórios separados. Em `npm test`, o IPC simulado cobre sequência, cancelamento, conflito de porta e aplicação ausente. Após o build, `node tests/device-lab.mjs` e `BROWSER=chromium node tests/device-lab.mjs` simulam um vínculo existente e verificam seleção de script, ordem, porta, salvamento, escolha do dispositivo, cabeçalho fixo e alternância entre Iniciar e Parar. Para a conferência nativa, use um projeto temporário com duas aplicações, confirme os scripts e confira a URL aberta e os logs.

Execute `cargo test --manifest-path src-tauri/Cargo.toml --locked vite_occupied_port -- --ignored` com as dependências npm instaladas. A fixture usa uma pasta temporária, ocupa a porta 5173 se estiver livre e verifica a resposta HTTP de duas instâncias reais do Vite. A suíte Rust padrão também verifica isolamento de grupos Node, parada e reinício. A prévia de navegador simula a confirmação e o IPC de servidores, testa início rápido, abertura explícita, logs, reinício e parada.

Requer Google Chrome ou `npx playwright install chromium`. O teste real inicia o Chromium com um servidor temporário e confere viewport, DPR, User-Agent, toque, safe area, digitação, rotação, captura e recarga: `cargo test --manifest-path src-tauri/Cargo.toml --locked lab_chromium -- --ignored`. Depois de npm run build, `node tests/device-lab.mjs` verifica as fotos dos dez aparelhos, inclusive os notebooks com a base, o teclado virtual, o console, a janela redimensionada do MacBook, a comparação e a decodificação do vídeo com e sem moldura, com IPC simulado, por padrão no WebKit. Use `BROWSER=chromium` para o Chromium e `SHOTS=<pasta>` para gravar as capturas.

Os testes reais das condições do ambiente, do console, do foco, da rolagem e da navegação espelhada rodam nos dois motores: `cargo test --manifest-path src-tauri/Cargo.toml --locked lab_chromium_conditions -- --ignored` e, com o WebKit do Playwright instalado (`npx playwright install webkit` ou o download do painel), `lab_webkit_conditions`. O login mantido entre sessões ([ADR 109](docs/adr/109-login-entre-sessoes-do-lab.md)) é conferido com navegadores reais por `lab_chromium_keeps_login`, `lab_webkit_keeps_login` e `lab_engines_share_login`. O Simulador do iOS requer o Xcode: com um simulador de iPhone instalado, abra um projeto Vite, toque em Abrir no Simulador do iOS e confira a página no Safari do simulador.

A prévia também cancela e confirma a gravação, verifica o contador e decodifica o MP4 com o navegador real, em 1x e 2x, comparando a duração com o tempo gravado. Os quadros e o salvamento por IPC são simulados. No aplicativo, grave uma página com movimento, pare, salve em pasta temporária e reproduza o arquivo. Repita cancelando o seletor.

Na janela nativa, inicie um projeto Vite (`npm create vite@latest` em pasta temporária e `npm run dev`). Abra o Device Lab, informe a URL, toque em botões, preencha um campo, gire, capture e encerre. Confira com `pgrep -f chrome-headless-shell` que não restou processo. Repita com o motor WebKit e confira `pgrep -f Playwright.app`. Abra a comparação, role e navegue no celular e confira os outros aparelhos.

Para o compartilhamento na rede, `cargo test --manifest-path src-tauri/Cargo.toml --locked share` cobre token, reescrita de cabeçalhos e encerramento com sockets reais em loopback. A verificação opcional `BORAX_SHARE_URL=http://localhost:5173/ cargo test --manifest-path src-tauri/Cargo.toml --locked lab_share_real -- --ignored --nocapture` abre o proxy no IP da rede por 20 segundos e imprime o link. No aplicativo, toque no QR Code da barra, leia com um celular no mesmo Wi-Fi, edite um arquivo e confira o HMR. Toque em Parar e confirme que o link deixa de responder.

## Docker Monitor

Em um Mac com contexto Colima ou Docker Desktop compatível, rode `cargo test --locked --manifest-path src-tauri/Cargo.toml docker_detect_local -- --ignored --nocapture` para verificar apenas a detecção. A prévia simula a desconexão, a partida do Colima e o início individual. Para o ensaio nativo, use um perfil descartável com dois containers parados sem reinício automático. Inicie o ambiente e depois um container. Confira que o outro permaneceu parado. Inicie também o segundo e use Parar no primeiro. Confira que o segundo continua em execução e que o primeiro volta a oferecer Iniciar.

- Execute `npm test` e `cargo test --locked --manifest-path src-tauri/Cargo.toml`. Os testes do monitor simulam IPC e usam executáveis isolados em diretórios temporários.
- Após `npm run build`, execute `node tests/docker.mjs`. A prévia com IPC simulado confere navegação, detalhes e largura em Chromium e WebKit. Use SHOTS com um diretório para gravar capturas.
- Com Docker local ativo, execute `cargo test --locked --manifest-path src-tauri/Cargo.toml docker_local -- --ignored --nocapture`. A consulta real é somente de leitura. Compare contexto, totais e métricas com `docker context show`, `docker ps -a` e `docker stats --no-stream`. Os valores podem variar entre amostras.
- Na janela, verifique busca, ordenação e seleção. Compare a última execução com StartedAt e FinishedAt. Oculte o painel de contexto e confirme os detalhes na área central. Ao sair da página, não devem iniciar novas coletas.

## Navegação por categorias

Verifique a expansão por clique, Enter e espaço. Recolha um grupo e reinicie após a gravação. A página inicial deve ser Início e o grupo deve continuar fechado. Expanda novamente para restaurar o padrão. Com a barra oculta, confira todas as páginas pelo seletor. O teste de identidade verifica teclado, largura mínima e posição de Configurações em Chromium e WebKit com IPC simulado. Os testes Rust usam um banco temporário para verificar a reabertura e validam preferências antigas.

## Comandos e skills

Execute `cargo test --locked --manifest-path src-tauri/Cargo.toml local_command_catalogs -- --ignored` com os dois CLIs instalados. A verificação cria skills temporárias e consulta os catálogos reais sem enviar prompts. O teste de barra usa IPC simulado para completar uma skill com o teclado e abrir uma nova conversa. Os testes de adaptadores verificam os payloads sem chamar os serviços.

## Ditado

Execute `cargo test --locked --manifest-path src-tauri/Cargo.toml local_speech_support -- --ignored --nocapture` para consultar o suporte local a pt-BR sem pedir acesso ao microfone. As suítes padrão e a prévia de composer simulam fala e IPC.

Na cópia isolada do app, escreva uma frase e selecione uma palavra. Clique em Ditar mensagem e autorize o reconhecimento de fala e o microfone pelo macOS. Dite a substituição, pare e revise o rascunho. Confira se o indicador de microfone do Mac se apaga e se nenhuma mensagem foi enviada. Repita com Cancelar ditado, troca de sessão e recusa de acesso. Teste os dois agentes.

## MCP local

Execute `npm test` para o IPC simulado e `cargo test --locked --manifest-path src-tauri/Cargo.toml mcp::` para SQLite temporário e o processo Node controlado de tests/mcp-fixture.mjs. A fixture simula um servidor legado com listas, um moderno vazio, encerramento inesperado e timeout.

Para verificar o servidor externo já instalado, defina BORAX_MCP_JS com o caminho absoluto de dist/bin/cli.js do pacote @sistemas/mcp e rode `cargo test --locked --manifest-path src-tauri/Cargo.toml external_stdio -- --ignored --nocapture`. A verificação usa Node, espera as três listas não vazias e imprime apenas totais e protocolo. Não chama tools.

Compile com `npm run tauri build -- --debug --bundles app --config '{"identifier":"app.borax.fixtureqa"}'`. Na janela de teste, cadastre node com o caminho absoluto de tests/mcp-fixture.mjs e normal em linhas separadas. Cancele a primeira conexão, conecte e atualize de test1 para test2. Desconecte e reabra. O cadastro deve permanecer sem conexão. Remova o cadastro.

## Verificação das fases 2 a 5 do MCP

Use um identificador exclusivo para cada ensaio com dados descartáveis. O perfil app.borax.mcptest006 pode conter cadastros do usuário. Feche o app anterior antes da atualização. A migração cria uma cópia privada no diretório de suporte. Para voltar a uma versão anterior, preserve o diretório atualizado e use a cópia compatível em um perfil separado.

- Execute `cargo fmt --manifest-path src-tauri/Cargo.toml --check`, `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`, `cargo test --locked --manifest-path src-tauri/Cargo.toml`, `npm test` e `npm run build`.
- Com o pacote já em cache e BORAX_MCP_JS definido, use `cargo test --locked --manifest-path src-tauri/Cargo.toml external_ -- --ignored --nocapture` para as duas descobertas reais por Node e npx offline.
- Em um projeto temporário associe a fixture normal. Confirme bloqueio inicial, libere prompts e resources para um único agente e conecte no projeto. Na conversa, use /hel e @file, Tab, Consultar servidor e Inserir no rascunho. Confira o texto sem enviar. Troque de agente e verifique que os itens desapareceram.
- Teste aprovação e recusa de uma tool da fixture pelo Inspector. Confira atividade e revogação. Desassocie e verifique que o servidor global permanece. Para o transporte remoto a suíte usa loopback controlado com dados sintéticos. A validação de destinos de produção continua ativa fora do teste.

## Continuidade e servidores

Execute `cargo test --locked --manifest-path src-tauri/Cargo.toml servers::` no macOS com npm, Node e lsof. A fixture cria dois projetos em diretórios temporários com portas efêmeras de loopback. Verifica o isolamento das paradas, o reinício com PID validado e a rejeição de scripts fora da lista. O teste de MCP reabre SQLite e compara regras de dois projetos. O teste de streaming usa um processo local com eventos sintéticos.

Após o build, as prévias de composer verificam também o Terminal e a manutenção da permissão após /clear. As do Device Lab simulam duas portas, URL personalizada e retorno à sessão. Vitest cobre retorno ao Docker durante falha e a ausência da página Servidores no menu e os comandos da modal no Device Lab.

## MCP global

Para a [ADR 074](docs/adr/074-abas-de-conexoes.md), use um perfil isolado sem servidores cadastrados. Abra MCP Plugins e confira as abas BÓRAX, Claude e Codex. Sem projeto, as abas dos agentes devem orientar a seleção. Abra uma pasta temporária, confira os conectores autorizados em cada aba e volte à aba BÓRAX. A mensagem de cadastro vazio deve aparecer sem detalhes do agente anterior.

Para a [ADR 071](docs/adr/071-conexoes-dos-agentes.md), execute os testes mcp::inventory e mcp::origins, Connections.test.tsx e, após o build, `node tests/connections.mjs` e `BROWSER=webkit node tests/connections.mjs`, com IPC simulado. O teste opcional `real_connections_are_listed` consulta Claude Code e Codex reais em pasta temporária, sem enviar mensagens.

Para a [ADR 069](docs/adr/069-prioridade-mcp.md), execute os testes mcp:: e McpManager.test.tsx. Execute `node tests/mcp-origins.mjs` com os CLIs instalados. Com perfis temporários e tests/mcp-fixture.mjs, compare dois servidores antes e após passar deniedMcpServers por --settings no Claude e -c mcp_servers.jira.enabled=false no Codex. Confira mcpServerStatus/list, o servidor exclusivo e a ponte. Não envie mensagens reais.

O teste McpManager.test.tsx cobre as exceções e o isolamento dos perfis. A prévia mcp-global.mjs simula 26 ferramentas e verifica o cartão da conexão, a indicação de bloqueio e as quantidades em Avançado em janela estreita. Use SHOTS=1 para capturar a tela principal e as permissões.

Após o build, execute `node tests/mcp-global.mjs` para validar o interruptor por teclado, a troca de projeto, a reabertura e a desabilitação com IPC simulado em Chromium e WebKit. A suíte Rust inclui a migração de um cadastro exclusivo do esquema 7, o backup, o bloqueio por padrão e a restauração das regras após desabilitar, encerrar e reabrir.

A prévia `node tests/mcp-global.mjs` mantém uma consulta pendente para conferir o indicador de progresso, o bloqueio do botão e a mensagem de catálogo sem alterações. O teste `mcp::tests::controlled_stdio` verifica a mudança de ferramenta numa descoberta com servidor Node controlado.

## Versão MCP via npx

O teste Rust `latest_only_targets_unpinned_npx_packages` verifica os argumentos sem rede. Vitest simula a troca de versão em outro projeto. Para ensaio nativo use um perfil isolado, um npx de teste e um pacote fictício. Cancele a confirmação e confira a conexão anterior. Depois aprove e confira a versão anunciada e o catálogo da nova conexão. Confira que o comando salvo permaneceu intacto.

## Prompts do MCP no chat

Com a fixture do MCP habilitada, escolha o prompt pelo menu, revise as instruções e confira que o campo de texto permanece livre. Remova o prompt e confira que a conversa não mudou. Vitest simula o envio, a recusa, a alteração após revisão e a troca de agente. O teste Rust `mcp_prompt_cannot_select_codex_skills` verifica o limite das menções enviadas ao Codex.

## Poses do Bori

Para regenerar os recortes com o Chromium do Playwright, execute `node scripts/bori.mjs`. Confira os sete arquivos WebP sobre branco e cinza escuro. Após o build, rode as prévias de identidade e de composer nos dois navegadores. As prévias usam IPC simulado. Verifique a chegada de atividade, a redução de movimento e a saída da comemoração. Os testes de chat também verificam permissão, falha, interrupção e histórico concluído.

## Voz

`cargo test --manifest-path src-tauri/Cargo.toml --locked voice` cobre o processador, a fila e o Voice Manager com um provider de teste que executa `sh`, sem áudio. No macOS, o teste macos_say_synthesizes_locally grava a fala do `say` em um arquivo temporário. Depois do build, `node tests/voice.mjs` verifica o controle do cabeçalho e Configurações → Voz no Chromium e no WebKit com IPC simulado. Use `BROWSER=chromium` ou `BROWSER=webkit` para escolher um navegador e `SHOTS=<pasta>` para gravar capturas.

Na janela nativa, habilite a voz em Configurações → Voz e use Testar voz. Em uma conversa de teste, confira o resumo falado ao fim do turno, o aviso de aprovação no modo manual, Parar, Silenciar e Desativar durante a fala. Confira também a ausência do bloco AUDIO_BRIEF na resposta. Reabra o aplicativo e compare as configurações. Esses turnos consomem a franquia das contas.

No Windows, confira as vozes listadas e a fala sem janela do PowerShell. No Linux, teste com espeak-ng, depois só com speech-dispatcher e, por fim, sem nenhum dos dois, para ver a orientação de instalação.

## Modelos do Codex

Rode `cargo test --locked --manifest-path src-tauri/Cargo.toml local_codex_models -- --ignored --nocapture` para comparar o padrão e os adicionais com os catálogos reais do CLI sem enviar uma mensagem. A suíte padrão usa dados simulados para verificar a mesclagem, a ausência da consulta extra no Claude e o envio da seleção após alternar os agentes.

## Primeiro uso

Execute `npm test` e `cargo test --locked --manifest-path src-tauri/Cargo.toml`. As suítes usam shells, CLIs e instaladores falsos em diretórios temporários, sem credenciais. Após `npm run build`, rode `node tests/agent-setup.mjs`. Use `BROWSER=chromium` ou `BROWSER=webkit` e `SHOTS=<pasta>` para gravar as capturas.

Com os CLIs instalados, `cargo test --locked --manifest-path src-tauri/Cargo.toml local_agent_status_real -- --ignored --nocapture` imprime estado, versão e origem da conta, sem enviar prompts.

Para o ensaio completo, crie um usuário macOS descartável sem Homebrew, Node, Xcode CLT nem CLIs. Abra o BÓRAX pelo Finder, instale e entre no Claude Code só com cliques e o login no navegador. Abra uma pasta e receba a primeira resposta. Repita com o Codex. Abra o painel Git e confira o aviso das ferramentas da Apple. No Device Lab, baixe o navegador de teste. Confira também um usuário que já tinha os dois CLIs, para garantir que nada piora.

## Acompanhamento pelo Bori

Execute as verificações da raiz e as prévias de composer e identidade nos dois navegadores. TurnProgress.test.tsx usa relógio controlado. Os testes Rust usam mensagens sintéticas de Claude e Codex e SQLite temporário. A prévia simula uma edição, abertura pelo teclado, resultado e duração final. No perfil local, o esquema 10 preserva studio.v9.sqlite3 antes de migrar a base 9. Uma versão antiga precisa de uma cópia compatível em um perfil separado.

## Subagentes

Rode `cargo test --locked --manifest-path src-tauri/Cargo.toml agents::workers` para os eventos sintéticos de Claude e Codex. Vitest cobre o resumo do turno e o histórico sem confirmação. Após o build, execute as duas prévias de composer com IPC simulado. Com SHOTS=1, as capturas ficam em /tmp/borax-workers-light.png e /tmp/borax-workers-dark.png. Para conferir o contrato local do Codex, use `codex app-server generate-ts --out` com um diretório temporário. Um ensaio externo com dois subagentes em cada CLI consome a franquia das contas.

## Central de Alterações

Após o build, execute `node tests/changes.mjs`. A prévia usa IPC simulado no Chromium e WebKit. Com SHOTS=1 grava capturas em /tmp. Os testes Rust de review usam arquivos e bancos temporários reais, incluindo a preservação do conteúdo histórico depois de uma edição externa. A prévia verifica a ausência de controles de reversão, a ocultação e reativação da aba e do atalho no chat e o acesso independente à Atividade. O teste de sugestão usa shell de teste para Claude e inspeciona a solicitação do Codex sem enviar prompts.

A migração para o esquema 11 preserva studio.v10.sqlite3 ao abrir uma base 10 pelo desktop. Teste uma restauração com uma cópia compatível em perfil separado. No ensaio nativo use projeto descartável e confira as linhas removidas e adicionadas, o próprio rascunho e a prévia de envio. O botão Gerar sugestão usa a conta selecionada.

## Releases pelo GitHub Actions

O [workflow](.github/workflows/release.yml) aceita qualquer nome de tag nova que aponte para o histórico da master. Confira a [ADR 096](docs/adr/096-releases.md) para os formatos e limites. Tags estáveis como `v1.4.4` e `1.4.4` definem a versão do aplicativo e do manifesto na cópia do runner. Outros nomes mantêm a versão do projeto. Para oferecer a atualização, use um número superior ao instalado e atualize [as notas](docs/RELEASE.md). Antes de marcar uma versão, alinhe package.json, package-lock.json, src-tauri/Cargo.toml, src-tauri/Cargo.lock, src-tauri/tauri.conf.json, docs/GUIA.md e docs/SPEC.md.

Execute `bash tests/release.sh` para testar a ancestralidade em um repositório temporário. Use `ruby tests/release-publish.rb` para simular o envio e validar as somas. Para gerar pacotes de teste, use `gh workflow run release.yml --ref master` e confira os artefatos em Actions. A execução manual não publica.

Para publicar, atualize a master, confira o commit e envie apenas a tag desejada. Exemplo para uma árvore na versão 1.4.3.

```sh
git switch master
git pull --ff-only origin master
git tag -a v1.4.3 -m "BÓRAX 1.4.3"
git push origin refs/tags/v1.4.3
```

O [atualizador](docs/adr/097-atualizacoes.md) usa o segredo BORAX_UPDATER_PRIVATE_KEY no job de assinatura das tags. Execute `node tests/updates.mjs` após o build para testar o IPC simulado em Chromium e WebKit. No macOS, `cargo test --locked --manifest-path src-tauri/Cargo.toml updates::` usa o CLI Tauri local para assinar um pacote descartável e trocar uma aplicação de teste. A suíte não altera a instalação em uso.

Baixe os três instaladores, o .app.tar.gz, latest.json e SHA256SUMS da mesma release para conferir os arquivos com `shasum -a 256 -c SHA256SUMS`.
