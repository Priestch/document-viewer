// MobiEngine — the "mobi" DocumentEngine (MOBI/KF8/AZW3) over its own
// isolated MOBI worker (`./worker/mobi-worker.js`).

import { unzlibSync } from "fflate";

import { sourceToBytes } from "./source.js";
import { parseMobi, assembleMobiBook } from "./pipeline/mobi.js";
import { prebuiltURL } from "./pipeline/resources.js";
import { createBookEngine } from "./book_engine.js";
import { createFormatWorkerBackend, dedupe } from "./worker_backend.js";

/**
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 */

const MOBI_CAPABILITIES = /** @type {CapabilityFlags} */ ({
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
 * In-process MOBI backend: parse the bytes into our book shape. `destroy()`
 * revokes every live blob URL in the parser's resource cache — the engine
 * calls it from destroy().
 * @returns {{open: Function, book: object|null, destroy: Function}}
 */
export function createMobiBackend() {
  /** @type {object | null} */
  let book = null;
  return {
    async open(source) {
      book = await parseMobi(await sourceToBytes(source), { unzlib: unzlibSync });
      this.book = book;
      return book;
    },
    book: null,
    destroy() {
      book?.destroy?.();
      book = null;
      this.book = null;
    },
  };
}

/**
 * Build the MOBI worker backend (`./worker/mobi-worker.js`, fake-worker fallback).
 * @param {object} [options]
 * @param {"auto"|"worker"|"fake"} [options.mode]
 */
export function createMobiWorkerBackend({ mode = "auto" } = {}) {
  return createFormatWorkerBackend({
    format: "mobi",
    mode,
    createWorker: () =>
      new Worker(new URL("./worker/mobi-worker.js", import.meta.url), { type: "module" }),
    importWorker: () => import("./worker/mobi-worker.js"),
    assembleSnapshot: async ({ snapshot, request, revokeRPC }) => {
      const inflightSection = new Map();
      const inflightResource = new Map();
      const book = await assembleMobiBook({
        kind: snapshot.kind,
        snapshot,
        sectionText: (index) =>
          dedupe(inflightSection, index, () => request("sectionText", { index })),
        resource: (key) =>
          dedupe(inflightResource, key, () =>
            request("resource", { key }).then(({ url, data, mime }) =>
              url != null ? { data: prebuiltURL(url, revokeRPC), mime } : { data, mime }
            )
          ),
      });
      return { book };
    },
  });
}

/**
 * Build a MobiEngine.
 *
 * @param {object} [options]
 * @param {string} [options.height] CSS height for the mounted view
 *   (default "100%" of the container).
 * @param {import("./book_backend.js").BookBackend|"in-process"} [options.backend]
 *   backend; defaults to the MOBI worker backend. Pass `"in-process"` for the
 *   all-main-thread pipeline.
 * @returns {DocumentEngine}
 */
export function createMobiEngine(options = {}) {
  const { backend: backendOpt, ...rest } = options;
  const backend =
    backendOpt === "in-process" ? createMobiBackend() : backendOpt ?? createMobiWorkerBackend();
  return createBookEngine({
    format: "mobi",
    capabilities: MOBI_CAPABILITIES,
    label: "MobiEngine",
    backend,
    options: rest,
  });
}
