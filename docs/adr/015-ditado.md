# 015 · Ditado de mensagens no Mac

Decisão aceita em 17/12/2026.

Claude e Codex compartilham o ditado na caixa de mensagem. A pessoa inicia a captura pelo botão de microfone. O macOS gerencia as permissões de reconhecimento de fala e microfone, descritas em Info.plist. O backend Rust usa AVAudioEngine e SFSpeechRecognizer com pt-BR e reconhecimento obrigatório no dispositivo. Se o idioma estiver indisponível, a interface orienta a conferir o Ditado do Mac. O BÓRAX não grava arquivos de áudio.

O comando dictate reserva uma única captura identificada. Uma tarefa bloqueante aguarda autorizações e resultados fora da interface. O canal transporta apenas prévias de texto. stop_dictation aceita o identificador e uma decisão de cancelamento. Parar encerra o áudio e aguarda até três segundos pela transcrição final, aproveitando a última prévia se necessário. A captura termina automaticamente após um minuto. O fechamento do aplicativo cancela o trabalho.

O hook useDictation vincula o resultado ao projeto, agente e sessão. Cancelar ou sair descarta as prévias e invalida respostas atrasadas. A transcrição substitui a seleção ou entra no cursor. Enviar permanece uma ação separada. O histórico e os CLIs só recebem o texto que a pessoa enviar.
