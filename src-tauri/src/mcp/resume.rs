//! Reconexão por projeto (ADR 086).
//!
//! Cada conexão confirmada guarda, por projeto, o cadastro resolvido que a
//! pessoa aprovou. Ao abrir o projeto de novo, o BÓRAX reconecta sem outra
//! pergunta apenas se o cadastro continuar idêntico e habilitado. Qualquer
//! mudança de comando, argumentos, URL, campos ou pasta volta a exigir a
//! confirmação nativa. Nenhum segredo é gravado: o cadastro guarda só a
//! referência ao Chaves.
use super::{access, resolve, start, Config, Manager, Status};
use crate::storage::Store;
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tauri::{Emitter, State};

const KEY: &str = "mcp_resume";
type Memory = HashMap<i64, HashMap<i64, serde_json::Value>>;
/// Serializa leitura e gravação do mapa entre comandos concorrentes.
static LOCK: Mutex<()> = Mutex::new(());

fn load(store: &Store) -> Memory {
    store
        .read_value(KEY)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}
fn change(store: &Store, edit: impl FnOnce(&mut Memory)) {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut memory = load(store);
    edit(&mut memory);
    memory.retain(|_, servers| !servers.is_empty());
    if let Ok(raw) = serde_json::to_string(&memory) {
        let _ = store.write_value(KEY, &raw);
    }
}
/// Campos que definem o destino aprovado. Nome, descrição e início
/// automático não mudam o processo nem as credenciais (ADR 021).
fn fingerprint(config: &Config) -> Option<serde_json::Value> {
    let mut c = config.clone();
    c.name = String::new();
    c.description = String::new();
    c.auto = false;
    serde_json::to_value(c).ok()
}
pub(super) fn remember(store: &Store, project: i64, id: i64, config: &Config) {
    if let Some(value) = fingerprint(config) {
        change(store, |m| {
            m.entry(project).or_default().insert(id, value);
        });
    }
}
pub(super) fn forget(store: &Store, project: i64, id: i64) {
    change(store, |m| {
        if let Some(servers) = m.get_mut(&project) {
            servers.remove(&id);
        }
    });
}
pub fn forget_project(store: &Store, project: i64) {
    change(store, |m| {
        m.remove(&project);
    });
}
/// Cadastro atual, se ainda for o mesmo aprovado e estiver habilitado.
fn approved(store: &Store, project: i64, id: i64, saved: &serde_json::Value) -> Option<Config> {
    let current = resolve(store, id, Some(project)).ok()?;
    (fingerprint(&current).as_ref() == Some(saved)).then_some(current)
}

/// Reconecta em segundo plano os servidores já aprovados neste projeto. Um
/// servidor ligado a outro projeto passa para este, pois há uma conexão ativa
/// por cadastro (ADR 021).
#[tauri::command]
pub async fn mcp_resume(
    app: tauri::WebviewWindow,
    store: State<'_, Store>,
    manager: State<'_, Manager>,
    project: i64,
) -> Result<(), String> {
    store.project_path(project)?;
    let saved = load(&store).remove(&project).unwrap_or_default();
    for (id, value) in saved {
        let Some(config) = approved(&store, project, id, &value) else {
            forget(&store, project, id);
            continue;
        };
        if !access::link(&store, project, id).is_ok_and(|l| l.enabled) {
            continue;
        }
        let Ok(path) = config.validate() else {
            continue;
        };
        if switch(&app, &store, &manager, id, project, config, path)
            .await
            .is_err()
        {
            let _ = app.emit("mcp-change", id);
        }
    }
    Ok(())
}
async fn switch(
    app: &tauri::WebviewWindow,
    store: &Store,
    manager: &Manager,
    id: i64,
    project: i64,
    config: Config,
    path: std::path::PathBuf,
) -> Result<(), String> {
    let live = {
        let mut entries = manager.0.lock().unwrap();
        let entry = entries.entry(id).or_default();
        let (status, same) = {
            let s = entry.live.lock().unwrap();
            (s.status.clone(), s.project == Some(project))
        };
        match status {
            Status::Connecting | Status::Connected if same => return Ok(()),
            Status::Connecting | Status::Connected => entry.stop(),
            _ => {}
        }
        entry.live.clone()
    };
    let _ = app.emit("mcp-change", id);
    tokio::time::timeout(Duration::from_secs(10), async {
        while live.lock().unwrap().status == Status::Stopping {
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    })
    .await
    .map_err(|_| "Tempo limite ao encerrar o servidor.")?;
    let mut entries = manager.0.lock().unwrap();
    if resolve(store, id, Some(project))? != config {
        return Err("Cadastro alterado.".into());
    }
    let entry = entries.entry(id).or_default();
    start(
        app.clone(),
        entry,
        id,
        Some(project),
        config,
        path,
        false,
        None,
    )?;
    drop(entries);
    let _ = app.emit("mcp-change", id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{config, tests::fixture};
    use super::*;
    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("test.sqlite")).unwrap();
        (dir, store)
    }
    #[test]
    fn remembers_per_project_and_forgets_on_request() {
        let (_dir, store) = store();
        let config = fixture("normal");
        remember(&store, 1, 7, &config);
        remember(&store, 2, 7, &config);
        remember(&store, 1, 8, &config);
        let memory = load(&store);
        assert_eq!(memory[&1].len(), 2);
        assert_eq!(memory[&2][&7], fingerprint(&config).unwrap());
        forget(&store, 1, 7);
        assert!(!load(&store)[&1].contains_key(&7));
        forget(&store, 1, 8);
        assert!(!load(&store).contains_key(&1), "projeto vazio sai do mapa");
        forget_project(&store, 2);
        assert!(load(&store).is_empty());
    }
    #[test]
    fn unreadable_memory_starts_empty() {
        let (_dir, store) = store();
        store.write_value(KEY, "{inválido").unwrap();
        assert!(load(&store).is_empty());
        remember(&store, 3, 4, &fixture("normal"));
        assert_eq!(load(&store)[&3].len(), 1);
    }
    #[test]
    fn approval_survives_rename_but_not_a_new_target_or_disabling() {
        let (dir, store) = store();
        let a = store.register(dir.path(), Some("a")).unwrap();
        let b = store.register(dir.path(), Some("b")).unwrap();
        let id = config::save(&store, None, &fixture("normal")).unwrap();
        access::set_enabled(&store, id, a, true).unwrap();
        access::set_enabled(&store, id, b, true).unwrap();
        remember(&store, a, id, &resolve(&store, id, Some(a)).unwrap());
        let saved = load(&store)[&a][&id].clone();
        assert!(approved(&store, a, id, &saved).is_some());
        assert!(!load(&store).contains_key(&b), "outro projeto não herda");

        let mut renamed = config::get(&store, id).unwrap();
        renamed.name = "Renomeado".into();
        renamed.description = "Outra descrição".into();
        config::save(&store, Some(id), &renamed).unwrap();
        access::set_enabled(&store, id, a, true).unwrap();
        assert!(approved(&store, a, id, &saved).is_some());

        let mut moved = config::get(&store, id).unwrap();
        moved.args.push("--outro".into());
        config::save(&store, Some(id), &moved).unwrap();
        access::set_enabled(&store, id, a, true).unwrap();
        assert!(approved(&store, a, id, &saved).is_none());

        remember(&store, a, id, &resolve(&store, id, Some(a)).unwrap());
        let saved = load(&store)[&a][&id].clone();
        access::set_enabled(&store, id, a, false).unwrap();
        assert!(approved(&store, a, id, &saved).is_none());
    }
}
