# 095 · Página do projeto com o harness de IA

**Estado**: implementada em 25/12/2026. Falta conferir na janela nativa com projetos que tenham Git, `.claude/` e CI.

## Contexto

Clicar num projeto levava à lista de Projetos, sem dizer nada sobre ele. O BÓRAX é feito para criar com IA, então o que mais importa saber é o que molda o comportamento dos agentes no projeto: instruções, permissões, ferramentas e como o agente confere o próprio trabalho.

## Decisão

- **Navegação.** Abrir um projeto (Início, lista, Favoritos, arquivo fechado) mostra a página dele. O menu **Projetos** e o link **Todos os projetos** mostram a lista (`ws.list`). A restauração na abertura do app continua no Início ([ADR 093](093-inicio-continuar.md)).
- **Leitura local.** O comando `project_overview` (`overview.rs`) lê o projeto no Rust, sem rede e sem executar nada, e devolve dados normalizados. O Git vem do `git_overview` existente, para cada repositório encontrado na raiz e nas subpastas de primeiro nível (a mesma detecção de `files::repository` usada na tela Git). Uma pasta que agrupa vários repositórios, como `api/` e `front/`, mostra um por linha, e o CI é procurado nos mesmos lugares. Arquivos passam por `files::validate`: links simbólicos e `.git` são recusados. Cada arquivo é lido até 256 KB, e a contagem de linguagens para em 20.000 itens, respeitando `.gitignore` e ignorando `node_modules`, `target` e afins.
- **O que é o projeto.** Descrição (manifesto ou primeiro parágrafo do README), tecnologias pelos manifestos da raiz e das subpastas de primeiro nível, proporção de linguagens em bytes, comandos (`scripts`, `Makefile`, `cargo`) só como informação, versão e Git.
- **Harness.** Instruções (`AGENTS.md`, `AGENTS.override.md`, `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md`) com tokens estimados (caracteres ÷ 4), instruções em subpastas, globais do Mac e documentos citados. O Claude Code lê `AGENTS.md` conforme observado na versão instalada; o Codex lê `AGENTS.md` e `AGENTS.override.md`. Permissões e hooks de `.claude/settings*.json`, MCP de `.mcp.json`, comandos, agentes e skills de `.claude/`. No Codex, `approval_policy`, `sandbox_mode` e `mcp_servers` de `.codex/config.toml`, senão da configuração global. Verificações (testes, tipos, lint, formatação) pelos manifestos, se as instruções mandam verificar e CI.
- **Segredos.** Nunca saem do Rust: `.env` não é lido, e de MCP e configurações só vêm contagens e as chaves conhecidas acima.
- **Classificação.** `diagnose` em `ProjectOverview.tsx` marca cada item como em ordem, atenção, faltando ou informativo e soma o placar.

## Consequências

A página não tem ações de execução: só leva a conversas e tarefas. A lista de arquivos de cada CLI muda com as versões e deve ser revista quando os CLIs mudarem. Outras IAs (`.cursor`, Copilot) e um resumo feito pelo agente ficam para uma próxima etapa.
