use crate::{
    agents::{Agent, Block, Control, PermissionMode, Turn},
    storage::Store,
};
use rusqlite::params;
use serde::Serialize;
use std::{
    collections::{HashMap, VecDeque},
    sync::{mpsc, Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager, State};

#[derive(Default, Clone)]
pub struct Jobs(Arc<Mutex<Scheduler>>);

#[derive(Default)]
struct Scheduler {
    controls: HashMap<i64, Active>,
    queues: HashMap<i64, Queue>,
    grants: HashMap<i64, crate::agents::consent::Grants>,
    serial: u64,
    closing: bool,
}
struct Active {
    project: i64,
    session: i64,
    agent: Agent,
    mode: PermissionMode,
    tx: mpsc::Sender<Control>,
}
struct Queue {
    project: i64,
    agent: Agent,
    subdir: String,
    waiting: VecDeque<Pending>,
    paused: Option<String>,
}
struct Pending {
    task: Option<crate::tasks::Link>,
    id: u64,
    prompt: String,
    images: Vec<crate::attachments::Image>,
    model: Option<String>,
    mode: crate::agents::PermissionMode,
}
#[derive(Serialize)]
struct Preview {
    image_count: usize,
    id: u64,
    text: String,
}
struct Work {
    keep_paused: bool,
    project: i64,
    session: i64,
    id: i64,
    turn: Turn,
    rx: mpsc::Receiver<Control>,
}

impl Pending {
    fn bytes(&self) -> usize {
        self.prompt.len() + self.images.iter().map(|i| i.data.len()).sum::<usize>()
    }
}
impl Scheduler {
    fn submit(
        &mut self,
        store: &Store,
        project: i64,
        session: Option<i64>,
        agent: Agent,
        subdir: String,
        mut message: Pending,
    ) -> Result<(i64, Option<Work>), String> {
        if self.closing {
            return Err("O aplicativo está fechando.".into());
        }
        validate_prompt(&message.prompt)?;
        if let Some((id, queue)) = session.and_then(|id| self.queues.get(&id).map(|q| (id, q))) {
            if queue.project != project || queue.agent != agent || queue.subdir != subdir {
                return Err("A mensagem não pertence a esta conversa.".into());
            }
            let used = self
                .queues
                .values()
                .flat_map(|q| &q.waiting)
                .map(Pending::bytes)
                .sum::<usize>();
            if queue.waiting.len() >= 20 || used + message.bytes() > 64 * 1024 * 1024 {
                return Err("Fila cheia. Aguarde ou remova uma mensagem pendente.".into());
            }
            self.serial += 1;
            message.id = self.serial;
            self.queues
                .get_mut(&id)
                .ok_or("Fila indisponível.")?
                .waiting
                .push_back(message);
            return Ok((id, None));
        }
        let (session, id, turn) =
            store.start_with_images(project, session, agent, &subdir, &message)?;
        self.queues.insert(
            session,
            Queue {
                project,
                agent,
                subdir,
                waiting: VecDeque::new(),
                paused: None,
            },
        );
        Ok((
            session,
            Some(self.register(project, session, id, turn, message)),
        ))
    }
    fn register(
        &mut self,
        project: i64,
        session: i64,
        id: i64,
        mut turn: Turn,
        message: Pending,
    ) -> Work {
        turn.images = message.images;
        turn.mode = message.mode;
        // Only the CLI receives the planning instructions; history keeps the request.
        if turn.mode == crate::agents::PermissionMode::Plan {
            turn.prompt = crate::agents::planning_prompt(&turn.prompt);
        }
        turn.selected_model = message.model;
        let (tx, rx) = mpsc::channel();
        self.controls.insert(
            id,
            Active {
                project,
                session,
                agent: turn.agent,
                mode: turn.mode,
                tx,
            },
        );
        Work {
            keep_paused: false,
            project,
            session,
            id,
            turn,
            rx,
        }
    }
    fn advance(&mut self, store: &Store, session: i64, pause: bool) -> Option<Work> {
        let queue = self.queues.get_mut(&session)?;
        if self.closing || queue.waiting.is_empty() {
            self.queues.remove(&session);
            return None;
        }
        if pause {
            queue.paused = Some("Fila pausada.".into());
            return None;
        }
        let project = queue.project;
        let next = queue.waiting.front()?;
        let (_, id, turn) =
            match store.start_with_images(project, Some(session), queue.agent, &queue.subdir, next)
            {
                Ok(value) => value,
                Err(error) => {
                    queue.paused = Some(error);
                    return None;
                }
            };
        queue.paused = None;
        let message = queue.waiting.pop_front()?;
        Some(self.register(project, session, id, turn, message))
    }
    // A retry is a fresh turn. Never restore a pending approval or bypass the queue lock.
    fn retry(
        &mut self,
        store: &Store,
        project: i64,
        session: i64,
        id: i64,
        model: Option<String>,
        mode: PermissionMode,
    ) -> Result<Work, String> {
        let invalid = "Esta mensagem não está mais disponível para reenvio.";
        if self.closing
            || id <= 0
            || project <= 0
            || session <= 0
            || self
                .queues
                .get(&session)
                .is_some_and(|q| q.project != project || q.paused.is_none())
        {
            return Err(invalid.into());
        }
        let entry = store
            .history(project, session, None, true)?
            .pop()
            .filter(|e| e.id == id && matches!(e.recovery, Some("login" | "revoked" | "network")))
            .ok_or(invalid)?;
        let db = store.db()?;
        let (name, subdir): (String, String) = db
            .query_row(
                "SELECT agent, subdir FROM sessions WHERE project_id=? AND id=? AND archived=0",
                params![project, session],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| invalid)?;
        let agent = match name.as_str() {
            "claude" => Agent::Claude,
            "codex" => Agent::Codex,
            _ => return Err(invalid.into()),
        };
        let mut images = vec![];
        let mut query=db.prepare("SELECT content FROM turn_images WHERE turn_id=? AND length(content)<=5242880 ORDER BY position").map_err(db_error)?;
        let mut rows = query.query([id]).map_err(db_error)?;
        let mut total = 0;
        while let Some(row) = rows.next().map_err(db_error)? {
            let bytes: Vec<u8> = row.get(0).map_err(db_error)?;
            total += bytes.len();
            if total > crate::attachments::MAX_IMAGE {
                return Err(invalid.into());
            }
            images.push(crate::attachments::Image::from_bytes(&bytes)?);
        }
        if images.len() != entry.image_count {
            return Err(invalid.into());
        }
        drop(rows);
        drop(query);
        drop(db);
        let message = Pending {
            task: None,
            id: 0,
            prompt: entry.prompt,
            images,
            model: crate::agents::models::validate(agent, model)?,
            mode: if entry.plan {
                PermissionMode::Plan
            } else {
                mode.validate(agent)?
            },
        };
        let (_, next, turn) =
            store.start_with_images(project, Some(session), agent, &subdir, &message)?;
        let paused = self.queues.contains_key(&session);
        self.queues
            .entry(session)
            .or_insert_with(|| Queue {
                project,
                agent,
                subdir,
                waiting: VecDeque::new(),
                paused: None,
            })
            .paused = None;
        let mut work = self.register(project, session, next, turn, message);
        work.keep_paused = paused;
        Ok(work)
    }
    fn manage(
        &mut self,
        store: &Store,
        project: i64,
        session: i64,
        action: QueueAction,
    ) -> Result<Option<Work>, String> {
        if let QueueAction::Retry { id, model, mode } = action {
            return self
                .retry(store, project, session, id, model, mode)
                .map(Some);
        }
        let q = self
            .queues
            .get_mut(&session)
            .filter(|q| q.project == project)
            .ok_or("Fila indisponível.")?;
        match action {
            QueueAction::Retry { .. } => unreachable!(),
            QueueAction::Remove { id } => {
                let index = q
                    .waiting
                    .iter()
                    .position(|item| item.id == id)
                    .ok_or("Esta mensagem já saiu da fila.")?;
                q.waiting.remove(index);
                if q.waiting.is_empty() && q.paused.is_some() {
                    self.queues.remove(&session);
                }
                Ok(None)
            }
            QueueAction::Resume if q.paused.is_some() => Ok(self.advance(store, session, false)),
            QueueAction::Resume => Err("A fila já está em execução.".into()),
        }
    }
}

impl Jobs {
    pub fn updating(&self, active: bool) -> Result<(), String> {
        let mut jobs = self.lock()?;
        if active
            && (jobs.closing
                || !jobs.controls.is_empty()
                || jobs.queues.values().any(|q| !q.waiting.is_empty()))
        {
            return Err("Aguarde o fim das conversas em execução e das mensagens na fila.".into());
        }
        jobs.closing = active;
        Ok(())
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Scheduler>, String> {
        self.0.lock().map_err(|_| "Controle indisponível.".into())
    }
    fn request_mode(
        &self,
        project: i64,
        session: i64,
        id: i64,
        mode: PermissionMode,
    ) -> Result<tokio::sync::oneshot::Receiver<bool>, String> {
        let jobs = self.lock()?;
        let active = jobs
            .controls
            .get(&id)
            .filter(|a| a.project == project && a.session == session && a.agent == Agent::Claude)
            .ok_or("Turno Claude indisponível.")?;
        let (tx, rx) = tokio::sync::oneshot::channel();
        active
            .tx
            .send(Control::Mode(mode.validate(active.agent)?, tx))
            .map_err(|_| "Execução encerrada.")?;
        Ok(rx)
    }
    fn signal(&self, id: i64, action: Control) -> Result<(), String> {
        self.lock()?
            .controls
            .get(&id)
            .ok_or("Execução encerrada.")?
            .tx
            .send(action)
            .map_err(|_| "O processo já terminou.".into())
    }
    pub fn forget_project(&self, store: &Store, project: i64) -> Result<(), String> {
        let jobs = self.lock()?;
        if jobs.queues.values().any(|q| q.project == project) {
            return Err(
                "Encerre as execuções e remova as mensagens pendentes antes de remover o projeto."
                    .into(),
            );
        }
        store.forget(project)
    }
    pub fn stop_all(&self) {
        if let Ok(mut jobs) = self.lock() {
            jobs.closing = true;
            for active in jobs.controls.values() {
                let _ = active.tx.send(Control::Cancel);
            }
        }
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(3)
            && self.lock().is_ok_and(|jobs| !jobs.controls.is_empty())
        {
            thread::sleep(Duration::from_millis(30))
        }
    }
}
#[derive(Serialize)]
pub struct Session {
    task: Option<crate::tasks::Link>,
    live_mode: Option<PermissionMode>,
    queued: Vec<Preview>,
    paused: Option<String>,
    turn_id: i64,
    id: i64,
    agent: String,
    subdir: String,
    started_at: i64,
    context_live: bool,
    context_used: Option<i64>,
    context_limit: Option<i64>,
    resumable: bool,
    title: String,
    archived: bool,
    status: String,
}
#[derive(Serialize)]
pub struct Entry {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    attachments: Vec<crate::attachments::display::DisplayFile>,
    recovery: Option<&'static str>,
    changes: Option<crate::review::Summary>,
    started_at: i64,
    finished_at: Option<i64>,
    reply_image_count: usize,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pages: Vec<crate::pages::PageRef>,
    image_count: usize,
    id: i64,
    prompt: String,
    blocks: Vec<Block>,
    status: String,
    model: Option<String>,
    permission: Option<serde_json::Value>,
    error: Option<String>,
    plan: bool,
}
fn db_error(_: rusqlite::Error) -> String {
    "Não foi possível acessar o histórico local.".into()
}

fn validate_prompt(prompt: &str) -> Result<(), String> {
    if prompt.trim() == "/clear" {
        return Err("Abra uma nova conversa para limpar o contexto.".into());
    }
    if prompt.trim().is_empty() || prompt.len() > 256 * 1024 {
        return Err("Envie uma mensagem entre 1 e 262144 bytes.".into());
    }
    Ok(())
}
impl Store {
    #[cfg(test)]
    fn start(
        &self,
        project: i64,
        session: Option<i64>,
        agent: Agent,
        subdir: &str,
        prompt: String,
    ) -> Result<(i64, i64, Turn), String> {
        let message = Pending {
            task: None,
            id: 0,
            prompt,
            images: vec![],
            model: None,
            mode: Default::default(),
        };
        self.start_with_images(project, session, agent, subdir, &message)
    }
    fn start_with_images(
        &self,
        project: i64,
        session: Option<i64>,
        agent: Agent,
        subdir: &str,
        message: &Pending,
    ) -> Result<(i64, i64, Turn), String> {
        let prompt = message.prompt.clone();
        let images = &message.images[..];
        let plan = message.mode == PermissionMode::Plan;
        validate_prompt(&prompt)?;
        let path = self.project_path(project)?;
        let selected = crate::files::directory(&path, subdir)?;
        let mut db = self.db()?;
        let tx = db.transaction().map_err(db_error)?;
        let cwd = path.to_str().ok_or("Pasta inválida.")?;
        let exists: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM projects WHERE id=? AND path=?)",
                params![project, cwd],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if !exists {
            return Err("Projeto indisponível.".into());
        }
        let (session, external) = if let Some(id) = session {
            let external:Option<String>=tx.query_row("SELECT external_id FROM sessions WHERE id=? AND project_id=? AND working_directory=? AND agent=? AND subdir=? AND archived=0",params![id,project,cwd,agent.name(),subdir],|r|r.get(0)).map_err(|_|"Conversa inválida, encerrada ou de outro agente.")?;
            (id, external)
        } else {
            // Mask before cutting, so a secret cannot be split into a visible prefix.
            let masked = crate::redact::text(&prompt);
            let title: String = masked
                .trim()
                .lines()
                .next()
                .unwrap_or_default()
                .chars()
                .take(65)
                .collect();
            tx.execute(
                "INSERT INTO sessions(project_id,working_directory,agent,title,subdir) VALUES (?,?,?,?,?)",
                params![project, cwd, agent.name(), title,subdir],
            )
            .map_err(db_error)?;
            (tx.last_insert_rowid(), None)
        };
        if prompt == "/compact" && external.is_none() {
            return Err("É preciso uma conversa iniciada para compactar.".into());
        }
        tx.execute(
            "UPDATE sessions SET updated_at=CURRENT_TIMESTAMP WHERE id=?",
            [session],
        )
        .map_err(db_error)?;
        tx.execute(
            "INSERT INTO turns(session_id,prompt,plan) VALUES (?,?,?)",
            params![session, crate::redact::text(&prompt), plan],
        )
        .map_err(|_| {
            "Não foi possível enviar a mensagem. Verifique se o agente ainda está respondendo."
        })?;
        let id = tx.last_insert_rowid();
        if let Some(link) = &message.task {
            link.attach(&tx, cwd, session)?;
        }
        crate::review::begin(&tx, project, id).map_err(db_error)?;
        for (position, image) in images.iter().enumerate() {
            tx.execute(
                "INSERT INTO turn_images(turn_id,position,content) VALUES(?,?,?)",
                params![id, position, image.bytes()?],
            )
            .map_err(db_error)?;
        }
        let mut turn = Turn::new(agent, selected, prompt, external);
        turn.prior=tx.query_row("SELECT context_used,context_limit,(SELECT model FROM turns WHERE session_id=s.id AND status='done' ORDER BY id DESC LIMIT 1) FROM sessions s WHERE id=?",[session],|r|{
            Ok(r.get::<_,Option<u64>>(0)?.zip(r.get::<_,Option<u64>>(1)?).zip(r.get::<_,Option<String>>(2)?).map(|((used,limit),model)|(used,limit,model)))
        }).map_err(db_error)?;
        tx.commit().map_err(db_error)?;
        Ok((session, id, turn))
    }
    fn record(
        &self,
        id: i64,
        turn: &Turn,
        status: &str,
        error: Option<&str>,
    ) -> Result<(), String> {
        // Persisted history and the live view read from here, so both show the masked text.
        let blocks = serde_json::to_string(&crate::redact::blocks(&turn.blocks))
            .map_err(|_| "Erro ao registrar a resposta.")?;
        let error = error.map(crate::redact::text);
        let permission = turn
            .permission
            .as_ref()
            .filter(|_| status == "permission")
            .map(serde_json::to_string)
            .transpose()
            .map_err(|_| "Pedido inválido.")?;
        let mut db = self.db()?;
        let tx = db.transaction().map_err(db_error)?;
        tx.execute(
            "UPDATE turns SET blocks=?,status=?,model=?,permission=?,error=?,finished_at=CASE WHEN ?2 IN ('done','failed','stopped') THEN COALESCE(finished_at,unixepoch()) END WHERE id=?6",
            params![blocks, status, turn.model, permission, error, id],
        )
        .map_err(db_error)?;
        if matches!(status, "done" | "failed" | "stopped") {
            for (position, bytes) in turn.outputs.images.iter().enumerate() {
                tx.execute(
                    "INSERT OR IGNORE INTO reply_images(turn_id,position,content) VALUES(?,?,?)",
                    params![id, position, bytes],
                )
                .map_err(db_error)?;
            }
        }
        // Connection-local only. Cancellation, errors and restarts restore the last completed sample.
        if let Some((used, limit)) = turn
            .live_usage()
            .filter(|_| matches!(status, "running" | "permission"))
        {
            tx.execute(
                "INSERT OR REPLACE INTO live_usage VALUES(?,?,?)",
                params![id, used, limit],
            )
            .map_err(db_error)?;
        } else {
            tx.execute("DELETE FROM live_usage WHERE turn_id=?", [id])
                .map_err(db_error)?;
        }
        if status == "done" {
            let (used, limit) = turn.context.unzip();
            tx.execute("UPDATE sessions SET context_used=?,context_limit=? WHERE id=(SELECT session_id FROM turns WHERE id=?)",params![used,limit,id]).map_err(db_error)?;
        }
        if let Some(external) = &turn.external {
            tx.execute("UPDATE sessions SET external_id=? WHERE id=(SELECT session_id FROM turns WHERE id=?) AND external_id IS NULL",params![external,id]).map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }
    fn sessions(&self, project: i64) -> Result<Vec<Session>, String> {
        let db = self.db()?;
        let mut q=db.prepare("SELECT s.id,agent,title,archived,t.status,s.subdir,unixepoch(s.created_at),COALESCE(l.used,s.context_used),CASE WHEN l.turn_id IS NULL THEN s.context_limit ELSE l.capacity END,s.external_id IS NOT NULL,l.turn_id IS NOT NULL,t.id,k.id,k.version FROM sessions s
        LEFT JOIN task_sessions ts ON ts.session=s.id
        LEFT JOIN tasks k ON k.id=ts.task AND k.root=s.working_directory AND json_extract(k.body,'$.done')=0 AND ts.session=(SELECT max(session) FROM task_sessions WHERE task=ts.task)
        JOIN turns t ON t.id=(SELECT max(id) FROM turns WHERE session_id=s.id) LEFT JOIN live_usage l ON l.turn_id=t.id WHERE s.project_id=? ORDER BY t.id DESC").map_err(db_error)?;
        let rows = q
            .query_map([project], |r| {
                Ok(Session {
                    task: match r.get::<_, Option<i64>>(12)? {
                        Some(id) => Some(crate::tasks::Link {
                            id,
                            version: r.get(13)?,
                        }),
                        None => None,
                    },
                    live_mode: None,
                    queued: vec![],
                    paused: None,
                    turn_id: r.get(11)?,
                    id: r.get(0)?,
                    agent: r.get(1)?,
                    title: r.get(2)?,
                    archived: r.get(3)?,
                    status: r.get(4)?,
                    subdir: r.get(5)?,
                    started_at: r.get(6)?,
                    context_used: r.get(7)?,
                    context_limit: r.get(8)?,
                    resumable: r.get(9)?,
                    context_live: r.get(10)?,
                })
            })
            .map_err(db_error)?;
        rows.collect::<rusqlite::Result<_>>().map_err(db_error)
    }
    fn history(
        &self,
        project: i64,
        session: i64,
        before: Option<i64>,
        latest: bool,
    ) -> Result<Vec<Entry>, String> {
        let db = self.db()?;
        let mut q=db.prepare("SELECT t.id,prompt,blocks,status,model,permission,error,(SELECT count(*) FROM turn_images WHERE turn_id=t.id),unixepoch(t.created_at),t.finished_at,(SELECT summary FROM reviews WHERE turn_id=t.id),t.plan,(SELECT count(*) FROM reply_images WHERE turn_id=t.id) FROM turns t JOIN sessions s ON s.id=t.session_id WHERE project_id=? AND session_id=? AND t.id<? ORDER BY t.id DESC LIMIT ?").map_err(db_error)?;
        let mut rows = q
            .query(params![
                project,
                session,
                before.unwrap_or(i64::MAX),
                if latest { 1 } else { 20 }
            ])
            .map_err(db_error)?;
        let mut entries = vec![];
        while let Some(r) = rows.next().map_err(db_error)? {
            let error: Option<String> = r.get(6).map_err(db_error)?;
            let status: String = r.get(3).map_err(db_error)?;
            use crate::agents::diagnosis::{classify, Category};
            let recovery = match error
                .as_deref()
                .and_then(classify)
                .filter(|_| status == "failed")
            {
                Some(Category::Auth) => Some("login"),
                Some(Category::Revoked) => Some("revoked"),
                Some(Category::Network) => Some("network"),
                Some(Category::Limit) => Some("limit"),
                _ => None,
            };
            entries.push(Entry {
                attachments: Vec::new(),
                recovery,
                changes: r
                    .get::<_, Option<String>>(10)
                    .map_err(db_error)?
                    .and_then(|s| serde_json::from_str(&s).ok()),
                started_at: r.get(8).map_err(db_error)?,
                finished_at: r.get(9).map_err(db_error)?,
                reply_image_count: r.get(12).map_err(db_error)?,
                pages: Vec::new(),
                image_count: r.get(7).map_err(db_error)?,
                id: r.get(0).map_err(db_error)?,
                prompt: r.get(1).map_err(db_error)?,
                blocks: serde_json::from_str(&r.get::<_, String>(2).map_err(db_error)?)
                    .map_err(|_| "Histórico incompatível.")?,
                status,
                model: r.get(4).map_err(db_error)?,
                permission: r
                    .get::<_, Option<String>>(5)
                    .map_err(db_error)?
                    .map(|s| serde_json::from_str(&s))
                    .transpose()
                    .map_err(|_| "Autorização inválida.")?,
                error,
                plan: r.get(11).map_err(db_error)?,
            });
        }
        drop(rows);
        drop(q);
        for entry in &mut entries {
            entry.pages = crate::pages::list(&db, entry.id).map_err(db_error)?;
        }
        entries.reverse();
        Ok(entries)
    }
}

#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum ImageSource {
    Turn { id: i64 },
    Reply { id: i64 },
    Queue { id: u64 },
}
fn read_image(
    store: &Store,
    jobs: &Jobs,
    project: i64,
    session: i64,
    source: ImageSource,
    index: u32,
) -> Result<crate::attachments::Image, String> {
    const MISSING: &str = "Imagem indisponível nesta conversa.";
    if project <= 0 || session <= 0 {
        return Err(MISSING.into());
    }
    match source {
        ImageSource::Turn { id } | ImageSource::Reply { id } => {
            let table = if matches!(source, ImageSource::Reply { .. }) {
                "reply_images"
            } else {
                "turn_images"
            };
            let bytes:Vec<u8>=store.db()?.query_row(
                &format!("SELECT i.content FROM {table} i JOIN turns t ON i.turn_id=t.id
                 JOIN sessions s ON s.id=t.session_id
                 WHERE s.project_id=? AND s.id=? AND t.id=? AND i.position=? AND length(i.content)<=5242880"),
                 params![project,session,id,index],|r|r.get(0)).map_err(|_|MISSING)?;
            crate::attachments::Image::from_bytes(&bytes)
        }
        ImageSource::Queue { id } => jobs
            .lock()?
            .queues
            .get(&session)
            .filter(|q| q.project == project)
            .and_then(|q| q.waiting.iter().find(|item| item.id == id))
            .and_then(|item| item.images.get(index as usize))
            .cloned()
            .ok_or_else(|| MISSING.into()),
    }
}

#[tauri::command]
pub async fn get_chat_image(
    store: State<'_, Store>,
    jobs: State<'_, Jobs>,
    project: i64,
    session: i64,
    source: ImageSource,
    index: u32,
) -> Result<crate::attachments::Image, String> {
    let store = store.inner().clone();
    let jobs = jobs.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        read_image(&store, &jobs, project, session, source, index)
    })
    .await
    .map_err(|_| "Falha ao carregar imagem.")?
}

#[tauri::command]
pub fn list_sessions(
    store: State<'_, Store>,
    jobs: State<'_, Jobs>,
    project: i64,
) -> Result<Vec<Session>, String> {
    let jobs = jobs.lock()?;
    let mut sessions = store.sessions(project)?;
    for session in &mut sessions {
        session.live_mode = jobs.controls.get(&session.turn_id).map(|job| job.mode);
        if let Some(q) = jobs
            .queues
            .get(&session.id)
            .filter(|q| q.project == project)
        {
            session.queued = q
                .waiting
                .iter()
                .map(|item| Preview {
                    image_count: item.images.len(),
                    id: item.id,
                    text: crate::attachments::display::preview(&item.prompt),
                })
                .collect();
            session.paused = q.paused.clone();
        }
    }
    Ok(sessions)
}
#[tauri::command]
pub async fn get_turns(
    store: State<'_, Store>,
    project: i64,
    session: i64,
    before: Option<i64>,
    latest: bool,
) -> Result<Vec<Entry>, String> {
    let mut entries = store.history(project, session, before, latest)?;
    for entry in &mut entries {
        entry.for_display();
    }
    Ok(entries)
}

impl Entry {
    fn for_display(&mut self) {
        let (question, attachments) = crate::attachments::display::split(&self.prompt);
        self.prompt.truncate(question.len());
        self.attachments = attachments;
    }
}
#[tauri::command]
pub fn edit_session(
    jobs: State<'_, Jobs>,
    store: State<'_, Store>,
    project: i64,
    session: i64,
    title: String,
    archived: bool,
) -> Result<(), String> {
    let mut jobs = jobs.lock()?;
    if jobs.queues.contains_key(&session) {
        return Err("Conclua ou remova a fila antes de editar a conversa.".into());
    }
    if title.trim().is_empty() || title.chars().count() > 120 {
        return Err("Use um título entre 1 e 120 caracteres.".into());
    }
    let count=store.db()?.execute("UPDATE sessions SET title=?,archived=? WHERE id=? AND project_id=? AND NOT EXISTS(SELECT 1 FROM turns WHERE session_id=? AND status IN ('running','permission'))",params![title.trim(),archived,session,project,session]).map_err(db_error)?;
    if count != 1 {
        return Err("Aguarde o agente terminar antes de alterar a conversa.".into());
    }
    if archived {
        jobs.grants.remove(&session);
    }
    Ok(())
}
#[tauri::command]
pub async fn set_turn_mode(
    jobs: State<'_, Jobs>,
    project: i64,
    session: i64,
    id: i64,
    mode: PermissionMode,
) -> Result<(), String> {
    let ack = jobs.request_mode(project, session, id, mode)?;
    match tokio::time::timeout(Duration::from_secs(8), ack).await {
        Ok(Ok(true)) => Ok(()),
        Ok(Ok(false)) => Err("O Claude não aceitou a mudança neste turno.".into()),
        _ => Err("Sem confirmação da mudança neste turno.".into()),
    }
}
#[tauri::command]
pub fn cancel_turn(jobs: State<'_, Jobs>, id: i64) -> Result<(), String> {
    jobs.signal(id, Control::Cancel)
}
#[tauri::command]
pub fn reply_turn(
    store: State<'_, Store>,
    jobs: State<'_, Jobs>,
    id: i64,
    key: String,
    answers: Option<crate::agents::questions::Answers>,
) -> Result<(), String> {
    use crate::agents::questions::{valid_answers, Field};
    #[derive(serde::Deserialize)]
    struct Pending {
        key: String,
        fields: Vec<Field>,
    }
    let invalid = "Pergunta encerrada ou resposta inválida.";
    if id <= 0 || key.is_empty() || key.len() > 4096 {
        return Err(invalid.into());
    }
    let raw: String = store
        .db()?
        .query_row(
            "SELECT permission FROM turns WHERE id=? AND status='permission'",
            [id],
            |r| r.get(0),
        )
        .map_err(|_| invalid)?;
    let pending: Pending = serde_json::from_str(&raw).map_err(|_| invalid)?;
    if pending.key != key
        || answers
            .as_ref()
            .is_some_and(|a| !valid_answers(&pending.fields, a))
    {
        return Err(invalid.into());
    }
    jobs.signal(id, Control::Reply(key, answers))
}
/// Um link só é aberto pelo endereço do pedido que ainda está na tela.
#[tauri::command]
pub fn decide_turn(
    store: State<'_, Store>,
    jobs: State<'_, Jobs>,
    id: i64,
    key: String,
    allow: bool,
    remember: Option<bool>,
) -> Result<(), String> {
    if allow {
        let raw: Option<String> = store
            .db()?
            .query_row(
                "SELECT permission FROM turns WHERE id=? AND status='permission'",
                [id],
                |r| r.get(0),
            )
            .map_err(|_| "Pedido encerrado.")?;
        let pending: serde_json::Value =
            serde_json::from_str(&raw.unwrap_or_default()).map_err(|_| "Pedido encerrado.")?;
        if pending["key"] != key.as_str() {
            return Err("Pedido encerrado.".into());
        }
        if let Some(link) = pending["card"]["link"].as_str() {
            let url = crate::platform::web_url(link)?;
            crate::platform::browse(url.as_str())?;
        }
        if remember == Some(true) {
            return jobs.signal(id, Control::Remember(key));
        }
    }
    jobs.signal(id, Control::Answer(key, allow))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // Individual fields preserve the desktop IPC contract.
pub async fn send_message(
    task: Option<crate::tasks::Link>,
    images: Option<Vec<crate::attachments::Image>>,
    model: Option<String>,
    app: tauri::AppHandle,
    mode: Option<crate::agents::PermissionMode>,
    project: i64,
    session: Option<i64>,
    agent: Agent,
    prompt: String,
    subdir: Option<String>,
) -> Result<i64, String> {
    if task.is_some() && session.is_some() {
        return Err("Inicie uma nova conversa para vincular a tarefa.".into());
    }
    let images = images.unwrap_or_default();
    crate::attachments::validate_images(&images)?;
    let model = crate::agents::models::validate(agent, model)?;
    let mode = mode.unwrap_or_default().validate_message(agent)?;
    let (session, work) = app.state::<Jobs>().lock()?.submit(
        &app.state::<Store>(),
        project,
        session,
        agent,
        subdir.unwrap_or_default(),
        Pending {
            task,
            id: 0,
            prompt,
            images,
            mode,
            model,
        },
    )?;
    dispatch(app, project, session, work);
    Ok(session)
}

#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum QueueAction {
    Retry {
        id: i64,
        model: Option<String>,
        mode: PermissionMode,
    },
    Remove {
        id: u64,
    },
    Resume,
}

#[tauri::command]
pub fn manage_queue(
    app: tauri::AppHandle,
    project: i64,
    session: i64,
    action: QueueAction,
) -> Result<(), String> {
    let work =
        app.state::<Jobs>()
            .lock()?
            .manage(&app.state::<Store>(), project, session, action)?;
    dispatch(app, project, session, work);
    Ok(())
}

fn agent_label(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => "Claude",
        Agent::Codex => "Codex",
    }
}

