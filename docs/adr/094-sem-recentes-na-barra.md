# 094 · Barra lateral só com favoritos

**Estado**: implementada em 25/12/2026.

## Contexto

A barra lateral mostrava Favoritos e até seis Recentes ([ADR 013](013-navegacao.md)). Com a [ADR 093](093-inicio-continuar.md), o Início retoma o último projeto e Projetos lista todos por último acesso, então os Recentes repetiam as duas telas.

## Decisão

`ProjectNavigation` mostra apenas Favoritos. Sem favoritos, a seção não aparece. Para trocar de projeto, use Projetos ou favorite os mais usados.

## Consequências

Os testes de navegador abrem o projeto pela linha "Abrir os arquivos do projeto" do Início.
