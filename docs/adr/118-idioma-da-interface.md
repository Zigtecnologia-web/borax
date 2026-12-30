# 118 · Idioma da interface

## Contexto

A interface existia só em português, com os textos escritos direto no código. Parte das mensagens vem do Rust, e algumas telas comparam esses textos para decidir o que mostrar.

## Decisão

- **Escolha.** Configurações → Idioma oferece Automático, Português e English. Automático usa português quando o sistema está em português e inglês nos demais casos. A troca vale na hora, sem reiniciar.
- **Catálogo.** O texto em português é a chave. `tr("Pedido de {0}", nome)` busca a tradução em `src/i18n/en.json`. Não há biblioteca externa. Um texto fora do catálogo aparece como está.
- **Mensagens do Rust.** Os comandos continuam respondendo em português e a tela traduz ao exibir, com `trm()`. Assim as comparações existentes não mudam e o histórico também aparece no idioma escolhido.
- **Fora da janela.** Diálogos nativos, notificações, ditado, páginas de erro do compartilhamento e pedidos aos agentes usam `pick()` e `say!` em `src-tauri/src/i18n.rs`. A tela informa o idioma pelo comando `set_language`.
- **O que não muda.** Conversas, tarefas, nomes, saída dos CLIs e respostas dos agentes. Os marcadores de anexos e de prompts MCP e a palavra `SUBTAREFA` continuam em português, porque o aplicativo os lê de volta.
- **Teste.** `src/i18n/catalog.test.ts` falha quando um texto não tem tradução. `src/i18n/exempt.json` lista o que fica igual nos dois idiomas. `tests/i18n.mjs` abre as páginas em inglês e procura texto em português ou cortado.

## Limites

- A instrução de voz e a descrição da ferramenta de páginas, lidas só pelos agentes, continuam em português. A voz tem idioma próprio em Configurações → Voz.
- Um texto que mistura mensagem do aplicativo com a saída de outro programa pode aparecer nos dois idiomas.
- O guia, o site e as notas de versão estão só em português.
- Versões anteriores do BÓRAX não reconhecem a preferência `language`. Para voltar a uma delas, escolha antes **Automático**.

## Aceite

- Trocar o idioma e ver menu, páginas, erros e datas mudarem sem reiniciar.
- Reabrir o aplicativo e manter a escolha.
- Conversas, tarefas e nomes de projetos ficam iguais nos dois idiomas.
