# BÓRAX · Entregas e critérios de aceite

## Central de tarefas · Piloto de 22/12/2026

A [ADR 078](docs/adr/078-historias-jira.md) define a hierarquia do Jira e a conclusão pelo status remoto. Falta validar a escrita em uma história de teste autorizada.

O [plano de ação](docs/PLANO-TAREFAS.md) começa com tarefas por projeto e conversas vinculadas. O piloto com Jira separa a leitura da publicação de resultados. A [ADR 077](docs/adr/077-tarefas.md) registra o vínculo transacional e a retenção por pasta. Na instalação local, a sincronização real trouxe 150 demandas distintas do Jira. Vitest passou com 168 testes e Rust com 206, além de 17 opcionais ignorados. Chromium e WebKit cobriram a reabertura com IPC simulado. A publicação no Jira continua validada somente por simulação. A [ADR 085](docs/adr/085-equipe-e-status-jira.md) acrescenta atualização a cada 5 minutos, lote tolerante, filtro de status e lista da equipe com rolagem infinita. Falta conferir na janela nativa com o Jira real.

## Conexões dos agentes · 21/12/2026

[ADR 071](docs/adr/071-conexoes-dos-agentes.md). Aceite com consulta somente sob pedido, agrupamento por serviço, conectores sem autorização recolhidos, exceção por clique, app do Codex suspenso por processo e painel do chat em janela estreita.

Em 21/12/2026 passaram 161 testes Vitest e 200 testes Rust, com 17 opcionais ignorados, além de fmt, Clippy, build, documentação e prévias em Chromium e WebKit. tests/connections.mjs usou IPC simulado em 1280 e 860 pixels. O teste opcional real_connections_are_listed listou os conectores do claude.ai, os servidores locais, os embutidos do Codex e 10 apps acessíveis do ChatGPT, sem enviar mensagens. Com o Codex real, `-c apps.<id>.enabled=false` desativou somente o app indicado no processo. Ficam pendentes a conferência na janela nativa e um turno real com app suspenso.

## Tela MCP · 21/12/2026

[ADR 070](docs/adr/070-mcp-simples.md). Conferir a lista em janela estreita, o acesso dos dois agentes e a abertura dos ajustes sem alterar permissões.

## Prioridade MCP · 21/12/2026

[ADR 069](docs/adr/069-prioridade-mcp.md). Aceite com conexão ausente, conta a confirmar, origem independente, ferramenta revogada e preservação das configurações dos agentes.

Em 21/12/2026 passaram 158 testes Vitest e 197 testes Rust, com 16 opcionais ignorados, além de fmt, Clippy, build e documentação. tests/mcp-origins.mjs usou Claude Code e Codex reais com HOME temporário e servidores STDIO de teste, sem enviar mensagens. As prévias MCP passaram em Chromium e WebKit com IPC simulado. Ficam pendentes a conferência na janela nativa e o caso real do Jira sec-ba no Mais Estudo, que exige reconectar a conta.

## Anexos enviados · 21/12/2026

[ADR 068](docs/adr/068-anexos-enviados.md). Aceite com cartões de arquivos no histórico, miniaturas preservadas, fila compacta e conteúdo completo no envio e no reenvio.

## Documentos no chat · 21/12/2026

[ADR 067](docs/adr/067-documentos-no-chat.md). Aceite com fórmulas, abas, ordem de slides, PDF com texto e digitalizado e seleção mista com falha individual.

## Ferramentas MCP no chat · 21/12/2026

[ADR 066](docs/adr/066-acesso-ferramentas-mcp.md). Aceite com bloqueio padrão, exceções por ferramenta, isolamento dos agentes e mudança de projeto.

## Recuperação de login · 21/12/2026

[ADR 065](docs/adr/065-recuperacao-login.md). Aceite com token revogado, login cancelado, nova consulta ao CLI, preservação de rascunho, imagens e fila e recusa de reenvio duplicado.

## Ambiente de desenvolvimento · 21/12/2026

A [ADR 063](docs/adr/063-ambiente-device-lab.md) cobre a descoberta em subpastas, o vínculo de repositórios e o início em sequência. O aceite exige conservar as preferências por projeto, identificar instâncias separadas e abrir a aplicação escolhida somente após observar as portas.