/// Traduz o pedido pendente do turno para o contrato interno da voz.
fn announce_request(
    voice: &crate::voice::Voice,
    agent: &str,
    turn: i64,
    progress: &Turn,
    announced: &mut Option<String>,
) {
    let Some(request) = &progress.permission else {
        return;
    };
    if announced.as_deref() == Some(request.key.as_str()) {
        return;
    }
    *announced = Some(request.key.clone());
    let key = request.key.as_str();
    voice.notify(match &request.fields {
        Some(fields) => crate::voice::AgentEvent::QuestionPending {
            agent,
            turn,
            key,
            question: (fields.len() == 1).then(|| fields[0].label.as_str()),
        },
        None => crate::voice::AgentEvent::ApprovalRequired { agent, turn, key },
    });
}

/// Turnos interrompidos pela pessoa não geram fala.
fn announce_end(voice: &crate::voice::Voice, agent: &str, turn: i64, done: &Turn, status: &str) {
    match status {
        "done" => {
            let text = done
                .blocks
                .iter()
                .rev()
                .find(|b| b.kind == "assistant")
                .map(|b| b.text.as_str())
                .unwrap_or_default();
            voice.notify(crate::voice::AgentEvent::ResponseCompleted { agent, turn, text });
        }
        "failed" => voice.notify(crate::voice::AgentEvent::ExecutionFailed { agent, turn }),
        _ => {}
    }
}

