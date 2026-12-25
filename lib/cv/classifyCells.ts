import type { CellValue, Grid } from "@/lib/solver/types";

// Cell classification runs on the perspective-corrected square canvas produced
// by detectGrid. It uses plain pixel access (no OpenCV needed here):
//   1. slice the square into n x n cells,
//   2. in each cell, separate the digit from the paper and from bits of grid
//      line; a cell with no digit is blank,
//   3. center and scale each digit, so its position in the cell does not matter,
//   4. 0 vs 1 via normalized cross-correlation against templates the user
//      captured from two cells of their own grid.

// Each digit is scaled to a FEAT x FEAT patch, keeping its proportions.
const FEAT = 24;

// Fraction of the cell (each side) to trim before sampling, to avoid most of
// the grid lines that bound every cell.
const INSET = 0.08;

// The middle of the sampled area. A digit reaches into it; leftover grid lines
// along the cell edge do not.
const CORE_START = 0.28;
const CORE_END = 0.72;

// Least contrast with the cell background (out of 255) that can be ink, and the
// same as a fraction of the background, for bright cells with faint shading.
const MIN_CONTRAST = 18;
const MIN_RELATIVE_CONTRAST = 0.15;

// Smallest digit: share of the sampled area it inks, and height as a share of
// the sampled height. Anything smaller is a speck.
const MIN_INK = 0.012;
const MIN_HEIGHT = 0.22;

export interface CellSample {
  row: number;
  col: number;
  index: number; // row-major index, = row * n + col
  inkRatio: number; // share of the sampled area covered by the digit, 0 if blank
  features: Float32Array; // length FEAT*FEAT, zero-mean unit-norm (all-zero if blank)
}

// A template is null when the puzzle shows none of that digit.
export interface Templates {
  zero: Float32Array | null;
  one: Float32Array | null;
}

export interface ClassifyResult {
  grid: Grid;
  // Match margin per filled cell (|ncc0 - ncc1|); low margins flag likely
  // misreads for the user to double-check. null for blank cells, and when there
  // is only one template to match.
  confidence: (number | null)[][];
}

function toGray(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function median(values: Float32Array): number {
  const sorted = values.slice().sort();
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Build a zero-mean, unit-norm feature vector from an already-computed FEAT*FEAT
// grayscale patch. Returns all-zeros when the patch is flat (no contrast).
function normalizeFeatures(patch: Float32Array): Float32Array {
  const n = patch.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += patch[i];
  mean /= n;

  const out = new Float32Array(n);
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = patch[i] - mean;
    out[i] = v;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-6) return out; // flat patch -> all zeros
  for (let i = 0; i < n; i++) out[i] /= norm;
  return out;
}

// Mark the ink of the digit in a w x w cell. Groups of touching ink pixels count
// only when they reach the middle of the cell, which drops leftover grid lines.
function digitMask(contrast: Float32Array, w: number, threshold: number): Uint8Array {
  const mask = new Uint8Array(w * w);
  const seen = new Uint8Array(w * w);
  const lo = w * CORE_START;
  const hi = w * CORE_END;

  for (let start = 0; start < w * w; start++) {
    if (seen[start] || contrast[start] <= threshold) continue;
    const group = [start];
    seen[start] = 1;
    let reachesCore = false;
    for (let i = 0; i < group.length; i++) {
      const x = group[i] % w;
      const y = (group[i] - x) / w;
      if (x >= lo && x < hi && y >= lo && y < hi) reachesCore = true;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(w - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
          const p = yy * w + xx;
          if (!seen[p] && contrast[p] > threshold) {
            seen[p] = 1;
            group.push(p);
          }
        }
      }
    }
    // Single specks of noise are dropped too.
    if (reachesCore && group.length >= Math.max(4, w * w * 0.004)) {
      for (const p of group) mask[p] = 1;
    }
  }
  return mask;
}