## Servidores no Device Lab · 21/12/2026

O gerenciamento fica na modal do Device Lab, sem página independente na navegação. O [aceite da ADR 062](docs/adr/062-servidores-device-lab.md) inclui iniciar duas instâncias sem reutilizar uma porta ocupada, abrir apenas o servidor solicitado e manter processos externos intactos. A seleção explícita substitui a sugestão automática de URL descrita nas entregas anteriores.

## Estado do produto em 19/12/2026

A [especificação atual](docs/SPEC.md) descreve as telas da árvore 1.4.0. As etapas abaixo registram entregas sucessivas. As contagens de testes, versões de instaladores e limitações de cada etapa valem para a data do registro.

- **Conversas** exige projeto ativo. Sem seleção, a lista alinha os nomes e caminhos com os ícones, arredonda os itens ao passar o mouse e separa os botões da última linha. A prévia em Chromium e WebKit usa dados simulados.
- **Planejamento** opcional por conversa conforme a [ADR 050](docs/adr/050-plano-opcional.md). Verificado com processos simulados e prévias em navegador. Falta o ensaio com as duas CLIs reais.
- **Segurança e autoria** têm critérios na [ADR 049](docs/adr/049-redacao-e-autoria.md): o histórico mascara segredos com formato reconhecível e a Central de Alterações marca arquivos sem edição registrada pelo agente. A criptografia do banco segue pendente de decisão sobre a chave.
- **Modelos e arquivos** têm critérios de aceite na [ADR 047](docs/adr/047-selecao-modelo.md) e na [ADR 048](docs/adr/048-atualizacao-arquivos.md). A escolha persiste por agente e a árvore acompanha eventos de edição.
- **Revisão** permite consultar diferenças por turno e gerar sugestões de mensagem. Reversão e seleção visual no Device Lab continuam como [propostas](docs/PLANO-PRODUTO.md).
- **Validação pendente** inclui instalação e login em um Mac sem os CLIs, ditado com microfone físico e cobertura dos ambientes Docker além do Colima. Veja os [roteiros de desenvolvimento](DEVELOPMENT.md).

## 1 · Fundação

Tauri 2, React, TypeScript, Rust e SQLite. A janela nativa recuperou o tema escuro após reinício. Testes cobrem gravação, validação de preferências e migrações.

## 2 · Projetos e arquivos

Cadastro, criação, favoritos, busca, navegação, prévia e abertura no editor. Criação e favorito verificados na janela macOS. Markdown e PHP abertos em projeto temporário com a interface nativa. Os testes de disco cobrem links externos, arquivos grandes, binários e pastas ignoradas.

## 3 a 5 · Processos e conversas

Descoberta, autenticação, envio, eventos, aprovações, cancelamento, persistência e retomada com os CLIs oficiais. Claude Code e Codex responderam pela janela nativa em sessões distintas. Os testes reais de retomada, recusa de escrita e interrupção foram executados na etapa de integração. As versões dos CLIs podem alterar os protocolos. Consulte docs/CLI.md.

## 6 · Leitura

Markdown GFM, matemática, anexos de texto, links com confirmação, cores, cópia, numeração e quebra de linha. Histórico em páginas de 20 turnos. A matriz Chromium e WebKit mediu cores e largura em 32 combinações de arquivo, tema, tamanho e navegador, incluindo código de 4.001 linhas.

## 7 · Terminal e Git

PTY interativo, diretório, abas, redimensionamento, saída ANSI e fechamento. Consulta de repositórios, branch, mudanças, diff e histórico. Verificados em Rust com shell e Git reais e na janela Tauri de teste com duas abas, troca de página, retorno e encerramento.

## 8 · Instalação local

Versão 1.0.0 instalada a partir do DMG. Arquiteturas arm64 e x86_64 verificadas. Abertura e reinício testados em Apple Silicon, com banco isolado. A migração de um banco de teste v3 preservou as duas conversas e passou na verificação de integridade do SQLite. O pacote recebeu assinatura ad hoc.

## 9 · Device Lab

