# 093 · Início para continuar, Projetos para administrar

**Estado**: implementada em 25/12/2026. Falta conferir na janela nativa, com conversas e tarefas reais.

## Contexto

Início, Projetos e Conversas (e Tarefas) sem projeto ofereciam os mesmos botões **Novo projeto** e **Abrir projeto existente**, e duas delas repetiam a lista de projetos. O "Acesso rápido" do Início repetia o menu lateral. Quem já tinha projetos quase não via o Início: a abertura ia direto para Projetos ([ADR 086](086-retomar-projeto.md)).

## Decisão

Cada tela passa a ter uma função só.

- **Início (`Home.tsx`).** Sem projetos, mostra "Comece por aqui", com o botão **Criar meu primeiro projeto** e o link para abrir uma pasta existente. Com projetos, mostra "Continue de onde parou": o projeto ativo (ou o último), até três conversas não arquivadas, com o estado quando estão em execução, aguardando aprovação ou com falha, a linha **Nova conversa** e até três tarefas em aberto, as atrasadas primeiro. Cada linha ativa o projeto, se preciso, e abre a conversa pelo `ChatPosition` ou a página Tarefas. O "Acesso rápido" sai.
- **Projetos.** É o único lugar com a lista completa e as ações de criar, abrir, favoritar, mostrar no Finder e remover.
- **Conversas e Tarefas sem projeto.** Mostram apenas "Abra um projeto para…" e o botão **Ir para Projetos**.
- **Abertura do app.** O último projeto continua sendo restaurado com o MCP dele (ADR 086), mas o app fica no Início em vez de ir para Projetos.

## Consequências

O Início faz duas leituras locais (`list_sessions` e `list_tasks`) do projeto mostrado; falhas deixam as seções vazias, sem erro. Escolher um projeto em Conversas ou Tarefas passa a exigir um clique a mais, por Projetos ou pela barra lateral.
