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
  // (toggle → navigation → zoom), mirroring the pdf.js app path's toolbar;
  // the status bar below stays display-only (position/progress/scale).
  const controls = chrome.elements.toolbar.querySelector(".dk-shell-toolbar-start");
  const nav = document.createElement("div");
  nav.className = "dk-shell-nav";
  nav.setAttribute("role", "group");
  nav.setAttribute("aria-label", "Page navigation");
  const navButtons = [
    ["prev", "‹", "Previous"],
    ["next", "›", "Next"],
  ];
  for (const [cmd, glyph, label] of navButtons) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `dk-shell-${cmd}`;
    button.textContent = glyph;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", () => run(() => engine[cmd]()), { signal: ac.signal });
    nav.append(button);
  }

  const jump = document.createElement("input");
  jump.type = "number";
  jump.className = "dk-shell-jump";
  // Latest relocate (drives the reflowing jump target + input mode). Reflowing
  // engines start in percent mode and flip to section-page mode on the first
  // relocate that carries layout pages (renderLocation below).
  let last = null;
  const setJumpMode = (mode, pageCount = 0) => {
    jump.setAttribute("aria-label", mode === "page" ? "Go to page" : "Go to percent");
    jump.min = mode === "page" ? "1" : "0";
    jump.max = mode === "page" ? (pageCount ? String(pageCount) : "") : "100";
    jump.placeholder = mode === "page" ? "page" : "%";
  };
  setJumpMode(stable ? "page" : "percent");
  // Commit on Enter AND on blur (the change event covers blur with a
  // modified value; the dirty flag keeps programmatic mirrors — and the
  // browsers that also fire change on Enter — from double-navigating).
  let jumpDirty = false;
  jump.addEventListener("input", () => {
    jumpDirty = true;
  });
  const commitJump = () => {
    if (!jumpDirty || jump.value === "") {
      return;
    }
    jumpDirty = false;
    const value = Number(jump.value);
    let loc;
    if (stable) {
      loc = { version: 1, page: value };
    } else if (last?.sectionPageCount > 0) {
      loc = {
        version: 1,
        sectionIndex: last.sectionIndex,
        sectionPage: value,
        sectionPageCount: last.sectionPageCount,
      };
    } else {
      loc = { version: 1, percentage: Math.min(100, Math.max(0, value)) / 100 };
    }
    run(() => engine.goTo(loc));
  };
  jump.addEventListener("keydown", (event) => event.key === "Enter" && commitJump(), {
    signal: ac.signal,
  });
  jump.addEventListener("change", () => commitJump(), { signal: ac.signal });

  controls.append(nav, jump);

  // Middle toolbar zone — capability-branched (red line 2: never on format).
  // Typography-capable engines get the font-size group (A− [16px ▾] A+ over
  // setStyle — for reflowing text, zoom was font size in disguise and fought
  // the typography state); zoom engines (stable pagination, e.g. PDF) get
  // the presentation-scale group (− [100% ▾] +). Both mirror their readout
  // into the .dk-shell-scale status slot.
  let zoomControls = null;
  let typoControls = null;
  if (caps.textStyle === true && typeof engine.setStyle === "function") {
    const SIZE_MIN = 12;
    const SIZE_MAX = 28;
    const SIZE_PRESETS = [12, 14, 16, 18, 20, 24, 28];
    let sizePx = 16;

    const group = document.createElement("div");
    group.className = "dk-shell-typo";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Font size");
    const sizeButton = (name, glyph, label, delta) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `dk-shell-typo-${name}`;
      button.textContent = glyph;
      button.setAttribute("aria-label", label);
      button.addEventListener("click", () => applySize(sizePx + delta), { signal: ac.signal });
      return button;
    };
    const select = document.createElement("select");
    select.className = "dk-shell-typo-select";
    select.setAttribute("aria-label", "Font size");
    for (const preset of SIZE_PRESETS) {
      const option = document.createElement("option");
      option.value = String(preset);
      option.textContent = `${preset}px`;
      select.append(option);
    }
    // between-preset values (button stepping) still show a readable label
    const custom = document.createElement("option");
    custom.hidden = true;
    select.append(custom);
    select.value = "16";
    select.addEventListener("change", () => applySize(Number(select.value)), {
      signal: ac.signal,
    });
    const syncSelect = () => {
      if (SIZE_PRESETS.includes(sizePx)) {
        select.value = String(sizePx);
      } else {
        custom.value = String(sizePx);
        custom.textContent = `${sizePx}px`;
        custom.selected = true;
      }
    };
    group.append(
      sizeButton("smaller", "A−", "Smaller text", -1),
      select,
      sizeButton("larger", "A+", "Larger text", 1)
    );
    controls.after(group);

    const applySize = (px) => {
      sizePx = Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, Number(px) || 16)));
      syncSelect();
      chrome.update({ fontSize: sizePx });
      engine.setStyle({ fontSize: `${sizePx}px` });
      prefs.save({ fontSize: sizePx });
    };

    // Initial paint: pull the engine's real typography once the first
    // position lands (mount-time measurement settles by then). A persisted
    // size (per-format memory) wins over the engine default; engines whose
    // style state has no explicit fontSize still paint the slot.
    let initialStyleDone = false;
    const pullInitialStyle = () => {
      if (initialStyleDone) {
        return;
      }
      initialStyleDone = true;
      const saved = prefs.get().fontSize;
      if (typeof saved === "number") {
        applySize(saved);
        return;
      }
      if (typeof engine.getStyle !== "function") {
        chrome.update({ fontSize: sizePx });
        return;
      }
      engine.getStyle().then(
        (style) => {
          const m = /^([\d.]+)px$/.exec(String(style?.fontSize ?? ""));
          if (m) {
            sizePx = Math.round(Number(m[1]));
            syncSelect();
          }
          chrome.update({ fontSize: sizePx });
        },
        () => {} /* cosmetic; keep 16px */
      );
    };
    typoControls = {
      applySize,
      pullInitialStyle,
      step: (dir) => applySize(sizePx + dir),
      reset: () => applySize(16),
    };
  } else if (caps.zoom === true && typeof engine.setZoom === "function") {
    const ZOOM_MIN = 0.5;
    const ZOOM_MAX = 3;
    const ZOOM_STEP = 1.2;
    const ZOOM_PRESETS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2];
    let current = 1;

    const group = document.createElement("div");
    group.className = "dk-shell-zoom";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Zoom");
    const zoomButton = (name, glyph, label, factor) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `dk-shell-zoom-${name}`;
      button.textContent = glyph;
      button.setAttribute("aria-label", label);
      button.addEventListener("click", () => applyZoom(current * factor), { signal: ac.signal });
      return button;
    };
    const select = document.createElement("select");
    select.className = "dk-shell-zoom-select";
    select.setAttribute("aria-label", "Zoom");
    const percentText = (m) => `${Math.round(m * 100)}%`;
    for (const preset of ZOOM_PRESETS) {
      const option = document.createElement("option");
      option.value = String(preset);
      option.textContent = percentText(preset);
      select.append(option);
    }
    // between-preset values (button stepping) still show a readable label
    const custom = document.createElement("option");
    custom.hidden = true;
    select.append(custom);
    select.value = "1";
    select.addEventListener("change", () => applyZoom(Number(select.value)), {
      signal: ac.signal,
    });
    const syncSelect = () => {
      if (ZOOM_PRESETS.includes(current)) {
        select.value = String(current);
      } else {
        custom.value = String(current);
        custom.textContent = percentText(current);
        custom.selected = true;
      }
    };
    group.append(
      zoomButton("out", "−", "Zoom out", 1 / ZOOM_STEP),
      select,
      zoomButton("in", "+", "Zoom in", ZOOM_STEP)
    );

    // Middle toolbar zone, mirroring the pdf.js layout (navigation left,
    // zoom centered, right free).
    controls.after(group);

    const applyZoom = (multiplier) => {
      current =
        Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(multiplier) || 1)) * 100) / 100;
      syncSelect();
      chrome.update({ scale: current });
      run(() => engine.setZoom(current));
      prefs.save({ zoom: current });
    };

    // Initial paint: pdf engines need their viewer mounted before getZoom
    // is meaningful, so pull it once lazily after the first position lands.
    // A persisted multiplier (per-format memory) wins over the engine value.
    let initialZoomDone = false;
    const pullInitialZoom = () => {
      if (initialZoomDone) {
        return;
      }
      initialZoomDone = true;
      const saved = prefs.get().zoom;
      if (typeof saved === "number" && saved > 0) {
        applyZoom(saved);
        return;
      }
      if (typeof engine.getZoom !== "function") {
        return;
      }
      engine.getZoom().then(
        (m) => {
          current = typeof m === "number" && m > 0 ? m : 1;
          syncSelect();
          chrome.update({ scale: current });
        },
        () => {} /* cosmetic; keep 1.0 */
      );
    };
    zoomControls = {
      applyZoom,
      pullInitialZoom,
      step: (dir) => applyZoom(current * (dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP)),
      reset: () => applyZoom(1),
    };
  }

  // Right cluster — the overflow (⋯) menu owns low-frequency actions
  // (docs/design/reader-chrome.md): View / File / Help groups, every entry
  // capability- and method-gated. Save stays out of the main toolbar;
  // unsaved changes light green dots on the ⋯ toggle and the Save item
  // (setDirty below).
  const menuToggle = document.createElement("button");
  menuToggle.type = "button";
  menuToggle.className = "dk-shell-menu-toggle";
  menuToggle.setAttribute("aria-label", "More actions");
  menuToggle.setAttribute("aria-haspopup", "menu");
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.textContent = "⋯";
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
    last = loc;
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
    // Section pages arrived (or changed with a relayout): flip the jump
    // input to page mode and mirror the current page while not editing —
    // same feel as the pdf.js toolbar's page box.
    if (!stable && loc.sectionPageCount > 0) {
      setJumpMode("page", loc.sectionPageCount);
      if (document.activeElement !== jump) {
        jump.value = String(loc.sectionPage ?? "");
      }
    }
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
  const sizeControls = () => typoControls ?? zoomControls;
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
