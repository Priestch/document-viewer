// WorkerBackend — format-agnostic worker-RPC seam.
//
// Each format engine supplies its own isolated worker constructors
// (`createWorker` + `importWorker` for fake-worker fallback) and snapshot
// assembler (`assembleSnapshot`), keeping EPUB/CBZ/FB2/MOBI decoupled so
// bundling any single format never pulls the other formats' parsers.

import "./worker/compat.js";
import { MessageHandler } from "@document-kits/viewer/message-handler.mjs";

// Concurrent identical requests share one in-flight promise.
export const dedupe = (map, key, make) => {
  let promise = map.get(key);
  if (!promise) {
    promise = make();
    map.set(key, promise);
    promise.finally(() => map.delete(key)).catch(() => {});
  }
  return promise;
};

/**
 * Main-thread zip adapter over the worker: sync `entries()`/`getSize()` are
 * served from the open snapshot, while `loadText`/`loadBytes` become RPC
 * round-trips and `createBlobURL` mints worker-side blob URLs.
 *
 * @param {MessageHandler} handler
 * @param {(url: string) => void} revoke
 */
export function createWorkerZip(handler, revoke) {
  /** @type {Array<{filename: string, uncompressedSize: number}>} */
  let entries = [];
  const sizes = new Map();
  const inflightText = new Map();
  const inflightBytes = new Map();
  const inflightURL = new Map();

  return {
    initSnapshot(snapshot) {
      entries = snapshot.entries;
      for (const { filename, uncompressedSize } of entries) sizes.set(filename, uncompressedSize);
    },
    entries: () => entries,
    getSize: (filename) => sizes.get(filename) ?? 0,
    /** @returns {Promise<string|null>} */
    loadText(name) {
      return dedupe(inflightText, name, () => handler.sendWithPromise("loadText", { name }));
    },
    /** @returns {Promise<Uint8Array|null>} */
    loadBytes(name) {
      return dedupe(inflightBytes, name, () => handler.sendWithPromise("loadBytes", { name }));
    },
    /** @returns {Promise<string|null>} worker-minted blob URL, null entry */
    createBlobURL(name, mime) {
      return dedupe(inflightURL, name, () =>
        handler.sendWithPromise("makeObjectURL", { name, mime })
      );
    },
    revokeBlobURL: revoke,
  };
}

/**
 * Create a format-isolated worker-backed BookBackend.
 *
 * @param {object} params
 * @param {string} params.format format identifier forwarded to worker "open"
 * @param {"auto"|"worker"|"fake"} [params.mode]
 * @param {() => Worker} params.createWorker static module-worker factory
 * @param {() => Promise<{ connect: (port: any) => any }>} params.importWorker
 * @param {(ctx: { snapshot: any, handler: MessageHandler, request: Function, revokeRPC: Function }) => Promise<{ book: any, cache?: any }>} params.assembleSnapshot
 * @returns {import("./book_backend.js").BookBackend}
 */
export function createFormatWorkerBackend({
  format,
  mode = "auto",
  createWorker,
  importWorker,
  assembleSnapshot,
}) {
  /** @type {Worker|null} */
  let worker = null;
  /** @type {MessageChannel|null} */
  let channel = null;
  /** @type {MessageHandler|null} */
  let handler = null;
  /** @type {object|null} resource cache (for destroy) */
  let cache = null;
  let destroyed = false;
  const pending = new Set();

  const request = (action, data, transfer) => {
    if (!handler) throw new Error("worker backend: not open");
    if (destroyed) throw new Error("worker backend: destroyed");
    return new Promise((resolve, reject) => {
      const entry = { reject };
      pending.add(entry);
      handler.sendWithPromise(action, data, transfer).then(
        (value) => {
          pending.delete(entry);
          resolve(value);
        },
        (err) => {
          pending.delete(entry);
          reject(err);
        }
      );
    });
  };

  // fire-and-forget revocation of worker-minted blob URLs
  const revokeRPC = (url) => {
    if (!handler || destroyed) return;
    handler.send("revokeObjectURL", { url });
  };

  const ensureHandler = async () => {
    if (handler) return handler;
    if (mode === "worker" || (mode === "auto" && typeof Worker !== "undefined")) {
      try {
        worker = createWorker();
        worker.onerror = (e) => {
          console.warn("book worker error:", e.message ?? e);
        };
        handler = new MessageHandler("main", "worker", worker);
        return handler;
      } catch (e) {
        if (mode === "worker") throw e;
      }
    }
    if (mode === "fake" || mode === "auto") {
      channel = new MessageChannel();
      const workerSide = await importWorker();
      workerSide.connect(channel.port2);
      channel.port2.start?.();
      channel.port1.start?.();
      handler = new MessageHandler("main", "worker", channel.port1);
      return handler;
    }
    throw new Error(`createFormatWorkerBackend: unknown mode ${mode}`);
  };

  return {
    async open(source) {
      const h = await ensureHandler();
      let target = source;
      if (typeof source === "string" || source instanceof URL) {
        const base =
          typeof document !== "undefined"
            ? document.baseURI
            : globalThis.location?.href ?? undefined;
        target = base != null ? new URL(String(source), base).href : String(source);
      }
      const transfer = target instanceof ArrayBuffer ? [target] : [];
      const { snapshot } = await request("open", { format, source: target }, transfer);
      const assembled = await assembleSnapshot({ snapshot, handler: h, request, revokeRPC });
      cache = assembled.cache ?? null;
      this.book = assembled.book;
      return assembled.book;
    },
    book: null,
    destroy() {
      destroyed = true;
      const error = new Error("book worker backend destroyed");
      for (const { reject } of pending) reject(error);
      pending.clear();
      worker?.terminate();
      worker = null;
      if (channel) {
        channel.port1.close();
        channel.port2.close();
        channel = null;
      }
      handler?.destroy?.();
      handler = null;
      cache?.destroy();
      cache = null;
      this.book?.destroy?.();
      this.book = null;
    },
  };
}
