// Isolated FB2 worker entrypoint (unzip + encoding-aware decode; no cbz/mobi/epub parsers).

import { sourceToBytes } from "../source.js";
import { createZipSource } from "../pipeline/zip-source.js";
import { decodeFB2Text, hasZipMagic, selectFB2Entry } from "../pipeline/fb2.js";
import { autoConnectWorker, connectWorker, sourceName } from "./host.js";

/** @param {MessagePort|WorkerGlobalScope} port */
export function connect(port) {
  return connectWorker(port, ({ handler }) => {
    /** @type {{text: string}|null} */
    let fb2 = null;

    handler.on("open", async ({ format, source }) => {
      if (fb2 != null) throw new Error("fb2-worker: already open");
      if (format && format !== "fb2") {
        throw new Error(`fb2-worker: unsupported format ${format}`);
      }
      const bytes = await sourceToBytes(source);
      const view = new Uint8Array(bytes);
      const text = hasZipMagic(view)
        ? (() => {
            const zip = createZipSource(bytes);
            const entry = selectFB2Entry(zip.entries());
            return decodeFB2Text(zip.loadBytes(entry.filename));
          })()
        : decodeFB2Text(view);
      fb2 = { text };
      return { snapshot: { kind: "fb2", text, name: sourceName(source) } };
    });
  });
}

autoConnectWorker(connect);
