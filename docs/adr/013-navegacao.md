# 013 · Navegação por categorias

Decisão de 17/12/2026. App.tsx usa a mesma lista de categorias na barra lateral e no seletor de página. Início fica acima dos grupos. Configurações fica fora da área rolável. Os atalhos de favoritos e recentes acompanham Workspace. Desde a [ADR 094](094-sem-recentes-na-barra.md), só os favoritos.

Cada título é um botão com aria-expanded e aria-controls. Recolher um grupo preserva a página em uso, realça o título quando ela pertence ao grupo e mantém todas as opções disponíveis pelo seletor com a barra oculta.

A preferência collapsed usa os campos booleanos workspace, development e testing dentro do JSON de aparência existente. O Rust rejeita chaves desconhecidas. A ausência do campo abre todos os grupos e dispensa migração SQLite. Quando todos estão abertos, a gravação omite o campo para manter o formato anterior. Antes de retornar a uma versão antiga que rejeita campos desconhecidos, expanda todos os grupos.

Em 18/12/2026, Conversas passou a identificar o chat no menu, no seletor de página, nos atalhos e no histórico. Os comandos e as tabelas preservam os nomes técnicos para manter a compatibilidade. Terminal e Device Lab mantêm sua terminologia própria.
