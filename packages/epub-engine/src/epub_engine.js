// EpubEngine — the "epub" DocumentEngine, now consuming our own pipeline
// (src/pipeline/) end to end: the backend assembles the book (zip-source →
// package → toc → resources/rewriter → sections), and rendering runs on our
// paginator port (frame + layout + visible-range) instead of
// <foliate-view>. The engine keeps the DocumentEngine 12-method surface,
// capabilities and options identical to the foliate-backed version.
//
// Error bridging: resource load failures are surfaced by wrapping the
// transformTarget 'data' event promises (the resource cache dispatches them,
// foliate-transformTarget-shaped; reader.js:114 pattern, ported) — the
// pipeline's paginator has no error channel of its own after open.

import { createInProcessBackend } from "./book_backend.js";
import { createWorkerBackend } from "./worker_backend.js";
import { createPaginator } from "./pipeline/paginator.js";
import { getCFI, resolveCFI, resolveHref as resolveHrefInBook } from "./pipeline/cfi.js";
import { extractText } from "./pipeline/text.js";
import { defaultStyleCSS } from "./pipeline/styles.js";

/**
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").Location} Location
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 * @typedef {import("@document-kits/engine-core").OutlineItem} OutlineItem
 */

const EPUB_CAPABILITIES = /** @type {CapabilityFlags} */ ({
  pagination: "reflowing",
  address: "positional",
  delivery: "dom",
  reflow: true,
  textStyle: true,
  outline: true,
  annotationEditing: false, // overlayer draws; editing flow is a later phase
  tts: true,
  zoom: true, // reflowing: zoom ≡ font size (setZoom/getZoom)
});

/** Pipeline metadata can hold arrays (author) or language maps; flatten both. */
function flattenLanguageMap(value) {
  if (value == null || typeof value !== "object") return value ?? null;
  if (Array.isArray(value)) return value.filter((v) => v != null && v !== "").join(", ") || null;
  return Object.values(value)[0] ?? null;
}

/**
 * Build a book engine over the shared pipeline (paginator + book backend).
 * The format-specific thin wrappers (createEpubEngine, createMobiEngine)
 * supply the format id, capabilities and backend; everything below is
 * format-agnostic.
 *
 * @param {object} params
 * @param {string} params.format the registered format id
 * @param {CapabilityFlags} params.capabilities
 * @param {string} params.label engine name for lifecycle error messages
 * @param {object} params.backend BookBackend-shaped ({open, destroy})
 * @param {object} [params.options] engine options (height, textStyle, layout)
 */
