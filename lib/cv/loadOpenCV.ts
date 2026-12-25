import type { OpenCV } from "./opencv";

// Lazy CDN loader for the OpenCV.js WASM build. The bundle is several MB, so it
// is only injected on first call (i.e. when the user actually enters the
// detection flow), never on initial page load.

// OpenCV 4.12.0. This is the official docs.opencv.org build with one word added
// ("var"), compared on 2026-12-25. Do not go back to the npm package named
// "opencv.js": it has a malware advisory (GHSA-5hxw-r847-qfwp).
//
// The hash makes the browser refuse any other file. Change both together, and
// keep the @techstark/opencv-js dev dependency on the same version.
export const OPENCV_URL =
  "https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.12.0-release.1/dist/opencv.js";
export const OPENCV_INTEGRITY =
  "sha384-i8A4fJEsRcMFMyEEDNri/2MR12DhkFLlUF+9oxUrxs6prIcRj7YtWAQ1OJ+iE0C7";

type MaybeCv = {
  cv?: unknown;
};

// A cv instance is "ready" once its WASM runtime has initialized, which we
// detect by the presence of the Mat constructor.
function isReady(candidate: unknown): candidate is OpenCV {
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    typeof (candidate as { Mat?: unknown }).Mat === "function"
  );
}

function injectAndWait(): Promise<OpenCV> {
  return new Promise<OpenCV>((resolve, reject) => {
    const w = window as Window & MaybeCv;

    const finish = (instance: OpenCV) => {
      // Some Emscripten builds have a then() that passes back the module itself.
      // Resolving a promise with it would call that then() again, forever, and
      // freeze the page. Remove it before the module goes through a promise.
      delete (instance as { then?: unknown }).then;
      w.cv = instance;
      resolve(instance);
    };

    const onModule = () => {
      const loaded = w.cv;
      if (isReady(loaded)) {
        finish(loaded);
      } else if (loaded && typeof (loaded as { then?: unknown }).then === "function") {
        // Either a promise for the module, or a module still starting up whose
        // then() waits for the runtime.
        (loaded as PromiseLike<OpenCV>).then(finish, reject);
      } else if (loaded && typeof loaded === "object") {
        (loaded as { onRuntimeInitialized?: () => void }).onRuntimeInitialized = () => {
          if (isReady(w.cv)) finish(w.cv);
          else reject(new Error("OpenCV.js initialized without a usable runtime."));
        };
      } else {
        script?.remove();
        reject(new Error("OpenCV.js loaded but did not expose the cv module."));
      }
    };

    let script = document.querySelector<HTMLScriptElement>(`script[src="${OPENCV_URL}"]`);

    // The script already ran, so its load event will not fire again.
    if (w.cv) {
      onModule();
      return;
    }

    const isNew = !script;
    script ??= document.createElement("script");
    script.addEventListener("load", onModule, { once: true });
    script.addEventListener(
      "error",
      () => {
        script?.remove();
        reject(new Error("Failed to load OpenCV.js from CDN."));
      },
      { once: true },
    );
    if (isNew) {
      script.src = OPENCV_URL;
      script.async = true;
      script.integrity = OPENCV_INTEGRITY;
      script.crossOrigin = "anonymous"; // needed for the integrity check
      document.body.appendChild(script);
    }
  });
}

// Exported so tests can start from a loader with nothing cached.
export function createOpenCVLoader(): () => Promise<OpenCV> {
  let cached: Promise<OpenCV> | null = null;

  return () => {
    if (typeof window === "undefined") {
      return Promise.reject(new Error("OpenCV.js can only be loaded in the browser."));
    }
    if (!cached) {
      const attempt = injectAndWait();
      cached = attempt;
      // Forget a failed attempt so the next call tries again.
      attempt.catch(() => {
        if (cached === attempt) cached = null;
      });
    }
    return cached;
  };
}

export const loadOpenCV = createOpenCVLoader();
