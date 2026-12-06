// Format-agnostic worker port setup and blob URL registry shared by the
// per-format workers.

import "./compat.js"; // Promise statics for pdf.js' MessageHandler (Node)
import { MessageHandler } from "@document-kits/viewer/message-handler.mjs";

/**
 * Display name for the open snapshot: File.name crosses the seam via
 * structured clone; URL sources get their basename.
 * @param {unknown} source
 * @returns {string|null}
 */
export const sourceName = (source) => {
  if (typeof source?.name === "string" && source.name) return source.name;
  if (typeof source === "string" || source instanceof URL) {
    return String(source).split("/").pop()?.split("?")[0] || null;
  }
  return null;
};

/**
 * Mint worker-side blob URLs and track them for revocation. The main
 * thread's refcount cascade routes `revokeObjectURL` back here.
 */
export function createBlobMinter() {
  const urls = new Set();
  return {
    /** @returns {string|null} null when there are no bytes to blob */
    mint(data, mime) {
      if (data == null) return null;
      const url = URL.createObjectURL(new Blob([data], { type: mime }));
      urls.add(url);
      return url;
    },
    revoke(url) {
      if (urls.delete(url)) URL.revokeObjectURL(url);
    },
  };
}

/**
 * Wire a worker MessageHandler onto `port` and delegate format handlers to `setup`.
 * @param {MessagePort|WorkerGlobalScope} port
 * @param {(ctx: { handler: MessageHandler, blobs: ReturnType<typeof createBlobMinter> }) => void} setup
 * @returns {MessageHandler}
 */
export function connectWorker(port, setup) {
  const handler = new MessageHandler("worker", "main", port);
  const blobs = createBlobMinter();
  setup({ handler, blobs });
  return handler;
}

/**
 * Real-worker self-registration. Inert when dynamically imported on the
 * main thread in fake-worker mode so `window.onmessage` is never touched.
 * @param {(port: WorkerGlobalScope) => unknown} connectFn
 */
export function autoConnectWorker(connectFn) {
  /* global WorkerGlobalScope */
  if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
    connectFn(self);
  }
}
