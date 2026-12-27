//! Janela flutuante do Device Lab: só o aparelho, sem bordas e com fundo
//! transparente. A sessão continua pertencendo à janela principal; aqui apenas
//! os quadros mudam de destino enquanto a janela existe.
use super::{emulation::Input, Lab};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering},
    Mutex,
};
use tauri::{
    ipc::Channel, AppHandle, Emitter, LogicalSize, Manager, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};

pub const LABEL: &str = "device";
/// Margem transparente para os botões e a sombra desenhada no WebView.
pub const MARGIN: f64 = 24.;
const INVALID: &str = "Aparelho inválido.";

/// Estado visual enviado pela janela principal.
#[derive(Deserialize, Serialize, Clone, Debug, PartialEq)]
pub struct View {
    pub profile: String,
    pub wide: bool,
    pub touch: bool,
    pub safe: bool,
    pub grid: bool,
    pub mode: String,
    pub skin: String,
    pub finish: u8,
    /// Tela física na orientação atual, em pixels CSS.
    pub width: u16,
    pub height: u16,
    /// Moldura de cada lado da tela, como em DeviceFrame.
    pub bezel: u16,
    /// Base do notebook: sobra lateral e altura abaixo da tampa.
    #[serde(default)]
    pub base: [u16; 2],
    /// Escala de tela escolhida no notebook, pelo índice do perfil.
    #[serde(default)]
    pub scaled: u8,
    /// Janela do navegador menor que a tela do notebook: largura e altura.
    #[serde(default)]
    pub window: Option<[u16; 2]>,
    /// Teclado virtual aberto.
    #[serde(default)]
    pub keyboard: bool,
    /// Endereço exibido na barra do navegador.
    #[serde(default)]
    pub url: String,
    pub status: String,
    pub session: u32,
    pub message: String,
}
impl View {
    /// Valida a forma do estado. O catálogo de aparelhos fica no frontend:
    /// aqui só há limites genéricos, e um aparelho novo não exige mudança.
    pub fn validate(&self) -> Result<(), String> {
        let id = !self.profile.is_empty()
            && self.profile.len() <= 32
            && self
                .profile
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        let flat = self.base == [0, 0];
        let ok = id
            && self.finish < 8
            && self.scaled < 4
            && matches!(self.skin.as_str(), "realistic" | "minimal" | "screen")
            && (self.skin == "screen") == (self.bezel == 0)
            && (self.skin != "screen" || flat)
            && (!self.wide || flat)
            && self.base.iter().all(|n| *n <= 120)
            && matches!(self.mode.as_str(), "browser" | "fullscreen")
            && matches!(self.status.as_str(), "idle" | "loading" | "ready" | "error")
            && (240..=1920).contains(&self.width)
            && (240..=1400).contains(&self.height)
            && self
                .window
                .is_none_or(|[w, h]| w <= self.width && h <= self.height && w >= 200 && h >= 150)
            && self.bezel <= 80
            && (self.url.is_empty() || super::local(&self.url).is_ok())
            && self.message.len() <= 512;
        ok.then_some(()).ok_or_else(|| INVALID.into())
    }
}
#[derive(Serialize, Clone, Debug)]
pub struct Shown {
    pub view: View,
    pub scale: f64,
    pub pinned: bool,
}
pub fn valid_scale(scale: f64) -> Result<f64, String> {
    (0.25..=1.5)
        .contains(&scale)
        .then_some(scale)
        .ok_or_else(|| "Zoom inválido.".into())
}
/// Tamanho da janela: o aparelho na escala escolhida mais a folga dos botões.
pub fn size(view: &View, scale: f64) -> (f64, f64) {
    let frame = 2. * view.bezel as f64;
    let [side, depth] = view.base.map(f64::from);
    (
        ((view.width as f64 + frame + 2. * side) * scale + 2. * MARGIN).round(),
        ((view.height as f64 + frame + depth) * scale + 2. * MARGIN).round(),
    )
}

