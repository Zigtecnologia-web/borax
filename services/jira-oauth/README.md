# Autorização do Jira Cloud para o BÓRAX

Serviço Rust confidencial, separado do desktop, da distribuição e do GitHub Pages. Detalhes na [ADR 113](../../docs/adr/113-jira-cloud.md). Não há implantação automática.

## Homologação

1. O responsável pelo BÓRAX cadastra uma única integração OAuth 2.0 (3LO) no [console da Atlassian](https://developer.atlassian.com/console/myapps/). Configure o callback HTTPS na rota `/callback` da origem do serviço. Habilite os escopos de leitura `read:jira-user` e `read:jira-work`.
2. Compile com `cargo build --release --locked --manifest-path services/jira-oauth/Cargo.toml`. Configure no ambiente privado do serviço `ATLASSIAN_CLIENT_ID`, `ATLASSIAN_CLIENT_SECRET` e `BORAX_JIRA_ORIGIN`. Use o gerenciador de segredos da infraestrutura. Não coloque credenciais no repositório, no aplicativo, nas variáveis Vite ou em argumentos de shell.
3. Execute `borax-jira-oauth` atrás de um proxy HTTPS dedicado. O processo escuta em `127.0.0.1:8787`. Encaminhe apenas GET /start, GET /callback e POST /exchange. Desative cache e registro de parâmetros, cookies, cabeçalhos de autenticação e corpos. Limite a taxa de requisições no proxy. Use uma única instância nesta etapa. Tentativas pendentes vivem na memória e se perdem no reinício.
4. Ao compilar o desktop, defina **apenas** `BORAX_JIRA_ORIGIN` com a mesma origem HTTPS, sem caminho. O endereço é fixado na compilação. Um build sem essa variável mantém o MCP e explica a indisponibilidade da prévia.
5. Em perfil de teste, abra uma pasta descartável e use Tarefas → Jira → Jira Cloud. Autorize uma conta de homologação e confira as demandas. Saia da opção e confirme que o vínculo MCP anterior permaneceu intacto. Repita com recusa. Nunca use uma conta corporativa para este teste sem autorização.

## Verificação isolada

Execute `cargo test --locked --manifest-path services/jira-oauth/Cargo.toml` e `cargo clippy --locked --manifest-path services/jira-oauth/Cargo.toml --all-targets -- -D warnings`. A suíte usa valores fictícios e não chama a Atlassian.
