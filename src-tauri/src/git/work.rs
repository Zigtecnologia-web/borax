//! Página Git (ADR 116): branches, histórico, diferenças e as ações que
//! alteram o repositório. Cada ação parte de um clique confirmado na tela.
//! Não há envio forçado, reset nem rebase.
use super::{checked, command, execute, query, run, Output, FAILED, INVALID};
use crate::{files, storage::Store};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::{Component, Path, PathBuf},
    process::Command,
    sync::Mutex,
    time::Duration,
};
use tauri::{Emitter, State};

const COPIES: &str = ".worktrees";
const SEP: char = '\x1f';
/// Nomes comuns de branches que recebem o trabalho das demais.
const LONG_LIVED: &[&str] = &[
    "main",
    "master",
    "production",
    "producao",
    "prod",
    "release",
    "staging",
    "stage",
    "homolog",
    "homologacao",
    "hml",
    "qa",
    "develop",
    "development",
    "dev",
];

/// Uma alteração de repositório por vez.
static WRITES: Mutex<()> = Mutex::new(());

pub(super) fn text(dir: &Path, args: &[&str]) -> Result<String, String> {
    query(dir, args).map(|data| String::from_utf8_lossy(&data).into_owned())
}

#[derive(Serialize, Debug, Default)]
pub struct Branch {
    pub name: String,
    pub local: bool,
    /// Branch de mesmo nome no remoto, como origin/feature.
    pub remote: Option<String>,
    tip: String,
    at: i64,
    author: String,
    subject: String,
    /// Commits que ainda não estão na branch de comparação.
    ahead: Option<u32>,
    behind: Option<u32>,
    unpushed: u32,
    incoming: u32,
    /// Branches principais que já contêm todo o trabalho.
    within: Vec<String>,
    subjects: Vec<String>,
    /// Pasta relativa ao projeto, quando aberta em uma cópia isolada.
    copy: Option<String>,
    /// Aberta em uma pasta fora do projeto.
    elsewhere: bool,
}
#[derive(Serialize, Debug, Default)]
pub struct Branches {
    current: Option<String>,
    pub base: Option<String>,
    bases: Vec<String>,
    remote: Option<String>,
    web: Option<String>,
    pub branches: Vec<Branch>,
    limited: bool,
}

/// Endereço da página do repositório, sem usuário nem senha.
fn web(address: &str) -> Option<String> {
    let address = address.trim();
    let (host, path) = if let Some((_, rest)) = address.split_once("://") {
        let (host, path) = rest.split_once('/')?;
        let host = host.rsplit('@').next()?;
        let host = if address.starts_with("http") {
            host
        } else {
            host.split(':').next()?
        };
        (host, path)
    } else {
        let (host, path) = address.split_once(':')?;
        (host.rsplit('@').next()?, path)
    };
    let path = path.trim_matches('/').trim_end_matches(".git");
    (host.contains('.')
        && !path.is_empty()
        && !address.contains(char::is_whitespace)
        && !path.contains(['?', '#', '@']))
    .then(|| format!("https://{host}/{path}"))
}
fn remote(dir: &Path) -> Option<String> {
    let all = text(dir, &["remote"]).ok()?;
    all.lines()
        .find(|name| *name == "origin")
        .or_else(|| all.lines().next())
        .map(str::to_owned)
}
fn exists(dir: &Path, full: &str) -> bool {
    run(dir, &["show-ref", "--verify", "--quiet", full]).is_ok()
}
/// Prefere a versão do remoto: é nela que o time vê o que já subiu.
fn reference(dir: &Path, remote: Option<&str>, name: &str) -> Option<String> {
    remote
        .map(|r| format!("refs/remotes/{r}/{name}"))
        .into_iter()
        .chain([format!("refs/heads/{name}")])
        .find(|full| exists(dir, full))
}
fn counts(dir: &Path, left: &str, right: &str) -> Option<(u32, u32)> {
    let range = format!("{left}...{right}");
    let out = run(dir, &["rev-list", "--left-right", "--count", &range, "--"]).ok()?;
    let mut n = out.split_whitespace().map(str::parse::<u32>);
    Some((n.next()?.ok()?, n.next()?.ok()?))
}

