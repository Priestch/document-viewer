// Toolbar controls — the engine-bound left/center toolbar zone (navigation +
// jump box, then the capability-branched size group), shared by createShell
// and hosts that mount the chrome without a full DocumentEngine (the pdf.js
// app path drives the same controls through an eventBus adapter). All gating
// is capabilities-driven (red line 2); commands go through the narrow engine
// surface (prev/next/goTo/setZoom/setStyle), so any object exposing those
// methods works.

/**
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").Location} Location
 */

/**
 * @param {object} options
 * @param {HTMLElement} options.slot Toolbar start slot — nav + jump append
 *   here; the size group mounts right after it.
 * @param {CapabilityFlags} options.caps
 * @param {DocumentEngine} options.engine Engine (or engine-shaped adapter):
 *   prev/next/goTo always, setZoom/getZoom or setStyle/getStyle when the
 *   matching capability is on.
 * @param {boolean} options.stable Stable pagination → page-mode jump box;
 *   reflowing engines start in percent mode.
 * @param {{ get: () => Record<string, unknown>, save: (patch: Record<string, unknown>) => void }} options.prefs
 *   Per-format preference memory (zoom / fontSize persistence).
 * @param {(patch: object) => void} options.update Status-bar mirror
 *   (chrome.update — scale/fontSize slots).
 * @param {(command: () => Promise<unknown>) => void} options.run Error-wrapped
 *   command invocation (the caller owns failure surfacing).
 * @param {AbortSignal} options.signal
 * @returns {{
 *   jump: HTMLInputElement,
 *   mirrorLocation: (loc: Location) => void,
 *   mirrorScale: (multiplier: number) => void,
 *   sizeControls: () => { step: (dir: number) => void, reset: () => void } | null,
 *   zoom: { applyZoom: (m: number) => void, pullInitialZoom: () => void, mirror: (m: number) => void, step: (dir: number) => void, reset: () => void } | null,
 *   typo: { applySize: (px: number) => void, pullInitialStyle: () => void, step: (dir: number) => void, reset: () => void } | null,
 * }}
 */
export function mountToolbarControls({ slot, caps, engine, stable, prefs, update, run, signal }) {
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
    button.addEventListener("click", () => run(() => engine[cmd]()), { signal });
    nav.append(button);
  }

  const jump = document.createElement("input");
  jump.type = "number";
  jump.className = "dk-shell-jump";
  // Latest relocate (drives the reflowing jump target + input mode). Reflowing
  // engines start in percent mode and flip to section-page mode on the first
  // relocate that carries layout pages (mirrorLocation below).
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
    signal,
  });
  jump.addEventListener("change", () => commitJump(), { signal });

  slot.append(nav, jump);

  // Size group — capability-branched (red line 2: never on format).
  // Typography-capable engines get the font-size group (A− [16px ▾] A+ over
  // setStyle — for reflowing text, zoom was font size in disguise and fought
  // the typography state); zoom engines (stable pagination, e.g. PDF) get the
  // presentation-scale group (− [100% ▾] +). Both mirror their readout into
  // the .dk-shell-scale status slot.
  let zoomControls = null;
  let typoControls = null;
  if (caps.textStyle === true && typeof engine.setStyle === "function") {
    const SIZE_MIN = 12;
    const SIZE_MAX = 28;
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
      button.addEventListener("click", () => applySize(sizePx + delta), { signal });
      return button;
    };
    const select = document.createElement("select");
    select.className = "dk-shell-typo-select";
    select.setAttribute("aria-label", "Font size");
    for (const preset of [12, 14, 16, 18, 20, 24, 28]) {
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
      signal,
    });
    const syncSelect = () => {
      if ([12, 14, 16, 18, 20, 24, 28].includes(sizePx)) {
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
    slot.after(group);

    const applySize = (px) => {
      sizePx = Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, Number(px) || 16)));
      syncSelect();
      update({ fontSize: sizePx });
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
        update({ fontSize: sizePx });
        return;
      }
      engine.getStyle().then(
        (style) => {
          const m = /^([\d.]+)px$/.exec(String(style?.fontSize ?? ""));
          if (m) {
            sizePx = Math.round(Number(m[1]));
            syncSelect();
          }
          update({ fontSize: sizePx });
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
      button.addEventListener("click", () => applyZoom(current * factor), { signal });
      return button;
    };
    const select = document.createElement("select");
    select.className = "dk-shell-zoom-select";
    select.setAttribute("aria-label", "Zoom");
    const percentText = (m) => `${Math.round(m * 100)}%`;
    for (const preset of [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2]) {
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
      signal,
    });
    const syncSelect = () => {
      if ([0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2].includes(current)) {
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
    slot.after(group);

    const applyZoom = (multiplier) => {
      current =
        Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(multiplier) || 1)) * 100) / 100;
      syncSelect();
      update({ scale: current });
      run(() => engine.setZoom(current));
      prefs.save({ zoom: current });
    };

    // Initial paint: pdf engines need their viewer mounted before getZoom is
    // meaningful, so pull it once lazily after the first position lands. A
    // persisted multiplier (per-format memory) wins over the engine value.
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
          update({ scale: current });
        },
        () => {} /* cosmetic; keep 1.0 */
      );
    };
    zoomControls = {
      applyZoom,
      pullInitialZoom,
      // External change: sync the display only. Auto-fit recomputations
      // (window/sidebar resizes) must NOT become the remembered preference —
      // prefs hold explicit user steps (applyZoom).
      mirror: (multiplier) => {
        current =
          Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(multiplier) || 1)) * 100) / 100;
        syncSelect();
        update({ scale: current });
      },
      step: (dir) => applyZoom(current * (dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP)),
      reset: () => applyZoom(1),
    };
  }

  // External state mirrors (no command echo, no preference writes — pure
  // display sync): mirrorLocation feeds relocations into the jump box,
  // mirrorScale tracks zoom changes the engine/viewer made on its own
  // (Ctrl+wheel, pinch, auto-fit). Re-issuing setZoom would ping-pong with
  // the source of the change; saving would turn an auto-fit recomputation
  // into the remembered preference.
  const mirrorLocation = (loc) => {
    last = loc;
    // Section pages arrived (or changed with a relayout): flip the jump
    // input to page mode and mirror the current page while not editing —
    // same feel as the pdf.js toolbar's page box.
    if (!stable && loc.sectionPageCount > 0) {
      setJumpMode("page", loc.sectionPageCount);
      if (document.activeElement !== jump) {
        jump.value = String(loc.sectionPage ?? "");
      }
    } else if (stable && typeof loc.page === "number" && loc.page > 0) {
      if (document.activeElement !== jump) {
        jump.value = String(loc.page);
      }
    }
  };
  const mirrorScale = (multiplier) => {
    if (zoomControls && typeof multiplier === "number" && multiplier > 0) {
      zoomControls.mirror(multiplier);
    }
  };

  return {
    jump,
    mirrorLocation,
    mirrorScale,
    sizeControls: () => typoControls ?? zoomControls,
    zoom: zoomControls,
    typo: typoControls,
  };
}
