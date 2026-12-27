# 031 · Bori no chat

O Bori usa SVG e CSS locais e reutiliza a marca de src/mark.svg. O componente recebe apenas a indicação de que está pensando. O chat determina esse estado pelo turno em execução sem pedido de interação. A animação é ilustrativa e não infere etapas internas do agente.

A conversa vazia mostra a pose de boas-vindas. Durante o processamento, o mascote acompanha o texto acessível e fica fora da árvore de acessibilidade. A preferência de movimento reduzido mantém a pose estática. O campo booleano hideBori é opcional nas preferências existentes e omitido quando falso. Ao ocultar o Bori, o ícone original volta à conversa vazia.

O desenho de referência orienta a segunda versão do Bori. O capuz de ursinho, a franja, os óculos e os cordões identificam o personagem. A marca pertence à barriga, fora dos grupos animados da cabeça e da mão, para ficar estável nas duas poses. A prévia em docs/preview/bori.svg inclui a marca vetorial para funcionar também fora do aplicativo.
