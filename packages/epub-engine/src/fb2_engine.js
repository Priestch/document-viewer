// Fb2Engine — the "fb2" DocumentEngine (FictionBook, incl. .fb2.zip/.fbz)
// over its own isolated FB2 worker (`./worker/fb2-worker.js`).

import { sourceToBytes } from "./source.js";
import { assembleFB2Book, makeFB2 } from "./pipeline/fb2.js";
import { createBookEngine } from "./book_engine.js";
import { createFormatWorkerBackend } from "./worker_backend.js";

/**
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 */

const FB2_CAPABILITIES = /** @type {CapabilityFlags} */ ({
  pagination: "reflowing",
  address: "positional",
  delivery: "dom",
  reflow: true,
  textStyle: true,
  outline: true,
  annotationEditing: false,
  tts: false,
  zoom: false,
});

/**
 * In-process FB2 backend: decode (+ unzip) and convert on the main thread.
 * `destroy()` revokes the book's eagerly-minted section URLs.
 * @returns {{open: Function, book: object|null, destroy: Function}}
 */
export function createFb2Backend() {
  return {
    async open(source) {
      const name = typeof source?.name === "string" ? source.name : null;
      const book = await assembleFB2Book({ bytes: await sourceToBytes(source), name });
      this.book = book;
      return book;
    },
    book: null,
    destroy() {
      this.book?.destroy?.();
      this.book = null;
    },
  };
}

/**
 * Build the FB2 worker backend (`./worker/fb2-worker.js`, fake-worker fallback).
 * @param {object} [options]
 * @param {"auto"|"worker"|"fake"} [options.mode]
 */
export function createFb2WorkerBackend({ mode = "auto" } = {}) {
  return createFormatWorkerBackend({
    format: "fb2",
    mode,
    createWorker: () =>
      new Worker(new URL("./worker/fb2-worker.js", import.meta.url), { type: "module" }),
    importWorker: () => import("./worker/fb2-worker.js"),
    assembleSnapshot: async ({ snapshot }) => ({
      book: await makeFB2(snapshot.text, { name: snapshot.name }),
    }),
  });
}

/**
 * Build an Fb2Engine.
 *
 * @param {object} [options]
 * @param {string} [options.height] CSS height for the mounted view
 *   (default "100%" of the container).
 * @param {import("./book_backend.js").BookBackend|"in-process"} [options.backend]
 *   backend; defaults to the FB2 worker backend. Pass `"in-process"` for
 *   the all-main-thread pipeline.
 * @returns {DocumentEngine}
 */
export function createFb2Engine(options = {}) {
  const { backend: backendOpt, ...rest } = options;
  const backend =
    backendOpt === "in-process" ? createFb2Backend() : backendOpt ?? createFb2WorkerBackend();
  return createBookEngine({
    format: "fb2",
    capabilities: FB2_CAPABILITIES,
    label: "Fb2Engine",
    backend,
    options: rest,
  });
}
