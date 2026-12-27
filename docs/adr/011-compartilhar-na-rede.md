# 011 · Compartilhar na rede local

Aceita em 17/12/2026.

## Contexto

O Device Lab simula o aparelho num Chromium, que não substitui o teste num celular de verdade (Safari, teclado virtual, sensores, desempenho). Abrir a aplicação local no celular exige que o servidor de desenvolvimento escute na rede (`vite --host`) e aceite outro Host e outra origem. Sem isso, o celular não alcança `localhost` do Mac, e o Vite recusa o WebSocket de HMR vindo de outra origem.

## Decisão

1. O botão de QR Code na barra do Device Lab chama `lab_share` com a URL informada. O Rust (src-tauri/src/lab/share.rs) abre um proxy HTTP no IPv4 privado do Mac, em porta aleatória. Wi-Fi e Ethernet (`en*`) têm preferência sobre pontes e túneis de VPN. Endereços públicos e link-local são ignorados.
2. O QR Code aponta para `http://<ip>:<porta>/__borax/<token>`, com token aleatório de 192 bits lido de `/dev/urandom`. Essa entrada grava um cookie `HttpOnly; SameSite=Lax` e redireciona para o caminho da URL local. Toda outra requisição da página sem o cookie recebe 403.
3. O proxy reescreve Host, Origin e Referer para a origem local e remove o cookie de acesso antes de repassar. Assim o servidor de desenvolvimento não precisa de `--host`, `allowedHosts` nem CORS extra. Requisições comuns seguem com `Connection: close`. Pedidos de Upgrade passam sem interpretação, o que mantém o HMR.
4. Aplicações costumam chamar a API por URL absoluta, como `VITE_API_URL=http://localhost/v1`. No celular, `localhost` é o próprio aparelho. Por isso o proxy remove `Accept-Encoding` e reescreve, em respostas de texto (JS, JSON, HTML, CSS, XML) de até 32 MiB e no cabeçalho Location, os endereços `http://localhost`, `127.0.0.1` e `[::1]`, também na forma `http:\/\/` do JSON. A porta da página vira a origem do proxy. As demais viram `/__borax/<token>/N`, que o proxy encaminha para a porta N local. Só ficam liberadas as portas citadas pela própria aplicação. O token vai no caminho porque chamadas com `fetch(..., { credentials: 'omit' })` não enviam o cookie de acesso. Sem isso, o captcha do mais_estudo recebia 403 e mostrava "Serviço indisponível no momento". Para o celular, página e API passam a ter a mesma origem, sem CORS. A API recebe Origin e Referer da página local, como no navegador do Mac.
5. Nos cookies da resposta, o proxy remove `Domain` e `Secure` e troca `SameSite=None` por `Lax`, para que a sessão da API funcione no endereço HTTP do celular.
6. O QR Code é gerado em Rust pelo crate `qrcode`, sem recursos padrão, e entregue como SVG simples exibido num `<img>`.
7. O compartilhamento é independente da sessão do Chromium. Termina pelo botão Parar, ao sair do Device Lab e ao fechar o aplicativo. Encerrar derruba as conexões abertas.

## Segurança

- Só aceita destinos HTTP de `localhost`, `127.0.0.1` ou `[::1]`, resolvidos para loopback. HTTPS local fica de fora porque o celular receberia o certificado de `localhost`.
- O proxy só escuta no IP privado escolhido, nunca em `0.0.0.0`. O acesso depende do token, comparado em tempo constante. Cabeçalho limitado a 64 KiB e até 128 conexões simultâneas.
- Quem tiver o QR Code ou o link, na mesma rede, acessa a aplicação enquanto o compartilhamento estiver ativo. O painel informa isso. Use em redes confiáveis.

## Alternativas descartadas

- Exibir `http://<ip>:5173` diretamente: exige `vite --host` e configuração de host e origem em cada projeto.
- Túneis públicos (ngrok, Cloudflare Tunnel): expõem a aplicação na internet e dependem de contas externas.

## Limitações

- Somente HTTP sem TLS. APIs que exigem contexto seguro (câmera, service worker, clipboard) não funcionam no celular fora de `localhost`.
- URLs montadas em tempo de execução (por exemplo `"http://" + host`), respostas comprimidas, binárias ou acima de 32 MiB e WebSockets para outras portas não são reescritos.
- Uma porta só fica acessível depois que a aplicação a cita numa resposta.
- Na primeira vez, o firewall do macOS pode pedir permissão para conexões de entrada. Redes com isolamento de clientes (Wi-Fi de visitantes) impedem o acesso.
