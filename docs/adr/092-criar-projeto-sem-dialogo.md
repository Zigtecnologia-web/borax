# 092 · Criar projeto só com o nome

**Estado**: implementada em 25/12/2026. Falta conferir na janela nativa, incluindo o pedido de acesso a Documentos do macOS.

## Contexto

Criar um projeto pedia o nome e depois a pasta **pai** num diálogo do macOS. O diálogo tem "Nova Pasta" e um botão "Abrir", e a pessoa criava ou entrava na própria pasta do projeto, gerando `X/X`. O diálogo abria em local imprevisível. Um nome repetido só dava erro depois do diálogo, e o limite do nome era contado em caracteres na tela e em bytes no Rust.

## Decisão

- **Local padrão.** O comando `create_project(name, reuse)` cria a pasta em `~/Documents/BÓRAX/<nome>` (cria `BÓRAX` se faltar), cadastra e ativa. Não abre diálogo.
- **Nome repetido.** Sem `reuse`, uma pasta existente devolve a mensagem `EXISTS` e nada é alterado. A tela oferece **Abrir “nome”**, que repete a chamada com `reuse=true` e só cadastra a pasta existente.
- **Outro local.** O link **Criar em outro local…** mantém o fluxo anterior de `pick_project`, para quem precisa.
- **Validação.** `valid_name` passa a recusar nomes iniciados por ponto (pasta oculta no Finder). A tela aplica as mesmas regras, com o limite em bytes UTF-8, e mostra o erro abaixo do campo.

## Consequências

Na primeira criação o macOS pode pedir acesso a Documentos. Se a pessoa negar, a mensagem indica onde liberar. O local padrão é fixo; tornar o local configurável fica para depois, se houver pedido.
