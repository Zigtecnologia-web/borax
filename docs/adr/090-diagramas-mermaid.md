# 090 · Diagramas Mermaid na leitura

**Estado**: implementada em 23/12/2026. Falta conferir na janela nativa.

## Contexto

O werk (n8n-io/werk) desenha diagramas dentro da resposta com uma ferramenta própria (`show_page`), um kit com `canvas.diagram` (layout ELK) e uma verificação oculta que recusa a página quando o desenho fica largo demais ou ilegível. O BÓRAX usa os CLIs oficiais e não controla o loop do agente. O Claude Code e o Codex já escrevem blocos ```` ```mermaid ```` quando o usuário pede um diagrama, mas o chat e o visualizador mostravam só o código.

## Decisão

- `Reading` (em Document.tsx) passa os blocos `mermaid` para `Diagram.tsx`, que vale para o chat e para os arquivos Markdown. As outras linguagens continuam em `Code`.
- Uso o Mermaid 13.0.0 com `@mermaid-js/layout-elk` 13.0.0, em versão exata como pede o projeto. Os dois são carregados só no primeiro diagrama, num chunk separado. O ELK fica como layout padrão; um diagrama pode escolher outro no front matter.
- Segurança: a saída do Mermaid 13 é inerte por construção (sem `<script>`, `on*`, `<style>` ou `foreignObject`, conferida por uma lista de permissão do próprio Mermaid). Configuro `securityLevel: "stricter"` e `imageLabels: false`, o CSP do Tauri bloqueia scripts inline e os cliques em links dentro do SVG não navegam. Blocos com mais de 20.000 caracteres ficam como código.
- Tema: as cores saem dos tokens do app (`--color-text-primary`, `--color-surface-elevated`, `--color-border` e outros) e da fonte `--sans`, lidos no ponto onde o diagrama está. O desenho é refeito quando o tema muda.
- Legibilidade, aprendida com a verificação do werk: se um fluxograma da esquerda para a direita precisar encolher para menos de 80% para caber, ele é desenhado de novo de cima para baixo e fica a versão mais estreita.
- Ações no diagrama: ampliar em tela cheia (zoom pelos botões, teclado, gesto ou ⌘ + roda; arrastar para mover), copiar o código e salvar como SVG ou PNG. O arquivo leva as cores resolvidas e a fonte Inter embutida; `save_diagram` (attachments.rs) confere o formato antes de abrir o seletor nativo e grava sem seguir links simbólicos.
- Caixas cujo rótulo é um caminho relativo com pasta (`src/Chat.tsx`, com `:linha` opcional) abrem o arquivo na leitura. Caminhos absolutos ou com `..` não viram links.
- Depois do desenho, o diagrama é verificado como no werk: mais de 14 caixas, desenho mostrado abaixo de 80%, texto saindo da caixa e contraste abaixo de 3:1. O que for encontrado aparece numa dica discreta. No chat, um botão escreve no rascunho um pedido de ajuste ao agente; num diagrama inválido, o botão pede a correção com o erro do Mermaid (linha e coluna).
- Todo turno leva aos dois CLIs uma orientação curta, somada à da voz: usar blocos mermaid em vez de desenho em ASCII, `flowchart TB`, no máximo 12 caixas, rótulos curtos, caminhos reais como rótulo e nenhuma cor fixa.
- Durante o streaming, o desenho espera 300 ms sem mudanças. Enquanto a cerca do bloco não fecha, a resposta ainda o está escrevendo e nada é desenhado; se ela nunca fechar, o desenho é tentado após 2,5 s sem mudanças. Até desenhar, um quadro "Gerando diagrama…" ocupa o lugar do bloco, e o código Mermaid não aparece. Só um diagrama inválido ou grande demais aparece como código, com um aviso no caso de erro. Um botão alterna entre o diagrama e o código.
- Os componentes do Markdown são criados uma vez, fora da renderização. Antes, cada renderização da tela gerava tipos novos e o React descartava e redesenhava todos os diagramas, que voltavam a mostrar o código por um instante a cada clique ou rolagem. Os desenhos prontos ficam num cache em memória (40 itens, por código, tema e largura), e um bloco montado de novo aparece de imediato, com os ids trocados pelos seus.
- Clicar numa caixa a destaca na cor de realce, com as setas e os rótulos dela; as caixas na outra ponta ficam legíveis e o resto esmaece. Clicar numa seta destaca as duas caixas. Clicar de novo, no fundo ou Esc limpa. A ligação vem do `data-ast` que o Mermaid 13 grava (`n:A`, `e:A>B`), sem reler o código.

## Alternativas

- Ferramenta `show_page` com kit e verificação oculta, como no werk: adotada depois, na [ADR 091](091-paginas-show-page.md), para páginas além de um diagrama.
- Mermaid 11: puxa uma versão do KaTeX com alerta de segurança e não tem a saída inerte do 13.

## Consequências

O pacote ganha cerca de 1,5 MB em chunks carregados sob demanda; a abertura do app não muda. O Mermaid 13 é uma versão maior recente com API nova, e atualizar exige rodar `tests/diagram.mjs`. A elkjs é distribuída sob EPL-2.0 ou GPL-3.0-or-later (ver THIRD_PARTY_NOTICES do pacote). A orientação aos agentes faz o Claude Code receber instruções em todo turno, com `--system-prompt-snapshot off` quando a versão aceita.
