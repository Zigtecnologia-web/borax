import { expect, it } from "vitest";
import {
  devices,
  defaults,
  desktop,
  keyboardHeight,
  metrics,
  noEnv,
  outline,
  pick,
  scale,
  screen,
  zooms,
  type Settings,
} from "./registry";
const handhelds = devices.filter((d) => d.form !== "laptop");
const macbook = devices.find((d) => d.form === "laptop")!;
it.each(handhelds)(
  "mantém a tela de $name ao aplicar zoom e gira as margens",
  (profile) => {
    const s = { ...defaults, profile, mode: "fullscreen" as const };
    const m = metrics(s);
    expect(m).toMatchObject({ width: profile.width, height: profile.height });
    expect(metrics({ ...s, wide: true })).toMatchObject({
      width: m.height,
      height: m.width,
      dpr: m.dpr,
      left: profile.landscape[3],
    });
    for (const zoom of zooms) {
      const outer = outline(s);
      expect(outer).toEqual({
        width: m.width + 2 * profile.bezel,
        height: m.height + 2 * profile.bezel,
      });
      const factor = scale(zoom, outer.width, outer.height, 408, 380);
      if (zoom) expect(factor).toBe(zoom);
      else {
        expect(outer.height * factor).toBeLessThanOrEqual(324.01);
        expect(outer.width * factor).toBeLessThanOrEqual(356.01);
      }
      expect(metrics({ ...s, zoom })).toEqual(m);
    }
  },
);
it.each(
  handhelds.flatMap((p) => [false, true].map((wide) => [p, wide] as const)),
)(
  "no modo navegador, %s em paisagem=%s deixa as barras fora da página",
  (profile, wide) => {
    const s = { ...defaults, profile, wide };
    const { width, height, insets } = screen(s);
    const [top, right, bottom, left] = insets;
    const m = metrics(s);
    expect(m).toMatchObject({
      width: width - left - right,
      height: height - top - bottom,
      sw: width,
      sh: height,
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });
    // Mesmos limites que o Rust valida.
    const [w, h] = wide ? [m.height, m.width] : [m.width, m.height];
    expect(w).toBeGreaterThanOrEqual(240);
    expect(h).toBeGreaterThanOrEqual(480);
    expect(w).toBeLessThan(h);
  },
);

it("inclui iPad mini e Galaxy Tab S9 com identificação de tablet", () => {
  const ipad = devices.find((d) => d.id === "ipad-mini")!;
  const tab = devices.find((d) => d.id === "tab-s9")!;
  expect([ipad.width, ipad.height, ipad.dpr]).toEqual([744, 1133, 2]);
  expect([tab.width, tab.height, tab.dpr]).toEqual([800, 1280, 2]);
  // Safari no iPadOS usa o User-Agent de Mac; Chrome em tablet omite Mobile.
  expect(ipad.ua).toContain("Macintosh");
  expect(ipad.ua).not.toMatch(/iPad|iPhone|Mobile/);
  expect(tab.ua).toContain("Android");
  expect(tab.ua).not.toContain("Mobile");
  for (const d of [ipad, tab]) {
    expect(d.form).toBe("tablet");
    expect(d.bezel).toBeGreaterThan(13);
  }
  // Celulares mantêm a moldura e a identificação anteriores.
  for (const d of devices.filter((d) => d.form === "phone")) {
    expect(d.bezel).toBe(13);
    expect(d.ua).toContain("Mobile");
  }
});

it("simula o MacBook Air M1 como desktop deitado e sem rotação", () => {
  expect(macbook).toMatchObject({
    name: "MacBook Air M1",
    platform: "macos",
    width: 1440,
    height: 900,
    dpr: 2,
  });
  expect(macbook.ua).toContain("Macintosh");
  expect(macbook.ua).not.toMatch(/iPhone|Mobile/);
  const s = { ...defaults, profile: macbook, touch: false };
  // Modo navegador: barra de menus e barra do Safari ficam fora da página.
  const browser = metrics(s);
  expect(browser).toMatchObject({
    width: 1440,
    height: 824,
    sw: 1440,
    sh: 900,
    mobile: false,
    wide: false,
    touch: false,
    top: 0,
  });
  // Pedir paisagem não gira o notebook.
  expect(metrics({ ...s, wide: true })).toEqual(browser);
  // Tela cheia: a página ocupa a tela inteira, sem safe area.
  expect(metrics({ ...s, mode: "fullscreen" })).toMatchObject({
    width: 1440,
    height: 900,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  });
  // O contorno inclui a base; em Somente tela, só a tela.
  expect(outline(s)).toEqual({ width: 1440 + 44 + 140, height: 900 + 44 + 30 });
  expect(outline({ ...s, skin: "screen" })).toEqual({
    width: 1440,
    height: 900,
  });
  expect(screen(s).width).toBeGreaterThan(screen(s).height);
  // Mesmos limites que o Rust valida para desktop.
  expect(browser.width).toBeLessThanOrEqual(1920);
  expect(browser.height).toBeGreaterThanOrEqual(500);
  for (const d of handhelds)
    expect(metrics({ ...defaults, profile: d }).mobile).toBe(true);
});