pub(super) fn branches(base: &Path, repo: &str, wanted: Option<&str>) -> Result<Branches, String> {
    let dir = checked(base, repo)?;
    let remote = remote(&dir);
    let prefix = remote.as_ref().map(|r| format!("refs/remotes/{r}/"));
    let format = [
        "%(refname)",
        "%(objectname)",
        "%(committerdate:unix)",
        "%(authorname)",
        "%(symref)",
        "%(worktreepath)",
        "%(subject)",
    ]
    .join("%1f");
    let raw = text(
        &dir,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--count=600",
            &format!("--format={format}"),
            "refs/heads",
            "refs/remotes",
        ],
    )?;
    let limited = raw.lines().count() >= 600;
    let mut found: Vec<Branch> = Vec::new();
    let mut place: HashMap<String, usize> = HashMap::new();
    for line in raw.lines() {
        let part: Vec<&str> = line.splitn(7, SEP).collect();
        let [full, tip, at, author, symref, folder, subject] = part[..] else {
            continue;
        };
        if !symref.is_empty() {
            continue;
        }
        let (name, local) = if let Some(name) = full.strip_prefix("refs/heads/") {
            (name, true)
        } else if let Some(name) = prefix.as_ref().and_then(|p| full.strip_prefix(p)) {
            (name, false)
        } else {
            continue;
        };
        let i = *place.entry(name.to_owned()).or_insert_with(|| {
            found.push(Branch {
                name: name.to_owned(),
                ..Branch::default()
            });
            found.len() - 1
        });
        let item = &mut found[i];
        if !local {
            item.remote = remote.as_ref().map(|r| format!("{r}/{name}"));
        }
        // A versão local representa a branch quando as duas existem.
        if local || !item.local {
            item.tip = tip.into();
            item.at = at.parse().unwrap_or(0);
            item.author = author.into();
            item.subject = subject.into();
        }
        if local {
            item.local = true;
            let folder = Path::new(folder);
            if !folder.as_os_str().is_empty() && folder != dir {
                match folder.strip_prefix(base) {
                    Ok(inside) => item.copy = Some(inside.to_string_lossy().into_owned()),
                    Err(_) => item.elsewhere = true,
                }
            }
        }
    }
    let default = remote.as_ref().and_then(|r| {
        let head = run(
            &dir,
            &["symbolic-ref", "--short", &format!("refs/remotes/{r}/HEAD")],
        )
        .ok()?;
        head.trim()
            .strip_prefix(&format!("{r}/"))
            .map(str::to_owned)
    });
    let current = run(&dir, &["symbolic-ref", "--short", "HEAD"])
        .ok()
        .map(|name| name.trim_end().to_owned());
    let has = |name: &str| place.contains_key(name);
    let mut bases: Vec<String> = default
        .as_deref()
        .into_iter()
        .chain(LONG_LIVED.iter().copied())
        .filter(|name| has(name))
        .map(str::to_owned)
        .collect();
    let mut seen = std::collections::HashSet::new();
    bases.retain(|name| seen.insert(name.clone()));
    let chosen = wanted
        .filter(|name| has(name))
        .map(str::to_owned)
        .or_else(|| bases.first().cloned());
    if let Some(name) = &chosen {
        if !bases.contains(name) {
            bases.push(name.clone());
        }
    }
    let target = chosen
        .as_deref()
        .and_then(|name| reference(&dir, remote.as_deref(), name));
    for name in &bases {
        let Some(full) = reference(&dir, remote.as_deref(), name) else {
            continue;
        };
        let merged = text(
            &dir,
            &[
                "for-each-ref",
                &format!("--merged={full}"),
                "--format=%(refname)",
                "refs/heads",
                "refs/remotes",
            ],
        )?;
        for line in merged.lines() {
            let (short, local) = match line.strip_prefix("refs/heads/") {
                Some(short) => (short, true),
                None => match prefix.as_ref().and_then(|p| line.strip_prefix(p)) {
                    Some(short) => (short, false),
                    None => continue,
                },
            };
            if let Some(item) = place.get(short).map(|i| &mut found[*i]) {
                if item.local == local && short != name {
                    item.within.push(name.clone());
                }
            }
        }
    }
    if let Some(target) = &target {
        // Um processo por branch, em paralelo: o Git da Apple ainda não tem
        // ahead-behind no for-each-ref.
        let recent = found.len().min(200);
        let chunk = recent.div_ceil(8).max(1);
        std::thread::scope(|scope| {
            for group in found[..recent].chunks_mut(chunk) {
                let (dir, remote) = (&dir, remote.as_deref());
                scope.spawn(move || {
                    for item in group {
                        let own = if item.local {
                            format!("refs/heads/{}", item.name)
                        } else {
                            format!("refs/remotes/{}/{}", remote.unwrap_or(""), item.name)
                        };
                        if let Some((behind, ahead)) = counts(dir, target, &own) {
                            item.ahead = Some(ahead);
                            item.behind = Some(behind);
                        }
                        if let (true, Some(published)) = (item.local, &item.remote) {
                            let published = format!("refs/remotes/{published}");
                            if let Some((incoming, unpushed)) = counts(dir, &published, &own) {
                                item.incoming = incoming;
                                item.unpushed = unpushed;
                            }
                        }
                    }
                });
            }
        });
        // Assuntos dos commits próprios: revelam a tarefa quando o nome não ajuda.
        let subjects = text(
            &dir,
            &[
                "log",
                "-n",
                "3000",
                "--source",
                "--format=%S%x1f%s",
                "--branches",
                "--remotes",
                "--not",
                target,
                "--",
            ],
        )
        .unwrap_or_default();
        for line in subjects.lines() {
            let Some((source, subject)) = line.split_once(SEP) else {
                continue;
            };
            // %S traz o nome curto: "feature" ou "origin/feature".
            let index = place.get(source).or_else(|| {
                let short = source.strip_prefix(remote.as_deref()?)?.strip_prefix('/')?;
                place.get(short)
            });
            if let Some(item) = index.map(|i| &mut found[*i]) {
                if item.subjects.len() < 12 {
                    item.subjects.push(subject.chars().take(200).collect());
                }
            }
        }
    }
    let address = remote
        .as_ref()
        .and_then(|r| text(&dir, &["remote", "get-url", r]).ok());
    Ok(Branches {
        current,
        base: chosen,
        bases,
        web: address.as_deref().and_then(web),
        remote,
        branches: found,
        limited,
    })
}

