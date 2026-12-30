import { tr } from "./i18n";
import interFont from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";

import { viewBoxOf } from "./diagramShared";

export {
  contrast,
  inspectDiagram,
  MAX_BOXES,
  MIN_SCALE,
  turnDown,
  viewBoxOf,
} from "./diagramShared";

/** The diagram's SVG as a standalone file: computed colours inlined, Inter embedded, a background behind it. */
export async function standaloneSvg(svg: SVGSVGElement, background: string) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const style = getComputedStyle(svg);
  // The picture's colours come from CSS variables; outside the app they must be plain values.
  const names = Array.from({ length: svg.style.length }, (_, i) =>
    svg.style.item(i),
  );
  for (const name of names.filter((n) => n.startsWith("--")))
    copy.style.setProperty(name, style.getPropertyValue(name));
  const box = viewBoxOf(svg);
  copy.setAttribute("width", String(Math.ceil(box.width)));
  copy.setAttribute("height", String(Math.ceil(box.height)));
  copy.style.maxWidth = "";
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  let font = "";
  try {
    const bytes = new Uint8Array(await (await fetch(interFont)).arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    font = `@font-face{font-family:"Inter Variable";font-weight:100 900;src:url(data:font/woff2;base64,${btoa(binary)}) format("woff2")}`;
  } catch {
    // Without the font the picture still opens, in a fallback face.
  }
  const ns = "http://www.w3.org/2000/svg";
  const sheet = document.createElementNS(ns, "style");
  sheet.textContent = font;
  const back = document.createElementNS(ns, "rect");
  back.setAttribute("x", String(box.x));
  back.setAttribute("y", String(box.y));
  back.setAttribute("width", "100%");
  back.setAttribute("height", "100%");
  back.setAttribute("fill", background);
  copy.prepend(sheet, back);
  return {
    text: new XMLSerializer().serializeToString(copy),
    width: box.width,
    height: box.height,
  };
}

/** The standalone SVG drawn to a PNG at twice its size, as base64. */
export async function pngFromSvg(svg: {
  text: string;
  width: number;
  height: number;
}) {
  const image = new Image();
  const encoded = btoa(unescape(encodeURIComponent(svg.text)));
  image.src = "data:image/svg+xml;base64," + encoded;
  await image.decode();
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(svg.width * scale);
  canvas.height = Math.ceil(svg.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error(tr("Canvas indisponível."));
  context.scale(scale, scale);
  context.drawImage(image, 0, 0, svg.width, svg.height);
  return canvas.toDataURL("image/png").split(",")[1];
}

/** The first line and column of a Mermaid error, and its message in one line. */
export function describeError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error ?? "");
  const first = text.split("\n")[0].trim();
  return first.length > 240 ? first.slice(0, 238) + "…" : first;
}
