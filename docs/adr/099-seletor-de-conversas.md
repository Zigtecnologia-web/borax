# 099 · Seletor de conversas com pesquisa

**Estado**: implementada em 27/12/2026. Testes com IPC simulado. Ainda falta conferir na janela nativa com um histórico real longo.

## Contexto

O histórico de conversas usava um `<select>` nativo. Cada opção era uma linha só, como "Processando… · 2 na fila · Título · Claude Code", e a lista não tinha busca. Com muitas conversas, ficava difícil de ler e de achar uma conversa.

## Decisão

`SessionPicker.tsx` substitui o `<select>` na barra da conversa.

- O botão mostra a conversa atual em duas linhas: o título, e embaixo o agente, a situação, a fila, a subpasta e a data de criação. Sem conversa escolhida, mostra quantas existem no histórico.
- O painel abre com o foco na pesquisa, que procura no título, no agente e na subpasta sem diferenciar acentos nem maiúsculas.
- As conversas aparecem agrupadas em **Em andamento**, **Recentes** e **Encerradas**, nessa ordem, mantendo dentro de cada grupo a ordem de atividade que vem de `list_sessions`. **Nova conversa** fica no topo quando não há pesquisa.
- Teclado: ↑/↓ movem o cursor, Enter escolhe, Esc fecha e devolve o foco ao botão. O campo usa `combobox` com `aria-activedescendant` e a lista usa `listbox`, como o menu de comandos.
- Clicar fora fecha o painel sem escolher nada.

O backend não muda.

## Consequências

Os testes que trocavam a conversa com `fireEvent.change`, e o roteiro `composer.mjs` que usava `selectOption`, passam a abrir o painel e clicar na opção.
