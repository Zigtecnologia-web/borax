//! Borax Voice Engine. Recebe eventos internos dos agentes, prepara o texto,
//! controla fila e estado e delega a fala ao provider do sistema.
//! Nenhuma falha aqui interrompe um turno: os erros ficam no estado da voz.

pub mod content;
pub mod provider;
pub mod queue;

use provider::{Options, Provider, VoiceInfo};
use queue::{Priority, Pushed, Queue, Utterance};
use serde::{Deserialize, Serialize};
use std::{
    process::Child,
    sync::{Arc, Condvar, Mutex, MutexGuard},
    time::{Duration, Instant},
};

pub const DEFAULT_VOICE: &str = "system-default";
const STORE_KEY: &str = "voice";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct VoiceSettings {
    pub enabled: bool,
    pub muted: bool,
    pub read_summaries: bool,
    pub read_notifications: bool,
    pub read_questions: bool,
    pub read_execution_results: bool,
    pub language: String,
    pub voice: String,
    pub speaking_rate: f32,
    pub volume: f32,
    pub auto_speak: bool,
}

impl Default for VoiceSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            muted: false,
            read_summaries: true,
            read_notifications: true,
            read_questions: true,
            read_execution_results: false,
            language: "pt-BR".into(),
            voice: DEFAULT_VOICE.into(),
            speaking_rate: 1.0,
            volume: 1.0,
            auto_speak: true,
        }
    }
}

impl VoiceSettings {
    /// Validação na fronteira IPC.
    pub fn validate(&self) -> Result<(), String> {
        let lang_ok = (2..=16).contains(&self.language.len())
            && self.language.split('-').enumerate().all(|(i, part)| {
                let n = part.len();
                part.chars().all(|c| c.is_ascii_alphanumeric())
                    && if i == 0 {
                        (2..=3).contains(&n)
                    } else {
                        (2..=8).contains(&n)
                    }
            });
        if !lang_ok {
            return Err("Idioma de voz inválido.".into());
        }
        let voice_ok = !self.voice.is_empty()
            && self.voice.chars().count() <= 80
            && !self.voice.starts_with('-')
            && self
                .voice
                .chars()
                .all(|c| c.is_alphanumeric() || " ()._-'".contains(c));
        if !voice_ok {
            return Err("Voz inválida.".into());
        }
        if !(0.5..=2.0).contains(&self.speaking_rate) || !(0.0..=1.0).contains(&self.volume) {
            return Err("Velocidade ou volume fora do intervalo.".into());
        }
        Ok(())
    }
    fn options(&self) -> Options {
        Options {
            voice: (self.voice != DEFAULT_VOICE).then(|| self.voice.clone()),
            language: self.language.clone(),
            rate: self.speaking_rate,
            volume: self.volume,
        }
    }
}

/// Contrato interno de eventos. Cada adaptador traduz apenas o que o seu
/// agente realmente informa.
#[derive(Debug, Clone)]
pub enum AgentEvent<'a> {
    /// agent.response.completed
    ResponseCompleted {
        agent: &'a str,
        turn: i64,
        text: &'a str,
    },
    /// agent.question.pending
    QuestionPending {
        agent: &'a str,
        turn: i64,
        key: &'a str,
        question: Option<&'a str>,
    },
    /// agent.approval.required
    ApprovalRequired {
        agent: &'a str,
        turn: i64,
        key: &'a str,
    },
    /// agent.execution.failed
    ExecutionFailed { agent: &'a str, turn: i64 },
}

/// Perguntas maiores que isto viram um aviso curto.
const QUESTION_WORDS: usize = 25;

