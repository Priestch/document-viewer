// CbzEngine — the "cbz" DocumentEngine (comic book archive) over its own
// isolated CBZ worker (`./worker/cbz-worker.js`) and shared book paginator.

import { sourceToBytes } from "./source.js";
import { assembleCbzBook } from "./pipeline/cbz.js";
import { createZipSource } from "./pipeline/zip-source.js";
import { createBookEngine } from "./book_engine.js";
import { createFormatWorkerBackend, createWorkerZip } from "./worker_backend.js";

/**
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 */

const CBZ_CAPABILITIES = /** @type {CapabilityFlags} */ ({
  pagination: "stable",
  address: "positional",
  delivery: "dom",
  reflow: false,
  textStyle: false,
  outline: true,
  annotationEditing: false,
  tts: false,
  zoom: false,
});

/**
 * In-process CBZ backend: parse the bytes into our book shape over a sync
 * zip source. `destroy()` cascades the resource cache (every live blob URL,
 * page wrappers and images alike).
 * @returns {{open: Function, book: object|null, destroy: Function}}
 */
export function createCbzBackend() {
  /** @type {object | null} */
  let cache = null;
  return {
    async open(source) {
      const name = typeof source?.name === "string" ? source.name : null;
      const zip = createZipSource(await sourceToBytes(source));
      const assembled = await assembleCbzBook({ zip, name });
      cache = assembled.cache;
      this.book = assembled.book;
      return assembled.book;
    },
    book: null,
    destroy() {
      cache?.destroy();
      cache = null;
      this.book = null;
    },
  };
}

/**
 * Build the CBZ worker backend (`./worker/cbz-worker.js`, fake-worker fallback).
 * @param {object} [options]
 * @param {"auto"|"worker"|"fake"} [options.mode]
 */
export function createCbzWorkerBackend({ mode = "auto" } = {}) {
  return createFormatWorkerBackend({
    format: "cbz",
    mode,
    createWorker: () =>
      new Worker(new URL("./worker/cbz-worker.js", import.meta.url), { type: "module" }),
    importWorker: () => import("./worker/cbz-worker.js"),
    assembleSnapshot: async ({ snapshot, handler, revokeRPC }) => {
      const zip = createWorkerZip(handler, revokeRPC);
      zip.initSnapshot(snapshot);
      return assembleCbzBook({ zip, name: snapshot.name });
    },
  });
}

/**
 * Build a CbzEngine.
 *
 * @param {object} [options]
 * @param {string} [options.height] CSS height for the mounted view
 *   (default "100%" of the container).
 * @param {import("./book_backend.js").BookBackend|"in-process"} [options.backend]
 *   backend; defaults to the CBZ worker backend (zip inflation and image blob
 *   minting in a worker, fake-worker fallback). Pass `"in-process"` for the
 *   all-main-thread pipeline.
 * @returns {DocumentEngine}
 */
export function createCbzEngine(options = {}) {
  const { backend: backendOpt, ...rest } = options;
  const backend =
    backendOpt === "in-process" ? createCbzBackend() : backendOpt ?? createCbzWorkerBackend();
  return createBookEngine({
    format: "cbz",
    capabilities: CBZ_CAPABILITIES,
    label: "CbzEngine",
    backend,
    options: {
      layout: { maxColumnCount: 1, margin: 0, gapPercent: 0 },
      ...rest,
    },
  });
}