#[derive(Serialize, Debug)]
pub struct Commit {
    id: String,
    at: i64,
    author: String,
    subject: String,
    refs: Vec<String>,
    merge: bool,
}
/// Resolve o nome curto de uma branch já existente, local ou do remoto.
pub(super) fn resolve(dir: &Path, name: &str) -> Result<String, String> {
    let local = format!("refs/heads/{name}");
    if exists(dir, &local) {
        return Ok(local);
    }
    remote(dir)
        .map(|r| format!("refs/remotes/{r}/{name}"))
        .filter(|full| exists(dir, full))
        .ok_or_else(|| "Branch não encontrada. Atualize a página.".into())
}
fn log(
    base: &Path,
    repo: &str,
    branch: Option<&str>,
    by: &str,
    search: &str,
    skip: u32,
) -> Result<Vec<Commit>, String> {
    let dir = checked(base, repo)?;
    if run(&dir, &["rev-parse", "--verify", "HEAD"]).is_err() && branch.is_none() {
        return Ok(Vec::new());
    }
    let from = branch.map_or(Ok("HEAD".into()), |name| resolve(&dir, name))?;
    let search = search.trim();
    if search.len() > 512 {
        return Err("Busca longa demais.".into());
    }
    let skip = format!("--skip={skip}");
    let mut args = vec![
        "log",
        "-n",
        "50",
        &skip,
        "--decorate-refs=refs/heads",
        "--decorate-refs=refs/tags",
        "--decorate-refs=refs/remotes",
        "--format=%H%x1f%ct%x1f%an%x1f%P%x1f%D%x1f%s",
    ];
    let filter = match by {
        "author" => format!("--author={search}"),
        "file" => format!(":(icase)*{search}*"),
        _ => format!("--grep={search}"),
    };
    if !search.is_empty() && by != "file" {
        args.extend(["-i", "--fixed-strings", &filter]);
    }
    args.extend([from.as_str(), "--"]);
    if !search.is_empty() && by == "file" {
        args.push(&filter);
    }
    Ok(text(&dir, &args)?
        .lines()
        .filter_map(|line| {
            let part: Vec<&str> = line.splitn(6, SEP).collect();
            let [id, at, author, parents, refs, subject] = part[..] else {
                return None;
            };
            Some(Commit {
                id: id.into(),
                at: at.parse().unwrap_or(0),
                author: author.into(),
                subject: subject.into(),
                merge: parents.contains(' '),
                refs: refs
                    .split(", ")
                    .map(|r| r.trim_start_matches("HEAD -> "))
                    .filter(|r| !r.is_empty() && *r != "HEAD" && !r.ends_with("/HEAD"))
                    .map(str::to_owned)
                    .collect(),
            })
        })
        .collect())
}

fn commit_id(id: &str) -> Result<&str, String> {
    if matches!(id.len(), 7..=64) && id.bytes().all(|c| c.is_ascii_hexdigit()) {
        Ok(id)
    } else {
        Err("Commit inválido.".into())
    }
}
/// Primeiro pai, ou a árvore vazia no commit inicial.
pub(super) fn parent(dir: &Path, id: &str) -> Result<String, String> {
    let first = format!("{}^", commit_id(id)?);
    run(dir, &["rev-parse", "--verify", "--quiet", &first])
        .or_else(|_| run(dir, &["hash-object", "-t", "tree", "/dev/null"]))
        .map(|v| v.trim().to_owned())
}
#[derive(Serialize, Debug)]
pub struct Touched {
    path: String,
    status: String,
    added: Option<u32>,
    removed: Option<u32>,
}
/// Arquivos que mudaram entre duas versões, com a contagem de linhas.
fn touched(dir: &Path, from: &str, to: &str) -> Result<Vec<Touched>, String> {
    let list = |kind: &str| {
        text(
            dir,
            &[
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                "--ignore-submodules=all",
                "-z",
                kind,
                from,
                to,
                "--",
            ],
        )
    };
    let mut lines = HashMap::new();
    for record in list("--numstat")?.split_terminator('\0') {
        let mut part = record.splitn(3, '\t');
        if let (Some(a), Some(r), Some(path)) = (part.next(), part.next(), part.next()) {
            lines.insert(path.to_owned(), (a.parse().ok(), r.parse().ok()));
        }
    }
    let status = list("--name-status")?;
    let mut fields = status.split_terminator('\0');
    let mut result = Vec::new();
    while let (Some(status), Some(path)) = (fields.next(), fields.next()) {
        let (added, removed) = lines.get(path).copied().unwrap_or_default();
        result.push(Touched {
            path: path.into(),
            status: status.into(),
            added,
            removed,
        });
    }
    Ok(result)
}
#[derive(Serialize)]
pub struct Detail {
    message: String,
    author: String,
    at: i64,
    files: Vec<Touched>,
    conversations: Vec<crate::review::Conversation>,
}

/// Aceita só caminhos relativos comuns, fora da pasta .git.
fn relative(path: &str) -> Result<&Path, String> {
    let relative = Path::new(path);
    if path.is_empty()
        || !relative
            .components()
            .all(|c| matches!(c, Component::Normal(n) if !n.eq_ignore_ascii_case(".git")))
    {
        return Err(INVALID.into());
    }
    Ok(relative)
}
#[derive(Serialize, Debug, Default)]
pub struct FileDiff {
    before: String,
    after: String,
    edits: Vec<[usize; 4]>,
}
/// Converte os cabeçalhos de um diff sem contexto em intervalos de linhas.
fn hunks(diff: &str) -> Vec<[usize; 4]> {
    let range = |text: &str| -> Option<(usize, usize)> {
        let (start, count) = text[1..].split_once(',').unwrap_or((&text[1..], "1"));
        let (start, count) = (start.parse::<usize>().ok()?, count.parse::<usize>().ok()?);
        // Com contagem zero, o Git informa a linha anterior.
        let first = if count == 0 {
            start
        } else {
            start.checked_sub(1)?
        };
        Some((first, first + count))
    };
    diff.lines()
        .filter_map(|line| {
            let mut part = line.strip_prefix("@@ ")?.split(' ');
            let (a, b) = range(part.next()?)?;
            let (x, y) = range(part.next()?)?;
            Some([a, b, x, y])
        })
        .collect()
}
fn blob(dir: &Path, version: &str, path: &str) -> Result<String, String> {
    let spec = format!("{version}:{path}");
    if run(dir, &["cat-file", "-e", &spec]).is_err() {
        return Ok(String::new());
    }
    let data = query(dir, &["cat-file", "blob", &spec])?;
    if data.contains(&0) {
        return Err("Arquivo binário sem prévia de texto.".into());
    }
    String::from_utf8(data).map_err(|_| "A prévia requer texto em UTF-8.".into())
}
fn file(base: &Path, repo: &str, path: &str, commit: Option<&str>) -> Result<FileDiff, String> {
    let dir = checked(base, repo)?;
    let path_ref = relative(path)?;
    let options = [
        "diff",
        "-U0",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--ignore-submodules=all",
    ];
    if let Some(id) = commit {
        let from = parent(&dir, id)?;
        let mut args = options.to_vec();
        args.extend([from.as_str(), id, "--", path]);
        return Ok(FileDiff {
            before: blob(&dir, &from, path)?,
            after: blob(&dir, id, path)?,
            edits: hunks(&text(
                &dir,
                &[&["--literal-pathspecs"], &args[..]].concat(),
            )?),
        });
    }
    let root = files::root(dir.clone())?;
    let after = if root.symlink_metadata(path_ref).is_ok() {
        files::preview(&root, path_ref)?
    } else {
        String::new()
    };
    let tracked = run(&dir, &["ls-files", "--error-unmatch", "--", path]).is_ok();
    let born = run(&dir, &["rev-parse", "--verify", "HEAD"]).is_ok();
    let before = if born {
        blob(&dir, "HEAD", path)?
    } else {
        String::new()
    };
    let edits = if born && (tracked || !before.is_empty()) {
        let mut args = options.to_vec();
        args.extend(["HEAD", "--", path]);
        hunks(&text(
            &dir,
            &[&["--literal-pathspecs"], &args[..]].concat(),
        )?)
    } else {
        vec![[0, 0, 0, after.lines().count()]]
    };
    Ok(FileDiff {
        before,
        after,
        edits,
    })
}