#[derive(Default)]
pub struct Float {
    open: AtomicBool,
    /// Último quadro entregue à janela flutuante ainda sem confirmação. O
    /// Chromium só envia o próximo quadro depois dela.
    pending: AtomicU32,
    shown: Mutex<Option<Shown>>,
    last: Mutex<Option<String>>,
}
impl Float {
    pub fn clear(&self) {
        if let Ok(mut last) = self.last.lock() {
            *last = None;
        }
    }
    /// Confirma o quadro pendente uma única vez, mesmo se a janela não chegou a
    /// recebê-lo ou fechou antes de responder.
    fn release(&self, lab: &Lab) {
        let frame = self.pending.swap(0, Ordering::AcqRel);
        if frame != 0 {
            lab.ack(frame);
        }
    }
}

/// Encaminha um evento da sessão. Quadros vão para a janela flutuante quando
/// ela está aberta; o restante segue para a janela principal.
pub fn route(app: &AppHandle, event: Value, main: &Channel<Value>) -> bool {
    let float = app.state::<Float>();
    if event["kind"] == "frame" {
        if let (Ok(mut last), Some(data)) = (float.last.lock(), event["value"].as_str()) {
            *last = Some(data.to_owned());
        }
        if float.open.load(Ordering::Acquire) {
            let frame = event["frame"].as_u64().unwrap_or(0) as u32;
            float.pending.store(frame, Ordering::Release);
            // Uma falha aqui significa janela fechando; o fechamento confirma.
            let _ = app.emit_to(LABEL, "lab-frame", event);
            return true;
        }
    }
    main.send(event).is_ok()
}

fn publish(app: &AppHandle, float: &Float, update: impl FnOnce(&mut Shown)) -> Result<(), String> {
    let shown = {
        let mut guard = float.shown.lock().map_err(|_| INVALID)?;
        let shown = guard.as_mut().ok_or("Janela flutuante fechada.")?;
        update(shown);
        shown.clone()
    };
    let window = app
        .get_webview_window(LABEL)
        .ok_or("Janela flutuante fechada.")?;
    let (w, h) = size(&shown.view, shown.scale);
    window
        .set_size(LogicalSize::new(w, h))
        .map_err(|e| e.to_string())?;
    window
        .set_always_on_top(shown.pinned)
        .map_err(|e| e.to_string())?;
    app.emit_to(LABEL, "lab-float", shown)
        .map_err(|e| e.to_string())
}

/// Abre a janela ou atualiza o aparelho exibido nela.
#[tauri::command]
pub async fn lab_float(
    app: AppHandle,
    float: State<'_, Float>,
    view: View,
    scale: Option<f64>,
) -> Result<(), String> {
    view.validate()?;
    let scale = scale.map(valid_scale).transpose()?;
    if app.get_webview_window(LABEL).is_some() {
        return publish(&app, &float, |s| {
            s.view = view;
            if let Some(scale) = scale {
                s.scale = scale;
            }
        });
    }
    let scale = scale.unwrap_or(0.75);
    let (w, h) = size(&view, scale);
    *float.shown.lock().map_err(|_| INVALID)? = Some(Shown {
        view,
        scale,
        pinned: true,
    });
    let window = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Device Lab")
        .inner_size(w, h)
        .resizable(false)
        .maximizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .build()
        .map_err(|e| {
            if let Ok(mut s) = float.shown.lock() {
                *s = None;
            }
            e.to_string()
        })?;
    float.open.store(true, Ordering::Release);
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            let float = handle.state::<Float>();
            float.open.store(false, Ordering::Release);
            if let Ok(mut s) = float.shown.lock() {
                *s = None;
            }
            float.release(&handle.state::<Lab>());
            let _ = handle.emit_to("main", "lab-float-closed", ());
        }
    });
    Ok(())
}

