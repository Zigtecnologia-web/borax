// Charts for the page kit: bar, hbar, line and donut, drawn as SVG with the kit's series colours. Labels and values
// come from the agent's JSON and go in as text nodes, never as markup.

/** A página do kit é isolada: o idioma vem do atributo lang, definido pelo Rust. */
export const english = () => document.documentElement.lang.startsWith("en");

export type ChartSpec = {
  type?: "bar" | "hbar" | "line" | "donut";
  labels?: unknown[];
  series?: { name?: unknown; values?: unknown[] }[];
  format?: string;
  height?: number;
  yLabel?: string;
};

const NS = "http://www.w3.org/2000/svg";
const MAX_LABELS = 60;
const MAX_SERIES = 6;

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  text?: string,
) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}

export function formatter(format = "") {
  const number = new Intl.NumberFormat(english() ? "en-US" : "pt-BR", {
    maximumFractionDigits: 2,
  });
  return (v: number) =>
    format === "%"
      ? number.format(v) + "%"
      : format === "ms"
        ? number.format(v) + " ms"
        : number.format(v);
}

/** Round ticks from 0 to just above max. */
export function ticks(max: number, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const step = Math.pow(10, Math.floor(Math.log10(raw)));
  const nice =
    [1, 2, 2.5, 5, 10].map((m) => m * step).find((s) => s >= raw) ?? raw;
  const out = [];
  for (let v = 0; v <= max + nice * 0.001; v += nice) out.push(+v.toFixed(10));
  if (out[out.length - 1] < max)
    out.push(+(out[out.length - 1] + nice).toFixed(10));
  return out;
}

/** Checks and normalises the spec; throws with what to fix. */
export function normalise(spec: ChartSpec) {
  const type = spec.type ?? "bar";
  if (!["bar", "hbar", "line", "donut"].includes(type))
    throw new Error(`type "${type}" inválido: use bar, hbar, line ou donut.`);
  const labels = (spec.labels ?? []).map((l) => String(l));
  if (!labels.length || labels.length > MAX_LABELS)
    throw new Error(`labels precisa ter de 1 a ${MAX_LABELS} itens.`);
  const series = (spec.series ?? []).map((s, i) => ({
    name: String(s?.name ?? `${english() ? "Series" : "Série"} ${i + 1}`),
    values: (s?.values ?? []).map((v) => Number(v)),
  }));
  if (!series.length || series.length > MAX_SERIES)
    throw new Error(`series precisa ter de 1 a ${MAX_SERIES} séries.`);
  for (const s of series) {
    if (s.values.length !== labels.length)
      throw new Error(
        `A série "${s.name}" tem ${s.values.length} valores para ${labels.length} labels.`,
      );
    if (s.values.some((v) => !Number.isFinite(v)))
      throw new Error(`A série "${s.name}" tem valores que não são números.`);
  }
  if (
    type === "donut" &&
    (series.length !== 1 || series[0].values.some((v) => v < 0))
  )
    throw new Error("donut aceita uma série com valores não negativos.");
  return {
    type,
    labels,
    series,
    format: formatter(spec.format),
    height: Math.min(Math.max(Number(spec.height) || 240, 120), 600),
  };
}

