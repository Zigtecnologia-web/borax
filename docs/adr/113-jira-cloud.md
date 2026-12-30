# 113 · Prévia do Jira Cloud por OAuth 2.0

Em desenvolvimento. A integração das tarefas pelo MCP do BÓRAX continua como padrão. A autorização do Claude e a do Codex pertencem a esses agentes. O BÓRAX não lê suas credenciais.

## Decisão

Em Tarefas → Jira, a opção Jira Cloud abre uma consulta independente. A primeira etapa permite selecionar um site autorizado, localizar um projeto e consultar demandas abertas em que o usuário é responsável ou relator. A consulta pede apenas resumo e status. O aplicativo não importa, migra ou publica pela conexão direta nesta etapa. Assim, testar a conexão não troca a origem das tarefas já importadas, nem duplica demandas, horas ou checklists.

O fluxo oficial [OAuth 2.0 3LO](https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/) requer um cliente confidencial. O serviço Rust em `services/jira-oauth` guarda o segredo no servidor. O aplicativo distribuído contém apenas a origem HTTPS do serviço. A autorização solicita `read:jira-user` e `read:jira-work`. A aplicação não solicita tokens pessoais do usuário.

1. O Rust do desktop cria uma prova aleatória, escuta em uma porta efêmera de 127.0.0.1 e abre o navegador com o resumo SHA-256 da prova e a porta.
2. O serviço associa a tentativa a um estado aleatório e a um cookie Secure, HttpOnly e SameSite=Lax. A tentativa expira em cinco minutos. A Atlassian redireciona para o callback HTTPS do serviço.
3. Após conferir o estado e o cookie, o serviço retorna ao endereço local um tíquete de uso único, válido por 60 segundos. A prova vincula o tíquete ao aplicativo que iniciou a tentativa. O serviço troca o código na Atlassian quando recebe o tíquete e a prova. Uma recusa encerra a tentativa.
4. O processo Rust do desktop mantém o token em memória por projeto até desconexão ou expiração. O token não passa pelo React, pelos agentes ou pelo SQLite. Fechar o painel descarta a sessão. O consentimento concedido na Atlassian pode ser revogado na própria conta.
5. As chamadas de produto vão diretamente para api.atlassian.com. A IPC aceita somente operações tipadas. O Rust confere a janela principal, projeto registrado, sessão, site autorizado, sigla e paginação. As URLs e a JQL são definidas em Rust. Respostas têm limite de tamanho e erros remotos não são repassados literalmente.

## Aceite

- Sem serviço configurado, informar a indisponibilidade e manter o MCP utilizável.
- Selecionar um servidor no MCP, consultar a prévia e voltar sem perder o servidor escolhido.
- Recusar projeto alheio, sessão vencida, site ausente, operação de escrita e tíquete repetido. Uma resposta após desconexão não deve reaparecer na tela.
- Preservar importação, equipe, comentários, subtarefas e transições pelo MCP. As verificações automatizadas usam instâncias fictícias e não publicam no Jira.
- Antes da ativação pública, validar o consentimento, a recusa e o retorno em uma instância Jira de homologação. A ativação depende da implantação do [serviço](../../services/jira-oauth/README.md).

## Próximas etapas

Definir a conciliação das origens por site, conta e identificador de demanda antes da sincronização persistente. Avaliar a renovação do acesso e o armazenamento seguro em cada sistema. Escritas exigirão uma decisão separada sobre permissões e aprovação.
