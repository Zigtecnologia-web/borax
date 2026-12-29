//! Página do projeto (ADR 095): leitura local, sem rede e sem executar nada.
//! Os formatos de cada CLI ficam aqui; a interface recebe dados normalizados.
//! Valores de configuração (tokens, variáveis de ambiente) nunca saem daqui:
//! só contagens e nomes de chaves conhecidas.
use crate::storage::Store;
use cap_std::fs::Dir;
use serde::Serialize;
use serde_json::Value;
use std::{
    io::Read,
    path::{Path, PathBuf},
};
use tauri::State;

const MAX_FILE: u64 = 256 * 1024;
const MAX_WALK: usize = 20_000;
const SKIP: &[&str] = &[
    "node_modules",
    "target",
    "vendor",
    "dist",
    "build",
    ".next",
    ".cache",
    "__pycache__",
    ".venv",
    ".git",
];

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    description: Option<String>,
    version: Option<String>,
    stack: Vec<String>,
    languages: Vec<Share>,
    limited: bool,
    commands: Vec<Command>,
    /// Repositórios Git na raiz ("") e nas subpastas de primeiro nível.
    repos: Vec<String>,
    harness: Harness,
}
#[derive(Serialize, Debug)]
pub struct Share {
    name: String,
    percent: u8,
}
#[derive(Serialize, Debug)]
pub struct Command {
    run: String,
    label: String,
}
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Harness {
    instructions: Vec<Instruction>,
    nested: usize,
    global: Vec<Global>,
    documents: Vec<Document>,
    claude: Agent,
    codex: Agent,
    hooks: usize,
    broad: bool,
    checks: Vec<Check>,
    verify_told: bool,
    ci: Vec<String>,
}
#[derive(Serialize, Debug)]
pub struct Instruction {
    path: String,
    tokens: usize,
    agents: Vec<&'static str>,
}
#[derive(Serialize, Debug)]
pub struct Global {
    path: &'static str,
    agent: &'static str,
    tokens: Option<usize>,
}
#[derive(Serialize, Debug)]
pub struct Document {
    path: String,
    exists: bool,
}
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Agent {
    instructions: Vec<String>,
    permissions: Option<String>,
    mcp: usize,
    mcp_global: bool,
    extras: Option<usize>,
}
#[derive(Serialize, Debug)]
pub struct Check {
    kind: &'static str,
    tools: Vec<String>,
}

/// Lê um arquivo do projeto, recusando links simbólicos e `.git`.
fn read(dir: &Dir, rel: &str) -> Option<String> {
    let path = Path::new(rel);
    crate::files::validate(dir, path).ok()?;
    let file = dir.open(path).ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(MAX_FILE).read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}
fn exists(dir: &Dir, rel: &str) -> bool {
    crate::files::validate(dir, Path::new(rel)).is_ok()
}
/// Nomes dentro de uma pasta do projeto (sem links simbólicos).
fn entries(dir: &Dir, rel: &str) -> Vec<(String, bool)> {
    if rel != "." && crate::files::validate(dir, Path::new(rel)).is_err() {
        return Vec::new();
    }
    let Ok(list) = dir.read_dir(rel) else {
        return Vec::new();
    };
    list.flatten()
        .filter_map(|e| {
            let kind = e.file_type().ok()?;
            (!kind.is_symlink())
                .then(|| (e.file_name().to_string_lossy().into_owned(), kind.is_dir()))
        })
        .collect()
}
fn read_home(home: Option<&Path>, rel: &str) -> Option<String> {
    let path = home?.join(rel);
    let file = std::fs::File::open(path).ok()?;
    let mut bytes = Vec::new();
    file.take(MAX_FILE).read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}
fn tokens(text: &str) -> usize {
    text.chars().count().div_ceil(4)
}
fn push(list: &mut Vec<String>, item: &str) {
    if !list.iter().any(|x| x == item) {
        list.push(item.to_owned());
    }
}

