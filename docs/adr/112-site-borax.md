# 112 · Página pública do BÓRAX

A apresentação do produto fica em `site/`. O GitHub Actions envia apenas essa pasta ao GitHub Pages quando ela muda na master. O site usa arquivos estáticos, fontes locais e as poses oficiais do Bori. O aplicativo desktop mantém a própria interface e o próprio processo de publicação.

As capturas mostram o projeto fictício Trilhas. Para renová-las, execute `npm run build` e `node tests/site-captures.mjs` com Chromium do Playwright e cwebp instalados. A prévia usa IPC simulado e um quadro de demonstração no Device Lab. Revise as três imagens antes de publicar. Não capture sessões de trabalho.

Ao divulgar outra versão, atualize o selo e os três endereços de instaladores em `site/index.html`. Confira os arquivos na release correspondente.

## Aceite

Execute `node tests/site.mjs` com Chromium e WebKit. O teste verifica larguras de 320 a 1440 pixels, controles do carrossel, galeria ampliável, perguntas frequentes e menu móvel. Use `SITE_URL=https://zigtecnologia-web.github.io/borax/ node tests/site.mjs` para repetir a verificação na página publicada.
