# Spec · Arte no padrão visual BÓRAX

Use esta especificação para criar uma arte nova (vídeo vertical ou imagem estática) com o mesmo design de `video/NOVELA.mp4` e `video/BORAX.mp4`. A referência de código é `video/producao/novela.py`. Em caso de dúvida, copie o que ele faz em vez de inventar.

## Escopo

- **Entrada:** um tema ou roteiro curto em português do Brasil, com até 8 cenas.
- **Saída de vídeo:** `video/<NOME>.mp4`, capa `video/Capa-<nome>.png` e legenda `video/Legenda-<nome>.txt`.
- **Saída estática:** `video/<NOME>.png` e legenda.
- **Script:** um arquivo novo `video/producao/<nome>.py`. Não altere `filme.py`, `novela.py` nem os vídeos existentes.
- **Ferramentas:** Python com Pillow, numpy e imageio-ffmpeg. Use as fontes do macOS e só a arte do repositório. Não baixe imagens, fontes nem músicas da internet.

## Formato

| Item | Valor |
| --- | --- |
| Tela | 1080 × 1920 px, vertical |
| Vídeo | H.264, 24 fps, yuv420p, `-crf 16`, AAC 160 kb/s, 48 kHz, `+faststart` |
| Duração | 32 s (768 quadros), salvo pedido diferente |
| Cenas | Até 8. Para a duração de cada uma, use a lista `DUR` de `novela.py` |
| Capa | Um quadro da última cena, salvo em PNG 1080 × 1920 |

Gere os quadros com Pillow e envie RGB24 cru para o ffmpeg pelo stdin, como na parte final de `novela.py`.

## Cores

| Nome | Hex | Uso |
| --- | --- | --- |
| `white` | `#faf9ff` | Texto principal, 1ª linha do título |
| `vio` | `#c2adff` | 2ª linha do título, balão do Bori, destaques |
| `ice` | `#83e6fa` | Rótulo do cabeçalho, barra de progresso, números de lista, borda selecionada |
| `soft` | `#c2c1df` | Texto secundário e rodapé |
| `mint` | `#83edbf` | Sucesso (ex.: "Plano aprovado", linha adicionada) |
| `rose` | `#ffacbb` | Linha removida em diff |
| `night` | `#15132b` | Texto sobre fundos claros |
| Cartão | `#201e39`, borda `#64578e` | Caixas de conteúdo |
| Cartão selecionado | `#382e61`, borda `ice` | Opção escolhida |
| Personagem secundário | `#2a2846`, borda `#7d74a8` | Cartão de nome |
| Balão claro | `#efeafd` | Fala de outro personagem |

Não introduza cores novas sem motivo. Para clima triste, use o fundo `sad` e a chuva de `novela.py`.

## Fundo

- **Base:** dois brilhos gaussianos sobre azul-noite. Copie exatamente as linhas de `bg` em `novela.py` (centros em (270, 970) e (980, 1330)).
- **Estrelas:** 100 pontos com `default_rng(32)`, cor `#766da5`, raio de 1 a 3 px, subindo devagar (`12 * T * c` px).
- **Chuva:** opcional, só em cena triste. São 140 traços `#5c6a9c` sobre o fundo `sad`.

## Tipografia

- **Fonte:** `/System/Library/Fonts/Avenir Next.ttc`. O índice 0 é para títulos e nomes, o índice 2 é para frases e balões.
- **Monoespaçada:** `/System/Library/Fonts/Menlo.ttc`, índice 0, para rótulos técnicos, números de lista e código.

| Elemento | Fonte | Tamanho | Posição |
| --- | --- | --- | --- |
| Título, 2 linhas | Avenir 0 | até 96 px, reduzido para caber em 880 px | centro x=530, y=404 e y=515 |
| Frase de apoio | Avenir 2 | 46 a 52 px | centralizada |
| Balão | Avenir 2 | 46 px, entrelinha 66 px | margem interna 45 px |
| Rótulo do cabeçalho | Menlo | 31 px, `ice` | alinhado à direita em x=970, y=243 |
| Rodapé | Avenir 2 | 32 px, `soft` | centro, y=1790 |
| Aviso legal | Avenir 2 | 26 px, `soft` | y=1790 e 1835 |