/// Traduz as recusas comuns do Git em próximos passos.
fn explain(output: &Output) -> String {
    let raw = format!(
        "{}\n{}",
        output.stderr,
        String::from_utf8_lossy(&output.stdout)
    );
    let lower = raw.to_lowercase();
    let any = |list: &[&str]| list.iter().any(|v| lower.contains(v));
    if any(&["please tell me who you are", "unable to auto-detect email"]) {
        return "O Git ainda não sabe seu nome e e-mail. No Terminal, configure user.name e user.email e tente de novo.".into();
    }
    if any(&["would be overwritten by", "please commit your changes"]) {
        return "Há alterações não salvas que seriam perdidas. Faça um commit antes de continuar."
            .into();
    }
    if any(&["non-fast-forward", "fetch first"]) {
        return "O remoto tem commits que você ainda não tem. Use Puxar e envie de novo.".into();
    }
    if any(&[
        "not possible to fast-forward",
        "divergent branches",
        "diverging branches",
    ]) {
        return "Esta branch mudou aqui e no remoto. Junte as duas versões pelo Terminal, para resolver possíveis conflitos com calma.".into();
    }
    if any(&[
        "could not read username",
        "authentication failed",
        "permission denied (publickey",
        "host key verification failed",
    ]) {
        return "O remoto não aceitou seu acesso. Entre na conta pelo Terminal, com git ou gh, e tente de novo.".into();
    }
    if any(&[
        "could not resolve host",
        "unable to access",
        "connection timed out",
    ]) {
        return "Não foi possível falar com o remoto. Confira a internet ou a VPN.".into();
    }
    if any(&["already checked out", "already used by worktree"]) {
        return "Esta branch já está aberta em outra pasta.".into();
    }
    if any(&["cannot do a partial commit during a merge"]) {
        return "Há uma junção de branches em andamento. Conclua pelo Terminal antes do commit."
            .into();
    }
    if any(&["contains modified or untracked files"]) {
        return "A cópia tem alterações não salvas. Faça um commit nela antes de remover.".into();
    }
    let tail: String = {
        let clean = raw.trim();
        let skip = clean.chars().count().saturating_sub(900);
        clean.chars().skip(skip).collect()
    };
    format!("O Git recusou a operação.\n{}", crate::redact::text(&tail))
}
pub(super) fn finish(output: Output) -> Result<String, String> {
    if output.ok {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(explain(&output))
    }
}
/// Ação pedida pela pessoa. Ao contrário das consultas, roda os hooks do
/// projeto, com o PATH do shell, como no Terminal.
fn act(dir: &Path, args: &[&str], seconds: u64) -> Result<String, String> {
    let mut cmd: Command = command(dir)?;
    cmd.env("PATH", crate::agents::process::path())
        .env("SSH_ASKPASS_REQUIRE", "never")
        .env("GIT_EDITOR", "true")
        .env("LC_ALL", "en_US.UTF-8")
        .args(["--no-pager", "--literal-pathspecs", "-c", "color.ui=false"])
        .args(args);
    finish(execute(cmd, Duration::from_secs(seconds))?)
}
fn valid_name(dir: &Path, name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.len() > 200
        || name.starts_with('-')
        || name.contains("@{")
        || run(dir, &["check-ref-format", &format!("refs/heads/{name}")]).is_err()
        || name == "HEAD"
    {
        return Err("Nome de branch inválido. Use letras, números, hífen e barra.".into());
    }
    Ok(())
}
fn head(dir: &Path) -> Result<String, String> {
    run(dir, &["symbolic-ref", "--short", "HEAD"])
        .map(|v| v.trim_end().to_owned())
        .map_err(|_| "Nenhuma branch aberta. Troque para uma branch antes de continuar.".into())
}

