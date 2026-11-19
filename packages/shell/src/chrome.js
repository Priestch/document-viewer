// Shell chrome — the generic toolbar (controls slot + theme) and status bar
// (position/progress/scale/message). Pure DOM: no engine, no format
// knowledge. This is the seam the pdf.js app path composes (its template
// surgery stays local to @document-kits/viewer), and the foundation
// createShell (shell.js) builds the engine-bound controller on.

import { createThemeController } from "./theme.js";

/**
 * Render-only status payload; all fields optional and merged into the
 * previous state (callers can update {page} then {scale} separately).
 *
 * @typedef {Object} ShellState
 * @property {string} [title]
 * @property {number} [page] Current 1-based page (stable pagination).
 * @property {number} [total] Total pages — host-supplied (not in the engine
 *   contract); omit for reflowing formats.
 * @property {number} [percentage] 0–1, drives the progress bar.
 * @property {number} [section] 0-based section index (reflowing engines);
 *   shown as "§N+1 ·" ahead of the percentage.
 * @property {number} [sectionPage] 1-based page within the current section
 *   (reflowing engines, post-layout). With sectionPageCount the position
 *   label reads "§N · p / P" instead of the percentage.
 * @property {number} [sectionPageCount] Content pages in the current
 *   section under the current layout.
 * @property {number} [scale] Zoom percent (85 → "85%"). Display-only: zoom
 *   is not in the engine contract, the shell never issues zoom commands.
 * @property {number} [fontSize] Font size in px (16 → "16px") for
 *   typography-capable engines; shown only when scale is unset.
 * @property {string} [message] Transient/error message; overrides the
 *   position label while set.
 */

const numbers = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, {
  style: "percent",
  maximumFractionDigits: 0,
});

/**
 * Mount generic shell chrome: prepends a toolbar to toolbarParent, appends a
 * status bar to footerParent, wires theme switching onto root (which gets
 * the dk-shell class + data-dk-theme attribute). For hosts that own their
 * own document lifecycle and only want the chrome (e.g. the pdf.js app
 * template); engine-bound hosts use createShell instead.
 *
 * @param {object} options
 * @param {HTMLElement} options.root Element that carries dk-shell + theme attribute.
 * @param {HTMLElement} options.toolbarParent Toolbar is prepended here.
 * @param {HTMLElement} options.footerParent Status bar is appended here.
 * @param {string} [options.title] Initial title (default "Document"); rendered
 *   as screen-reader-only text (no visible title row — matches the pdf.js
 *   app path, where the title lives in the host page).
 * @param {boolean} [options.theme=true] Mount the theme select in the
 *   toolbar's end cluster. False omits the select (the setTheme API keeps
 *   working — the controller is independent of the DOM).
 * @param {boolean} [options.shortcuts=false] Mount the "Shortcuts" entry in
 *   the status bar (the engine-bound shell wires it to the shortcuts dialog).
 * @param {AbortSignal} [options.signal] Aborts theme listeners; may also be
 *   attached later via attachSignal (the app path mounts chrome at template
 *   clone time, before any signal exists).
 * @returns {{
 *   setTitle: (name: string) => void,
 *   update: (state: ShellState) => void,
 *   setTheme: (t: "system" | "light" | "dark") => void,
 *   attachSignal: (signal: AbortSignal) => void,
 *   destroy: () => void,
 *   elements: { root: HTMLElement, toolbar: HTMLElement, toolbarEnd: HTMLElement, status: HTMLElement, keysButton: HTMLButtonElement | null },
 * }}
 */
