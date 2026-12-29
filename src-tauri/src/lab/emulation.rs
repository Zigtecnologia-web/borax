use super::browser::Browser;
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize, Clone)]
pub struct Metrics {
    pub width: u16,
    pub height: u16,
    /// Physical screen, larger than the viewport when the browser bars are shown.
    #[serde(default)]
    pub sw: u16,
    #[serde(default)]
    pub sh: u16,
    pub dpr: f64,
    pub ua: String,
    pub wide: bool,
    /// false para notebooks: o navegador emula um desktop, sem rotação.
    #[serde(default = "mobile")]
    pub mobile: bool,
    pub touch: bool,
    pub top: u16,
    pub right: u16,
    pub bottom: u16,
    pub left: u16,
    #[serde(default)]
    pub env: Env,
}
fn mobile() -> bool {
    true
}

/// Condições do ambiente simuladas na página. Valores vazios ou zero mantêm o
/// padrão do navegador.
#[derive(Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Env {
    /// "", "light" ou "dark".
    pub scheme: String,
    /// prefers-reduced-motion: reduce.
    pub motion: bool,
    /// "", "4g", "3g", "slow" ou "offline".
    pub network: String,
    /// Fator de lentidão da CPU: 0 ou 1 desliga.
    pub cpu: u8,
    /// Idioma BCP 47, como pt-BR.
    pub locale: String,
    /// Fuso IANA, como America/Sao_Paulo.
    pub timezone: String,
    /// Latitude e longitude.
    pub geo: Option<[f64; 2]>,
    /// Tamanho do texto em porcentagem: 0 ou 100 mantém o padrão.
    pub font: u16,
}
/// Perfis de rede: latência em ms e banda em bytes por segundo, como os do
/// DevTools do Chrome.
pub struct Network {
    pub offline: bool,
    pub latency: f64,
    pub down: f64,
    pub up: f64,
}
impl Env {
    pub fn validate(&self) -> bool {
        let locale = self.locale.is_empty()
            || self.locale.len() <= 12 && {
                let mut parts = self.locale.split('-');
                parts.next().is_some_and(|l| {
                    (2..=3).contains(&l.len()) && l.bytes().all(|b| b.is_ascii_lowercase())
                }) && parts.all(|p| {
                    (2..=4).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_alphanumeric())
                })
            };
        let timezone = self.timezone.is_empty()
            || self.timezone.len() <= 64
                && !self.timezone.starts_with('/')
                && !self.timezone.contains("..")
                && self
                    .timezone
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"/_+-".contains(&b));
        let geo = self.geo.is_none_or(|[lat, lon]| {
            (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon)
        });
        matches!(self.scheme.as_str(), "" | "light" | "dark")
            && matches!(self.network.as_str(), "" | "4g" | "3g" | "slow" | "offline")
            && self.cpu <= 20
            && (self.font == 0 || (50..=300).contains(&self.font))
            && locale
            && timezone
            && geo
    }
    pub fn network(&self) -> Option<Network> {
        let (offline, latency, down, up) = match self.network.as_str() {
            "4g" => (false, 150., 9_000., 1_500.),
            "3g" => (false, 562.5, 1_600., 750.),
            "slow" => (false, 2_000., 400., 400.),
            "offline" => (true, 0., 0., 0.),
            _ => return None,
        };
        // Kbps → bytes por segundo, com a perda de 10% usada pelo DevTools.
        let bytes = |kbps: f64| kbps * 1000. / 8. * 0.9;
        Some(Network {
            offline,
            latency,
            down: bytes(down),
            up: bytes(up),
        })
    }
    pub fn font(&self) -> f64 {
        if self.font == 0 {
            1.
        } else {
            self.font as f64 / 100.
        }
    }
}