iPhone 16 Pro, iPhone 16, Galaxy S25, Pixel 9, iPad mini e Galaxy Tab S9 ([ADR 036](docs/adr/036-tablets.md)) com molduras próprias, retrato e paisagem, zoom, guias e captura. O MacBook Air M1 ([ADR 081](docs/adr/081-notebook-device-lab.md)) roda como desktop deitado, sem toque, com tampa e base na moldura. Notebooks MacBook Pro 14″ e Windows, escalas de tela, janela do navegador redimensionável e comparação de três aparelhos ([ADR 084](docs/adr/084-notebooks-e-comparacao.md)). Motor WebKit e Simulador do iOS ([ADR 082](docs/adr/082-webkit-e-simulador.md)). Condições do ambiente, teclado virtual e console ([ADR 083](docs/adr/083-ambiente-teclado-console.md)), verificados nos testes reais lab_chromium_conditions e lab_webkit_conditions. Falta verificar na janela nativa, e o Simulador do iOS numa máquina com Xcode. A aplicação local roda num Chromium sem interface com viewport, DPR, User-Agent, toque, orientação e safe area emulados. O teste real confirmou na página 360 × 780, DPR 3, UA, toque, `env(safe-area-inset-top)`, digitação, rotação, captura, recarga e encerramento em 12 execuções seguidas. A prévia da moldura mediu proporção, câmera e enquadramento dos quatro aparelhos em WebKit e Chromium. Ainda falta verificar na janela nativa com um servidor Vite real.

Aparelho flutuante ([ADR 034](docs/adr/034-aparelho-flutuante.md)): janela transparente sem bordas no formato da moldura, arrastável, com zoom, fixação no topo e retorno ao Lab. O Vitest cobre envio do estado, rotação, retorno do último quadro, confirmação dos quadros e controles com IPC simulado. Ainda falta verificar transparência, arraste e troca de monitor na janela nativa. A pausa da transmissão com o Lab oculto passou cinco vezes seguidas no teste real lab_chromium. Após a [ADR 035](docs/adr/035-economia-device-lab.md), a release ocupa 69 MB no Início, antes 79 MB, com CPU em 0% parada e abertura em 0,25 a 0,32 s. O Chromium encerra após cinco minutos fora do Lab, conforme o teste com relógio simulado.

Abrir no celular ([ADR 011](docs/adr/011-compartilhar-na-rede.md)): QR Code com proxy e token no IP da rede. Verificado com Vite real pelo IP privado do Mac: 403 sem token, entrada com cookie, página, módulos TypeScript e WebSocket de HMR (101). Com o projeto mais_estudo (Vite e API Laravel na porta 80), o módulo recebeu a URL da API reescrita e as rotas da API responderam pelo proxy como no acesso direto. Ainda falta o login, a leitura com um celular físico e o teste na janela nativa.

## 10 · Docker Monitor, fase 1

Aceite da consulta local com contexto ativo, tabela de todos os containers, CPU e memória dos ativos, duração desde a inicialização ou da última execução, detalhes e filtros. Falhas devem ser distintas da lista vazia e a coleta periódica deve parar ao sair da página.

Em 17/12/2026, o teste real no Colima encontrou seis containers e métricas dos três ativos. A janela Tauri isolada exibiu o contexto colima, três ativos com CPU e memória e três parados com a última duração. A interface também foi verificada com IPC simulado em Chromium e WebKit. Docker Desktop e Engine independente ainda precisam de validação em execução. Inspeção avançada, logs e gerenciamento ficam para as fases seguintes.

## 11 · Navegação por categorias

Aceite em 17/12/2026. A barra mantém Configurações fixa e os grupos são independentes. O seletor dá acesso a todas as páginas mesmo com grupos fechados. Chromium e WebKit verificaram teclado e largura de 190 pontos com IPC simulado. Na cópia nativa isolada, Testes permaneceu recolhido após encerrar e reabrir em Início. O grupo foi expandido novamente.

## 12 · Comandos e skills

Aceite com sugestões por pasta e agente, seleção por teclado, argumentos preservados, skills habilitadas do Codex e nova sessão com `/clear` sem apagar o histórico. Catálogos reais em pasta temporária e envio simulado. Consulte a [ADR 014](docs/adr/014-comandos.md).

