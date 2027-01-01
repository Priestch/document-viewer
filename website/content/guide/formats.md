---
title: Supported Formats & Isolation
description: How PDF, EPUB, CBZ, FB2, and MOBI/AZW3 are isolated into independent bundles and sandboxed workers.
order: 4
---

`@document-kits/viewer` ships each document format as an isolated subpath entry. Opening an EPUB never pulls in PDF.js (~1 MB) or MOBI/FB2 parsers, and opening a PDF never pulls in book engines.

## Subpath Exports

| Subpath                       | Format                                                         | Worker Architecture                        |
| ----------------------------- | -------------------------------------------------------------- | ------------------------------------------ |
| `@document-kits/viewer`       | PDF App (`createViewerApp`) & PDF Engine (`registerPdfEngine`) | `pdf.worker.mjs`                           |
| `@document-kits/viewer/epub`  | EPUB 2 / 3 (`createEpubEngine`)                                | Self-contained Blob Worker (`epub-worker`) |
| `@document-kits/viewer/cbz`   | CBZ Comic Archive (`createCbzEngine`)                          | Self-contained Blob Worker (`cbz-worker`)  |
| `@document-kits/viewer/fb2`   | FictionBook FB2 / FBZ (`createFb2Engine`)                      | Self-contained Blob Worker (`fb2-worker`)  |
| `@document-kits/viewer/mobi`  | MOBI / KF8 / AZW3 (`createMobiEngine`)                         | Self-contained Blob Worker (`mobi-worker`) |
| `@document-kits/viewer/books` | Convenience barrel registering all four book engines           | Code-split shared chunks                   |

## Worker-First & Zero-Copy Resource Lifecycle

- **Parsing off main thread**: Archive inflation (ZIP/PalmDOC/Huffman) and binary parsing happen inside each format's dedicated worker.
- **Main-thread DOM wall**: `DOMParser` and CSS column geometry stay on the main thread inside sandboxed `<iframe sandbox="allow-same-origin">` containers.
- **Worker-minted Blob URLs**: Images and fonts are minted as `blob:` URLs directly inside the worker so raw bytes never cross `postMessage`. Reference-counted cleanup cascades via `revoke` RPC when a section unloads or `engine.destroy()` runs.