/// Primeiro parágrafo de texto do README, sem marcação.
fn summary(text: &str) -> Option<String> {
    let mut para = String::new();
    let mut code = false;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with("```") {
            code = !code;
            continue;
        }
        if code {
            continue;
        }
        let skip = t.is_empty()
            || ["#", "<", "![", "[![", "|", ">", "---", "- ", "* ", "="]
                .iter()
                .any(|p| t.starts_with(p));
        if skip {
            if !para.is_empty() {
                break;
            }
            continue;
        }
        if !para.is_empty() {
            para.push(' ');
        }
        para.push_str(t);
    }
    let clean = strip_markdown(&para);
    let clean = clean.trim();
    if clean.is_empty() {
        return None;
    }
    if clean.chars().count() <= 280 {
        return Some(clean.to_owned());
    }
    let cut: String = clean.chars().take(280).collect();
    let cut = cut.rsplit_once(' ').map_or(cut.as_str(), |(a, _)| a);
    Some(format!("{cut}…"))
}
fn strip_markdown(text: &str) -> String {
    let mut out = String::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '*' | '`' => {}
            '_' if chars.peek() == Some(&'_') => {
                chars.next();
            }
            '[' => {
                let label: String = chars.by_ref().take_while(|&x| x != ']').collect();
                out.push_str(&label);
                if chars.peek() == Some(&'(') {
                    for x in chars.by_ref() {
                        if x == ')' {
                            break;
                        }
                    }
                }
            }
            _ => out.push(c),
        }
    }
    out
}

