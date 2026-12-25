import { loadOpenCV } from "./loadOpenCV";
import type { Mat, OpenCV } from "./opencv";

// A corner point in source-image pixel coordinates.
export interface Corner {
  x: number;
  y: number;
}

// Four corners ordered top-left, top-right, bottom-right, bottom-left.
export type Quad = [Corner, Corner, Corner, Corner];

export interface WarpResult {
  // The perspective-corrected square as a canvas, ready for cell slicing.
  canvas: HTMLCanvasElement;
  // The corners that were used, in source-image coordinates.
  corners: Quad;
  // Side length in pixels of the square canvas.
  side: number;
}

// Pixels allocated per cell in the warped output. The square side is n*cellPx so
// it always divides evenly into an n x n grid.
const CELL_PX = 44;

function outputSide(n: number): number {
  return n * CELL_PX;
}

// Detection runs on a copy with this long side, so its pixel-based settings mean
// the same for a 270 px screenshot and a 12-megapixel photo.
const DETECT_SIDE = 1200;

// Larger photos are scaled down first: cells do not need the extra pixels, and
// OpenCV.js has a limited heap.
const MAX_SOURCE_SIDE = 2400;

// How far a pixel must differ from its surroundings to count as a grid line.
const LINE_CONTRAST = 8;

// Smallest share of the image the grid may cover. Kept low because every
// candidate must also pass the grid-line check below.
const MIN_AREA_FRACTION = 0.03;

// Pixels per cell when checking a candidate for grid lines.
const SCORE_CELL_PX = 16;
const LINE_TOLERANCE_PX = 2;

// A candidate must score at least this much to be accepted as an n x n grid.
const MIN_GRID_SCORE = 0.45;

// The whole image counts as the grid only when the lines run from edge to edge.
// With paper around the grid they stop short, and score lower.
const MIN_WHOLE_IMAGE_SCORE = 0.7;

// Order four corner points as [tl, tr, br, bl]: clockwise, starting from the one
// nearest the image origin.
function orderCorners(points: Corner[]): Quad {
  const cx = points.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / 4;
  const clockwise = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  let start = 0;
  clockwise.forEach((p, i) => {
    if (p.x + p.y < clockwise[start].x + clockwise[start].y) start = i;
  });
  return [0, 1, 2, 3].map((i) => clockwise[(start + i) % 4]) as Quad;
}

function quadArea(q: Quad): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function warpMat(cv: OpenCV, src: Mat, corners: Quad, side: number): Mat {
  const from = cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap((p) => [p.x, p.y]));
  const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, side, 0, side, side, 0, side]);
  const M = cv.getPerspectiveTransform(from, to);
  const dst = new cv.Mat();
  try {
    cv.warpPerspective(src, dst, M, new cv.Size(side, side));
    return dst;
  } finally {
    from.delete();
    to.delete();
    M.delete();
  }
}

// How much a quad looks like an n x n grid, from about 0 to 1: the share of each
// expected inner line that is really drawn, minus the share of "line" pixels
// halfway between those lines. Page edges, photo frames and grids of another
// size all score low. The lines count by their weakest quarter, not by their
// average: in a 6 x 6 grid read as 12 x 12, half of the lines do exist.
function gridScore(cv: OpenCV, lines: Mat, quad: Quad, n: number): number {
  const side = n * SCORE_CELL_PX;
  const flat = warpMat(cv, lines, quad, side);
  try {
    const { data } = flat;
    const coverage = (center: number, vertical: boolean): number => {
      let hits = 0;
      for (let along = 0; along < side; along++) {
        for (let d = -LINE_TOLERANCE_PX; d <= LINE_TOLERANCE_PX; d++) {
          const across = center + d;
          if (data[vertical ? along * side + across : across * side + along] > 127) {
            hits++;
            break;
          }
        }
      }
      return hits / side;
    };

    const onLines: number[] = [];
    for (let k = 1; k < n; k++) {
      onLines.push(coverage(k * SCORE_CELL_PX, true), coverage(k * SCORE_CELL_PX, false));
    }
    onLines.sort((a, b) => a - b);
    let between = 0;
    for (let k = 0; k < n; k++) {
      const center = (k + 0.5) * SCORE_CELL_PX;
      between += coverage(center, true) + coverage(center, false);
    }
    return onLines[onLines.length >> 2] - between / (2 * n);
  } finally {
    flat.delete();
  }
}

// Collect four-sided outlines from a black-and-white line image. The image is
// padded so that a border lying on the very edge of the photo stays closed.
function outlineQuads(cv: OpenCV, lines: Mat): Quad[] {
  const { rows, cols } = lines;
  const padded = new cv.Mat();
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  const quads: Quad[] = [];
  try {
    cv.copyMakeBorder(lines, padded, 2, 2, 2, 2, cv.BORDER_CONSTANT, new cv.Scalar(0));
    cv.findContours(padded, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      if (cv.contourArea(contour) > rows * cols * MIN_AREA_FRACTION) {
        const approx = new cv.Mat();
        cv.approxPolyDP(contour, approx, 0.02 * cv.arcLength(contour, true), true);
        if (approx.rows === 4) {
          const points: Corner[] = [];
          for (let p = 0; p < 4; p++) {
            points.push({ x: approx.data32S[p * 2] - 2, y: approx.data32S[p * 2 + 1] - 2 });
          }
          quads.push(orderCorners(points));
        }
        approx.delete();
      }
      contour.delete();
    }
  } finally {
    padded.delete();
    contours.delete();
    hierarchy.delete();
  }
  return quads;
}

