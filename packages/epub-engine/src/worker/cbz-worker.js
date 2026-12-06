// Isolated CBZ worker entrypoint (no epub/fb2/mobi parsers).

import { autoConnectWorker } from "./host.js";
import { connectZipWorker } from "./zip-host.js";

/** @param {MessagePort|WorkerGlobalScope} port */
export function connect(port) {
  return connectZipWorker(port, "cbz");
}

autoConnectWorker(connect);