fn language(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "ts" | "tsx" | "mts" | "cts" => "TypeScript",
        "js" | "jsx" | "mjs" | "cjs" => "JavaScript",
        "rs" => "Rust",
        "py" => "Python",
        "php" => "PHP",
        "java" => "Java",
        "kt" | "kts" => "Kotlin",
        "swift" => "Swift",
        "go" => "Go",
        "rb" => "Ruby",
        "cs" => "C#",
        "c" | "h" => "C",
        "cpp" | "cc" | "hpp" => "C++",
        "css" | "scss" | "sass" | "less" => "CSS",
        "html" | "htm" => "HTML",
        "vue" => "Vue",
        "svelte" => "Svelte",
        "dart" => "Dart",
        "sql" => "SQL",
        "sh" | "zsh" | "bash" => "Shell",
        _ => return None,
    })
}
/// Proporção por linguagem (em bytes) e arquivos de instrução em subpastas.
fn walk(base: &Path) -> (Vec<Share>, bool, usize) {
    let mut sizes: Vec<(&'static str, u64)> = Vec::new();
    let mut nested = 0;
    let mut seen = 0;
    let mut limited = false;
    let walker = ignore::WalkBuilder::new(base)
        .follow_links(false)
        .git_global(false)
        .require_git(false)
        .filter_entry(|e| !SKIP.contains(&e.file_name().to_string_lossy().as_ref()))
        .build();
    for entry in walker.flatten() {
        seen += 1;
        if seen > MAX_WALK {
            limited = true;
            break;
        }
        let Some(kind) = entry.file_type() else {
            continue;
        };
        if !kind.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if entry.depth() > 1 && matches!(name.as_ref(), "AGENTS.md" | "CLAUDE.md") {
            nested += 1;
        }
        let Some(lang) = Path::new(name.as_ref())
            .extension()
            .and_then(|e| language(&e.to_string_lossy().to_lowercase()))
        else {
            continue;
        };
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        match sizes.iter_mut().find(|(l, _)| *l == lang) {
            Some((_, n)) => *n += size,
            None => sizes.push((lang, size)),
        }
    }
    let total: u64 = sizes.iter().map(|(_, n)| n).sum();
    if total == 0 {
        return (Vec::new(), limited, nested);
    }
    sizes.sort_by_key(|s| std::cmp::Reverse(s.1));
    let mut shares: Vec<Share> = sizes
        .iter()
        .take(4)
        .map(|(l, n)| Share {
            name: (*l).to_owned(),
            percent: ((n * 100) as f64 / total as f64).round() as u8,
        })
        .filter(|s| s.percent > 0)
        .collect();
    let rest: u64 = sizes.iter().skip(4).map(|(_, n)| n).sum();
    let rest = ((rest * 100) as f64 / total as f64).round() as u8;
    if rest > 0 {
        shares.push(Share {
            name: "Outras".into(),
            percent: rest,
        });
    }
    (shares, limited, nested)
}

#[derive(Default)]
struct Checks(Vec<(&'static str, Vec<String>)>);
impl Checks {
    fn add(&mut self, kind: &'static str, tool: &str) {
        match self.0.iter_mut().find(|(k, _)| *k == kind) {
            Some((_, tools)) => push(tools, tool),
            None => self.0.push((kind, vec![tool.to_owned()])),
        }
    }
    fn done(mut self) -> Vec<Check> {
        let order = ["tests", "types", "lint", "format"];
        self.0
            .sort_by_key(|(k, _)| order.iter().position(|o| o == k));
        self.0
            .into_iter()
            .map(|(kind, tools)| Check { kind, tools })
            .collect()
    }
}

/// Tecnologias, verificações, descrição e versão a partir dos manifestos.
/// A raiz ("") e até 40 subpastas de primeiro nível, com a barra final.
fn places(dir: &Dir) -> Vec<String> {
    let mut places = vec![String::new()];
    let mut subdirs: Vec<String> = entries(dir, ".")
        .into_iter()
        .filter(|(n, d)| *d && !n.starts_with('.') && !SKIP.contains(&n.as_str()))
        .map(|(n, _)| n + "/")
        .collect();
    subdirs.sort();
    places.extend(subdirs.into_iter().take(40));
    places
}

fn manifests(dir: &Dir, places: &[String], o: &mut Overview, checks: &mut Checks) {
    for place in places {
        if let Some(json) = read(dir, &format!("{place}package.json"))
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        {
            if o.description.is_none() {
                o.description = json["description"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned);
            }
            if o.version.is_none() {
                o.version = json["version"].as_str().map(str::to_owned);
            }
            let has = |name: &str| {
                json["dependencies"].get(name).is_some()
                    || json["devDependencies"].get(name).is_some()
            };
            for (dep, label) in [
                ("next", "Next.js"),
                ("react", "React"),
                ("vue", "Vue"),
                ("svelte", "Svelte"),
                ("@angular/core", "Angular"),
                ("@tauri-apps/api", "Tauri"),
                ("electron", "Electron"),
                ("express", "Express"),
                ("@nestjs/core", "NestJS"),
                ("vite", "Vite"),
                ("tailwindcss", "Tailwind"),
                ("typescript", "TypeScript"),
            ] {
                if has(dep) {
                    push(&mut o.stack, label);
                }
            }
            for (dep, kind, tool) in [
                ("vitest", "tests", "Vitest"),
                ("jest", "tests", "Jest"),
                ("mocha", "tests", "Mocha"),
                ("@playwright/test", "tests", "Playwright"),
                ("playwright", "tests", "Playwright"),
                ("cypress", "tests", "Cypress"),
                ("typescript", "types", "TypeScript"),
                ("eslint", "lint", "ESLint"),
                ("@biomejs/biome", "lint", "Biome"),
                ("prettier", "format", "Prettier"),
                ("@biomejs/biome", "format", "Biome"),
            ] {
                if has(dep) {
                    checks.add(kind, tool);
                }
            }
            if place.is_empty() {
                o.commands.extend(npm_commands(dir, &json));
            }
        }
        if let Some(text) = read(dir, &format!("{place}Cargo.toml")) {
            let value = text.parse::<toml::Table>().unwrap_or_default();
            let package = value.get("package").and_then(|p| p.as_table());
            if o.description.is_none() {
                o.description = package
                    .and_then(|p| p.get("description"))
                    .and_then(|d| d.as_str())
                    .map(str::to_owned);
            }
            let deps = value.get("dependencies").and_then(|d| d.as_table());
            if deps.is_some_and(|d| d.contains_key("tauri")) {
                push(&mut o.stack, "Tauri");
            }
            push(&mut o.stack, "Rust");
            checks.add("tests", "cargo test");
            checks.add("lint", "Clippy");
            checks.add("format", "cargo fmt");
            if place.is_empty() && package.is_some() {
                o.commands.push(Command {
                    run: "cargo run".into(),
                    label: "executa o programa".into(),
                });
                o.commands.push(Command {
                    run: "cargo test".into(),
                    label: "roda os testes".into(),
                });
            }
        }
        if let Some(text) = read(dir, &format!("{place}composer.json")) {
            let json: Value = serde_json::from_str(&text).unwrap_or_default();
            if o.description.is_none() {
                o.description = json["description"].as_str().map(str::to_owned);
            }
            let has = |name: &str| {
                json["require"].get(name).is_some() || json["require-dev"].get(name).is_some()
            };
            if has("laravel/framework") {
                push(&mut o.stack, "Laravel");
            }
            if has("symfony/framework-bundle") {
                push(&mut o.stack, "Symfony");
            }
            push(&mut o.stack, "PHP");
            for (dep, kind, tool) in [
                ("phpunit/phpunit", "tests", "PHPUnit"),
                ("pestphp/pest", "tests", "Pest"),
                ("phpstan/phpstan", "types", "PHPStan"),
                ("squizlabs/php_codesniffer", "lint", "PHP_CodeSniffer"),
                ("laravel/pint", "format", "Pint"),
            ] {
                if has(dep) {
                    checks.add(kind, tool);
                }
            }
        }
        let python = [
            read(dir, &format!("{place}pyproject.toml")),
            read(dir, &format!("{place}requirements.txt")),
        ];
        if python.iter().any(Option::is_some) {
            let text = python
                .iter()
                .flatten()
                .cloned()
                .collect::<String>()
                .to_lowercase();
            for (name, label) in [
                ("django", "Django"),
                ("fastapi", "FastAPI"),
                ("flask", "Flask"),
            ] {
                if text.contains(name) {
                    push(&mut o.stack, label);
                }
            }
            push(&mut o.stack, "Python");
            for (name, kind, tool) in [
                ("pytest", "tests", "pytest"),
                ("mypy", "types", "mypy"),
                ("ruff", "lint", "Ruff"),
                ("flake8", "lint", "Flake8"),
                ("black", "format", "Black"),
            ] {
                if text.contains(name) {
                    checks.add(kind, tool);
                }
            }
        }
        if exists(dir, &format!("{place}go.mod")) {
            push(&mut o.stack, "Go");
            checks.add("tests", "go test");
            checks.add("lint", "go vet");
            checks.add("format", "gofmt");
        }
        if ["pom.xml", "build.gradle", "build.gradle.kts"]
            .iter()
            .any(|f| exists(dir, &format!("{place}{f}")))
        {
            push(&mut o.stack, "Java");
        }
        if exists(dir, &format!("{place}pubspec.yaml")) {
            push(&mut o.stack, "Flutter");
        }
        if let Some(text) = read(dir, &format!("{place}Gemfile")) {
            if text.contains("rails") {
                push(&mut o.stack, "Rails");
            }
            push(&mut o.stack, "Ruby");
        }
    }
    if [
        "Dockerfile",
        "docker-compose.yml",
        "docker-compose.yaml",
        "compose.yaml",
        "compose.yml",
    ]
    .iter()
    .any(|f| exists(dir, f))
    {
        push(&mut o.stack, "Docker");
    }
    if let Some(text) = read(dir, "Makefile") {
        let targets = text
            .lines()
            .filter_map(|l| {
                let (name, rest) = l.split_once(':')?;
                let ok = !name.is_empty()
                    && !rest.starts_with('=')
                    && name
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
                ok.then(|| name.to_owned())
            })
            .take(4);
        for t in targets {
            o.commands.push(Command {
                run: format!("make {t}"),
                label: String::new(),
            });
        }
    }
    o.commands.truncate(8);
}
fn npm_commands(dir: &Dir, json: &Value) -> Vec<Command> {
    let Some(scripts) = json["scripts"].as_object() else {
        return Vec::new();
    };
    let pm = if exists(dir, "pnpm-lock.yaml") {
        "pnpm"
    } else if exists(dir, "yarn.lock") {
        "yarn"
    } else if exists(dir, "bun.lockb") || exists(dir, "bun.lock") {
        "bun"
    } else {
        "npm"
    };
    let known = [
        ("dev", "ambiente de desenvolvimento"),
        ("start", "inicia o sistema"),
        ("build", "gera a versão final"),
        ("test", "roda os testes"),
        ("lint", "confere o código"),
        ("format", "formata o código"),
        ("preview", "prévia da versão final"),
    ];
    let mut names: Vec<&String> = scripts.keys().collect();
    names.sort_by_key(|n| {
        known
            .iter()
            .position(|(k, _)| k == n)
            .unwrap_or(known.len())
    });
    names
        .into_iter()
        .take(6)
        .map(|name| {
            let run = match (pm, name.as_str()) {
                ("npm", "test" | "start") => format!("npm {name}"),
                ("npm", _) => format!("npm run {name}"),
                ("bun", _) => format!("bun run {name}"),
                _ => format!("{pm} {name}"),
            };
            let label = known
                .iter()
                .find(|(k, _)| k == name)
                .map_or("", |(_, l)| l)
                .to_owned();
            Command { run, label }
        })
        .collect()
}

/// Caminhos citados nas instruções que parecem arquivos ou pastas do projeto.
fn cited(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    for raw in text.split(|c: char| c.is_whitespace() || "()[]<>\"'`,;".contains(c)) {
        let word = raw
            .trim_end_matches(['.', ':', '!', '?'])
            .trim_start_matches("./");
        if word.is_empty() || word.contains("://") || word.starts_with('/') || word.starts_with('~')
        {
            continue;
        }
        let looks = word.ends_with(".md") || (word.contains('/') && !word.starts_with('@'));
        let safe = Path::new(word)
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)));
        if looks && safe && word.chars().any(|c| c.is_alphabetic()) {
            push(&mut out, word);
        }
        if out.len() >= 12 {
            break;
        }
    }
    out
}

