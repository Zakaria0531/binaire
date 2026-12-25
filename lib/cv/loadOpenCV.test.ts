import assert from "node:assert";
import { afterEach, beforeEach, test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createOpenCVLoader, OPENCV_INTEGRITY, OPENCV_URL } from "./loadOpenCV";

// Minimal browser stand-ins: the loader only needs window.cv and script tags.
class FakeScript extends EventTarget {
  src = "";
  async = false;
  remove() {
    scripts = scripts.filter((s) => s !== this);
  }
}

let scripts: FakeScript[] = [];
let win: { cv?: unknown };

beforeEach(() => {
  scripts = [];
  win = {};
  Object.assign(globalThis, {
    window: win,
    document: {
      createElement: () => new FakeScript(),
      querySelector: () => scripts[0] ?? null,
      body: { appendChild: (s: FakeScript) => scripts.push(s) },
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "document");
});

// Older OpenCV.js builds are Emscripten modules whose then() passes back the module
// itself. Awaiting it directly makes the browser unwrap it forever. The call
// cap turns that endless loop into a failing test.
function emscriptenModule() {
  let calls = 0;
  const cv: Record<string, unknown> = { Mat: class {} };
  cv.then = (fn: (m: unknown) => void) => {
    if (++calls < 50) fn(cv);
    return cv;
  };
  return cv;
}

function settles<T>(promise: Promise<T>): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("loader never settled")), 200),
    ),
  ]);
}

test("resolves when the module is a self-returning thenable", async () => {
  const load = createOpenCVLoader();
  const pending = load();
  win.cv = emscriptenModule();
  scripts[0].dispatchEvent(new Event("load"));
  assert.strictEqual(await settles(pending), win.cv);
});

test("resolves when such a module is already on the page", async () => {
  win.cv = emscriptenModule();
  assert.strictEqual(await settles(createOpenCVLoader()()), win.cv);
});

test("resolves when the script tag finished loading before this loader ran", async () => {
  createOpenCVLoader()();
  // Runtime still starting: the module exists but has no Mat yet.
  const cv: { Mat?: unknown; onRuntimeInitialized?: () => void } = {};
  win.cv = cv;
  const pending = createOpenCVLoader()();
  cv.Mat = class {};
  cv.onRuntimeInitialized?.();
  assert.strictEqual(await settles(pending), cv);
});

test("a failed load can be retried", async () => {
  const load = createOpenCVLoader();
  const first = load();
  scripts[0].dispatchEvent(new Event("error"));
  await assert.rejects(settles(first), /Failed to load/);

  const second = load();
  win.cv = emscriptenModule();
  scripts[0].dispatchEvent(new Event("load"));
  assert.strictEqual(await settles(second), win.cv);
});

test("a script that exposes no module rejects, and can be retried", async () => {
  const load = createOpenCVLoader();
  const first = load();
  scripts[0].dispatchEvent(new Event("load"));
  await assert.rejects(settles(first), /did not expose/);
  assert.strictEqual(scripts.length, 0);
  assert.notStrictEqual(load(), first);
});

test("resolves when the module is a real promise", async () => {
  const load = createOpenCVLoader();
  const pending = load();
  const cv = { Mat: class {} };
  win.cv = Promise.resolve(cv);
  scripts[0].dispatchEvent(new Event("load"));
  assert.strictEqual(await settles(pending), cv);
});

test("the integrity hash and version match the build that the tests use", () => {
  const dir = "node_modules/@techstark/opencv-js";
  const { version } = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
  assert.ok(OPENCV_URL.includes(`@${version}/`));
  const hash = createHash("sha384").update(readFileSync(`${dir}/dist/opencv.js`)).digest("base64");
  assert.strictEqual(OPENCV_INTEGRITY, `sha384-${hash}`);
});
