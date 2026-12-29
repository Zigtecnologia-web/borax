//! Diferenças entre macOS, Linux e Windows usadas pelo Device Lab e pelo MCP:
//! pastas do usuário, ambiente mínimo, sorteio seguro e processos encerrados
//! junto com os filhos (ADR 111).
use std::{
    ffi::OsString,
    io,
    path::PathBuf,
    process::{Child, Command},
};

/// Pasta pessoal. O Windows não define HOME fora de shells como o Git Bash.
pub fn home() -> Option<PathBuf> {
    ["HOME", "USERPROFILE"]
        .iter()
        .take(if cfg!(windows) { 2 } else { 1 })
        .filter_map(|key| std::env::var_os(key).map(PathBuf::from))
        .find(|p| p.is_absolute())
}

/// Raiz dos caches do usuário, a mesma usada pelo Playwright em cada sistema.
pub fn cache() -> Option<PathBuf> {
    let var = |key: &str| {
        std::env::var_os(key)
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
    };
    if cfg!(target_os = "macos") {
        Some(home()?.join("Library/Caches"))
    } else if cfg!(windows) {
        var("LOCALAPPDATA").or_else(|| Some(home()?.join("AppData").join("Local")))
    } else {
        var("XDG_CACHE_HOME").or_else(|| Some(home()?.join(".cache")))
    }
}

/// Variáveis sem as quais um processo do Windows não abre soquetes nem acha
/// as bibliotecas do sistema. Nenhuma traz segredo. Vazio nos demais.
pub fn system_env() -> Vec<(&'static str, OsString)> {
    if !cfg!(windows) {
        return vec![];
    }
    [
        "SystemRoot",
        "SystemDrive",
        "windir",
        "ComSpec",
        "PATHEXT",
        "ProgramData",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "NUMBER_OF_PROCESSORS",
        "PROCESSOR_ARCHITECTURE",
    ]
    .into_iter()
    .filter_map(|key| Some((key, std::env::var_os(key)?)))
    .collect()
}

