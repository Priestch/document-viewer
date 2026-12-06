// Lazy per-format book-engine chunks: each format is its own dynamic
// import, so Vite emits one isolated chunk per engine — opening an epub
// never loads (or bundles into the same chunk) cbz, fb2, or mobi. The
// matching book worker is a sibling chunk that only loads on first open.

import { registerEngine } from "@document-kits/viewer/engine";

const loaders = {
  epub: () =>
    import("@document-kits/viewer/epub").then((m) => registerEngine("epub", m.createEpubEngine)),
  cbz: () =>
    import("@document-kits/viewer/cbz").then((m) => registerEngine("cbz", m.createCbzEngine)),
  fb2: () =>
    import("@document-kits/viewer/fb2").then((m) => registerEngine("fb2", m.createFb2Engine)),
  mobi: () =>
    import("@document-kits/viewer/mobi").then((m) => registerEngine("mobi", m.createMobiEngine)),
};

export const registerBookEngine = (format) =>
  loaders[format]?.() ?? Promise.reject(new Error(`no book engine loader for format: ${format}`));
