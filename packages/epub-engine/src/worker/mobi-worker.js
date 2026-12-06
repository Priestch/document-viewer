// Isolated MOBI/KF8 worker entrypoint (no epub/cbz/fb2 parsers or zip-source).

import { unzlibSync } from "fflate";

import { sourceToBytes } from "../source.js";
import { prepareMobi } from "../pipeline/mobi.js";
import { autoConnectWorker, connectWorker } from "./host.js";

/** @param {MessagePort|WorkerGlobalScope} port */
export function connect(port) {
  return connectWorker(port, ({ handler, blobs }) => {
    /** @type {ReturnType<typeof prepareMobi>|null} */
    let mobi = null;

    handler.on("open", async ({ format, source }) => {
      if (mobi != null) throw new Error("mobi-worker: already open");
      if (format && format !== "mobi") {
        throw new Error(`mobi-worker: unsupported format ${format}`);
      }
      const bytes = await sourceToBytes(source);
      mobi = prepareMobi(bytes, { unzlib: unzlibSync });
      return { snapshot: mobi.snapshot };
    });

    handler.on("sectionText", ({ index }) => (mobi ? mobi.sectionText(index) : null));
    handler.on("resource", ({ key }) => {
      if (!mobi) return null;
      const { data, mime } = mobi.resource(key);
      if (typeof data === "string") return { data, mime };
      return { url: blobs.mint(data, mime), mime };
    });
    handler.on("revokeObjectURL", ({ url }) => blobs.revoke(url));
  });
}

autoConnectWorker(connect);
