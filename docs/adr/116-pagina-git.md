# 116 · Página Git

## Contexto

O Git ficava em uma aba do Contexto, só para leitura. O espaço não comportava diferenças nem histórico. Quem trabalha em várias branches na semana também não conseguia responder à pergunta mais comum: em qual branch está a tarefa que precisa subir.

## Decisão

Git vira a página **Versionamento Git** em Desenvolvimento, abaixo de Terminal, e a aba sai do Contexto. Alterações continua no Contexto, porque compara turnos e funciona sem Git.

A página abre em **Tarefas e branches**, com a busca pela tarefa. A ligação segue esta ordem: vínculo manual, código no nome da branch, código nos commits próprios. Semelhança com o título ou só o número geram um palpite, que a pessoa confirma. A busca aceita o código, o link do Jira ou a mensagem inteira. Os vínculos e a branch de comparação ficam nas preferências locais, por pasta do projeto, sem migração do banco.

Cada branch mostra o caminho Neste computador → No remoto → Em revisão → Na principal e uma próxima ação. A comparação usa a versão do remoto da branch principal. Junções com squash são reconhecidas pelo pull request, enquanto a branch não recebe outro commit.

O BÓRAX passa a alterar repositórios. Os limites são:

- Commit, envio, atualização, criação e troca de branch e cópias isoladas exigem confirmação que nomeia o destino.
- Não há envio forçado, reset, rebase nem junção com conflito. Esses casos ficam no Terminal.
- O commit grava só os arquivos marcados, inteiros, e preserva os demais. Arquivos que costumam guardar credenciais começam desmarcados.
- Ações confirmadas executam os hooks do projeto. Consultas nunca executam hooks.
- O Git e o GitHub CLI usam as credenciais que a pessoa já configurou. O BÓRAX não pede nem guarda senhas.

Os agentes sugerem mensagem de commit e descrição de pull request, revisam alterações e explicam commits e branches. A pessoa confere antes o conteúdo do envio, com segredos reconhecíveis mascarados e sem o conteúdo de arquivos ocultos ou de credenciais. O pedido segue a [ADR 046](046-central-alteracoes.md), sem ferramentas nem sessão no projeto.

A cópia isolada é um worktree em `.worktrees`, dentro do repositório, para valer a autorização de pasta do projeto. A pasta entra em `.git/info/exclude`, sem mudar o `.gitignore` do time.

## Consequências

- Pull requests aparecem só para o GitHub, com o `gh` instalado e conectado. Abrir a página consulta os 60 mais recentes. GitLab, Bitbucket e GitHub sem `gh` abrem a página do serviço no navegador.
- As conversas exibidas em um commit são as que mudaram os mesmos arquivos nos 14 dias anteriores. Indicam proximidade, não autoria, e dependem das revisões guardadas.
- São analisados até 12 repositórios por projeto e a distância até a principal das 200 branches mais recentes.
- Uma cópia isolada não traz dependências instaladas nem arquivos ignorados.

## Aceite

- Colar a mensagem do PO e encontrar a branch. Encontrar tarefa sem branch e criar uma com o código no nome.
- Acompanhar uma branch da criação à principal com remoto local, hooks que recusam, remoto adiantado e alterações que seriam sobrescritas.
- Repetir **Commit e enviar** após falha no envio sem repetir o commit.