/// How the BÓRAX draws diagrams, so the agent answers in a form the reading area renders well (ADR 090).
const DIAGRAM_GUIDE: &str = "# Diagramas no BÓRAX\n\nO BÓRAX desenha blocos ```mermaid da resposta como diagramas. Quando um desenho explicar melhor que texto (arquitetura, fluxo, sequência de chamadas, antes e depois), use um bloco mermaid em vez de desenho em ASCII. Prefira flowchart TB, no máximo 12 caixas por diagrama (divida em dois se precisar) e rótulos curtos. Use o caminho real do arquivo, relativo ao projeto, como rótulo da caixa quando ela representar um arquivo: o usuário clica para abri-lo. Não defina cores com style, classDef ou linkStyle: o tema do aplicativo já define as cores. Baseie cada caixa e seta no que você leu ou mediu.";

const DIAGRAM_GUIDE_EN: &str = "# Diagrams in BÓRAX\n\nBÓRAX draws ```mermaid blocks from the response as diagrams. When a drawing explains better than text (architecture, flow, call sequence, before and after), use a mermaid block instead of ASCII art. Prefer flowchart TB, at most 12 boxes per diagram (split it in two if needed) and short labels. Use the real file path, relative to the project, as the box label when the box represents a file: the user clicks it to open the file. Do not set colors with style, classDef or linkStyle: the app theme already defines the colors. Base every box and arrow on what you read or measured.";