const laptops = devices.filter((d) => d.form === "laptop");

/** Mesmos limites de Metrics::validate no Rust. */
function valid(m: ReturnType<typeof metrics>) {
  if (!m.mobile)
    return (
      !m.wide &&
      m.width >= 320 &&
      m.width <= 1920 &&
      m.height >= 200 &&
      m.height <= 1200 &&
      m.sw >= 1024 &&
      m.sw <= 1920 &&
      m.sh >= 600 &&
      m.sh <= 1200 &&
      m.sw > m.sh &&
      m.sw >= m.width &&
      m.sh >= m.height
    );
  const [w, h] = m.wide ? [m.height, m.width] : [m.width, m.height];
  return (
    w >= 120 &&
    w <= 1024 &&
    h >= 120 &&
    h <= 1400 &&
    [m.top, m.right, m.bottom, m.left].every((n) => n <= 100)
  );
}

it.each(laptops)(
  "$name cabe nos limites em todas as escalas e janelas",
  (p) => {
    const s: Settings = { ...defaults, profile: p, touch: false };
    for (let i = 0; i < (p.scales?.length ?? 1); i++)
      for (const window of [null, [1, 1], [5000, 5000], [900, 500]] as const)
        for (const mode of ["browser", "fullscreen"] as const) {
          const m = metrics({
            ...s,
            scaled: i,
            window: window && [...window],
            mode,
          });
          expect(valid(m), JSON.stringify(m)).toBe(true);
        }
  },
);

it("troca a escala do notebook e calcula a janela do navegador", () => {
  const air = laptops.find((d) => d.id === "macbook-air-m1")!;
  const s: Settings = { ...defaults, profile: air };
  expect(screen({ ...s, scaled: 2 })).toMatchObject({
    width: 1680,
    height: 1050,
    dpr: 2,
  });
  expect(metrics({ ...s, scaled: 0 })).toMatchObject({
    width: 1280,
    height: 800 - 76,
  });
  // Janela de 1000 × 600: a página fica com 1000 × 548 abaixo da barra do Safari.
  expect(metrics({ ...s, window: [1000, 600] })).toMatchObject({
    width: 1000,
    height: 548,
    sw: 1440,
    sh: 900,
  });
  expect(desktop({ ...s, window: [1000, 600] })).toMatchObject({
    menu: 24,
    toolbar: 52,
    window: [1000, 600],
    max: [1440, 876],
  });
  // Windows Full HD: 125% por padrão, 100% mostra 1920 × 1080 com DPR 1.
  const fhd = laptops.find((d) => d.id === "windows-fhd")!;
  const w: Settings = { ...defaults, profile: fhd };
  expect(metrics(w)).toMatchObject({
    width: 1536,
    height: 864 - 87 - 48,
    dpr: 1.25,
  });
  expect(metrics({ ...w, scaled: 0 })).toMatchObject({ width: 1920, dpr: 1 });
  expect(fhd.ua).toContain("Windows NT 10.0");
  // MacBook Pro: a barra de menus tem a altura do notch.
  const pro = laptops.find((d) => d.id === "macbook-pro-14")!;
  expect(metrics({ ...defaults, profile: pro })).toMatchObject({
    width: 1512,
    height: 982 - 37 - 52,
  });
});

it("o teclado virtual encolhe a página do celular e do tablet", () => {
  for (const p of handhelds)
    for (const wide of [false, true])
      for (const mode of ["browser", "fullscreen"] as const) {
        const s: Settings = { ...defaults, profile: p, wide, mode };
        const closed = metrics(s);
        const open = metrics({ ...s, typing: true });
        expect(closed.height - open.height).toBeGreaterThan(0);
        expect(open.width).toBe(closed.width);
        expect(valid(open), `${p.id} ${wide} ${mode}`).toBe(true);
        if (mode === "browser")
          expect(open.height).toBe(
            screen(s).height - screen(s).insets[0] - keyboardHeight(s),
          );
        // Sempre aberto, mesmo sem foco; desligado, nunca.
        expect(metrics({ ...s, keyboard: "on" })).toEqual(open);
        expect(metrics({ ...s, typing: true, keyboard: "off" })).toEqual(
          closed,
        );
      }
  expect(keyboardHeight({ ...defaults, profile: laptops[0] })).toBe(0);
});

it("envia as condições do ambiente e limpa o estado ao trocar de aparelho", () => {
  const env = {
    ...noEnv,
    scheme: "dark" as const,
    cpu: 4,
    geo: [1, 2] as [number, number],
  };
  expect(metrics({ ...defaults, env }).env).toEqual(env);
  const s: Settings = {
    ...defaults,
    scaled: 2,
    window: [800, 600],
    typing: true,
  };
  const air = laptops[0];
  expect(pick(s, air)).toEqual({
    profile: air,
    scaled: -1,
    window: null,
    typing: false,
    touch: false,
  });
  expect(pick({ ...s, profile: air }, devices[1])).toMatchObject({
    touch: true,
  });
  expect(pick(s, devices[1])).not.toHaveProperty("touch");
});
