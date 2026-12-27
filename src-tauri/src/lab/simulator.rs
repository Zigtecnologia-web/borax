//! Abre a aplicação no Safari do Simulador do iOS, que vem com o Xcode. É o
//! Safari real do iPhone e do iPad, fora do Device Lab.
use serde_json::Value;
use std::process::{Command, Stdio};

const XCRUN: &str = "/usr/bin/xcrun";
const MISSING: &str =
    "O Simulador do iOS requer o Xcode completo, com um simulador de iPhone ou iPad.";
const FAILED: &str = "Não foi possível abrir o Simulador do iOS.";

fn xcrun(args: &[&str]) -> Option<Vec<u8>> {
    let out = Command::new(XCRUN)
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    out.status.success().then_some(out.stdout)
}

/// Escolhe o simulador: o do modelo pedido, ligado de preferência; senão um
/// ligado; senão o primeiro iPhone. Devolve o identificador e se está ligado.
pub fn pick(list: &Value, name: &str) -> Option<(String, bool)> {
    let mut devices: Vec<(&str, &str, bool, &str)> = Vec::new();
    for (runtime, entries) in list["devices"].as_object()? {
        if !runtime.contains("iOS") {
            continue;
        }
        for d in entries.as_array().into_iter().flatten() {
            if d["isAvailable"] == false {
                continue;
            }
            if let (Some(udid), Some(model)) = (d["udid"].as_str(), d["name"].as_str()) {
                devices.push((udid, model, d["state"] == "Booted", runtime.as_str()));
            }
        }
    }
    // Runtime mais novo primeiro, ligado antes de desligado.
    devices.sort_by(|a, b| b.3.cmp(a.3).then(b.2.cmp(&a.2)));
    let named =
        |d: &&(&str, &str, bool, &str)| d.1 == name || d.1.starts_with(&format!("{name} ("));
    devices
        .iter()
        .filter(named)
        .find(|d| d.2)
        .or_else(|| devices.iter().find(named))
        .or_else(|| devices.iter().find(|d| d.2))
        .or_else(|| devices.iter().find(|d| d.1.starts_with("iPhone")))
        .map(|d| (d.0.to_owned(), d.2))
}

/// Indica se o Xcode e o simctl estão disponíveis.
#[tauri::command]
pub async fn lab_simulator_ready() -> bool {
    tauri::async_runtime::spawn_blocking(|| xcrun(&["--find", "simctl"]).is_some())
        .await
        .unwrap_or(false)
}

/// Abre a URL local no Safari do simulador do modelo escolhido.
#[tauri::command]
pub async fn lab_open_simulator(address: String, device: String) -> Result<(), String> {
    let url = super::local(&address)?;
    if device.len() > 64
        || !device
            .chars()
            .all(|c| c.is_alphanumeric() || " ().-".contains(c))
    {
        return Err(FAILED.into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let list = xcrun(&["simctl", "list", "devices", "available", "-j"]).ok_or(MISSING)?;
        let list: Value = serde_json::from_slice(&list).map_err(|_| FAILED)?;
        let (udid, booted) = pick(&list, &device).ok_or(MISSING)?;
        if !booted {
            // Pode falhar se outro processo ligou o simulador no meio tempo.
            let _ = xcrun(&["simctl", "boot", &udid]);
        }
        let _ = Command::new("/usr/bin/open")
            .args(["-a", "Simulator"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        xcrun(&["simctl", "openurl", &udid, url.as_str()])
            .map(|_| ())
            .ok_or_else(|| FAILED.to_owned())
    })
    .await
    .map_err(|_| FAILED.to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn prefers_the_booted_simulator_of_the_chosen_model() {
        let list = json!({"devices":{
            "com.apple.CoreSimulator.SimRuntime.iOS-17-5":[
                {"udid":"old","name":"iPhone 16 Pro","state":"Booted","isAvailable":true}],
            "com.apple.CoreSimulator.SimRuntime.iOS-18-2":[
                {"udid":"a","name":"iPhone 16 Pro","state":"Shutdown","isAvailable":true},
                {"udid":"b","name":"iPhone 16","state":"Booted","isAvailable":true},
                {"udid":"c","name":"iPad mini (A17 Pro)","state":"Shutdown","isAvailable":true},
                {"udid":"x","name":"iPhone 16 Pro","state":"Shutdown","isAvailable":false}],
            "com.apple.CoreSimulator.SimRuntime.watchOS-11-0":[
                {"udid":"w","name":"Apple Watch","state":"Booted","isAvailable":true}]
        }});
        assert_eq!(pick(&list, "iPhone 16 Pro"), Some(("old".into(), true)));
        assert_eq!(pick(&list, "iPad mini"), Some(("c".into(), false)));
        assert_eq!(pick(&list, "Galaxy S25"), Some(("b".into(), true)));
        assert_eq!(pick(&json!({"devices":{}}), "iPhone 16"), None);
    }
}
