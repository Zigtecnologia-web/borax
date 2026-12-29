# 110 · Velocidade do vídeo no Device Lab

Decisão de 29/12/2026. Complementa as ADRs [052](052-video-device-lab.md) e [061](061-exportar-moldura.md).

A confirmação de gravação oferece **Velocidade do vídeo**, com 1x (padrão) e 2x. A escolha vale só para aquela gravação. O contador do botão e o limite de três minutos seguem o tempo real.

Em 2x, `speed.ts` dobra a escala de tempo do filme e das faixas no MP4 (caixas mvhd, mdhd e sidx) antes de enviar ao Rust. Os quadros não são recodificados: não há perda de qualidade, espera nem dependência de ffmpeg. O arquivo mantém o tamanho, com metade da duração e o dobro de quadros por segundo. O comando de gravação e as permissões não mudam.

## Aceite

- Em 1x, os bytes gerados pelo navegador não são alterados.
- Em 2x, só as escalas de tempo mudam, conferido em speed.test.ts com um MP4 sintético.
- `tests/device-lab.mjs` grava e decodifica vídeos reais no navegador, com quadros e salvamento simulados, e confere a duração em 1x e 2x.
