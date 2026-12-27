# 034 · Aparelho flutuante no Device Lab

O botão Destacar aparelho abre a janela `device`, que mostra só a moldura. A janela não tem bordas, título nem sombra e tem fundo transparente. O tamanho é a moldura na escala escolhida mais 8 px de folga para os botões laterais. Assim o aparelho pode ir para outro monitor sem palco em volta.

A sessão do Chromium continua pertencendo à janela principal. A barra do Device Lab segue controlando URL, aparelho, rotação, recarga, captura e encerramento. `lab/float.rs` guarda o estado exibido e redimensiona a janela a cada mudança. Enquanto ela existe, `route` envia os quadros só para ela e o restante dos eventos para a principal. Mover a sessão para a janela flutuante exigiria duplicar a barra e coordenar duas sessões, porque o Lab mantém uma só.

O Chromium envia o próximo quadro só depois da confirmação do anterior. O quadro pendente da janela flutuante fica em `pending`. `lab_float_ack` confirma o quadro esperado e `lab_frame` libera o que chegou antes de a janela escutar. O fechamento libera o que ficou sem resposta. Cada quadro é confirmado uma única vez. O último quadro fica guardado para a janela que passa a exibir a tela, já que uma página parada não gera quadros novos.

O arraste usa `data-tauri-drag-region` na moldura e nas faixas do sistema. A capability `device-local` concede apenas escuta de eventos e início do arraste à janela `device`. Os comandos do aplicativo seguem a mesma regra da janela principal. `lab_float` valida o perfil, o modo, o estado, as dimensões e a escala na fronteira IPC.

A transparência no macOS exige `macOSPrivateApi` e o recurso `macos-private-api` do Tauri. O BÓRAX é distribuído fora da Mac App Store, então a restrição não se aplica. A janela começa sempre no topo, com zoom em degraus de 40% a 125%. Ela fecha junto com a janela principal e ao sair do Device Lab.
