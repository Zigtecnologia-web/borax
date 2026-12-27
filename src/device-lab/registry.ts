export type Insets = [number, number, number, number];
export interface Profile {
  id: string;
  name: string;
  manufacturer: string;
  platform: "ios" | "android" | "macos" | "windows";
  form: "phone" | "tablet" | "laptop";
  /** Moldura de cada lado da tela, em pixels CSS. */
  bezel: number;
  width: number;
  height: number;
  dpr: number;
  radius: number;
  finishes: [string, string][];
  /**
   * island e lens ficam na tela; bezel, na moldura acima do retrato; notch,
   * recorte no alto da tela do notebook.
   */
  camera: "island" | "lens" | "bezel" | "notch";
  portrait: Insets;
  landscape: Insets;
  ua: string;
  /** Notebook: sobra lateral e altura da base abaixo da tampa, em pixels CSS. */
  base?: [number, number];
  /**
   * Notebook: escalas de tela oferecidas pelo sistema, [largura, altura,
   * densidade]. A escala padrão é a de width × height.
   */
  scales?: [number, number, number][];
  /**
   * Notebook: barras do sistema e do navegador, em pixels CSS. menu fica no
   * alto da tela (macOS), toolbar no alto da janela e taskbar embaixo (Windows).
   */
  chrome?: { menu: number; toolbar: number; taskbar: number };
}
const iphone = {
  manufacturer: "Apple",
  platform: "ios",
  form: "phone",
  bezel: 13,
  camera: "island",
  ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  dpr: 3,
} as const;
function android(model: string) {
  return {
    platform: "android",
    form: "phone",
    bezel: 13,
    camera: "lens",
    ua: `Mozilla/5.0 (Linux; Android 15; ${model}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36`,
  } as const;
}
// Chrome no Windows: abas e barra de endereço no alto da janela, barra de
// tarefas embaixo da tela.
const windows: Omit<Profile, "id" | "name" | "width" | "height" | "dpr"> = {
  manufacturer: "Windows",
  platform: "windows",
  form: "laptop",
  camera: "bezel",
  ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
  bezel: 18,
  radius: 2,
  finishes: [
    ["Grafite", "#3b3c40"],
    ["Prata", "#c4c6c9"],
  ],
  portrait: [87, 0, 48, 0],
  landscape: [87, 0, 48, 0],
  base: [60, 26],
  chrome: { menu: 0, toolbar: 87, taskbar: 48 },
};
export const devices: Profile[] = [
  {
    ...iphone,
    id: "16-pro",
    name: "iPhone 16 Pro",
    width: 402,
    height: 874,
    radius: 62,
    finishes: [
      ["Titânio natural", "#b3a99b"],
      ["Titânio preto", "#464543"],
      ["Titânio branco", "#e0ded8"],
      ["Titânio deserto", "#cfac8d"],
    ],
    portrait: [62, 0, 34, 0],
    landscape: [0, 62, 21, 62],
  },
  {
    ...iphone,
    id: "16",
    name: "iPhone 16",
    width: 393,
    height: 852,
    radius: 55,
    finishes: [
      ["Ultramarino", "#7785d5"],
      ["Preto", "#37383c"],
      ["Branco", "#dfdeda"],
      ["Rosa", "#e68ea8"],
      ["Verde", "#63a59e"],
    ],
    portrait: [59, 0, 34, 0],
    landscape: [0, 59, 21, 59],
  },
  {
    ...android("SM-S931B"),
    manufacturer: "Samsung",
    id: "s25",
    name: "Galaxy S25",
    width: 360,
    height: 780,
    dpr: 3,
    radius: 30,
    finishes: [
      ["Azul gelo", "#a5bbd4"],
      ["Prata", "#c8ced2"],
      ["Azul-marinho", "#374c68"],
      ["Menta", "#a2c4bb"],
    ],
    portrait: [32, 0, 24, 0],
    landscape: [24, 0, 20, 32],
  },
  {
    ...android("Pixel 9"),
    manufacturer: "Google",
    id: "pixel",
    name: "Pixel 9",
    width: 412,
    height: 923,
    dpr: 2.625,
    radius: 47,
    finishes: [
      ["Obsidiana", "#505151"],
      ["Porcelana", "#e6dfd2"],
      ["Verde", "#aabeaa"],
      ["Rosa", "#de829a"],
    ],
    portrait: [36, 0, 24, 0],
    landscape: [24, 0, 20, 36],
  },
  {
    // iPadOS se apresenta como Mac no Safari; o toque diferencia o iPad.
    id: "ipad-mini",
    name: "iPad mini",
    manufacturer: "Apple",
    platform: "ios",
    form: "tablet",
    camera: "bezel",
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    width: 744,
    height: 1133,
    dpr: 2,
    bezel: 44,
    radius: 22,
    finishes: [
      ["Roxo", "#bfb4d0"],
      ["Estelar", "#d9cebe"],
      ["Cinza espacial", "#67686e"],
      ["Azul", "#a1bace"],
    ],
    portrait: [24, 0, 20, 0],
    landscape: [24, 0, 20, 0],
  },
  {
    // No tablet o Chrome omite "Mobile" do User-Agent.
    ...android("SM-X710"),
    ua: "Mozilla/5.0 (Linux; Android 15; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
    id: "tab-s9",
    name: "Galaxy Tab S9",
    manufacturer: "Samsung",
    form: "tablet",
    camera: "bezel",
    width: 800,
    height: 1280,
    dpr: 2,
    bezel: 36,
    radius: 18,
    finishes: [
      ["Grafite", "#73747b"],
      ["Bege", "#e0d3c4"],
    ],
    portrait: [24, 0, 20, 0],
    landscape: [24, 0, 20, 0],
  },
  {
    // Escala padrão do MacBook Air M1 (2560 × 1600 físicos). O modo navegador
    // desconta a barra de menus (24 px) e a barra do Safari (52 px).
    id: "macbook-air-m1",
    name: "MacBook Air M1",
    manufacturer: "Apple",
    platform: "macos",
    form: "laptop",
    camera: "bezel",
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    width: 1440,
    height: 900,
    dpr: 2,
    bezel: 22,
    radius: 4,
    finishes: [
      ["Cinza espacial", "#7d7e80"],
      ["Prateado", "#d6d7d9"],
      ["Dourado", "#e3cdb9"],
    ],
    portrait: [76, 0, 0, 0],
    landscape: [76, 0, 0, 0],
    base: [70, 30],
    scales: [
      [1280, 800, 2],
      [1440, 900, 2],
      [1680, 1050, 2],
    ],
    chrome: { menu: 24, toolbar: 52, taskbar: 0 },
  },
  {
    // A barra de menus ocupa a altura do notch (37 px).
    id: "macbook-pro-14",
    name: "MacBook Pro 14″",
    manufacturer: "Apple",
    platform: "macos",
    form: "laptop",
    camera: "notch",
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    width: 1512,
    height: 982,
    dpr: 2,
    bezel: 16,
    radius: 10,
    finishes: [
      ["Preto-espacial", "#3a3a3c"],
      ["Prateado", "#d0d1d3"],
    ],
    portrait: [89, 0, 0, 0],
    landscape: [89, 0, 0, 0],
    base: [70, 28],
    scales: [
      [1352, 878, 2],
      [1512, 982, 2],
      [1800, 1169, 2],
    ],
    chrome: { menu: 37, toolbar: 52, taskbar: 0 },
  },
  {
    // Tela HD de 15,6″ comum em notebooks de entrada, escala de 100%.
    ...windows,
    id: "windows-hd",
    name: "Notebook Windows HD",
    width: 1366,
    height: 768,
    dpr: 1,
  },
  {
    // Full HD com a escala recomendada pelo Windows, 125%.
    ...windows,
    id: "windows-fhd",
    name: "Notebook Windows Full HD",
    width: 1536,
    height: 864,
    dpr: 1.25,
    scales: [
      [1920, 1080, 1],
      [1536, 864, 1.25],
      [1280, 720, 1.5],
    ],
  },
];
export const zooms = [0, 0.5, 0.75, 1, 1.25];
/**
 * browser: a página fica entre a barra de status e a área inferior, como no
 * Safari e no Chrome. fullscreen: PWA com viewport-fit=cover, a página ocupa a
 * tela inteira e recebe as safe areas.
 */
