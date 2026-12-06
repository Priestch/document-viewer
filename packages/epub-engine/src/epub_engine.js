// EpubEngine — the "epub" DocumentEngine over our format-isolated EPUB
// backend + worker (`./worker/epub-worker.js`) and shared paginator.

import { createInProcessBackend, assembleEpubBook } from "./book_backend.js";
import { createBookEngine } from "./book_engine.js";
import { createFormatWorkerBackend, createWorkerZip } from "./worker_backend.js";

export { createBookEngine };

/**
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 */

const EPUB_CAPABILITIES = /** @type {CapabilityFlags} */ ({
  pagination: "reflowing",
  address: "positional",
  delivery: "dom",
  reflow: true,
  textStyle: true,
  outline: true,
  annotationEditing: false,
  tts: true,
  zoom: false,
});

/**
 * Build the EPUB worker backend (`./worker/epub-worker.js`, fake-worker fallback).
 * @param {object} [options]
 * @param {"auto"|"worker"|"fake"} [options.mode]
 */
export function createEpubWorkerBackend({ mode = "auto" } = {}) {
  return createFormatWorkerBackend({
    format: "epub",
    mode,
    createWorker: () =>
      new Worker(new URL("./worker/epub-worker.js", import.meta.url), { type: "module" }),
    importWorker: () => import("./worker/epub-worker.js"),
    assembleSnapshot: async ({ snapshot, handler, revokeRPC }) => {
      const zip = createWorkerZip(handler, revokeRPC);
      zip.initSnapshot(snapshot);
      return assembleEpubBook(zip);
    },
  });
}

/**
 * Build an EpubEngine.
 *
 * @param {object} [options]
 * @param {string} [options.height] CSS height for the mounted view
 *   (default "100%" of the container).
 * @param {import("./book_backend.js").BookBackend|"in-process"} [options.backend]
 *   backend; defaults to the EPUB worker backend (bytes/inflation in a worker,
 *   fake-worker fallback). Pass `"in-process"` for the all-main-thread
 *   pipeline, or any BookBackend of your own.
 */
export function createEpubEngine(options = {}) {
  const { backend: backendOpt, ...rest } = options;
  const backend =
    backendOpt === "in-process"
      ? createInProcessBackend()
      : backendOpt ?? createEpubWorkerBackend();
  return createBookEngine({
    format: "epub",
    capabilities: EPUB_CAPABILITIES,
    label: "EpubEngine",
    backend,
    options: rest,
  });
}
