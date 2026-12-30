// Prévia do Device Lab com IPC simulado. Mede a moldura em cada aparelho,
// orientação e zoom. A emulação real fica em `cargo test lab_chromium -- --ignored`.
// SHOTS=<pasta> grava capturas de cada combinação.
import { writeFile } from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";

const engine = process.env.BROWSER === "chromium" ? chromium : webkit;
const server = await preview({ preview: { host: "127.0.0.1", port: Number(process.env.PORT ?? 4186), strictPort: true } });
const browser = await engine.launch();
try {
  const page = await browser.newPage({
    locale: "pt-BR",
    colorScheme: "dark",
    viewport: { width: 1250, height: 800 },
  });
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    // Quadro sintético no lugar do screencast do Chromium.
    function frame(width, height, format = "image/jpeg") {
      const c = document.createElement("canvas");
      [c.width, c.height] = [width, height];
      const g = c.getContext("2d");
      g.fillStyle = "#f4f2fa";
      g.fillRect(0, 0, width, height);
      g.fillStyle = "#7056b2";
      g.fillRect(0, 0, width, 120);
      g.fillStyle = "#fff";
      g.font = "600 22px sans-serif";
      g.fillText("Aplicação local", 20, 96);
      for (let y = 140; y < height - 40; y += 96) {
        g.fillStyle = "#fff";
        g.fillRect(16, y, width - 32, 80);
        g.fillStyle = "#d8d3e8";
        g.fillRect(32, y + 20, width * 0.5, 12);
        g.fillRect(32, y + 44, width * 0.3, 12);
      }
      return c.toDataURL(format).split(",")[1];
    }
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      invoke: async (cmd, args) => {
        if (cmd === "get_preferences")
          return {
            theme: "dark",
            density: "balanced",
            left: { visible: true, width: 224 },
            right: { visible: true, width: 258 },
          };
        if (cmd === "list_projects") return [{id:1,name:"Loja",path:"/fixture/loja",favorite:true}];
        if (cmd === "list_files") return {items:[],limited:false,unreadable:0};
        if (cmd === "detect_git" || cmd === "agent_status") return [];
        if (cmd === "dev_catalog") {
          const applications=[{directory:"/fixture/loja/web",label:"Loja/web",framework:"Vite",manager:"pnpm",scripts:["dev","preview"],suggested:"dev"}];
          if(window.linked)applications.push({directory:"/fixture/api",label:"api",framework:"NestJS",manager:"npm",scripts:["start:dev","serve"],suggested:"start:dev"});
          return {applications,links:window.linked?["/fixture/api"]:[],choices:window.choices??[],warnings:[]};
        }
        if(cmd==="dev_save"){window.choices=args.choices;return;}
        if(cmd==="dev_link"){window.linked=!args.remove;return;}
        if (cmd === "dev_servers") {
          const listeners = [6101,6102].map(port=>({project:1,pid:port,port,program:"node",url:"http://localhost:"+port}));
          const instances = window.job ? [window.job] : [];
          if(window.job) listeners.push({...window.job,owner:window.job.pid,url:"http://localhost:"+window.job.port});
          return {listeners,instances};
        }
        if(cmd==="dev_logs") return "Vite pronto";
        if(cmd==="dev_script"){
          args=args.request;
          if(args.stop) {window.job=null;return null;}
          const port=args.restart?6104:6103;
          window.job={name:args.name,project:args.project,port,running:true,pid:port+100,directory:args.directory,preferred:args.port,manager:"pnpm"};
          return window.job.pid;
        }
        if(cmd==="lab_stop")window.stopped=true;
        if (cmd === "lab_input" && args.action.type === "capture") {
          const { width, height } = window.labMetrics;
          window.lab.onmessage({kind:"capture", value: frame(width, height, "image/png")});
        }
        if (cmd === "lab_save") {
          window.photo = args.data;
          return true;
        }
        if (cmd === "lab_save_video") {
          window.videoBytes = args;
          return true;
        }
        if (cmd === "lab_share") {
          window.shareCount = (window.shareCount || 0) + 1;
          return {
            url: "http://192.168.0.12:51234/__borax/abc",
            qr: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8"/></svg>',
          };
        }
        if (cmd === "lab_start") {
          window.labMetrics = args.metrics;
          window.lab = args.events;
          window.labAddress = args.address;
          const { width, height } = args.metrics;
          setTimeout(() => {
            args.events.onmessage({
              kind: "frame",
              value: frame(width, height),
              frame: 1,
            });
            args.events.onmessage({ kind: "loaded" });
          });
        }
        if (cmd === "lab_input" && args.action.type === "resize") {
          window.labMetrics = args.action.metrics;
          window.lab?.onmessage({
            kind: "frame",
            value: frame(args.action.metrics.width, args.action.metrics.height),
            frame: 2,
          });
        }
      },
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".recent").getByText("Loja").click();
  await page.locator('.recent [aria-pressed="true"]').waitFor();
  await page.getByRole("button", { name: "Device Lab" }).click();
  const address=page.getByLabel("URL local");
  const ports=page.getByLabel("Gerenciar servidores");
  await ports.click();
  const servers=page.getByRole("dialog",{name:"Servidores"});
  await servers.getByText("http://localhost:6102").waitFor();
  assert.equal(await servers.getByText("Parar").count(),0);
  assert.equal(await address.inputValue(),"");
  const checkActions = async count => {
    assert.equal(await servers.getByRole("button",{name:/^Abrir|^Iniciar ambiente/}).count(),0);
    assert.equal(await servers.getByRole("button",{name:"Iniciar",exact:true}).count(),count);
  };
  await checkActions(1);
  await servers.getByRole("button",{name:"Fechar servidores"}).click();
  await address.fill("http://localhost:6102");
  await page.getByLabel("Abrir aplicação",{exact:true}).click();
  await page.waitForFunction(()=>window.labAddress==="http://localhost:6102");
  assert.equal(await address.inputValue(),"http://localhost:6102");
  await ports.click();
  await page.keyboard.press("Escape");
  assert.ok(!await page.evaluate(()=>window.stopped));
  await page.getByLabel("Encerrar sessão",{exact:true}).click();
  await page.getByText("Iniciar servidor",{exact:true}).click();
  await page.waitForFunction(()=>window.labAddress==="http://localhost:6103");
  await ports.click();
  const web=servers.getByRole("group",{name:"Loja/web",exact:true});
  await checkActions(0);
  await servers.getByText("Ver logs").click();
  await servers.getByText("Vite pronto").waitFor();
  await web.getByText("Parar").waitFor();
  if(process.env.SERVER_SHOT) await page.screenshot({path:process.env.SERVER_SHOT});
  await servers.getByText("Reiniciar").click();
  await servers.waitFor({state:"hidden"});
  await page.waitForFunction(()=>window.labAddress==="http://localhost:6104");
  await ports.click();
  await web.getByText("Parar").click();
  await web.getByText("Iniciar").click();
  await page.waitForFunction(()=>window.labAddress==="http://localhost:6103");
  await ports.click();
  await web.getByText("Parar").click();
  await web.getByText("Iniciar").waitFor();
  assert.equal(await address.inputValue(),"");
  assert.equal(await servers.getByText("Adicionar aplicação").count(),0);
  await page.evaluate(()=>{window.linked=true;});
  await servers.getByLabel("Atualizar servidores").click();
  const api=servers.getByRole("group",{name:"api",exact:true});
  await api.waitFor();
  await checkActions(2);
  await api.getByRole("checkbox").check();
  await web.getByRole("checkbox").check();
  await web.getByRole("radio").check();
  await api.getByRole("spinbutton").fill("3333");
  await api.getByRole("combobox").selectOption("serve");
  await api.getByLabel("Subir api").click();
  await servers.getByText("Salvar ambiente").click();
  await page.waitForFunction(()=>window.choices?.[0]?.name==="serve");
  await servers.getByLabel("Atualizar servidores").click();
  assert.deepEqual(await page.evaluate(()=>window.choices.map(c=>[c.name,c.port,c.target])),[["serve",3333,false],["dev",null,true]]);
  await api.waitFor();
  await servers.evaluate(dialog=>{
    dialog.scrollTop=0;
  });
  const header=servers.locator("header");
  const top=(await header.boundingBox()).y;
  await servers.evaluate(dialog=>{dialog.scrollTop=dialog.scrollHeight;});
  assert.ok(await servers.evaluate(dialog=>dialog.scrollTop>0));
  assert.equal((await header.boundingBox()).y,top);
  if(process.env.ENV_SHOT)await page.screenshot({path:process.env.ENV_SHOT});
  await servers.getByLabel("Fechar servidores").click();
  await page.getByText("Iniciar ambiente",{exact:true}).waitFor();
  await page.evaluate(()=>{window.stopped=false;});
  await address.fill("http://localhost:6222/test");
  const openButton = page.getByLabel("Abrir aplicação");
  const tip = page.getByRole("tooltip");
  assert.equal(await page.locator(".labToolbar button[title]").count(), 0);
  await openButton.hover();
  await tip.waitFor();
  assert.equal(await tip.textContent(), "Abrir aplicação");
  await page.keyboard.press("Escape");
  await tip.waitFor({ state: "hidden" });
  await openButton.click();
  await page.locator(".labScreen").waitFor();
  await page.waitForFunction(() => {
    const now = new Date();
    const time = [now.getHours(), now.getMinutes()]
      .map((value) => String(value).padStart(2, "0"))
      .join(":");
    return document.querySelector(".phoneStatus strong")?.textContent === time;
  });
  const skin = page.getByLabel("Moldura", { exact: true });
  const frame = page.locator(".handset");
  const viewport = await page.locator(".labSettings dd").first().textContent();
  await page.getByRole("button", { name: "Titânio deserto" }).click();
  assert.equal(await frame.evaluate(el => el.style.getPropertyValue("--metal")), "#cfac8d");
  for (const value of ["minimal", "screen", "realistic"]) {
    await skin.selectOption(value);
    await page.waitForTimeout(300);
    assert.equal(await frame.locator(".hardware").count(), value === "screen" ? 0 : 1);
    assert.equal(await frame.locator(".metalEdge").count(), value === "realistic" ? 1 : 0);
    assert.equal(await page.locator(".labSettings dd").first().textContent(), viewport);
    assert.equal(await frame.evaluate(el => el.offsetWidth - el.querySelector(".glass").offsetWidth), value === "screen" ? 0 : 26);
  }
  await page.getByRole("button", { name: "Titânio natural" }).click();
  await page.getByLabel("Compartilhar na rede local").click();
  const share = page.getByRole("dialog", { name: "Abrir no celular" });
  await share.waitFor();
  const large = share.getByRole("img");
  assert.ok(await large.evaluate(img => img.width > 200 && img.closest("dialog").matches(":modal")));
  if (process.env.QR_SHOT) await page.screenshot({ path: process.env.QR_SHOT });
  await page.keyboard.press("Escape");
  await share.waitFor({ state: "hidden" });
  assert.equal(await page.locator('aside[aria-label="Abrir no celular"]').count(), 0);
  const reopen = page.getByRole("button", { name: "Ver QR Code" });
  await reopen.click();
  await share.getByLabel("Fechar compartilhamento").click();
  await reopen.click();
  assert.equal(await page.evaluate(() => window.shareCount), 1);
  await share.getByRole("button", { name: "Parar compartilhamento" }).click();
  await page.getByLabel("Compartilhar na rede local").waitFor();
  const cameraButton = page.getByLabel("Capturar tela", {exact:true});
  const photoModal = page.getByRole("dialog", {name: "Capturar a tela do aparelho?"});
  await cameraButton.click();
  await photoModal.getByRole("checkbox").uncheck();
  await page.keyboard.press("Escape");
  assert.ok(!await page.evaluate(() => window.photo));
  async function takePhoto(framed) {
    await page.evaluate(() => {window.photo = null;});
    await cameraButton.click();
    const checkbox = photoModal.getByRole("checkbox");
    assert.equal(await checkbox.isChecked(), true);
    if (!framed) await checkbox.uncheck();
    await photoModal.getByText("Capturar", {exact:true}).click();
    await page.waitForFunction(() => !!window.photo);
    return page.evaluate(async () => {
      const image = new Image();
      image.src = "data:image/png;base64," + window.photo;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image,0,0);
      const pixel = (x,y) => [...ctx.getImageData(x,y,1,1).data];
      return [image.width,image.height,pixel(0,0),pixel(5,image.height/2),pixel(image.width/2,image.height/2)[3]];
    });
  }
  assert.deepEqual((await takePhoto(false)).slice(0,2), [402,778]);
  await skin.selectOption("minimal");
  await page.getByRole("button", { name: "Titânio deserto" }).click();
  assert.deepEqual(await takePhoto(true), [436,908,[0,0,0,255],[207,172,141,255],255]);
  await skin.selectOption("realistic");
  await page.getByRole("button", { name: "Titânio natural" }).click();
  const record = page.getByLabel("Gravar tela", { exact: true });
  const photoBox = await cameraButton.boundingBox();
  const videoBox = await record.boundingBox();
  assert.equal(videoBox.y, photoBox.y);
  assert.equal(videoBox.x - photoBox.x - photoBox.width, 4);
  await record.click();
  const modal = page.getByRole("dialog", { name: "Gravar a tela do aparelho?" });
  await modal.waitFor();
  if (process.env.LAB_SHOT) await page.screenshot({ path: process.env.LAB_SHOT });
  await modal.getByText("Cancelar").click();
  assert.ok(!await page.evaluate(() => window.videoBytes));
  const durations = [];
  for (const [framed, speed] of [[false,1],[true,1],[false,2]]) {
    await page.evaluate(()=>{window.videoBytes=null;});
    await record.click();
    assert.equal(await modal.getByRole("checkbox").isChecked(),true);
    if (!framed) await modal.getByRole("checkbox").uncheck();
    assert.ok(await modal.getByRole("radio",{name:"1x"}).isChecked());
    if (speed === 2) await modal.getByRole("radio",{name:"2x"}).check();
    if (speed === 2 && process.env.SPEED_SHOT) await page.screenshot({ path: process.env.SPEED_SHOT });
    await modal.getByText("Iniciar gravação").click();
    const started = Date.now();
    const stopRecording = page.getByLabel("Parar gravação");
    await stopRecording.getByText("0:02").waitFor();
    await stopRecording.click();
    const recorded = (Date.now() - started) / 1000;
    await page.waitForFunction(()=>!!window.videoBytes);
    // Codificação e decodificação reais a partir do quadro simulado.
    const video = await page.evaluate(async () => {
      const player = document.createElement("video");
      const url = URL.createObjectURL(new Blob([window.videoBytes], { type: "video/mp4" }));
      try {
        await new Promise((resolve, reject) => {
          player.onloadeddata = resolve;
          player.onerror = () => reject(new Error("MP4 inválido"));
          player.muted = true;
          player.src = url;
          player.load();
        });
        await player.play();
        await new Promise(resolve => setTimeout(resolve, 400));
        player.pause();
        const position = player.currentTime;
        // O MP4 fragmentado pode não declarar a duração: meça pelo fim.
        player.currentTime = 1e6;
        await new Promise(resolve => { player.onseeked = resolve; });
        const duration = player.currentTime;
        player.currentTime = position;
        await new Promise(resolve => { player.onseeked = resolve; });
        const canvas = document.createElement("canvas");
        canvas.width = player.videoWidth;
        canvas.height = player.videoHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(player,0,0);
        const corner = [...ctx.getImageData(3,3,1,1).data];
        return [player.videoWidth, player.videoHeight, corner, duration];
      } finally {
        URL.revokeObjectURL(url);
      }
    });
    assert.deepEqual(video.slice(0,2),framed ? [436,908] : [402,778]);
    durations.push([speed, recorded, video[3]]);
    assert.ok(Math.abs(video[3] - recorded / speed) < 0.45, `Duração em ${speed}x: ${video[3]} de ${recorded}`);
    // Tolerância para a conversão de cores do H.264.
    const expected = framed ? [0,0,0] : [112,86,178];
    assert.ok(expected.every((value,i) => Math.abs(video[2][i]-value)<15));
  }
  console.log("Vídeo [velocidade, gravado, salvo]:", JSON.stringify(durations));
  await page.locator("nav").getByText("Início").click();
  await page.locator("nav").getByText("Device Lab").click();
  assert.equal(await address.inputValue(),"http://localhost:6222/test");
  assert.ok(!await page.evaluate(()=>window.stopped));
  await page.locator(".labScreen").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const models = await page
    .locator(".labToolbar select[aria-label=Aparelho] option")
    .evaluateAll((list) => list.map((o) => [o.value, o.textContent]));
  for (const [id, name] of models) {
    await page
      .locator(".labToolbar select[aria-label=Aparelho]")
      .selectOption(id);
    // Notebooks não giram: o botão fica desativado e a tela, deitada.
    const laptop =
      (await page.locator(".handset").getAttribute("data-form")) === "laptop";
    if (laptop) assert.ok(await page.getByLabel(/Girar para/).isDisabled());
    for (const wide of laptop ? [true] : [false, true]) {
      if (!laptop && 
        wide !==
        ((await page.locator(".handset").getAttribute("data-wide")) === "true")
      )
        await page.getByLabel(/Girar para/).click();
      await page.waitForTimeout(300);
      const [w, h] = (
        await page.locator(".labSettings dd").nth(1).textContent()
      )
        .split(" × ")
        .map(Number);
      const photo = await takePhoto(true);
      if (process.env.SHOTS) {
        const png = await page.evaluate(() => window.photo);
        await writeFile(`${process.env.SHOTS}/${id}-${wide ? "paisagem" : "retrato"}-export.png`, Buffer.from(png, "base64"));
      }
      // A base do notebook é mais larga que a tampa e fica abaixo dela.
      const body = await frame.evaluate((el) => {
        const base = el.querySelector(".laptopBase");
        return [
          base ? base.offsetWidth : el.offsetWidth,
          el.offsetHeight + (base ? base.offsetHeight : 0),
        ];
      });
      assert.deepEqual(photo.slice(0,3),[body[0]+8,body[1]+8,[0,0,0,255]]);
      assert.equal(photo[4],255);
      const m = await page.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect();
        const glass = box(".glass");
        const stage = box(".labStage");
        const camera = box(".island, .lens, .bezelCamera, .notch");
        const body = box(".handset");
        // Tablets têm a câmera na moldura, fora da tela.
        const bezel = !!document.querySelector(".bezelCamera");
        return {
          scale: glass.width / document.querySelector(".glass").offsetWidth,
          ratio: glass.width / glass.height,
          inside: [".handset", ".laptopBase"].every((s) => {
            if (!document.querySelector(s)) return true;
            const b = box(s);
            return (
              b.left >= stage.left - 1 &&
              b.right <= stage.right + 1 &&
              b.top >= stage.top - 1 &&
              b.bottom <= stage.bottom + 1
            );
          }),
          camera:
            camera.width > 0 &&
            (bezel
              ? camera.top >= body.top &&
                camera.bottom <= body.bottom &&
                camera.left >= body.left &&
                camera.right <= body.right &&
                !(
                  camera.left >= glass.left &&
                  camera.right <= glass.right &&
                  camera.top >= glass.top &&
                  camera.bottom <= glass.bottom
                )
              : camera.top >= glass.top),
          // Modo navegador: a página começa abaixo da barra de status.
          below: (() => {
            const bar = document.querySelector(".phoneStatus, .macMenu");
            return (
              !bar ||
              box(".labViewport").top >= bar.getBoundingClientRect().bottom - 1
            );
          })(),
          screen: getComputedStyle(document.querySelector(".labScreen"))
            .display,
        };
      });
      assert.ok(Math.abs(m.ratio - w / h) < 0.01, `${name} proporção ${wide}`);
      assert.equal(w > h, wide, `${name} orientação`);
      assert.ok(m.inside, `${name} cabe no palco`);
      assert.ok(m.camera, `${name} câmera`);
      assert.notEqual(m.screen, "none");
      assert.ok(m.below, `${name} barra de status sobre a página`);
      if (process.env.SHOTS)
        await page.locator(".labStage").screenshot({
          path: `${process.env.SHOTS}/${id}-${wide ? "paisagem" : "retrato"}.png`,
        });
    }
  }
  // O zoom altera só a escala visual.
  for (const [zoom, expected] of [
    ["0.5", 0.5],
    ["1", 1],
  ]) {
    await page
      .locator(".labToolbar select[aria-label=Zoom]")
      .selectOption(zoom);
    const scale = await page.evaluate(
      () =>
        document.querySelector(".glass").getBoundingClientRect().width /
        document.querySelector(".glass").offsetWidth,
    );
    assert.ok(Math.abs(scale - expected) < 0.01, `zoom ${zoom}`);
  }
  await page.locator(".labToolbar select[aria-label=Zoom]").selectOption("0");
  const model = page.locator(".labToolbar select[aria-label=Aparelho]");
  const inside = (a, b) =>
    page.evaluate(([a, b]) => {
      const x = document.querySelector(a).getBoundingClientRect();
      const y = document.querySelector(b).getBoundingClientRect();
      return x.left >= y.left - 1 && x.right <= y.right + 1 && x.top >= y.top - 1 && x.bottom <= y.bottom + 1;
    }, [a, b]);
  const shot = async (name, selector = ".deviceLab") => {
    if (process.env.SHOTS)
      await page.locator(selector).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  // Teclado virtual: abre com o foco num campo e encolhe a página.
  await model.selectOption("16-pro");
  if ((await page.locator(".handset").getAttribute("data-wide")) === "true")
    await page.getByLabel("Girar para retrato").click();
  await page.waitForFunction(() => !window.labMetrics.wide);
  const before = await page.evaluate(() => window.labMetrics.height);
  await page.evaluate(() => window.lab.onmessage({ kind: "focus", value: true }));
  await page.locator(".virtualKeyboard").waitFor();
  await page.waitForTimeout(400);
  assert.ok(await inside(".virtualKeyboard", ".glass"), "teclado dentro da tela");
  assert.equal(await page.evaluate(() => window.labMetrics.height), before - 336 + 34);
  // O texto de cada tecla fica no centro dela.
  const offCenter = () => page.locator(".virtualKeyboard button").evaluateAll((keys) => keys.filter((key) => {
    const range = document.createRange();
    range.selectNodeContents(key);
    const text = range.getBoundingClientRect(), box = key.getBoundingClientRect();
    return text.width && Math.abs(text.left + text.right - box.left - box.right) > 2;
  }).map((key) => key.textContent));
  assert.deepEqual(await offCenter(), []);
  await shot("teclado-iphone", ".labStage");
  await page.locator(".virtualKeyboard").getByLabel("123", { exact: true }).click();
  await page.locator(".virtualKeyboard").getByLabel("7", { exact: true }).click();
  assert.deepEqual(await offCenter(), []);
  await shot("teclado-numeros", ".labStage");
  // A foto com moldura mostra as teclas da camada aberta, com o texto escuro.
  await takePhoto(true);
  const dark = await page.evaluate(async () => {
    const image = new Image();
    image.src = "data:image/png;base64," + window.photo;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.width, image.height];
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    // Primeira linha de teclas, longe das bordas do aparelho.
    const { data } = ctx.getImageData(40, image.height - 300, image.width - 80, 60);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 60 && data[i + 3] === 255) n++;
    return n;
  });
  if (process.env.SHOTS)
    await writeFile(`${process.env.SHOTS}/foto-teclado.png`, Buffer.from(await page.evaluate(() => window.photo), "base64"));
  assert.ok(dark > 200, `teclas sem texto na foto: ${dark}`);
  await page.evaluate(() => window.lab.onmessage({ kind: "focus", value: false }));
  await page.locator(".virtualKeyboard").waitFor({ state: "detached" });
  // Console: erro marcado no botão e painel abaixo do aparelho.
  await page.evaluate(() => {
    window.lab.onmessage({ kind: "log", level: "error", text: "TypeError: x is undefined", source: "http://localhost:6102/src/main.ts:12" });
    window.lab.onmessage({ kind: "log", level: "warning", text: "HTTP 404 Not Found", source: "http://localhost:6102/api" });
  });
  await page.getByLabel("Abrir console").click();
  await page.getByText("TypeError: x is undefined").waitFor();
  assert.ok(await page.evaluate(() => document.querySelector(".labStage").getBoundingClientRect().height > 250));
  await shot("console");
  await page.getByLabel("Fechar console").click();
  // Notebook: janela do navegador menor que a tela, pelo canto.
  await model.selectOption("macbook-air-m1");
  // A moldura anima a troca de tamanho por 0,22 s.
  await page.waitForTimeout(400);
  const handle = page.getByLabel("Redimensionar a janela do navegador");
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 150, box.y - 90, { steps: 4 });
  await page.locator(".deskDraft").waitFor();
  await page.mouse.up();
  const windowed = await page.evaluate(() => window.labMetrics);
  assert.ok(windowed.width < 1440 && windowed.width >= 320, `janela ${windowed.width}`);
  assert.ok(windowed.height < 824, `janela ${windowed.height}`);
  assert.equal(windowed.sw, 1440);
  assert.ok(await inside(".labViewport", ".glass"));
  await shot("janela-macbook", ".labStage");
  await page.getByRole("button", { name: "Maximizar a janela do navegador" }).click();
  await page.waitForFunction(() => window.labMetrics.width === 1440);
  // Comparação: três sessões lado a lado, cada aparelho dentro da própria célula.
  await page.getByLabel("Comparar aparelhos").click();
  await page.locator(".compareCell .labScreen").nth(2).waitFor();
  for (let i = 1; i <= 3; i++)
    assert.ok(await inside(`.compareCell:nth-child(${i}) .handset`, `.compareCell:nth-child(${i})`), `comparação ${i}`);
  await shot("comparacao");
  await page.getByLabel("Voltar a um aparelho").click();
  await page.locator(".compareCell").first().waitFor({ state: "detached" });
  await model.selectOption("16-pro");
  await page.mouse.move(1, 1);
  await ports.focus();
  await page.keyboard.press(engine === webkit ? "Alt+Tab" : "Tab");
  await tip.waitFor();
  assert.equal(await tip.textContent(), "Encerrar sessão");
  await page.keyboard.press("Escape");
  await tip.waitFor({ state: "hidden" });
  const nextAddress = "http://localhost:6102/next";
  await address.fill(nextAddress);
  await address.press("Enter");
  await page.waitForFunction((url) => window.labAddress === url, nextAddress);
  await page.evaluate(() => { window.stopped = false; });
  await page.getByLabel("Encerrar sessão", { exact: true }).click();
  await page.getByLabel("Abrir aplicação").waitFor();
  assert.ok(await page.evaluate(() => window.stopped));
  console.log(`Device Lab: ${models.length} aparelhos em ${engine.name()}.`);
} finally {
  await browser.close();
  server.httpServer.close();
}