function sampleCell(grays: Float32Array, w: number): Pick<CellSample, "inkRatio" | "features"> {
  const blank = { inkRatio: 0, features: new Float32Array(FEAT * FEAT) };

  // Background = median gray. Paper is most of any cell, even one with a bold
  // digit or thick borders along its sides.
  const bg = median(grays);

  // Ink differs from the background by at least half as much as the strongest
  // pixels in the middle do. This adapts to faint print and dark corners.
  const contrast = grays.map((g) => Math.abs(g - bg));
  const core: number[] = [];
  for (let y = Math.floor(w * CORE_START); y < w * CORE_END; y++) {
    for (let x = Math.floor(w * CORE_START); x < w * CORE_END; x++) core.push(contrast[y * w + x]);
  }
  core.sort((a, b) => a - b);
  const strongest = core[Math.floor(core.length * 0.97)];
  const threshold = Math.max(MIN_CONTRAST, bg * MIN_RELATIVE_CONTRAST, strongest * 0.5);
  if (strongest <= threshold) return blank;

  const mask = digitMask(contrast, w, threshold);
  let ink = 0;
  let x0 = w;
  let x1 = -1;
  let y0 = w;
  let y1 = -1;
  for (let p = 0; p < w * w; p++) {
    if (!mask[p]) continue;
    const x = p % w;
    const y = (p - x) / w;
    ink++;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  if (ink < w * w * MIN_INK || y1 - y0 + 1 < w * MIN_HEIGHT) return blank;

  // Scale the digit's bounding box into the patch, centered.
  const size = Math.max(x1 - x0, y1 - y0) + 1;
  const left = (x0 + x1 + 1 - size) / 2;
  const top = (y0 + y1 + 1 - size) / 2;
  const patch = new Float32Array(FEAT * FEAT);
  const SUB = 3; // samples per patch pixel, per axis
  for (let fy = 0; fy < FEAT; fy++) {
    for (let fx = 0; fx < FEAT; fx++) {
      let sum = 0;
      for (let sy = 0; sy < SUB; sy++) {
        for (let sx = 0; sx < SUB; sx++) {
          const x = Math.floor(left + ((fx + (sx + 0.5) / SUB) * size) / FEAT);
          const y = Math.floor(top + ((fy + (sy + 0.5) / SUB) * size) / FEAT);
          if (x >= 0 && y >= 0 && x < w && y < w) sum += mask[y * w + x];
        }
      }
      patch[fy * FEAT + fx] = sum;
    }
  }
  return { inkRatio: ink / (w * w), features: normalizeFeatures(patch) };
}

// Sample every cell of a square RGBA image, in row-major order. The features feed
// both template capture and matching.
export function samplePixels(
  image: { data: ArrayLike<number>; width: number; height: number },
  n: number,
): CellSample[] {
  const cell = Math.min(image.width, image.height) / n;
  const w = Math.max(1, Math.round(cell * (1 - 2 * INSET)));
  const samples: CellSample[] = [];

  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const left = Math.round((col + INSET) * cell);
      const top = Math.round((row + INSET) * cell);
      const grays = new Float32Array(w * w);
      for (let y = 0; y < w; y++) {
        for (let x = 0; x < w; x++) {
          const p = ((top + y) * image.width + left + x) * 4;
          grays[y * w + x] = toGray(image.data[p], image.data[p + 1], image.data[p + 2]);
        }
      }
      samples.push({ row, col, index: row * n + col, ...sampleCell(grays, w) });
    }
  }
  return samples;
}

// Sample every cell of the warped square canvas.
export function sampleCells(canvas: HTMLCanvasElement, n: number): CellSample[] {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not obtain a 2D context for cell sampling.");
  return samplePixels(ctx.getImageData(0, 0, canvas.width, canvas.height), n);
}

export function isBlank(sample: CellSample): boolean {
  return sample.inkRatio === 0;
}

// Normalized cross-correlation of two equal-length, unit-norm vectors = dot.
function ncc(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

// Classify all sampled cells into a Grid using captured 0/1 templates.
export function classifyCells(
  samples: CellSample[],
  n: number,
  templates: Templates,
): ClassifyResult {
  const grid: Grid = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => null as CellValue),
  );
  const confidence: (number | null)[][] = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => null as number | null),
  );

  for (const s of samples) {
    if (isBlank(s)) continue;
    if (!templates.zero || !templates.one) {
      grid[s.row][s.col] = templates.one ? 1 : 0;
      continue;
    }
    const c0 = ncc(s.features, templates.zero);
    const c1 = ncc(s.features, templates.one);
    grid[s.row][s.col] = c1 >= c0 ? 1 : 0;
    confidence[s.row][s.col] = Math.abs(c1 - c0);
  }

  return { grid, confidence };
}
