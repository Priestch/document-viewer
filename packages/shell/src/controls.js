// Toolbar controls — the engine-bound left/center toolbar zone, per the
// reader-chrome design (docs/design/reader-chrome.html): navigation
// (chevrons + page box "N / total") on the left, the capability-branched
// size group centered (zoom: − [125% ▾] +; typography: A− [18px ▾] A+),
// each readout opening a popover (fit modes + presets / font presets).
// Shared by createShell and hosts that mount the chrome without a full
// DocumentEngine (the pdf.js app path drives the same controls through an
// eventBus adapter). All gating is capabilities-driven (red line 2);
// commands go through the narrow engine surface, so any object exposing
// those methods works.

import { icon } from "./icons.js";

/**
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").Location} Location
 */

const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const SIZE_PRESETS = [12, 14, 16, 18, 20, 24, 28];
/** Viewer fit values → readout label (zoomFit engines only). "Actual size"
 *  is deliberately absent: it is the numeric 1× preset, not a fit mode. */
const FIT_LABELS = {
  auto: "Auto",
  "page-fit": "Fit page",
  "page-width": "Fit width",
  "page-actual": "Actual size",
};

/**
 * @param {object} options
 * @param {HTMLElement} options.slot Toolbar start slot — nav appends here;
 *   the size group (and its popover) mount into the toolbar's middle zone.
 * @param {CapabilityFlags} options.caps
 * @param {DocumentEngine} options.engine Engine (or engine-shaped adapter):
 *   prev/next/goTo always, setZoom/getZoom or setStyle/getStyle when the
 *   matching capability is on. setZoom takes a multiplier; adapters that
 *   also accept viewer fit values ("auto" | "page-fit" | "page-width")
 *   declare caps.zoomFit and get the fit rows in the popover.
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
 *   mirror: (state: { page?: number, total?: number, scale?: number }) => void,
 *   mirrorScale: (multiplier: number) => void,
 *   closePopovers: () => boolean,
 *   sizeControls: () => { step: (dir: number) => void, reset: () => void } | null,
 *   zoom: { applyZoom: (m: number) => void, pullInitialZoom: () => boolean, mirror: (m: number) => void, setFitValue: (value: string, numeric: number) => boolean, step: (dir: number) => void, reset: () => void } | null,
 *   typo: { applySize: (px: number) => void, pullInitialStyle: () => void, step: (dir: number) => void, reset: () => void } | null,
 * }}
 */
