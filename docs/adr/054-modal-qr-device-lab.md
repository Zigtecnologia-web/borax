# 054 · QR Code ampliado no Device Lab

Decisão aceita em 20/12/2026.

A gravação e o compartilhamento usam o mesmo componente LabDialog, com o elemento nativo dialog, título, descrição e ações. O QR Code usa o SVG já gerado pelo proxy da [ADR 011](011-compartilhar-na-rede.md).

Revisão de 21/12/2026. Para manter o aparelho desobstruído, o QR Code e as ações de copiar o link e parar ficam apenas na modal. Ela abre ao iniciar o compartilhamento. Fechar ou pressionar Esc mantém o acesso ativo. O botão de QR Code da barra permanece destacado e reabre a modal sem chamar lab_share outra vez. Parar ou sair da página encerra o acesso.

DeviceLab.test.tsx confere o SVG e o encerramento. tests/device-lab.mjs verifica a modal nativa, o teclado e a reabertura com IPC simulado.
