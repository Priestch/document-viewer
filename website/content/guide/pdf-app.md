---
title: PDF Viewer App
description: Integrate the full-featured PDF.js 5.x application shell with findbar, sidebar drawer, print, and responsive mobile chrome.
order: 3
---

When your primary use case is rich PDF reading—text search, thumbnail/outline/attachment/layer drawers, page spread & scroll modes, presentation mode, printing, and document properties—use `createViewerApp` from `@document-kits/viewer`.

## Basic Setup

```ts
import { createViewerApp } from "@document-kits/viewer";
import "@document-kits/viewer/viewer.css";

const app = createViewerApp({
  parent: document.getElementById("pdf-container")!,
  src: "/compressed.tracemonkey-pldi-09.pdf",
  resourcePath: "/document-viewer",
  disableCORSCheck: true,
  disableAutoSetTitle: true,
});
```

## Built-in Features

- **Unified Shell Chrome**: Replaces the legacy PDF.js toolbar with the responsive `@document-kits/shell` toolbar, overflow `⋯` menu, keyboard shortcuts dialog (`?`), and immersive mode (`F` / `Esc`).
- **Reading-Pane Findbar**: Single-row overlay findbar with match counts and an options popover (`Highlight All`, `Match Case`, `Match Diacritics`, `Whole Words`).
- **Sidebar Drawer (`viewsManager`)**: Switch between Page Thumbnails, Document Outline, Attachments, and Layers. Automatically overlays on mobile viewports (`<= 640px`).
- **Multi-Instance Ready**: Template DOM IDs are transformed at build time (`data-dom-id`), allowing multiple independent PDF viewers on the same page. See the [Multi-Instance Demo](/demos/multi-instance).

## Cleanup

Always call `app.testingClose()` (or your framework's unmount cleanup) when tearing down the component to abort listeners and release worker memory.