/// Estado atual, lido pela janela flutuante ao montar.
#[tauri::command]
pub fn lab_float_state(float: State<'_, Float>) -> Option<Shown> {
    float.shown.lock().ok()?.clone()
}
#[tauri::command]
pub fn lab_float_zoom(app: AppHandle, float: State<'_, Float>, scale: f64) -> Result<(), String> {
    let scale = valid_scale(scale)?;
    publish(&app, &float, |s| s.scale = scale)
}
#[tauri::command]
pub fn lab_float_pin(app: AppHandle, float: State<'_, Float>, pinned: bool) -> Result<(), String> {
    publish(&app, &float, |s| s.pinned = pinned)
}
#[tauri::command]
pub fn lab_float_close(app: AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.close();
    }
}
/// Confirma um quadro exibido na janela flutuante.
#[tauri::command]
pub fn lab_float_ack(float: State<'_, Float>, lab: State<'_, Lab>, frame: u32) {
    if frame != 0
        && float
            .pending
            .compare_exchange(frame, 0, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    {
        lab.ack(frame);
    }
}
/// Último quadro da sessão. Quem passa a exibir a tela pede a imagem atual e
/// libera um quadro que tenha chegado antes de começar a escutar.
#[tauri::command]
pub fn lab_frame(float: State<'_, Float>, lab: State<'_, Lab>) -> Option<String> {
    float.release(&lab);
    float.last.lock().ok()?.clone()
}

impl Lab {
    fn ack(&self, frame: u32) {
        if let Ok(guard) = self.0.lock() {
            if let Some(session) = guard.iter().find(|s| s.slot == 0) {
                let _ = session
                    .tx
                    .try_send(super::Message::Action(Input::Ack { frame }));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn view() -> View {
        View {
            profile: "16-pro".into(),
            wide: false,
            touch: true,
            safe: false,
            grid: false,
            mode: "browser".into(),
            skin: "realistic".into(),
            finish: 0,
            width: 402,
            height: 874,
            bezel: 13,
            base: [0, 0],
            scaled: 0,
            window: None,
            keyboard: false,
            url: String::new(),
            status: "ready".into(),
            session: 3,
            message: String::new(),
        }
    }

    #[test]
    fn window_follows_the_device_outline() {
        // (402 + 26) × 0,5 + 48 e (874 + 26) × 0,5 + 48.
        assert_eq!(size(&view(), 0.5), (262., 498.));
        let wide = View {
            wide: true,
            width: 874,
            height: 402,
            ..view()
        };
        assert_eq!(size(&wide, 1.), (948., 476.));
        // iPad mini: (744 + 88) × 0,5 + 48 e (1133 + 88) × 0,5 + 48.
        let ipad = View {
            width: 744,
            height: 1133,
            bezel: 44,
            ..view()
        };
        assert_eq!(size(&ipad, 0.5), (464., 659.));
        // MacBook Air: (1440 + 44 + 140) × 0,5 + 48 e (900 + 44 + 30) × 0,5 + 48.
        assert_eq!(size(&macbook(), 0.5), (860., 535.));
    }

    fn macbook() -> View {
        View {
            profile: "macbook-air-m1".into(),
            touch: false,
            width: 1440,
            height: 900,
            bezel: 22,
            base: [70, 30],
            ..view()
        }
    }

    #[test]
    fn rejects_views_outside_the_registry_shape() {
        assert!(view().validate().is_ok());
        let screen = View {
            skin: "screen".into(),
            bezel: 0,
            ..view()
        };
        assert!(screen.validate().is_ok());
        assert_eq!(size(&screen, 1.), (450., 922.));
        assert!(macbook().validate().is_ok());
        // Um aparelho novo do catálogo passa sem mudar o Rust.
        assert!(View {
            profile: "surface-laptop-7".into(),
            window: Some([1024, 700]),
            url: "http://localhost:5173/app".into(),
            keyboard: true,
            scaled: 2,
            ..macbook()
        }
        .validate()
        .is_ok());
        for bad in [
            View {
                skin: "other".into(),
                ..view()
            },
            View {
                skin: "screen".into(),
                ..view()
            },
            View {
                profile: "../x".into(),
                ..view()
            },
            View {
                profile: String::new(),
                ..view()
            },
            View {
                mode: "desktop".into(),
                ..view()
            },
            View {
                status: "<b>".into(),
                ..view()
            },
            View {
                width: 4000,
                ..view()
            },
            View {
                bezel: 200,
                ..view()
            },
            View {
                wide: true,
                ..macbook()
            },
            View {
                finish: 8,
                ..macbook()
            },
            View {
                profile: "Mac Book".into(),
                ..macbook()
            },
            View {
                window: Some([1600, 800]),
                ..macbook()
            },
            View {
                url: "https://example.com/".into(),
                ..view()
            },
            View {
                skin: "screen".into(),
                bezel: 0,
                ..macbook()
            },
            View {
                message: "x".repeat(513),
                ..view()
            },
        ] {
            assert!(bad.validate().is_err(), "{bad:?}");
        }
        assert!(valid_scale(0.2).is_err());
        assert!(valid_scale(f64::NAN).is_err());
        assert_eq!(valid_scale(1.), Ok(1.));
    }
}
