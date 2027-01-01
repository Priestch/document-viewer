---
title: API Reference
description: TypeScript signatures and usage reference for createViewerApp, DocumentEngine, CapabilityFlags, Location v1, createShell, and PluginManager.
order: 10
---

Complete API reference for `@document-kits/viewer` and its subpath exports.

## Subpath Exports

| Import Path                        | Exports                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------ |
| `@document-kits/viewer`            | `createViewerApp`, `registerPdfEngine`, `createPdfEngine`, `AnnotationElement`, `pdfjsLib` |
| `@document-kits/viewer/viewer.css` | Shared shell CSS + PDF.js reader shell overrides                                           |
| `@document-kits/viewer/engine`     | `openDocument`, `registerEngine`, `coerceLocation`, `sniffFormat`                          |
| `@document-kits/viewer/shell`      | `createShell`, `mountShellChrome`                                                          |
| `@document-kits/viewer/shell.css`  | Standalone Editorial shell chrome CSS (for non-PDF-app engines)                            |
| `@document-kits/viewer/epub`       | `createEpubEngine`, `createEpubWorkerBackend`                                              |
| `@document-kits/viewer/cbz`        | `createCbzEngine`, `createCbzWorkerBackend`                                                |
| `@document-kits/viewer/fb2`        | `createFb2Engine`, `createFb2WorkerBackend`                                                |
| `@document-kits/viewer/mobi`       | `createMobiEngine`, `createMobiWorkerBackend`                                              |

---

## `createViewerApp(options)`

Mounts a full PDF.js 5.x application shell into `options.parent`.

```ts
interface ViewerAppOptions {
  parent: HTMLElement;
  src: string | TypedArray | ArrayBuffer;
  resourcePath?: string;
  disableCORSCheck?: boolean;
  disableAutoSetTitle?: boolean;
  appOptions?: Record<string, unknown>;
  plugins?: ViewerPlugin[];
}

function createViewerApp(options: ViewerAppOptions): PDFViewerApplication;
```

Call `app.testingClose()` on unmount to clean up event listeners, plugins, and worker tasks.

---

## `openDocument(source, options?)`

Opens a document using a registered `DocumentEngine`.

```ts
type DocumentSource = string | URL | File | Blob | ArrayBuffer | Uint8Array;

interface OpenDocumentOptions {
  format?: "pdf" | "epub" | "cbz" | "fb2" | "mobi" | string;
}

function openDocument(
  source: DocumentSource,
  options?: OpenDocumentOptions
): Promise<DocumentEngine>;
```

---

## `DocumentEngine`

```ts
interface DocumentEngine {
  format(): string;
  capabilities(): CapabilityFlags;
  open(source: DocumentSource): Promise<void>;
  mount(container: HTMLElement): Promise<void>;
  goTo(location: Location): Promise<void>;
  goToRef?(href: string): Promise<void>;
  next(): Promise<void>;
  prev(): Promise<void>;
  getPosition(): Promise<Location>;
  getMetadata(): Promise<{ title?: string | null; author?: string | null }>;
  getOutline(): Promise<OutlineItem[]>;
  setZoom?(multiplier: number | "auto" | "page-fit" | "page-width"): Promise<void>;
  getZoom?(): Promise<number>;
  setStyle?(patch: { fontSize?: string; lineHeight?: number; justify?: boolean }): void;
  getStyle?(): Promise<Record<string, unknown>>;
  on(event: "relocate" | "error" | "annotationstate", cb: (payload: unknown) => void): void;
  destroy(): void;
}
```

---

## `CapabilityFlags` & `Location` (v1)

```ts
interface CapabilityFlags {
  pagination: "stable" | "reflowing";
  address: "spatial" | "cfi" | "positional";
  delivery: "canvas" | "dom";
  reflow: boolean;
  textStyle: boolean;
  outline: boolean;
  zoom: boolean;
  zoomFit?: boolean;
  annotationEditing?: boolean;
  annotationTools?: string[];
  spread?: boolean;
  scrollMode?: boolean;
  rotate?: boolean;
  presentation?: boolean;
  print?: boolean;
}

interface Location {
  version: 1;
  page?: number;
  totalPages?: number;
  sectionIndex?: number;
  sectionPage?: number;
  sectionPageCount?: number;
  percentage?: number;
  nativeAddress?: string;
  docId?: string | null;
}
```

---

## `createShell(engine, options)`

Binds the responsive reader chrome to a `DocumentEngine`. Call **before** `engine.mount(host)` so layout-measuring paginators observe the wrapped geometry.

```ts
interface ShellOptions {
  host: HTMLElement;
  signal?: AbortSignal;
  theme?: "system" | "light" | "dark";
  title?: string;
  poll?: number | false;
  onOpenFile?: () => void;
  onSave?: () => void;
  onProperties?: () => void;
  onSearch?: () => void;
  storage?: Storage;
}

interface ShellHandle {
  element: HTMLElement;
  outline: { open(): void; close(): void; toggle(): void } | null;
  update(state: Record<string, unknown>): void;
  setTheme(theme: "system" | "light" | "dark"): void;
  setZoom(multiplier: number): void;
  setFontSize(px: number): void;
  setDirty(dirty: boolean): void;
  destroy(): void;
}

function createShell(engine: DocumentEngine, options: ShellOptions): ShellHandle;
```

---

## `ViewerPlugin`

```ts
interface ViewerPlugin {
  name: string;
  annotationTypes?: Record<string, typeof AnnotationElement>;
  getAnnotations?(pageIndex: number): Promise<Record<string, unknown>[]>;
  onInit?(app: PDFViewerApplication): void;
  onDocumentLoad?(app: PDFViewerApplication): void;
  onDestroy?(app: PDFViewerApplication): void;
}
```
