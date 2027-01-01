// createShell — bind full reader chrome to a DocumentEngine. Wraps the host
// (the element the engine mounted into) in a dk-shell root: toolbar + host +
// status footer. All control gating is capabilities-driven (red line 2):
// zero format checks anywhere in this package.

import { mountShellChrome } from "./chrome.js";
import { mountOutline } from "./outline.js";
import { attachKeyNav } from "./keyboard.js";
import { mountOverflowMenu } from "./menu.js";
import { mountShortcuts } from "./shortcuts.js";
import { mountAnnotationRail } from "./rail.js";
import { mountToolbarControls } from "./controls.js";
import { icon } from "./icons.js";
import { createFormatPrefs, createPositionStore } from "./prefs.js";

/**
 * @typedef {import("./chrome.js").ShellState} ShellState
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").Location} Location
 */

/**
 * Map a v1 Location (from on("relocate") or getPosition()) to render state.
 * Stable pagination prefers the page fields; reflowing engines drive the
 * label purely by percentage (page stays 0 so the percentage branch wins).
 *
 * @param {Location} loc
 * @returns {ShellState}
 */
function fromLocation(loc) {
  return {
    page: typeof loc.page === "number" ? loc.page : 0,
    total: typeof loc.totalPages === "number" ? loc.totalPages : 0,
    percentage: typeof loc.percentage === "number" ? loc.percentage : null,
    section: typeof loc.sectionIndex === "number" ? loc.sectionIndex : null,
    sectionPage: typeof loc.sectionPage === "number" ? loc.sectionPage : 0,
    sectionPageCount: typeof loc.sectionPageCount === "number" ? loc.sectionPageCount : 0,
  };
}

/**
 * Bind reader chrome to an engine. Call BEFORE `engine.mount(host)` so the
 * engine lays out inside its final geometry (mount-time measurement and
 * later reparenting do not mix — paginators that measure the host on first
 * layout end up with zero-width frames). The shell never destroys the
 * engine (ownership stays with the host); destroy() only removes chrome and
 * listeners.
 *
 * @param {DocumentEngine} engine
 * @param {object} options
 * @param {HTMLElement} options.host Element the engine mounted into.
 * @param {AbortSignal} [options.signal] Extra teardown path besides destroy().
 * @param {"system" | "light" | "dark"} [options.theme]
 * @param {string} [options.title] Fallback until getMetadata() resolves.
 * @param {number | false} [options.poll=400] Fallback getPosition() interval
 *   for engines that do not emit "relocate"; permanently stops after the
 *   first relocate arrives (compliant engines pay zero steady-state cost).
 * @param {(url: string) => void} [options.onExternalHref] Outline links with
 *   http(s)/mailto schemes; default opens a new tab with noopener.
 * @param {() => void} [options.onOpenFile] Host "Open file…" action; mounts
 *   the entry in the overflow menu's File group.
 * @param {() => void} [options.onSave] Host save action (the menu entry also
 *   appears when the engine exposes save()).
 * @param {() => void} [options.onProperties] Host document-properties dialog.
 * @param {() => void} [options.onSearch] Host search action; mounts a live
 *   search button in the toolbar's end cluster (without it the slot renders
 *   reserved — dashed, disabled — until engine search lands, phase ⑤).
 * @param {Storage} [options.storage] Preference storage; defaults to
 *   window.localStorage. The shell persists size choices per format
 *   (dk-prefs:<format>) and the reading position per document
 *   (dk-position:<docId>), restoring both on open.
 * @returns {{
 *   destroy: () => void,
 *   update: (state: ShellState) => void,
 *   setTheme: (t: "system" | "light" | "dark") => void,
 *   element: HTMLElement,
 *   outline: { open: () => void, close: () => void, toggle: () => void } | null,
 *   setZoom: (multiplier: number) => void,
 *   setFontSize: (px: number) => void,
 *   setDirty: (dirty: boolean) => void,
 * }}
 */
