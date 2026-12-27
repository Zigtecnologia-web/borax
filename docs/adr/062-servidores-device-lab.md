# 062 · Instâncias de servidores no Device Lab

Decisão de 21/12/2026. Complementa a [ADR 020](020-continuidade.md).

O Device Lab oferece início rápido para o projeto ativo. O diálogo **Servidores** do Device Lab substitui a página independente e mostra apenas o projeto ativo. A seleção de uma URL existente exige uma ação da pessoa.

O Rust verifica o projeto cadastrado e os scripts dev, start, serve e preview na raiz. Após confirmação, cria um grupo de processos por execução do npm. A identidade do grupo permite distinguir duas instâncias do mesmo script, inclusive quando é um processo filho que recebe conexões. Reiniciar e parar exigem correspondência de projeto, script e PID gerenciado. O comando de encerrar processos externos foi removido.

A escolha de porta testa os dois endereços de loopback e evita portas já atribuídas a instâncias em inicialização. Há uma janela entre o teste e a abertura da porta pelo processo. Para Vite, usamos também --strictPort. A interface acompanha a porta efetivamente aberta pelo grupo iniciado. Se o grupo não apresentar uma porta inequívoca em 30 segundos, a interface encerra a espera e orienta a consultar os logs. O processo continua disponível para gerenciamento.

A saída combinada fica em memória, limitada aos últimos 16 KiB por instância. O comando dev_logs verifica projeto e PID e mascara padrões conhecidos de segredos antes de devolver texto. Fechar o diálogo preserva a emulação. Sair do BÓRAX encerra os grupos gerenciados.

## Aceite

- Para servidores detectados em [::1], a URL sugerida usa localhost e a porta observada. Isso mantém a mesma origem usada no navegador quando a aplicação espera localhost. Endereços digitados e servidores exclusivos de 127.0.0.1 preservam o host informado.

- Com a porta padrão ocupada, duas inicializações de Vite atendem por HTTP em portas distintas. O processo anterior permanece intacto.
- Cancelar a confirmação não abre uma URL. Uma porta externa só pode ser aberta por escolha explícita.
- A modal mostra status e logs, permite iniciar outra instância e controla cada processo gerenciado de forma independente.
- A verificação de processos usa diretórios temporários. As prévias de navegador simulam o IPC.
