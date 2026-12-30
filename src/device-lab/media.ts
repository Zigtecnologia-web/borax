import { tr, locale } from "../i18n";
import {
  desktop,
  finish,
  keyboardHeight,
  metrics,
  rotated,
  screen,
  typing,
  type Settings,
} from "./registry";
import { keyRows, shownFace, type Key } from "./VirtualKeyboard";
import { shortUrl } from "./Desktop";

type Context = CanvasRenderingContext2D;

// Folga para os botões físicos, inclusive quando o aparelho gira.
const pad = 4;

export function frameSize(settings: Settings) {
  const { width, height } = screen(settings);
  const edge = settings.profile.bezel + pad;
  const [side, depth] = settings.profile.base ?? [0, 0];
  return {
    width: width + 2 * edge + 2 * side,
    height: height + 2 * edge + depth,
  };
}

function box(
  c: Context,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}

function lens(c: Context, x: number, y: number, r: number) {
  const glass = c.createRadialGradient(x - 1, y - 1, 0, x, y, r);
  glass.addColorStop(0, "#596e98");
  glass.addColorStop(0.45, "#0a1021");
  glass.addColorStop(0.68, "#22293a");
  glass.addColorStop(1, "#030305");
  c.fillStyle = glass;
  box(c, x - r, y - r, 2 * r, 2 * r, r);
}

// Tampa com a câmera e base de alumínio com o entalhe, como no DeviceFrame.
function laptop(c: Context, s: Settings) {
  const p = s.profile;
  const { width, height } = screen(s);
  const rim = p.bezel,
    w = width + 2 * rim,
    h = height + 2 * rim;
  const [side, depth] = p.base ?? [0, 0];
  const metal = p.finishes[finish(s)][1];
  const inset = s.skin === "minimal" ? 3 : 6;
  c.fillStyle = metal;
  c.beginPath();
  c.roundRect(0, 0, w, h, [18, 18, 6, 6]);
  c.fill();
  c.fillStyle = "#08080a";
  c.beginPath();
  c.roundRect(inset, inset, w - 2 * inset, h - 2 * inset, [12, 12, 2, 2]);
  c.fill();
  if (p.camera !== "notch") lens(c, w / 2, rim / 2, 3.5);
  const deck = c.createLinearGradient(0, h, 0, h + depth);
  if (s.skin === "minimal") deck.addColorStop(0, metal);
  else
    [
      [0, "#0008"],
      [0.14, "#fff6"],
      [0.45, "#0000"],
      [1, "#0006"],
    ].forEach(([at, color]) =>
      deck.addColorStop(at as number, color as string),
    );
  c.fillStyle = metal;
  c.beginPath();
  c.roundRect(-side, h, w + 2 * side, depth, [2, 2, depth, depth]);
  c.fill();
  c.fillStyle = deck;
  c.fill();
  c.fillStyle = "#0004";
  box(c, w * 0.43, h, w * 0.14, 9, 4);
}

const APPLE =
  "M9.9 7.4c0-1.6 1.3-2.4 1.4-2.4-.8-1.1-2-1.3-2.4-1.3-1-.1-2 .6-2.5.6s-1.3-.6-2.2-.6C3 3.7 1.9 4.4 1.3 5.5c-1.2 2.1-.3 5.2.9 6.9.6.8 1.2 1.7 2.1 1.7.8 0 1.2-.5 2.2-.5s1.3.5 2.2.5 1.5-.9 2-1.7c.7-.9.9-1.8 1-1.9-.1 0-1.8-.7-1.8-3.1ZM8.3 2.6c.5-.6.8-1.4.7-2.2-.7 0-1.5.5-2 1.1-.4.5-.8 1.3-.7 2.1.8.1 1.5-.4 2-1Z";

/** Papel de parede e janela do navegador, antes da imagem da página. */
function wallpaper(c: Context, s: Settings) {
  const d = desktop(s);
  const { width: w, height: h } = screen(s);
  if (!d || s.mode !== "browser") return false;
  const g = c.createLinearGradient(0, 0, w, h);
  if (s.profile.platform === "macos") {
    g.addColorStop(0, "#3b5aa8");
    g.addColorStop(0.55, "#7a4fa3");
    g.addColorStop(1, "#c7708f");
  } else {
    g.addColorStop(0, "#4aa3f0");
    g.addColorStop(0.45, "#1a5fb4");
    g.addColorStop(1, "#0b2e6b");
  }
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#fff";
  c.fillRect(0, d.menu, d.window[0], d.window[1]);
  return true;
}