export type Mode = "browser" | "fullscreen";
export type Skin = "realistic" | "minimal" | "screen";
export type Engine = "chromium" | "webkit";
/** off: nunca; auto: ao focar um campo de texto; on: sempre aberto. */
export type Keyboard = "off" | "auto" | "on";
/** Condições do ambiente. Vazio ou zero mantém o padrão do navegador. */
export interface Env {
  scheme: "" | "light" | "dark";
  motion: boolean;
  network: "" | "4g" | "3g" | "slow" | "offline";
  cpu: number;
  locale: string;
  timezone: string;
  geo: [number, number] | null;
  font: number;
}
export const noEnv: Env = {
  scheme: "",
  motion: false,
  network: "",
  cpu: 0,
  locale: "",
  timezone: "",
  geo: null,
  font: 0,
};
export const networks: [Env["network"], string][] = [
  ["", "Sem limite"],
  ["4g", "4G"],
  ["3g", "3G"],
  ["slow", "Rede lenta"],
  ["offline", "Offline"],
];
export const locales: [string, string][] = [
  ["", "Padrão do sistema"],
  ["pt-BR", "Português (Brasil)"],
  ["pt-PT", "Português (Portugal)"],
  ["en-US", "Inglês (EUA)"],
  ["es-ES", "Espanhol"],
  ["fr-FR", "Francês"],
  ["de-DE", "Alemão"],
  ["ja-JP", "Japonês"],
];
export const timezones: [string, string][] = [
  ["", "Padrão do sistema"],
  ["America/Sao_Paulo", "Brasília"],
  ["America/Manaus", "Manaus"],
  ["America/Noronha", "Fernando de Noronha"],
  ["Europe/Lisbon", "Lisboa"],
  ["America/New_York", "Nova York"],
  ["Europe/London", "Londres"],
  ["Asia/Tokyo", "Tóquio"],
  ["UTC", "UTC"],
];
export const places: [string, string, [number, number] | null][] = [
  ["", "Nenhuma", null],
  ["salvador", "Salvador", [-12.9711, -38.5108]],
  ["sao-paulo", "São Paulo", [-23.5505, -46.6333]],
  ["brasilia", "Brasília", [-15.7939, -47.8828]],
  ["lisboa", "Lisboa", [38.7223, -9.1393]],
  ["nova-york", "Nova York", [40.7128, -74.006]],
  ["toquio", "Tóquio", [35.6762, 139.6503]],
];
export const defaults = {
  skin: "realistic" as Skin,
  finishes: {} as Record<string, number>,
  profile: devices[0],
  wide: false,
  zoom: 0,
  touch: true,
  safe: false,
  grid: false,
  mode: "browser" as Mode,
  engine: "chromium" as Engine,
  env: noEnv,
  keyboard: "auto" as Keyboard,
  /** Campo de texto focado na página, informado pela sessão. */
  typing: false,
  /** Endereço aberto na sessão, exibido na barra do navegador. */
  url: "",
  /** Escala do notebook pelo índice em profile.scales; -1 é a padrão. */
  scaled: -1,
  /** Janela do navegador no notebook, [largura, altura]; null é maximizada. */
  window: null as [number, number] | null,
};
export type Settings = typeof defaults;

