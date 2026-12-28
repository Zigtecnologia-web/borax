# 105 · Vídeos como arquivo de trabalho

**Estado**: implementada em 27/12/2026.

## Contexto

O clipe recusava vídeos com "O arquivo excede 5 MiB". Os anexos da [ADR 007](007-anexos.md) entram no prompt: texto extraído ou imagem em base64. O Claude Code e o Codex não recebem vídeo como entrada do modelo. Ainda assim, os dois editam vídeos quando sabem onde está o arquivo, por exemplo com `ffmpeg` no terminal.

## Decisão

- O Rust reconhece o vídeo pelos primeiros 16 bytes: MOV e MP4 (contêiner ISO com marca de vídeo), WebM e MKV (EBML) e AVI. HEIC, AVIF e M4A usam o mesmo contêiner e continuam fora. O resto do arquivo não é lido.
- Limite de 2 GiB por vídeo e 4 GiB de vídeos por mensagem. Os limites de texto e imagens não mudam.
- A janela recebe só o nome, o tamanho e um token. O caminho, o dispositivo e o inode ficam no Rust (`attachments::video::Staged`), com as 64 seleções mais recentes da execução.
- No envio, o comando `stage_videos` resolve os tokens na pasta da conversa. Um vídeo que já está nessa pasta é citado pelo caminho relativo, sem cópia. Um vídeo de fora é copiado para `anexos/` na pasta da conversa. A cópia passa por um arquivo temporário e nunca substitui um nome existente (`nome (2).mov`). O comando confere espaço livre, recusa `anexos` que não seja pasta comum e recusa o arquivo que mudou depois da escolha. Remover o anexo antes de enviar não grava nada.
- O prompt recebe uma linha `[Vídeo anexado: "anexos/nome.mov"]`. Sem pergunta, a instrução padrão é "Pergunte o que fazer com o vídeo anexado.". O histórico, a fila e a revisão reconhecem a linha como cartão de vídeo ([ADR 068](068-anexos-enviados.md)).
- Um novo envio após falha reaproveita a cópia feita na mesma pasta.

## Consequências

- O modelo não vê o vídeo. O agente trabalha no arquivo com as ferramentas que tiver, como `ffmpeg`. O BÓRAX não instala nada.
- Os vídeos copiados ficam no projeto. Se o projeto usa Git, inclua `anexos/` no `.gitignore` para não versioná-los.
- A revisão de alterações ignora arquivos acima de 512 KiB, então vídeos não pesam nela.

## Aceite

Um `.mov` de mais de 5 MiB vindo de Downloads aparece como "Vídeo" no rascunho. Depois do envio, existe em `anexos/` com os mesmos bytes. O agente consegue acelerá-lo. Um arquivo `.mov` sem assinatura de vídeo continua recusado. Imagens e documentos mantêm limites e comportamento.

Testes: `attachments::video` (assinaturas, cópia atômica, nomes repetidos, vídeo dentro da pasta, link simbólico, arquivo alterado), `attachments::tests::video_over_image_limit_is_a_working_file_without_content`, `attachments::display::tests::video_markers_are_one_line_cards` e os casos de vídeo em Chat.test.tsx, todos com fixtures temporárias ou IPC simulado. A conferência real com o Claude Code e o Codex é manual.