/** Barras do macOS ou do Windows e a janela do navegador com a URL. */
function desktopBars(c: Context, s: Settings) {
  const d = desktop(s);
  if (!d || s.mode !== "browser") return;
  const { width: w, height: h } = screen(s);
  const [ww] = d.window;
  const address = shortUrl(s.url);
  c.save();
  c.textBaseline = "middle";
  const ellipsis = (text: string, max: number) => {
    let t = text;
    while (t && c.measureText(t).width > max) t = t.slice(0, -2);
    return t === text ? t : t + "…";
  };
  if (s.profile.platform === "macos") {
    const top = d.menu;
    c.fillStyle = "#f7f7f8";
    c.fillRect(0, top, ww, d.toolbar);
    c.fillStyle = "#d9d9dc";
    c.fillRect(0, top + d.toolbar - 1, ww, 1);
    for (const [i, color] of ["#ff5f57", "#febc2e", "#28c840"].entries()) {
      c.fillStyle = color;
      box(c, 20 + i * 20, top + d.toolbar / 2 - 6, 12, 12, 6);
    }
    const pill = ww * 0.42;
    c.fillStyle = "#e9e9ec";
    box(c, (ww - pill) / 2, top + d.toolbar / 2 - 15, pill, 30, 8);
    c.fillStyle = "#3c3c43";
    c.font = "13px system-ui";
    c.textAlign = "center";
    c.fillText(ellipsis(address, pill - 20), ww / 2, top + d.toolbar / 2);
    c.textAlign = "left";
    c.fillStyle = "#f2f2f4";
    c.fillRect(0, 0, w, d.menu);
    c.fillStyle = "#1d1d1f";
    const y = d.menu / 2;
    c.translate(16, y - 7);
    c.fill(new Path2D(APPLE));
    c.translate(-16, -(y - 7));
    c.font = "600 13px system-ui";
    c.fillText(tr("Safari"), 38, y);
    c.font = "13px system-ui";
    let x = 38 + c.measureText(tr("Safari")).width + 20;
    for (const item of [
      tr("Arquivo"),
      tr("Editar"),
      tr("Visualizar"),
      tr("Histórico"),
      tr("Janela"),
    ]) {
      c.fillText(item, x, y);
      x += c.measureText(item).width + 20;
    }
    c.textAlign = "right";
    c.fillText(deviceTime(new Date(), true), w - 16, y);
    if (s.profile.camera === "notch") {
      c.fillStyle = "#000";
      c.beginPath();
      c.roundRect(w / 2 - 93, 0, 186, 32, [0, 0, 10, 10]);
      c.fill();
    }
  } else {
    c.fillStyle = "#dee1e6";
    c.fillRect(0, 0, ww, 41);
    c.fillStyle = "#fff";
    c.beginPath();
    c.roundRect(8, 8, 220, 33, [8, 8, 0, 0]);
    c.fill();
    c.fillRect(0, 41, ww, d.toolbar - 41);
    c.fillStyle = "#dadce0";
    c.fillRect(0, d.toolbar - 1, ww, 1);
    c.fillStyle = "#202124";
    c.font = "12px system-ui";
    c.fillText(ellipsis(address || tr("Nova guia"), 190), 22, 25);
    c.fillStyle = "#f1f3f4";
    box(c, 110, 47, ww - 122, 34, 17);
    c.fillStyle = "#202124";
    c.font = "14px system-ui";
    c.fillText(ellipsis(address, ww - 160), 126, 64);
    c.strokeStyle = "#5f6368";
    c.lineWidth = 2;
    for (const i of [0, 1, 2]) {
      c.beginPath();
      c.arc(22 + i * 30, 64, 7, 0, 2 * Math.PI);
      c.stroke();
    }
    c.fillStyle = "#eef1f6";
    c.fillRect(0, h - d.taskbar, w, d.taskbar);
    for (const [i, color] of [
      "#1b5fd1",
      "#f0a30a",
      "#0f8f75",
      "#c9372c",
      "#1b5fd1",
    ].entries()) {
      c.fillStyle = color;
      box(c, w / 2 - 88 + i * 36, h - d.taskbar / 2 - 13, 26, 26, 6);
    }
    c.fillStyle = "#202124";
    c.font = "12px system-ui";
    c.textAlign = "right";
    c.fillText(deviceTime(new Date(), true), w - 14, h - d.taskbar / 2);
  }
  c.restore();
}

