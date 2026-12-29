import { expect, it } from "vitest";
import { accelerate } from "./speed";

function box(type: string, ...parts: number[][]) {
  const body = parts.flat();
  const size = body.length + 8;
  return [
    0,
    0,
    size >> 8,
    size & 255,
    ...[...type].map((c) => c.charCodeAt(0)),
    ...body,
  ];
}
const zeros = (n: number) => Array<number>(n).fill(0);
const scale = [0, 0, 3, 232]; // 1000
const double = [0, 0, 7, 208]; // 2000

const movie = (units: number[]) =>
  new Uint8Array([
    ...box("ftyp", zeros(8)),
    ...box(
      "moov",
      box("mvhd", zeros(12), units, zeros(8)),
      box(
        "trak",
        box("tkhd", zeros(12), scale),
        box("mdia", box("mdhd", [1], zeros(19), units, zeros(8))),
      ),
    ),
    ...box("sidx", zeros(8), units),
    ...box("mdat", box("mdhd", zeros(12), scale)),
  ]);

it("dobra só as escalas de tempo e preserva os quadros", () => {
  const result = accelerate(movie(scale).buffer, 2);
  expect(new Uint8Array(result)).toEqual(movie(double));
});

it("mantém o arquivo original em 1x", () => {
  expect(new Uint8Array(accelerate(movie(scale).buffer, 1))).toEqual(
    movie(scale),
  );
});

it("recusa um arquivo sem faixa de vídeo", () => {
  expect(() => accelerate(new Uint8Array(box("ftyp")).buffer, 2)).toThrow(
    "acelerar",
  );
});
