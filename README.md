<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/preview/borax-bori-dark.png">
    <img src="docs/preview/borax-bori-light.png" width="560" alt="BÓRAX e o Bori dando um sinal de positivo">
  </picture>
</p>

<p align="center">
  <a href="https://zigtecnologia-web.github.io/borax/"><strong>Conheça o BÓRAX e baixe o aplicativo ↗</strong></a>
</p>

O **BÓRAX** reúne Claude Code e OpenAI Codex em um aplicativo para trabalhar nos seus projetos locais. Em cada projeto, você pode organizar tarefas, conversar com os agentes e revisar o que mudou no código.

[Baixar vídeo de demonstração do BÓRAX (MP4, 5,5 MB)](https://github.com/Zigtecnologia-web/borax/releases/download/v1.4.3/BORAX_video.mp4)

https://github.com/user-attachments/assets/e998e3d7-5e1b-40f8-93c1-43b3ea0c40d9

## Instalação no macOS

O BÓRAX é compatível com computadores Mac com processadores Intel e Apple Silicon (M1, M2, M3 e posteriores), na versão Universal.

Atualmente, o aplicativo não possui notarização da Apple. Por isso, o macOS poderá bloquear sua execução inicial.

### 1. Instalação

Abra o arquivo `.dmg` baixado da [release oficial do BÓRAX](https://github.com/Zigtecnologia-web/borax/releases/latest) e execute no Terminal:

```bash
cp -R "/Volumes/BÓRAX/BÓRAX.app" /Applications/
```

### 2. Remover a quarentena do macOS

Caso confie na procedência do aplicativo, execute:

```bash
xattr -dr com.apple.quarantine "/Applications/BÓRAX.app"
```

### 3. Iniciar o BÓRAX

```bash
open "/Applications/BÓRAX.app"
```

### 4. Verificar a arquitetura (opcional)

```bash
file "/Applications/BÓRAX.app/Contents/MacOS/"*
```

### Observações

- Não é necessário desativar o Gatekeeper do macOS.
- Execute esses procedimentos somente com instaladores obtidos do repositório oficial do BÓRAX.
- A remoção da quarentena não substitui a notarização da Apple.
