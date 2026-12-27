# 032 · Apresentação do Bori

Esta decisão substitui a ADR 031. A prancha entregue pelo usuário é a arte oficial do mascote do BÓRAX. O arquivo original fica em src/assets/branding e tem uma única importação em src/Bori.tsx. O Vite inclui a imagem em dist e o Tauri incorpora essa pasta. As ilustrações anteriores em docs/preview são históricas.

Em Início, o botão Conheça o Bori abre a prancha completa em um diálogo nativo. O tamanho depende da largura e da altura disponíveis. O botão de fechar e Escape devolvem o foco ao acionador. A página mantém a paisagem e os atalhos.

As poses não são assets separados. O chat usa o símbolo oficial estático e preserva a preferência hideBori dos perfis anteriores para ocultá-lo. Não há dependências, permissões ou comandos IPC novos.
