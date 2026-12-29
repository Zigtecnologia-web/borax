//! Canal local entre o CLI do agente e o Broker de um turno. O CLI inicia o
//! BÓRAX com --borax-mcp-stdio e o endereço; o relay liga stdin e stdout ao
//! canal. macOS e Linux usam um socket Unix numa pasta 0700; o Windows, um
//! named pipe restrito ao usuário (ADR 111). O canal aceita uma única conexão.
use std::io::{self, Read, Write};

/// Mantém o endereço válido. No Unix, apaga a pasta ao sair de escopo.
pub struct Address {
    pub path: String,
    #[cfg(unix)]
    _dir: tempfile::TempDir,
}

#[cfg(unix)]
mod imp {
    use super::*;
    use std::os::unix::{fs::PermissionsExt, net};
    use tokio::net::unix::{OwnedReadHalf, OwnedWriteHalf};

    pub struct Listener(net::UnixListener);
    pub fn open() -> io::Result<(Address, Listener)> {
        let dir = tempfile::Builder::new()
            .prefix("borax-")
            .permissions(std::fs::Permissions::from_mode(0o700))
            .tempdir_in("/tmp")?;
        let path = dir.path().join("session");
        let socket = net::UnixListener::bind(&path)?;
        socket.set_nonblocking(true)?;
        let path = path.to_string_lossy().into_owned();
        Ok((Address { path, _dir: dir }, Listener(socket)))
    }
    impl Listener {
        pub async fn accept(self) -> io::Result<(OwnedReadHalf, OwnedWriteHalf)> {
            let listener = tokio::net::UnixListener::from_std(self.0)?;
            Ok(listener.accept().await?.0.into_split())
        }
    }
    pub fn pump(
        path: &str,
        mut input: impl Read + Send + 'static,
        mut output: impl Write,
    ) -> io::Result<()> {
        let mut socket = net::UnixStream::connect(path)?;
        let mut writer = socket.try_clone()?;
        std::thread::spawn(move || {
            let _ = io::copy(&mut input, &mut writer);
            let _ = writer.shutdown(std::net::Shutdown::Write);
        });
        io::copy(&mut socket, &mut output).map(|_| ())
    }
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::ptr::null_mut;
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt, ReadHalf, WriteHalf},
        net::windows::named_pipe::{ClientOptions, NamedPipeServer, ServerOptions},
    };
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::{
            Authorization::{
                ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
            },
            SECURITY_ATTRIBUTES,
        },
    };

    pub struct Listener(NamedPipeServer);
    /// Por padrão, qualquer usuário da máquina pode ler um named pipe. Esta
    /// lista libera só o dono, que é quem executa o BÓRAX e os CLIs.
    const OWNER_ONLY: &str = "D:P(A;;GA;;;OW)";
    pub fn open() -> io::Result<(Address, Listener)> {
        let path = format!(r"\\.\pipe\borax-{}", crate::os::token::<24>()?);
        let sddl: Vec<u16> = OWNER_ONLY.encode_utf16().chain([0]).collect();
        // O pipe precisa ser criado dentro do runtime que vai atendê-lo.
        let runtime = tauri::async_runtime::handle();
        let _guard = runtime.inner().enter();
        // SAFETY: a string termina em zero; o descritor devolvido pela API vive
        // até LocalFree, depois da criação do pipe.
        let server = unsafe {
            let mut descriptor = null_mut();
            if ConvertStringSecurityDescriptorToSecurityDescriptorW(
                sddl.as_ptr(),
                SDDL_REVISION_1,
                &mut descriptor,
                null_mut(),
            ) == 0
            {
                return Err(io::Error::last_os_error());
            }
            let mut attributes = SECURITY_ATTRIBUTES {
                nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: descriptor,
                bInheritHandle: 0,
            };
            let server = ServerOptions::new()
                .first_pipe_instance(true)
                .max_instances(1)
                .reject_remote_clients(true)
                .create_with_security_attributes_raw(&path, (&raw mut attributes).cast());
            LocalFree(descriptor);
            server?
        };
        Ok((Address { path }, Listener(server)))
    }
    impl Listener {
        pub async fn accept(
            self,
        ) -> io::Result<(ReadHalf<NamedPipeServer>, WriteHalf<NamedPipeServer>)> {
            self.0.connect().await?;
            Ok(tokio::io::split(self.0))
        }
    }
    /// Um pipe aberto no modo síncrono não lê e escreve ao mesmo tempo, então o
    /// relay usa E/S assíncrona. Um pipe também não tem meio fechamento: o fim
    /// da entrada, quando o CLI sai, encerra o canal.
    pub fn pump(
        path: &str,
        mut input: impl Read + Send + 'static,
        mut output: impl Write,
    ) -> io::Result<()> {
        tauri::async_runtime::block_on(async move {
            let (mut reader, mut writer) = tokio::io::split(ClientOptions::new().open(path)?);
            let (tx, mut typed) = tokio::sync::mpsc::channel::<Vec<u8>>(16);
            std::thread::spawn(move || {
                let mut chunk = [0u8; 16 * 1024];
                while let Ok(n) = input.read(&mut chunk) {
                    if n == 0 || tx.blocking_send(chunk[..n].to_vec()).is_err() {
                        break;
                    }
                }
            });
            let up = async {
                while let Some(bytes) = typed.recv().await {
                    writer.write_all(&bytes).await?;
                }
                Ok(())
            };
            let down = async {
                let mut chunk = vec![0u8; 16 * 1024];
                loop {
                    let n = reader.read(&mut chunk).await?;
                    if n == 0 {
                        return Ok(());
                    }
                    output.write_all(&chunk[..n])?;
                    output.flush()?;
                }
            };
            tokio::select! {result=up=>result,result=down=>result}
        })
    }
}
pub use imp::{open, pump};

#[cfg(test)]
mod tests {
    use super::*;
    use std::{sync::mpsc, time::Duration};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// Entrada que entrega o texto e fica aberta, como o stdin de um CLI vivo.
    struct Open(Option<Vec<u8>>, mpsc::Receiver<()>);
    impl Read for Open {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            let Some(text) = self.0.take() else {
                let _ = self.1.recv();
                return Ok(0);
            };
            buf[..text.len()].copy_from_slice(&text);
            Ok(text.len())
        }
    }
    struct Sink(mpsc::Sender<Vec<u8>>);
    impl Write for Sink {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            let _ = self.0.send(buf.to_vec());
            Ok(buf.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    /// Ida e volta pelo canal real, com a entrada ainda aberta na resposta.
    #[test]
    fn relays_both_ways_and_accepts_one_client() {
        let (address, listener) = open().unwrap();
        let path = address.path.clone();
        let (hold, wait) = mpsc::channel();
        let (out, seen) = mpsc::channel();
        let relay = std::thread::spawn(move || {
            pump(&path, Open(Some(b"pergunta".to_vec()), wait), Sink(out))
        });
        let server = tauri::async_runtime::spawn(async move {
            let (mut reader, mut writer) = listener.accept().await.unwrap();
            let mut text = [0u8; 8];
            reader.read_exact(&mut text).await.unwrap();
            assert_eq!(&text, b"pergunta");
            writer.write_all(b"resposta").await.unwrap();
            (reader, writer)
        });
        let answer = seen.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(answer, b"resposta");
        let ends = tauri::async_runtime::block_on(server).unwrap();
        assert!(pump(&address.path, io::empty(), io::sink()).is_err());
        // O fim do turno derruba o canal e o relay termina sozinho.
        drop(ends);
        relay.join().unwrap().ok();
        drop(hold);
    }
}