impl Metrics {
    pub fn validate(&self) -> Result<(), String> {
        let (w, h) = if self.wide {
            (self.height, self.width)
        } else {
            (self.width, self.height)
        };
        let shape = if self.mobile {
            // Do menor celular, inclusive com o teclado aberto, ao iPad de 13
            // polegadas em pixels CSS.
            (120..=1024).contains(&w) && (120..=1400).contains(&h)
        } else {
            // Notebooks de 1024 × 600 a 1920 × 1200, sempre deitados. A janela
            // do navegador pode ser menor que a tela.
            !self.wide
                && (320..=1920).contains(&w)
                && (200..=1200).contains(&h)
                && (self.sw, self.sh) != (0, 0)
                && (1024..=1920).contains(&self.sw)
                && (600..=1200).contains(&self.sh)
                && self.sw > self.sh
        };
        let limit = if self.mobile { 1400 } else { 1920 };
        if !shape
            || !(1.0..=4.0).contains(&self.dpr)
            || (self.sw, self.sh) != (0, 0)
                && (self.sw < self.width
                    || self.sh < self.height
                    || self.sw > limit
                    || self.sh > limit)
            || self.ua.is_empty()
            || self.ua.len() > 512
            || !self.ua.bytes().all(|b| (32..127).contains(&b))
            || [self.top, self.right, self.bottom, self.left]
                .iter()
                .any(|n| *n > 100)
            || !self.env.validate()
        {
            return Err("Perfil inválido.".into());
        }
        Ok(())
    }
    /// navigator.platform correspondente ao User-Agent.
    pub fn platform(&self) -> &'static str {
        if self.ua.contains("iPhone") {
            "iPhone"
        } else if self.ua.contains("Macintosh") {
            "MacIntel"
        } else if self.ua.contains("Windows") {
            "Win32"
        } else {
            "Linux armv8l"
        }
    }
    /// Aplica o perfil. Devolve a última chamada, que confirma o perfil antes
    /// da navegação, e as chamadas cujo erro vira só um aviso.
    pub fn apply(&self, b: &mut Browser, origin: &str) -> Result<(u64, Vec<u64>), String> {
        self.validate()?;
        let orientation = if !self.mobile {
            json!({"type":"landscapePrimary","angle":0})
        } else if self.wide {
            json!({"type":"landscapePrimary","angle":90})
        } else {
            json!({"type":"portraitPrimary","angle":0})
        };
        b.call("Emulation.setDeviceMetricsOverride",json!({"width":self.width,"height":self.height,"screenWidth":self.sw.max(self.width),"screenHeight":self.sh.max(self.height),"deviceScaleFactor":self.dpr,"mobile":self.mobile,"screenOrientation":orientation}))?;
        let mut agent = json!({"userAgent":self.ua,"platform":self.platform()});
        if !self.env.locale.is_empty() {
            agent["acceptLanguage"] = json!(self.env.locale);
        }
        b.call("Emulation.setUserAgentOverride", agent)?;
        // Aparelhos reais informam cinco toques; o iPad depende disso para se
        // diferenciar de um Mac. Um notebook sem toque simulado fica sem toques.
        b.call(
            "Emulation.setTouchEmulationEnabled",
            json!({"enabled":self.touch,"maxTouchPoints":5}),
        )?;
        let soft = self.apply_env(b, origin)?;
        let safe = b.call("Emulation.setSafeAreaInsetsOverride",json!({"insets":{"top":self.top,"right":self.right,"bottom":self.bottom,"left":self.left}}))?;
        Ok((safe, soft))
    }
    fn apply_env(&self, b: &mut Browser, origin: &str) -> Result<Vec<u64>, String> {
        let e = &self.env;
        let mut soft = Vec::new();
        soft.push(b.call(
            "Emulation.setEmulatedMedia",
            json!({"features":[
                {"name":"prefers-color-scheme","value":e.scheme},
                {"name":"prefers-reduced-motion","value":if e.motion {"reduce"} else {""}},
            ]}),
        )?);
        let net = e.network();
        soft.push(b.call(
            "Network.emulateNetworkConditions",
            match &net {
                Some(n) => json!({"offline":n.offline,"latency":n.latency,"downloadThroughput":n.down,"uploadThroughput":n.up}),
                None => json!({"offline":false,"latency":0,"downloadThroughput":-1,"uploadThroughput":-1}),
            },
        )?);
        soft.push(b.call(
            "Emulation.setCPUThrottlingRate",
            json!({"rate":e.cpu.max(1)}),
        )?);
        // Uma substituição de idioma ativa recusa outra: limpa antes.
        soft.push(b.call("Emulation.setLocaleOverride", json!({}))?);
        if !e.locale.is_empty() {
            soft.push(b.call("Emulation.setLocaleOverride", json!({"locale":e.locale}))?);
        }
        soft.push(b.call(
            "Emulation.setTimezoneOverride",
            json!({"timezoneId":e.timezone}),
        )?);
        match e.geo {
            Some([latitude, longitude]) => {
                soft.push(b.call(
                    "Browser.grantPermissions",
                    json!({"origin":origin,"permissions":["geolocation"]}),
                )?);
                soft.push(b.call(
                    "Emulation.setGeolocationOverride",
                    json!({"latitude":latitude,"longitude":longitude,"accuracy":50}),
                )?);
            }
            None => soft.push(b.call("Emulation.clearGeolocationOverride", json!({}))?),
        }
        let f = e.font();
        soft.push(b.call(
            "Page.setFontSizes",
            json!({"fontSizes":{"standard":(16. * f).round(),"fixed":(13. * f).round()}}),
        )?);
        Ok(soft)
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Input {
    Pointer {
        phase: String,
        x: f64,
        y: f64,
        pressed: bool,
    },
    Wheel {
        x: f64,
        y: f64,
        dx: f64,
        dy: f64,
    },
    Key {
        key: String,
        down: bool,
        modifiers: u8,
    },
    Text {
        text: String,
    },
    Resize {
        metrics: Metrics,
    },
    /// Abre outra página da mesma origem, como ao espelhar a navegação.
    Navigate {
        url: String,
    },
    /// Rola o documento até a fração indicada da altura, de 0 a 1.
    ScrollTo {
        fraction: f64,
    },
    Reload,
    Capture,
    /// Liga ou pausa a transmissão sem encerrar a sessão.
    Screencast {
        on: bool,
    },
    Ack {
        frame: u32,
    },
}

impl Input {
    pub fn dispatch(self, b: &mut Browser, m: &Metrics) -> Result<(), String> {
        match self {
            Self::Pointer {
                phase,
                x,
                y,
                pressed,
            } if (0.0..=m.width as f64).contains(&x) && (0.0..=m.height as f64).contains(&y) => {
                let (touch, mouse) = match phase.as_str() {
                    "down" => ("touchStart", "mousePressed"),
                    "move" => ("touchMove", "mouseMoved"),
                    "up" => ("touchEnd", "mouseReleased"),
                    _ => return Ok(()),
                };
                if m.touch {
                    if pressed || phase == "up" {
                        let points = if phase == "up" {
                            json!([])
                        } else {
                            json!([{"x":x,"y":y}])
                        };
                        b.call(
                            "Input.dispatchTouchEvent",
                            json!({"type":touch,"touchPoints":points}),
                        )?;
                    }
                } else {
                    b.call("Input.dispatchMouseEvent",json!({"type":mouse,"x":x,"y":y,"buttons":u8::from(pressed),"button":if phase=="move"&&!pressed{"none"}else{"left"},"clickCount":u8::from(phase!="move")}))?;
                }
            }
            Self::Wheel { x, y, dx, dy } if [x, y, dx, dy].iter().all(|n| n.abs() <= 10000.) => {
                b.call(
                    "Input.dispatchMouseEvent",
                    json!({"type":"mouseWheel","x":x,"y":y,"deltaX":dx,"deltaY":dy}),
                )?;
            }
            Self::Key {
                key,
                down,
                modifiers,
            } if key.len() <= 32 && modifiers < 16 => {
                let code = key_code(&key);
                let text = key_text(&key, down, modifiers);
                b.call("Input.dispatchKeyEvent",json!({"type":if down{"keyDown"}else{"keyUp"},"key":key,"text":text,"windowsVirtualKeyCode":code,"modifiers":modifiers}))?;
            }
            Self::Text { text } if text.len() <= 65536 => {
                b.call("Input.insertText", json!({"text":text}))?;
            }
            Self::ScrollTo { fraction } if (0.0..=1.0).contains(&fraction) => {
                b.call(
                    "Runtime.evaluate",
                    json!({"expression":scroll_to(fraction)}),
                )?;
            }
            Self::Ack { frame } => {
                b.call("Page.screencastFrameAck", json!({"sessionId":frame}))?;
            }
            _ => {}
        }
        Ok(())
    }
}

/// Script que rola o documento até a fração indicada da altura rolável.
pub fn scroll_to(fraction: f64) -> String {
    format!(
        "(()=>{{const e=document.scrollingElement||document.documentElement;scrollTo(0,(e.scrollHeight-innerHeight)*{fraction})}})()"
    )
}

/// Instalado em cada documento. Informa ao Lab o foco em campos de texto, para
/// o teclado virtual, e a fração rolada, para espelhar a rolagem. Só envia
/// mudanças, e a rolagem no máximo a cada 100 ms.
pub const AGENT: &str = r#"(()=>{const send=(v)=>{try{globalThis.__borax&&globalThis.__borax(v)}catch{}};let focus='';const editable=(e)=>!!e&&(e.isContentEditable||e.tagName==='TEXTAREA'||e.tagName==='SELECT'||e.tagName==='INPUT'&&!/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/i.test(e.type||''));const f=()=>{const v=editable(document.activeElement)?'f1':'f0';if(v!==focus){focus=v;send(v)}};addEventListener('focusin',f,true);addEventListener('focusout',()=>setTimeout(f,0),true);let last=-1,timer=0;addEventListener('scroll',()=>{if(timer)return;timer=setTimeout(()=>{timer=0;const e=document.scrollingElement||document.documentElement;const max=e.scrollHeight-innerHeight;const v=max>0?Math.round(Math.min(1,Math.max(0,scrollY/max))*1000)/1000:0;if(v!==last){last=v;send('s'+v)}},100)},{passive:true,capture:true})})()"#;

/// Código de tecla virtual usado pelos dois motores.
pub fn key_code(key: &str) -> u8 {
    match key {
        "Enter" => 13,
        "Backspace" => 8,
        "Tab" => 9,
        "Escape" => 27,
        "Delete" => 46,
        "ArrowLeft" => 37,
        "ArrowUp" => 38,
        "ArrowRight" => 39,
        "ArrowDown" => 40,
        "Home" => 36,
        "End" => 35,
        "PageDown" => 34,
        "PageUp" => 33,
        // O código ASCII da pontuação coincide com o de outras teclas: o do ponto
        // é o de Delete, e apagaria em vez de digitar.
        "." => 190,
        "," => 188,
        "-" => 189,
        "/" => 191,
        ";" => 186,
        "=" => 187,
        " " => 32,
        _ if key.len() == 1 && key.as_bytes()[0].is_ascii_alphanumeric() => {
            key.as_bytes()[0].to_ascii_uppercase()
        }
        _ => 0,
    }
}
/// Texto inserido por uma tecla: nada ao soltar nem com Alt, Ctrl ou Cmd.
pub fn key_text(key: &str, down: bool, modifiers: u8) -> &str {
    if !down || modifiers & 7 != 0 {
        ""
    } else if key == "Enter" {
        "\r"
    } else if key.chars().count() == 1 {
        key
    } else {
        ""
    }
}