// Find the n x n puzzle grid in a grayscale image. Returns null when nothing
// looks like one (caller falls back to manual corner selection).
export function findGridQuad(cv: OpenCV, gray: Mat, n: number): Quad | null {
  const scale = DETECT_SIDE / Math.max(gray.rows, gray.cols);
  const small = new cv.Mat();
  const lines = new cv.Mat();
  const kernel = new cv.Mat();
  const found: { quad: Quad; score: number }[] = [];

  try {
    const width = Math.round(gray.cols * scale);
    const height = Math.round(gray.rows * scale);
    cv.resize(
      gray, small, new cv.Size(width, height), 0, 0,
      scale < 1 ? cv.INTER_AREA : cv.INTER_LINEAR,
    );
    cv.GaussianBlur(small, small, new cv.Size(5, 5), 0);

    // Compare each pixel with its own neighbourhood, so shadows do not matter.
    // First dark lines on a light background, then the reverse.
    for (const darkLines of [true, false]) {
      cv.adaptiveThreshold(
        small, lines, 255, cv.ADAPTIVE_THRESH_MEAN_C,
        darkLines ? cv.THRESH_BINARY_INV : cv.THRESH_BINARY,
        31, darkLines ? LINE_CONTRAST : -LINE_CONTRAST,
      );
      cv.dilate(lines, lines, kernel); // close small gaps in the lines

      // The whole image is a candidate too: a screenshot may be cropped to the
      // grid with no outer border left.
      const whole: Quad = [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: width, y: height },
        { x: 0, y: height },
      ];
      for (const quad of [...outlineQuads(cv, lines), whole]) {
        const score = gridScore(cv, lines, quad, n);
        const needed = quad === whole ? MIN_WHOLE_IMAGE_SCORE : MIN_GRID_SCORE;
        if (score >= needed) found.push({ quad, score });
      }
    }
  } finally {
    small.delete();
    lines.delete();
    kernel.delete();
  }

  // Both sides of the border line give nearly equal scores; take the larger.
  const top = Math.max(...found.map((f) => f.score));
  const best = found
    .filter((f) => f.score > top - 0.1)
    .sort((a, b) => quadArea(b.quad) - quadArea(a.quad))[0];
  return best ? (best.quad.map((p) => ({ x: p.x / scale, y: p.y / scale })) as Quad) : null;
}

// Read an image into OpenCV, scaled down when it is very large. `scale` converts
// source-image coordinates to coordinates in the returned Mat.
function readImage(
  cv: OpenCV,
  image: HTMLImageElement | HTMLCanvasElement,
): { src: Mat; scale: number } {
  const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
  const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
  const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not obtain a 2D context to read the image.");
  // Transparent images would otherwise turn black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { src: cv.imread(canvas), scale };
}

// Warp the region bounded by `corners` to a flat square canvas of side n*CELL_PX.
export function warpToSquare(
  cv: OpenCV,
  image: HTMLImageElement | HTMLCanvasElement,
  corners: Quad,
  n: number,
): WarpResult {
  const side = outputSide(n);
  const { src, scale } = readImage(cv, image);
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  try {
    const scaled = corners.map((p) => ({ x: p.x * scale, y: p.y * scale })) as Quad;
    const dst = warpMat(cv, src, scaled, side);
    try {
      cv.imshow(canvas, dst);
    } finally {
      dst.delete();
    }
  } finally {
    src.delete();
  }
  return { canvas, corners, side };
}

// End-to-end: load OpenCV, auto-detect the grid quad, and warp it. Returns null
// (with the loaded cv still cached) when auto-detection fails, so the UI can
// switch to the manual four-corner tool and call `warpWithCorners`.
export async function detectAndWarp(
  image: HTMLImageElement,
  n: number,
): Promise<WarpResult | null> {
  const cv = await loadOpenCV();
  const { src, scale } = readImage(cv, image);
  const gray = new cv.Mat();
  let quad: Quad | null;
  try {
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    quad = findGridQuad(cv, gray, n);
  } finally {
    src.delete();
    gray.delete();
  }
  if (!quad) return null;
  const corners = quad.map((p) => ({ x: p.x / scale, y: p.y / scale })) as Quad;
  return warpToSquare(cv, image, corners, n);
}

// A sensible default quad (inset rectangle) to seed the manual corner tool when
// auto-detection fails.
export function defaultQuad(width: number, height: number): Quad {
  const mx = width * 0.1;
  const my = height * 0.1;
  return [
    { x: mx, y: my },
    { x: width - mx, y: my },
    { x: width - mx, y: height - my },
    { x: mx, y: height - my },
  ];
}

// Re-export a manual warp helper that loads cv itself, for the fallback path.
export async function warpWithCorners(
  image: HTMLImageElement | HTMLCanvasElement,
  corners: Quad,
  n: number,
): Promise<WarpResult> {
  const cv = await loadOpenCV();
  return warpToSquare(cv, image, corners, n);
}