fn harness(
    dir: &Dir,
    places: &[String],
    home: Option<&Path>,
    checks: Vec<Check>,
    nested: usize,
) -> Harness {
    let mut h = Harness {
        nested,
        checks,
        ..Default::default()
    };
    let mut texts = String::new();
    for (path, agents) in [
        ("AGENTS.md", vec!["claude", "codex"]),
        ("AGENTS.override.md", vec!["codex"]),
        ("CLAUDE.md", vec!["claude"]),
        (".claude/CLAUDE.md", vec!["claude"]),
        ("CLAUDE.local.md", vec!["claude"]),
    ] {
        let Some(text) = read(dir, path) else {
            continue;
        };
        for a in &agents {
            let agent = if *a == "claude" {
                &mut h.claude
            } else {
                &mut h.codex
            };
            agent.instructions.push(path.to_owned());
        }
        h.instructions.push(Instruction {
            path: path.to_owned(),
            tokens: tokens(&text),
            agents,
        });
        texts.push_str(&text);
        texts.push('\n');
    }
    for (path, agent) in [
        (".claude/CLAUDE.md", "claude"),
        (".codex/AGENTS.md", "codex"),
    ] {
        h.global.push(Global {
            path: if agent == "claude" {
                "~/.claude/CLAUDE.md"
            } else {
                "~/.codex/AGENTS.md"
            },
            agent,
            tokens: read_home(home, path).map(|t| tokens(&t)),
        });
    }
    h.documents = cited(&texts)
        .into_iter()
        .filter(|p| !h.instructions.iter().any(|i| &i.path == p))
        .map(|path| Document {
            exists: exists(dir, &path),
            path,
        })
        .collect();
    let lower = texts.to_lowercase();
    h.verify_told = [
        "test",
        "lint",
        "verific",
        "check",
        "development.md",
        "clippy",
        "fmt",
        "prettier",
    ]
    .iter()
    .any(|w| lower.contains(w));

    // Claude Code: permissões, hooks, MCP do projeto e extensões.
    let (mut allow, mut deny, mut mode) = (0, 0, None::<String>);
    for path in [".claude/settings.json", ".claude/settings.local.json"] {
        let Some(json) = read(dir, path).and_then(|t| serde_json::from_str::<Value>(&t).ok())
        else {
            continue;
        };
        let perms = &json["permissions"];
        let list = perms["allow"].as_array().cloned().unwrap_or_default();
        allow += list.len();
        deny += perms["deny"].as_array().map_or(0, Vec::len);
        if let Some(m) = perms["defaultMode"].as_str() {
            mode = Some(m.to_owned());
        }
        h.broad |= list
            .iter()
            .filter_map(Value::as_str)
            .any(|s| s == "Bash" || s.starts_with("Bash(*") || s == "Bash(:*)")
            || perms["defaultMode"] == "bypassPermissions";
        if let Some(events) = json["hooks"].as_object() {
            for matchers in events.values().filter_map(Value::as_array) {
                for m in matchers {
                    h.hooks += m["hooks"].as_array().map_or(1, Vec::len);
                }
            }
        }
    }
    if allow + deny > 0 || mode.is_some() {
        let mut label = format!("{allow} liberadas · {deny} bloqueadas");
        if let Some(m) = mode {
            label.push_str(&format!(" · modo {m}"));
        }
        h.claude.permissions = Some(label);
    }
    h.claude.mcp = read(dir, ".mcp.json")
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|j| j["mcpServers"].as_object().map(|m| m.len()))
        .unwrap_or(0);
    let markdown = |rel: &str| {
        entries(dir, rel)
            .iter()
            .filter(|(n, d)| !d && n.ends_with(".md"))
            .count()
    };
    h.claude.extras = Some(
        markdown(".claude/commands")
            + markdown(".claude/agents")
            + entries(dir, ".claude/skills")
                .iter()
                .filter(|(_, d)| *d)
                .count(),
    );

    // Codex: configuração do projeto, senão a global.
    let config = |text: Option<String>| text.and_then(|t| t.parse::<toml::Table>().ok());
    let project = config(read(dir, ".codex/config.toml"));
    let global = config(read_home(home, ".codex/config.toml"));
    let servers = |c: &Option<toml::Table>| {
        c.as_ref()
            .and_then(|c| c.get("mcp_servers"))
            .and_then(|s| s.as_table())
            .map_or(0, |s| s.len())
    };
    let policy = |c: &Option<toml::Table>| {
        let c = c.as_ref()?;
        let parts: Vec<&str> = ["approval_policy", "sandbox_mode"]
            .iter()
            .filter_map(|k| c.get(*k).and_then(|v| v.as_str()))
            .collect();
        (!parts.is_empty()).then(|| parts.join(" · "))
    };
    h.codex.permissions = policy(&project).or_else(|| policy(&global));
    h.codex.mcp = servers(&project);
    if h.codex.mcp == 0 {
        h.codex.mcp = servers(&global);
        h.codex.mcp_global = h.codex.mcp > 0;
    }

    for place in places {
        let mut found = Vec::new();
        if entries(dir, &format!("{place}.github/workflows"))
            .iter()
            .any(|(n, d)| !d && (n.ends_with(".yml") || n.ends_with(".yaml")))
        {
            found.push("GitHub Actions");
        }
        for (path, name) in [
            (".gitlab-ci.yml", "GitLab CI"),
            ("bitbucket-pipelines.yml", "Bitbucket Pipelines"),
            ("azure-pipelines.yml", "Azure Pipelines"),
            ("Jenkinsfile", "Jenkins"),
            (".circleci/config.yml", "CircleCI"),
        ] {
            if exists(dir, &format!("{place}{path}")) {
                found.push(name);
            }
        }
        for name in found {
            if !h.ci.iter().any(|c| c == name) {
                h.ci.push(name.into());
            }
        }
    }
    h
}