export function chart(spec: ChartSpec, width: number): SVGSVGElement {
  const { type, labels, series, format, height } = normalise(spec);
  const w = Math.max(width, 240);
  const legend = series.length > 1 || type === "donut";
  const svg = el("svg", {
    class: "chart",
    viewBox: `0 0 ${w} ${height}`,
    width: w,
    height,
    role: "img",
  });
  const items = type === "donut" ? labels : series.map((s) => s.name);
  if (legend) {
    const g = el("g", { class: "legend" });
    let x = 0;
    items.forEach((name, i) => {
      g.append(
        el("rect", {
          class: `s${(i % MAX_SERIES) + 1}`,
          x,
          y: 2,
          width: 10,
          height: 10,
          rx: 2,
        }),
      );
      const t = el("text", { x: x + 14, y: 11 }, name);
      g.append(t);
      x += 14 + Math.min(name.length, 28) * 6.5 + 16;
    });
    svg.append(g);
  }
  const top = legend ? 26 : 8;
  if (type === "donut") {
    const values = series[0].values;
    const total = values.reduce((a, b) => a + b, 0) || 1;
    const r = Math.min(w, height - top) / 2 - 8;
    const cx = w / 2;
    const cy = top + (height - top) / 2;
    let angle = -Math.PI / 2;
    values.forEach((v, i) => {
      const sweep = (v / total) * Math.PI * 2;
      const end = angle + sweep;
      const large = sweep > Math.PI ? 1 : 0;
      const p = (a: number, rr: number) =>
        `${cx + rr * Math.cos(a)},${cy + rr * Math.sin(a)}`;
      const inner = r * 0.6;
      const d =
        sweep >= Math.PI * 2 - 1e-6
          ? `M${p(angle, r)}A${r},${r} 0 1 1 ${p(angle + Math.PI, r)}A${r},${r} 0 1 1 ${p(angle, r)}M${p(angle, inner)}A${inner},${inner} 0 1 0 ${p(angle + Math.PI, inner)}A${inner},${inner} 0 1 0 ${p(angle, inner)}Z`
          : `M${p(angle, r)}A${r},${r} 0 ${large} 1 ${p(end, r)}L${p(end, inner)}A${inner},${inner} 0 ${large} 0 ${p(angle, inner)}Z`;
      const slice = el("path", {
        class: `s${(i % MAX_SERIES) + 1}`,
        d,
        "stroke-width": 0,
        "fill-rule": "evenodd",
      });
      slice.append(
        el(
          "title",
          {},
          `${labels[i]}: ${format(v)} (${Math.round((v / total) * 100)}%)`,
        ),
      );
      svg.append(slice);
      angle = end;
    });
    svg.append(
      el(
        "text",
        { class: "value", x: cx, y: cy + 4, "text-anchor": "middle" },
        format(total),
      ),
    );
    return svg;
  }
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const scale = ticks(max);
  const top_ = scale[scale.length - 1] || 1;
  if (type === "hbar") {
    const left = Math.min(
      180,
      16 + Math.max(...labels.map((l) => Math.min(l.length, 26))) * 6.5,
    );
    const right = 48;
    const band = (height - top - 18) / labels.length;
    const x = (v: number) => left + (v / top_) * (w - left - right);
    scale.forEach((t) => {
      svg.append(
        el("line", {
          class: "grid",
          x1: x(t),
          x2: x(t),
          y1: top,
          y2: height - 18,
        }),
      );
      svg.append(
        el(
          "text",
          { x: x(t), y: height - 4, "text-anchor": "middle" },
          format(t),
        ),
      );
    });
    labels.forEach((label, i) => {
      const y0 = top + i * band;
      svg.append(
        el(
          "text",
          { x: left - 8, y: y0 + band / 2 + 4, "text-anchor": "end" },
          label.length > 26 ? label.slice(0, 25) + "…" : label,
        ),
      );
      const bh = Math.max(4, (band * 0.7) / series.length);
      series.forEach((s, k) => {
        const y = y0 + band * 0.15 + k * bh;
        const bar = el("rect", {
          class: `s${k + 1}`,
          x: left,
          y,
          width: Math.max(0, x(s.values[i]) - left),
          height: bh - 2,
          rx: 2,
        });
        bar.append(
          el("title", {}, `${label} · ${s.name}: ${format(s.values[i])}`),
        );
        svg.append(bar);
      });
    });
    return svg;
  }
  const left = 12 + Math.max(...scale.map((t) => format(t).length)) * 6.5;
  const bottom = 22;
  const y = (v: number) =>
    height - bottom - (v / top_) * (height - bottom - top);
  scale.forEach((t) => {
    svg.append(
      el("line", { class: "grid", x1: left, x2: w, y1: y(t), y2: y(t) }),
    );
    svg.append(
      el("text", { x: left - 6, y: y(t) + 4, "text-anchor": "end" }, format(t)),
    );
  });
  svg.append(
    el("line", { class: "axis", x1: left, x2: w, y1: y(0), y2: y(0) }),
  );
  const band = (w - left) / labels.length;
  const every = Math.ceil(
    labels.length / Math.max(1, Math.floor((w - left) / 64)),
  );
  labels.forEach((label, i) => {
    if (i % every) return;
    svg.append(
      el(
        "text",
        { x: left + band * (i + 0.5), y: height - 6, "text-anchor": "middle" },
        label.length > 12 ? label.slice(0, 11) + "…" : label,
      ),
    );
  });
  if (type === "line") {
    series.forEach((s, k) => {
      const points = s.values.map((v, i) => [left + band * (i + 0.5), y(v)]);
      svg.append(
        el("path", {
          class: `line s${k + 1}`,
          d: points.map((p, i) => (i ? "L" : "M") + p.join(",")).join(""),
        }),
      );
      points.forEach(([px, py], i) => {
        const dot = el("circle", { class: `s${k + 1}`, cx: px, cy: py, r: 3 });
        dot.append(
          el("title", {}, `${labels[i]} · ${s.name}: ${format(s.values[i])}`),
        );
        svg.append(dot);
      });
    });
    return svg;
  }
  const bw = (band * 0.72) / series.length;
  labels.forEach((label, i) => {
    series.forEach((s, k) => {
      const x = left + band * i + band * 0.14 + k * bw;
      const bar = el("rect", {
        class: `s${k + 1}`,
        x,
        y: y(s.values[i]),
        width: Math.max(1, bw - 2),
        height: Math.max(0, y(0) - y(s.values[i])),
        rx: 2,
      });
      bar.append(
        el("title", {}, `${label} · ${s.name}: ${format(s.values[i])}`),
      );
      svg.append(bar);
    });
  });
  return svg;
}