export function mountShellChrome(options) {
  const {
    root,
    toolbarParent,
    footerParent,
    title = "Document",
    theme: withTheme = true,
    shortcuts: withShortcuts = false,
  } = options;

  // Late-signal support: internal controller aborted by attachSignal/destroy.
  const ac = new AbortController();
  if (options.signal) {
    options.signal.addEventListener("abort", () => ac.abort(), { once: true });
  }

  root.classList.add("dk-shell");
  const theme = createThemeController({ root, signal: ac.signal });

  const toolbar = document.createElement("div");
  toolbar.className = "dk-shell-toolbar";
  // The end cluster always exists (empty until the host mounts something):
  // the engine-bound shell parks the overflow (⋯) menu toggle there.
  toolbar.innerHTML = `
    <div class="dk-shell-toolbar-start"></div>
    <span class="dk-shell-title"></span>
    <div class="dk-shell-toolbar-end">${
      withTheme
        ? `<label class="dk-shell-theme"><span class="dk-shell-theme-label">Theme</span>
      <select aria-label="Shell theme">
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select></label>`
        : ""
    }</div>`;
  const titleEl = /** @type {HTMLElement} */ (toolbar.querySelector(".dk-shell-title"));
  const toolbarEnd = /** @type {HTMLElement} */ (toolbar.querySelector(".dk-shell-toolbar-end"));
  if (withTheme) {
    const themeSelect = /** @type {HTMLSelectElement} */ (
      toolbar.querySelector(".dk-shell-theme select")
    );
    theme.bindSelect(themeSelect);
  }
  toolbarParent.prepend(toolbar);

  const status = document.createElement("footer");
  status.className = "dk-shell-status";
  status.innerHTML = `
    <span class="dk-shell-position" role="status" aria-label="Reading position">— / —</span>
    <progress class="dk-shell-progress" value="0" max="1" aria-label="Reading progress"></progress>
    <span class="dk-shell-scale" aria-label="Reading size"></span>${
      withShortcuts
        ? `<button type="button" class="dk-shell-keys-btn" aria-label="Keyboard shortcuts"><kbd aria-hidden="true">?</kbd><span>Shortcuts</span></button>`
        : ""
    }`;
  const position = /** @type {HTMLElement} */ (status.querySelector(".dk-shell-position"));
  const progress = /** @type {HTMLProgressElement} */ (status.querySelector(".dk-shell-progress"));
  const scaleLabel = /** @type {HTMLElement} */ (status.querySelector(".dk-shell-scale"));
  const keysButton = /** @type {HTMLButtonElement | null} */ (
    status.querySelector(".dk-shell-keys-btn")
  );
  footerParent.append(status);

  /**
   * percentage: null = unknown (progress hidden, label falls through);
   *   reflowing engines report 0–1 (0 is a real position and renders "0%").
   * @type {Omit<Required<ShellState>, "percentage"> & {percentage: number | null}}
   */
  let state = {
    title,
    page: 0,
    total: 0,
    percentage: null,
    section: null,
    sectionPage: 0,
    sectionPageCount: 0,
    scale: 0,
    fontSize: 0,
    message: "",
  };

  const render = () => {
    titleEl.textContent = state.title;
    titleEl.title = state.title;
    // Progress source of truth: explicit percentage (engine path), else the
    // page/total ratio (the pdf.js app path feeds page+total, no percentage).
    const ratio =
      state.percentage != null
        ? state.percentage
        : state.page > 0 && state.total > 0
        ? state.page / state.total
        : null;
    position.textContent =
      state.message ||
      (state.page > 0
        ? state.total > 0
          ? `${numbers.format(state.page)} / ${numbers.format(state.total)}`
          : `page ${numbers.format(state.page)}`
        : state.sectionPage > 0 && state.sectionPageCount > 0
        ? `${
            state.section != null ? `§${numbers.format(state.section + 1)} · ` : ""
          }${numbers.format(state.sectionPage)} / ${numbers.format(state.sectionPageCount)}`
        : state.percentage != null
        ? `${
            state.section != null ? `§${numbers.format(state.section + 1)} · ` : ""
          }${percent.format(state.percentage)}`
        : "— / —");
    progress.value = ratio ?? 0;
    progress.hidden = ratio == null;
    // scale is a multiplier (pdf.js currentScale: 1.25 → "125%"); typography
    // engines report their font size instead (16 → "16px").
    scaleLabel.textContent =
      state.scale > 0
        ? percent.format(state.scale)
        : state.fontSize > 0
        ? `${state.fontSize}px`
        : "";
  };

  const update = (patch = /** @type {ShellState} */ ({})) => {
    state = { ...state, ...patch };
    render();
  };

  const setTitle = (name) => {
    state.title = name;
    render();
  };

  render();

  return {
    setTitle,
    update,
    setTheme: theme.setTheme,
    attachSignal: (signal) => {
      signal.addEventListener("abort", () => ac.abort(), { once: true });
    },
    destroy: () => {
      ac.abort();
      toolbar.remove();
      status.remove();
    },
    elements: { root, toolbar, toolbarEnd, status, keysButton },
  };
}
