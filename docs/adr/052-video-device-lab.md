# 052 · Gravação no Device Lab

Aceita em 20/12/2026.

## Decisão

Após confirmação, a janela principal desenha os quadros da aplicação em um canvas a até 24 quadros por segundo. O MediaRecorder codifica MP4 com H.264 sem áudio. A gravação dispensa acesso à tela do sistema e ao microfone. O tamanho inicial fica fixo e mudanças de orientação preservam as proporções.

O vídeo fica em memória por até três minutos, com parada antecipada ao receber 48 MiB de blocos codificados. Ao parar, o último bloco completa o arquivo. O comando Rust recebe os bytes por IPC, limita o total a 64 MiB, confere a estrutura externa do contêiner e solicita um destino pelo seletor nativo. Cancelar o seletor descarta o vídeo.

## Critérios de aceite

- Cancelar a confirmação ou pressionar Esc mantém a sessão sem iniciar o gravador.
- Confirmar mostra o tempo e permite parar independentemente da sessão.
- Sair do Lab, trocar ou encerrar a sessão ou destacar o aparelho finaliza a gravação, pois os quadros da janela principal deixam de representar a sessão original.
- A prévia verifica a decodificação do MP4 em Chromium e WebKit com imagem e IPC simulados. Rust rejeita contêineres truncados antes do seletor.
