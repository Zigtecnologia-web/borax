# 100 · Botão de fechar só com ícone

**Estado**: implementada em 27/12/2026.

## Contexto

A interface tinha três tipos de botão de fechar: só o ícone X, o X com a palavra "Fechar" e só a palavra "Fechar" (ou "Fechar arquivo"). Cada tela montava o seu, com rótulos e dicas diferentes.

## Decisão

- Todo botão de fechar usa `CloseButton.tsx`: só o ícone X, sem texto visível.
- O rótulo diz o que fecha ("Fechar arquivo", "Fechar aviso", "Fechar servidores") e serve de nome acessível e de dica ao passar o mouse. Quando há atalho, a dica o mostra, como em "Fechar (Esc)".
- A classe padrão é `icon`. Barras com estilo próprio (visualizadores, abas, modal de tarefas) passam a classe delas, e todo botão leva também `closeButton`.
- No diálogo de atualização, o "Fechar" do rodapé sai, porque o X do cabeçalho já fecha. O rodapé mantém **Continuar** depois de instalar e **Agora não** quando há atualização.
- Botões que tiram um item de uma lista, como **Remover** anexo, não são botões de fechar e continuam com texto.

## Consequências

Os testes passam a achar esses botões pelo rótulo acessível, e não pelo texto.
