# 096 · Releases por tag na master

## Decisão

Uma tag identifica um commit e não guarda a branch em que foi criada. Aceitamos tags novas, leves ou anotadas, cujo commit seja ancestral ou a ponta de `origin/master`. O checkout traz o histórico completo. O modo manual serve para conferir os pacotes sem criar uma release.

A matriz compila o DMG universal do script local, o instalador NSIS x64 e o pacote Debian amd64. O pacote Debian usa o identificador ASCII `borax` e conserva BÓRAX no menu. A compilação tem acesso de leitura. Só o job de publicação recebe escrita, após sucesso dos três pacotes. Ele baixa os artefatos da própria execução, calcula SHA-256 e cria a release para a tag existente.

## Limites

O macOS continua como plataforma de referência. A assinatura ad hoc verifica a integridade local e não inclui notarização. O instalador Windows não tem certificado de editor. Os pacotes experimentais para Linux e Windows não oferecem os frameworks Apple, o Chaves nem os instaladores de navegador do macOS.

No Windows, a gravação atômica do editor, os snapshots de Alterações, a ponte de ferramentas MCP e páginas, o Device Lab e a gestão de grupos de processos de servidores dependem de mecanismos Unix. Até haver implementações equivalentes, as operações ficam indisponíveis para preservar o isolamento. O chat pode usar executáveis nativos no PATH sem a ponte.

A [ADR 111](111-lab-e-mcp-multiplataforma.md) substitui este limite para o Device Lab com Chromium, a ponte de ferramentas MCP, as páginas e o download do navegador de teste.

## Aceite

- Uma tag externa à master não aciona a matriz. Uma tag de um commit anterior da master também é válida.
- A execução manual termina com os três pacotes disponíveis nos artefatos e sem release.
- Uma nova tag elegível publica uma release única com os três pacotes e SHA256SUMS.