## 13 · Ditado

Critérios de aceite para os dois agentes incluem captura local por iniciativa da pessoa, prévia, parada, cancelamento, inserção na seleção e revisão antes do envio. O Mac confirmou suporte local a pt-BR. Captura e permissões com microfone físico ainda precisam de validação. Consulte a [ADR 015](docs/adr/015-ditado.md).

## Validação de entrega

Em 17/12/2026 passaram 17 testes de interface e 18 testes Rust, além das verificações de tipos, formatação Rust, Clippy, prévias em navegador e testes nativos descritos acima. Os cinco testes opcionais com contas reais ficam fora da suíte padrão.

Duas amostras do processo principal cinco segundos após a abertura mostraram RSS de 60 e 79 MiB, excluindo WebKit e processos externos. Na execução de teste com conversas curtas, as maiores amostras observadas dos processos Claude e Codex foram de cerca de 175 e 320 MiB, respectivamente. Os valores dependem do ambiente e do trabalho executado.

Permanecem sem validação o uso em hardware Intel, sessões de longa duração e todas as combinações de MCP e Skills. A distribuição pública requer identidade Developer ID e notarização. A visão de futuro está na seção 28 da especificação.

## 14 · MCP Manager, fase 1

Aceite com banco vazio, cadastro reaberto, confirmação do processo STDIO, descoberta opcional de tools, resources e prompts, atualização manual, falha visível, desconexão e descarte do catálogo. [ADR 016](docs/adr/016-mcp.md). Seguem Explorer e Inspector, associações e permissões, adaptadores de runtime e Streamable HTTP, em etapas próprias.

Em 17/12/2026, a cópia macOS com banco isolado preservou o cadastro sem reconectar após reinício. A confirmação vinculada à janela permitiu cancelar e iniciar. Com Node e a instalação em cache do @sistemas/mcp 0.1.4, a janela e o teste Rust externo negociaram 2025-11-25, com 2 tools, 92 resources e 25 prompts. A janela mostrou as duas tools, permitiu atualizar, desconectar e remover o cadastro. Nenhuma tool foi invocada. O fluxo de download via npx não foi exercitado.

A fixture de tests/mcp-fixture.mjs passou na suíte Rust em modos legado, moderno vazio, timeout e saída inesperada. Na janela nativa, ao usar o caminho da fixture em Documents, a conexão expirou. A causa não foi confirmada. O teste com o servidor externo funcionou na mesma janela. Passaram 62 testes Vitest na repetição e 53 testes Rust na suíte padrão, além de fmt, Clippy, build e prévias de regressão em Chromium e WebKit.

## 15 · MCP Manager, fases 2 a 5

Critérios de aceite da [ADR 017](docs/adr/017-mcp-agentes.md) e evidências de 18/12/2026.

- Fase 2. Explorar detalhes, consultar prompts e recursos e lidar com erros de tools. O servidor Node controlado exercitou o protocolo. Na janela macOS, o chat Claude inseriu as duas respostas simuladas no rascunho por / e @ sem enviar.
- Fase 3. Associar por projeto, bloquear por padrão e revogar acesso sem excluir o cadastro. SQLite temporário e o servidor de sessão cobriram regras e revogação. A migração de 6 para 7 preservou o cadastro em ambos os arquivos de teste.
- Fase 4. Expor tools selecionadas sem sobrescrever configurações. Claude Code e Codex CLI reais em ambientes isolados e OpenCode 2.6.3 temporário em PTY descobriram o servidor controlado. A sessão filtrada foi exercitada separadamente com o SDK. O binário empacotado transmitiu dados nos dois sentidos pelo socket. Sem chamadas a modelos.
- Fase 5. Negociar sessões HTTP e atualizar o catálogo. Servidor HTTP controlado em loopback com credencial sintética e eventos STDIO simulados. Faltam verificação com endpoint HTTPS externo e credencial real do Chaves.