/** Teclado virtual aberto, com as medidas e as cores de lab.css. */
function keyboard(c: Context, s: Settings) {
  if (!typing(s)) return;
  const { width: w, height: h } = screen(s);
  const kb = keyboardHeight(s);
  const ios = s.profile.platform === "ios";
  const wide = rotated(s);
  const gap = wide ? 6 : 10;
  const bottom = s.profile.form === "tablet" ? 12 : !ios ? 20 : wide ? 10 : 34;
  c.save();
  c.fillStyle = ios ? "#d1d4da" : "#e8eaf0";
  c.fillRect(0, h - kb, w, kb);
  c.textAlign = "center";
  c.textBaseline = "middle";
  const rowH = (kb - 38 - bottom - 4 * gap) / 4;
  keyRows(shownFace(), ios).forEach((row, r) => {
    const y = h - kb + 38 + gap + r * (rowH + gap);
    const inner = w - 8 - (r === 1 ? 0.1 * (w - 8) : 8);
    const free = inner - 6 * (row.length - 1);
    const flex = (k: Key) =>
      k.wide === "space" ? 5 : k.wide === "shift" ? 1.4 : 1;
    // Uma letra ocupa no máximo 10% da linha; as teclas largas ficam com a sobra.
    const letters = row.filter((k) => !k.wide).length;
    const sum = row.reduce((a, k) => a + flex(k), 0);
    const letter = Math.min(free / sum, inner / 10);
    const unit = (free - letters * letter) / (sum - letters || 1);
    const size = (k: Key) => (k.wide ? flex(k) * unit : letter);
    const total = row.reduce((a, k) => a + size(k), 0) + 6 * (row.length - 1);
    let x = (w - total) / 2;
    for (const k of row) {
      const kw = size(k);
      if (ios) {
        c.fillStyle = "#898a8d";
        box(c, x, y + 1, kw, rowH, 6);
      }
      c.fillStyle =
        !k.wide || (k.wide === "space" && ios) || k.pressed
          ? "#fff"
          : ios
            ? "#abb0ba"
            : "#c9cfdd";
      box(c, x, y, kw, rowH, ios ? 6 : 8);
      c.fillStyle = "#000";
      c.font = `${k.wide ? 15 : 22}px -apple-system, system-ui`;
      c.fillText(k.label, x + kw / 2, y + rowH / 2);
      x += kw + 6;
    }
  });
  c.restore();
}

// A estrutura física usa coordenadas de retrato, como .hardware no DeviceFrame.
function hardware(c: Context, s: Settings) {
  const { profile: p, wide } = s;
  if (p.form === "laptop") return laptop(c, s);
  const rim = p.bezel,
    w = p.width + 2 * rim,
    h = p.height + 2 * rim;
  const metal = p.finishes[finish(s)][1];
  const realistic = s.skin !== "minimal";
  c.save();
  if (wide) {
    c.translate(0, w);
    c.rotate(-Math.PI / 2);
  }
  c.fillStyle = metal;
  box(c, 0, 0, w, h, p.radius + rim);
  if (realistic) {
    const shine = c.createLinearGradient(0, 0, w * 0.7, h);
    [
      "#0009",
      "#fff9",
      "#0006",
      "#fff3",
      "#0002",
      "#fffa",
      "#0008",
      "#fff7",
      "#0009",
    ].forEach((color, i) => shine.addColorStop(i / 8, color));
    c.fillStyle = shine;
    c.fill();
    c.lineWidth = 1;
    for (const [offset, color] of [
      [0.5, "#000a"],
      [1.5, "#fff9"],
      [4.5, "#0006"],
      [5.5, "#fff8"],
    ] as const) {
      c.beginPath();
      c.roundRect(
        offset,
        offset,
        w - 2 * offset,
        h - 2 * offset,
        p.radius + rim - offset,
      );
      c.strokeStyle = color;
      c.stroke();
    }
  }
  const inset = realistic ? 6 : 3;
  c.fillStyle = "#08080a";
  box(c, inset, inset, w - 2 * inset, h - 2 * inset, p.radius + rim - inset);
  if (realistic && p.form === "phone") {
    c.fillStyle = "#0007";
    for (const y of [0.12 * h, 0.87 * h]) {
      c.fillRect(0, y, 6, 5);
      c.fillRect(w - 6, y, 6, 5);
    }
    c.fillStyle = "#25252a";
    box(c, 0.4 * w, 6, 0.2 * w, 4, 2);
  }
  c.fillStyle = metal;
  c.strokeStyle = "#0007";
  function key(x: number, y: number, width: number, height: number) {
    box(c, x, y, width, height, 2);
    c.stroke();
  }
  if (p.id === "ipad-mini") {
    for (const x of [0.85, 0.74, 0.66]) key(w * x, -3, 0.07 * w, 4);
  } else if (p.platform === "ios") {
    key(-3, 0.17 * h, 4, 0.04 * h);
    key(-3, 0.24 * h, 4, 0.075 * h);
    key(-3, 0.335 * h, 4, 0.075 * h);
    key(w - 1, 0.25 * h, 4, 0.11 * h);
  } else {
    key(w - 1, (p.id === "pixel" ? 0.33 : 0.23) * h, 4, 0.1 * h);
    key(w - 1, (p.id === "pixel" ? 0.24 : 0.35) * h, 4, 0.06 * h);
  }
  if (p.camera === "bezel") {
    if (p.id === "tab-s9") lens(c, w - rim / 2, h / 2, 6);
    else lens(c, w / 2, rim / 2, 6);
  }
  c.restore();
}

