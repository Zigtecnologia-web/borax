mod agents;
mod attachments;
mod chat;
mod dictation;
mod docker;
mod files;
mod git;
mod i18n;
mod jira_avatar;
mod lab;
mod mcp;
mod notifications;
mod os;
mod overview;
mod pages;
mod platform;
mod projects;
mod redact;
mod review;
mod servers;
mod storage;
mod tasks;
mod terminal;
mod updates;
mod voice;
use storage::{Preferences, Store};
use tauri::{Manager, State};

#[tauri::command]
fn get_preferences(store: State<'_, Store>) -> Result<Preferences, String> {
    let prefs = store.load()?;
    agents::process::set_shell_keys(!prefs.ignore_shell_keys);
    Ok(prefs)
}

#[tauri::command]
fn save_preferences(store: State<'_, Store>, preferences: Preferences) -> Result<(), String> {
    store.save(&preferences)?;
    agents::process::set_shell_keys(!preferences.ignore_shell_keys);
    Ok(())
}

// Keep the existing local workspace and its exclusive lock when changing the
// bundle identity. Distribution and isolated test builds retain their own data.
fn profile_dir(mut path: std::path::PathBuf, identifier: &str) -> std::path::PathBuf {
    if identifier == "app.borax.workspace" {
        path.set_file_name("app.borax.dockerqa025");
    }
    path
}

#[test]
fn only_the_local_bundle_reuses_the_existing_workspace() {
    let root = std::path::Path::new("/fixture/Application Support");
    for id in [
        "app.devstudio.local",
        "app.borax.queueqa027",
        "app.borax.dockerqa025",
    ] {
        assert_eq!(profile_dir(root.join(id), id), root.join(id));
    }
    let local = "app.borax.workspace";
    assert_eq!(
        profile_dir(root.join(local), local),
        root.join("app.borax.dockerqa025")
    );
}

#[derive(Default)]
struct EditorDirty(std::sync::atomic::AtomicBool);

#[tauri::command]
fn editor_dirty(window: tauri::Window, state: State<'_, EditorDirty>, dirty: bool) {
    if window.label() == "main" {
        state.0.store(dirty, std::sync::atomic::Ordering::SeqCst);
    }
}

fn protect_draft(app: &tauri::AppHandle) -> bool {
    let dirty = &app.state::<EditorDirty>().0;
    if !dirty.load(std::sync::atomic::Ordering::SeqCst) {
        return false;
    }
    let discard = i18n::pick("Descartar e sair", "Discard and quit");
    let choice = rfd::MessageDialog::new()
        .set_title(i18n::pick("Alterações não salvas", "Unsaved changes"))
        .set_description(i18n::pick(
            "Volte ao editor para salvar ou descarte as alterações e saia.",
            "Go back to the editor to save, or discard the changes and quit.",
        ))
        .set_buttons(rfd::MessageButtons::OkCancelCustom(
            i18n::pick("Voltar ao editor", "Back to editor").into(),
            discard.into(),
        ))
        .show();
    if choice == rfd::MessageDialogResult::Custom(discard.into()) {
        dirty.store(false, std::sync::atomic::Ordering::SeqCst);
        return false;
    }
    true
}