Passaram 63 testes Vitest e 59 Rust na suíte padrão, com 12 opcionais ignorados. Dois testes opcionais separados descobriram 2 tools, 92 resources e 25 prompts no @sistemas/mcp 0.1.4 por Node e npx offline, sem executar ferramentas. Passaram fmt, Clippy, build, prévias Chromium/WebKit e empacotamento local arm64. Distribuição universal e notarização ficam fora desta compilação.

## 16 · Resposta guiada

A [ADR 019](docs/adr/019-perguntas-estruturadas.md) substitui a inferência por texto da ADR 018. Aceite com campos definidos pelo pedido, respostas vinculadas ao turno e separação das autorizações. Vitest e Playwright usam IPC simulado. Rust verifica os adaptadores e a troca de mensagens com um processo isolado.

## 17 · Continuidade do ambiente de desenvolvimento

Critérios de aceite da [ADR 020](docs/adr/020-continuidade.md).

- Seletores legíveis em ambos os temas e operáveis por teclado. Permissões por agente e perfil MCP sobrevivem à reabertura. Regras e configurações MCP são recuperadas sem ampliar o acesso entre projetos.
- O Terminal abre na raiz e reutiliza a aba. Dois servidores em portas diferentes podem ser acompanhados em conjunto. Parar e reiniciar um preserva o outro.
- O Device Lab sugere a URL local, oferece outras portas e aceita edição. A tela retorna sem outro comando de início. O Docker reapresenta a tabela e filtros durante a atualização e suspende consultas fora da página.
- O chat entrega texto parcial, preserva o resultado final e suporta notificações sobrepostas. O envio do Codex dispensa a consulta adicional à lista de modelos.

Em 18/12/2026, o Vitest passou em 71 casos com IPC simulado. As prévias de identidade, leitura, conversa, Terminal, Device Lab e Docker passaram em Chromium e WebKit. Testes reais isolados cobriram a execução de dois servidores Node em portas efêmeras, Chromium, SQLite e PTY. A coleta local do Colima encontrou seis contêineres, três ativos com métricas. Os catálogos dos CLIs e a consulta de suporte de fala local também passaram.

Em seis inicializações locais de codex app-server com HOME e CODEX_HOME temporários e sem turn/start, o tempo até thread/start variou de 353 a 1.407 ms. As três consultas model/list mediram 1, 13 e 21 ms. São observações de inicialização sob carga de compilação. Não medem a latência da resposta do modelo. Um processo de teste emitiu eventos parciais e finais do Claude. O teste do chat simulou uma rajada de 25 notificações.

O app de depuração abriu com identificador isolado e inicializou o esquema 7 com integridade verificada. O serviço de automação da janela nativa não iniciou, por isso a navegação foi conferida nas prévias. As contas dos modelos não receberam prompts de teste.

Passaram 65 testes Rust padrão, fmt, Clippy sem avisos, TypeScript e build. O pacote universal local foi gravado em `releases/BORAX-1.3.1-workspace-universal.dmg`, preservando o instalador anterior. Verificados arm64 e x86_64, assinatura ad hoc, imagem e SHA-256. Sem notarização ou execução em Mac Intel físico.

## 18 · MCP global

Aceite em 18/12/2026. Cadastre uma vez e habilite por projeto na lista. Desabilitar preserva regras e configuração local, interrompe a conexão daquele projeto e bloqueia novas operações. Remover um projeto preserva o cadastro global. Veja a [ADR 021](docs/adr/021-mcp-global.md).

Passaram 72 testes Vitest e 66 testes Rust padrão, além de fmt, Clippy e build. A migração foi conferida em cópias em memória do banco 7 e com uma fixture de referência ao Chaves. A verificação de teclado, troca de projeto, recarga e desabilitação passou no WebKit e no Chromium com IPC simulado. Os testes de runtime usaram um servidor controlado.

## 19 · Atualização de capacidades MCP

Aceite da [ADR 022](docs/adr/022-retorno-atualizacao-mcp.md). Durante a consulta, mostrar progresso e impedir cliques repetidos. Finalizar somente após receber o catálogo, indicar o horário e distinguir alteração, resultado idêntico e falha. Permitir cancelar a conexão e limpar o resultado ao sair da sessão.

