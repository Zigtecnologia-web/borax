# Bori · Acompanhamento da execução

Implementação do [item 1 do plano de produto](PLANO-PRODUTO.md) em 19/12/2026. Veja as ADRs [033](adr/033-poses-bori.md) e [044](adr/044-atividade-bori.md).

As etapas A, B e C foram implementadas com as poses existentes. O relógio fica ao lado do estado. Os detalhes exibem o nome do arquivo quando disponível e o texto técnico original ao expandir. Comandos simples reconhecidos recebem rótulo específico. Comandos compostos usam “Executando comando” e ações simultâneas usam “Trabalhando”. As prévias usam eventos simulados. A avaliação com usuários e os testes com contas reais continuam pendentes.

## O que aparece na conversa

Manter a linha do Bori no lugar atual. Ao lado da pose, mostrar uma ação curta, três pontos animados durante o trabalho e tempo desde que o turno começou. Um controle abre os detalhes sob demanda. Exemplo ilustrativo com três ações, uma delas em curso.

```text
Bori   Editando arquivo...   00:24     ▾ 3 atividades
       00:03   Leu Chat.tsx
       00:09   Pesquisou no projeto
       00:21   Editando bori.css
```

Se o agente pedir permissão, a linha passa a “Aguardando decisão · 00:25”. A solicitação e os botões continuam visíveis mesmo com as atividades recolhidas. Uma recusa entra no histórico como recusa. Se o turno continuar, o rótulo volta a acompanhar os eventos.

Ao encerrar, manter a comemoração breve já existente e deixar a duração e o acesso aos detalhes disponíveis no histórico. Não repetir a comemoração ao reabrir. Uma ação que falhou permanece identificada mesmo que o agente se recupere e conclua o turno.

## Ponto de partida antes da ADR 044

Em `src/Chat.tsx`, a função `turnPose` olha o último bloco. Um bloco de atividade pode ser o início de um comando, o resultado dele, uma autorização, uma recusa ou uma nova tentativa. Por isso “Trabalhando” pode continuar visível depois que a ação terminou. Cada bloco técnico já tem detalhes expansíveis.

O adaptador em `src-tauri/src/agents/codex.rs` distingue início e conclusão de comandos, alterações de arquivo, buscas na web e ferramentas. Em `claude.rs`, o adaptador recebe pedidos de uso de ferramenta e resultados. Na versão anterior os dois convertiam essas informações em blocos de texto. Um pedido pode ainda depender de autorização. O horário da sessão em `chat.rs` também não serve como início de cada turno.

## Vocabulário proposto

| Sinal disponível durante o turno | Texto junto ao Bori | Regra |
| --- | --- | --- |
| Turno iniciado, sem ação identificada | Pensando… | Convenção visual atual. Não expor nem alegar acesso ao raciocínio interno. |
| Texto da resposta chegando | Respondendo… | Usar enquanto há emissão de texto e nenhuma ação ativa prioritária. |
| Leitura ou busca local identificada | Lendo arquivo… ou Pesquisando no projeto… | Usar “Analisando arquivos…” apenas quando houver sinal de análise. |
| Alteração em andamento | Editando arquivo… | Não anunciar que o arquivo foi salvo antes do resultado. |
| Comando em andamento | Executando comando… | Preservar o nome curto de uma skill ou comando já exibido. |
| Teste ou verificação identificado | Rodando testes… ou Verificando alterações… | Reservar para classificação confiável. Um comando desconhecido continua genérico. |
| Busca na web | Pesquisando na web… | Distinguir de busca no projeto. |
| Ferramenta genérica ou várias ações simultâneas | Trabalhando… | Mostrar as ações conhecidas nos detalhes. |
| Pedido de permissão ou pergunta | Aguardando decisão ou Aguardando resposta | Prioridade sobre qualquer ação. Sem pontos animados. |
| Fim do turno | Trabalho concluído, Com erro ou Interrompida | Parar o relógio e remover a indicação de execução. |

A frase muda por evento. O tempo sozinho nunca gera uma nova fase, porcentagem, previsão de término ou alerta de travamento. Se houver apenas um pedido de ferramenta sem confirmação de início, usar “Trabalhando…” ou a espera correspondente. O fim da última ação encerra seu rótulo imediatamente. Entre ações, usar “Pensando…” até chegar um sinal mais específico.

## Decisões de experiência para avaliar

- **Tempo total por turno.** Começar ao sair da fila, incluir espera por decisões e terminar com o turno. Usar mm:ss e, após uma hora, h:mm:ss. Ao trocar de conversa, recuperar o tempo do turno certo. Omitir tempos ausentes em registros antigos.
- **Detalhes recolhidos por padrão.** Contar uma ação uma vez, associando início e resultado pelo identificador. Preservar a ordem das mensagens e o acesso ao conteúdo original. Evitar duplicar a saída técnica e deslocar a leitura a cada atualização.
- **Nomes curtos.** Na linha principal, usar apenas o verbo e o objeto. Nos detalhes, mostrar o nome simples do arquivo quando disponível. Evitar novos registros de argumentos, caminhos completos, saídas, credenciais ou dados privados.
- **Acessibilidade.** Manter o texto sem o mascote, respeitar movimento reduzido, permitir teclado e anunciar mudanças de estado ao leitor de tela sem anunciar cada segundo. Evitar que a largura do relógio oscile.

## Entregas pequenas e critérios de aceite

### A. Distinguir uma ação em curso de um resultado

Proposta técnica para validar com fixtures isoladas dos dois agentes. No Rust, preservar metadados opcionais de categoria, fase e identificador da ação junto aos blocos existentes. Correlacionar dentro do turno. O React consome o contrato comum, sem interpretar texto técnico ou formatos de CLI. Documentar a decisão em ADR antes de mudar o contrato.

**Aceite** — Um comando iniciado mostra “Executando comando…”. Seu resultado remove esse texto mesmo antes da resposta seguinte. Uma aprovação pendente prevalece. Uma recusa não vira execução. Uma conclusão fora de ordem não encerra outra ação. Eventos repetidos, desconhecidos e históricos antigos continuam legíveis. Nenhuma mudança nas permissões ou no conteúdo das mensagens.

### B. Adicionar tempo e refinar os rótulos

Expor início e fim do turno pelo Rust. Introduzir “Respondendo…” e categorias comprovadas por agente. Validar leitura, edição, testes e verificações separadamente. Só habilitar rótulos específicos onde as fixtures demonstrarem sinal suficiente.

**Aceite** — Com relógio controlado, cobrir fila, espera, troca de sessão, interrupção, virada de hora e reabertura. A duração final fica estável. Um comando que apenas imprime a palavra “teste” continua genérico.

### C. Agrupar as atividades do turno

Evoluir os detalhes existentes para uma lista expansível com horário relativo, ação e resultado. Manter perguntas e aprovações fora da área recolhida.

**Aceite** — Exercitar duas ações simultâneas, uma falha recuperada e um resultado sem início. Validar a contagem, o foco, a leitura da resposta original e a ausência de duplicação em Chromium e WebKit, nos dois temas, com e sem Bori e com movimento reduzido.

## Como decidir se ficou melhor

Em um ensaio com conversa simulada, pedir ao usuário que identifique a ação atual, diga se precisa intervir e encontre a última ação que falhou. Comparar a experiência com o chat atual. Registrar separadamente os ensaios com CLIs reais. Avaliar se o tempo total deve continuar ao lado da frase ou ficar só nos detalhes.
