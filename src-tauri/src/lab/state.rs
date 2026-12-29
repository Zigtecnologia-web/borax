//! Estado de login levado de uma sessão do Device Lab para a seguinte: cookies,
//! localStorage e sessionStorage da aplicação. Cada sessão usa um navegador com
//! perfil temporário; sem isso, comparar aparelhos ou trocar de motor abriria a
//! aplicação deslogada. Fica só na memória, nunca em disco nem no log.
use super::{emulation::Input, Message};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, Sender, SyncSender},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

/// Espera máxima por uma cópia: uma página travada não segura o Lab.
pub const WAIT: Duration = Duration::from_millis(500);

/// Lê o armazenamento da página. A origem confirma de quem são os dados.
pub const READ: &str = "JSON.stringify({origin:location.origin,local:Object.entries(localStorage),session:Object.entries(sessionStorage)})";

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Cookie {
    pub name: String,
    pub value: String,
    pub domain: String,
    pub path: String,
    /// Segundos desde 1970; negativo para cookies de sessão.
    #[serde(default = "never")]
    pub expires: f64,
    #[serde(default)]
    pub http_only: bool,
    #[serde(default)]
    pub secure: bool,
    #[serde(default)]
    pub same_site: Option<String>,
}
fn never() -> f64 {
    -1.
}
impl Cookie {
    /// Parâmetros de Network.setCookie. Um cookie sem ponto no domínio vale só
    /// para o host: vai pela URL, sem domínio.
    pub fn chromium(&self) -> Value {
        let scheme = if self.secure { "https" } else { "http" };
        let host = self.domain.trim_start_matches('.');
        let mut v = json!({
            "name":self.name,"value":self.value,"path":self.path,
            "url":format!("{scheme}://{host}{}", self.path),
            "httpOnly":self.http_only,"secure":self.secure,
        });
        if self.domain.starts_with('.') {
            v["domain"] = json!(self.domain);
        }
        if self.expires >= 0. {
            v["expires"] = json!(self.expires);
        }
        // O WebKit informa None para cookies sem SameSite; sem Secure, o Chromium
        // recusaria esse valor.
        if let Some(s) = self
            .same_site
            .as_ref()
            .filter(|s| self.secure || *s != "None")
        {
            v["sameSite"] = json!(s);
        }
        v
    }
    /// Item de Playwright.setCookies, com a validade em milissegundos.
    pub fn webkit(&self) -> Value {
        let mut v = json!({
            "name":self.name,"value":self.value,"domain":self.domain,"path":self.path,
            "httpOnly":self.http_only,"secure":self.secure,
        });
        if self.expires >= 0. {
            v["expires"] = json!(self.expires * 1000.);
        } else {
            v["session"] = json!(true);
            v["expires"] = json!(-1);
        }
        v["sameSite"] = json!(self.same_site.as_deref().unwrap_or("None"));
        v
    }
}

#[derive(Clone, Deserialize)]
struct Storage {
    origin: String,
    local: Vec<(String, String)>,
    session: Vec<(String, String)>,
}
#[derive(Clone)]
struct Saved {
    used: Instant,
    cookies: Vec<Cookie>,
    storage: Storage,
}

/// Projeto e origem: projetos na mesma porta não dividem o login.
type Key = (Option<i64>, String);
/// Último estado de cada aplicação, compartilhado entre as sessões.
#[derive(Clone, Default)]
pub struct Jar(Arc<Mutex<HashMap<Key, Saved>>>);
impl Jar {
    pub fn clear(&self) {
        if let Ok(mut jar) = self.0.lock() {
            jar.clear();
        }
    }
}

/// Pede às sessões abertas que guardem o estado e espera até WAIT.
pub fn collect(others: Vec<SyncSender<Message>>) {
    let (reply, done) = mpsc::channel();
    for tx in others {
        let _ = tx.try_send(Message::Save(reply.clone()));
    }
    drop(reply);
    // Ninguém responde: cada sessão solta a sua ponta ao terminar.
    let _ = done.recv_timeout(WAIT);
}

struct Pending {
    cookies_id: u64,
    storage_id: u64,
    cookies: Option<Vec<Cookie>>,
    storage: Option<Storage>,
    _replies: Vec<Sender<()>>,
}

