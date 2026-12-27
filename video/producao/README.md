# Produção do vídeo

Na raiz do projeto, em macOS com Avenir Next e Menlo, use um ambiente virtual Python com Pillow, numpy e imageio-ffmpeg. Execute em ordem.

```sh
python video/producao/trilha.py
python video/producao/filme.py preview
python video/producao/filme.py
python video/producao/verificar.py
```

A trilha instrumental é sintetizada em /tmp/bx.wav e a prévia de oito cenas fica em /tmp/bx.jpg. Os scripts usam apenas a arte do projeto e dados fictícios. A animação simplifica a interface e não executa agentes.

Aceite visual com o botão cortado no início, texto integral no Device Lab, plano antes da execução e identificação da simulação. O teste decodifica o MP4 completo e confere duração, formato, quadros, volume e tamanho da capa.

## Novela “Bori e os pretendentes”

Vídeo de 32 s em oito cenas de duração variável. O Bori recusa com respeito o VS Code, o Cursor e o Antigravity. Os rivais aparecem só pelo nome, sem logotipos, e a cena final traz o aviso de marcas. O texto na tela não fala em novela nem em capítulo. A trilha fica em `bxn.wav` e a prévia em `bxn.jpg`, ambas no diretório temporário do sistema.

```sh
python video/producao/trilha_novela.py
python video/producao/novela.py preview
python video/producao/novela.py
python video/producao/verificar.py video/NOVELA.mp4 video/Capa-novela.png
```

Sem argumentos, `verificar.py` continua conferindo `video/BORAX.mp4` e `video/Capa.png`.
