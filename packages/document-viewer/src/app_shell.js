// App-path shell kit — phase ④ of the reader-chrome design
// (docs/design/reader-chrome.md): the pdf.js app path keeps its engine-side
// machinery (worker → op-list → canvas, find bar, sidebar, dialogs) but its
// native toolbar is replaced by the shell chrome. The app has no
// DocumentEngine here, so createAppShellEngine() presents the narrow surface
// the shell modules consume (toolbar controls, overflow menu, annotation
// rail) over the app's eventBus commands and viewer APIs — the command
// bridge. Every capability this facade declares is one the app genuinely
// delivers; the tool ids mirror pdf_engine.js (annotationTools is data).

import { AnnotationEditorParamsType, AnnotationEditorType } from "pdfjs-lib";
import { createFormatPrefs } from "@document-kits/shell/prefs.js";
import { mountAnnotationRail } from "@document-kits/shell/rail.js";
import { mountOverflowMenu } from "@document-kits/shell/menu.js";
import { mountShortcuts } from "@document-kits/shell/shortcuts.js";
import { mountToolbarControls } from "@document-kits/shell/controls.js";
import { icon } from "@document-kits/shell/icons.js";

/** Shell tool ids → pdf.js editor modes (mirrors pdf_engine.js). */
const TOOL_MODES = {
  highlight: AnnotationEditorType.HIGHLIGHT,
  freetext: AnnotationEditorType.FREETEXT,
  ink: AnnotationEditorType.INK,
  stamp: AnnotationEditorType.STAMP,
};

