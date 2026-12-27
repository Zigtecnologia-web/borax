# Evolução do BÓRAX

Propostas de 19/12/2026. Os itens 1 e 2 têm entregas parciais. Consulte a [especificação funcional](SPEC.md) para conferir o que está disponível. A seleção visual do item 7 permanece em discussão.

## 1. Acompanhamento inteligente da execução

Primeira entrega implementada em 19/12/2026. Veja a [ADR 044](adr/044-atividade-bori.md).

**Pergunta do usuário** — O que o Bori está fazendo agora, há quanto tempo e precisa de mim?

A proposta combina uma frase ao lado do Bori, o tempo do turno e um histórico de atividades expansível. O [plano do Bori](PLANO-BORI.md) detalha os sinais disponíveis, o comportamento e os testes. O primeiro aceite é acompanhar o início e o fim de uma ação sem confundir o resultado com uma ferramenta ainda em execução.

## 2. Central de alterações

Primeira entrega implementada em 19/12/2026. Veja a [ADR 046](adr/046-central-alteracoes.md), o [painel](preview/alteracoes-dark.png) e o [comparador](preview/alteracoes-diff.png). As prévias usam dados simulados.

A entrega atual reúne arquivos criados, modificados e excluídos, contagem de linhas, comparação por arquivo e sugestão de mensagem de commit. A revisão é somente leitura. Desfazer mudanças continua em discussão.

**Aceite proposto para reversão** — Em uma pasta que já tinha edições, distinguir o que mudou durante o turno e sinalizar autoria incerta. Preservar edições anteriores e posteriores do usuário. Se a reversão puder sobrescrever trabalho, bloquear a ação e oferecer comparação. Gerar a mensagem sem criar o commit.

## 3. Memória do projeto

Manter uma memória revisável de arquitetura, tecnologias, convenções, decisões, problemas conhecidos e preferências. Mostrar a origem e deixar o usuário corrigir, excluir e escolher o que compartilhar com Claude e Codex.

**Primeiro aceite** — Salvar uma convenção, reabrir o projeto e conferir o contexto antes do envio. O outro agente só recebe os itens autorizados. Revogar afeta os próximos envios. Outro projeto continua isolado. Excluir credenciais do conteúdo.

## 4. Central de tarefas

Transformar pedidos da conversa em tarefas e acompanhar vários projetos. Mostrar pendentes, em execução, aguardando aprovação, concluídas, interrompidas e com erro. Distinguir uma pergunta de uma autorização e abrir diretamente o turno que exige atenção.

**Primeiro aceite** — Com duas conversas ativas e uma mensagem na fila, localizar cada tarefa, voltar ao turno correto e acompanhar a mudança de estado sem duplicar envios ou responder aprovações pela lista.

## 5. Notificações inteligentes

Usar as notificações nativas do macOS para conclusão, pedido de autorização ou resposta, falha, queda de servidor e parada de container. Oferecer preferências por categoria e evitar alertas repetidos ou sobre uma parada solicitada.

**Primeiro aceite** — Com a janela em segundo plano, receber um único alerta por ocorrência e abrir o contexto correto. Ocultar conteúdo de conversas, comandos e caminhos. Abrir uma notificação nunca concede autorização.

## 6. Modo de planejamento

**Decisão de 19/12/2026** — opcional, desligado por padrão, por conversa. Desenho em dois turnos na [ADR 050](adr/050-plano-opcional.md). Primeira entrega implementada em 19/12/2026. Falta o ensaio com as CLIs reais.

Antes de executar um pedido complexo, apresentar etapas editáveis, arquivos provavelmente envolvidos e critérios de aceite. Permitir revisar, ajustar e autorizar a execução do plano.

**Primeiro aceite** — Alterar uma etapa e aprovar apenas a versão revisada. Cancelar antes da execução mantém os arquivos intactos. A aprovação do plano preserva as permissões e decisões exigidas pelo agente em cada ação.

## 7. Seleção visual no Device Lab

Selecionar um elemento na prévia, destacá-lo e anexar uma referência ao pedido, por exemplo “Bori, diminua esse botão e centralize o texto”. Priorizar contexto mínimo, com revisão antes do envio.

**Primeiro aceite** — Selecionar sem acionar o botão, conferir o alvo no rascunho e remover ou enviar a referência. Omitir valores de campos e dados sensíveis. Se a página mudar, solicitar nova seleção quando o alvo ficar ambíguo. Não presumir que o elemento identifica sozinho o arquivo-fonte.

## 8. Painel de produtividade

Resumir por dia as tarefas concluídas, projetos trabalhados, duração das execuções, consumo de tokens e distribuição entre agentes. Explicar a origem e a cobertura de cada métrica.

**Primeiro aceite** — Conferir os totais contra turnos de dois projetos, incluindo execuções simultâneas e dados ausentes. Distinguir tempo de execução de tempo de trabalho humano e ocupação da janela de contexto de consumo acumulado. Mostrar dados indisponíveis como tais.