fn commit(
    base: &Path,
    repo: &str,
    branch: &str,
    paths: &[String],
    message: &str,
) -> Result<(), String> {
    let dir = checked(base, repo)?;
    let message = message.trim();
    if message.is_empty() || message.len() > 16384 || message.contains('\0') {
        return Err("Escreva a mensagem do commit.".into());
    }
    if paths.is_empty() || paths.len() > 2000 {
        return Err("Marque de 1 a 2.000 arquivos.".into());
    }
    for path in paths {
        relative(path)?;
    }
    if head(&dir)? != branch {
        return Err("A branch mudou. Atualize a página e confira antes do commit.".into());
    }
    let list: Vec<&str> = paths.iter().map(String::as_str).collect();
    // Arquivos novos entram no índice só com a intenção, desfeita se falhar.
    let fresh = run(
        &dir,
        &[
            &["ls-files", "--others", "--exclude-standard", "-z", "--"],
            &list[..],
        ]
        .concat(),
    )?;
    let fresh: Vec<&str> = fresh.split_terminator('\0').collect();
    if !fresh.is_empty() {
        act(
            &dir,
            &[&["add", "--intent-to-add", "--"], &fresh[..]].concat(),
            60,
        )?;
    }
    // --only grava os arquivos marcados e preserva o que já estava preparado.
    let result = act(
        &dir,
        &[&["commit", "--only", "-m", message, "--"], &list[..]].concat(),
        300,
    );
    if result.is_err() && !fresh.is_empty() {
        let _ = act(&dir, &[&["reset", "-q", "--"], &fresh[..]].concat(), 60);
    }
    result.map(|_| ())
}
fn push(base: &Path, repo: &str, branch: &str) -> Result<(), String> {
    let dir = checked(base, repo)?;
    valid_name(&dir, branch)?;
    let local = format!("refs/heads/{branch}");
    if !exists(&dir, &local) {
        return Err("Branch não encontrada. Atualize a página.".into());
    }
    let remote = remote(&dir).ok_or("Este repositório não tem um remoto configurado.")?;
    let refspec = format!("{local}:{local}");
    act(&dir, &["push", "--set-upstream", &remote, &refspec], 300).map(|_| ())
}
fn sync(base: &Path, repo: &str, pull: bool) -> Result<(), String> {
    let dir = checked(base, repo)?;
    let remote = remote(&dir).ok_or("Este repositório não tem um remoto configurado.")?;
    act(&dir, &["fetch", "--prune", &remote], 180)?;
    if !pull {
        return Ok(());
    }
    let branch = head(&dir)?;
    let full = format!("refs/remotes/{remote}/{branch}");
    if !exists(&dir, &full) {
        return Err("Esta branch ainda não existe no remoto. Não há o que puxar.".into());
    }
    act(&dir, &["merge", "--ff-only", &full], 180).map(|_| ())
}
fn switch(base: &Path, repo: &str, branch: &str) -> Result<(), String> {
    let dir = checked(base, repo)?;
    valid_name(&dir, branch)?;
    if exists(&dir, &format!("refs/heads/{branch}")) {
        return act(&dir, &["switch", branch], 120).map(|_| ());
    }
    let remote = remote(&dir).ok_or("Branch não encontrada. Atualize a página.")?;
    let from = format!("{remote}/{branch}");
    if !exists(&dir, &format!("refs/remotes/{from}")) {
        return Err("Branch não encontrada. Atualize a página.".into());
    }
    act(&dir, &["switch", "--track", "-c", branch, &from], 120).map(|_| ())
}
fn create(base: &Path, repo: &str, name: &str, from: &str) -> Result<(), String> {
    let dir = checked(base, repo)?;
    valid_name(&dir, name)?;
    if resolve(&dir, name).is_ok() {
        return Err("Já existe uma branch com esse nome.".into());
    }
    let start = reference(&dir, remote(&dir).as_deref(), from)
        .ok_or("Branch de origem não encontrada. Atualize a página.")?;
    act(&dir, &["switch", "--no-track", "-c", name, &start], 120).map(|_| ())
}
/// Cria a cópia dentro do projeto, para valer a mesma autorização de pasta.
fn copy(base: &Path, repo: &str, branch: &str) -> Result<String, String> {
    let dir = checked(base, repo)?;
    valid_name(&dir, branch)?;
    let full = resolve(&dir, branch)?;
    let name: String = branch
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || "-_.".contains(c) {
                c
            } else {
                '-'
            }
        })
        .collect();
    let name = name.trim_matches(['.', '-']);
    let place = dir.join(COPIES).join(name);
    if name.is_empty() || place.symlink_metadata().is_ok() {
        return Err("Já existe uma pasta para essa cópia. Confira .worktrees no projeto.".into());
    }
    if dir
        .join(COPIES)
        .symlink_metadata()
        .is_ok_and(|m| !m.is_dir())
    {
        return Err(INVALID.into());
    }
    // Exclusão local: não altera o .gitignore do time.
    let exclude = run(&dir, &["rev-parse", "--git-path", "info/exclude"])?;
    let exclude = dir.join(exclude.trim_end());
    let rules = std::fs::read_to_string(&exclude).unwrap_or_default();
    let rule = format!("/{COPIES}/");
    if !rules.lines().any(|line| line == rule) {
        let gap = if rules.is_empty() || rules.ends_with('\n') {
            ""
        } else {
            "\n"
        };
        if let Some(folder) = exclude.parent() {
            std::fs::create_dir_all(folder).map_err(|_| FAILED)?;
        }
        std::fs::write(&exclude, format!("{rules}{gap}{rule}\n")).map_err(|_| FAILED)?;
    }
    let path = place.to_str().ok_or(INVALID)?;
    if full.starts_with("refs/heads/") {
        act(&dir, &["worktree", "add", path, branch], 180)?;
    } else {
        let from = full.trim_start_matches("refs/remotes/");
        act(
            &dir,
            &["worktree", "add", "--track", "-b", branch, path, from],
            180,
        )?;
    }
    place
        .strip_prefix(base)
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|_| INVALID.into())
}
/// Remove só cópias criadas em .worktrees. O Git recusa se houver alterações.
fn discard(base: &Path, repo: &str, branch: &str) -> Result<(), String> {
    let dir = checked(base, repo)?;
    let list = branches(base, repo, None)?;
    let inside = list
        .branches
        .iter()
        .find(|b| b.name == branch)
        .and_then(|b| b.copy.as_ref())
        .map(|p| base.join(p))
        .filter(|p| p.starts_with(dir.join(COPIES)))
        .ok_or("Esta cópia não foi criada pelo BÓRAX.")?;
    let path = inside.to_str().ok_or(INVALID)?;
    act(&dir, &["worktree", "remove", path], 180).map(|_| ())
}

