// Shell chrome — the generic header (mark/title/theme) and status bar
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
 * @property {number} [scale] Zoom percent (85 → "85%"). Display-only: zoom
 *   is not in the engine contract, the shell never issues zoom commands.
 * @property {string} [message] Transient/error message; overrides the
 *   position label while set.
 */

const numbers = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, {
  style: "percent",
  maximumFractionDigits: 0,
});

/**
 * Mount generic shell chrome: prepends a header to headerParent, appends a
 * status bar to footerParent, wires theme switching onto root (which gets
 * the dk-shell class + data-dk-theme attribute). For hosts that own their
 * own document lifecycle and only want the chrome (e.g. the pdf.js app
 * template); engine-bound hosts use createShell instead.
 *
 * @param {object} options
 * @param {HTMLElement} options.root Element that carries dk-shell + theme attribute.
 * @param {HTMLElement} options.headerParent Header is prepended here.
 * @param {HTMLElement} options.footerParent Status bar is appended here.
 * @param {string} [options.mark] Header badge glyph ("" hides it, default "D").
 * @param {string} [options.title] Initial title (default "Document").
 * @param {AbortSignal} [options.signal] Aborts theme listeners; may also be
 *   attached later via attachSignal (the app path mounts chrome at template
 *   clone time, before any signal exists).
 * @returns {{
 *   setTitle: (name: string) => void,
 *   update: (state: ShellState) => void,
 *   setTheme: (t: "system" | "light" | "dark") => void,
 *   attachSignal: (signal: AbortSignal) => void,
 *   destroy: () => void,
 *   elements: { root: HTMLElement, header: HTMLElement, status: HTMLElement },
 * }}
 */
export function mountShellChrome(options) {
  const { root, headerParent, footerParent, mark = "D", title = "Document" } = options;

  // Late-signal support: internal controller aborted by attachSignal/destroy.
  const ac = new AbortController();
  if (options.signal) {
    options.signal.addEventListener("abort", () => ac.abort(), { once: true });
  }

  root.classList.add("dk-shell");
  const theme = createThemeController({ root, signal: ac.signal });

  const header = document.createElement("header");
  header.className = "dk-shell-header";
  header.innerHTML = `
    ${mark ? `<span class="dk-shell-mark" aria-hidden="true">${mark}</span>` : ""}
    <span class="dk-shell-title"></span>
    <label class="dk-shell-theme">Theme
      <select aria-label="Shell theme">
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>`;
  const titleEl = /** @type {HTMLElement} */ (header.querySelector(".dk-shell-title"));
  const themeSelect = /** @type {HTMLSelectElement} */ (
    header.querySelector(".dk-shell-theme select")
  );
  theme.bindSelect(themeSelect);
  headerParent.prepend(header);

  const status = document.createElement("footer");
  status.className = "dk-shell-status";
  status.innerHTML = `
    <span class="dk-shell-position" role="status" aria-label="Reading position">— / —</span>
    <progress class="dk-shell-progress" value="0" max="1" aria-label="Reading progress"></progress>
    <span class="dk-shell-scale" aria-label="Zoom level"></span>`;
  const position = /** @type {HTMLElement} */ (status.querySelector(".dk-shell-position"));
  const progress = /** @type {HTMLProgressElement} */ (status.querySelector(".dk-shell-progress"));
  const scaleLabel = /** @type {HTMLElement} */ (status.querySelector(".dk-shell-scale"));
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
    scale: 0,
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
        : state.percentage != null
        ? `${
            state.section != null ? `§${numbers.format(state.section + 1)} · ` : ""
          }${percent.format(state.percentage)}`
        : "— / —");
    progress.value = ratio ?? 0;
    progress.hidden = ratio == null;
    // scale is a multiplier (pdf.js currentScale: 1.25 → "125%").
    scaleLabel.textContent = state.scale > 0 ? percent.format(state.scale) : "";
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
      header.remove();
      status.remove();
    },
    elements: { root, header, status },
  };
}
