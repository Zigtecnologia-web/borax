# 036 · Tablets no Device Lab

O Device Lab ganhou o iPad mini (A17 Pro), com 744 × 1133 e DPR 2, e o Galaxy Tab S9, com 800 × 1280 e DPR 2. Os dois têm retrato e paisagem. Os perfis ficam em registry.ts, no grupo Tablets do seletor.

A identificação segue os navegadores reais. O Safari no iPadOS usa por padrão o User-Agent de Mac. Por isso o perfil do iPad informa Macintosh, `navigator.platform` MacIntel e cinco pontos de toque, a combinação que sites usam para reconhecer o iPad. O Chrome em tablet Android omite "Mobile" do User-Agent. `Metrics::platform` deriva a plataforma do User-Agent. A emulação passou a informar cinco pontos de toque para todos os aparelhos, como celulares reais, em vez de um.

Cada perfil define a própria moldura (`bezel`). Celulares mantêm 13 px. O iPad usa 44 px e o Galaxy Tab 36 px, uma aproximação visual das bordas reais. A câmera dos tablets fica na moldura: no topo do iPad em retrato e na borda longa do Galaxy Tab, em cima quando deitado. A barra de status continua visível em paisagem, com 24 px. A janela flutuante ([ADR 034](034-aparelho-flutuante.md)) recebe a moldura do perfil para calcular o tamanho.

A validação no Rust aceita larguras de 240 a 1024 px e alturas de 480 a 1400 px, o que cobre até o iPad Pro de 13 polegadas. O teste real lab_chromium confirmou no Chromium o viewport de 744 × 1089 no modo navegador, DPR 2, User-Agent de Mac, cinco toques e MacIntel.
