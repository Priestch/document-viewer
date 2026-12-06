// Isolated EPUB worker entrypoint (no cbz/fb2/mobi parsers).

import { autoConnectWorker } from "./host.js";
import { connectZipWorker } from "./zip-host.js";

/** @param {MessagePort|WorkerGlobalScope} port */
export function connect(port) {
  return connectZipWorker(port, "epub");
}

autoConnectWorker(connect);