Verificação em 18/12/2026. Passaram 73 testes de interface, 67 testes Rust padrão, fmt, Clippy e build. O servidor Node isolado trocou uma ferramenta durante a atualização. Estados de catálogo idêntico, falha e desconexão foram verificados em memória. WebKit e Chromium confirmaram o progresso, o bloqueio de cliques repetidos e a mensagem de conclusão com IPC simulado.

## 20 · Versão de servidores MCP via npx

Aceite da [ADR 023](docs/adr/023-versao-mcp.md). Separar descoberta e atualização, preservar versões fixas, solicitar confirmação antes da parada, manter o projeto da conexão e mostrar a mudança de versão anunciada pelo servidor.

Em 18/12/2026 passaram 74 testes Vitest e 68 testes Rust, com 12 opcionais ignorados. A troca de versão foi simulada via IPC. O Rust verificou a montagem de argumentos e a suíte usou processos controlados. A consulta real de metadados encontrou @sistemas/mcp 0.1.5 em latest e 0.1.4 no cache local. Não houve execução do pacote novo.

## 21 · Prompts MCP no chat

Aceite da [ADR 024](docs/adr/024-prompts-mcp.md). Selecionar pelo nome, manter o texto do usuário separado, permitir revisão, consultar ao enviar e acompanhar o turno. Bloquear envio em caso de recusa ou mudança após revisão. Preservar o conteúdo no histórico e as aprovações.

Em 18/12/2026 passaram 78 testes Vitest e 69 Rust padrão. A interface simulou troca de agente, envio, alteração e recusa. A consulta opcional aos catálogos reais de Claude Code e Codex reconheceu as skills temporárias, sem iniciar turnos nas contas.

## 22 · Iniciar ambiente e containers

Aceite da [ADR 025](docs/adr/025-iniciar-docker.md). Reconhecer Colima ou Docker Desktop desconectado, mostrar progresso e consultar novamente ao terminar. Permitir iniciar cada container parado ou criado no contexto local. Recusar mudança de destino, IDs inválidos e estado incompatível.

Em 18/12/2026 passaram 81 testes Vitest e 71 testes Rust padrão. A detecção real identificou o Colima desconectado no Mac. A cópia de depuração com identificador isolado abriu e o SQLite passou na verificação de integridade. O início dos serviços e containers foi simulado com IPC em Chromium e WebKit e executáveis de teste para Colima e Docker. A partida real dos ambientes e containers permanece pendente.

## 23 · Parar container

Aceite da [ADR 026](docs/adr/026-parar-container.md). Permitir parar um container em execução e acompanhar a mudança de estado sem parar os demais. Em 18/12/2026 passaram 82 testes Vitest, 72 Rust padrão, fmt, Clippy, build e a prévia Docker em Chromium e WebKit. A parada foi simulada com IPC e CLI isolada. Nenhum container real foi parado.

## 24 · Fila do chat

Aceite da [ADR 027](docs/adr/027-fila-chat.md). Enviar durante a execução por Enter ou botão, preservar a ordem e as aprovações, remover pendências e retomar após parada ou falha.

Em 18/12/2026 passaram 87 testes Vitest, 74 testes Rust padrão, TypeScript, fmt, Clippy e o build de depuração. Chromium e WebKit simularam o envio e a remoção com IPC nos dois temas. SQLite temporário verificou a ordem, os limites, o isolamento e a continuidade pelo identificador oficial simulado. A verificação da fila com contas reais permanece pendente.

## 25 · Controles durante o processamento

Aceite da [ADR 028](docs/adr/028-controles-em-execucao.md). Trocar os três seletores enquanto o agente trabalha, preservar a fila e os pedidos pendentes, indicar o modo atual e separar a sessão de outro agente.

Em 18/12/2026 passaram 90 testes Vitest e 76 Rust padrão. Chromium e WebKit simularam os três seletores. O processo controlado verificou confirmação, recusa e correlação do pedido. O Claude real aceitou alterações em perfil temporário sem envio de prompt. O contrato foi gerado com o Codex local. A troca durante uma resposta de modelo real permanece sem validação.

## 26 · Instalação local e acesso a Documentos

