// PdfEngine — the "pdf" DocumentEngine, wrapping pdf.js's native viewer
// component layer (PDFViewer + PDFLinkService + EventBus from
// web/pdf_viewer.js) without the app shell. Compiled by the package's own
// webpack pipeline, so PDFJSDev defines and the pdfjs-lib alias are active —
// the raw-source-consumption failure mode of the spike (API/Worker version
// handshake) cannot occur here.
//
// Registered for format "pdf" via registerPdfEngine().

import {
  AnnotationEditorParamsType,
  AnnotationEditorType,
  getDocument,
  GlobalWorkerOptions,
} from "pdfjs-lib";
import { EventBus } from "../pdf.js/web/event_utils.js";
import { PDFLinkService } from "../pdf.js/web/pdf_link_service.js";
import { PDFViewer } from "../pdf.js/web/pdf_viewer.js";
import { registerEngine } from "@document-kits/engine-core";

/**
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").Location} Location
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 * @typedef {import("@document-kits/engine-core").OutlineItem} OutlineItem
 * @typedef {import("@document-kits/engine-core").AnnotationState} AnnotationState
 */

// Shell tool ids → pdf.js editor modes (capabilities.annotationTools).
const ANNOTATION_TOOL_MODES = {
  highlight: AnnotationEditorType.HIGHLIGHT,
  freetext: AnnotationEditorType.FREETEXT,
  ink: AnnotationEditorType.INK,
  stamp: AnnotationEditorType.STAMP,
};

const PDF_CAPABILITIES = /** @type {CapabilityFlags} */ ({
  pagination: "stable",
  address: "spatial",
  delivery: "canvas",
  reflow: false,
  textStyle: false,
  outline: true,
  // Component-layer editors (AnnotationEditorUIManager) ship enabled by
  // default; the shell's annotation rail drives them through the methods
  // below. Signature/comment need app-layer dialogs and stay out of v1.
  annotationEditing: true,
  annotationTools: ["highlight", "freetext", "ink", "stamp"],
  tts: false,
  zoom: true, // stable pagination: zoom ≡ presentation scale
});

/**
 * Build a PdfEngine. Resource URLs follow the same convention as
 * createViewerApp's resourcePath.
 *
 * @param {object} [options]
 * @param {string} [options.resourcePath] Base path for worker/cmaps/fonts,
 *   e.g. "./document-viewer" (mirrors createViewerApp).
 */
