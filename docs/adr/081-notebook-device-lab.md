# 081 · Notebook no Device Lab

O Device Lab ganhou o MacBook Air M1, no grupo Notebooks do seletor. O perfil usa a escala padrão de 1440 × 900 com DPR 2, que resulta nos 2560 × 1600 pixels físicos da tela. A identificação é a do Safari no macOS: User-Agent de Mac e `navigator.platform` MacIntel.

O notebook é emulado como desktop. `Metrics::mobile` é falso e o Chromium recebe `mobile: false`, orientação deitada sem rotação e nenhum ponto de toque. Ao escolher um notebook, o painel desliga Simular toque; ao voltar para um celular ou tablet, religa. A opção continua disponível para quem quiser testar uma tela sensível ao toque. O botão de girar fica desativado e o painel esconde a orientação.

No modo navegador, a página fica abaixo da barra de menus do macOS (24 px) e da barra do Safari (52 px), com viewport de 1440 × 824. Em tela cheia, a página ocupa os 1440 × 900 e não recebe safe area, como no macOS.

A moldura tem tampa com câmera na borda superior e uma base de alumínio com o entalhe de abertura, 70 px mais larga de cada lado e 30 px de altura (`Profile.base`). `outline` calcula o contorno total, usado no enquadramento do palco, na escala da janela flutuante e na exportação com moldura. Em Somente tela, a base some. A janela flutuante recebe `base` no estado e o Rust soma a base ao tamanho.

O Rust aceita desktops de 1024 × 500 a 1920 × 1200, sempre deitados. Os limites dos aparelhos móveis não mudaram. Na janela flutuante, só o notebook aceita largura acima de 1400 px e base diferente de zero.

Aceite. O Vitest verifica métricas, contorno, ausência de rotação e a moldura nos modos navegador, tela cheia e Somente tela. A prévia em WebKit e Chromium enquadra os sete modelos, confere o botão de girar desativado e a exportação com a base. O Rust verifica o tamanho da janela flutuante e rejeita notebook girado ou base em celular. O teste real lab_chromium confirmou 1440 × 824, DPR 2, zero pontos de toque e MacIntel.