pub(crate) fn build(base: &Path, home: Option<&Path>) -> Result<Overview, String> {
    let dir = crate::files::root(base.to_path_buf())?;
    let mut o = Overview::default();
    let mut checks = Checks::default();
    let places = places(&dir);
    manifests(&dir, &places, &mut o, &mut checks);
    if o.description.is_none() {
        o.description = ["README.md", "readme.md", "Readme.md"]
            .iter()
            .find_map(|f| read(&dir, f))
            .and_then(|t| summary(&t));
    }
    let (languages, limited, nested) = walk(base);
    o.languages = languages;
    o.limited = limited;
    o.repos = places
        .iter()
        .map(|p| p.trim_end_matches('/').to_owned())
        .filter(|p| crate::files::repository(&dir, Path::new(p)).is_some())
        .collect();
    o.harness = harness(&dir, &places, home, checks.done(), nested);
    Ok(o)
}

#[tauri::command]
pub async fn project_overview(store: State<'_, Store>, id: i64) -> Result<Overview, String> {
    let base = store.project_path(id)?;
    let home = std::env::var_os("HOME").map(PathBuf::from);
    tauri::async_runtime::spawn_blocking(move || build(&base, home.as_deref()))
        .await
        .map_err(|_| "Não foi possível ler o projeto.".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(root: &Path, rel: &str, text: &str) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn reads_project_and_harness_without_leaking_secrets() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("app");
        let home = tmp.path().join("home");
        let outside = tmp.path().join("fora.md");
        fs::write(&outside, "# Fora\n\nNão deve ser lido.").unwrap();
        write(&root, "README.md", "# App\n\n[![ci](x.svg)](y)\n\nUm **app** de [notas](https://x.y) escolares.\n\nSegundo parágrafo.");
        write(
            &root,
            "package.json",
            r#"{"version":"2.0.1","scripts":{"zeta":"x","test":"vitest","dev":"vite"},
            "dependencies":{"react":"19"},"devDependencies":{"vite":"7","typescript":"5","vitest":"3","prettier":"3"}}"#,
        );
        write(
            &root,
            "src-tauri/Cargo.toml",
            "[package]\nname='x'\n[dependencies]\ntauri='2'\n",
        );
        write(&root, "src/main.tsx", &"x".repeat(300));
        write(&root, "src-tauri/src/main.rs", &"y".repeat(100));
        write(&root, "node_modules/big/index.js", &"z".repeat(10_000));
        write(
            &root,
            "AGENTS.md",
            "Leia docs/SPEC.md e FALTA.md. Rode os testes de DEVELOPMENT.md.",
        );
        write(&root, "docs/SPEC.md", "spec");
        write(&root, "DEVELOPMENT.md", "dev");
        write(&root, "src/AGENTS.md", "sub");
        write(&root, ".env", "SEGREDO_ENV=abc123");
        write(
            &root,
            ".claude/settings.json",
            r#"{"permissions":{"allow":["Bash(*)","Read"],"deny":["Read(.env)"]},
            "hooks":{"PostToolUse":[{"matcher":"Edit","hooks":[{"type":"command","command":"x"}]}]}}"#,
        );
        write(
            &root,
            ".mcp.json",
            r#"{"mcpServers":{"a":{"env":{"TOKEN":"SEGREDO_MCP"}},"b":{}}}"#,
        );
        write(&root, ".claude/commands/revisar.md", "x");
        write(&root, ".github/workflows/ci.yml", "on: push");
        write(&home, ".claude/CLAUDE.md", "12345678");
        write(
            &home,
            ".codex/config.toml",
            "approval_policy='on-request'\n[mcp_servers.x]\ncommand='y'\nenv={K='SEGREDO_CODEX'}\n",
        );
        std::os::unix::fs::symlink(&outside, root.join("CLAUDE.md")).unwrap();
        let root = root.canonicalize().unwrap();

        let o = build(&root, Some(&home)).unwrap();
        let json = serde_json::to_string(&o).unwrap();
        for secret in [
            "SEGREDO_ENV",
            "SEGREDO_MCP",
            "SEGREDO_CODEX",
            "abc123",
            "Não deve",
        ] {
            assert!(!json.contains(secret), "{secret} vazou");
        }
        assert_eq!(o.description.as_deref(), Some("Um app de notas escolares."));
        assert_eq!(o.version.as_deref(), Some("2.0.1"));
        for tech in ["React", "Vite", "TypeScript", "Tauri", "Rust"] {
            assert!(o.stack.iter().any(|s| s == tech), "{tech}");
        }
        assert_eq!(o.commands[0].run, "npm run dev");
        assert_eq!(o.commands[1].run, "npm test");
        assert_eq!(o.languages[0].name, "TypeScript");
        assert_eq!(o.languages[0].percent, 75);
        assert!(o.repos.is_empty());
        let h = &o.harness;
        assert_eq!(
            h.instructions.len(),
            1,
            "o link simbólico CLAUDE.md é ignorado"
        );
        assert_eq!(h.claude.instructions, ["AGENTS.md"]);
        assert_eq!(h.codex.instructions, ["AGENTS.md"]);
        assert_eq!(h.nested, 1);
        assert_eq!(h.global[0].tokens, Some(2));
        assert_eq!(h.global[1].tokens, None);
        let docs: Vec<(&str, bool)> = h
            .documents
            .iter()
            .map(|d| (d.path.as_str(), d.exists))
            .collect();
        assert_eq!(
            docs,
            [
                ("docs/SPEC.md", true),
                ("FALTA.md", false),
                ("DEVELOPMENT.md", true)
            ]
        );
        assert!(h.verify_told && h.broad);
        assert_eq!(h.hooks, 1);
        assert_eq!(
            h.claude.permissions.as_deref(),
            Some("2 liberadas · 1 bloqueadas")
        );
        assert_eq!((h.claude.mcp, h.claude.extras), (2, Some(1)));
        assert_eq!(h.codex.permissions.as_deref(), Some("on-request"));
        assert_eq!((h.codex.mcp, h.codex.mcp_global), (1, true));
        let kinds: Vec<&str> = h.checks.iter().map(|c| c.kind).collect();
        assert_eq!(kinds, ["tests", "types", "lint", "format"]);
        assert_eq!(h.ci, ["GitHub Actions"]);
    }

    #[test]
    fn empty_project_has_no_harness() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let o = build(&root, None).unwrap();
        assert!(o.description.is_none() && o.stack.is_empty() && o.languages.is_empty());
        let h = &o.harness;
        assert!(h.instructions.is_empty() && h.checks.is_empty() && h.ci.is_empty());
        assert!(h.claude.permissions.is_none() && h.codex.permissions.is_none());
        assert!(h.global.iter().all(|g| g.tokens.is_none()));
    }

    #[test]
    fn summary_skips_markup() {
        assert_eq!(
            summary("# T\n\n```\ncode\n```\n\nTexto `x` com __negrito__.").as_deref(),
            Some("Texto x com negrito.")
        );
        assert_eq!(summary("# Só título"), None);
        let long = "palavra ".repeat(80);
        assert!(summary(&long).unwrap().ends_with('…'));
    }

    #[test]
    fn finds_repositories_and_ci_in_first_level_folders() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("estudo");
        write(&root, "api/.git/HEAD", "ref: refs/heads/main\n");
        write(&root, "api/.github/workflows/ci.yml", "on: push");
        write(&root, "front/.git/HEAD", "ref: refs/heads/develop\n");
        write(&root, "front/.gitlab-ci.yml", "x");
        write(&root, "scripts/a.sql", "select 1;");
        write(&root, "node_modules/x/.git/HEAD", "ref: refs/heads/main\n");
        write(&root, "api/fundo/.git/HEAD", "ref: refs/heads/main\n");
        let o = build(&root.canonicalize().unwrap(), None).unwrap();
        assert_eq!(o.repos, ["api", "front"]);
        assert_eq!(o.harness.ci, ["GitHub Actions", "GitLab CI"]);

        write(&root, ".git/HEAD", "ref: refs/heads/main\n");
        let o = build(&root.canonicalize().unwrap(), None).unwrap();
        assert_eq!(o.repos, ["", "api", "front"]);
    }
}
