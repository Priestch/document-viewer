// Theme controller — owns the data-dk-theme attribute on one shell root.
// "system" removes the attribute so the CSS prefers-color-scheme block
// applies; "light"/"dark" pin it. Chrome-only by construction: the attribute
// lives on the shell root, engine content never sees it.

/**
 * @typedef {"system" | "light" | "dark"} ThemeName
 */

/**
 * @param {object} options
 * @param {HTMLElement} options.root Element carrying the data-dk-theme attribute.
 * @param {AbortSignal} [options.signal] Aborts listeners bound by bindSelect.
 * @returns {{
 *   setTheme: (t: ThemeName) => void,
 *   getTheme: () => ThemeName,
 *   bindSelect: (select: HTMLSelectElement) => void,
 * }}
 */
export function createThemeController({ root, signal }) {
  /** @type {ThemeName} */
  let theme = "system";

  const setTheme = (t) => {
    theme = t;
    // "system" = no attribute: the prefers-color-scheme block governs.
    if (t === "system") {
      delete root.dataset.dkTheme;
    } else {
      root.dataset.dkTheme = t;
    }
  };

  const bindSelect = (select) => {
    select.value = theme;
    select.addEventListener(
      "change",
      () => {
        setTheme(/** @type {ThemeName} */ (select.value));
      },
      { signal }
    );
  };

  return {
    setTheme,
    getTheme: () => theme,
    bindSelect,
  };
}