async fn read<T: Send + 'static>(
    store: State<'_, Store>,
    project: i64,
    work: impl FnOnce(PathBuf) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let base = store.project_path(project)?;
    tauri::async_runtime::spawn_blocking(move || work(base))
        .await
        .map_err(|_| FAILED)?
}
async fn write<T: Send + 'static>(
    window: tauri::WebviewWindow,
    store: State<'_, Store>,
    project: i64,
    work: impl FnOnce(PathBuf) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let result = read(store, project, move |base| {
        let _guard = WRITES.lock().unwrap_or_else(|e| e.into_inner());
        work(base)
    })
    .await;
    let _ = window.emit("files-change", project);
    result
}

#[tauri::command]
pub async fn git_branches(
    store: State<'_, Store>,
    project: i64,
    repo: String,
    base: Option<String>,
) -> Result<Branches, String> {
    read(store, project, move |root| {
        branches(&root, &repo, base.as_deref())
    })
    .await
}
#[tauri::command]
pub async fn git_log(
    store: State<'_, Store>,
    project: i64,
    repo: String,
    branch: Option<String>,
    by: String,
    search: String,
    skip: u32,
) -> Result<Vec<Commit>, String> {
    read(store, project, move |root| {
        log(&root, &repo, branch.as_deref(), &by, &search, skip)
    })
    .await
}
#[tauri::command]
pub async fn git_commit_detail(
    store: State<'_, Store>,
    project: i64,
    repo: String,
    id: String,
) -> Result<Detail, String> {
    let reviews = store.inner().clone();
    read(store, project, move |root| {
        let dir = checked(&root, &repo)?;
        let from = parent(&dir, &id)?;
        let raw = text(
            &dir,
            &["log", "-n", "1", "--format=%ct%x1f%an%x1f%B", &id, "--"],
        )?;
        let mut part = raw.splitn(3, SEP);
        let at = part.next().and_then(|v| v.parse().ok()).unwrap_or(0);
        let author = part.next().unwrap_or_default().to_owned();
        let message = part.next().unwrap_or_default().trim().to_owned();
        let files = touched(&dir, &from, &id)?;
        let paths: Vec<_> = files
            .iter()
            .map(|f| Path::new(&repo).join(&f.path))
            .collect();
        let conversations =
            crate::review::conversations(&*reviews.db()?, project, &paths, at).unwrap_or_default();
        Ok(Detail {
            message,
            author,
            at,
            files,
            conversations,
        })
    })
    .await
}
#[tauri::command]
pub async fn git_file(
    store: State<'_, Store>,
    project: i64,
    repo: String,
    path: String,
    commit: Option<String>,
) -> Result<FileDiff, String> {
    read(store, project, move |root| {
        file(&root, &repo, &path, commit.as_deref())
    })
    .await
}
#[tauri::command]
pub async fn git_commit(
    window: tauri::WebviewWindow,
    store: State<'_, Store>,
    project: i64,
    repo: String,
    branch: String,
    paths: Vec<String>,
    message: String,
) -> Result<(), String> {
    write(window, store, project, move |root| {
        commit(&root, &repo, &branch, &paths, &message)
    })
    .await
}
#[tauri::command]
pub async fn git_push(
    window: tauri::WebviewWindow,
    store: State<'_, Store>,
    project: i64,
    repo: String,
    branch: String,
) -> Result<(), String> {
    write(window, store, project, move |root| {
        push(&root, &repo, &branch)
    })
    .await
}
#[tauri::command]
pub async fn git_sync(
    window: tauri::WebviewWindow,
    store: State<'_, Store>,
    project: i64,
    repo: String,
    pull: bool,
) -> Result<(), String> {
    write(window, store, project, move |root| sync(&root, &repo, pull)).await
}
#[tauri::command]
pub async fn git_switch(
    window: tauri::WebviewWindow,
    store: State<'_, Store>,
    project: i64,
    repo: String,
    branch: String,
) -> Result<(), String> {
    write(window, store, project, move |root| {
        switch(&root, &repo, &branch)
    })
    .await
}
#[tauri::command]
pub async fn git_create(
    window: tauri::WebviewWindow,
    store: State<'_, Store>,
    project: i64,
    repo: String,
    name: String,
    from: String,
) -> Result<(), String> {
    write(window, store, project, move |root| {
        create(&root, &repo, &name, &from)
    })
    .await
}
#[tauri::command]
pub async fn git_copy(
    window: tauri::WebviewWindow,
    store: State<'_, Store>,
    project: i64,
    repo: String,
    branch: String,
) -> Result<String, String> {
    write(window, store, project, move |root| {
        copy(&root, &repo, &branch)
    })
    .await
}
#[tauri::command]
pub async fn git_copy_remove(
    window: tauri::WebviewWindow,
    store: State<'_, Store>,
    project: i64,
    repo: String,
    branch: String,
) -> Result<(), String> {
    write(window, store, project, move |root| {
        discard(&root, &repo, &branch)
    })
    .await
}