Aceite da [ADR 029](docs/adr/029-identidade-local.md). Diferenciar a instalação local da compilação que iniciou o Colima, preservar o perfil e validar a assinatura do pacote instalado. Em 18/12/2026 o macOS registrou pedidos alternados de duas compilações com o mesmo identificador. A instalação em ~/Applications passou na verificação estrita de assinatura e recusou sobrescrita. Passaram 90 testes Vitest e 77 Rust padrão. A assinatura local ad hoc é específica de uma compilação.

## 27 · Conversas

Aceite da [ADR 013](docs/adr/013-navegacao.md). A navegação, o histórico e as ações do chat usam Conversas. Em 18/12/2026 passaram 91 testes Vitest, 77 Rust, TypeScript, fmt, Clippy, build e as prévias de navegação e conversa em WebKit e Chromium com IPC simulado. A instalação local atualizada passou na verificação estrita de assinatura.

## 28 · Visualização de imagens nas conversas

Aceite da [ADR 030](docs/adr/030-imagens-chat.md). Conferir miniaturas antes do envio, na fila e no histórico. Abrir a imagem inteira, mudar o zoom e recuperar os bytes após reiniciar.

Em 18/12/2026 passaram 92 testes Vitest, 79 Rust padrão, fmt, Clippy, TypeScript e build. Chromium e WebKit verificaram a visualização com PNG de 1400 × 900 e IPC simulado. SQLite temporário verificou fila, isolamento e reabertura. A cópia nativa isolada migrou do esquema 8 para 9 e o banco e o backup passaram na verificação de integridade. A instalação local passou na verificação de assinatura. Nenhuma imagem foi enviada a contas reais.

## Bori nas conversas

Aceite da [ADR 031](docs/adr/031-bori.md). Mostrar a marca no peito, animar o Bori junto ao estado de execução e retirá-lo quando houver pedido de interação ou fim do turno. Manter o texto com o mascote oculto, respeitar movimento reduzido e conservar a preferência após reabrir o banco.

Na revisão visual do Bori, conferir os óculos e o capuz nas duas poses. A marca deve permanecer visível na barriga durante a animação em ambos os temas.

## Apresentação do mascote do BÓRAX

A [ADR 032](docs/adr/032-prancha-bori.md) substitui a apresentação animada da ADR 031. Aceite em Início com a prancha original íntegra, sem cortes, nos dois temas e nas janelas de 850 × 600 a 1600 × 1000. Verificar abertura por teclado, retorno de foco, chat com símbolo estático e inclusão do PNG no pacote.

## Bori integrado

Aceite da [ADR 033](docs/adr/033-poses-bori.md). Verificar as sete poses transparentes nos temas claro e escuro, o controle de visibilidade e o movimento reduzido. Acompanhar o último turno sem repetir a comemoração ao reabrir a conversa. Preservar a prancha original no pacote.

## Leitura por voz

Aceite da [ADR 037](docs/adr/037-voz.md). Habilitar, desabilitar e silenciar sem reiniciar, com estados distintos no cabeçalho. Desabilitar interrompe a fala e limpa a fila. Silenciar não reproduz o que chegou no intervalo. Ler apenas o AUDIO_BRIEF, aprovações, perguntas curtas e erros, conforme as preferências, sem duplicar avisos e sem narrar a resposta completa. Ocultar o bloco na conversa. Persistir as configurações e manter os agentes funcionando quando a voz falha.

Em 19/12/2026 passaram 117 testes Vitest e 112 Rust padrão, com fmt, Clippy, TypeScript e build. O provider de teste usou processos `sh` reais para conferir fila, interrupção, desativação, silêncio, repetição, falha e um provider lento ao iniciar. O `say` do macOS sintetizou um arquivo AIFF localmente, sem reprodução. A prévia `tests/voice.mjs` passou no Chromium e no WebKit, nos dois temas, com IPC simulado. Os argumentos de Claude e Codex foram conferidos em testes de unidade, e o campo do Codex no contrato gerado pelo 0.146.0. O Claude real, em cópias bifurcadas de uma conversa, só devolveu o bloco com `--system-prompt-snapshot off`. Pendentes: um turno real do Codex com AUDIO_BRIEF, Windows e Linux em máquinas reais.

