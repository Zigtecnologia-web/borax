# 111 · Device Lab e MCP no macOS, Linux e Windows

**Estado**: implementada em 29/12/2026. Os testes com Chromium real passaram no macOS, no Ubuntu e no Windows. A validação manual da janela nativa no Windows e no Linux continua pendente.

## Contexto

O Device Lab e a ponte MCP dependiam de recursos do macOS. No Windows, os dois devolviam erro. No Linux, a comunicação serviria, mas o Lab só procurava o navegador em pastas do Mac e o instalador recusava outros sistemas. A [ADR 096](096-releases.md) registrava essas funções como indisponíveis.

## Decisão

- **Diferenças num só lugar.** `src-tauri/src/os.rs` reúne pasta pessoal, cache, ambiente mínimo do Windows, sorteio seguro e `Tree`, o processo que morre com todos os descendentes. No macOS e no Linux, `Tree` usa um grupo de processos. No Windows, usa um Job Object: o processo nasce suspenso, entra no Job e só então roda, para nenhum filho escapar. O Job também se encerra se o BÓRAX cair.
- **Chromium sem porta aberta.** macOS e Linux continuam com os descritores 3 e 4. O Windows usa dois pipes anônimos informados em `--remote-debugging-io-pipes`, opção do próprio Chromium. A escrita passa por uma thread com fila limitada, porque um pipe anônimo não tem limite de tempo.
- **Navegador.** A ordem é a mesma nos três: Playwright, navegador de teste do BÓRAX e navegador instalado. O Windows aceita Chrome, Chromium e Edge. O Linux aceita Chrome, Chromium e Edge de pacote. O snap fica de fora por não alcançar o perfil temporário. O instalador baixa o pacote oficial de cada sistema.
- **Perfil temporário.** No Windows, o processo recebe um USERPROFILE temporário com AppData/Local, AppData/Roaming e AppData/Local/Temp já criadas. Sem essa estrutura o Chrome instalado recusou a conexão no teste real, mesmo com --user-data-dir explícito. Os dados do Chromium ficam em browser-data dentro do mesmo diretório temporário.
- **Canal MCP.** `mcp/channel.rs` mantém o socket Unix numa pasta 0700 no macOS e no Linux. No Windows, usa um named pipe com nome sorteado, uma única conexão, sem acesso remoto e com permissão só para o dono. O padrão do Windows deixaria outros usuários lerem o pipe.
- **Servidores MCP no Windows.** `npx` e `npm` são encontrados como `.cmd`, e o processo recebe as pastas do usuário e do sistema de que o Node precisa.
- **QR Code.** No Windows, o IP vem da rota de saída. No Linux, Wi-Fi e Ethernet vêm antes das redes do Docker.

## Alternativas descartadas

- `--remote-debugging-port` no Windows: abriria uma porta que outros programas da máquina alcançam.
- Playwright como biblioteca: exigiria Node em tempo de execução.
- Desligar o isolamento do Chromium com `--no-sandbox` no Linux: a página testada perderia uma camada de proteção.

## Limites

- WebKit de teste só no macOS. O Simulador do iOS depende do Xcode.
- No Ubuntu 23.10 ou mais novo, o AppArmor pode impedir o navegador de teste baixado de criar o próprio isolamento. O Google Chrome instalado por pacote funciona.
- Credenciais MCP guardadas dependem do Chaves do macOS.
- Iniciar e listar servidores locais pelo Lab continua indisponível no Windows: informe a URL. No Linux, a lista precisa do `lsof`.
- Os handles do pipe no Windows ficam herdáveis por um instante ao abrir o navegador. Outro processo iniciado no mesmo momento pode recebê-los e adiar a leitura do fim da sessão.

## Aceite

`.github/workflows/platforms.yml` roda nos três sistemas, em cada pull request, os testes de `os`, `lab`, `mcp` e `platform` e o Chromium real. `os::tests` confere que um neto do processo também morre. `mcp::channel::tests` confere a ida e volta com a entrada aberta e a recusa de uma segunda conexão.