export function mountToolbarControls({ slot, caps, engine, stable, prefs, update, run, signal }) {
  const root = /** @type {HTMLElement} */ (slot.closest(".dk-shell"));

  const iconButton = (className, label, iconName, title = "") => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.setAttribute("aria-label", label);
    if (title) {
      button.title = title;
    }
    button.innerHTML = icon(iconName);
    return button;
  };

  // ---- Navigation zone: [‹] [N / total] [›] ----
  const nav = document.createElement("div");
  nav.className = "dk-shell-nav";
  nav.setAttribute("role", "group");
  nav.setAttribute("aria-label", "Page navigation");
  const prev = iconButton("dk-shell-prev", "Previous page", "left", "Previous page (←)");
  const next = iconButton("dk-shell-next", "Next page", "right", "Next page (→)");
  prev.addEventListener("click", () => run(() => engine.prev()), { signal });
  next.addEventListener("click", () => run(() => engine.next()), { signal });

  const jump = document.createElement("input");
  jump.type = "number";
  jump.inputMode = "numeric";
  jump.className = "dk-shell-jump";
  const pgTotal = document.createElement("span");
  pgTotal.className = "dk-shell-pg-total";
  pgTotal.hidden = true;
  const pg = document.createElement("span");
  pg.className = "dk-shell-pg";
  pg.append(jump, pgTotal);

  // Latest relocate (drives the reflowing jump target + input mode). Reflowing
  // engines start in percent mode and flip to section-page mode on the first
  // relocate that carries layout pages (mirrorLocation below).
  let last = null;
  let total = 0;
  let explicitTotal = false;
  const syncJumpWidth = () => {
    const digits = Math.max(
      3,
      total > 0 ? String(total).length : 0,
      jump.max ? String(jump.max).length : 0,
      jump.value ? String(jump.value).length : 0
    );
    jump.style.setProperty("--dk-jump-ch", String(digits));
  };
  const setJumpMode = (mode, pageCount = 0) => {
    jump.setAttribute("aria-label", mode === "page" ? "Go to page" : "Go to percent");
    jump.min = mode === "page" ? "1" : "0";
    jump.max = mode === "page" ? (pageCount ? String(pageCount) : "") : "100";
    jump.placeholder = mode === "page" ? "page" : "%";
    syncJumpWidth();
  };
  const setTotal = (n, isExplicit = false) => {
    if (isExplicit) {
      explicitTotal = n > 0;
    }
    total = n > 0 ? Math.floor(n) : 0;
    pgTotal.hidden = total === 0;
    pgTotal.textContent = `/ ${total}`;
    syncJumpWidth();
  };
  setJumpMode(stable ? "page" : "percent");
  // Commit on Enter AND on blur (the change event covers blur with a
  // modified value; the dirty flag keeps programmatic mirrors — and the
  // browsers that also fire change on Enter — from double-navigating).
  let jumpDirty = false;
  jump.addEventListener("input", () => {
    jumpDirty = true;
    syncJumpWidth();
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

  nav.append(prev, pg, next);
  slot.append(nav);

  // Mobile bottom-bar prev/next buttons (hidden on desktop via CSS, revealed
  // at <= 640px where top-bar nav chevrons hide to keep the header uncluttered).
  const statusEl = root?.querySelector(".dk-shell-status");
  if (statusEl) {
    const statusPrev = iconButton(
      "dk-shell-status-nav dk-shell-status-prev",
      "Previous page",
      "left",
      "Previous page (←)"
    );
    const statusNext = iconButton(
      "dk-shell-status-nav dk-shell-status-next",
      "Next page",
      "right",
      "Next page (→)"
    );
    statusPrev.addEventListener("click", () => run(() => engine.prev()), { signal });
    statusNext.addEventListener("click", () => run(() => engine.next()), { signal });
    statusEl.prepend(statusPrev);
    statusEl.append(statusNext);
    signal.addEventListener(
      "abort",
      () => {
        statusPrev.remove();
        statusNext.remove();
      },
      { once: true }
    );
  }

  // ---- Size readout popover (shared by the zoom and typography groups) ----
  const popover = document.createElement("div");
  popover.className = "dk-shell-pop dk-shell-pop-mid";
  popover.setAttribute("role", "group");
  popover.setAttribute("aria-label", "Size options");
  popover.hidden = true;
  root?.append(popover);

  let popoverOwner = null; // which readout owns the open popover
  const setPopover = (owner, render) => {
    const open = owner !== null && owner === popoverOwner;
    popoverOwner = open ? null : owner;
    owner.setAttribute("aria-expanded", String(!open));
    if (open) {
      popover.hidden = true;
      return;
    }
    popover.innerHTML = "";
    render(popover);
    popover.hidden = false;
    popover.querySelector("button")?.focus();
  };
  // Dismiss on outside pointer-down (the readout itself is excluded: its
  // pointerdown would close here and its click re-open).
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = /** @type {Node} */ (event.target);
      if (!popover.hidden && !popover.contains(target) && !popoverOwner?.contains(target)) {
        closePopovers();
      }
    },
    { signal }
  );
  const closePopovers = () => {
    const wasOpen = popoverOwner != null || !popover.hidden;
    if (popoverOwner) {
      popoverOwner.setAttribute("aria-expanded", "false");
      popoverOwner = null;
    }
    popover.hidden = true;
    return wasOpen;
  };

  const group = (heading) => {
    const el = document.createElement("div");
    el.className = "dk-shell-pop-grp";
    if (heading) {
      const h = document.createElement("h3");
      h.textContent = heading;
      el.append(h);
    }
    return el;
  };
  const item = (label, activate, kbd = "") => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "dk-shell-pop-item";
    el.append(Object.assign(document.createElement("span"), { textContent: label }));
    if (kbd) {
      el.append(Object.assign(document.createElement("kbd"), { textContent: kbd }));
    }
    el.addEventListener("click", () => activate(el), { signal });
    return el;
  };
  const presetGrid = (values, format, current, apply) => {
    const grid = document.createElement("div");
    grid.className = "dk-shell-presets";
    for (const value of values) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = format(value);
      button.setAttribute("aria-pressed", String(current === value));
      button.addEventListener("click", () => apply(value), { signal });
      grid.append(button);
    }
    return grid;
  };

  // ---- Size group — capability-branched (red line 2: never on format) ----
  // Typography-capable engines get the font-size group over setStyle (for
  // reflowing text, zoom was font size in disguise and fought the typography
  // state); zoom engines (stable pagination) get the presentation-scale
  // group. Both mirror their readout into the .dk-shell-scale status slot.
  let zoomControls = null;
  let typoControls = null;
  if (caps.textStyle === true && typeof engine.setStyle === "function") {
    const SIZE_MIN = 12;
    const SIZE_MAX = 28;
    let sizePx = 16;

    const el = document.createElement("div");
    el.className = "dk-shell-typo";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", "Font size");
    const sizeButton = (name, label, glyphSize, delta) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `dk-shell-typo-${name}`;
      button.setAttribute("aria-label", label);
      button.title = `${label} (Ctrl ${delta > 0 ? "+" : "−"})`;
      const glyph = document.createElement("span");
      glyph.className = glyphSize;
      glyph.textContent = "A";
      button.append(glyph);
      button.addEventListener("click", () => applySize(sizePx + delta), { signal });
      return button;
    };
    const readout = document.createElement("button");
    readout.type = "button";
    readout.className = "dk-shell-readout";
    readout.setAttribute("aria-label", "Font size");
    readout.setAttribute("aria-expanded", "false");
    // Insert directly after the start slot, AHEAD of the end cluster: grid
    // auto-placement fills row 1 left-to-right (start → middle → end) only
    // in DOM order — appended last, the middle zone would fall to row 2.
    slot.after(el);

    const syncReadout = () => {
      readout.innerHTML = `<span class="dk-shell-readout-label">${sizePx}px</span>${icon(
        "caret"
      )}`;
    };
    const renderTypoPopover = (pop) => {
      const grp = group("Font size");
      const stepper = document.createElement("div");
      stepper.className = "dk-shell-pop-stepper";
      const smallerBtn = document.createElement("button");
      smallerBtn.type = "button";
      smallerBtn.className = "dk-shell-pop-step";
      smallerBtn.setAttribute("aria-label", "Smaller text");
      smallerBtn.textContent = "A−";
      smallerBtn.addEventListener("click", () => applySize(sizePx - 1, { keepOpen: true }), {
        signal,
      });
      const stepValue = document.createElement("span");
      stepValue.className = "dk-shell-pop-step-val";
      stepValue.textContent = `${sizePx}px`;
      const largerBtn = document.createElement("button");
      largerBtn.type = "button";
      largerBtn.className = "dk-shell-pop-step";
      largerBtn.setAttribute("aria-label", "Larger text");
      largerBtn.textContent = "A+";
      largerBtn.addEventListener("click", () => applySize(sizePx + 1, { keepOpen: true }), {
        signal,
      });
      stepper.append(smallerBtn, stepValue, largerBtn);
      grp.append(
        stepper,
        presetGrid(
          SIZE_PRESETS,
          (v) => `${v}`,
          sizePx,
          (v) => applySize(v)
        )
      );
      pop.append(grp);
    };
    readout.addEventListener("click", () => setPopover(readout, renderTypoPopover), { signal });
    el.append(
      sizeButton("smaller", "Smaller text", "s", -1),
      readout,
      sizeButton("larger", "Larger text", "l", 1)
    );
    syncReadout();

    const applySize = (px, { keepOpen = false } = {}) => {
      sizePx = Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, Number(px) || 16)));
      syncReadout();
      if (keepOpen && popoverOwner === readout && !popover.hidden) {
        const valEl = popover.querySelector(".dk-shell-pop-step-val");
        if (valEl) {
          valEl.textContent = `${sizePx}px`;
        }
        for (const btn of popover.querySelectorAll(".dk-shell-presets button")) {
          btn.setAttribute("aria-pressed", String(Number(btn.textContent) === sizePx));
        }
      } else {
        closePopovers();
      }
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
            syncReadout();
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
    /** Readout override while a viewer fit value owns the scale ("选了啥
     *  显示啥"): numeric zooms render the percentage, fit selections render
     *  the fit's label. Cleared by any numeric zoom (steppers/presets). */
    let fitLabel = null;

    const el = document.createElement("div");
    el.className = "dk-shell-zoom";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", "Zoom");
    const zoomButton = (name, label, iconName, factor) => {
      const button = iconButton(
        `dk-shell-zoom-${name}`,
        label,
        iconName,
        `${label} (Ctrl ${factor > 1 ? "+" : "−"})`
      );
      button.addEventListener("click", () => applyZoom(current * factor), { signal });
      return button;
    };
    const readout = document.createElement("button");
    readout.type = "button";
    readout.className = "dk-shell-readout";
    readout.setAttribute("aria-label", "Zoom");
    readout.setAttribute("aria-expanded", "false");
    // Ahead of the end cluster — see the typography branch above.
    slot.after(el);

    const syncReadout = () => {
      readout.innerHTML = `<span class="dk-shell-readout-label">${
        fitLabel ?? `${Math.round(current * 100)}%`
      }</span>${icon("caret")}`;
    };
    // Selecting a fit mode: label the readout, keep the numeric current
    // fresh underneath (the steppers step from the fit-computed scale, so +
    // after "Fit width" at 141% lands on 169%, not on 120%).
    const applyFit = (value) => {
      fitLabel = FIT_LABELS[value];
      syncReadout();
      closePopovers();
      run(() => engine.setZoom(/** @type {any} */ (value)));
    };
    const renderZoomPopover = (pop) => {
      // Fit rows exist only for adapters that accept viewer fit values
      // (caps.zoomFit — e.g. the pdf.js app bridge); plain engines take
      // numeric multipliers only.
      if (caps.zoomFit === true) {
        const fits = group("");
        for (const [label, value] of [
          ["Auto", "auto"],
          ["Fit page", "page-fit"],
          ["Fit width", "page-width"],
          ["Actual size", 1],
        ]) {
          fits.append(
            item(
              label,
              () => (typeof value === "number" ? applyZoom(value) : applyFit(value)),
              fitLabel === label ? "✓" : ""
            )
          );
        }
        pop.append(fits);
      }
      const presets = group("Zoom");
      const stepper = document.createElement("div");
      stepper.className = "dk-shell-pop-stepper";
      const zoomOutBtn = iconButton("dk-shell-pop-step", "Zoom out", "minus", "Zoom out (Ctrl −)");
      zoomOutBtn.addEventListener(
        "click",
        () => applyZoom(current / ZOOM_STEP, { keepOpen: true }),
        { signal }
      );
      const stepValue = document.createElement("span");
      stepValue.className = "dk-shell-pop-step-val";
      stepValue.textContent = `${Math.round(current * 100)}%`;
      const zoomInBtn = iconButton("dk-shell-pop-step", "Zoom in", "plus", "Zoom in (Ctrl +)");
      zoomInBtn.addEventListener(
        "click",
        () => applyZoom(current * ZOOM_STEP, { keepOpen: true }),
        { signal }
      );
      stepper.append(zoomOutBtn, stepValue, zoomInBtn);
      presets.append(
        stepper,
        presetGrid(
          ZOOM_PRESETS,
          (v) => `${Math.round(v * 100)}%`,
          current,
          (v) => applyZoom(v)
        )
      );
      pop.append(presets);
    };
    readout.addEventListener("click", () => setPopover(readout, renderZoomPopover), { signal });
    el.append(
      zoomButton("out", "Zoom out", "minus", 1 / ZOOM_STEP),
      readout,
      zoomButton("in", "Zoom in", "plus", ZOOM_STEP)
    );
    syncReadout();

    const applyZoom = (multiplier, { keepOpen = false } = {}) => {
      current =
        Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(multiplier) || 1)) * 100) / 100;
      fitLabel = null; // numeric zoom takes the readout back to percentages
      syncReadout();
      if (keepOpen && popoverOwner === readout && !popover.hidden) {
        const pct = `${Math.round(current * 100)}%`;
        const valEl = popover.querySelector(".dk-shell-pop-step-val");
        if (valEl) {
          valEl.textContent = pct;
        }
        for (const btn of popover.querySelectorAll(".dk-shell-presets button")) {
          btn.setAttribute("aria-pressed", String(btn.textContent === pct));
        }
        for (const itemEl of popover.querySelectorAll(".dk-shell-pop-item kbd")) {
          itemEl.textContent = "";
        }
      } else {
        closePopovers();
      }
      update({ scale: current });
      run(() => engine.setZoom(current));
      prefs.save({ zoom: current });
    };

    // Initial paint: pdf engines need their viewer mounted before getZoom is
    // meaningful, so pull it once lazily after the first position lands. A
    // persisted multiplier (per-format memory) wins over the engine value.
    // Returns true when a saved zoom was applied (the caller then skips
    // mirroring the engine's fit state this round).
    let initialZoomDone = false;
    const pullInitialZoom = () => {
      if (initialZoomDone) {
        return false;
      }
      initialZoomDone = true;
      const saved = prefs.get().zoom;
      if (typeof saved === "number" && saved > 0) {
        applyZoom(saved);
        return true;
      }
      if (typeof engine.getZoom !== "function") {
        return false;
      }
      engine.getZoom().then(
        (m) => {
          current = typeof m === "number" && m > 0 ? m : 1;
          syncReadout();
          update({ scale: current });
        },
        () => {} /* cosmetic; keep 1.0 */
      );
      return false;
    };
    zoomControls = {
      applyZoom,
      pullInitialZoom,
      /** External fit-state mirror: when the viewer's current scale value is
       *  a fit mode, label the readout and refresh the numeric current from
       *  the companion multiplier. Returns false for numeric values (the
       *  caller falls back to the numeric mirror). */
      setFitValue: (value, numeric) => {
        const label = FIT_LABELS[value];
        if (label === undefined) {
          return false;
        }
        if (typeof numeric === "number" && numeric > 0) {
          current = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, numeric)) * 100) / 100;
        }
        fitLabel = label;
        syncReadout();
        update({ scale: current });
        return true;
      },
      // External change: sync the display only. Auto-fit recomputations
      // (window/sidebar resizes) must NOT become the remembered preference —
      // prefs hold explicit user steps (applyZoom).
      mirror: (multiplier) => {
        current =
          Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(multiplier) || 1)) * 100) / 100;
        syncReadout();
        update({ scale: current });
      },
      step: (dir) => applyZoom(current * (dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP)),
      reset: () => applyZoom(1),
    };
  }

  // External state mirrors (no command echo, no preference writes — pure
  // display sync): mirrorLocation feeds relocations into the jump box,
  // mirror tracks host-reported state (page/total/scale — the pdf.js app
  // path reports on its own). Re-issuing commands would ping-pong with the
  // source of the change; saving would turn an auto-fit recomputation into
  // the remembered preference.
  const mirrorLocation = (loc) => {
    last = loc;
    if (typeof loc?.totalPages === "number" && loc.totalPages > 0) {
      setTotal(loc.totalPages, true);
    }
    // Section pages arrived (or changed with a relayout): flip the jump
    // input to page mode and mirror the current page while not editing —
    // same feel as the pdf.js toolbar's page box.
    if (!stable && loc.sectionPageCount > 0) {
      setJumpMode("page", loc.sectionPageCount);
      setTotal(loc.sectionPageCount);
      if (document.activeElement !== jump) {
        jump.value = String(loc.sectionPage ?? "");
        syncJumpWidth();
      }
    } else {
      if (!stable && !explicitTotal) {
        setTotal(0);
      }
      if (stable && typeof loc.page === "number" && loc.page > 0) {
        if (document.activeElement !== jump) {
          jump.value = String(loc.page);
          syncJumpWidth();
        }
      }
    }
  };
  const mirror = (state) => {
    if (typeof state.page === "number" && state.page > 0) {
      mirrorLocation({ version: 1, page: state.page });
    }
    if (typeof state.total === "number") {
      setTotal(state.total, true);
    }
    if (typeof state.scale === "number" && state.scale > 0) {
      zoomControls?.mirror(state.scale);
    }
  };

  return {
    jump,
    mirrorLocation,
    mirror,
    mirrorScale: (multiplier) => zoomControls?.mirror(multiplier),
    closePopovers,
    sizeControls: () => typoControls ?? zoomControls,
    zoom: zoomControls,
    typo: typoControls,
  };
}
