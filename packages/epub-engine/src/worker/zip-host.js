// Shared zip worker protocol (used by epub-worker.js and cbz-worker.js
// without importing mobi or fb2 parsers).

import { sourceToBytes } from "../source.js";
import { createZipSource } from "../pipeline/zip-source.js";
import { connectWorker, sourceName } from "./host.js";

/**
 * Connect a zip-backed worker (`"epub"` or `"cbz"`).
 * @param {MessagePort|WorkerGlobalScope} port
 * @param {"epub"|"cbz"} expectedKind
 */
export function connectZipWorker(port, expectedKind) {
  return connectWorker(port, ({ handler, blobs }) => {
    /** @type {ReturnType<typeof createZipSource>|null} */
    let zip = null;

    handler.on("open", async ({ format, source }) => {
      if (zip != null) throw new Error(`${expectedKind}-worker: already open`);
      if (format && format !== expectedKind) {
        throw new Error(`${expectedKind}-worker: unsupported format ${format}`);
      }
      const bytes = await sourceToBytes(source);
      zip = createZipSource(bytes);
      return {
        snapshot: {
          kind: expectedKind,
          entries: zip.entries(),
          ...(expectedKind === "cbz" ? { name: sourceName(source) } : null),
        },
      };
    });

    handler.on("loadText", ({ name }) => (zip ? zip.loadText(name) : null));
    handler.on("loadBytes", ({ name }) => (zip ? zip.loadBytes(name) : null));
    handler.on("makeObjectURL", ({ name, mime }) => blobs.mint(zip?.loadBytes(name), mime));
    handler.on("revokeObjectURL", ({ url }) => blobs.revoke(url));
  });
}
