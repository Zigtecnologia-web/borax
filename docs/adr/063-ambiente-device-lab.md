# 063 · Ambiente de desenvolvimento por projeto

Decisão de 21/12/2026. Complementa a [ADR 062](062-servidores-device-lab.md).

O projeto ativo é a primeira raiz da descoberta. A [ADR 064](064-controle-servidores.md) retirou o botão de vínculo de pastas adicionais da modal. Desvincular remove a referência local e as preferências das aplicações correspondentes. O vínculo vale apenas para o gerenciamento de servidores. Ele não amplia a área de trabalho de agentes ou do editor.

O Rust percorre as raízes em largura, sem seguir links simbólicos. A busca ignora pastas ocultas e diretórios de dependências e saídas de build. São admitidas 32 pastas vinculadas, dez níveis, 4.000 diretórios, 30.000 entradas e 128 aplicações. A modal sinaliza a busca parcial. Os manifestos package.json são arquivos regulares de até 1 MiB. A descoberta não executa scripts.

Cada pasta com scripts tem uma configuração. O campo packageManager e os arquivos de lock orientam a escolha entre npm, pnpm, Yarn e Bun. Subpastas herdam o gerenciador da pasta superior quando não há indicação própria. O framework é estimado pelas dependências. Os nomes das pastas não definem o papel dos serviços.

As escolhas ficam em preferences, sob a chave environment seguida do identificador do projeto. A ordem da lista controla a inicialização. A seleção do dispositivo independe dessa ordem. Remover o projeto apaga a configuração. Os processos e logs não são persistidos.

A cada início, a fronteira IPC valida raiz, caminho, nome do script declarado e porta preferencial. Após a confirmação nativa, o Rust relê o manifesto e compara o script e o gerenciador. O Device Lab espera até 30 segundos por etapa para observar a porta do grupo criado. A escuta em TCP não garante que uma API já tenha concluído todas as inicializações. A aplicação escolhida abre depois que todas as portas forem observadas. Cancelar ou falhar interrompe a sequência. As instâncias já abertas permanecem disponíveis para parada individual.

## Aceite

- Descobrir aplicações em subpastas e em outro repositório escolhido, sem seguir atalhos nem iniciar processos durante a busca.
- Preservar seleção, scripts, portas, ordem e dispositivo no banco local após reabertura. Sinalizar a ausência de uma aplicação salva.
- Aguardar a porta de cada serviço, respeitar o cancelamento e abrir somente a aplicação selecionada.
- Diferenciar scripts de mesmo nome em diretórios distintos e manter processos externos intactos.
