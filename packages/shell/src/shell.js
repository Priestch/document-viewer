// createShell — bind full reader chrome to a DocumentEngine. Wraps the host
// (the element the engine mounted into) in a dk-shell root: header + host +
// status footer. All control gating is capabilities-driven (red line 2):
// zero format checks anywhere in this package.

import { mountShellChrome } from "./chrome.js";
import { mountOutline } from "./outline.js";
import { attachKeyNav } from "./keyboard.js";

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
 * @param {string} [options.mark]
 * @param {string} [options.title] Fallback until getMetadata() resolves.
 * @param {number | false} [options.poll=400] Fallback getPosition() interval
 *   for engines that do not emit "relocate"; permanently stops after the
 *   first relocate arrives (compliant engines pay zero steady-state cost).
 * @param {(url: string) => void} [options.onExternalHref] Outline links with
 *   http(s)/mailto schemes; default opens a new tab with noopener.
 * @returns {{
 *   destroy: () => void,
 *   update: (state: ShellState) => void,
 *   setTheme: (t: "system" | "light" | "dark") => void,
 *   element: HTMLElement,
 *   outline: { open: () => void, close: () => void, toggle: () => void } | null,
 *   setZoom: (multiplier: number) => void,
 * }}
 */
export function createShell(engine, options) {
  const { host, signal, theme, mark, title, poll = 400 } = options;

  const ac = new AbortController();
  if (signal) {
    signal.addEventListener("abort", () => ac.abort(), { once: true });
  }

  // Wrap the host: root (header / body / status) takes over host's position.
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

  const chrome = mountShellChrome({
    root,
    headerParent: root,
    footerParent: root,
    mark,
    title,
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
      header: chrome.elements.header,
      onNavigate: (href) => run(() => engine.goToRef(href)),
      onExternalHref: external,
      signal: ac.signal,
    });
  }

  // Engine-bound controls injected into the generic status bar (before the
  // position slot so reading order is controls → position → progress).
  const status = chrome.elements.status;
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
  jump.setAttribute("aria-label", stable ? "Go to page" : "Go to percent");
  jump.min = stable ? "1" : "0";
  jump.max = stable ? "" : "100";
  jump.placeholder = stable ? "page" : "%";
  jump.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" || jump.value === "") {
        return;
      }
      const value = Number(jump.value);
      const loc = stable
        ? { version: 1, page: value }
        : { version: 1, percentage: Math.min(100, Math.max(0, value)) / 100 };
      run(() => engine.goTo(loc));
    },
    { signal: ac.signal }
  );

  const positionSlot = /** @type {HTMLElement} */ (status.querySelector(".dk-shell-position"));
  positionSlot.before(nav, jump);

  // Zoom controls — gated on the capability AND the optional method. The
  // readout reuses the .dk-shell-scale slot (display-only; the shell tracks
  // the multiplier itself, no engine event).
  let zoomControls = null;
  if (caps.zoom === true && typeof engine.setZoom === "function") {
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
      button.addEventListener("click", () => applyZoom(current * factor), { signal: ac.signal });
      return button;
    };
    group.append(
      zoomButton("out", "−", "Zoom out", 1 / ZOOM_STEP),
      zoomButton("in", "+", "Zoom in", ZOOM_STEP)
    );
    positionSlot.before(group);

    const applyZoom = (multiplier) => {
      current =
        Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(multiplier) || 1)) * 100) / 100;
      chrome.update({ scale: current });
      run(() => engine.setZoom(current));
    };

    // Initial paint: pdf engines need their viewer mounted before getZoom
    // is meaningful, so pull it once lazily after the first position lands.
    let initialZoomDone = false;
    const pullInitialZoom = () => {
      if (initialZoomDone || typeof engine.getZoom !== "function") {
        return;
      }
      initialZoomDone = true;
      engine.getZoom().then(
        (m) => {
          current = typeof m === "number" && m > 0 ? m : 1;
          chrome.update({ scale: current });
        },
        () => {} /* cosmetic; keep 1.0 */
      );
    };
    zoomControls = { applyZoom, pullInitialZoom };
  }

  engine.getMetadata().then(
    (meta) => chrome.setTitle(meta.title || title || "Document"),
    () => {} /* metadata is cosmetic; keep the fallback title */
  );

  // Dedupe key of the last rendered location (contract: hosts tolerate
  // duplicate relocations, shells collapse them).
  let lastKey = "";
  const renderLocation = (loc) => {
    zoomControls?.pullInitialZoom();
    const key = `${loc.page ?? ""}|${loc.sectionIndex ?? ""}|${loc.percentage ?? ""}|${
      loc.nativeAddress ?? ""
    }`;
    if (key === lastKey) {
      return;
    }
    lastKey = key;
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
  attachKeyNav({
    root,
    onPrev: () => run(() => engine.prev()),
    onNext: () => run(() => engine.next()),
    onEscape: () => {
      if (outline?.isOpen()) {
        outline.close(); // returns focus to the toggle button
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
  };
}