/// What every turn adds to the agent's system prompt: the diagram guide, then the voice brief when it is on.
fn turn_instructions(voice: Option<String>) -> Option<String> {
    let guide = crate::i18n::pick(DIAGRAM_GUIDE, DIAGRAM_GUIDE_EN);
    Some(match voice {
        Some(voice) => format!("{guide}\n\n{voice}"),
        None => guide.to_string(),
    })
}

fn dispatch(app: tauri::AppHandle, project: i64, session: i64, work: Option<Work>) {
    let _ = app.emit_to("main", "chat-change", (project, session));
    let Some(mut work) = work else {
        return;
    };
    tauri::async_runtime::spawn_blocking(move || loop {
        let Work {
            keep_paused,
            project,
            session,
            id,
            mut turn,
            rx,
        } = work;
        let agent = turn.agent;
        let store = app.state::<Store>();
        let jobs = app.state::<Jobs>();
        let notify = || {
            let _ = app.emit_to("main", "chat-change", (project, session));
        };
        let voice = app.state::<crate::voice::Voice>();
        let alerts = app.state::<crate::notifications::Alerts>();
        let target = crate::notifications::Target {
            project,
            session,
            agent: agent.name(),
        };
        let label = agent_label(agent);
        let mut announced: Option<String> = None;
        if let Ok(mut jobs) = jobs.lock() {
            turn.grants = jobs.grants.entry(session).or_default().clone();
        }
        turn.instructions = turn_instructions(voice.instructions());
        let files_changed = || {
            let _ = app.emit_to("main", "files-change", project);
        };
        let mut seen_blocks = 0;
        let before = crate::review::capture(&turn.cwd);
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let manager = app.state::<crate::mcp::Manager>();
            turn.origins =
                crate::mcp::origins::Plan::new(&store, project, agent.name(), &turn.cwd, &|id| {
                    crate::mcp::connected_in(&manager, project, id)
                })?;
            turn.bridge = crate::mcp::runtime::Bridge::start(
                &app,
                project,
                agent.name(),
                &turn.cwd,
                Some(id),
            )?;
            turn.run(&rx, |progress| {
                let status = if progress.permission.is_some() {
                    "permission"
                } else {
                    "running"
                };
                if progress.may_have_written_files_since(seen_blocks) {
                    files_changed();
                }
                seen_blocks = progress.blocks.len();
                store.record(id, progress, status, None)?;
                let pending = progress.permission.as_ref().map(|r| {
                    let kind = if r.fields.is_some() {
                        crate::notifications::Kind::Question
                    } else {
                        crate::notifications::Kind::Approval
                    };
                    (kind, announced.as_deref() != Some(r.key.as_str()))
                });
                announce_request(&voice, label, id, progress, &mut announced);
                alerts.progress(
                    &app,
                    id,
                    target.clone(),
                    pending.map(|(kind, _)| kind),
                    pending.is_some_and(|(_, fresh)| fresh),
                );
                if let Some(job) = jobs.lock()?.controls.get_mut(&id) {
                    job.mode = progress.mode;
                }
                notify();
                Ok(())
            })
        }))
        .unwrap_or_else(|_| Err("O processo falhou inesperadamente.".into()));
        let (status, error) = match &result {
            Ok(()) => ("done", None),
            Err(e) if e == "Interrompida" => ("stopped", None),
            Err(e) => ("failed", Some(e.as_str())),
        };
        // Also cover interrupted turns and writes without a tool result.
        files_changed();
        turn.collect_reply_files();
        let writes = turn.edited_files();
        if crate::review::finish(&store, project, id, &turn.cwd, before, writes).is_err() {
            let _ = app.emit_to("main", "chat-storage-error", project);
        }
        let _ = app.emit_to("main", "reviews-change", project);
        let next = {
            let Ok(mut scheduler) = jobs.lock() else {
                return;
            };
            let saved = store.record(id, &turn, status, error).is_ok();
            if !saved {
                let _ = app.emit_to("main", "chat-storage-error", project);
            }
            scheduler.controls.remove(&id);
            scheduler.advance(&store, session, keep_paused || !saved || status != "done")
        };
        notify();
        announce_end(&voice, label, id, &turn, status);
        alerts.finish(&app, id, target, status);
        let Some(next) = next else {
            break;
        };
        work = next;
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_turn_carries_the_diagram_guide_before_the_voice_brief() {
        let plain = super::turn_instructions(None).unwrap();
        assert!(plain.starts_with("# Diagramas no BÓRAX"));
        assert!(plain.contains("```mermaid") && plain.contains("flowchart TB"));
        let voiced = super::turn_instructions(Some("VOZ".into())).unwrap();
        assert!(voiced.starts_with(super::DIAGRAM_GUIDE));
        assert!(voiced.ends_with("\n\nVOZ"));
    }
    use super::*;
    #[test]
    fn live_permissions_are_scoped_to_the_exact_claude_turn() {
        let jobs = Jobs::default();
        let (tx, rx) = mpsc::channel();
        jobs.lock().unwrap().controls.insert(
            7,
            Active {
                agent: Agent::Claude,
                project: 3,
                session: 5,
                mode: PermissionMode::Manual,
                tx,
            },
        );
        for (project, session, id) in [(4, 5, 7), (3, 6, 7), (3, 5, 8)] {
            assert!(jobs
                .request_mode(project, session, id, PermissionMode::Auto)
                .is_err());
        }
        assert!(jobs
            .request_mode(3, 5, 7, PermissionMode::WorkspaceWrite)
            .is_err());
        let _ack = jobs.request_mode(3, 5, 7, PermissionMode::Manual).unwrap();
        assert!(matches!(
            rx.try_recv(),
            Ok(Control::Mode(PermissionMode::Manual, _))
        ));
        jobs.lock().unwrap().controls.get_mut(&7).unwrap().agent = Agent::Codex;
        assert!(jobs.request_mode(3, 5, 7, PermissionMode::Manual).is_err());
        assert!(rx.try_recv().is_err());
    }

    #[test]
    fn task_link_is_atomic_and_rejects_duplicate_submissions() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("studio.sqlite3")).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        store.db().unwrap().execute(r#"INSERT INTO tasks(root,body,origin) SELECT path,'{"done":false}','' FROM projects WHERE id=?"#,[project]).unwrap();
        let mut draft = message("Uma tarefa");
        draft.task = Some(crate::tasks::Link { id: 1, version: 1 });
        store
            .start_with_images(project, None, Agent::Claude, "", &draft)
            .unwrap();
        assert!(store
            .start_with_images(project, None, Agent::Claude, "", &draft)
            .is_err());
        let sessions = store.sessions(project).unwrap();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].task.as_ref().unwrap().version, 2);
        draft.task = Some(crate::tasks::Link { id: 1, version: 2 });
        store
            .start_with_images(project, None, Agent::Codex, "", &draft)
            .unwrap();
        let sessions = store.sessions(project).unwrap();
        assert_eq!(sessions.len(), 2);
        assert!(sessions[1].task.is_none());
        assert_eq!(sessions[0].task.as_ref().unwrap().version, 3);
    }

    #[test]
    fn stored_history_masks_secrets_but_the_agent_receives_the_prompt() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("studio.sqlite3")).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let secret = "sk-ant-api03-AbCdEf0123456789xyz";
        let prompt = format!("use a chave {secret}\nna tarefa");
        let (session, id, mut turn) = store
            .start(project, None, Agent::Claude, "", prompt.clone())
            .unwrap();
        // The CLI receives the original text; only what is stored is masked.
        assert_eq!(turn.prompt, prompt);
        turn.blocks.push(Block {
            worker: None,
            activity: None,
            streaming: false,
            kind: "assistant".into(),
            text: format!("Vou usar password=\"hunter22\" com {secret}"),
        });
        store
            .record(id, &turn, "failed", Some(&format!("falhou com {secret}")))
            .unwrap();
        let stored =
            serde_json::to_string(&store.history(project, session, None, false).unwrap()).unwrap();
        assert!(!stored.contains("AbCdEf"), "{stored}");
        assert!(!stored.contains("hunter22"), "{stored}");
        assert!(stored.contains("[redigido]"));
        let title: String = store
            .db()
            .unwrap()
            .query_row("SELECT title FROM sessions WHERE id=?", [session], |r| {
                r.get(0)
            })
            .unwrap();
        assert!(!title.contains("AbCdEf"), "{title}");
    }

    #[test]
    fn planning_turns_are_marked_and_history_keeps_the_request() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("studio.sqlite3")).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let mut scheduler = Scheduler::default();
        let mut plan = message("Troque o botão");
        plan.mode = PermissionMode::Plan;
        let (session, work) = scheduler
            .submit(&store, project, None, Agent::Claude, String::new(), plan)
            .unwrap();
        let work = work.unwrap();
        assert_eq!(work.turn.mode, PermissionMode::Plan);
        assert!(work.turn.prompt.starts_with("[Planejamento do BÓRAX]"));
        store.record(work.id, &work.turn, "done", None).unwrap();
        // A queued ordinary message in the same conversation is not a plan.
        let (_, queued) = scheduler
            .submit(
                &store,
                project,
                Some(session),
                Agent::Claude,
                String::new(),
                message("Execute o plano aprovado abaixo"),
            )
            .unwrap();
        assert!(queued.is_none());
        let next = scheduler.advance(&store, session, false).unwrap();
        assert_eq!(next.turn.mode, PermissionMode::Manual);
        store.record(next.id, &next.turn, "done", None).unwrap();
        let entries =
            serde_json::to_value(store.history(project, session, None, false).unwrap()).unwrap();
        assert_eq!(entries[0]["plan"], true);
        assert_eq!(entries[0]["prompt"], "Troque o botão");
        assert_eq!(entries[1]["plan"], false);
    }

    fn message(text: &str) -> Pending {
        Pending {
            task: None,
            id: 0,
            prompt: text.into(),
            model: None,
            mode: Default::default(),
            images: vec![],
        }
    }

    #[test]
    fn reply_images_survive_reopening_without_becoming_attachments() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("studio.sqlite3");
        let store = Store::open(&path).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let (session, id, mut turn) = store
            .start(project, None, Agent::Claude, "", "Gere uma imagem".into())
            .unwrap();
        let file = turn.cwd.join("Minha arte.png");
        std::fs::write(&file, b"\x89PNG\r\n\x1a\n").unwrap();
        turn.blocks.push(Block {
            kind: "assistant".into(),
            text: "![Arte](Minha%20arte.png)".into(),
            activity: None,
            worker: None,
            streaming: false,
        });
        turn.collect_reply_files();
        store.record(id, &turn, "done", None).unwrap();
        drop(store);
        std::fs::remove_file(file).unwrap();
        let store = Store::open(&path).unwrap();
        let history = store.history(project, session, None, false).unwrap();
        assert_eq!(
            (history[0].image_count, history[0].reply_image_count),
            (0, 1)
        );
        let jobs = Jobs::default();
        let get = |p, s, source| read_image(&store, &jobs, p, s, source, 0);
        let reply = || ImageSource::Reply { id };
        assert_eq!(get(project, session, reply()).unwrap().mime, "image/png");
        assert!(get(project, session, ImageSource::Turn { id }).is_err());
        assert!(get(project + 1, session, reply()).is_err());
        assert!(get(project, session + 1, reply()).is_err());
    }
    #[test]
    fn images_follow_only_their_turn_after_migration_and_reopening() {
        use crate::attachments::Image;
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("studio.sqlite3");
        let store = Store::open(&path).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let (session, old, turn) = store
            .start(
                project,
                None,
                Agent::Claude,
                "",
                "[Imagem anexada: antigo.png]".into(),
            )
            .unwrap();
        store.record(old, &turn, "done", None).unwrap();
        store
            .db()
            .unwrap()
            .execute_batch("ALTER TABLE turns DROP COLUMN finished_at; DROP TABLE turn_images; PRAGMA user_version=8")
            .unwrap();
        drop(store);
        let store = Store::open_desktop(&path).unwrap();
        assert!(temp.path().join("studio.v8.sqlite3").exists());
        assert_eq!(
            store.history(project, session, None, false).unwrap()[0].image_count,
            0
        );
        let jobs = Jobs::default();
        let mut first = message("novo");
        first.images.push(Image::from_bytes(b"GIF89aabc").unwrap());
        first
            .images
            .push(Image::from_bytes(b"\x89PNG\r\n\x1a\n").unwrap());
        let (_, work) = jobs
            .lock()
            .unwrap()
            .submit(
                &store,
                project,
                Some(session),
                Agent::Claude,
                String::new(),
                first,
            )
            .unwrap();
        let work = work.unwrap();
        let mut queued = message("seguinte");
        queued.images.push(Image::from_bytes(b"GIF89adef").unwrap());
        jobs.lock()
            .unwrap()
            .submit(
                &store,
                project,
                Some(session),
                Agent::Claude,
                String::new(),
                queued,
            )
            .unwrap();
        let waiting = || ImageSource::Queue { id: 1 };
        assert!(read_image(&store, &jobs, project + 1, session, waiting(), 0).is_err());
        assert_eq!(
            read_image(&store, &jobs, project, session, waiting(), 0)
                .unwrap()
                .bytes()
                .unwrap(),
            b"GIF89adef"
        );
        store.record(work.id, &work.turn, "done", None).unwrap();
        let next = jobs
            .lock()
            .unwrap()
            .advance(&store, session, false)
            .unwrap();
        assert!(read_image(&store, &jobs, project, session, waiting(), 0).is_err());
        drop(store);
        let store = Store::open_desktop(&path).unwrap();
        let history = store.history(project, session, None, false).unwrap();
        assert_eq!(
            history.iter().map(|e| e.image_count).collect::<Vec<_>>(),
            [0, 2, 1]
        );
        assert!(!serde_json::to_string(&history).unwrap().contains("iVBOR"));
        let saved = || ImageSource::Turn { id: work.id };
        assert_eq!(
            read_image(&store, &jobs, project, session, saved(), 0)
                .unwrap()
                .bytes()
                .unwrap(),
            b"GIF89aabc"
        );
        assert_eq!(
            read_image(&store, &jobs, project, session, saved(), 1)
                .unwrap()
                .mime,
            "image/png"
        );
        assert_eq!(
            read_image(
                &store,
                &jobs,
                project,
                session,
                ImageSource::Turn { id: next.id },
                0
            )
            .unwrap()
            .bytes()
            .unwrap(),
            b"GIF89adef"
        );
        for (p, s, i) in [
            (project + 1, session, 0),
            (project, session + 1, 0),
            (project, session, 2),
        ] {
            assert!(read_image(&store, &jobs, p, s, saved(), i).is_err());
        }
        assert!(read_image(
            &store,
            &jobs,
            project,
            session,
            ImageSource::Turn { id: old },
            0
        )
        .is_err());
    }

    #[test]
    fn rejected_image_rolls_back_the_whole_turn() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("db")).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let mut image = crate::attachments::Image::from_bytes(b"GIF89aabc").unwrap();
        let valid = image.clone();
        image.mime = "image/svg+xml".into();
        let mut invalid = message("teste");
        invalid.images = vec![valid, image];
        assert!(store
            .start_with_images(project, None, Agent::Codex, "", &invalid)
            .is_err());
        assert!(store.sessions(project).unwrap().is_empty());
        assert_eq!(
            store
                .db()
                .unwrap()
                .query_row("SELECT count(*) FROM turn_images", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }

    #[test]
    fn display_keeps_attachment_out_of_chat_but_retry_includes_it() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Store::open(&tmp.path().join("db")).unwrap();
        let project = store.register(tmp.path(), None).unwrap();
        let prompt =
            "Leia\n\n--- Arquivo anexado: \"Séries.xlsx\" ---\nAba: Turmas\n--- Fim do arquivo ---";
        let (session, id, turn) = store
            .start(project, None, Agent::Claude, "", prompt.into())
            .unwrap();
        assert_eq!(turn.prompt, prompt);
        store
            .record(id, &turn, "failed", Some("OAuth token revoked"))
            .unwrap();
        let mut entry = store
            .history(project, session, None, false)
            .unwrap()
            .pop()
            .unwrap();
        entry.for_display();
        assert_eq!(entry.prompt, "Leia");
        assert_eq!(entry.attachments[0].name, "Séries.xlsx");
        assert!(!serde_json::to_string(&entry).unwrap().contains("Turmas"));
        let retry = Scheduler::default()
            .retry(&store, project, session, id, None, PermissionMode::Manual)
            .unwrap();
        assert_eq!(retry.turn.prompt, prompt);
    }
    #[test]
    fn revoked_retry_is_scoped_and_keeps_queue_and_images() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Store::open(&tmp.path().join("db")).unwrap();
        let project = store.register(tmp.path(), None).unwrap();
        let mut jobs = Scheduler::default();
        let mut request = message("Pergunta");
        request
            .images
            .push(crate::attachments::Image::from_bytes(b"GIF89adef").unwrap());
        let (session, work) = jobs
            .submit(&store, project, None, Agent::Claude, String::new(), request)
            .unwrap();
        let work = work.unwrap();
        jobs.submit(
            &store,
            project,
            Some(session),
            Agent::Claude,
            String::new(),
            message("depois"),
        )
        .unwrap();
        store.record(work.id,&work.turn,"failed",Some("Failed to authenticate: OAuth token revoked. Please log in again or contact your administrator.")).unwrap();
        jobs.controls.remove(&work.id);
        jobs.advance(&store, session, true);
        let retry = |jobs: &mut Scheduler, p, id| {
            jobs.retry(&store, p, session, id, None, PermissionMode::AcceptEdits)
        };
        assert!(retry(&mut jobs, project + 1, work.id).is_err());
        assert!(retry(&mut jobs, project, work.id + 1).is_err());
        let next = retry(&mut jobs, project, work.id).unwrap();
        assert!(retry(&mut jobs, project, work.id).is_err());
        assert_eq!(next.turn.prompt, "Pergunta");
        assert_eq!(next.turn.images.len(), 1);
        assert_eq!(next.turn.mode, PermissionMode::AcceptEdits);
        assert!(next.keep_paused);
        assert!(jobs.advance(&store, session, next.keep_paused).is_none());
        assert_eq!(jobs.queues[&session].waiting[0].prompt, "depois");
    }
    #[test]
    fn update_preserves_active_work_and_pending_messages() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("db")).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let jobs = Jobs::default();
        let submit = |session| {
            jobs.lock().unwrap().submit(
                &store,
                project,
                session,
                Agent::Codex,
                String::new(),
                message("aguarde"),
            )
        };
        jobs.updating(true).unwrap();
        assert!(submit(None).is_err());
        jobs.updating(false).unwrap();
        let (session, _work) = submit(None).unwrap();
        assert!(jobs.updating(true).is_err());
        submit(Some(session)).unwrap();
        jobs.lock().unwrap().controls.clear();
        assert!(jobs.updating(true).is_err());
        let scheduler = jobs.lock().unwrap();
        assert!(!scheduler.closing);
        assert_eq!(scheduler.queues[&session].waiting.len(), 1);
    }

    #[test]
    fn queue_preserves_order_resume_id_and_settings_through_permission() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("db")).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let mut jobs = Scheduler::default();
        let submit = |jobs: &mut Scheduler, session, request| {
            jobs.submit(
                &store,
                project,
                session,
                Agent::Codex,
                String::new(),
                request,
            )
        };
        let (session, first) = submit(&mut jobs, None, message("uma")).unwrap();
        let mut first = first.unwrap();
        store
            .record(first.id, &first.turn, "permission", None)
            .unwrap();
        let mut second = message("  duas\nlinhas  ");
        second.mode = crate::agents::PermissionMode::WorkspaceWrite;
        second.model = Some("modelo".into());
        second.images.push(crate::attachments::Image {
            mime: "image/png".into(),
            data: "iVBORw0KGgo=".into(),
        });
        assert!(submit(&mut jobs, Some(session), second)
            .unwrap()
            .1
            .is_none());
        assert!(submit(&mut jobs, Some(session), message("três"))
            .unwrap()
            .1
            .is_none());
        assert_eq!(
            store.history(project, session, None, false).unwrap().len(),
            1
        );
        assert!(first.rx.try_recv().is_err());
        assert!(jobs
            .manage(&store, project, session, QueueAction::Resume)
            .is_err());
        assert!(jobs
            .submit(
                &store,
                project,
                Some(session),
                Agent::Claude,
                String::new(),
                message("x")
            )
            .is_err());
        assert!(jobs
            .submit(
                &store,
                project + 1,
                Some(session),
                Agent::Codex,
                String::new(),
                message("x")
            )
            .is_err());
        let (other, _) = submit(&mut jobs, None, message("outra")).unwrap();
        first.turn.external = Some("official".into());
        store.record(first.id, &first.turn, "done", None).unwrap();
        let second = jobs.advance(&store, session, false).unwrap();
        assert_eq!(second.turn.external.as_deref(), Some("official"));
        assert_eq!(second.turn.prompt, "  duas\nlinhas  ");
        assert_eq!(second.turn.selected_model.as_deref(), Some("modelo"));
        assert_eq!(
            second.turn.mode,
            crate::agents::PermissionMode::WorkspaceWrite
        );
        assert_eq!(second.turn.images.len(), 1);
        store.record(second.id, &second.turn, "done", None).unwrap();
        let third = jobs.advance(&store, session, false).unwrap();
        assert_eq!(third.turn.prompt, "três");
        assert_eq!(store.history(project, other, None, false).unwrap().len(), 1);
        assert!(jobs.advance(&store, session, false).is_none());
        assert!(!jobs.queues.contains_key(&session));
    }

    #[test]
    fn stopped_queue_can_remove_and_resume_without_replaying_cancelled_items() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("db")).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let mut jobs = Scheduler::default();
        let submit = |jobs: &mut Scheduler, session, text: &str| {
            jobs.submit(
                &store,
                project,
                session,
                Agent::Claude,
                String::new(),
                message(text),
            )
        };
        let (session, first) = submit(&mut jobs, None, "atual").unwrap();
        let first = first.unwrap();
        for n in 1..=20 {
            submit(&mut jobs, Some(session), &n.to_string()).unwrap();
        }
        assert!(submit(&mut jobs, Some(session), "excesso").is_err());
        store
            .record(first.id, &first.turn, "stopped", None)
            .unwrap();
        assert!(jobs.advance(&store, session, true).is_none());
        assert!(jobs
            .manage(&store, project + 1, session, QueueAction::Remove { id: 1 })
            .is_err());
        jobs.manage(&store, project, session, QueueAction::Remove { id: 1 })
            .unwrap();
        let next = jobs
            .manage(&store, project, session, QueueAction::Resume)
            .unwrap()
            .unwrap();
        assert_eq!(next.turn.prompt, "2");
        assert!(jobs
            .manage(&store, project, session, QueueAction::Resume)
            .is_err());
        jobs.closing = true;
        assert!(jobs.advance(&store, session, false).is_none());
        assert!(!jobs.queues.contains_key(&session));
    }

    #[test]
    fn migrates_timing_and_restores_last_measurement() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("db");
        let store = Store::open(&path).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let (_, id, mut turn) = store
            .start(project, None, Agent::Claude, "", "hello".into())
            .unwrap();
        turn.external = Some("session".into());
        store.record(id, &turn, "done", None).unwrap();
        let started = store.sessions(project).unwrap()[0].started_at;
        store.db().unwrap().execute_batch("ALTER TABLE turns DROP COLUMN finished_at; DROP TABLE turn_images; DROP TRIGGER mcp_forget; DROP TABLE mcp_rules; DROP TABLE mcp_links; DROP TABLE mcp_servers; ALTER TABLE sessions DROP COLUMN context_used; ALTER TABLE sessions DROP COLUMN context_limit; PRAGMA user_version=4;").unwrap();
        drop(store);
        let store = Store::open(&path).unwrap();
        let migrated = &store.sessions(project).unwrap()[0];
        assert_eq!(migrated.started_at, started);
        assert_eq!(migrated.context_used, None);
        turn.context = Some((790, 1000));
        store.record(id, &turn, "done", None).unwrap();
        drop(store);
        let saved = &Store::open(&path).unwrap().sessions(project).unwrap()[0];
        assert_eq!(
            (saved.context_used, saved.context_limit),
            (Some(790), Some(1000))
        );
    }
    #[test]
    fn live_meter_is_isolated_and_reverts_after_cancellation() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("db")).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let (session, id, mut first) = store
            .start(project, None, Agent::Codex, "", "hello".into())
            .unwrap();
        first.model = Some("m".into());
        first.context = Some((75, 100));
        store.record(id, &first, "done", None).unwrap();
        let (_, next, mut second) = store
            .start(project, Some(session), Agent::Codex, "", "abcd".into())
            .unwrap();
        second.model = first.model;
        store.record(next, &second, "running", None).unwrap();
        let current = &store.sessions(project).unwrap()[0];
        assert_eq!(
            (
                current.context_live,
                current.context_used,
                current.context_limit
            ),
            (true, Some(76), Some(100))
        );
        second.context = Some((84, 100));
        store.record(next, &second, "stopped", None).unwrap();
        let saved = &store.sessions(project).unwrap()[0];
        assert_eq!((saved.context_live, saved.context_used), (false, Some(75)));
    }
    #[test]
    fn restricts_session_directory() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::open(&temp.path().join("db")).unwrap();
        let project = store.register(temp.path(), Some("root")).unwrap();
        std::fs::create_dir(temp.path().join("root/src")).unwrap();
        assert!(store
            .start(project, None, Agent::Claude, "..", "x".into())
            .is_err());
        let (session, id, turn) = store
            .start(project, None, Agent::Claude, "src", "x".into())
            .unwrap();
        store.record(id, &turn, "done", None).unwrap();
        assert!(store
            .start(project, Some(session), Agent::Claude, "", "x".into())
            .is_err());
        assert!(store
            .start(project, Some(session), Agent::Claude, "src", "x".into())
            .is_ok());
    }
    #[test]
    fn isolated_history_and_resume() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("db");
        let store = Store::open(&path).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let other = store.register(temp.path(), Some("outro")).unwrap();
        let (session, id, mut turn) = store
            .start(project, None, Agent::Claude, "", "uma".into())
            .unwrap();
        assert!(store
            .start(project, Some(session), Agent::Claude, "", "duas".into())
            .is_err());
        assert!(store.forget(project).is_err());
        let (second, _, _) = store
            .start(project, None, Agent::Codex, "", "outra".into())
            .unwrap();
        let live = store
            .history(project, session, None, false)
            .unwrap()
            .remove(0);
        assert!(live.finished_at.is_none());
        turn.external = Some("real-id".into());
        turn.blocks.push(Block {
            kind: "assistant".into(),
            text: "**resposta**".into(),
            worker: None,
            activity: None,
            streaming: false,
        });
        store.record(id, &turn, "done", None).unwrap();
        drop(store);
        let store = Store::open(&path).unwrap();
        let saved = store
            .history(project, session, None, false)
            .unwrap()
            .remove(0);
        assert_eq!(saved.started_at, live.started_at);
        assert!(saved.finished_at.unwrap() >= live.started_at);
        assert!(store.history(project, second, None, false).unwrap()[0]
            .finished_at
            .is_none());
        assert_eq!(saved.blocks[0].text, "**resposta**");
        assert_eq!(
            store.history(project, second, None, false).unwrap()[0].status,
            "stopped"
        );
        assert!(store
            .history(other, session, None, false)
            .unwrap()
            .is_empty());
        assert!(store
            .start(other, Some(session), Agent::Claude, "", "x".into())
            .is_err());
        assert!(store
            .start(project, Some(session), Agent::Codex, "", "x".into())
            .is_err());
        let (_, _, resumed) = store
            .start(project, Some(session), Agent::Claude, "", "x".into())
            .unwrap();
        assert_eq!(resumed.external.as_deref(), Some("real-id"));
    }

    #[test]
    fn review_survives_reopening_and_only_belongs_to_its_turn() {
        let temp = tempfile::tempdir().unwrap();
        let db = temp.path().join("studio.sqlite3");
        let store = Store::open(&db).unwrap();
        let project = store.register(temp.path(), None).unwrap();
        let file = temp.path().join("chat.ts");
        std::fs::write(&file, "manual").unwrap();
        let (session, id, mut turn) = store
            .start(project, None, Agent::Claude, "", "edição".into())
            .unwrap();
        let snap = crate::review::capture(&turn.cwd);
        std::fs::write(&file, "editado").unwrap();
        crate::review::finish(&store, project, id, &turn.cwd, snap, None).unwrap();
        turn.external = Some("sessao".into());
        store.record(id, &turn, "done", None).unwrap();
        let (_, next, second) = store
            .start(project, Some(session), Agent::Claude, "", "pergunta".into())
            .unwrap();
        crate::review::finish(
            &store,
            project,
            next,
            &second.cwd,
            crate::review::capture(&second.cwd),
            None,
        )
        .unwrap();
        store.record(next, &second, "done", None).unwrap();
        drop(store);
        let store = Store::open(&db).unwrap();
        let entries = store.history(project, session, None, false).unwrap();
        assert_eq!(
            serde_json::to_value(&entries[0]).unwrap()["changes"]["count"],
            1
        );
        assert!(entries[1].changes.is_none());
        store.forget(project).unwrap();
        assert_eq!(
            store
                .db()
                .unwrap()
                .query_row("SELECT count(*) FROM reviews", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
}
