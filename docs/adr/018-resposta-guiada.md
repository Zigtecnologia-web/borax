# 018 · Resposta guiada na conversa

Substituída pela [ADR 019](019-perguntas-estruturadas.md). A implementação descrita abaixo foi removida.

Skills podem perguntar em texto no fim de um turno. O chat mantém a resposta integral e oferece um formulário local a partir do último bloco do assistente. O componente recebe texto, estado de bloqueio e uma função que acrescenta a resposta ao rascunho. Nenhum comando IPC novo é necessário.

Para escrever uma pergunta compatível, use uma linha por opção e numere a partir de 1. Use caixas Markdown ou indique seleção múltipla quando couber.

    Qual o nome do projeto?

    Qual banco quer utilizar?
    1: PostgreSQL
    2: MySQL

    Quais recursos?
    - [ ] Docker
    - [ ] Redis

## Critérios de aceite

- Oferecer texto para o nome do projeto, seleção única para até cinco opções, lista suspensa acima disso e caixas para seleção múltipla explícita.
- Manter as escolhas no formulário até inserir, limpar ou trocar de contexto. Acrescentar apenas os campos preenchidos ao rascunho, devolver o foco ao compositor e aguardar envio manual.
- Ocultar durante execução, aprovação, troca de agente e em sessão arquivada. Ignorar blocos de código cercados, indicadores comuns de credenciais e numeração descontínua.
- Manter a resposta manual disponível para formatos livres. A detecção textual pode omitir perguntas ou interpretar uma lista como pergunta. Pedidos estruturados durante a execução de uma ferramenta exigem integração própria com o protocolo.

## Perguntas numeradas com alternativas

Uma lista com marcadores termina ao começar a próxima pergunta numerada. O nome da pasta recebe um campo curto e os detalhes recebem um campo multilinha. Sugestões entre parênteses ou depois do título são orientações, sem preencher valores pelo usuário. A menção descritiva a telas de recuperação de senha não deve ocultar as opções. Pedidos de senha, chave ou token continuam bloqueados.

O teste de regressão reproduz a pergunta de tipo de projeto com quatro opções, nome da pasta e detalhes, verifica o rascunho e garante que o formulário não envia mensagens.

A última resposta compatível exibe o formulário aberto quando é o turno mais recente. Nos turnos anteriores, o controle “Responder a estas perguntas” revela os campos e prepara uma nova mensagem na mesma conversa. O histórico permanece intacto.
