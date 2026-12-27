# 102 · Logos das marcas dos agentes

**Estado**: implementada em 27/12/2026.

## Contexto

O Claude Code e o OpenAI Codex apareciam com o mesmo ícone genérico de robô, o que dificultava saber quem respondeu.

## Decisão

- `AgentLogo.tsx` desenha a marca de cada agente: o símbolo do Claude, do pacote `simple-icons`, na cor laranja da marca, e o símbolo da OpenAI para o Codex, na cor do texto do tema, porque a marca é monocromática.
- O logo aparece na assinatura de cada resposta, no seletor de agente do compositor e nos cartões de configuração dos agentes. Nos cartões, a situação "pronto" continua no texto e na cor do cartão.
- Agente desconhecido usa o logo do Claude.

## Consequências

Um novo agente precisa da sua marca em `AgentLogo.tsx`.
