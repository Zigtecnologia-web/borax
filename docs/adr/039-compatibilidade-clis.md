# 039 · Compatibilidade de versões dos CLIs

Decisão de 19/12/2026. O BÓRAX depende de opções e protocolos específicos do Claude Code e do App Server do Codex. Um CLI antigo falhava sem explicação, e uma atualização automática poderia quebrar o app sem aviso.

## Decisão

- A verificação de agentes passa a ler a versão (`--version`) e as capacidades de cada executável. No Claude Code, a ajuda precisa listar `--output-format`, `--input-format`, `--include-partial-messages`, `--permission-prompt-tool`, `--permission-mode` e `--resume`. No Codex, `codex app-server --help` precisa terminar com sucesso.
- Falta de capacidade gera o estado `outdated`, que bloqueia o envio e oferece **Atualizar**. A ação executa o comando oficial `claude update` ou `codex update`, que respeita a origem da instalação (nativa, npm ou Homebrew).
- A versão abaixo da última verificada em docs/CLI.md (Claude Code 2.1.345 e Codex 0.146.0) não bloqueia. A tela recomenda a atualização e informa a versão testada. Assim ninguém fica impedido de usar o app por um número de versão quando as capacidades estão presentes.
- O resultado fica em cache por caminho, data de modificação e tamanho do executável. Verificar novamente e a volta do foco à janela descartam o cache.
- Quando houver mais de uma cópia no PATH, a tela mostra a que está em uso e as demais.

## Aceite

Fixtures em diretórios temporários cobrem pronto, login, atualização recomendada e incompatível. A verificação real `local_agent_status_real` leu os dois CLIs desta máquina sem enviar prompts. Para antecipar quebras, os testes reais `real_` e `local_` de DEVELOPMENT.md devem rodar a cada nova versão dos CLIs.