export function createBookEngine({ format, capabilities, label, backend, options = {} }) {
  const { height = "100%", textStyle = {}, layout = {} } = options;
  /** Current typography settings — backs the textStyle capability. */
  let styleState = { ...textStyle };
  /** Zoom multiplier (1.0 = default) — backs the zoom capability. */
  let zoom = 1;
  // defaultStyleCSS's own fallback when no explicit fontSize is given
  const basePx = (() => {
    const m = /^([\d.]+)px$/.exec(String(textStyle.fontSize ?? ""));
    return m ? Number(m[1]) : 16;
  })();

  /** @type {any} book object from the backend ({sections, metadata, toc, ...}) */
  let book = null;
  /** @type {any} our paginator instance */
  let paginator = null;
  /** wrapper element the paginator scrolls (removed on destroy) */
  let host = null;
  let lastRelocate = null; // relocate detail: {reason, index, range, fraction?, size?}
  const relocateWaiters = [];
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
  const emitRelocate = (detail) => {
    const loc = locationFromDetail(detail);
    for (const cb of relocateListeners) {
      try {
        cb(loc);
      } catch {
        /* listener errors must not break the engine */
      }
    }
  };

  const locationFromDetail = (d = {}) => {
    // Stable pagination (one page per section, e.g. cbz): Location.page is
    // the 1-based strong field and percentage is the book-wide page ratio.
    // Reflowing formats keep the section-local fraction. Derived from the
    // capability (not an option) because Location v1 already defines this
    // split; promote to an explicit mapping when a multi-page stable
    // format (FXL) arrives.
    const stable = capabilities.pagination === "stable";
    const index = d.index ?? 0;
    const sectionCount = Math.max(1, book?.sections?.length ?? 1);
    return /** @type {Location} */ ({
      version: 1,
      sectionIndex: index,
      ...(stable
        ? { page: index + 1 }
        : // reflowing: carry the section-local page numbers when the
        // paginator has laid out the section (Location.sectionPage)
        d.sectionPageCount != null
        ? { sectionPage: d.sectionPage, sectionPageCount: d.sectionPageCount }
        : null),
      nativeAddress: getCFI(book, d.index, d.range),
      percentage: stable ? (index + (d.fraction ?? 0)) / sectionCount : d.fraction ?? 0,
      docId: book?.metadata?.identifier ?? null,
    });
  };

  const waitForRelocate = (timeoutMs = 3000) => {
    if (lastRelocate) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const i = relocateWaiters.indexOf(settle);
        if (i >= 0) relocateWaiters.splice(i, 1);
        resolve();
      }, timeoutMs);
      const settle = () => clearTimeout(timer);
      relocateWaiters.push(settle);
    });
  };

  // Our paginator emits `relocate` synchronously at the end of every
  // display/scroll/turn path, so this normally settles without the timer.
  const navigate = async (target) => {
    lastRelocate = null;
    try {
      await paginator.goTo(target);
      await waitForRelocate();
    } catch (err) {
      emitError(err instanceof Error ? err : new Error(String(err)));
      throw err;
    }
  };

  /** @type {DocumentEngine} */
  const engine = {
    format: () => format,

    capabilities: () => capabilities,

    async open(source) {
      try {
        book = await backend.open(source);
      } catch (err) {
        emitError(err instanceof Error ? err : new Error(String(err)));
        throw err;
      }
      // Bridge silent resource failures into the engine error channel: wrap
      // the cache's data promises (the transformTarget 'data' events).
      book.transformTarget?.addEventListener?.("data", ({ detail }) => {
        detail.data = Promise.resolve(detail.data).catch((e) => {
          emitError(new Error(`Failed to load ${detail.name}`, { cause: e }));
          return "";
        });
      });
    },

    async getMetadata() {
      const m = book?.metadata ?? {};
      return {
        title: flattenLanguageMap(m.title),
        author: flattenLanguageMap(m.author),
      };
    },

    async getOutline() {
      /** @type {(items: any[]) => OutlineItem[]} */
      const map = (items) =>
        (items ?? []).map((it) => ({
          label: flattenLanguageMap(it.label) ?? "",
          href: it.href,
          subitems: it.subitems?.length ? map(it.subitems) : undefined,
        }));
      return map(book?.toc);
    },

    async mount(container) {
      if (!book) {
        throw new Error(`${label}: open() before mount()`);
      }
      host = document.createElement("div");
      host.style.width = "100%";
      host.style.height = height;
      container.appendChild(host);
      // `layout` forwards to createPaginator → layout.computeParams (e.g. the
      // cbz engine's full-bleed single-column pages); EPUB/MOBI pass nothing
      // and keep the foliate host defaults.
      paginator = createPaginator({ host, ...layout });
      paginator.on("relocate", (detail) => {
        lastRelocate = detail;
        for (const w of relocateWaiters.splice(0)) w();
        emitRelocate(detail);
      });
      // The frame is recreated per section — re-apply typography on every
      // load (covers the mount-time display too) or the recipe only
      // survives the section shown at mount.
      paginator.on("load", () => paginator.setStyles(defaultStyleCSS(styleState)));
      paginator.open(book);
      // Establish the position eagerly so getPosition() right after mount()
      // resolves immediately — the paginator emits its first `relocate`
      // synchronously inside display() (spike lesson, kept).
      await navigate({ index: 0, anchor: 0 });
      // Typography injection is handled by the paginator "load" listener
      // above (fires for this display and every section change).
    },

    /**
     * Live typography update (lineHeight/justify/hyphenate/fontFamily/
     * fontSize) — restyles in place, never reloads the iframe. Backs the
     * `textStyle: true` capability.
     * @param {object} patch
     */
    setStyle(patch) {
      if (!paginator) {
        throw new Error(`${label}: mount() before setStyle()`);
      }
      styleState = { ...styleState, ...patch };
      paginator.setStyles(defaultStyleCSS(styleState));
    },

    /**
     * Zoom by multiplier (1.0 = default presentation size; reflowing
     * engines map this to font size). NOTE: a later explicit
     * setStyle({fontSize}) overrides the zoom-derived size and leaves
     * getZoom() stale until the next setZoom — v2 keeps the two
     * independent; a combined typography panel is a later increment.
     * @param {number} multiplier
     */
    async setZoom(multiplier) {
      if (!paginator) {
        throw new Error(`${label}: mount() before setZoom()`);
      }
      zoom = Math.min(3, Math.max(0.5, Number(multiplier) || 1));
      styleState = { ...styleState, fontSize: `${(basePx * zoom).toFixed(2)}px` };
      // reflow in place; the frame's expand pass re-anchors and emits relocate
      paginator.setStyles(defaultStyleCSS(styleState));
    },

    async getZoom() {
      return zoom;
    },

    async goTo(loc) {
      if (!paginator) {
        throw new Error(`${label}: mount() before goTo()`);
      }
      const address = loc.nativeAddress ?? loc.cfi;
      let target = null;
      if (typeof address === "string" && address.startsWith("epubcfi(")) {
        target = resolveCFI(book, address); // {index, anchor}
      } else if (capabilities.pagination === "stable" && typeof loc.page === "number") {
        // stable formats (cbz): Location.page is the 1-based strong field
        target = { index: loc.page - 1 };
      } else if (typeof loc.sectionIndex === "number" && typeof loc.sectionPage === "number") {
        // reflowing page jump: anchor as a section fraction so the paginator
        // resolves it against the CURRENT layout (count may have shifted)
        const count = Math.max(1, (loc.sectionPageCount ?? 2) - 1);
        target = { index: loc.sectionIndex, anchor: (loc.sectionPage - 1) / count };
      } else if (typeof loc.sectionIndex === "number") {
        target = { index: loc.sectionIndex };
      } else if (typeof loc.percentage === "number") {
        target = { fraction: loc.percentage };
      }
      if (target == null) {
        throw new Error(`${label}.goTo: unusable location ${JSON.stringify(loc)}`);
      }
      await navigate(target);
    },

    /**
     * Navigate to an engine-native address exactly as produced by
     * getOutline() hrefs (zip paths with #fragment, MOBI filepos:/kindle:,
     * FB2 "sectionIndex#titleIndex"). navigate() is the same path goTo
     * uses, so the relocate contract applies unchanged; the lazy anchor is
     * evaluated by paginator.goToInternal against the newly loaded frame
     * document. External URLs are the host's business (throws here).
     * @param {string} href
     */
    async goToRef(href) {
      if (!paginator) {
        throw new Error(`${label}: mount() before goToRef()`);
      }
      const resolved = book ? resolveHrefInBook(book, href) : null;
      if (!resolved) {
        throw new Error(`${label}.goToRef: unresolvable href ${href}`);
      }
      await navigate({ index: resolved.index, anchor: resolved.anchor });
    },

    async getPosition() {
      if (!lastRelocate) await waitForRelocate();
      return locationFromDetail(lastRelocate ?? {});
    },

    async next() {
      if (!paginator) throw new Error(`${label}: mount() before next()`);
      lastRelocate = null;
      await paginator.next();
      await waitForRelocate();
    },

    async prev() {
      if (!paginator) throw new Error(`${label}: mount() before prev()`);
      lastRelocate = null;
      await paginator.prev();
      await waitForRelocate();
    },

    async resolveHref(href) {
      const resolved = book ? resolveHrefInBook(book, href) : null;
      if (!resolved) {
        return null;
      }
      // Contract: the anchor is LAZY — whoever navigates evaluates it
      // against the then-loaded document (paginator.goToInternal does
      // exactly that). Returning the function untouched also fixes the
      // dead-reference bug when the target section is not the rendered
      // one: the previous eager capture fell back to a detached
      // createDocument() tree whose Range/Element matches nothing once
      // the real section loads.
      return { index: resolved.index, anchor: resolved.anchor };
    },

    async *getTextContent() {
      const sections = book?.sections ?? [];
      for (let i = 0; i < sections.length; i++) {
        let doc;
        try {
          doc = await sections[i].createDocument();
        } catch {
          continue; // non-XHTML resources (images etc.) have no text
        }
        const str = extractText(doc);
        if (str) yield { str, index: i };
      }
    },

    on(name, cb) {
      if (name === "error") {
        errorListeners.push(cb);
      } else if (name === "relocate") {
        relocateListeners.push(cb);
      }
    },

    destroy() {
      paginator?.destroy();
      paginator = null;
      host?.remove();
      host = null;
      book = null;
      lastRelocate = null;
      relocateListeners.length = 0;
      // revoke every live blob URL in the resource cache
      backend.destroy?.();
    },
  };

  return engine;
}

/**
 * Build an EpubEngine.
 *
 * @param {object} [options]
 * @param {string} [options.height] CSS height for the mounted view
 *   (default "100%" of the container).
 * @param {import("./book_backend.js").BookBackend|"in-process"} [options]
 *   backend; defaults to the worker backend (bytes/inflation in a worker,
 *   fake-worker fallback). Pass `"in-process"` for the all-main-thread
 *   pipeline (debug escape hatch), or any BookBackend of your own.
 */
export function createEpubEngine(options = {}) {
  const { backend = createWorkerBackend({ format: "epub" }), ...rest } = options;
  return createBookEngine({
    format: "epub",
    capabilities: EPUB_CAPABILITIES,
    label: "EpubEngine",
    backend: backend === "in-process" ? createInProcessBackend() : backend,
    options: rest,
  });
}
