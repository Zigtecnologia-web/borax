# 010 · Device Lab

Aceita em 17/12/2026.

## Contexto

O Device Lab exibe uma aplicação web local dentro de um smartphone virtual. O BÓRAX usa Tauri 2 com WKWebView no macOS. Um iframe nessa WebView não altera o User-Agent, o devicePixelRatio, o suporte a toque, a orientação de tela nem as safe areas da página carregada. Mostrar esses controles com um iframe seria apresentar configurações fictícias.

## Decisão

1. O Rust inicia sob demanda um Chromium sem interface, com perfil temporário, e o controla pelo Chrome DevTools Protocol em `--remote-debugging-pipe`. Ele usa o Chromium do cache do Playwright ou o Google Chrome instalado. Não há porta de depuração aberta nem dependência de Node em tempo de execução.
2. `Emulation.setDeviceMetricsOverride`, `setUserAgentOverride`, `setTouchEmulationEnabled` e `setSafeAreaInsetsOverride` aplicam o perfil. A navegação só começa depois da resposta do último override, porque o renderer pode responder depois dos comandos de página. Sem essa espera, a primeira requisição às vezes saía sem User-Agent, toque e safe area.
3. A tela é transmitida por `Page.startScreencast` em JPEG e desenhada num `<img>` dentro da moldura. Ponteiro, toque, roda do mouse, teclas e texto colado são convertidos para coordenadas lógicas e enviados por `lab_input`.
4. A moldura é feita em HTML e CSS, sem imagens de aparelhos. Cada modelo é um perfil em `src/device-lab/registry.ts`. O zoom altera só a escala visual. Viewport, DPR e insets vêm do perfil.
5. O Rust permite uma sessão por vez. Uma nova sessão, a saída do módulo, o botão Encerrar e o fechamento do aplicativo encerram o grupo de processos do Chromium e apagam o perfil.
6. Os screenshots usam `Page.captureScreenshot` e contêm só a área da aplicação, sem a moldura. `lab_save` valida o PNG, gera o nome e abre o diálogo de salvar na pasta `screenshots` do projeto ativo, ou na raiz do projeto quando essa pasta não existe.

## Segurança

- Aceita somente URLs HTTP ou HTTPS de `localhost`, `127.0.0.1` ou `[::1]`, sem credenciais.
- A página principal só navega dentro da origem informada. As requisições que ela faz podem ir a qualquer porta de `localhost`, `127.0.0.1` ou `[::1]`, como uma API em `http://localhost/v1` ao lado do Vite. A primeira versão liberava só a origem exata, o que bloqueava essas APIs. O Fetch do CDP recusa os demais endereços, e um proxy inexistente impede que o tráfego que não seja de loopback saia da máquina.
- Downloads são negados, diálogos JavaScript são recusados e o seletor de arquivos é interceptado. Câmera, microfone, localização e notificações não são concedidos.
- O processo recebe ambiente vazio e HOME temporário. Não recebe credenciais nem acesso às APIs do BÓRAX.

## Alternativas descartadas

- Iframe na WebView do Tauri: não emula UA, DPR, toque nem safe areas.
- Playwright como biblioteca: exigiria Node em tempo de execução para fazer o mesmo que o CDP direto.
- Simulador do Xcode e emulador Android: fora do escopo e pesados demais.

## Limitações

- O motor é sempre o Chromium. Perfis de iPhone reproduzem dimensões, UA e safe areas, mas não o WebKit nem o Safari.
- O modo Navegador reserva a barra de status e a área inferior, e o viewport encolhe na mesma medida. `screen.width` e `screen.height` continuam com o tamanho físico. O modo Tela cheia (PWA) reproduz `viewport-fit=cover`, com a página sob as barras e as safe areas informadas. Não há barra de endereço do Safari nem do Chrome, então o viewport do modo Navegador é maior que o de um navegador real.
- Os insets de Android são aproximações da barra de status e da navegação por gestos.
- Não há teclado virtual. Métodos de entrada compostos (IME) podem não funcionar.
- APIs fora da máquina, login com provedores externos, CDNs e fontes remotas ficam bloqueados. A API local precisa aceitar a origem do front (CORS), como num navegador comum.
- É preciso ter o Google Chrome instalado ou executar `npx playwright install chromium`.

## Controle da sessão em 20/12/2026

Como o Lab mantém uma sessão por vez, um único botão acompanha o estado da sessão. Durante o carregamento e com a página pronta, o botão permite encerrar. Ao encerrar ou ocorrer uma falha, volta a oferecer a abertura. Enter no campo de URL continua abrindo o endereço informado.
