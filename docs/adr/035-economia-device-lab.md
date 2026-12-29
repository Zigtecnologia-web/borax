# 035 · Economia de recursos no Device Lab e no Bori

O Chromium do Device Lab é o maior consumo do BÓRAX, com cerca de 117 MB em quatro processos. Antes ele continuava aberto e transmitindo quadros depois que o usuário saía do Lab.

Agora o Lab é considerado visto quando a página está aberta ou quando o aparelho está destacado ([ADR 034](034-aparelho-flutuante.md)). Fora disso, o comando `screencast` pausa a transmissão e o Chromium deixa de codificar, enviar e decodificar quadros. A volta é imediata. Depois de cinco minutos sem ninguém vendo a tela, a sessão é encerrada e a memória é liberada. Ao voltar ao Lab, a mesma URL reabre sozinha. O perfil do Chromium é temporário, então o estado da página recomeça do zero. O login é reposto da memória ([ADR 109](109-login-entre-sessoes-do-lab.md)). Cinco minutos cobrem uma consulta rápida a outra tela sem perder a sessão.

As sete poses do Bori passaram de PNG para WebP com qualidade 90, de 1.087 KB para 180 KB. A transparência é idêntica e a diferença média nos pixels visíveis fica em cerca de 5/255, imperceptível nos tamanhos exibidos. A resolução continua adequada para telas Retina. O script scripts/bori.mjs grava WebP direto pelo canvas do Chromium.

Medição da release em 18/12/2026, no Início e sem o Lab: 69 MB (app 22, WebContent 28, GPU 13 e rede 6), contra 79 MB antes. A CPU parada fica em 0% e a interface abre em 0,25 a 0,32 s. O pacote caiu de 21,26 MB para 20,36 MB.