/// Lado de uma sessão: restaura o estado ao abrir e o guarda ao encerrar.
pub struct Keeper {
    jar: Jar,
    key: Key,
    origin: String,
    /// Último uso da pessoa. Entre sessões paralelas, vale a usada por último.
    used: Instant,
    restore: Option<Saved>,
    /// Verdadeiro depois que a aplicação abriu; antes não há o que guardar.
    opened: Arc<AtomicBool>,
    pending: Option<Pending>,
}
impl Keeper {
    pub fn new(jar: Jar, project: Option<i64>, origin: String, opened: Arc<AtomicBool>) -> Self {
        let key = (project, origin.clone());
        let restore = jar.0.lock().ok().and_then(|j| j.get(&key).cloned());
        Self {
            used: restore.as_ref().map_or_else(Instant::now, |s| s.used),
            jar,
            key,
            origin,
            restore,
            opened,
            pending: None,
        }
    }
    pub fn cookies(&self) -> &[Cookie] {
        self.restore.as_ref().map_or(&[], |s| &s.cookies)
    }
    /// Script que repõe o armazenamento no primeiro documento da aplicação.
    pub fn script(&self) -> Option<String> {
        let s = &self.restore.as_ref()?.storage;
        let data = json!([self.origin, s.local, s.session]);
        Some(format!(
            "(()=>{{const [o,l,s]={data};if(window!==top||location.origin!==o)return;try{{for(const [k,v] of l)localStorage.setItem(k,v);for(const [k,v] of s)sessionStorage.setItem(k,v)}}catch{{}}}})()"
        ))
    }
    /// Informa a navegação da página. Devolve true na primeira abertura da
    /// aplicação, quando o script de reposição deve sair: num documento
    /// seguinte ele desfaria um logout.
    pub fn navigated(&self, url: &str) -> bool {
        url::Url::parse(url).is_ok_and(|u| u.origin().ascii_serialization() == self.origin)
            && !self.opened.swap(true, Ordering::AcqRel)
    }
    pub fn opened(&self) -> bool {
        self.opened.load(Ordering::Acquire)
    }
    pub fn input(&mut self, input: &Input) {
        if match input {
            Input::Pointer { phase, .. } => phase != "move",
            Input::Key { .. } | Input::Text { .. } => true,
            _ => false,
        } {
            self.used = Instant::now();
        }
    }
    /// Registra as duas chamadas de leitura feitas pelo motor.
    pub fn begin(&mut self, cookies_id: u64, storage_id: u64, reply: Option<Sender<()>>) {
        let mut replies = self.pending.take().map_or_else(Vec::new, |p| p._replies);
        replies.extend(reply);
        self.pending = Some(Pending {
            cookies_id,
            storage_id,
            cookies: None,
            storage: None,
            _replies: replies,
        });
    }
    /// Resposta com os cookies; `unit` converte a validade para segundos.
    pub fn got_cookies(&mut self, id: u64, result: &Value, unit: f64) -> bool {
        let Some(p) = self.pending.as_mut().filter(|p| p.cookies_id == id) else {
            return false;
        };
        let Some(list) = result["cookies"].as_array() else {
            self.pending = None;
            return true;
        };
        p.cookies = Some(
            list.iter()
                .filter_map(|c| serde_json::from_value::<Cookie>(c.clone()).ok())
                .map(|mut c| {
                    if c.expires >= 0. {
                        c.expires /= unit;
                    }
                    c
                })
                .collect(),
        );
        self.finish();
        true
    }
    pub fn got_storage(&mut self, id: u64, result: &Value) -> bool {
        let Some(p) = self.pending.as_mut().filter(|p| p.storage_id == id) else {
            return false;
        };
        let storage = result["result"]["value"]
            .as_str()
            .and_then(|s| serde_json::from_str::<Storage>(s).ok())
            .filter(|s| s.origin == self.origin);
        if storage.is_none() {
            self.pending = None;
            return true;
        }
        p.storage = storage;
        self.finish();
        true
    }
    fn finish(&mut self) {
        let Some(p) = self
            .pending
            .take_if(|p| p.cookies.is_some() && p.storage.is_some())
        else {
            return;
        };
        let (Some(cookies), Some(storage)) = (p.cookies, p.storage) else {
            return;
        };
        if let Ok(mut jar) = self.jar.0.lock() {
            if jar.get(&self.key).is_none_or(|s| s.used <= self.used) {
                jar.insert(
                    self.key.clone(),
                    Saved {
                        used: self.used,
                        cookies,
                        storage,
                    },
                );
            }
        }
    }
    /// Consome as respostas até completar a cópia final.
    pub fn drain(&mut self, rx: &Receiver<Message>, mut offer: impl FnMut(&mut Self, &Value)) {
        let until = Instant::now() + WAIT;
        while self.pending.is_some() {
            match rx.recv_timeout(until.saturating_duration_since(Instant::now())) {
                Ok(Message::Event(event)) => offer(self, &event),
                Ok(_) => {}
                Err(_) => return,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGIN: &str = "http://localhost:5173";
    fn keeper(jar: &Jar) -> Keeper {
        Keeper::new(jar.clone(), Some(1), ORIGIN.into(), Default::default())
    }
    fn save(k: &mut Keeper, token: &str, origin: &str) {
        k.begin(1, 1, None);
        assert!(!k.got_cookies(9, &json!({}), 1.));
        assert!(k.got_cookies(
            1,
            &json!({"cookies":[{"name":"sid","value":token,"domain":"localhost","path":"/","expires":2000.,"httpOnly":true}]}),
            1000.
        ));
        let value =
            json!({"origin":origin,"local":[["token",token]],"session":[["s","1"]]}).to_string();
        assert!(k.got_storage(1, &json!({"result":{"value":value}})));
    }

    #[test]
    fn carries_state_and_prefers_the_session_used_last() {
        let jar = Jar::default();
        let mut first = keeper(&jar);
        assert!(first.script().is_none() && first.cookies().is_empty());
        save(&mut first, "a", ORIGIN);
        // Duas sessões paralelas herdam o estado; só a segunda é usada.
        let (mut idle, mut active) = (keeper(&jar), keeper(&jar));
        assert_eq!(idle.cookies()[0].value, "a");
        assert_eq!(idle.cookies()[0].expires, 2.);
        std::thread::sleep(Duration::from_millis(2));
        active.input(&Input::Text { text: "x".into() });
        save(&mut active, "b", ORIGIN);
        save(&mut idle, "velho", ORIGIN);
        let next = keeper(&jar);
        assert_eq!(next.cookies()[0].value, "b");
        assert!(next.script().unwrap().contains(r#"["token","b"]"#));
        // Outra origem ou projeto não recebe nada, e encerrar apaga tudo.
        let other = Keeper::new(
            jar.clone(),
            Some(1),
            "http://localhost:3000".into(),
            Default::default(),
        );
        assert!(other.script().is_none());
        let project = Keeper::new(jar.clone(), Some(2), ORIGIN.into(), Default::default());
        assert!(project.script().is_none());
        jar.clear();
        assert!(keeper(&jar).script().is_none());
    }

    #[test]
    fn ignores_failed_or_foreign_reads() {
        let jar = Jar::default();
        let mut k = keeper(&jar);
        save(&mut k, "x", "null");
        k.begin(3, 4, None);
        assert!(k.got_cookies(3, &Value::Null, 1.));
        assert!(!k.got_storage(4, &Value::Null));
        assert!(keeper(&jar).script().is_none());
    }

    #[test]
    fn restores_only_in_the_first_document_of_the_application() {
        let k = keeper(&Jar::default());
        assert!(!k.navigated("about:blank") && !k.opened());
        assert!(k.navigated("http://localhost:5173/login"));
        assert!(!k.navigated("http://localhost:5173/"));
    }

    #[test]
    fn host_cookies_stay_on_the_host() {
        let mut c: Cookie = serde_json::from_value(
            json!({"name":"a","value":"b","domain":"localhost","path":"/x","secure":true}),
        )
        .unwrap();
        let v = c.chromium();
        assert_eq!(v["url"], "https://localhost/x");
        assert!(v["domain"].is_null() && v["expires"].is_null());
        assert_eq!(c.webkit()["session"], true);
        assert_eq!(c.webkit()["sameSite"], "None");
        c.same_site = Some("None".into());
        assert_eq!(c.chromium()["sameSite"], "None");
        c.secure = false;
        assert!(c.chromium()["sameSite"].is_null());
        c.domain = ".app.localhost".into();
        c.expires = 5.;
        assert_eq!(c.chromium()["domain"], ".app.localhost");
        assert_eq!(c.webkit()["expires"], 5000.);
    }
}
