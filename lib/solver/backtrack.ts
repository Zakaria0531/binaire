import type { CellValue, Grid } from "./types";

// Backtracking fallback with second-solution counting. This lets the caller tell
// apart the three outcomes: unique solution, multiple solutions (usually an
// extraction error rather than a truly ambiguous puzzle), and no solution.

type Orient = "row" | "col";

function getLine(grid: Grid, n: number, orient: Orient, i: number): CellValue[] {
  const line: CellValue[] = [];
  for (let j = 0; j < n; j++) {
    line.push(orient === "row" ? grid[i][j] : grid[j][i]);
  }
  return line;
}

// A single line is valid if it has no three-in-a-row, and neither digit exceeds
// N/2. Ignores empty cells, so it holds for partial lines too.
function lineOk(line: CellValue[], n: number): boolean {
  const half = n / 2;
  let zeros = 0;
  let ones = 0;
  for (let k = 0; k < n; k++) {
    const v = line[k];
    if (v === 0) zeros++;
    else if (v === 1) ones++;
    if (k >= 2 && v !== null && v === line[k - 1] && v === line[k - 2]) {
      return false;
    }
  }
  return zeros <= half && ones <= half;
}

function isComplete(line: CellValue[]): boolean {
  return !line.includes(null);
}

function linesEqual(a: CellValue[], b: CellValue[]): boolean {
  for (let k = 0; k < a.length; k++) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

// No two completed rows may be identical, and likewise for columns.
function noDuplicateLines(grid: Grid, n: number, orient: Orient): boolean {
  const complete: CellValue[][] = [];
  for (let i = 0; i < n; i++) {
    const line = getLine(grid, n, orient, i);
    if (isComplete(line)) complete.push(line);
  }
  for (let a = 0; a < complete.length; a++) {
    for (let b = a + 1; b < complete.length; b++) {
      if (linesEqual(complete[a], complete[b])) return false;
    }
  }
  return true;
}

// Full validity check for the pre-filled cells of a grid, covering all four
// rules. Used once up front so fixed cells that already violate a rule are
// reported as unsolvable rather than silently accepted.
export function validateGrid(grid: Grid, n: number): boolean {
  for (const orient of ["row", "col"] as Orient[]) {
    for (let i = 0; i < n; i++) {
      if (!lineOk(getLine(grid, n, orient, i), n)) return false;
    }
    if (!noDuplicateLines(grid, n, orient)) return false;
  }
  return true;
}

export interface BacktrackResult {
  // Number of solutions found, capped at `limit`.
  count: number;
  // The first solution found, or null when there are none.
  solution: Grid | null;
  // False when the search ran out of time before it could be sure of `count`.
  complete: boolean;
}

// For each cell of a line, which digits appear in at least one way to finish the
// line legally (balanced, no three in a row)? Returns null when there is no way.
//
// Walks the line in both directions over the states "ones so far, last digit,
// how many times it just repeated". A digit is possible at k when some state
// reachable from the left through it can still reach a balanced end.
function possibleValues(line: CellValue[], n: number): [boolean, boolean][] | null {
  const half = n / 2;
  const width = (half + 1) * 4;
  // The state after adding v to a state with k cells filled, or -1 if illegal.
  const step = (k: number, state: number, v: 0 | 1): number => {
    const ones = state >> 2;
    const last = (state >> 1) & 1;
    const repeated = state & 1;
    const nextOnes = ones + v;
    if (nextOnes > half || k + 1 - nextOnes > half) return -1;
    if (k > 0 && v === last && repeated) return -1;
    return (nextOnes << 2) | (v << 1) | (k > 0 && v === last ? 1 : 0);
  };

  const reachable = Array.from({ length: n + 1 }, () => new Uint8Array(width));
  reachable[0][0] = 1;
  for (let k = 0; k < n; k++) {
    for (let state = 0; state < width; state++) {
      if (!reachable[k][state]) continue;
      for (const v of [0, 1] as const) {
        if (line[k] !== null && line[k] !== v) continue;
        const next = step(k, state, v);
        if (next >= 0) reachable[k + 1][next] = 1;
      }
    }
  }

  // The digit limits in step() mean every state left at the end is balanced.
  const possible = line.map((): [boolean, boolean] => [false, false]);
  let canFinish = reachable[n];
  if (!canFinish.includes(1)) return null;
  for (let k = n - 1; k >= 0; k--) {
    const here = new Uint8Array(width);
    for (let state = 0; state < width; state++) {
      if (!reachable[k][state]) continue;
      for (const v of [0, 1] as const) {
        if (line[k] !== null && line[k] !== v) continue;
        const next = step(k, state, v);
        if (next >= 0 && canFinish[next]) {
          here[state] = 1;
          possible[k][v] = true;
        }
      }
    }
    canFinish = here;
  }
  return possible;
}

// Fill every cell that has one possible digit left after the cells in `queue`
// changed. Each filled cell is added to `trail` so the caller can undo it.
// Returns false when some line can no longer be finished.
function propagate(grid: Grid, n: number, queue: [number, number][], trail: [number, number][]): boolean {
  for (let q = 0; q < queue.length; q++) {
    for (const orient of ["row", "col"] as Orient[]) {
      const index = queue[q][orient === "row" ? 0 : 1];
      const line = getLine(grid, n, orient, index);
      const possible = possibleValues(line, n);
      if (!possible) return false;

      for (let k = 0; k < n; k++) {
        if (line[k] !== null || (possible[k][0] && possible[k][1])) continue;
        const cell: [number, number] = orient === "row" ? [index, k] : [k, index];
        line[k] = possible[k][1] ? 1 : 0;
        grid[cell[0]][cell[1]] = line[k];
        trail.push(cell);
        queue.push(cell);
      }

      if (isComplete(line)) {
        for (let other = 0; other < n; other++) {
          if (other !== index && linesEqual(getLine(grid, n, orient, other), line)) return false;
        }
      }
    }
  }
  return true;
}

// Empty cells, those in the fullest rows and columns first. Trying a digit there
// has the most effect.
function emptyCells(grid: Grid, n: number): [number, number][] {
  const rowEmpty = grid.map((row) => row.filter((v) => v === null).length);
  const colEmpty = grid.map((_, c) => grid.filter((row) => row[c] === null).length);
  const cells: [number, number][] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (grid[r][c] === null) cells.push([r, c]);
  }
  const score = ([r, c]: [number, number]) =>
    Math.min(rowEmpty[r], colEmpty[c]) * 100 + rowEmpty[r] + colEmpty[c];
  return cells.sort((a, b) => score(a) - score(b));
}

