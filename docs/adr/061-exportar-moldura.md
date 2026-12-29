# 061 · Moldura opcional nas fotos e nos vídeos

Decisão de 21/12/2026. Complementa as ADRs [052](052-video-device-lab.md) e [053](053-molduras-device-lab.md).

Desde 29/12/2026, cada confirmação começa com **Incluir moldura do dispositivo** marcado, na foto e no vídeo. Antes, começava desmarcado. Sem a seleção, o PNG original do Chromium e o fluxo de vídeo da aplicação permanecem inalterados. Com a opção marcada, a captura usa a configuração do momento da confirmação. O vídeo acompanha as mudanças de aparelho e orientação dentro das dimensões iniciais. Em **Somente tela**, a opção usa a moldura realista na exportação e preserva a preferência do painel.

O canvas desenha a moldura a partir do perfil e das métricas do Device Lab. A iluminação e os indicadores são aproximações dos efeitos CSS da prévia. Desde 29/12/2026, o PNG e o MP4 usam fundo preto ao redor do dispositivo. Antes, o PNG era transparente e o MP4, cinza. O MP4 limita o lado maior a 1600 pixels com moldura. O fluxo continua usando os comandos Rust de gravação existentes, sem novas permissões.

## Aceite

- Cancelar ou pressionar Esc dispensa a confirmação sem exportar.
- Sem moldura, o arquivo inclui apenas a aplicação. Com moldura, inclui o aparelho e as barras do sistema, sem grade ou guias de teste.
- A prévia em Chromium e WebKit usa IPC simulado, gera PNGs em ambas as orientações dos seis modelos e decodifica vídeos com e sem moldura. A validação do seletor nativo e da gravação em disco é manual.
