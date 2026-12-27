# 097 · Atualização assinada do aplicativo

## Decisão

O cabeçalho consulta o manifesto da última release ao abrir a janela principal e a cada seis horas com o app visível. Ao voltar para a janela, consulta se o intervalo venceu. Sem uma versão nova, o botão permite verificar manualmente. A consulta em segundo plano não abre janelas. O download depende de um clique em **Baixar e instalar**.

O Rust aceita apenas a versão já resolvida para a janela principal. O IPC não recebe URL, caminho, credencial ou comando. O manifesto fica limitado a 64 KiB e o pacote a 200 MiB. O Tauri confere a assinatura e a versão assinada. O frontend recebe texto simples e eventos de progresso limitados durante o download. A instalação nativa não fornece percentual e usa uma barra indeterminada.

O GitHub Actions assina o arquivo universal .app.tar.gz, o NSIS e o Debian com a chave exclusiva do atualizador. A chave pública acompanha o app. A privada fica no segredo BORAX_UPDATER_PRIVATE_KEY e sua cópia de recuperação deve permanecer fora do repositório. Uma execução manual usa chave descartável. Essa assinatura não substitui a notarização da Apple nem o certificado de editor no Windows.

## Instalação e aceite

- A distribuição 1.4.3 inicia o canal. Versões anteriores precisam de uma instalação manual. Cópias de desenvolvimento e BÓRAX Local não são substituídas.
- Não prosseguir com edições não salvas, turnos ativos, fila pendente, terminais, servidores iniciados pelo app ou Device Lab aberto. A janela principal bloqueia fechamento durante a substituição.
- No Windows o instalador NSIS assume o progresso e reabre o app. No macOS o Tauri substitui o pacote. No Linux a instalação do .deb exige autorização pelo polkit. O aplicativo nunca recebe senha.
- Uma marca no diretório de dados registra a versão esperada. Somente a nova instância, após conferir a versão, confirma o sucesso e consome a marca. O perfil e o banco não são trocados.