function systemBars(c: Context, s: Settings) {
  const { profile: p, wide } = s;
  if (p.form === "laptop") return desktopBars(c, s);
  keyboard(c, s);
  const { width: w, height: h, insets } = screen(s);
  const tablet = p.form === "tablet",
    ios = p.platform === "ios";
  c.save();
  c.globalCompositeOperation = "difference";
  c.fillStyle = "white";
  const bar = tablet ? 190 : wide ? 210 : ios ? 134 : 108;
  if (!typing(s))
    box(
      c,
      (w - bar) / 2,
      h - (tablet ? 12 : ios ? 13 : 14),
      bar,
      ios || tablet ? 5 : 4,
      3,
    );
  if (!wide || tablet || !ios) {
    const phone = ios && !tablet;
    const y = phone ? 29 : insets[0] / 2;
    c.font = "600 " + (tablet ? 12 : phone ? 15 : 13) + "px system-ui";
    c.textBaseline = "middle";
    c.fillText(deviceTime(new Date(), tablet && ios), phone ? 46 : 22, y);
    c.translate(w - (phone ? 108 : 87), y - 7);
    if (!phone) c.scale(0.83, 0.83);
    for (const [i, height] of [5, 7, 10, 13].entries())
      box(c, i * 5, 14 - height, 3.6, height, 1);
    c.fill(
      new Path2D(
        "M24 4Q33 -3.2 42 4L40 6Q33 .5 26 6ZM27 7Q33 2 39 7L37 9Q33 5.8 29 9ZM30 10Q33 7.6 36 10L33 13.4Z",
      ),
    );
    c.strokeStyle = "white";
    c.beginPath();
    c.roundRect(48, 1, 25, 12, 3);
    c.stroke();
    box(c, 50, 3, 21, 8, 1);
    box(c, 74, 5, 2, 4, 1);
  }
  c.restore();
  c.save();
  if (wide) {
    c.translate(0, h);
    c.rotate(-Math.PI / 2);
  }
  const x = p.width / 2;
  c.fillStyle = "black";
  if (p.camera === "island") {
    box(c, x - 62.5, 11, 125, 36, 18);
    lens(c, x + 34.5, 29, 6);
  } else if (p.camera === "lens") {
    box(c, x - 8.5, 9, 17, 17, 8.5);
    lens(c, x, 17.5, 4);
  }
  c.restore();
}

export function deviceTime(now: Date, showDate: boolean) {
  const time = now.toLocaleTimeString(locale(), {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return showDate
    ? time +
        "  " +
        now.toLocaleDateString(locale(), {
          weekday: "short",
          day: "numeric",
          month: "short",
        })
    : time;
}

// Desenha apenas a aplicação e o aparelho. Zoom, grade e guias ficam no Lab.
export function drawDevice(c: Context, image: HTMLImageElement, s: Settings) {
  const size = frameSize(s);
  const scale = Math.min(
    c.canvas.width / size.width,
    c.canvas.height / size.height,
  );
  c.save();
  c.translate(
    (c.canvas.width - size.width * scale) / 2,
    (c.canvas.height - size.height * scale) / 2,
  );
  c.scale(scale, scale);
  c.translate(pad + (s.profile.base?.[0] ?? 0), pad);
  hardware(c, s);
  c.translate(s.profile.bezel, s.profile.bezel);
  const { width, height, insets } = screen(s);
  c.fillStyle = "white";
  box(c, 0, 0, width, height, s.profile.radius);
  c.clip();
  wallpaper(c, s);
  const view = metrics(s);
  const [top, , , left] = insets;
  const browser = s.mode === "browser";
  c.drawImage(
    image,
    browser ? left : 0,
    browser ? top : 0,
    view.width,
    view.height,
  );
  systemBars(c, s);
  c.restore();
}

export async function framedPng(data: string, s: Settings) {
  const image = new Image();
  image.src = "data:image/png;base64," + data;
  await image.decode();
  const canvas = document.createElement("canvas");
  const size = frameSize(s);
  const view = metrics(s);
  const density = image.naturalWidth / view.width;
  if (Math.abs(image.naturalHeight - view.height * density) > 3) {
    throw new Error(tr("A tela mudou. Aguarde a rotação e capture novamente."));
  }
  canvas.width = Math.round(size.width * density);
  canvas.height = Math.round(size.height * density);
  const context = canvas.getContext("2d");
  if (!context) throw new Error(tr("Não foi possível desenhar a moldura."));
  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  drawDevice(context, image, s);
  return canvas.toDataURL("image/png").split(",")[1];
}
