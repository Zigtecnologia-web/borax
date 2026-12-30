use super::{files, Path, PathBuf, Read, State, Store, CHANGED};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashSet, VecDeque};

const INVALID: &str = "Configuração de ambiente inválida. Atualize as aplicações.";
const MAX_APPS: usize = 128;

#[derive(Serialize, Deserialize, Default)]
struct Settings {
    links: Vec<PathBuf>,
    choices: Vec<Choice>,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Choice {
    pub directory: PathBuf,
    pub name: String,
    pub port: Option<u16>,
    pub selected: bool,
    pub target: bool,
}
#[derive(Serialize)]
struct Application {
    directory: PathBuf,
    label: String,
    manager: String,
    framework: String,
    scripts: Vec<String>,
    suggested: Option<String>,
}
#[derive(Serialize, Default)]
pub struct Catalog {
    applications: Vec<Application>,
    links: Vec<PathBuf>,
    choices: Vec<Choice>,
    warnings: Vec<String>,
}
fn settings(store: &Store, project: i64) -> Result<Settings, String> {
    store
        .read_value(&format!("environment.{project}"))?
        .map(|s| serde_json::from_str(&s).map_err(|_| INVALID.to_owned()))
        .unwrap_or_else(|| Ok(Settings::default()))
}
fn write(store: &Store, project: i64, config: &Settings) -> Result<(), String> {
    store.project_path(project)?;
    store.write_value(
        &format!("environment.{project}"),
        &serde_json::to_string(config).map_err(|_| INVALID)?,
    )
}
pub(super) fn bases(store: &Store, project: i64) -> Result<Vec<PathBuf>, String> {
    let mut paths = vec![store.project_path(project)?];
    paths.extend(settings(store, project)?.links);
    Ok(paths)
}
fn ignored(name: &str) -> bool {
    name.starts_with('.')
        || matches!(
            name,
            "node_modules"
                | "dist"
                | "build"
                | "coverage"
                | "target"
                | "vendor"
                | "out"
                | "Pods"
                | "__pycache__"
        )
}
fn authorize(bases: &[PathBuf], path: &Path) -> Result<PathBuf, String> {
    let base = bases
        .iter()
        .filter(|b| path.starts_with(b))
        .max_by_key(|b| b.as_os_str().len())
        .ok_or(INVALID)?;
    let relative = path.strip_prefix(base).map_err(|_| INVALID)?;
    if relative.iter().any(|n| ignored(&n.to_string_lossy())) {
        return Err(INVALID.into());
    }
    let root = files::directory(base, relative.to_str().ok_or(INVALID)?)?;
    if root != path {
        return Err(INVALID.into());
    }
    Ok(root)
}
fn manifest(path: &Path) -> Option<Value> {
    let dir = files::root(path.into()).ok()?;
    let meta = dir.symlink_metadata("package.json").ok()?;
    if !meta.is_file() || meta.len() > 1024 * 1024 {
        return None;
    }
    serde_json::from_reader(dir.open("package.json").ok()?.take(1024 * 1024)).ok()
}
pub(super) fn valid_name(name: &str) -> bool {
    name.len() <= 128
        && name.starts_with(|c: char| c.is_ascii_alphanumeric())
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._:-/".contains(&c))
        && !name.contains("..")
}
fn manager(path: &Path, json: Option<&Value>, inherited: &str) -> String {
    if let Some(name) = json
        .and_then(|j| j["packageManager"].as_str())
        .and_then(|v| v.split('@').next())
        .filter(|m| matches!(*m, "npm" | "pnpm" | "yarn" | "bun"))
    {
        return name.into();
    }
    for (file, tool) in [
        ("pnpm-lock.yaml", "pnpm"),
        ("yarn.lock", "yarn"),
        ("bun.lock", "bun"),
        ("bun.lockb", "bun"),
        ("package-lock.json", "npm"),
    ] {
        if path
            .join(file)
            .symlink_metadata()
            .is_ok_and(|m| m.is_file())
        {
            return tool.into();
        }
    }
    inherited.into()
}
fn application(path: &Path, base: &Path, json: &Value, manager: String) -> Option<Application> {
    let entries = json["scripts"].as_object()?;
    let mut scripts: Vec<_> = entries
        .iter()
        .filter(|(k, v)| valid_name(k) && v.as_str().is_some_and(|s| !s.trim().is_empty()))
        .map(|(k, _)| k.clone())
        .collect();
    if scripts.is_empty() {
        return None;
    }
    let rank = |key: &str| match key {
        "dev" => 0,
        "start:dev" => 1,
        "serve" => 2,
        "start" => 3,
        "preview" => 4,
        _ if key.starts_with("dev:") || key.starts_with("serve:") => 5,
        _ => 6,
    };
    scripts.sort_by_key(|s| rank(s));
    let suggested = scripts.first().filter(|s| rank(s) < 6).cloned();
    let framework = [
        ("@nestjs/core", "NestJS"),
        ("next", "Next.js"),
        ("nuxt", "Nuxt"),
        ("astro", "Astro"),
        ("@angular/core", "Angular"),
        ("@sveltejs/kit", "SvelteKit"),
        ("vite", "Vite"),
        ("express", "Express"),
        ("fastify", "Fastify"),
        ("react", "React"),
        ("vue", "Vue"),
    ]
    .into_iter()
    .find(|(k, _)| {
        json["dependencies"].get(k).is_some() || json["devDependencies"].get(k).is_some()
    })
    .map(|(_, v)| v)
    .unwrap_or("JavaScript");
    let label = path
        .strip_prefix(base.parent().unwrap_or(base))
        .ok()?
        .to_str()?
        .to_string();
    Some(Application {
        directory: path.into(),
        label,
        manager,
        framework: framework.into(),
        scripts,
        suggested,
    })
}
fn discover(store: &Store, project: i64) -> Result<Catalog, String> {
    let config = settings(store, project)?;
    let mut result = Catalog {
        links: config.links.clone(),
        choices: config.choices,
        ..Default::default()
    };
    let mut queue = VecDeque::new();
    for root in std::iter::once(store.project_path(project)?).chain(config.links) {
        queue.push_back((root.clone(), root, 0, "npm".to_owned()));
    }
    let mut visited = HashSet::new();
    let mut budget = 30000usize;
    let mut truncated = false;
    while let Some((path, base, depth, parent)) = queue.pop_front() {
        if !visited.insert(path.clone()) {
            continue;
        }
        if visited.len() > 4000 || result.applications.len() >= MAX_APPS {
            truncated = true;
            break;
        }
        let Ok(dir) = files::root(path.clone()) else {
            if depth == 0 {
                result
                    .warnings
                    .push(format!("Pasta indisponível: {}", path.display()))
            }
            continue;
        };
        let json = manifest(&path);
        let tool = manager(&path, json.as_ref(), &parent);
        if let Some(app) = json
            .as_ref()
            .and_then(|j| application(&path, &base, j, tool.clone()))
        {
            result.applications.push(app)
        }
        let Ok(entries) = dir.entries() else { continue };
        let mut dirs = vec![];
        for entry in entries.flatten() {
            if budget == 0 {
                truncated = true;
                break;
            }
            budget -= 1;
            let name = entry.file_name();
            if !ignored(&name.to_string_lossy()) && entry.file_type().is_ok_and(|t| t.is_dir()) {
                if depth == 10 {
                    truncated = true;
                    continue;
                }
                dirs.push(path.join(name));
            }
        }
        dirs.sort();
        queue.extend(
            dirs.into_iter()
                .map(|d| (d, base.clone(), depth + 1, tool.clone())),
        );
    }
    if truncated {
        result
            .warnings
            .push("Busca parcial. Adicione diretamente a pasta de uma aplicação ausente.".into())
    }
    Ok(result)
}
#[derive(PartialEq)]
pub(super) struct Launch {
    pub root: PathBuf,
    pub manager: String,
    pub script: String,
    pub port: Option<u16>,
}
pub(super) fn resolve(
    store: &Store,
    project: i64,
    directory: &Path,
    name: &str,
    port: Option<u16>,
) -> Result<Launch, String> {
    if !valid_name(name) || port.is_some_and(|p| p < 1024) || directory.as_os_str().len() > 4096 {
        return Err(INVALID.into());
    }
    let paths = bases(store, project)?;
    let root = authorize(&paths, directory)?;
    let base = paths
        .iter()
        .filter(|p| root.starts_with(p))
        .max_by_key(|p| p.as_os_str().len())
        .ok_or(INVALID)?;
    let mut tool = "npm".to_owned();
    let mut parent = base.clone();
    for component in root.strip_prefix(base).map_err(|_| INVALID)? {
        tool = manager(&parent, manifest(&parent).as_ref(), &tool);
        parent.push(component);
    }
    let json = manifest(&root).ok_or(CHANGED)?;
    let script = json["scripts"][name]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or(CHANGED)?
        .to_owned();
    Ok(Launch {
        manager: manager(&root, Some(&json), &tool),
        root,
        script,
        port,
    })
}
#[tauri::command]
pub async fn dev_catalog(store: State<'_, Store>, project: i64) -> Result<Catalog, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || discover(&store, project))
        .await
        .map_err(|_| INVALID)?
}
fn save(store: &Store, project: i64, choices: Vec<Choice>) -> Result<(), String> {
    if choices.len() > MAX_APPS
        || choices.iter().filter(|c| c.target).count()
            != usize::from(choices.iter().any(|c| c.selected))
    {
        return Err(INVALID.into());
    }
    let mut seen = HashSet::new();
    for c in &choices {
        if (c.target && !c.selected) || !seen.insert(&c.directory) {
            return Err(INVALID.into());
        }
        resolve(store, project, &c.directory, &c.name, c.port)?;
    }
    let mut config = settings(store, project)?;
    config.choices = choices;
    write(store, project, &config)
}
#[tauri::command]
pub async fn dev_save(
    store: State<'_, Store>,
    project: i64,
    choices: Vec<Choice>,
) -> Result<(), String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || save(&store, project, choices))
        .await
        .map_err(|_| INVALID)?
}
fn link(store: &Store, project: i64, path: PathBuf, remove: bool) -> Result<(), String> {
    let mut config = settings(store, project)?;
    if remove {
        if !config.links.contains(&path) {
            return Err(INVALID.into());
        }
        config.links.retain(|p| p != &path);
        config.choices.retain(|c| !c.directory.starts_with(&path));
        if !config.choices.iter().any(|c| c.target) {
            if let Some(choice) = config.choices.iter_mut().find(|c| c.selected) {
                choice.target = true;
            }
        }
    } else {
        let path = path.canonicalize().map_err(|_| INVALID)?;
        if path.parent().is_none()
            || !path.is_dir()
            || path.to_str().is_none()
            || config.links.len() >= 32
        {
            return Err(INVALID.into());
        }
        if path == store.project_path(project)? || config.links.contains(&path) {
            return Err("Pasta já vinculada.".into());
        }
        config.links.push(path)
    }
    write(store, project, &config)
}
#[tauri::command]
pub async fn dev_link(
    store: State<'_, Store>,
    servers: State<'_, super::Servers>,
    project: i64,
    remove: Option<PathBuf>,
) -> Result<(), String> {
    let base = store.project_path(project)?;
    if let Some(path) = remove {
        if servers
            .0
            .lock()
            .map_err(|_| INVALID)?
            .values_mut()
            .any(|j| j.project == project && j.root.starts_with(&path) && j.running())
        {
            return Err("Pare os servidores dessa pasta antes de desvincular.".into());
        }
        return link(&store, project, path, true);
    }
    let Some(folder) = rfd::AsyncFileDialog::new()
        .set_title(crate::i18n::pick(
            "Vincular pasta de aplicações",
            "Link application folder",
        ))
        .set_directory(base.parent().unwrap_or(&base))
        .pick_folder()
        .await
    else {
        return Ok(());
    };
    link(&store, project, folder.path().into(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn package(path: &Path, data: &str) {
        std::fs::create_dir_all(path).unwrap();
        std::fs::write(path.join("package.json"), data).unwrap();
    }
    #[cfg(unix)]
    #[test]
    fn discovery_respects_links_and_remembers_the_environment() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join("db");
        let store = Store::open(&db).unwrap();
        let project = store.register(temp.path(), Some("workspace")).unwrap();
        let root = store.project_path(project).unwrap();
        let nested = root.join("one/two/any-name");
        let sibling = store
            .project_path(store.register(temp.path(), Some("other")).unwrap())
            .unwrap();
        let api = r#"{"scripts":{"start:dev":"nest start --watch","lint":"eslint .","--help":"x"},"dependencies":{"@nestjs/core":"1"}}"#;
        package(&nested, api);
        std::fs::write(root.join("pnpm-lock.yaml"), "").unwrap();
        package(
            &sibling,
            r#"{"scripts":{"custom:site":"vite"},"packageManager":"yarn@4.0.0","devDependencies":{"vite":"7"}}"#,
        );
        for ignored in [
            "dist",
            "node_modules",
            ".git",
            "build",
            "target",
            "coverage",
        ] {
            package(&root.join(ignored).join("a"), api)
        }
        std::os::unix::fs::symlink(&sibling, root.join("alias")).unwrap();
        let c = discover(&store, project).unwrap();
        assert_eq!(c.applications.len(), 1);
        let app = &c.applications[0];
        assert_eq!(app.manager, "pnpm");
        assert_eq!(app.framework, "NestJS");
        assert_eq!(app.scripts, ["start:dev", "lint"]);
        assert_eq!(app.suggested.as_deref(), Some("start:dev"));
        assert!(resolve(&store, project, &root.join("alias"), "custom:site", None).is_err());
        assert!(resolve(&store, project, &sibling, "custom:site", None).is_err());
        assert!(resolve(&store, project, &root.join("../other"), "custom:site", None).is_err());
        assert!(resolve(&store, project, &nested, "--help", None).is_err());
        assert!(resolve(&store, project, &nested, "start:dev", Some(80)).is_err());
        link(&store, project, sibling.clone(), false).unwrap();
        let c = discover(&store, project).unwrap();
        assert_eq!(c.applications.len(), 2);
        assert!(c
            .applications
            .iter()
            .any(|a| a.manager == "yarn" && a.suggested.is_none()));
        let first = Choice {
            directory: nested,
            name: "start:dev".into(),
            selected: true,
            target: false,
            port: Some(3333),
        };
        let second = Choice {
            directory: sibling.clone(),
            name: "custom:site".into(),
            selected: true,
            target: true,
            port: None,
        };
        assert!(save(&store, project, vec![first.clone()]).is_err());
        assert!(save(&store, project, vec![second.clone(), second.clone()]).is_err());
        save(&store, project, vec![first, second]).unwrap();
        drop(store);
        let store = Store::open(&db).unwrap();
        let c = discover(&store, project).unwrap();
        assert_eq!(c.choices[0].port, Some(3333));
        assert!(c.choices[1].target);
        assert_eq!(c.choices[1].directory, sibling);
        let renamed = sibling.with_file_name("moved");
        std::fs::rename(&sibling, &renamed).unwrap();
        let missing = discover(&store, project).unwrap();
        assert_eq!(missing.warnings.len(), 1);
        assert_eq!(missing.choices.len(), 2);
        assert!(resolve(&store, project, &sibling, "custom:site", None).is_err());
        std::fs::rename(renamed, &sibling).unwrap();
        link(&store, project, sibling.clone(), true).unwrap();
        assert!(sibling.join("package.json").is_file());
        assert!(resolve(&store, project, &sibling, "custom:site", None).is_err());
        store.forget(project).unwrap();
        assert!(store
            .read_value(&format!("environment.{project}"))
            .unwrap()
            .is_none());
    }
    #[test]
    fn two_real_node_scripts_with_same_name_in_distinct_repositories() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Store::open(&tmp.path().join("db")).unwrap();
        let project = store.register(tmp.path(), Some("main")).unwrap();
        let root = store.project_path(project).unwrap();
        let nested = root.join("apps/one");
        let other = root.parent().unwrap().join("second");
        let jobs = super::super::Servers::default();
        for path in [&nested, &other] {
            package(path, r#"{"scripts":{"custom:dev":"node fixture.cjs"}}"#);
            std::fs::write(
                path.join("fixture.cjs"),
                "require('http').createServer().listen(+process.env.PORT,'127.0.0.1')",
            )
            .unwrap();
        }
        link(&store, project, other.clone(), false).unwrap();
        // Stay outside the ephemeral range used by concurrent test clients.
        let reserved = (18100..18200)
            .find_map(|port| std::net::TcpListener::bind(("127.0.0.1", port)).ok())
            .unwrap();
        let port = reserved.local_addr().unwrap().port();
        let mut pids = vec![];
        for path in [&nested, &other] {
            let launch = resolve(&store, project, path, "custom:dev", Some(port)).unwrap();
            pids.push(
                jobs.launch(launch, project, "custom:dev".into(), None)
                    .unwrap(),
            );
        }
        let roots = bases(&store, project)
            .unwrap()
            .into_iter()
            .map(|path| (project, path))
            .collect::<Vec<_>>();
        let mut rows = vec![];
        for _ in 0..60 {
            rows = jobs.collect(&roots, Some(project)).unwrap().listeners;
            if rows.len() == 2 {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert_eq!(rows.len(), 2);
        assert_ne!(rows[0].port, rows[1].port);
        for pid in pids {
            assert!(rows.iter().any(|l| l.owner == Some(pid) && l.port != port))
        }
        jobs.stop_all();
    }
}