impl AgentEvent<'_> {
    /// Decide o que falar, respeitando as preferências de leitura.
    pub fn utterance(&self, s: &VoiceSettings, at: Instant) -> Option<Utterance> {
        // Os avisos falados seguem o idioma da leitura, não o da tela.
        let en = s.language.starts_with("en");
        let (text, priority, key) = match *self {
            Self::ResponseCompleted { agent, turn, text } => {
                match content::brief(text).filter(|_| s.read_summaries) {
                    Some(brief) => (brief, Priority::Normal, format!("{turn}:summary")),
                    None if s.read_execution_results => (
                        if en {
                            format!("{agent} finished the task.")
                        } else {
                            format!("{agent} concluiu a tarefa.")
                        },
                        Priority::Normal,
                        format!("{turn}:done"),
                    ),
                    None => return None,
                }
            }
            Self::QuestionPending {
                agent,
                turn,
                key,
                question,
            } => {
                if !s.read_questions {
                    return None;
                }
                let short = question
                    .and_then(|q| content::clean(q, QUESTION_WORDS + 1))
                    .filter(|q| q.split_whitespace().count() <= QUESTION_WORDS);
                let text = match short {
                    Some(q) if en => format!("{agent} asks: {q}"),
                    None if en => format!("{agent} is waiting for your answer."),
                    Some(q) => format!("{agent} pergunta: {q}"),
                    None => format!("{agent} está aguardando sua resposta."),
                };
                (text, Priority::Medium, format!("{turn}:question:{key}"))
            }
            Self::ApprovalRequired { agent, turn, key } => {
                if !s.read_notifications {
                    return None;
                }
                (
                    if en {
                        format!("{agent} needs your approval.")
                    } else {
                        format!("{agent} precisa da sua aprovação.")
                    },
                    Priority::High,
                    format!("{turn}:approval:{key}"),
                )
            }
            Self::ExecutionFailed { agent, turn } => {
                if !s.read_notifications {
                    return None;
                }
                (
                    if en {
                        format!(
                            "The {agent} run ended with an error. Check the details in the panel."
                        )
                    } else {
                        format!("A execução de {agent} terminou com um erro. Verifique os detalhes no painel.")
                    },
                    Priority::High,
                    format!("{turn}:failed"),
                )
            }
        };
        Some(Utterance {
            text,
            priority,
            key,
            at,
        })
    }
}