/// Bytes do gerador seguro do sistema.
#[cfg(unix)]
pub fn random(bytes: &mut [u8]) -> io::Result<()> {
    use std::io::Read;
    std::fs::File::open("/dev/urandom")?.read_exact(bytes)
}
#[cfg(windows)]
pub fn random(bytes: &mut [u8]) -> io::Result<()> {
    use windows_sys::Win32::Security::Cryptography::{
        BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
    };
    // SAFETY: ponteiro e tamanho vêm da mesma fatia, válida durante a chamada.
    let status = unsafe {
        BCryptGenRandom(
            std::ptr::null_mut(),
            bytes.as_mut_ptr(),
            bytes.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status == 0 {
        Ok(())
    } else {
        Err(io::Error::other("BCryptGenRandom"))
    }
}
/// Texto hexadecimal com `N` bytes sorteados.
pub fn token<const N: usize>() -> io::Result<String> {
    use std::fmt::Write;
    let mut bytes = [0u8; N];
    random(&mut bytes)?;
    Ok(bytes.iter().fold(String::new(), |mut s, b| {
        let _ = write!(s, "{b:02x}");
        s
    }))
}

/// Processo iniciado com um grupo só dele. Ao sair de escopo, encerra o
/// processo e todos os descendentes, nunca os de outro programa.
pub struct Tree {
    child: Child,
    #[cfg(windows)]
    job: win::Handle,
}

#[cfg(unix)]
impl Tree {
    pub fn spawn(mut cmd: Command) -> io::Result<Self> {
        use std::os::unix::process::CommandExt;
        Ok(Self {
            child: cmd.process_group(0).spawn()?,
        })
    }
    fn kill(&mut self) {
        // SAFETY: o grupo foi criado em spawn e o líder ainda não foi colhido.
        unsafe {
            libc::kill(-(self.child.id() as i32), libc::SIGKILL);
        }
    }
}

#[cfg(windows)]
impl Tree {
    /// O processo nasce suspenso e só roda dentro do Job Object. Assim nenhum
    /// filho escapa do encerramento.
    pub fn spawn(mut cmd: Command) -> io::Result<Self> {
        use std::os::windows::process::CommandExt;
        use windows_sys::Win32::System::Threading::{CREATE_NO_WINDOW, CREATE_SUSPENDED};
        let job = win::job()?;
        let child = cmd
            .creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED)
            .spawn()?;
        let mut tree = Self { child, job };
        if let Err(e) = win::adopt(&tree.job, &tree.child) {
            // Fora do Job, o encerramento do grupo não o alcançaria.
            let _ = tree.child.kill();
            return Err(e);
        }
        Ok(tree)
    }
    fn kill(&mut self) {
        // SAFETY: o Job é desta instância e continua aberto.
        unsafe {
            windows_sys::Win32::System::JobObjects::TerminateJobObject(self.job.raw(), 1);
        }
        // Os filhos terminam em seguida. Quem apaga o perfil precisa que eles
        // já tenham soltado os arquivos.
        for _ in 0..80 {
            if win::empty(&self.job) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
    }
}

impl Drop for Tree {
    fn drop(&mut self) {
        self.kill();
        let _ = self.child.wait();
    }
}

#[cfg(windows)]
pub mod win {
    use std::{
        io,
        os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::Child,
    };
    use windows_sys::Win32::{
        Foundation::{SetHandleInformation, HANDLE, HANDLE_FLAG_INHERIT, INVALID_HANDLE_VALUE},
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD,
                THREADENTRY32,
            },
            JobObjects::{
                AssignProcessToJobObject, CreateJobObjectW, JobObjectBasicAccountingInformation,
                JobObjectExtendedLimitInformation, QueryInformationJobObject,
                SetInformationJobObject, JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,
                JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            },
            Pipes::CreatePipe,
            Threading::{OpenThread, ResumeThread, THREAD_SUSPEND_RESUME},
        },
    };

    pub struct Handle(OwnedHandle);
    impl Handle {
        pub fn raw(&self) -> HANDLE {
            self.0.as_raw_handle()
        }
        /// Entrega o handle como arquivo, para leitura ou escrita comuns.
        pub fn file(self) -> std::fs::File {
            self.0.into()
        }
        /// Permite que o próximo processo filho receba este handle.
        pub fn inherit(&self) -> io::Result<()> {
            // SAFETY: handle válido e pertencente a esta instância.
            check(unsafe {
                SetHandleInformation(self.raw(), HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT)
            })
        }
    }
    fn check(ok: i32) -> io::Result<()> {
        if ok == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(())
        }
    }
    /// SAFETY: `raw` precisa ser um handle recém-criado e sem outro dono.
    unsafe fn own(raw: HANDLE) -> io::Result<Handle> {
        if raw.is_null() || raw == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        Ok(Handle(OwnedHandle::from_raw_handle(raw)))
    }
    /// Pipe anônimo: ponta de leitura e ponta de escrita, não herdáveis.
    pub fn pipe() -> io::Result<(Handle, Handle)> {
        let (mut read, mut write) = (std::ptr::null_mut(), std::ptr::null_mut());
        // SAFETY: os dois ponteiros são locais; o sucesso devolve handles novos.
        unsafe {
            check(CreatePipe(&mut read, &mut write, std::ptr::null(), 0))?;
            Ok((own(read)?, own(write)?))
        }
    }
    /// Job Object que encerra tudo quando o último handle fecha, inclusive se
    /// o BÓRAX cair.
    pub(super) fn job() -> io::Result<Handle> {
        // SAFETY: a estrutura é zerada, como a API pede, e o tamanho confere.
        unsafe {
            let job = own(CreateJobObjectW(std::ptr::null(), std::ptr::null()))?;
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            check(SetInformationJobObject(
                job.raw(),
                JobObjectExtendedLimitInformation,
                (&raw const info).cast(),
                std::mem::size_of_val(&info) as u32,
            ))?;
            Ok(job)
        }
    }
    /// Verdadeiro quando nenhum processo do Job está vivo.
    pub(super) fn empty(job: &Handle) -> bool {
        // SAFETY: a estrutura é local e o tamanho confere.
        unsafe {
            let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = std::mem::zeroed();
            let size = std::mem::size_of_val(&info) as u32;
            QueryInformationJobObject(
                job.raw(),
                JobObjectBasicAccountingInformation,
                (&raw mut info).cast(),
                size,
                std::ptr::null_mut(),
            ) != 0
                && info.ActiveProcesses == 0
        }
    }
    /// Põe o processo suspenso no Job e libera sua thread.
    pub(super) fn adopt(job: &Handle, child: &Child) -> io::Result<()> {
        // SAFETY: os handles são válidos; dwSize é preenchido como a API exige.
        unsafe {
            check(AssignProcessToJobObject(job.raw(), child.as_raw_handle()))?;
            let list = own(CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0))?;
            let mut entry: THREADENTRY32 = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<THREADENTRY32>() as u32;
            let mut resumed = false;
            let mut more = Thread32First(list.raw(), &mut entry);
            while more != 0 {
                if entry.th32OwnerProcessID == child.id() {
                    let thread = own(OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID))?;
                    if ResumeThread(thread.raw()) == u32::MAX {
                        return Err(io::Error::last_os_error());
                    }
                    resumed = true;
                }
                more = Thread32Next(list.raw(), &mut entry);
            }
            if resumed {
                Ok(())
            } else {
                Err(io::Error::other("thread do processo não encontrada"))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader},
        process::Stdio,
        time::{Duration, Instant},
    };

    #[test]
    fn user_folders_are_absolute() {
        assert!(home().unwrap().is_absolute());
        assert!(cache().unwrap().is_absolute());
        assert_eq!(system_env().is_empty(), !cfg!(windows));
    }
    #[test]
    fn tokens_are_long_and_unique() {
        let (a, b) = (token::<24>().unwrap(), token::<24>().unwrap());
        assert_eq!(a.len(), 48);
        assert_ne!(a, b);
    }
    /// O neto herda a saída do processo: ela só fecha quando todos morrem.
    #[test]
    fn dropping_the_tree_ends_descendants() {
        let mut cmd = if cfg!(windows) {
            let mut c = Command::new("cmd");
            c.args(["/c", "echo pronto& ping -n 60 127.0.0.1"]);
            c
        } else {
            let mut c = Command::new("/bin/sh");
            c.args(["-c", "sleep 60 & echo pronto; wait"]);
            c
        };
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let mut tree = Tree::spawn(cmd).unwrap();
        let mut out = BufReader::new(tree.child.stdout.take().unwrap());
        let mut line = String::new();
        out.read_line(&mut line).unwrap();
        assert!(line.starts_with("pronto"));
        let start = Instant::now();
        drop(tree);
        std::io::copy(&mut out, &mut std::io::sink()).unwrap();
        assert!(start.elapsed() < Duration::from_secs(10));
    }
}