O título tem sempre duas linhas curtas: a 1ª em `white` e a 2ª em `vio`. Uma frase dividida em duas também serve. Exemplo: "Foi amor à / primeira pasta."

## Estrutura fixa de cada quadro

1. **Barra de progresso:** um segmento por cena em y=148, x = 100 + j·110, 98 × 6 px, raio 3. A parte vazia é `#484460`. O preenchimento em `ice` avança com o tempo da cena.
2. **Marca:** a função `logo()` de `novela.py` em (94, 204), escala 1.6, e "BÓRAX" em Avenir 0, 48 px, em (180, 242). Nunca redesenhe o logotipo.
3. **Rótulo do cabeçalho:** curto e técnico, por exemplo `macOS`, `DEVICE LAB` ou `PROJETOS`.
4. **Título:** duas linhas, exceto na cena final da marca.
5. **Conteúdo:** a partir de y≈640. Pode ser Bori, cartões, balões, lista ou diff.
6. **Rodapé:** "Ficção ilustrativa" ou "Demonstração ilustrativa". Na última cena, ele dá lugar aos avisos legais.

## Componentes

- **Caixa:** `rounded_rectangle` com raio 32, borda de 3 px e as cores da tabela.
- **Balão:** raio 34 e altura de 60 + 66 × linhas. A ponta é um triângulo de 44 px de base e 36 px de altura, voltado para quem fala. O texto é digitado a 34 caracteres por segundo. Fala de outro personagem usa `#efeafd`; fala do Bori usa `vio`. A tinta é sempre `night`. Reaproveite `balloon()` e `wrap()`.
- **Cartão de personagem:** 560 × 150, com um círculo e a inicial do nome, o nome em 54 px e o subtítulo em 30 px `soft`. Use só texto. **Nunca** use logotipo, ícone ou cor de marca de terceiros.
- **Lista numerada:** números `01`, `02`... em Menlo 40 px `ice` e o texto em Avenir 2, 50 px. Os itens aparecem um a um, a cada 0,55 s.
- **Pasta:** o polígono em `vio` com o nome do projeto, como na cena 6 de `novela.py`.

## Bori

As imagens estão em `src/assets/branding/bori-<pose>.webp`. Use a função `mascot()`: ela redimensiona com LANCZOS e faz o Bori flutuar com 9 px de amplitude (`sin(3t)`).

| Pose | Quando usar |
| --- | --- |
| `welcome` | Abertura, cumprimento, joinha, recusa educada |
| `thinking` | Dúvida, reflexão, cena triste (amplitude 4) |
| `attention` | Alerta real, como um erro encontrado. Evite em cenas leves, porque tem um ⚠ |
| `working` | Trabalhando, digitando, executando |
| `ready` | Pronto, animado, algo chegou |
| `done` | Final, comemoração, cena da marca |
| `error` | Falha, só quando a história pede |

Tamanho de 250 a 490 px de largura. Ele não pode encostar no rodapé: a base da imagem precisa ficar acima de y≈1740.

## Movimento

- **Curva:** `ease(t) = 1 − (1 − t)^4`, com `t` limitado a 0–1.
- **Título:** sobe 65 px ao entrar, a 2.4× a velocidade da cena, e a 2ª linha entra 0,09 s depois.
- **Bloco de conteúdo:** sobe 57 px ao entrar.
- **Balões:** sobem 30 px e começam a digitar. Dê tempo de leitura de pelo menos 1,2 s depois que o texto termina.
- **Ordem:** os elementos entram um de cada vez, nunca todos juntos. Não use giro, zoom brusco nem piscadas.

## Trilha