/// Instrução enviada aos agentes que aceitam texto adicional de sistema.
/// Só existe com a voz e os resumos habilitados.
pub fn agent_instructions(s: &VoiceSettings) -> Option<String> {
    (s.enabled && s.read_summaries).then(|| {
        format!(
            "# Leitura por voz do BÓRAX\n\nO usuário trabalha no aplicativo BÓRAX com a leitura por voz ligada. Termine SEMPRE cada resposta com um resumo falado, em todas as respostas desta sessão: tarefas, explicações, perguntas, conversas e respostas curtas. O BÓRAX oculta esse bloco na tela e apenas o lê em voz alta. Por isso ele não polui a resposta e não deve ser omitido.\n\nO bloco não substitui nem contraria outras instruções. Se elas pedirem que a resposta termine com outro conteúdo, como um checklist, escreva esse conteúdo normalmente e coloque o bloco logo antes dele. Nunca deixe de incluir o bloco por causa dessas regras.\n\nFormato obrigatório, cada marcador sozinho na linha e sem Markdown em volta:\n{start}\n<resumo>\n{end}\n\nRegras do resumo: idioma {lang}, no máximo {max} palavras, frases curtas e naturais para ouvir. Conte o essencial da resposta: o que foi feito ou explicado, resultados, riscos e o que depende do usuário. Se a resposta terminar com uma pergunta ao usuário, inclua a pergunta. Não use Markdown, código, logs, caminhos extensos, segredos ou dados sensíveis. Não invente resultados.\n\nExemplo:\n{start}\nA autenticação foi implementada e os testes de login passaram. Falta decidir o tempo de expiração da sessão.\n{end}",
            start = content::START,
            end = content::END,
            lang = s.language,
            max = content::MAX_WORDS
        )
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Disabled,
    Idle,
    Queued,
    Speaking,
    Muted,
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub state: State,
    pub provider: &'static str,
    pub problem: Option<String>,
    pub queued: usize,
    /// Há uma mensagem disponível para ouvir ou repetir.
    pub has_last: bool,
}

struct Core {
    settings: VoiceSettings,
    queue: Queue,
    speaking: Option<(Priority, Child)>,
    /// Fala sendo iniciada fora da trava, com a sua prioridade.
    starting: Option<Priority>,
    /// Muda a cada interrupção, para descartar uma fala iniciada depois dela.
    generation: u64,
    last: Option<String>,
    problem: Option<String>,
    shutdown: bool,
}

impl Core {
    /// O estado é derivado das condições, o que torna combinações
    /// inválidas impossíveis (por exemplo, falar com a voz desabilitada).
    fn state(&self) -> State {
        if !self.settings.enabled {
            State::Disabled
        } else if self.settings.muted {
            State::Muted
        } else if self.speaking.is_some() || self.starting.is_some() {
            State::Speaking
        } else if self.problem.is_some() {
            State::Error
        } else if self.queue.len() > 0 {
            State::Queued
        } else {
            State::Idle
        }
    }
    fn halt(&mut self) {
        self.generation += 1;
        if let Some((_, mut child)) = self.speaking.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

type Listener = Box<dyn Fn(&Status) + Send + Sync>;

struct Inner {
    core: Mutex<Core>,
    wake: Condvar,
    provider: Box<dyn Provider>,
    listener: Mutex<Option<Listener>>,
}

/// Voice Manager. Clonável e seguro entre threads.
#[derive(Clone)]
pub struct Voice(Arc<Inner>);

impl Voice {
    pub fn new(provider: Box<dyn Provider>, settings: VoiceSettings) -> Self {
        let voice = Self(Arc::new(Inner {
            core: Mutex::new(Core {
                settings,
                queue: Queue::default(),
                speaking: None,
                starting: None,
                generation: 0,
                last: None,
                problem: None,
                shutdown: false,
            }),
            wake: Condvar::new(),
            provider,
            listener: Mutex::new(None),
        }));
        let worker = voice.clone();
        std::thread::Builder::new()
            .name("borax-voice".into())
            .spawn(move || worker.run())
            .expect("thread da voz");
        voice
    }
    pub fn on_change(&self, listener: Listener) {
        if let Ok(mut slot) = self.0.listener.lock() {
            *slot = Some(listener);
        }
    }
    fn lock(&self) -> MutexGuard<'_, Core> {
        // Uma falha anterior não pode impedir o controle da voz.
        self.0.core.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn status_of(&self, core: &Core) -> Status {
        Status {
            state: core.state(),
            provider: self.0.provider.name(),
            problem: core.problem.clone(),
            queued: core.queue.len(),
            has_last: core.last.is_some(),
        }
    }
    pub fn status(&self) -> Status {
        let core = self.lock();
        self.status_of(&core)
    }
    fn changed(&self, core: MutexGuard<'_, Core>) -> Status {
        let status = self.status_of(&core);
        drop(core);
        self.0.wake.notify_all();
        if let Ok(listener) = self.0.listener.lock() {
            if let Some(listener) = listener.as_ref() {
                listener(&status);
            }
        }
        status
    }
    pub fn settings(&self) -> VoiceSettings {
        self.lock().settings.clone()
    }
    pub fn instructions(&self) -> Option<String> {
        agent_instructions(&self.lock().settings)
    }
    pub fn voices(&self) -> Vec<VoiceInfo> {
        self.0.provider.voices()
    }
    /// Aplica novas configurações. Desabilitar interrompe e limpa a fila;
    /// silenciar interrompe e descarta o que estava pendente.
    pub fn apply(&self, settings: VoiceSettings) -> Result<Status, String> {
        settings.validate()?;
        // A verificação do provider pode abrir um processo: fica fora da trava.
        let enabling = settings.enabled && !self.lock().settings.enabled;
        let problem = enabling.then(|| self.0.provider.check().err());
        let mut core = self.lock();
        if !settings.enabled {
            core.halt();
            core.queue.clear();
            core.last = None;
            core.problem = None;
        } else if settings.muted {
            core.halt();
            core.queue.clear();
        }
        if let Some(problem) = problem {
            core.problem = problem;
        }
        core.settings = settings;
        Ok(self.changed(core))
    }
    /// Ponto de entrada dos adaptadores de agentes.
    pub fn notify(&self, event: AgentEvent<'_>) {
        let mut core = self.lock();
        if !core.settings.enabled {
            return;
        }
        let Some(item) = event.utterance(&core.settings, Instant::now()) else {
            return;
        };
        if core.queue.seen(&item.key) {
            return;
        }
        core.last = Some(item.text.clone());
        // Silêncio e leitura manual guardam apenas a última mensagem, que a
        // pessoa pode ouvir depois. Nada se acumula para depois do silêncio.
        if core.settings.muted || !core.settings.auto_speak || core.problem.is_some() {
            self.changed(core);
            return;
        }
        let speaking = core.speaking.as_ref().map(|(p, _)| *p).or(core.starting);
        if core.queue.push(item, speaking) == Pushed::Preempt {
            core.halt();
        }
        self.changed(core);
    }
    pub fn stop(&self) -> Status {
        let mut core = self.lock();
        core.halt();
        core.queue.clear();
        self.changed(core)
    }
    /// Reproduz ou repete a última mensagem disponível.
    pub fn repeat(&self) -> Result<Status, String> {
        let text = {
            let core = self.lock();
            match core.state() {
                State::Disabled => return Err("A voz está desabilitada.".into()),
                State::Muted => return Err("A voz está silenciada.".into()),
                _ => {}
            }
            core.last.clone().ok_or("Não há mensagem para repetir.")?
        };
        self.say_now(text, "repeat")
    }
    /// Teste explícito pedido pela pessoa nas configurações.
    pub fn test(&self) -> Result<Status, String> {
        let text = if self.lock().settings.language.starts_with("en") {
            "BÓRAX voice reading is working."
        } else {
            "A leitura por voz do BÓRAX está funcionando."
        };
        self.say_now(text.into(), "test")
    }
    fn say_now(&self, text: String, key: &str) -> Result<Status, String> {
        let blocked = |core: &Core| matches!(core.state(), State::Disabled | State::Muted);
        if blocked(&self.lock()) {
            return Err("Habilite e retome a voz antes de ouvir.".into());
        }
        let problem = self.0.provider.check().err();
        let mut core = self.lock();
        if blocked(&core) {
            return Err("Habilite e retome a voz antes de ouvir.".into());
        }
        core.halt();
        core.queue.clear();
        core.problem = problem;
        if let Some(problem) = &core.problem {
            let problem = problem.clone();
            self.changed(core);
            return Err(problem);
        }
        let item = Utterance {
            text,
            priority: Priority::High,
            key: key.into(),
            at: Instant::now(),
        };
        core.queue.push(item, None);
        Ok(self.changed(core))
    }
    /// Limpa o erro e verifica o provider novamente.
    pub fn retry(&self) -> Status {
        let problem = self.0.provider.check().err();
        let mut core = self.lock();
        core.problem = problem;
        self.changed(core)
    }
    pub fn shutdown(&self) {
        let mut core = self.lock();
        core.shutdown = true;
        core.halt();
        core.queue.clear();
        drop(core);
        self.0.wake.notify_all();
    }

    fn run(&self) {
        loop {
            let mut core = self.lock();
            // Aguarda uma fala possível. Uma reprodução por vez.
            loop {
                if core.shutdown {
                    return;
                }
                let ready = core.settings.enabled
                    && !core.settings.muted
                    && core.speaking.is_none()
                    && core.queue.len() > 0;
                if ready {
                    break;
                }
                if core.speaking.is_some() {
                    // Acompanha o processo atual sem bloquear o controle.
                    let finished = core
                        .speaking
                        .as_mut()
                        .map(|(_, child)| child.try_wait())
                        .map(|r| match r {
                            Ok(Some(status)) => Some(status.success()),
                            Ok(None) => None,
                            Err(_) => Some(false),
                        })
                        .unwrap_or(Some(true));
                    if let Some(success) = finished {
                        core.speaking = None;
                        if !success {
                            core.problem =
                                Some("A voz do sistema encerrou inesperadamente.".into());
                        }
                        core = {
                            self.changed(core);
                            self.lock()
                        };
                        continue;
                    }
                    core = self
                        .0
                        .wake
                        .wait_timeout(core, Duration::from_millis(40))
                        .unwrap_or_else(|e| e.into_inner())
                        .0;
                } else {
                    core = self.0.wake.wait(core).unwrap_or_else(|e| e.into_inner());
                }
            }
            let Some(item) = core.queue.next(Instant::now()) else {
                self.changed(core);
                continue;
            };
            // O provider pode consultar vozes antes de falar: fora da trava.
            let options = core.settings.options();
            let generation = core.generation;
            core.starting = Some(item.priority);
            drop(core);
            let started = self.0.provider.spawn(&item.text, &options);
            let mut core = self.lock();
            core.starting = None;
            let allowed = core.generation == generation
                && !core.shutdown
                && core.settings.enabled
                && !core.settings.muted;
            match started {
                Ok(mut child) if !allowed => {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                Ok(child) => {
                    core.problem = None;
                    core.speaking = Some((item.priority, child));
                }
                Err(_) if !allowed => {}
                Err(problem) => {
                    core.problem = Some(problem);
                    core.queue.clear();
                }
            }
            self.changed(core);
        }
    }
}

// ---------------------------------------------------------------- Tauri

pub fn load(store: &crate::storage::Store) -> VoiceSettings {
    // Preferências ilegíveis voltam ao padrão seguro: voz desabilitada.
    store
        .read_value(STORE_KEY)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str::<VoiceSettings>(&raw).ok())
        .filter(|s| s.validate().is_ok())
        .unwrap_or_default()
}

fn persist(store: &crate::storage::Store, settings: &VoiceSettings) -> Result<(), String> {
    let raw = serde_json::to_string(settings).map_err(|_| "Configuração de voz inválida.")?;
    store.write_value(STORE_KEY, &raw)
}

pub fn start(app: &tauri::AppHandle, store: &crate::storage::Store) -> Voice {
    use tauri::Emitter;
    let voice = Voice::new(provider::system(), load(store));
    let handle = app.clone();
    voice.on_change(Box::new(move |status| {
        let _ = handle.emit_to("main", "voice-state", status);
    }));
    if voice.settings().enabled {
        voice.retry();
    }
    voice
}

#[tauri::command]
pub fn voice_status(voice: tauri::State<'_, Voice>) -> Status {
    voice.status()
}

#[tauri::command]
pub fn voice_settings(voice: tauri::State<'_, Voice>) -> VoiceSettings {
    voice.settings()
}

#[tauri::command]
pub fn voice_save(
    voice: tauri::State<'_, Voice>,
    store: tauri::State<'_, crate::storage::Store>,
    settings: VoiceSettings,
) -> Result<Status, String> {
    settings.validate()?;
    persist(&store, &settings)?;
    voice.apply(settings)
}

#[tauri::command]
pub async fn voice_voices(voice: tauri::State<'_, Voice>) -> Result<Vec<VoiceInfo>, String> {
    let voice = voice.inner().clone();
    tauri::async_runtime::spawn_blocking(move || voice.voices())
        .await
        .map_err(|_| "Falha ao consultar as vozes.".into())
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Enable,
    Disable,
    Mute,
    Unmute,
    Stop,
    Repeat,
    Retry,
    Test,
}

#[tauri::command]
pub fn voice_control(
    voice: tauri::State<'_, Voice>,
    store: tauri::State<'_, crate::storage::Store>,
    action: Action,
) -> Result<Status, String> {
    let mut settings = voice.settings();
    match action {
        Action::Stop => return Ok(voice.stop()),
        Action::Repeat => return voice.repeat(),
        Action::Retry => return Ok(voice.retry()),
        Action::Test => return voice.test(),
        Action::Enable => settings.enabled = true,
        Action::Disable => settings.enabled = false,
        Action::Mute => settings.muted = true,
        Action::Unmute => settings.muted = false,
    }
    // Aplica primeiro: desabilitar e silenciar valem mesmo se o disco falhar.
    let status = voice.apply(settings.clone())?;
    persist(&store, &settings)?;
    Ok(status)
}

#[cfg(test)]
mod tests;
