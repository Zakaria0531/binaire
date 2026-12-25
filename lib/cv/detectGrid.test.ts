import assert from "node:assert";
import { createRequire } from "node:module";
import { before, test } from "node:test";
import { findGridQuad, type Quad } from "./detectGrid";
import type { Mat, OpenCV } from "./opencv";
import { drawPuzzle, parseGrid, type GrayImage } from "./testGrid";

// The dev dependency is the same file that the app loads from the CDN.
let cv: OpenCV;
before(async () => {
  let loaded = createRequire(import.meta.url)("@techstark/opencv-js");
  if (loaded instanceof Promise) loaded = await loaded;
  if (!loaded.Mat) await new Promise<void>((done) => (loaded.onRuntimeInitialized = done));
  cv = loaded;
});

const PUZZLE = parseGrid("0...1. .1..0. 1..0.. ..1..0 .0..1. 1....0");

function toMat(image: GrayImage): Mat {
  const mat = new cv.Mat(image.height, image.width, cv.CV_8UC1);
  mat.data.set(image.data);
  return mat;
}

function detect(image: GrayImage, n = 6): Quad | null {
  const mat = toMat(image);
  try {
    return findGridQuad(cv, mat, n);
  } finally {
    mat.delete();
  }
}

function assertNear(actual: Quad | null, expected: Quad, tolerance: number) {
  assert.ok(actual, "expected a grid");
  actual.forEach((p, i) => {
    const off = Math.hypot(p.x - expected[i].x, p.y - expected[i].y);
    assert.ok(off <= tolerance, `corner ${i} is ${off.toFixed(1)}px off`);
  });
}

function square(from: number, to: number): Quad {
  return [
    { x: from, y: from },
    { x: to, y: from },
    { x: to, y: to },
    { x: from, y: to },
  ];
}

test("finds a clean grid", () => {
  assertNear(detect(drawPuzzle(PUZZLE)), square(30, 270), 5);
});

test("finds a grid cropped to its own border", () => {
  assertNear(detect(drawPuzzle(PUZZLE, { margin: 0 })), square(0, 240), 5);
});

test("finds a grid with no outer border left", () => {
  assertNear(detect(drawPuzzle(PUZZLE, { margin: 0, border: 0 })), square(0, 240), 5);
});

test("finds light lines on a dark background", () => {
  assertNear(detect(drawPuzzle(PUZZLE, { ink: 230, paper: 25 })), square(30, 270), 5);
});

test("finds a skewed, noisy, unevenly lit grid in a large photo", () => {
  const flat = toMat(drawPuzzle(PUZZLE));
  const corners: Quad = [
    { x: 700, y: 420 },
    { x: 2300, y: 560 },
    { x: 2420, y: 2150 },
    { x: 560, y: 2010 },
  ];
  const from = cv.matFromArray(4, 1, cv.CV_32FC2, [30, 30, 270, 30, 270, 270, 30, 270]);
  const to = cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap((p) => [p.x, p.y]));
  const M = cv.getPerspectiveTransform(from, to);
  const photo = new cv.Mat();
  const size = 2800;
  cv.warpPerspective(flat, photo, M, new cv.Size(size, size));

  // Outside the paper is black, like a dark table. Add shadow and noise.
  let seed = 1;
  const data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 48271) % 2147483647;
    const shadow = 1 - (0.6 * (i % size)) / size;
    data[i] = Math.max(0, Math.min(255, photo.data[i] * shadow + (seed % 25) - 12));
  }
  [flat, from, to, M, photo].forEach((m) => m.delete());
  // The outline follows the outer edge of the border line, about 14px out here.
  assertNear(detect({ data, width: size, height: size }), corners, 30);
});

test("rejects a grid of another size", () => {
  assert.strictEqual(detect(drawPuzzle(PUZZLE), 8), null);
  assert.strictEqual(detect(drawPuzzle(PUZZLE), 12), null);
});

test("rejects an image without a grid", () => {
  const width = 400;
  assert.strictEqual(detect({ data: new Uint8Array(width * width).fill(230), width, height: width }), null);
});
