# 008 · Identidade BÓRAX

Aceita em 17/12/2026 para a versão 1.3.0.

## Decisão

A identidade Mineral Intelligence usa o monograma B facetado de `src/mark.svg`. O script `scripts/icon.sh` gera a variante monocromática e os ícones PNG e ICNS. O cabeçalho central mostra a marca quando a navegação está recolhida.

As cores de interface e as famílias tipográficas ficam em `src/tokens.css`. O tema escuro segue o [ADR 088](088-tema-escuro-werk.md). A Inter é local, com licença em `public/licenses`. O código usa a fonte monoespaçada do sistema ([ADR 087](087-tipografia-werk.md)). O tema Sistema acompanha o macOS. A área ANSI mantém o fundo escuro nos dois temas. Verde sinaliza disponibilidade e adições em diffs. Para texto branco pequeno, os fundos de ação usam misturas dos violetas com preto. O menor contraste aceito para os textos medidos é 4,5 para 1.

O nome visível passa a BÓRAX. Mantemos `app.devstudio.local`, o binário `dev-studio` e o nome técnico do cliente Codex. Mudar o identificador do pacote isolaria o banco anterior e a trava de execução. A versão de teste pode substituir o identificador apenas na compilação local.

## Aceite

- Manter rotas, atalhos, abas de contexto, seletores, painéis e persistência.
- Conferir aparência, interações e largura no Chromium e WebKit com IPC simulado, incluindo 850 × 600 e a largura mínima de painel de 190 px.
- Verificar abertura e restauração das preferências em uma janela macOS isolada e validar o DMG universal.

## Paleta clara em 21/12/2026

A [tela inicial](../preview/inicio-light.png) e as [conversas](../preview/galeria-claro.png) usam fundo bege #F2E9DA, menu e painel de Arquivos com o mesmo creme #FBF4E6. A referência é a cor de fundo indicada pelo usuário. Os textos usam tons neutros quentes e as ações mantêm o violeta da marca.

Aceite em tests/identity.mjs com IPC simulado. O modo Claro e o modo Sistema com aparência clara devem ter a mesma paleta. O modo Escuro deve preservar as cores anteriores. Continuam válidos os critérios de contraste e largura da decisão original.
