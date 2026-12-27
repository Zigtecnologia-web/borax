# 061 · Moldura opcional nas fotos e nos vídeos

Decisão de 21/12/2026. Complementa as ADRs [052](052-video-device-lab.md) e [053](053-molduras-device-lab.md).

Cada confirmação começa com **Incluir moldura do dispositivo** desmarcado. Sem a seleção, o PNG original do Chromium e o fluxo de vídeo da aplicação permanecem inalterados. Ao marcar, a captura usa a configuração do momento da confirmação. O vídeo acompanha as mudanças de aparelho e orientação dentro das dimensões iniciais. Em **Somente tela**, a opção usa a moldura realista na exportação e preserva a preferência do painel.

O canvas desenha a moldura a partir do perfil e das métricas do Device Lab. A iluminação e os indicadores são aproximações dos efeitos CSS da prévia. O PNG mantém transparência ao redor do dispositivo. O MP4 usa fundo neutro e limita o lado maior a 1600 pixels com moldura. O fluxo continua usando os comandos Rust de gravação existentes, sem novas permissões.

## Aceite

- Cancelar ou pressionar Esc dispensa a confirmação sem exportar.
- Sem moldura, o arquivo inclui apenas a aplicação. Com moldura, inclui o aparelho e as barras do sistema, sem grade ou guias de teste.
- A prévia em Chromium e WebKit usa IPC simulado, gera PNGs em ambas as orientações dos seis modelos e decodifica vídeos com e sem moldura. A validação do seletor nativo e da gravação em disco é manual.
