# 067 · Documentos no chat

Decisão de 21/12/2026. O diálogo nativo continua sendo a única origem de caminhos externos. O Rust confere arquivo, identidade e tamanho antes de passar os bytes a uma execução separada do mesmo binário. O leitor recebe o formato e a entrada padrão com ambiente limpo, sem iniciar Tauri, agentes ou banco. O processo separa falhas do leitor, mas não constitui uma sandbox. A aplicação interrompe leituras acima de 12 segundos ou de 320 MiB de memória residente observada no macOS.

Planilhas XLSX, XLS e ODS usam calamine. As células das abas visíveis mantêm coordenadas, valores e fórmulas disponíveis, sem recálculo. Linhas e colunas ocultas dentro dessas abas podem ser incluídas. CSV UTF-8 aceita vírgulas, ponto e vírgula ou tabulações. DOCX e PPTX usam partes XML locais do pacote, sem extrair no disco, seguir links externos ou executar macros. A ordem dos slides vem da apresentação. O macOS usa PDFKit e, nas páginas sem texto, reconhecimento local pelo Vision. A prévia sinaliza OCR.

O teto de leitura é 5 MiB por arquivo. Pacotes ZIP admitem 4.096 entradas e 48 MiB declarados descompactados. Partes XML do Word e PowerPoint têm limite de 12 MiB. O leitor recusa excessos de texto em vez de enviar uma versão cortada. A seleção retorna arquivos válidos e avisos individuais sem o caminho externo. O envio continua explícito. Só o texto revisável segue no prompt para os dois agentes, com o mesmo histórico e limites dos anexos de texto. Imagens selecionadas diretamente preservam o fluxo da ADR 007.

## Aceite

- Ler exemplos dos sete formatos, com planilha de múltiplas abas, fórmula sem valor salvo, aba oculta, tabela de Word, slides reordenados, PDF de duas páginas e PDF digitalizado.
- Manter arquivos válidos diante de erro individual. Avisos não entram na mensagem e fechar um aviso não remove anexos.
- Conferir o processo com entradas sintéticas em src-tauri/tests/documents.rs e o envio simulado em Chat.test.tsx e tests/chat-images.mjs.
