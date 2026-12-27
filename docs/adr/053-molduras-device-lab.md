# 053 · Molduras e acabamentos do Device Lab

A aparência pertence à interface. A moldura Realista combina contornos SVG, textura local e iluminação em CSS. A Minimalista mantém o contorno com a cor escolhida. Somente tela remove a estrutura física e preserva os indicadores do sistema e a área segura. O painel guarda a escolha de cor por perfil durante o uso. A [ADR 061](061-exportar-moldura.md) permite incluir a moldura na exportação por escolha explícita.

A janela destacada usa o mesmo DeviceFrame da janela principal. A margem da [ADR 034](034-aparelho-flutuante.md) passa de 8 para 24 px por lado para acomodar a sombra do aparelho. A sombra nativa retangular continua desligada. O Rust valida o tipo de moldura e o índice de acabamento por perfil. O catálogo de cores fica no frontend. A [ADR 084](084-notebooks-e-comparacao.md) tirou o catálogo do Rust: um modelo novo não exige mudança em lab/float.rs.

Aceite. A troca de aparência mantém o quadro e as métricas da página. A janela acompanha o acabamento e desconta a moldura em Somente tela. WebKit e Chromium verificam os três modos no iPhone 16 Pro e o enquadramento dos seis modelos nas duas orientações com IPC simulado. O Vitest simula a troca na janela destacada e o Rust verifica o tamanho e rejeita opções inválidas.
