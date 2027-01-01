---
title: Universal Engine & Document Model
description: How openDocument, DocumentEngine, CapabilityFlags, and Location v1 unify PDF, EPUB, CBZ, FB2, and MOBI.
order: 2
---

`@document-kits/viewer/engine` provides a format-agnostic `DocumentEngine` contract. Unification happens at the **document model and control surface**, not by forcing every format through the same renderer:

- **PDF** uses PDF.js's native `worker → op-list → canvas` pipeline (`delivery: "canvas"`, `pagination: "stable"`).
- **EPUB / FB2 / MOBI** use worker-side parsing + sandboxed iframe CSS columns (`delivery: "dom"`, `pagination: "reflowing"`).
- **CBZ** uses worker-side archive inflation + refcounted zero-copy blob URLs (`delivery: "dom"`, `pagination: "stable"`).

## Opening a Document

`openDocument(source, options)` accepts a URL string, `File`, `Blob`, `ArrayBuffer`, or `Uint8Array`:

```ts
import { openDocument, registerEngine } from "@document-kits/viewer/engine";
import { createEpubEngine } from "@document-kits/viewer/epub";

registerEngine("epub", createEpubEngine);

// Explicit format or content sniffing
const engine = await openDocument(file, { format: "epub" });
```

## Capabilities, Never Format Checks

Every engine declares a static `CapabilityFlags` snapshot via `engine.capabilities()`. UI components query capability flags—never `engine.format()`:

```ts
const caps = engine.capabilities();
// Example EPUB capabilities:
// {
//   pagination: "reflowing",
//   address: "cfi",
//   delivery: "dom",
//   reflow: true,
//   textStyle: true,
//   outline: true,
//   zoom: false,
//   annotationEditing: false
// }
```

## Location v1 Schema

Navigation (`goTo`) and position reporting (`getPosition`, `on("relocate")`) use a versioned superset object so persisted reading positions remain compatible across formats and layouts:

```ts
engine.on("relocate", (loc) => {
  // Stable formats (PDF, CBZ): { version: 1, page, totalPages, percentage, docId }
  // Reflowing formats (EPUB, FB2, MOBI): { version: 1, sectionIndex, sectionPage, sectionPageCount, nativeAddress, percentage, docId }
  localStorage.setItem(`pos:${loc.docId}`, JSON.stringify(loc));
});
```

Inspect live `CapabilityFlags` and `Location v1` updates in the [Playground](/playground).