// Cells tried at each step of the search before choosing one to guess.
const PROBES = 24;

// Count solutions of the puzzle, stopping once `limit` are found. Treats every
// already-filled cell as fixed and only assigns the empty ones. When `maxMs`
// runs out, `complete` is false and `count` is only a minimum.
export function countSolutions(input: Grid, limit = 2, maxMs = Infinity): BacktrackResult {
  const n = input.length;
  if (!validateGrid(input, n)) return { count: 0, solution: null, complete: true };

  const deadline = performance.now() + maxMs;
  const grid: Grid = input.map((r) => r.slice());
  let count = 0;
  let solution: Grid | null = null;
  let complete = true;

  const undo = (trail: [number, number][]) => {
    for (const [r, c] of trail) grid[r][c] = null;
  };

  // Set one cell and everything that follows from it. Returns the cells that
  // were filled, or null (with the grid restored) when that breaks a rule.
  const place = ([r, c]: [number, number], v: 0 | 1): [number, number][] | null => {
    const trail: [number, number][] = [[r, c]];
    grid[r][c] = v;
    if (propagate(grid, n, [[r, c]], trail)) return trail;
    undo(trail);
    return null;
  };

  const search = (): void => {
    if (performance.now() > deadline) {
      complete = false;
      return;
    }
    const settled: [number, number][] = [];
    let guess: [number, number] | null = null;

    // Try both digits in the most promising cells. If one digit breaks a rule,
    // the other is certain, so keep it and start over. Otherwise guess in the
    // cell where both digits have the most consequences.
    for (let again = true; again; ) {
      again = false;
      guess = null;
      let bestEffect = -1;
      for (const cell of emptyCells(grid, n).slice(0, PROBES)) {
        const zero = place(cell, 0);
        if (zero) undo(zero);
        const one = place(cell, 1);
        if (zero && one) {
          undo(one);
          const effect = zero.length * one.length;
          if (effect > bestEffect) {
            bestEffect = effect;
            guess = cell;
          }
          continue;
        }
        const certain = one ?? (zero && place(cell, 0));
        if (!certain) {
          undo(settled);
          return;
        }
        settled.push(...certain);
        again = true;
        break;
      }
    }

    if (!guess) {
      count++;
      solution ??= grid.map((r) => r.slice());
    } else {
      for (const v of [0, 1] as const) {
        const trail = place(guess, v);
        if (!trail) continue;
        search();
        undo(trail);
        if (count >= limit || !complete) break;
      }
    }
    undo(settled);
  };

  // Start from what the given cells already force.
  const all = Array.from({ length: n }, (_, i): [number, number] => [i, i]);
  if (propagate(grid, n, all, [])) search();
  return { count, solution, complete: complete || count >= limit };
}