export function createPdfEngine(options = {}) {
  const { resourcePath = "" } = options;

  /** @type {((err: Error) => void)[]} */
  const errorListeners = [];
  /** @type {((loc: Location) => void)[]} */
  const relocateListeners = [];
  const emitError = (err) => {
    for (const cb of errorListeners) {
      try {
        cb(err);
      } catch {
        /* listener errors must not break the engine */
      }
    }
  };

  // Relocate payloads are built by the exact same code getPosition() uses
  // (engine-core "relocate" contract: the two shapes must not drift).
  const emitRelocate = (page) => {
    const loc = locationFor(page);
    for (const cb of relocateListeners) {
      try {
        cb(loc);
      } catch {
        /* listener errors must not break the engine */
      }
    }
  };

  const locationFor = (page = pdfViewer?.currentPageNumber ?? 1) => {
    const numPages = pdfDocument.numPages;
    return /** @type {Location} */ ({
      version: 1,
      page,
      // Additive Location field (v1 superset): stable-paginated engines know
      // the total, so the chrome's page box can render "N / total".
      totalPages: numPages,
      percentage: numPages > 1 ? (page - 1) / (numPages - 1) : 0,
      docId: pdfDocument.fingerprints?.[0],
    });
  };

  let loadingTask = null;
  let pdfDocument = null;
  let eventBus = null;
  let linkService = null;
  let pdfViewer = null;
  /** @type {HTMLDivElement | null} */
  let mountedRoot = null;
  /** Resolves when the viewer built its page views (EventBus "pagesinit");
   *  navigation before this would hit empty page arrays. */
  let pagesReady = Promise.resolve();
  /** Scale captured right after pagesinit — the 1.0 zoom reference. */
  let baseScale = 1;
  /** True once pagesinit settled (mount's pagesReady resolved). */
  let pagesSettled = false;
  /** A zoom requested before pagesSettled; applied on settle. */
  let pendingZoom = null;
  /** @type {((state: AnnotationState) => void)[]} */
  const annotationStateListeners = [];
  /** @type {AnnotationState} */
  let annotationState = { dirty: false, canUndo: false, canRedo: false };
  /** @type {string | null} */
  let activeTool = null;
  /** A mode switch requested before the editor UI manager existed; replayed
   *  on the "annotationeditoruimanager" event (the pdf_viewer mode setter
   *  throws without a manager; mount builds one for any mode ≠ DISABLE). */
  let pendingToolMode = null;

  const emitAnnotationState = (patch) => {
    annotationState = { ...annotationState, ...patch };
    for (const cb of annotationStateListeners) {
      try {
        cb({ ...annotationState });
      } catch {
        /* listener errors never escape (same rule as relocate) */
      }
    }
  };

  const resourceUrl = (path) => new URL(`${resourcePath}/${path}`, document.baseURI).href;

  /** @type {DocumentEngine} */
  const engine = {
    format: () => "pdf",

    capabilities: () => PDF_CAPABILITIES,

    async open(source) {
      if (pdfDocument) {
        throw new Error("PdfEngine: already open");
      }
      GlobalWorkerOptions.workerSrc ||= resourceUrl("build/pdf.worker.mjs");

      let params;
      if (source instanceof Blob) {
        // File/Blob (user file picker): read bytes; getDocument's data param
        // takes ArrayBuffer/TypedArray, not File.
        params = { data: await source.arrayBuffer() };
      } else if (source instanceof ArrayBuffer || source instanceof Uint8Array) {
        params = { data: source };
      } else {
        params = { url: String(source) };
      }
      loadingTask = getDocument({
        ...params,
        cMapUrl: resourceUrl("web/cmaps/"),
        standardFontDataUrl: resourceUrl("web/standard_fonts/"),
        iccUrl: resourceUrl("web/iccs/"),
        wasmUrl: resourceUrl("web/wasm/"),
      });
      try {
        pdfDocument = await loadingTask.promise;
      } catch (err) {
        emitError(err instanceof Error ? err : new Error(String(err)));
        throw err;
      }
    },

    async getMetadata() {
      const { info } = await pdfDocument.getMetadata();
      return { title: info?.Title ?? null, author: info?.Author ?? null };
    },

    async getOutline() {
      // Outline dests carry live Ref objects that do not survive JSON; the
      // host-facing href is eagerly resolved to a page number instead (small
      // trees, cheap). Zoom/scroll precision inside the page is lost — v1
      // navigates page-level.
      const resolvePage = async (dest) => {
        try {
          const array = typeof dest === "string" ? await pdfDocument.getDestination(dest) : dest;
          if (!Array.isArray(array)) {
            return null;
          }
          const pageIndex = await pdfDocument.getPageIndex(array[0]);
          return pageIndex + 1;
        } catch {
          return null;
        }
      };
      /** @type {OutlineItem[]} */
      const map = async (items) =>
        Promise.all(
          (items ?? []).map(async (it) => ({
            label: it.title ?? "",
            href: it.dest ? JSON.stringify({ page: await resolvePage(it.dest) }) : it.url,
            subitems: it.items?.length ? await map(it.items) : undefined,
          }))
        );
      return map(await pdfDocument.getOutline());
    },

    async mount(container) {
      if (!pdfDocument) {
        throw new Error("PdfEngine: open() before mount()");
      }
      mountedRoot = document.createElement("div");
      mountedRoot.style.position = "relative";
      mountedRoot.style.width = "100%";
      mountedRoot.style.height = "100%";
      // pdf.js viewer DOM contract: absolutely-positioned container with a
      // .pdfViewer child div (web/pdf_viewer.js:310-323 validates this).
      const viewerContainer = document.createElement("div");
      viewerContainer.style.position = "absolute";
      viewerContainer.style.inset = "0";
      viewerContainer.style.overflow = "auto";
      const viewerDiv = document.createElement("div");
      viewerDiv.className = "pdfViewer";
      viewerContainer.appendChild(viewerDiv);
      mountedRoot.appendChild(viewerContainer);
      container.appendChild(mountedRoot);

      eventBus = new EventBus();
      linkService = new PDFLinkService({ eventBus });
      pdfViewer = new PDFViewer({
        container: viewerContainer,
        viewer: viewerDiv,
        eventBus,
        linkService,
        // The editor telemetry path (tools.js getNonHCMColorName) assumes a
        // highlight palette exists — pdf.js's app layer always passes one
        // (app_options.js highlightEditorColors). Values mirror the shell
        // rail's swatches so HIGHLIGHT_COLOR params resolve to real names.
        annotationEditorHighlightColors: "yellow=#f2c94c,green=#7bd389,blue=#6fb6ff,pink=#ff8fa3",
      });
      linkService.setViewer(pdfViewer);
      linkService.setDocument(pdfDocument);
      eventBus.on("documenterror", (evt) =>
        emitError(new Error(String(evt?.reason ?? "document error")))
      );
      // Subscribe before setDocument so the event cannot race us.
      pagesReady = new Promise((resolve) => eventBus.on("pagesinit", resolve, { once: true }));
      // Relocate re-emission: pdf.js dispatches "pagechanging" synchronously
      // on every currentPageNumber change (goTo/next/prev) and on scrolling
      // across page boundaries. evt.pageNumber (not a re-read of
      // currentPageNumber) pins the payload to the event's own state.
      eventBus.on("pagechanging", (evt) => emitRelocate(evt.pageNumber));
      // Annotation editing state → the shell's "annotationstate" contract.
      // hasSomethingToUndo/Redo double as the dirty signal: edits exist the
      // document bytes do not have yet (save() clears it).
      eventBus.on("editingstateschanged", (evt) => {
        const d = evt?.details ?? {};
        emitAnnotationState({
          dirty: Boolean(d.hasSomethingToUndo || d.hasSomethingToRedo),
          canUndo: Boolean(d.hasSomethingToUndo),
          canRedo: Boolean(d.hasSomethingToRedo),
        });
      });
      // Replay a tool switch requested before the manager existed.
      eventBus.on("annotationeditoruimanager", () => {
        if (pendingToolMode != null) {
          const mode = pendingToolMode;
          pendingToolMode = null;
          pdfViewer.annotationEditorMode = { mode };
        }
      });
      pdfViewer.setDocument(pdfDocument);
      await pagesReady;
      pagesSettled = true;
      baseScale = pdfViewer.currentScale;
      if (pendingZoom != null) {
        const m = pendingZoom;
        pendingZoom = null;
        pdfViewer.currentScale = baseScale * m;
      }
      // pdf.js does not reliably dispatch "pagechanging" for the initial
      // page during setDocument — emit the mount-time position explicitly
      // (contract: one relocate after mount establishes the initial
      // position). Shells dedupe if pdf.js also fired one.
      emitRelocate(1);
    },

    async goTo(loc) {
      if (!pdfViewer) {
        throw new Error("PdfEngine: mount() before goTo()");
      }
      const dest = loc.nativeAddress ? JSON.parse(String(loc.nativeAddress)) : null;
      if (dest && typeof dest === "object" && typeof dest.page === "number") {
        pdfViewer.currentPageNumber = dest.page;
        return;
      }
      if (typeof loc.page === "number") {
        pdfViewer.currentPageNumber = loc.page;
        return;
      }
      // percentage-only restore: round to the nearest page
      const numPages = pdfDocument.numPages;
      pdfViewer.currentPageNumber = Math.min(
        numPages,
        Math.max(1, Math.round(loc.percentage * numPages))
      );
    },

    /**
     * Navigate to a getOutline()-shaped href (JSON {page}); the
     * currentPageNumber assignment dispatches "pagechanging" synchronously
     * through the existing relocate bridge. External URLs are the host's
     * business (JSON.parse throws here).
     * @param {string} href
     */
    async goToRef(href) {
      if (!pdfViewer) {
        throw new Error("PdfEngine: mount() before goToRef()");
      }
      let dest;
      try {
        dest = JSON.parse(String(href));
      } catch {
        throw new Error(`PdfEngine.goToRef: unresolvable href ${href}`);
      }
      if (
        !dest ||
        typeof dest !== "object" ||
        !Number.isInteger(dest.page) ||
        dest.page < 1 ||
        dest.page > pdfDocument.numPages
      ) {
        throw new Error(`PdfEngine.goToRef: unresolvable href ${href}`);
      }
      pdfViewer.currentPageNumber = dest.page;
    },

    /** Zoom by multiplier (1.0 = the scale captured after pagesinit). */
    async setZoom(multiplier) {
      const m = Math.min(3, Math.max(0.5, Number(multiplier) || 1));
      if (!pdfViewer || !pagesSettled) {
        // Pre-pagesinit the viewer has no page views yet — park the request
        // and apply it against the settled baseScale in mount().
        pendingZoom = m;
        return;
      }
      pdfViewer.currentScale = baseScale * m;
    },

    async getZoom() {
      if (!pagesSettled) {
        return pendingZoom ?? 1;
      }
      return baseScale ? (pdfViewer?.currentScale ?? baseScale) / baseScale : 1;
    },

    async getPosition() {
      return locationFor();
    },

    async next() {
      if (!pdfViewer) throw new Error("PdfEngine: mount() before next()");
      pdfViewer.nextPage();
    },

    async prev() {
      if (!pdfViewer) throw new Error("PdfEngine: mount() before prev()");
      pdfViewer.previousPage();
    },

    async resolveHref(href) {
      try {
        const parsed = JSON.parse(href);
        const page =
          typeof parsed === "object" && parsed !== null && typeof parsed.page === "number"
            ? parsed.page
            : null;
        if (page === null || page < 1 || page > pdfDocument.numPages) {
          return null;
        }
        return { index: page - 1, anchor: () => null };
      } catch {
        return null;
      }
    },

    async *getTextContent() {
      for (let n = 1; n <= pdfDocument.numPages; n++) {
        const page = await pdfDocument.getPage(n);
        const { items } = await page.getTextContent();
        yield { str: items.map((it) => it.str).join(" "), page: n };
      }
    },

    async setAnnotationTool(tool) {
      const mode = tool == null ? AnnotationEditorType.NONE : ANNOTATION_TOOL_MODES[tool];
      if (mode === undefined) {
        throw new Error(`PdfEngine: unknown annotation tool "${tool}"`);
      }
      activeTool = tool == null ? null : tool;
      try {
        pdfViewer.annotationEditorMode = { mode };
      } catch {
        pendingToolMode = mode;
      }
    },

    setAnnotationProps(patch) {
      // Semantic keys → pdf.js params for the ACTIVE tool; keys meaningless
      // to it are ignored (the contract lets hosts send superset patches).
      if (patch?.create === true && activeTool === "stamp") {
        eventBus?.dispatch("switchannotationeditorparams", {
          type: AnnotationEditorParamsType.CREATE,
          value: undefined,
        });
        return;
      }
      const routes = {
        color: {
          highlight: AnnotationEditorParamsType.HIGHLIGHT_COLOR,
          ink: AnnotationEditorParamsType.INK_COLOR,
          freetext: AnnotationEditorParamsType.FREETEXT_COLOR,
        },
        thickness: {
          highlight: AnnotationEditorParamsType.HIGHLIGHT_THICKNESS,
          ink: AnnotationEditorParamsType.INK_THICKNESS,
        },
        opacity: { ink: AnnotationEditorParamsType.INK_OPACITY },
        size: { freetext: AnnotationEditorParamsType.FREETEXT_SIZE },
      };
      for (const [key, value] of Object.entries(patch ?? {})) {
        const type = routes[key]?.[activeTool];
        if (type !== undefined) {
          eventBus?.dispatch("switchannotationeditorparams", { type, value });
        }
      }
    },

    async undoAnnotation() {
      pdfViewer?.annotationEditorUIManager?.undo();
    },

    async redoAnnotation() {
      pdfViewer?.annotationEditorUIManager?.redo();
    },

    async save() {
      if (!pdfDocument) {
        return;
      }
      // saveDocument merges the annotation storage into updated PDF bytes.
      const data = await pdfDocument.saveDocument();
      const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
      const meta = await engine.getMetadata().catch(() => null);
      const name = (meta?.title || "document").replace(/[\\/:*?"<>|]+/g, "").trim() || "document";
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      emitAnnotationState({ dirty: false });
    },

    on(name, cb) {
      if (name === "error") {
        errorListeners.push(cb);
      } else if (name === "relocate") {
        relocateListeners.push(cb);
      } else if (name === "annotationstate") {
        annotationStateListeners.push(cb);
      }
    },

    destroy() {
      pdfViewer?.cleanup();
      linkService?.setDocument(null);
      loadingTask?.destroy();
      mountedRoot?.remove();
      pdfDocument = null;
      pdfViewer = null;
      linkService = null;
      eventBus = null;
      loadingTask = null;
      mountedRoot = null;
      relocateListeners.length = 0;
      annotationStateListeners.length = 0;
      annotationState = { dirty: false, canUndo: false, canRedo: false };
      activeTool = null;
      pendingToolMode = null;
      baseScale = 1;
      pagesSettled = false;
      pendingZoom = null;
    },
  };

  return engine;
}

/**
 * Register the "pdf" engine with engine-core's factory.
 *
 * @param {{resourcePath?: string}} [options] Passed to every created engine.
 */
export function registerPdfEngine(options = {}) {
  registerEngine("pdf", () => createPdfEngine(options));
}