/// Vínculos manuais entre branch e tarefa e a branch de comparação escolhida.
#[derive(serde::Deserialize, Serialize, Default, Debug)]
#[serde(default)]
pub struct Links {
    /// Repositório → branch → tarefa.
    tasks: HashMap<String, HashMap<String, i64>>,
    /// Repositório → branch de comparação.
    bases: HashMap<String, String>,
}
fn links_key(store: &Store, project: i64) -> Result<String, String> {
    Ok(format!("git:{}", store.project_path(project)?.display()))
}
fn links(store: &Store, project: i64) -> Result<Links, String> {
    Ok(store
        .read_value(&links_key(store, project)?)?
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default())
}
fn update(store: &Store, project: i64, change: impl FnOnce(&mut Links)) -> Result<(), String> {
    let _guard = WRITES.lock().unwrap_or_else(|e| e.into_inner());
    let mut data = links(store, project)?;
    change(&mut data);
    let raw = serde_json::to_string(&data).map_err(|_| FAILED)?;
    store.write_value(&links_key(store, project)?, &raw)
}
#[tauri::command]
pub async fn git_links(store: State<'_, Store>, project: i64) -> Result<Links, String> {
    links(&store, project)
}
#[tauri::command]
pub async fn git_link(
    store: State<'_, Store>,
    project: i64,
    repo: String,
    branch: String,
    task: Option<i64>,
) -> Result<(), String> {
    if repo.len() > 1024 || branch.is_empty() || branch.len() > 1024 {
        return Err(INVALID.into());
    }
    update(&store, project, |data| {
        let list = data.tasks.entry(repo).or_default();
        match task {
            Some(id) => list.insert(branch, id),
            None => list.remove(&branch),
        };
    })
}
#[tauri::command]
pub async fn git_base(
    store: State<'_, Store>,
    project: i64,
    repo: String,
    branch: String,
) -> Result<(), String> {
    if repo.len() > 1024 || branch.is_empty() || branch.len() > 1024 {
        return Err(INVALID.into());
    }
    update(&store, project, |data| {
        data.bases.insert(repo, branch);
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Fixture {
        _temp: tempfile::TempDir,
        base: PathBuf,
        dir: PathBuf,
    }
    impl Fixture {
        /// Repositório com remoto local, sem rede nem configuração da pessoa.
        fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let root = temp.path().canonicalize().unwrap();
            let base = root.join("projeto");
            let dir = base.join("api");
            std::fs::create_dir_all(&dir).unwrap();
            let f = Self {
                _temp: temp,
                base,
                dir,
            };
            f.git(&["init", "-q", "--bare", "-b", "main", "../../origem.git"]);
            f.git(&["init", "-q", "-b", "main"]);
            for (k, v) in [
                ("user.name", "Teste"),
                ("user.email", "teste@example.invalid"),
                ("commit.gpgsign", "false"),
            ] {
                f.git(&["config", k, v]);
            }
            f.write("a.txt", "um\ndois\ntrês\n");
            f.git(&["add", "."]);
            f.git(&["commit", "-qm", "Inicial"]);
            f.git(&["remote", "add", "origin", "../../origem.git"]);
            f.git(&["push", "-q", "-u", "origin", "main"]);
            f
        }
        fn git(&self, args: &[&str]) -> String {
            let out = Command::new("/usr/bin/git")
                .current_dir(&self.dir)
                .args(args)
                .output()
                .unwrap();
            assert!(out.status.success(), "{args:?} {out:?}");
            String::from_utf8(out.stdout).unwrap()
        }
        fn write(&self, name: &str, text: &str) {
            std::fs::write(self.dir.join(name), text).unwrap();
        }
        fn branch(&self, name: &str) -> Branch {
            branches(&self.base, "api", None)
                .unwrap()
                .branches
                .into_iter()
                .find(|b| b.name == name)
                .unwrap()
        }
    }

    #[test]
    fn follows_a_task_branch_from_creation_to_main() {
        let f = Fixture::new();
        create(&f.base, "api", "feature/ME-142-login", "main").unwrap();
        assert!(create(&f.base, "api", "feature/ME-142-login", "main").is_err());
        assert!(create(&f.base, "api", "--force", "main").is_err());
        f.write("a.txt", "um\nDOIS\ntrês\nquatro\n");
        f.write("novo.txt", "novo\n");
        f.write("fora.txt", "fica\n");
        let diff = file(&f.base, "api", "a.txt", None).unwrap();
        assert_eq!(diff.edits, [[1, 2, 1, 2], [3, 3, 3, 4]]);
        assert_eq!(
            file(&f.base, "api", "novo.txt", None).unwrap().edits,
            [[0, 0, 0, 1]]
        );
        let paths = ["a.txt".to_owned(), "novo.txt".to_owned()];
        assert!(commit(&f.base, "api", "main", &paths, "x").is_err());
        commit(
            &f.base,
            "api",
            "feature/ME-142-login",
            &paths,
            "ME-142 Ajusta login",
        )
        .unwrap();
        assert_eq!(f.git(&["status", "--porcelain"]), "?? fora.txt\n");
        let b = f.branch("feature/ME-142-login");
        assert_eq!((b.ahead, b.behind), (Some(1), Some(0)));
        assert!(b.remote.is_none() && b.within.is_empty());
        assert_eq!(b.subjects, ["ME-142 Ajusta login"]);

        push(&f.base, "api", "feature/ME-142-login").unwrap();
        let b = f.branch("feature/ME-142-login");
        assert_eq!(b.remote.as_deref(), Some("origin/feature/ME-142-login"));
        assert_eq!(b.unpushed, 0);

        // Voltar para a principal, juntar e publicar: a branch passa a constar nela.
        switch(&f.base, "api", "main").unwrap();
        f.git(&[
            "merge",
            "-q",
            "--no-ff",
            "--no-edit",
            "feature/ME-142-login",
        ]);
        assert!(f.branch("feature/ME-142-login").within.is_empty());
        push(&f.base, "api", "main").unwrap();
        assert_eq!(f.branch("feature/ME-142-login").within, ["main"]);

        let found = log(&f.base, "api", None, "message", "me-142", 0).unwrap();
        assert!(found.iter().any(|c| c.subject == "ME-142 Ajusta login"));
        assert_eq!(
            log(&f.base, "api", None, "file", "NOVO", 0).unwrap().len(),
            1
        );
        assert!(log(&f.base, "api", None, "author", "ninguém", 0)
            .unwrap()
            .is_empty());
        let id = &found.iter().find(|c| !c.merge).unwrap().id;
        let files = touched(&f.dir, &parent(&f.dir, id).unwrap(), id).unwrap();
        assert_eq!(files.len(), 2);
        assert_eq!((files[0].added, files[0].removed), (Some(2), Some(1)));
        assert!(file(&f.base, "api", "a.txt", Some(id))
            .unwrap()
            .after
            .contains("DOIS"));
        // O commit inicial compara com a árvore vazia.
        let first = f.git(&["rev-list", "--max-parents=0", "HEAD"]);
        assert_eq!(
            touched(&f.dir, &parent(&f.dir, first.trim()).unwrap(), first.trim())
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn a_refused_commit_keeps_the_index_and_runs_project_hooks() {
        use std::os::unix::fs::PermissionsExt;
        let f = Fixture::new();
        let hook = f.dir.join(".git/hooks/pre-commit");
        std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
        std::fs::write(&hook, "#!/bin/sh\necho 'lint falhou' >&2\nexit 1\n").unwrap();
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
        f.write("novo.txt", "x\n");
        let error = commit(&f.base, "api", "main", &["novo.txt".into()], "Teste").unwrap_err();
        assert!(error.contains("lint falhou"));
        assert_eq!(f.git(&["status", "--porcelain"]), "?? novo.txt\n");
        for path in ["../x", ".git/config", "/etc/hosts", ""] {
            assert!(commit(&f.base, "api", "main", &[path.into()], "x").is_err());
            assert!(file(&f.base, "api", path, None).is_err());
        }
    }

    #[test]
    fn never_overwrites_local_work_or_the_remote() {
        let f = Fixture::new();
        create(&f.base, "api", "outra", "main").unwrap();
        f.write("a.txt", "outra\n");
        commit(&f.base, "api", "outra", &["a.txt".into()], "Outra").unwrap();
        switch(&f.base, "api", "main").unwrap();
        f.write("a.txt", "não salvo\n");
        assert!(switch(&f.base, "api", "outra")
            .unwrap_err()
            .contains("não salvas"));
        assert_eq!(
            std::fs::read_to_string(f.dir.join("a.txt")).unwrap(),
            "não salvo\n"
        );

        // Outra pessoa publica antes: o envio é recusado e Puxar não junta à força.
        f.git(&["clone", "-q", "../../origem.git", "../../colega"]);
        let mate = f.base.parent().unwrap().join("colega");
        let run = |args: &[&str]| {
            assert!(Command::new("/usr/bin/git")
                .current_dir(&mate)
                .args([
                    "-c",
                    "user.name=B",
                    "-c",
                    "user.email=b@example.invalid",
                    "-c",
                    "commit.gpgsign=false"
                ])
                .args(args)
                .output()
                .unwrap()
                .status
                .success())
        };
        run(&["commit", "-q", "--allow-empty", "-m", "Colega"]);
        run(&["push", "-q"]);
        commit(&f.base, "api", "main", &["a.txt".into()], "Meu").unwrap();
        assert!(push(&f.base, "api", "main").unwrap_err().contains("Puxar"));
        assert!(sync(&f.base, "api", true).unwrap_err().contains("Terminal"));
        let b = f.branch("main");
        assert_eq!((b.unpushed, b.incoming), (1, 1));
    }

    #[test]
    fn isolated_copy_lives_inside_the_project() {
        let f = Fixture::new();
        create(&f.base, "api", "feature/x", "main").unwrap();
        switch(&f.base, "api", "main").unwrap();
        let place = copy(&f.base, "api", "feature/x").unwrap();
        assert_eq!(place, "api/.worktrees/feature-x");
        assert_eq!(f.git(&["status", "--porcelain"]), "");
        assert_eq!(f.branch("feature/x").copy.as_deref(), Some(place.as_str()));
        // As mesmas ações valem dentro da cópia.
        std::fs::write(f.base.join(&place).join("b.txt"), "b\n").unwrap();
        assert!(discard(&f.base, "api", "feature/x")
            .unwrap_err()
            .contains("não salvas"));
        commit(&f.base, &place, "feature/x", &["b.txt".into()], "Na cópia").unwrap();
        discard(&f.base, "api", "feature/x").unwrap();
        assert_eq!(f.branch("feature/x").ahead, Some(1));
        assert!(discard(&f.base, "api", "main").is_err());
    }

    #[test]
    fn web_address_never_carries_credentials() {
        for (address, expected) in [
            (
                "git@github.com:time/app.git",
                Some("https://github.com/time/app"),
            ),
            (
                "https://ana:segredo@gitlab.example.org/g/app.git",
                Some("https://gitlab.example.org/g/app"),
            ),
            (
                "ssh://git@host.example.org:2222/g/app",
                Some("https://host.example.org/g/app"),
            ),
            ("../origem.git", None),
            ("/tmp/origem.git", None),
        ] {
            assert_eq!(web(address).as_deref(), expected, "{address}");
        }
        assert_eq!(
            hunks("@@ -0,0 +1,2 @@\n+a\n@@ -5 +7,0 @@ x"),
            [[0, 0, 0, 2], [4, 5, 7, 7]]
        );
    }

    #[test]
    fn links_survive_by_project_path() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("t.sqlite")).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        update(&store, project, |d| {
            d.tasks.entry("".into()).or_default().insert("x".into(), 7);
        })
        .unwrap();
        assert_eq!(links(&store, project).unwrap().tasks[""]["x"], 7);
    }

    #[test]
    #[ignore = "lê o repositório indicado em BORAX_GIT_REPO"]
    fn local_repository_real() {
        let path = std::env::var("BORAX_GIT_REPO").expect("BORAX_GIT_REPO");
        let base = PathBuf::from(path).canonicalize().unwrap();
        let start = std::time::Instant::now();
        let data = branches(&base, "", None).unwrap();
        println!(
            "{} branches em {:?}, atual {:?}, base {:?}",
            data.branches.len(),
            start.elapsed(),
            data.current,
            data.base
        );
        for b in data.branches.iter().take(8) {
            println!("{} +{:?} em {:?}", b.name, b.ahead, b.within);
        }
        assert!(!log(&base, "", None, "message", "", 0).unwrap().is_empty());
    }
}