/** Semantic prop keys → pdf.js params per active tool (mirrors pdf_engine.js). */
const PARAM_ROUTES = {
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

/** pdf.js ScrollMode.PAGE = 3, SpreadMode.ODD = 1 (web/ui_utils.js).
 *  zoomFit: setZoom also accepts pdf.js viewer fit values ("auto" |
 *  "page-fit" | "page-width") — the controls' popover offers fit rows only
 *  when the engine behind it can take them. */
const APP_CAPABILITIES = /** @type {import("@document-kits/engine-core").CapabilityFlags} */ ({
  pagination: "stable",
  address: "spatial",
  delivery: "canvas",
  reflow: false,
  textStyle: false,
  outline: true,
  zoom: true,
  zoomFit: true,
  annotationEditing: true,
  annotationTools: ["highlight", "freetext", "ink", "stamp"],
  spread: true,
  scrollMode: true,
  rotate: true,
  presentation: true,
  print: true,
});

/**
 * The engine-shaped facade over a running PDFViewerApplication. Commands go
 * through the app's eventBus wherever pdf.js's own toolbar uses it; program
 * only viewer properties where no bus event exists.
 *
 * @param {import("./default_app.js").ViewerApplication} app
 */
export function createAppShellEngine(app) {
  const bus = app.eventBus;
  const viewer = () => app.pdfViewer;
  /** @type {string | null} */
  let activeTool = null;

  return {
    format: () => "pdf",
    capabilities: () => APP_CAPABILITIES,

    async prev() {
      bus.dispatch("previouspage");
    },
    async next() {
      bus.dispatch("nextpage");
    },
    async goTo(loc) {
      if (loc?.version === 1 && typeof loc.page === "number" && loc.page >= 1) {
        viewer().currentPageNumber = loc.page;
      }
    },
    async setZoom(multiplier) {
      // Number = explicit multiplier; "auto" | "page-fit" | "page-width" are
      // pdf.js viewer fit values (passed straight through scalechanged).
      bus.dispatch("scalechanged", { value: multiplier });
    },
    async getZoom() {
      return viewer()?.currentScale ?? 1;
    },

    async rotate(degrees = 90) {
      bus.dispatch(degrees >= 0 ? "rotatecw" : "rotateccw");
    },
    async setSpread(mode) {
      bus.dispatch("switchspreadmode", { mode: mode === "double" ? 1 : 0 });
    },
    async getSpreadMode() {
      // pdf.js restores view parameters (spread/scroll) per document from
      // its ViewHistory — the menu must read the live value, not assume.
      return viewer()?.spreadMode === 1 ? "double" : "single";
    },
    async setScrollMode(mode) {
      bus.dispatch("switchscrollmode", { mode: mode === "paginated" ? 3 : 0 });
    },
    async getScrollMode() {
      return viewer()?.scrollMode === 3 ? "paginated" : "continuous";
    },
    async presentation() {
      bus.dispatch("presentationmode");
    },
    async print() {
      bus.dispatch("print");
    },
    // downloadOrSave: when annotation edits are pending the app serializes
    // them into the downloaded file — this IS save on the app path.
    async save() {
      bus.dispatch("download");
    },

    async setAnnotationTool(tool) {
      const mode = tool == null ? AnnotationEditorType.NONE : TOOL_MODES[tool];
      if (mode === undefined) {
        throw new Error(`AppShell: unknown annotation tool "${tool}"`);
      }
      activeTool = tool == null ? null : tool;
      bus.dispatch("switchannotationeditormode", { mode });
    },
    setAnnotationProps(patch) {
      for (const [key, value] of Object.entries(patch ?? {})) {
        const type = PARAM_ROUTES[key]?.[activeTool];
        if (type !== undefined) {
          bus.dispatch("switchannotationeditorparams", { type, value });
        }
      }
    },
    async undoAnnotation() {
      viewer()?.annotationEditorUIManager?.undo();
    },
    async redoAnnotation() {
      viewer()?.annotationEditorUIManager?.redo();
    },

    on(name, cb) {
      if (name === "annotationstate") {
        bus._on("editingstateschanged", (evt) => {
          const d = evt?.details ?? {};
          cb({
            dirty: Boolean(d.hasSomethingToUndo || d.hasSomethingToRedo),
            canUndo: Boolean(d.hasSomethingToUndo),
            canRedo: Boolean(d.hasSomethingToRedo),
          });
        });
      }
    },
  };
}

/**
 * Mount the shell kit (controls, sidebar toggle, ⋯ menu, annotation rail,
 * shortcuts, immersive, keys) onto an app-path chrome.
 *
 * @param {object} options
 * @param {import("./default_app.js").ViewerApplication} options.app
 * @param {HTMLElement} options.root The .reader-shell outer container.
 * @param {import("@document-kits/shell").ChromeHandle} options.chrome
 * @param {AbortSignal} options.signal
 * @returns {{ mirror: (state: { page?: number, scale?: number }) => void }}
 */
export function mountAppShellKit({ app, root, chrome, signal }) {
  const engine = createAppShellEngine(app);
  const prefs = createFormatPrefs({ format: "pdf" });
  const slot = chrome.elements.toolbar.querySelector(".dk-shell-toolbar-start");

  // Sidebar: the pdf.js viewsManager (thumbnails/outline/attachments/layers)
  // IS this path's browse panel — drive its own toggle from the shell
  // toolbar, ahead of navigation, closed off by a zone divider (the outline
  // toggle's slot per the design).
  const viewsToggle = /** @type {HTMLElement} */ (
    root.querySelector('[data-dom-id="viewsManagerToggleButton"]')
  );
  const sidebarButton = document.createElement("button");
  sidebarButton.type = "button";
  sidebarButton.className = "dk-shell-outline-toggle";
  sidebarButton.setAttribute("aria-label", "Sidebar");
  sidebarButton.setAttribute("aria-controls", "viewsManager");
  sidebarButton.title = "Sidebar (t)";
  sidebarButton.innerHTML = icon("side");
  if (viewsToggle) {
    sidebarButton.addEventListener("click", () => viewsToggle.click(), { signal });
  } else {
    sidebarButton.disabled = true;
  }
  slot.append(
    sidebarButton,
    Object.assign(document.createElement("span"), { className: "dk-shell-sep" })
  );

  // Sidebar browse tabs (reader-chrome design): the native viewsManager
  // keeps ALL its machinery (thumbnail/outline/attachment renderers, lazy
  // loading, scroll sync), but its header chrome — dropdown view selector,
  // add-file, selection actions — hides under reader_shell.css and this
  // segmented tab row drives view switching instead. pdf.js SidebarView
  // literals mirror web/ui_utils.js (same convention as ScrollMode above).
  const viewsManagerEl = /** @type {HTMLElement | null} */ (
    root.querySelector('[data-dom-id="viewsManager"]')
  );
  if (viewsManagerEl && app.viewsManager) {
    const tabs = document.createElement("div");
    tabs.className = "dk-shell-side-tabs";
    // Document-title head (design .side-head). The close affordance there is
    // narrow-mode-only; this path has no narrow overlay yet, so h3 alone.
    const head = document.createElement("div");
    head.className = "dk-shell-side-head";
    const titleEl = document.createElement("h3");
    titleEl.textContent = "Document";
    head.append(titleEl);
    tabs.append(head);
    const seg = document.createElement("div");
    seg.className = "dk-shell-seg dk-shell-side-seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Sidebar views");
    /** @type {[string, number, HTMLButtonElement][]} [label, SidebarView, button] */
    const entries = [];
    for (const [label, view] of [
      ["Thumbnails", 1], // SidebarView.THUMBS
      ["Outline", 2], // SidebarView.OUTLINE
      ["Attachments", 3], // SidebarView.ATTACHMENTS
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener(
        "click",
        () => app.viewsManager?.switchView(view, /* forceOpen = */ true),
        { signal }
      );
      entries.push([label, view, button]);
      seg.append(button);
    }
    tabs.append(seg);
    viewsManagerEl.prepend(tabs);
    const syncTabs = () => {
      const vm = app.viewsManager;
      if (!vm) {
        return;
      }
      // Documents without an outline/attachments disable the native
      // buttons — mirror that onto the tabs (thumbnails always available).
      const unavailable = {
        2: vm.outlineButton?.disabled,
        3: vm.attachmentsButton?.disabled,
      };
      for (const [, view, button] of entries) {
        button.setAttribute("aria-pressed", String(vm.active === view));
        button.disabled = Boolean(unavailable[view]);
      }
    };
    syncTabs();
    // outline/attachments arrive async after the document loads — their
    // native buttons flip disabled then (the tab availability mirrors it).
    app.eventBus._on("sidebarviewchanged", syncTabs, { signal });
    app.eventBus._on("outlineloaded", syncTabs, { signal });
    app.eventBus._on("attachmentsloaded", syncTabs, { signal });

    // Title settles once the document's metadata is in. getMetadata() (the
    // public API) rather than the app's _docTitle getter — the getter reads
    // documentInfo directly and throws before the first load settles, and a
    // fast local document can finish loading before this mount even runs.
    const syncTitle = () => {
      const doc = app.pdfDocument;
      if (typeof doc?.getMetadata !== "function") {
        return;
      }
      doc
        .getMetadata()
        .then(({ info } = {}) => {
          if (info?.Title) {
            titleEl.textContent = info.Title;
            return;
          }
          // No embedded title — the filename is the honest fallback (wrapped:
          // _docFilename reads app state that may not exist on every host).
          let filename = "";
          try {
            filename = app._docFilename || "";
          } catch {
            /* keep the placeholder */
          }
          titleEl.textContent = filename || "Document";
        })
        .catch(() => {});
    };
    syncTitle();
    app.eventBus._on("documentloaded", syncTitle, { signal });

    // Two-column thumbnail grid (reader_shell.css): upstream computes each
    // thumbnail's inline height from its own 126px canvas width
    // (THUMBNAIL_WIDTH, pdf_thumbnail_view.js) while the grid column is
    // narrower — rescale heights to the rendered column width. The original
    // height is kept on the element so the pass is idempotent (documents
    // rebuild thumbnails with fresh inline heights, so it re-runs per load).
    const THUMB_CANVAS_WIDTH = 126;
    const rescaleThumbnails = () => {
      for (const el of viewsManagerEl.querySelectorAll(".thumbnailImageContainer")) {
        const inline = parseFloat(el.style.height);
        if (inline > 0 && el.dataset.dkThumbH === undefined) {
          el.dataset.dkThumbH = String(inline);
        }
        const base = Number(el.dataset.dkThumbH);
        const width = el.clientWidth;
        if (base > 0 && width > 0) {
          el.style.height = `${Math.round((base * width) / THUMB_CANVAS_WIDTH)}px`;
        }
      }
    };
    rescaleThumbnails();
    app.eventBus._on("documentloaded", rescaleThumbnails, { signal });
    // The panel's first open is when the thumbnails get laid out (drawer
    // closed = nothing measurable), and every view switch re-runs cheap.
    app.eventBus._on("sidebarviewchanged", rescaleThumbnails, { signal });
  }

  const controls = mountToolbarControls({
    slot,
    caps: APP_CAPABILITIES,
    engine,
    stable: true,
    prefs,
    update: chrome.update,
    run: (command) => Promise.resolve(command()).catch(() => {}),
    signal,
  });

  // End cluster — real search (the app's findbar; Ctrl+F keeps working as
  // pdf.js's own binding) + the ⋯ overflow menu toggle.
  const searchButton = document.createElement("button");
  searchButton.type = "button";
  searchButton.className = "dk-shell-search";
  searchButton.setAttribute("aria-label", "Search");
  searchButton.title = "Search (Ctrl+F)";
  searchButton.innerHTML = icon("search");
  searchButton.addEventListener("click", () => app.findBar?.open(), { signal });
  chrome.elements.toolbarEnd.append(searchButton);

  const menuToggle = document.createElement("button");
  menuToggle.type = "button";
  menuToggle.className = "dk-shell-menu-toggle";
  menuToggle.setAttribute("aria-label", "More actions");
  menuToggle.setAttribute("aria-haspopup", "menu");
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.innerHTML = icon("more");
  chrome.elements.toolbarEnd.append(menuToggle);

  // Annotation rail overlays the reading column (mainContainer is the
  // positioning context per reader_shell.css).
  const mainContainer = /** @type {HTMLElement} */ (
    root.querySelector('[data-dom-id="mainContainer"]')
  );
  const rail = mountAnnotationRail({
    body: mainContainer,
    tools: APP_CAPABILITIES.annotationTools,
    engine,
    prefs,
    signal,
  });

  const shortcuts = mountShortcuts({
    root,
    caps: APP_CAPABILITIES,
    features: { annotationRail: true },
    button: chrome.elements.keysButton,
    signal,
  });
  const menu = mountOverflowMenu({
    root,
    toggle: menuToggle,
    caps: APP_CAPABILITIES,
    engine,
    host: {
      onProperties: () => app.pdfDocumentProperties?.open(),
    },
    // Theme lives in the menu, not the toolbar (reader-chrome design; the
    // chrome still owns the attribute via mountShellChrome's controller).
    theme: {
      get: () =>
        /** @type {"system" | "light" | "dark"} */ (root.getAttribute("data-dk-theme")) ??
        "system",
      set: (t) => chrome.setTheme(t),
    },
    onCommand: (name) => {
      if (name === "immersive") {
        setImmersive(!immersive);
      } else if (name === "shortcuts") {
        shortcuts.open();
      }
    },
    signal,
  });
  engine.on("annotationstate", (state) => {
    menu.setDirty(Boolean(state?.dirty));
    rail.setStates({ canUndo: Boolean(state?.canUndo), canRedo: Boolean(state?.canRedo) });
  });

  // Immersive reading (same contract as the engine path): chrome slides
  // away, pointer near the edges peeks it back. F toggles, Esc exits.
  let immersive = false;
  const setImmersive = (on) => {
    immersive = on;
    root.classList.toggle("dk-shell-imm", on);
    if (!on) {
      root.classList.remove("dk-shell-peek");
    }
  };
  root.addEventListener(
    "pointermove",
    (event) => {
      if (!immersive) {
        return;
      }
      const rect = root.getBoundingClientRect();
      const near = event.clientY - rect.top < 48 || rect.bottom - event.clientY < 40;
      root.classList.toggle("dk-shell-peek", near);
    },
    { signal }
  );
  root.addEventListener("pointerleave", () => root.classList.remove("dk-shell-peek"), {
    signal,
  });

  // Shell keys that the pdf.js app does not bind itself. pdf.js keeps its
  // own window handler (arrows, PageUp/Down, Ctrl+F/±/0…); handled keys are
  // stopped here so they never double-act there.
  const isEditable = (target) =>
    target instanceof Element &&
    (target.closest("input, select, textarea, [contenteditable]") != null ||
      target.isContentEditable);
  root.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        if (controls.closePopovers()) {
          event.preventDefault();
        } else if (menu.isOpen()) {
          menu.close();
          event.preventDefault();
        } else if (shortcuts.isOpen()) {
          shortcuts.close();
          event.preventDefault();
        } else if (rail.activeTool()) {
          rail.deactivate();
          event.preventDefault();
        } else if (rail.isOpen()) {
          rail.close();
          event.preventDefault();
        } else if (immersive) {
          setImmersive(false);
          event.preventDefault();
        }
        return;
      }
      if (
        event.defaultPrevented ||
        isEditable(event.target) ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }
      const consume = (action) => {
        action();
        event.preventDefault();
        event.stopPropagation();
      };
      if (event.key === "?") {
        consume(shortcuts.toggle);
      } else if (event.key === "f" || event.key === "F") {
        consume(() => setImmersive(!immersive));
      } else if (event.key === "t" || event.key === "T") {
        consume(() => viewsToggle?.click());
      } else if (event.key === "a" || event.key === "A") {
        consume(rail.toggle);
      } else if (event.key === "g" || event.key === "G") {
        consume(() => {
          controls.jump.focus();
          controls.jump.select();
        });
      }
    },
    { signal }
  );

  return {
    // Display-only sync for state the app reports on its own (page turns,
    // zoom via Ctrl+wheel/pinch/auto-fit). Never re-issues commands.
    mirror: (() => {
      let zoomInitialized = false;
      return (state) => {
        if (typeof state.page === "number" && state.page > 0) {
          controls.mirrorLocation({ version: 1, page: state.page });
        }
        if (typeof state.total === "number") {
          controls.mirror({ total: state.total });
        }
        if (typeof state.scale === "number" && state.scale > 0) {
          // "选了啥显示啥": the viewer's scale VALUE (not the computed
          // multiplier) names the zoom — fit modes label the readout, plain
          // numbers render the percentage.
          const scaleValue = app.pdfViewer?.currentScaleValue;
          const fitMirrored =
            typeof scaleValue === "string" &&
            Boolean(controls.zoom?.setFitValue(scaleValue, state.scale));
          // First report: a persisted zoom (per-format memory) wins — it
          // applies through the bus, and the NEXT scalechanging mirrors the
          // settled value (mirroring now would flash the pre-apply scale).
          if (!zoomInitialized) {
            zoomInitialized = true;
            if (!controls.zoom?.pullInitialZoom() && !fitMirrored) {
              controls.mirrorScale(state.scale);
            }
            return;
          }
          if (!fitMirrored) {
            controls.mirrorScale(state.scale);
          }
        }
      };
    })(),
  };
}
