// Multi-format worker backend factory used by the combined barrel (`index.js`).
// Per-format entrypoints import only their own `create*WorkerBackend` helper.

import { createEpubWorkerBackend } from "./epub_engine.js";
import { createCbzWorkerBackend } from "./cbz_engine.js";
import { createFb2WorkerBackend } from "./fb2_engine.js";
import { createMobiWorkerBackend } from "./mobi_engine.js";

const BUILDERS = {
  epub: createEpubWorkerBackend,
  cbz: createCbzWorkerBackend,
  fb2: createFb2WorkerBackend,
  mobi: createMobiWorkerBackend,
};

/**
 * Build a worker-backed BookBackend for a given format.
 *
 * @param {object} [options]
 * @param {"epub"|"cbz"|"mobi"|"fb2"} options.format
 * @param {"auto"|"worker"|"fake"} [options.mode]
 */
export function createWorkerBackend({ format, mode = "auto" } = {}) {
  const build = BUILDERS[format];
  if (!build) {
    throw new Error(`createWorkerBackend: unsupported format ${format}`);
  }
  return build({ mode });
}
