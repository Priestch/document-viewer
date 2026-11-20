// Keyboard-shortcuts panel — the "?" dialog from the reader-chrome design.
// Entries are capability-filtered and list ONLY keys the shell actually
// binds (keyboard.js + shell.js onKey); presentation-only hints stay out so
// the panel never promises a shortcut that does nothing.

/**
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 */

/**
 * @param {object} options
 * @param {HTMLElement} options.root Shell root — dialog and scrim overlay it.
 * @param {CapabilityFlags} options.caps Capabilities snapshot.
 * @param {{ annotationRail?: boolean }} [options.features] Feature flags
 *   beyond caps (the rail also needs method presence, not just the flag).
 * @param {HTMLButtonElement | null} [options.button] Status-bar entry point
 *   (mounted by chrome.js with `shortcuts: true`); wired here when present.
 * @param {AbortSignal} options.signal
 * @returns {{ open: () => void, close: () => void, toggle: () => void, isOpen: () => boolean }}
 */
export function mountShortcuts({ root, caps, features = {}, button, signal }) {
  let visible = false;
  /** @type {HTMLElement | null} */
  let restoreFocus = null;

  const scrim = document.createElement("div");
  scrim.className = "dk-shell-scrim";
  scrim.hidden = true;

  const dialog = document.createElement("div");
  dialog.className = "dk-shell-keys";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "dk-shell-keys-title");
  dialog.hidden = true;

  const row = (label, keys) => {
    const el = document.createElement("div");
    el.className = "dk-shell-keys-row";
    const name = document.createElement("span");
    name.textContent = label;
    const combo = document.createElement("span");
    combo.className = "dk-shell-keys-combo";
    for (const key of keys) {
      const kbd = document.createElement("kbd");
      kbd.textContent = key;
      combo.append(kbd);
    }
    el.append(name, combo);
    return el;
  };

  const section = (heading, rows) => {
    const el = document.createElement("section");
    const h = document.createElement("h3");
    h.textContent = heading;
    el.append(h, ...rows);
    return el;
  };

  const navigation = [
    row("Previous / next page", ["←", "→"]),
    row("Page up / down", ["PageUp", "PageDown"]),
  ];
  if (caps.outline === true) {
    navigation.push(row("Toggle outline", ["T"]));
  }
  navigation.push(row("Focus the page box", ["G"]));

  const sizeLabel = caps.textStyle === true ? "Larger / smaller text" : "Zoom in / out";
  const display = [
    row(sizeLabel, ["Ctrl", "+", "−"]),
    row("Reset size", ["Ctrl", "0"]),
    row("Immersive mode", ["F"]),
  ];

  const general = [];
  if (features.annotationRail) {
    general.push(row("Annotation tools", ["A"]));
  }
  general.push(row("This panel", ["?"]), row("Close panels / exit immersive", ["Esc"]));

  dialog.innerHTML = `
    <div class="dk-shell-keys-head">
      <h2 id="dk-shell-keys-title">Keyboard shortcuts</h2>
      <button type="button" class="dk-shell-keys-close" aria-label="Close">✕</button>
    </div>
    <div class="dk-shell-keys-grid"></div>
    <p class="dk-shell-keys-foot">Entries follow this document's capabilities.</p>`;
  const grid = /** @type {HTMLElement} */ (dialog.querySelector(".dk-shell-keys-grid"));
  grid.append(
    section("Navigation", navigation),
    section("Display", display),
    section("General", general)
  );
  root.append(scrim, dialog);

  const setOpen = (on) => {
    if (on === visible) {
      return;
    }
    visible = on;
    dialog.hidden = !on;
    scrim.hidden = !on;
    if (on) {
      restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      /** @type {HTMLElement} */ (dialog.querySelector(".dk-shell-keys-close")).focus();
    } else {
      restoreFocus?.focus({ preventScroll: true });
      restoreFocus = null;
    }
  };

  button?.addEventListener("click", () => setOpen(!visible), { signal });
  scrim.addEventListener("click", () => setOpen(false), { signal });
  dialog.querySelector(".dk-shell-keys-close")?.addEventListener("click", () => setOpen(false), {
    signal,
  });
  signal.addEventListener(
    "abort",
    () => {
      scrim.remove();
      dialog.remove();
    },
    { once: true }
  );

  return {
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!visible),
    isOpen: () => visible,
  };
}
