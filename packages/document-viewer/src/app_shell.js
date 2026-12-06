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
  // Annotation rail hidden until editor interactions/annotation styling match
  // the shell chrome (keep capabilities.annotationEditing true for state/save).
  annotationEditing: true,
  annotationTools: [],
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
      if (patch?.create === true && activeTool === "stamp") {
        bus.dispatch("switchannotationeditorparams", {
          type: AnnotationEditorParamsType.CREATE,
          value: undefined,
        });
        return;
      }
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

  // The drawer's interior is stock pdf.js (native header with its view
  // selector, native thumbnails/tree) — nothing is injected into it; the
  // shell only drives the drawer's open/close from its own toolbar above.
  // (An injected tabs strip lived here briefly; it fought the native
  // dropdown model at every turn — see git history if it ever returns.)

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
  searchButton.setAttribute("aria-expanded", "false");
  searchButton.title = "Search (Ctrl+F)";
  searchButton.innerHTML = icon("search");
  searchButton.addEventListener(
    "click",
    () => (app.findBar?.opened ? app.findBar.close() : app.findBar?.open()),
    { signal }
  );
  chrome.elements.toolbarEnd.append(searchButton);

  // Wire the findbar Options popover & Close button added by decorateReaderShell,
  // and mirror findbar open/close state onto the toolbar search toggle.
  const findbar = root.querySelector('[data-dom-id="findbar"]');
  if (findbar) {
    const optsWrap = findbar.querySelector(".dk-find-opts-wrap");
    const optsBtn = findbar.querySelector(".dk-find-opts-btn");
    const optsPop = findbar.querySelector(".dk-find-opts-pop");
    const closeBtn = findbar.querySelector(".dk-find-close");

    const setOptsOpen = (open) => {
      if (!optsPop || !optsBtn) {
        return;
      }
      optsPop.hidden = !open;
      optsBtn.setAttribute("aria-expanded", String(open));
    };

    optsBtn?.addEventListener(
      "click",
      () => {
        setOptsOpen(Boolean(optsPop?.hidden));
      },
      { signal }
    );

    closeBtn?.addEventListener("click", () => app.findBar?.close(), { signal });

    document.addEventListener(
      "pointerdown",
      (event) => {
        if (optsPop && !optsPop.hidden && optsWrap && !optsWrap.contains(event.target)) {
          setOptsOpen(false);
        }
      },
      { signal }
    );

    findbar.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && optsPop && !optsPop.hidden) {
          event.stopPropagation();
          setOptsOpen(false);
          optsBtn?.focus();
        }
      },
      { capture: true, signal }
    );

    const syncFindState = () => {
      const open = !findbar.classList.contains("hidden");
      searchButton.setAttribute("aria-expanded", String(open));
      if (!open) {
        setOptsOpen(false);
      }
    };
    const observer = new MutationObserver(syncFindState);
    observer.observe(findbar, { attributes: true, attributeFilter: ["class"] });
    signal?.addEventListener("abort", () => observer.disconnect(), { once: true });
    syncFindState();
  }

  const menuToggle = document.createElement("button");
  menuToggle.type = "button";
  menuToggle.className = "dk-shell-menu-toggle";
  menuToggle.setAttribute("aria-label", "More actions");
  menuToggle.setAttribute("aria-haspopup", "menu");
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.innerHTML = icon("more");
  chrome.elements.toolbarEnd.append(menuToggle);

  // Annotation rail overlays the reading column when tools are configured
  // (mainContainer is the positioning context per reader_shell.css).
  const mainContainer = /** @type {HTMLElement} */ (
    root.querySelector('[data-dom-id="mainContainer"]')
  );
  const rail =
    APP_CAPABILITIES.annotationEditing && APP_CAPABILITIES.annotationTools.length > 0
      ? mountAnnotationRail({
          body: mainContainer,
          tools: APP_CAPABILITIES.annotationTools,
          engine,
          prefs,
          signal,
        })
      : null;

  const shortcuts = mountShortcuts({
    root,
    caps: APP_CAPABILITIES,
    features: { annotationRail: rail != null },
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
    rail?.setStates({ canUndo: Boolean(state?.canUndo), canRedo: Boolean(state?.canRedo) });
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
        } else if (rail?.activeTool()) {
          rail.deactivate();
          event.preventDefault();
        } else if (rail?.isOpen()) {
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
      } else if (rail && (event.key === "a" || event.key === "A")) {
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
    setTheme: chrome.setTheme,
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