fn main() {
    if attachments::reader::worker() || mcp::runtime::relay() {
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .manage(notifications::Alerts::default())
        .manage(updates::Updates::default())
        .manage(EditorDirty::default())
        .manage(pages::Checks::default())
        .register_uri_scheme_protocol(pages::SCHEME, |ctx, request| {
            pages::serve(ctx.app_handle(), &request)
        })
        .setup(|app| {
            let dir = profile_dir(app.path().app_data_dir()?, &app.config().identifier);
            std::fs::create_dir_all(&dir)?;
            let lock = std::fs::OpenOptions::new()
                .create(true)
                .truncate(false)
                .write(true)
                .open(dir.join("chat.lock"))?;
            if let Err(error) = lock.try_lock() {
                match error {
                    std::fs::TryLockError::WouldBlock => {
                        rfd::MessageDialog::new()
                            .set_title("BÓRAX já está aberto · already open")
                            .set_description("Conclua as tarefas na janela anterior e encerre o aplicativo com ⌘Q antes de abrir esta versão.\n\nFinish your tasks in the other window and quit with ⌘Q before opening this version.")
                            .show();
                        std::process::exit(0);
                    }
                    std::fs::TryLockError::Error(error) => return Err(error.into()),
                }
            }
            app.manage(lock);
            app.manage(dictation::Microphone::default());
            app.manage(servers::Servers::default());
            app.manage(terminal::Terminals::default());
            app.manage(mcp::Manager::default());
            app.manage(mcp::jira::Agents::default());
            app.manage(chat::Jobs::default());
            app.manage(attachments::video::Staged::default());
            app.manage(lab::Lab::default());
            app.manage(lab::float::Float::default());
            app.manage(lab::share::Share::default());
            let store = Store::open_desktop(&dir.join("studio.sqlite3"))?;
            if let Ok(prefs) = store.load() {
                agents::process::set_shell_keys(!prefs.ignore_shell_keys);
            }
            app.manage(voice::start(app.handle(), &store));
            app.manage(store);
            Ok(())
        })
        .on_window_event(|window, event| {
            // A volta ao app, em geral pelo clique na notificação, abre a conversa avisada (ADR 107).
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Focused(true)) {
                window.state::<notifications::Alerts>().focused(window.app_handle());
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && (window.state::<updates::Updates>().installing() || protect_draft(window.app_handle())) {
                    api.prevent_close();
                }
            }
            // A janela flutuante não sobrevive à principal.
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                lab::float::lab_float_close(window.app_handle().clone());
            }
        })
        .invoke_handler(tauri::generate_handler![
            mcp::access::mcp_chat,
            mcp::access::mcp_links,
            mcp::origins::mcp_origins,
            mcp::inventory::mcp_connections,
            mcp::login::mcp_agent_login,
            mcp::login::mcp_agent_page,
            mcp::access::mcp_link,
            mcp::access::mcp_rule,
            mcp::access::mcp_execute,
            mcp::access::jira_read,
            mcp::jira::jira_agent_tools,
            tasks::jira_binding,
            jira_avatar::jira_avatar,
            tasks::task_time,
            tasks::jira_apply,
            tasks::jira_unlink,
            mcp::mcp_keychain,
            mcp::mcp_probe,
            mcp::mcp_servers,
            mcp::mcp_save,
            mcp::mcp_remove,
            mcp::mcp_connect,
            mcp::resume::mcp_resume,
            mcp::mcp_disconnect,
            mcp::mcp_refresh,
            docker::docker_snapshot,
            docker::docker_action,
            servers::catalog::dev_catalog,servers::catalog::dev_save,servers::catalog::dev_link,
            servers::dev_servers, servers::dev_logs, servers::dev_script, servers::node_runtime,
            lab::lab_start,
            lab::lab_input,
            lab::lab_stop,
            lab::lab_save,
            lab::lab_save_video,
            lab::lab_browser_ready,
            lab::install::lab_install_browser,
            lab::install::lab_install_webkit,
            lab::lab_webkit_ready,
            lab::simulator::lab_simulator_ready,
            lab::simulator::lab_open_simulator,
            lab::float::lab_float,
            lab::float::lab_float_state,
            lab::float::lab_float_zoom,
            lab::float::lab_float_pin,
            lab::float::lab_float_close,
            lab::float::lab_float_ack,
            lab::float::lab_frame,
            lab::share::lab_share,
            lab::share::lab_unshare,
            dictation::dictate,
            dictation::stop_dictation,
            agents::commands::agent_commands,
            agents::agent_status,
            terminal::start_setup,
            agents::models::agent_models,
            terminal::start_terminal,
            terminal::terminal_input,
            terminal::resize_terminal,
            terminal::close_terminal,
            review::list_reviews, review::review_files, review::review_diff, review::review_message_preview, review::review_message,
            chat::list_sessions,
            chat::get_turns,
            chat::get_chat_image,
            chat::send_message,
            chat::manage_queue,
            chat::edit_session,
            chat::decide_turn,
            chat::reply_turn,
            chat::cancel_turn,
            chat::set_turn_mode,
            updates::update_result,
            updates::check_update,
            updates::install_update,
            i18n::set_language,
            get_preferences,
            save_preferences,
            voice::voice_status,
            voice::voice_settings,
            voice::voice_save,
            voice::voice_voices,
            voice::voice_control,
            projects::pick_project,
            projects::create_project,
            overview::project_overview,
            tasks::list_tasks,
            tasks::save_task,
            projects::list_projects,
            projects::favorite_project,
            projects::remove_project,
            projects::activate_project,
            files::list_files,
            files::read_file,
            files::save_file,
            editor_dirty,
            files::detect_git,
            git::git_overview,
            git::work::git_branches,
            git::work::git_log,
            git::work::git_commit_detail,
            git::work::git_file,
            git::work::git_commit,
            git::work::git_push,
            git::work::git_sync,
            git::work::git_switch,
            git::work::git_create,
            git::work::git_copy,
            git::work::git_copy_remove,
            git::work::git_links,
            git::work::git_link,
            git::work::git_base,
            git::assist::git_ai_preview,
            git::assist::git_ai,
            git::assist::git_pulls,
            git::assist::git_pull_create,
            git::install_developer_tools,
            files::open_external,
            files::choose_directory,
            attachments::choose_attachments,
            attachments::stage_videos,
            attachments::save_chat_image,
            attachments::save_diagram,
            pages::page_report,
            platform::open_link
        ])
        .build(tauri::generate_context!())
        .expect("Falha ao iniciar o BÓRAX")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { ref api, .. } = event {
                if app.state::<updates::Updates>().installing() || protect_draft(app) {
                    api.prevent_exit();
                }
            }
            if matches!(event, tauri::RunEvent::Exit) {
                shutdown(app);
            }
        });
}

fn shutdown(app: &tauri::AppHandle) {
    app.state::<voice::Voice>().shutdown();
    app.state::<dictation::Microphone>().cancel();
    app.state::<mcp::jira::Agents>().stop_all();
    app.state::<mcp::Manager>().stop_all();
    app.state::<chat::Jobs>().stop_all();
    app.state::<lab::Lab>().stop(None);
    app.state::<lab::share::Share>().stop();
    app.state::<terminal::Terminals>().stop_all();
    app.state::<servers::Servers>().stop_all();
    let _ = app.state::<std::fs::File>().unlock();
}
