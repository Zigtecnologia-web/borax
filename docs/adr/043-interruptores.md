# 043 · Interruptores em Configurações

Mascote, Agentes e Voz compartilham SettingsSwitch. A linha inteira é um botão com role="switch" e aria-checked, com a descrição separada do nome. A posição do círculo e a cor indicam o estado. O movimento respeita a preferência do sistema.

A interface usa o espaçamento Minimalista de 18 px, sem seletor de densidade. O Rust aceita os valores antigos balanced e dense como aliases de minimal para preservar as outras preferências. O aceite inclui abrir um perfil antigo, manter o tema salvo e exibir Configurações sem os três botões de densidade.

O aceite exige alternância por clique e teclado, bloqueio das opções dependentes com a voz desligada e gravação das preferências com a polaridade correta.

## Opções de voz

Habilitar voz permanece visível. As opções dependentes ficam montadas para animar a altura e a opacidade nos dois sentidos, com inert e aria-hidden desde o início do fechamento. Erros de gravação continuam visíveis. Com movimento reduzido a mudança é imediata. O espaçamento e o raio das linhas são constantes para evitar deslocar o conteúdo ao passar o ponteiro.

O aceite inclui altura zero ao fechar, seleção da voz preservada ao reabrir e gravação conjunta de ajustes pendentes ao desligar a voz.