export function createShell(engine, options) {
  const { host, signal, theme, title, poll = 400 } = options;

  const ac = new AbortController();
  if (signal) {
    signal.addEventListener("abort", () => ac.abort(), { once: true });
  }

  // Wrap the host: root (toolbar / body / status) takes over host's position.
  const root = document.createElement("div");
  const body = document.createElement("div");
  body.className = "dk-shell-body";
  host.replaceWith(root);
  root.append(body);
  body.append(host);
  // focus-return target (outline panel close/Escape returns focus here or
  // to the toggle button); also styles :focus-visible on the root
  root.tabIndex = -1;

  const caps = engine.capabilities();
  const stable = caps.pagination === "stable";

  // Preference memory (reader-chrome design): size/layout choices persist
  // per format, reading positions per document. engine.format() is a
  // STORAGE NAMESPACE only — no UI ever branches on it (red line 2).
  const prefs = createFormatPrefs({ format: engine.format(), storage: options.storage });
  const positions = createPositionStore(options.storage);

  const chrome = mountShellChrome({
    root,
    toolbarParent: root,
    footerParent: root,
    title,
    // Status-bar shortcuts entry (the dialog is wired below via keysButton).
    shortcuts: true,
    // No theme switcher on the engine path for now — hosts drive setTheme()
    // themselves (the pdf.js app path keeps its own relocated select).
    theme: false,
    signal: ac.signal,
  });
  if (theme) {
    chrome.setTheme(theme);
  }

  const refresh = async () => {
    try {
      renderLocation(await engine.getPosition());
    } catch {
      /* position failures surface via the engine "error" channel */
    }
  };

  const run = async (command) => {
    // Command feedback never depends on the relocate event: await the
    // command, then refresh from getPosition() (the poll-free fallback for
    // non-emitting engines).
    try {
      await command();
      await refresh();
    } catch {
      /* command failures surface via the engine "error" channel */
    }
  };

  const external =
    options.onExternalHref ?? ((url) => window.open(url, "_blank", "noopener,noreferrer"));

  // Outline panel — gated on the capability AND the optional method (hosts
  // degrade to no panel when either is missing).
  let outline = null;
  if (caps.outline === true && typeof engine.goToRef === "function") {
    outline = mountOutline({
      engine,
      body,
      toolbar: chrome.elements.toolbar,
      onNavigate: (href) => run(() => engine.goToRef(href)),
      onExternalHref: external,
      signal: ac.signal,
    });
  }

  // Engine-bound controls live in the toolbar's start slot — one top row
  // (navigation + jump box), then the capability-branched size group after
  // it. Shared with non-engine hosts (the pdf.js app path mounts the same
  // controls through an eventBus adapter — controls.js).
  const controls = mountToolbarControls({
    slot: chrome.elements.toolbar.querySelector(".dk-shell-toolbar-start"),
    caps,
    engine,
    stable,
    prefs,
    update: chrome.update,
    run,
    signal: ac.signal,
  });
  const { jump } = controls;
  const zoomControls = controls.zoom;
  const typoControls = controls.typo;

  // Right cluster — search slot + the overflow (⋯) menu with low-frequency
  // actions (docs/design/reader-chrome.md): View / File / Help groups, every
  // entry capability- and method-gated. Save stays out of the main toolbar;
  // unsaved changes light green dots on the ⋯ toggle and the Save item
  // (setDirty below).
  const searchButton = document.createElement("button");
  searchButton.type = "button";
  searchButton.className = "dk-shell-search";
  searchButton.setAttribute("aria-label", "Search");
  searchButton.innerHTML = icon("search");
  if (typeof options.onSearch === "function") {
    searchButton.title = "Search";
    searchButton.addEventListener("click", options.onSearch, { signal: ac.signal });
  } else {
    // Reserved slot (dashed): engine search is phase ⑤ of the design — the
    // button is part of every format profile, just not live yet.
    searchButton.classList.add("dk-shell-reserve");
    searchButton.disabled = true;
    searchButton.title = "Search — coming soon";
  }
  chrome.elements.toolbarEnd.append(searchButton);

  const menuToggle = document.createElement("button");
  menuToggle.type = "button";
  menuToggle.className = "dk-shell-menu-toggle";
  menuToggle.setAttribute("aria-label", "More actions");
  menuToggle.setAttribute("aria-haspopup", "menu");
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.innerHTML = icon("more");
  chrome.elements.toolbarEnd.append(menuToggle);

  // Immersive reading: chrome slides away; pointer near the top/bottom edge
  // (or keyboard focus inside the toolbar) peeks it back. F toggles, Esc
  // exits (handled in the Escape chain below).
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
    { signal: ac.signal }
  );
  root.addEventListener("pointerleave", () => root.classList.remove("dk-shell-peek"), {
    signal: ac.signal,
  });

  // Annotation rail — gated on the capability, the declared tool list, and
  // the method surface (annotationTools is data: engines decide, the shell
  // renders exactly those tools). annotationstate events drive the dirty
  // dots and the undo/redo button states.
  const rail =
    caps.annotationEditing === true &&
    Array.isArray(caps.annotationTools) &&
    caps.annotationTools.length > 0 &&
    typeof engine.setAnnotationTool === "function"
      ? mountAnnotationRail({
          body,
          tools: caps.annotationTools,
          engine,
          prefs,
          signal: ac.signal,
        })
      : null;
  if (rail) {
    engine.on("annotationstate", (state) => {
      menu.setDirty(Boolean(state?.dirty));
      rail.setStates({ canUndo: Boolean(state?.canUndo), canRedo: Boolean(state?.canRedo) });
    });
  }

  const shortcuts = mountShortcuts({
    root,
    caps,
    features: { annotationRail: rail != null },
    button: chrome.elements.keysButton,
    signal: ac.signal,
  });
  const menu = mountOverflowMenu({
    root,
    toggle: menuToggle,
    caps,
    engine,
    host: {
      onOpenFile: options.onOpenFile,
      onSave: options.onSave,
      onProperties: options.onProperties,
    },
    onCommand: (name) => {
      if (name === "immersive") {
        setImmersive(!immersive);
      } else if (name === "shortcuts") {
        shortcuts.open();
      }
    },
    signal: ac.signal,
  });

  engine.getMetadata().then(
    (meta) => chrome.setTitle(meta.title || title || "Document"),
    () => {} /* metadata is cosmetic; keep the fallback title */
  );

  // Dedupe key of the last rendered location (contract: hosts tolerate
  // duplicate relocations, shells collapse them).
  let lastKey = "";
  let restoreTried = false;
  const renderLocation = (loc) => {
    zoomControls?.pullInitialZoom();
    typoControls?.pullInitialStyle();
    const key = `${loc.page ?? ""}|${loc.sectionIndex ?? ""}|${loc.percentage ?? ""}|${
      loc.nativeAddress ?? ""
    }`;
    if (key === lastKey) {
      return;
    }
    lastKey = key;
    // Per-document memory: jump back to the last reading place once on open
    // (before this frame's save would overwrite it), then keep the store
    // fresh on every distinct location. Locations are restored verbatim —
    // the size prefs above re-establish the layout that produced them.
    if (loc.docId) {
      if (!restoreTried) {
        restoreTried = true;
        const saved = positions.load(loc.docId);
        if (
          saved?.version === 1 &&
          saved.docId === loc.docId &&
          JSON.stringify(saved) !== JSON.stringify(loc)
        ) {
          run(() => engine.goTo(/** @type {Location} */ (saved)));
        }
      }
      positions.save(loc.docId, loc);
    }
    controls.mirrorLocation(loc);
    chrome.update(fromLocation(loc));
  };

  let pollId = null;
  const stopPoll = () => {
    if (pollId != null) {
      clearInterval(pollId);
      pollId = null;
    }
  };
  if (poll !== false) {
    pollId = setInterval(() => refresh(), poll);
  }

  engine.on("relocate", (loc) => {
    stopPoll();
    renderLocation(/** @type {Location} */ (loc));
  });
  engine.on("error", (err) => {
    chrome.update({ message: err instanceof Error ? err.message : String(err) });
  });

  // Initial paint: the engine's mount-time relocate fired before we
  // attached (createShell runs after mount()), so pull the position once —
  // this also covers non-emitting engines before the first command.
  refresh();

  // Keyboard turning: window-level plus iframe-document listeners (key
  // events do not bubble out of the reflowing engines' sandboxed frames).
  // No overlap with the pdf.js app path — createViewerApp never composes
  // createShell, and its own window handlers live only there.
  const sizeControls = controls.sizeControls;
  attachKeyNav({
    root,
    onPrev: () => run(() => engine.prev()),
    onNext: () => run(() => engine.next()),
    // Chrome keys, ahead of the modifier guards so "?" (Shift) and the
    // Ctrl size steppers reach us. Only bindings listed in the shortcuts
    // panel live here — nothing unbound.
    onKey: (event) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && (event.key === "+" || event.key === "=")) {
        sizeControls()?.step(1);
        return true;
      }
      if (mod && event.key === "-") {
        sizeControls()?.step(-1);
        return true;
      }
      if (mod && event.key === "0") {
        sizeControls()?.reset();
        return true;
      }
      if (mod || event.altKey) {
        return false;
      }
      if (event.key === "f" || event.key === "F") {
        setImmersive(!immersive);
        return true;
      }
      if (event.key === "?") {
        shortcuts.toggle();
        return true;
      }
      if ((event.key === "t" || event.key === "T") && outline) {
        outline.toggle();
        return true;
      }
      if ((event.key === "a" || event.key === "A") && rail) {
        rail.toggle();
        return true;
      }
      if (event.key === "g" || event.key === "G") {
        jump.focus();
        jump.select();
        return true;
      }
      return false;
    },
    // Escape unwinds one layer at a time, innermost first.
    onEscape: () => {
      if (controls.closePopovers()) {
        return true;
      }
      if (menu.isOpen()) {
        menu.close();
        return true;
      }
      if (shortcuts.isOpen()) {
        shortcuts.close();
        return true;
      }
      if (rail?.activeTool()) {
        rail.deactivate();
        return true;
      }
      if (rail?.isOpen()) {
        rail.close();
        return true;
      }
      if (outline?.isOpen()) {
        outline.close(); // returns focus to the toggle button
        return true;
      }
      if (immersive) {
        setImmersive(false);
        return true;
      }
      return false;
    },
    signal: ac.signal,
  });

  return {
    destroy: () => {
      stopPoll();
      outline?.destroy();
      chrome.destroy();
      // Unwrap the host back to its original DOM position.
      root.replaceWith(host);
      ac.abort();
    },
    update: chrome.update,
    setTheme: chrome.setTheme,
    element: root,
    outline: outline ? { open: outline.open, close: outline.close, toggle: outline.toggle } : null,
    setZoom: (multiplier) => zoomControls?.applyZoom(multiplier),
    setFontSize: (px) => typoControls?.applySize(px),
    setDirty: menu.setDirty,
  };
}