Sintetize a trilha com numpy, como em `trilha_novela.py`: pad, bell, bass, kick, snap e hat. Salve o WAV no diretório temporário do sistema. Ajuste o clima ao roteiro: tom menor para tensão, tom maior para a solução, e golpe de três notas descendentes só em virada dramática. Termine com fade de cerca de 1,2 s. Volume médio entre −32 e −10 dB e pico entre −10 e 0 dB.

## Texto e regras de conteúdo

- **Idioma e tom:** português do Brasil, frases curtas, leve e simpático. No máximo cerca de 60 caracteres por balão.
- **Afirmações sobre o BÓRAX:** só o que o `README.md` confirma. Ou seja: app para macOS, projetos locais, Claude Code e OpenAI Codex pelos CLIs oficiais, plano antes de executar, revisão das mudanças linha por linha e Device Lab. Não invente recursos, números nem comparações.
- **Outras marcas:** podem aparecer só pelo nome e com respeito, sem logotipos e sem dizer que são piores. Se aparecerem, a última cena precisa trazer: "<Marcas> são marcas de seus titulares. Sem afiliação."
- **Última cena:** sempre inclui "Demonstração ilustrativa da versão em desenvolvimento.".
- **Formato da peça:** não chame a peça de novela, capítulo ou episódio na tela, salvo pedido explícito.
- **Dados:** não mostre dados reais, credenciais, caminhos pessoais nem nomes de pessoas. Use exemplos fictícios como `meu-projeto` e `minha-loja`.
- **Última cena:** mascote em `done` ou `ready`, logo grande (escala 3.6) com "BÓRAX" em 135 px, slogan em 46 px e uma pergunta ou chamada em `ice`.

## Legenda do post

Escreva de 5 a 8 linhas curtas: um gancho, a história em uma frase, o que o BÓRAX faz e uma pergunta ao público. Depois vêm os avisos (ilustrativo e marcas, se houver) e as hashtags `#Borax #Programacao #InteligenciaArtificial #ClaudeCode #Codex`. Use como modelo `video/Legenda.txt` e `video/Legenda-novela.txt`.

## Como gerar e conferir

Rode a partir da raiz do projeto:

```sh
python video/producao/trilha_<nome>.py
python video/producao/<nome>.py preview
python video/producao/<nome>.py
python video/producao/verificar.py video/<NOME>.mp4 video/Capa-<nome>.png
```

1. O modo `preview` grava uma folha com um quadro do fim de cada cena, em `<nome>.jpg` no diretório temporário. Abra a imagem e revise as cenas antes de renderizar.
2. `verificar.py` confere a duração de 32 s, 768 quadros, H.264 1080×1920 a 24 fps, AAC 48 kHz, o volume e o tamanho da capa. Se a duração for outra, ajuste o verificador por argumento sem mudar o comportamento padrão.
3. Extraia 3 ou 4 quadros do MP4 final com o ffmpeg e confira o resultado.

## Critérios de aceite

- [ ] Fundo, cabeçalho, barra de progresso, logotipo e fontes idênticos aos de `novela.py`.
- [ ] Toda cena com título de duas linhas (exceto a final) e rodapé.
- [ ] Nenhum texto cortado, sobreposto ou encostado nas bordas (margem mínima de 80 px nas laterais).
- [ ] Bori acima do rodapé e com pose coerente com a cena.
- [ ] Cada balão legível por pelo menos 1,2 s depois de digitado.
- [ ] Nenhum logotipo de terceiros, e aviso de marcas se outras marcas forem citadas.
- [ ] Afirmações sobre o produto confirmadas pelo `README.md`.
- [ ] `verificar.py` passa, e os vídeos existentes continuam intactos.
- [ ] Passos de geração registrados em `video/producao/README.md`.

Na entrega, informe o que foi conferido de verdade e o que não foi. O áudio, por exemplo, só é medido pelo verificador. Ninguém ouve a trilha.
