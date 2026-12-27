# 082 · Motor WebKit e Simulador do iOS no Device Lab

Até aqui todos os aparelhos rodavam no Chromium. Os perfis da Apple só se identificavam como Safari, então diferenças reais do motor (rolagem com elástico, `100vh`, campos de data, CSS mais novo) não apareciam.

O painel do aparelho ganhou o campo **Motor**: Chromium ou WebKit (Safari). O WebKit é o build mantido pelo Playwright, controlado direto do Rust pelo protocolo de inspeção dele, sem Node (`lab/webkit.rs`). O processo, o pipe nos descritores 3 e 4 e o encerramento do grupo de processos são os mesmos do Chromium (`browser::Pipe`). A sessão aceita as mesmas entradas e emite os mesmos eventos: quadros, captura, carregamento, console, foco, rolagem e navegação. Trocar o motor reabre a página atual numa sessão nova.

O WebKit tem três níveis: o navegador, o page proxy (entrada, transmissão, diálogos) e o alvo da página, alcançado por `Target.sendMessageToTarget`. Uma navegação pode criar um alvo provisório, preparado como o primeiro e adotado em `Target.didCommitProvisionalTarget`. O toque vira tap num clique curto e rolagem no arraste. As teclas de edição usam os comandos do macOS. A rede usa o mesmo filtro do Chromium: o documento fica na origem escolhida e as requisições só alcançam o loopback, por interceptação e por um proxy inexistente no contexto.

O BÓRAX procura o WebKit em `~/Library/Caches/BORAX/webkit/<revisão>` e no cache do Playwright. Sem ele, o painel oferece o download de cerca de 100 MB, após confirmação, do CDN do Playwright, na revisão do `browsers.json` do Playwright 1.64 para a versão do macOS (2251 no macOS 14, 2370 no 15 e no 26). O Playwright não publica somas de verificação, então o download depende do HTTPS do host oficial, como o do Chromium.

Limites declarados na interface e por aviso na sessão: não é o Safari do iOS, não há CPU lenta, tamanho do texto nem safe area na página.

Para o Safari real do iPhone e do iPad, os perfis iOS têm o botão **Abrir no Simulador do iOS**. O Rust lista os simuladores com `xcrun simctl`, escolhe o do modelo (ligado de preferência), liga, abre o Simulator e chama `simctl openurl` com a URL validada como local. Sem o Xcode completo, o botão mostra o motivo.

Aceite. O teste real `lab_webkit_conditions` abre a página no WebKit e confere viewport, modo escuro, movimento reduzido, fuso, idioma, localização, console, erro HTTP, foco, rolagem, rolagem espelhada, navegação, bloqueio de outra origem, captura e quadros. O Rust testa a escolha do pacote do WebKit, das teclas de edição, do tamanho da transmissão e do simulador. O Vitest troca o motor e confere a sessão nova na página atual. O Simulador não foi verificado nesta máquina, que não tem o Xcode.
