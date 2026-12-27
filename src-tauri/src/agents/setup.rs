//! Instalação, atualização e login assistidos (ADR 040). O frontend escolhe
//! apenas o agente e a ação. O comando vem desta lista fechada e roda num PTY
//! visível, com o comando exibido antes da confirmação.
use super::{process, Agent};
use serde::Deserialize;
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Install,
    Update,
    Login,
}

/// Instaladores oficiais sem Node: o nativo do Claude Code e o standalone do
/// Codex, ambos em ~/.local/bin.
pub fn install_script(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => "curl -fsSL https://claude.ai/install.sh | bash",
        Agent::Codex => "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
    }
}

pub struct Plan {
    pub program: PathBuf,
    pub args: Vec<String>,
}

/// Monta o comando. `exe` é o CLI já localizado pelo Rust, nunca um caminho
/// vindo do frontend.
pub fn plan(agent: Agent, action: Action, exe: Option<PathBuf>) -> Result<Plan, String> {
    let shell = match agent {
        Agent::Claude => "/bin/bash",
        Agent::Codex => "/bin/sh",
    };
    if action == Action::Install {
        return Ok(Plan {
            program: shell.into(),
            args: vec!["-c".into(), install_script(agent).into()],
        });
    }
    let exe = exe.ok_or("Instale o agente antes de continuar.")?;
    let args: &[&str] = match (agent, action) {
        (_, Action::Update) => &["update"],
        (Agent::Claude, Action::Login) => &["auth", "login"],
        (Agent::Codex, Action::Login) => &["login"],
        (_, Action::Install) => unreachable!(),
    };
    Ok(Plan {
        program: exe,
        args: args.iter().map(|a| a.to_string()).collect(),
    })
}

pub fn resolve(agent: Agent, action: Action) -> Result<Plan, String> {
    let exe = if action == Action::Install {
        None
    } else {
        process::choose(&process::path(), agent.name()).0
    };
    plan(agent, action, exe)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn install_uses_official_scripts_without_node() {
        let p = plan(Agent::Claude, Action::Install, None).unwrap();
        assert_eq!(p.program, PathBuf::from("/bin/bash"));
        assert_eq!(p.args[1], "curl -fsSL https://claude.ai/install.sh | bash");
        let p = plan(Agent::Codex, Action::Install, None).unwrap();
        assert_eq!(p.args[1], install_script(Agent::Codex));
        assert!(!p.args[1].contains("npm"));
    }
    #[test]
    fn login_and_update_use_located_cli() {
        let exe = PathBuf::from("/fixture/bin/codex");
        let p = plan(Agent::Codex, Action::Login, Some(exe.clone())).unwrap();
        assert_eq!((p.program, p.args), (exe.clone(), vec!["login".to_owned()]));
        let p = plan(Agent::Claude, Action::Login, Some(exe.clone())).unwrap();
        assert_eq!(p.args, ["auth", "login"]);
        let p = plan(Agent::Claude, Action::Update, Some(exe)).unwrap();
        assert_eq!(p.args, ["update"]);
        assert!(plan(Agent::Claude, Action::Login, None).is_err());
    }
}
