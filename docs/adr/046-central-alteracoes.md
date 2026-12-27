# 046 · Central de Alterações

## Decisão

Comparar duas leituras locais da pasta de trabalho de cada turno efetivamente iniciado, inclusive sem Git. O Rust calcula as diferenças e guarda em SQLite apenas os textos alterados elegíveis, os intervalos das linhas e o resumo por turno. A captura é limitada a código e documentação, com filtros de privacidade e tamanho. A interface identifica recortes incompletos. Um turno antigo sem captura não é reconstruído a partir do Git.

A comparação mede mudanças no período. Outro processo pode ter escrito na mesma pasta. A revisão informa sobre execuções simultâneas e mudanças posteriores. A Central não escreve nos arquivos do projeto.

## Aceite

1. Em pasta temporária com e sem Git, manter alterações prévias na versão inicial. Identificar inclusão, edição e exclusão. Não persistir cópias da árvore inteira.
2. Abrir a execução correta pelo chat e pelo painel direito. Comparar sem desmontar a conversa. Reabrir o histórico por projeto e conversa.
3. Ocultar a aba e o atalho do chat ao desligar a preferência, mantendo Atividade disponível. Preservar os arquivos ao consultar a revisão.
4. Gerar apenas uma sugestão de mensagem após ação explícita. Não criar commit, publicar ou alterar o projeto.

## Limites e recuperação

A leitura usa ignore e cap-std com pasta canônica, sem seguir links, e aceita extensões de código e texto. Os filtros de conteúdo são conservadores e não garantem identificar todo segredo. Cada arquivo pode ter até 512 KiB e 30 mil quebras de linha. Uma passagem tem orçamento de 1,8 segundo, 12 mil entradas e 24 MiB. A comparação com similar limita o conjunto a 100 arquivos e 4 MiB de texto. A revisão parcial fica disponível para leitura. Os limites não garantem latência em volumes lentos.

A revisão passou a ser somente para leitura. Removemos a operação de reversão tanto do frontend quanto da interface IPC e do Rust. Mantemos a leitura das marcações de reversões antigas para preservar o histórico. O campo booleano hideChanges fica nas preferências globais e tem valor padrão falso. Ele controla a visibilidade da revisão, sem interromper a captura. Atividade continua consultando as conversas do projeto de forma independente.

O esquema 11 mantém no máximo 30 revisões por projeto, com orçamento de 32 MiB e prioridade à mais recente. As cópias antigas do banco têm ciclo de vida separado. A sugestão de commit contém nomes e amostras das linhas modificadas, em uma sessão temporária. A interface permite inspecionar o pedido e o backend o recalcula antes do envio.

Uma revisão só aparece se houver ao menos um arquivo para comparar. O aviso de captura parcial acompanha os arquivos disponíveis. A contagem de linhas pode ser zero quando um arquivo vazio é criado ou excluído.

## Identificação por pedido e leitura dos arquivos

O título da conversa pode descrever apenas o primeiro pedido. A lista passa a usar o texto de cada turno, limitado a 500 caracteres e sem os blocos de anexos e instruções MCP reconhecidos. A consulta aproveita o histórico existente sem duplicar prompts nem migrar o banco. O seletor segue a ordem cronológica inversa do projeto.

A existência do arquivo antes e depois determina a apresentação. Um arquivo criado ou excluído ganha uma única coluna com numeração e realce. Uma edição mantém a comparação. Rust verifica os repositórios ancestrais dentro do projeto para oferecer a sugestão de commit quando os arquivos pendentes pertencem ao mesmo repositório.

O aceite exige distinguir dois pedidos Java na mesma conversa, manter o rascunho ao sair, ocultar totais vazios e ações inaplicáveis e identificar arquivos alterados posteriormente.

## Comparação unificada

A comparação em duas colunas deixava espaços vazios em inserções e quebrava linhas longas. O leitor passa a usar uma coluna. Em cada substituição, as linhas antigas aparecem antes das novas. Cada trecho comum aparece uma vez. Sinais e cores indicam a operação. A numeração corresponde ao texto final, exceto nas remoções, que usam a posição original.

O componente DiffCode reutiliza o realce da prévia. Ele processa blocos de texto de cada versão para preservar comentários multilinha, com retorno a texto simples para linguagens desconhecidas, falhas ou blocos acima do limite. Arquivos com até 40 linhas na comparação aparecem por inteiro. Os demais abrem com três linhas de contexto por lado de cada mudança e paginação de 300 linhas.

O aceite usa uma inserção em Java nos dois temas, com comentários, palavras-chave, métodos e números em cores distintas, sem duplicar o contexto nem quebrar linhas. Uma substituição em TypeScript verifica remoções e adições.

## Largura da revisão

O painel e a comparação usam a largura disponível. Nomes e código podem ocupar várias linhas visuais, inclusive em sequências sem espaços. As continuações mantêm a numeração e o destaque da linha original. O aceite verifica a largura real do conteúdo em painel de 190 px e com 400 caracteres consecutivos, em Chromium e WebKit.
