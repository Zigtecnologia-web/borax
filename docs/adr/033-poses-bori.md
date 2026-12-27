# 033 · Bori no Início e no chat

Substitui a ADR 032. O Bori pertence ao BÓRAX e acompanha a paisagem inicial, a conversa vazia e o último turno visível. A preferência hideBori agora vale para os três lugares. O controle dedicado à prancha saiu de Início.

A prancha original em public/branding continua no pacote. O script scripts/bori.mjs usa o Chromium de teste para extrair sete imagens transparentes (WebP desde a [ADR 035](035-economia-device-lab.md)) com contornos manuais. A interface importa só os recortes de src/assets/branding. A extração é uma etapa de manutenção e não participa da compilação.

O chat usa o status do turno e o tipo do último bloco. Durante a execução, activity mostra o notebook e os demais blocos mostram a pose pensativa. Isso sinaliza atividade recente, sem afirmar que a ferramenta continua aberta. Uma permissão ou pergunta mostra atenção. A falha mostra dúvida e a interrupção mantém apenas texto. A comemoração dura 3,5 segundos após uma transição observada para done. Abrir o histórico concluído não dispara comemorações.

As animações CSS movem a pose inteira. A preferência de movimento reduzido mantém as poses estáticas. No chat o texto continua acessível e as imagens são decorativas.

O texto do turno usa a mesma pose mesmo com o mascote oculto. A pose pensativa mostra “Pensando” e a do notebook mostra “Trabalhando”. O nome do comando, quando houver, acompanha a fase. Os três pontos são decorativos e se movem em sequência apenas nessas duas fases, respeitando a preferência de movimento reduzido.
