import assert from "node:assert";
import { test } from "node:test";
import { classifyCells, isBlank, samplePixels } from "./classifyCells";
import { drawPuzzle, parseGrid, toRgba, type DrawOptions } from "./testGrid";

const PUZZLE = parseGrid(`
  11....0.
  1..1.1..
  .1...1..
  .11...0.
  .......0
  0.....0.
  .1.0....
  .0..1..1
`);

// Reads a drawn puzzle using its first 0 and first 1 as the examples. margin 0
// gives exactly the square that detection hands over.
function read(options: DrawOptions, dim?: (x: number, y: number) => number) {
  const n = PUZZLE.length;
  const image = drawPuzzle(PUZZLE, { margin: 0, ...options });
  if (dim) {
    image.data.forEach((v, i) => {
      image.data[i] = v * dim((i % image.width) / image.width, Math.floor(i / image.width) / image.height);
    });
  }
  const samples = samplePixels(toRgba(image), n);
  const flat = PUZZLE.flat();
  return classifyCells(samples, n, {
    zero: samples[flat.indexOf(0)].features,
    one: samples[flat.indexOf(1)].features,
  }).grid;
}

test("reads a cleanly printed grid", () => {
  assert.deepStrictEqual(read({}), PUZZLE);
});

test("reads digits that are not centered in their cells", () => {
  const shift = (r: number, c: number): [number, number] => [((r * 3 + c) % 9) - 4, ((r + c * 5) % 9) - 4];
  assert.deepStrictEqual(read({ shift }), PUZZLE);
});

test("thick borders do not turn empty cells into digits", () => {
  assert.deepStrictEqual(read({ border: 14, line: 9 }), PUZZLE);
});

test("reads digits in a dark corner of the photo", () => {
  assert.deepStrictEqual(read({}, (x, y) => 0.5 - 0.2 * x - 0.12 * y), PUZZLE);
});

test("reads light digits on a dark background", () => {
  assert.deepStrictEqual(read({ ink: 230, paper: 25 }), PUZZLE);
});

test("with one template, every digit is that one and blanks stay blank", () => {
  const ones = PUZZLE.map((row) => row.map((v) => (v === 0 ? null : v)));
  const samples = samplePixels(toRgba(drawPuzzle(ones, { margin: 0 })), 8);
  assert.ok(isBlank(samples[2]));
  const { grid } = classifyCells(samples, 8, { zero: null, one: samples[0].features });
  assert.deepStrictEqual(grid, ones);
});