export function bezel(s: Settings) {
  return s.skin === "screen" ? 0 : s.profile.bezel;
}

export function finish(s: Settings) {
  const index = s.finishes[s.profile.id];
  return s.profile.finishes[index] ? index : 0;
}
/** Notebooks não giram; a tela fica sempre deitada. */
export function rotated(s: Settings) {
  return s.wide && s.profile.form !== "laptop";
}
/** Índice da escala em uso no notebook, ou -1 sem escalas. */
export function scaleIndex(s: Settings) {
  const list = s.profile.scales;
  if (!list) return -1;
  if (list[s.scaled]) return s.scaled;
  const i = list.findIndex(
    ([w, h]) => w === s.profile.width && h === s.profile.height,
  );
  return Math.max(0, i);
}
/** Teclado virtual aberto agora. Notebooks usam o teclado físico. */
export function typing(s: Settings) {
  return (
    s.profile.form !== "laptop" &&
    (s.keyboard === "on" || (s.keyboard === "auto" && s.typing))
  );
}
/** Altura do teclado virtual com a barra de sugestões, em pixels CSS. */
export function keyboardHeight(s: Settings) {
  const { profile: p } = s;
  const wide = rotated(s);
  if (p.form === "laptop") return 0;
  if (p.form === "tablet")
    return p.platform === "ios" ? (wide ? 398 : 313) : wide ? 400 : 330;
  return p.platform === "ios" ? (wide ? 209 : 336) : wide ? 200 : 300;
}
/** Barras do navegador do notebook e janela em uso. */
export function desktop(s: Settings) {
  const p = s.profile;
  if (p.form !== "laptop" || !p.chrome) return null;
  const { width, height } = screen(s);
  const { menu, toolbar, taskbar } = p.chrome;
  const max: [number, number] = [width, height - menu - taskbar];
  const [w, h] = s.window
    ? [
        clamp(s.window[0], MIN_WINDOW[0], max[0]),
        clamp(s.window[1], MIN_WINDOW[1] + toolbar, max[1]),
      ]
    : max;
  return { menu, toolbar, taskbar, window: [w, h] as [number, number], max };
}
/** Menor janela do navegador: a página fica com ao menos 320 × 200. */
export const MIN_WINDOW: [number, number] = [320, 200];
function clamp(n: number, min: number, max: number) {
  return Math.round(Math.min(max, Math.max(min, n)));
}
/** Tela física na orientação atual e insets do sistema [top, right, bottom, left]. */
export function screen(s: Settings) {
  const p = s.profile,
    wide = rotated(s);
  const scaled = p.scales?.[scaleIndex(s)];
  const width = scaled ? scaled[0] : wide ? p.height : p.width;
  const height = scaled ? scaled[1] : wide ? p.width : p.height;
  let insets: Insets = wide ? p.landscape : p.portrait;
  if (p.chrome) {
    // Notebook: a página fica dentro da janela do navegador.
    const { menu, toolbar, taskbar } = p.chrome;
    const [w, h] = s.window
      ? [
          clamp(s.window[0], MIN_WINDOW[0], width),
          clamp(s.window[1], MIN_WINDOW[1] + toolbar, height - menu - taskbar),
        ]
      : [width, height - menu - taskbar];
    insets = [menu + toolbar, width - w, height - menu - h, 0];
  } else if (typing(s)) {
    // O teclado cobre a parte de baixo, inclusive a barra do navegador.
    insets = [insets[0], insets[1], keyboardHeight(s), insets[3]];
  }
  return {
    width,
    height,
    insets,
    dpr: scaled ? scaled[2] : p.dpr,
  };
}
/** Valores enviados ao navegador: viewport, tela, safe areas e ambiente. */
export function metrics(s: Settings) {
  const { profile: p, touch, mode } = s;
  const wide = rotated(s);
  const laptop = p.form === "laptop";
  const { width, height, insets, dpr } = screen(s);
  const browser = mode === "browser";
  const keyboard = typing(s) ? keyboardHeight(s) : 0;
  // Em tela cheia o notebook esconde as barras e não há safe area. Com o
  // teclado aberto, ele cobre a safe area de baixo.
  const [top, right, bottom, left] = laptop
    ? [0, 0, 0, 0]
    : keyboard
      ? [p[wide ? "landscape" : "portrait"][0], insets[1], 0, insets[3]]
      : insets;
  return {
    width: browser ? width - insets[1] - insets[3] : width,
    height: browser ? height - insets[0] - insets[2] : height - keyboard,
    sw: width,
    sh: height,
    dpr,
    ua: p.ua,
    wide,
    mobile: !laptop,
    touch,
    top: browser ? 0 : top,
    right: browser ? 0 : right,
    bottom: browser ? 0 : bottom,
    left: browser ? 0 : left,
    env: s.env,
  };
}
/** Base do notebook visível na moldura: [sobra lateral, altura]. */
export function base(s: Settings): [number, number] {
  return s.skin === "screen" ? [0, 0] : (s.profile.base ?? [0, 0]);
}
/** Área ocupada pelo aparelho inteiro: tela, moldura e base do notebook. */
export function outline(s: Settings) {
  const { width, height } = screen(s);
  const rim = bezel(s);
  const [side, depth] = base(s);
  return {
    width: width + 2 * rim + 2 * side,
    height: height + 2 * rim + depth,
  };
}
/** Escala que faz o contorno do aparelho caber no palco w × h. */
export function scale(
  zoom: number,
  width: number,
  height: number,
  w: number,
  h: number,
) {
  return (
    zoom || Math.max(0.05, Math.min((w - 52) / width, (h - 56) / height, 1.25))
  );
}
/** Troca de aparelho: limpa o que só vale para o anterior. */
export function pick(s: Settings, profile: Profile): Partial<Settings> {
  const laptop = profile.form === "laptop";
  return {
    profile,
    scaled: -1,
    window: null,
    typing: false,
    // Ao entrar ou sair de um notebook, o toque segue o tipo de aparelho.
    ...(laptop !== (s.profile.form === "laptop") ? { touch: !laptop } : {}),
  };
}