## Primeiro uso sem configuração

Aceite das ADRs [039](docs/adr/039-compatibilidade-clis.md), [040](docs/adr/040-instalacao-assistida.md), [041](docs/adr/041-ambiente-do-shell.md) e [042](docs/adr/042-atualizacao-e-assinatura.md), conforme o [plano](docs/PLANO-PRIMEIRO-USO.md). Sem agente pronto, chegar à primeira resposta só com cliques e o login no navegador. Detectar CLI instalado com o app aberto, versões incompatíveis, scripts do npm sem Node e variáveis do shell. Traduzir falhas em ações. Avisar sobre Git, Chrome e Node só nos recursos que dependem deles.

Em 19/12/2026 passaram 124 testes Vitest e 130 Rust padrão, com fmt, Clippy, TypeScript e build. Fixtures isoladas cobriram shell falso, nvm, fallback de shell quebrado, CLI criado depois da primeira consulta, script do npm sem Node, os estados do Claude, o PTY de configuração, a classificação de erros a partir do stderr sem gravá-lo, as Ferramentas da Apple ausentes e a escolha do pacote oficial do navegador de teste. A verificação real `local_agent_status_real` leu Claude Code 2.1.345 e Codex 0.146.0 desta máquina como prontos, com a origem da conta, sem enviar prompts. `tests/agent-setup.mjs` e as prévias de identidade e composer passaram no Chromium e no WebKit, nos dois temas. Pendentes: executar os instaladores e o login reais num usuário macOS sem os CLIs, baixar o navegador de teste e testar shells fish e nushell.

## Página Git

Conforme a [ADR 116](docs/adr/116-pagina-git.md). Aceite com busca pela mensagem do PO, vínculo por nome, commit e palpite, caminho até a principal, commit parcial, hook que recusa, remoto adiantado, cópia isolada e pull requests. Testes Rust com Git real em pastas temporárias, Vitest e prévia em Chromium e WebKit com IPC simulado. Falta conferir envio e pull request em um remoto real.

## Próximas propostas de produto

O [plano de produto](docs/PLANO-PRODUTO.md) reúne oito ideias. Os itens 1 e 2 já têm entregas descritas abaixo. O item 7 propõe selecionar elementos na prévia do Device Lab.

## Acompanhamento pelo Bori

Primeira entrega do item 1 conforme a [ADR 044](docs/adr/044-atividade-bori.md). Aceite com eventos simulados dos dois agentes, resultado fora de ordem, recusa, ações simultâneas, relógio, lista expansível e histórico anterior. A validação com contas reais fica separada dos testes automatizados.

## Subagentes

Implementado o [acompanhamento de subagentes](docs/PLANO-SUBAGENTES.md) da [ADR 045](docs/adr/045-subagentes.md). Aceite com duas execuções, confirmação tardia, falha individual, contagem sem duplicação, aprovação e término sem resultado. As prévias exercitam a expansão pelo teclado com os dois temas.

## Abas de conversa

Conforme a [ADR 098](docs/adr/098-abas-de-conversa.md). Aceite com duas conversas abertas e o estado de cada uma na aba, rascunho preservado ao trocar de aba, aviso de resposta nova numa aba oculta, ida para a aba que já mostra a conversa escolhida, fechamento sem encerrar a conversa e restauração das abas ao voltar à página. Testes com IPC simulado em ChatTabs.test.tsx. Falta conferir na janela nativa com agentes reais.

## Seletor de conversas

Conforme a [ADR 099](docs/adr/099-seletor-de-conversas.md). Aceite com grupos por situação, pesquisa sem acentos por título, agente e pasta, escolha pelo teclado, Esc e clique fora sem trocar a conversa. Testes em SessionPicker.test.tsx e no roteiro composer.mjs.

## Central de Alterações

Primeira entrega do item 2 do [plano de produto](docs/PLANO-PRODUTO.md) conforme a [ADR 046](docs/adr/046-central-alteracoes.md). Aceite com texto anterior preservado, arquivos novos e excluídos, bloqueio por concorrência e conflito, comparação no chat, retorno ao rascunho e prévia de sugestão de commit. Ainda pendente o ensaio com serviços reais.
