# 049 · Redação de segredos e autoria incerta

## Decisão

Antes de gravar um turno, o Rust mascara trechos com formato reconhecível de segredo. A redação cobre o prompt, o título da conversa, o texto e as atividades das respostas e a mensagem de erro. Ela usa três detectores sem dependências novas:

- tokens com prefixo conhecido, como `sk-`, `ghp_`, `github_pat_`, `xoxb-`, `AKIA` e `AIza`, exigindo início de palavra e comprimento mínimo;
- valores de `Bearer` com pelo menos 16 caracteres;
- blocos `-----BEGIN ... PRIVATE KEY-----`. Certificados não são mascarados.
- atribuições como `password=`, `API_KEY:` e `"token": "..."`. Valores entre aspas com 6 ou mais caracteres são mascarados. Valores sem aspas só são mascarados quando têm 8 ou mais caracteres e pelo menos um dígito, para não atingir código como `const token: AuthToken`.

O texto mascarado aparece como `[redigido]`. Como a interface lê o histórico do banco, a versão mascarada aparece também na visualização ao vivo. O prompt enviado ao CLI não muda. A redação roda na gravação, então um segredo cortado entre dois registros parciais só é mascarado quando o trecho completo chega.

A Central de Alterações ganha o indicador **Autoria incerta** para um arquivo alterado no intervalo do turno quando o agente não registrou uma edição desse arquivo. As ferramentas de edição do agente identificam o arquivo pelo nome-base. Se uma edição do turno não identifica o arquivo, nenhum arquivo do turno recebe o indicador, porque não há como concluir. Revisões anteriores à versão não recebem o indicador.

## Aceite

- Um token, uma chave privada ou uma atribuição com valor credível aparece como `[redigido]` no histórico, no título e no erro, sem alterar o texto enviado ao CLI.
- Código comum, identificadores, valores curtos e certificados permanecem intactos.
- Um arquivo editado pelo agente não recebe o indicador. Um arquivo alterado sem edição registrada recebe o indicador, e a interface o mostra na lista.
- Uma edição sem nome de arquivo impede qualquer indicador no turno.
- Os testes unitários de `redact.rs`, o teste de integração `stored_history_masks_secrets_but_the_agent_receives_the_prompt`, os testes de `review.rs` e de `activity.rs`, o teste de interface `ChangesAuthorship.test.tsx` e a prévia `tests/changes.mjs` cobrem esses itens.

## Limites

- A lista de formatos é finita. Um segredo sem formato reconhecível continua gravado.
- Segredos que já estavam no histórico antes desta versão não são reescritos.
- O prompt e o conteúdo enviados aos serviços dos agentes continuam como antes. Os CLIs mantêm o conteúdo original nas próprias sessões.
- Pedidos de aprovação pendentes mantêm o comando literal até a decisão, para que a pessoa aprove exatamente o que o agente vai executar.
- Comandos de terminal que gravam arquivos aparecem como **Autoria incerta**. O BÓRAX não acompanha o efeito de comandos, então o indicador descreve a falta de registro, não prova a origem.
- Arquivos com o mesmo nome-base em pastas diferentes podem ser confundidos.

## Fora deste escopo

- Criptografia do banco em repouso. Exige decidir onde guardar a chave, por exemplo no Keychain do macOS, e como migrar bancos existentes. Continua como pendência.
- Notarização, excluída por decisão do usuário ([ADR 042](042-atualizacao-e-assinatura.md)).
