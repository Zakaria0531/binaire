import type { Grid } from "@/lib/solver/types";

// Draws puzzles as grayscale pixels, for tests. Digits are simple shapes: 0 is
// an upright ring and 1 is a bar with a foot, like most printed fonts.

export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

export interface DrawOptions {
  cell?: number; // pixels per cell
  margin?: number; // paper around the grid
  border?: number; // outer line thickness
  line?: number; // inner line thickness
  ink?: number;
  paper?: number;
  // Moves the digit in a cell away from the middle, in pixels.
  shift?: (row: number, col: number) => [number, number];
}

export function drawPuzzle(grid: Grid, options: DrawOptions = {}): GrayImage {
  const { cell = 40, margin = 30, border = 4, line = 2, ink = 20, paper = 245 } = options;
  const n = grid.length;
  const size = n * cell + 2 * margin;
  const data = new Uint8Array(size * size).fill(paper);
  const rect = (x: number, y: number, w: number, h: number) => {
    for (let yy = Math.max(0, y); yy < Math.min(size, y + h); yy++) {
      for (let xx = Math.max(0, x); xx < Math.min(size, x + w); xx++) data[yy * size + xx] = ink;
    }
  };

  for (let k = 0; k <= n; k++) {
    const t = k === 0 || k === n ? border : line;
    const at = margin + k * cell - (t >> 1);
    rect(at, margin - (border >> 1), t, n * cell + border);
    rect(margin - (border >> 1), at, n * cell + border, t);
  }

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const [dx, dy] = options.shift?.(r, c) ?? [0, 0];
      const cx = margin + (c + 0.5) * cell + dx;
      const cy = margin + (r + 0.5) * cell + dy;
      const h = cell * 0.26;
      const w = cell * 0.17;
      if (grid[r][c] === 1) {
        rect(Math.round(cx - cell * 0.04), Math.round(cy - h), Math.round(cell * 0.09), Math.round(2 * h));
        rect(Math.round(cx - w), Math.round(cy + h - 3), Math.round(2 * w), 3);
      } else if (grid[r][c] === 0) {
        for (let y = Math.floor(cy - h); y <= cy + h; y++) {
          for (let x = Math.floor(cx - w); x <= cx + w; x++) {
            const outer = ((x - cx) / w) ** 2 + ((y - cy) / h) ** 2;
            const inner = ((x - cx) / (w * 0.5)) ** 2 + ((y - cy) / (h * 0.68)) ** 2;
            if (outer <= 1 && inner >= 1) data[y * size + x] = ink;
          }
        }
      }
    }
  }
  return { data, width: size, height: size };
}

export function toRgba(image: GrayImage) {
  const data = new Uint8ClampedArray(image.data.length * 4);
  image.data.forEach((v, i) => data.fill(v, i * 4, i * 4 + 3));
  return { ...image, data };
}

export function parseGrid(text: string): Grid {
  return text
    .trim()
    .split(/\s+/)
    .map((row) => [...row].map((ch) => (ch === "." ? null : ch === "1" ? 1 : 0)));
}
