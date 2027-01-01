---
title: Getting Started
description: Install @document-kits/viewer and integrate either the Drop-in PDF App or the Universal Multi-Format Engine + Shell.
order: 1
---

`@document-kits/viewer` is a framework-agnostic document viewer for the web. You can integrate it in two ways depending on your product needs:

1. **Drop-in PDF App (`createViewerApp`)** — Full PDF.js 5.x application shell with findbar, thumbnails, outline, attachments, layers, print, and document properties.
2. **Universal Engine + Shell (`openDocument` + `createShell`)** — Unified capabilities-driven reader across **PDF, EPUB, CBZ, FB2, and MOBI/AZW3**, with per-format lazy loading and responsive mobile/desktop chrome.

## Installation

```bash
npm install @document-kits/viewer
# or
pnpm add @document-kits/viewer
```

Or scaffold a starter project (Vue 3, Lit, or Solid.js) with the CLI:

```bash
pnpm create @document-kits/viewer@latest my-app
```

## Option A: Drop-in PDF App

```ts
import { createViewerApp } from "@document-kits/viewer";
import "@document-kits/viewer/viewer.css";

const app = createViewerApp({
  parent: document.getElementById("viewer")!,
  src: "/document.pdf",
  resourcePath: "/document-viewer",
  disableAutoSetTitle: true,
});
```

### Static Assets for PDF.js

PDF.js loads its worker, CMap tables, standard fonts, ICC profiles, WASM decoders, and localization files at runtime from `resourcePath`. Copy `node_modules/@document-kits/viewer/dist/generic/*` to your public static directory (e.g. `public/document-viewer/`):

- `build/pdf.worker.mjs` & `build/pdf.sandbox.mjs`
- `web/locale/*/viewer.ftl` & `web/locale/locale.json`
- `web/cmaps/*`, `web/standard_fonts/*`, `web/iccs/*`, `web/wasm/*`

With Vite (`vite-plugin-static-copy`):

```js
import { viteStaticCopy } from "vite-plugin-static-copy";

export default {
  plugins: [
    viteStaticCopy({
      targets: [
        {
          src: "node_modules/@document-kits/viewer/dist/generic/*",
          dest: "document-viewer",
        },
      ],
    }),
  ],
};
```

## Option B: Universal Engine + Shell

Import only the format engines your app needs. Each format subpath ships an isolated bundle and self-contained Blob Worker with zero cross-format bloat:

```ts
import { openDocument, registerEngine } from "@document-kits/viewer/engine";
import { createShell } from "@document-kits/viewer/shell";
import { createEpubEngine } from "@document-kits/viewer/epub";
import "@document-kits/viewer/shell.css";

registerEngine("epub", createEpubEngine);

const host = document.getElementById("viewer")!;
const engine = await openDocument("/book.epub", { format: "epub" });

// Wrap host BEFORE engine.mount() so layout-measuring paginators see final geometry
const shell = createShell(engine, { host });
await engine.mount(host);
```

Try all five formats live in the [Playground](/playground).
