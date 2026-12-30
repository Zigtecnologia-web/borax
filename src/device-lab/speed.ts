import { tr } from "../i18n";
export type Speed = 1 | 2;

// Posição da escala de tempo em cada caixa: [versão 0, versão 1].
const scales: Record<string, [number, number]> = {
  mvhd: [20, 28],
  mdhd: [20, 28],
  sidx: [16, 16],
};

/**
 * Acelera um MP4 sem recodificar: aumenta as unidades de tempo por segundo do
 * filme e das faixas e mantém todos os quadros. Altera os bytes recebidos.
 */
export function accelerate(video: ArrayBuffer, speed: Speed) {
  if (speed === 1) return video;
  const view = new DataView(video);
  let tracks = 0;
  const walk = (start: number, end: number) => {
    for (let at = start; at + 8 <= end;) {
      const size = view.getUint32(at);
      if (size < 8 || at + size > end) return;
      const type = String.fromCharCode(...new Uint8Array(video, at + 4, 4));
      if (type === "moov" || type === "trak" || type === "mdia")
        walk(at + 8, at + size);
      else if (Object.hasOwn(scales, type)) {
        const field = at + scales[type][view.getUint8(at + 8) ? 1 : 0];
        view.setUint32(field, view.getUint32(field) * speed);
        if (type === "mdhd") tracks++;
      }
      at += size;
    }
  };
  walk(0, video.byteLength);
  if (!tracks) throw new Error(tr("Não foi possível acelerar o vídeo."));
  return video;
}
