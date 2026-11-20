// Overflow (⋯) menu — low-frequency actions grouped View / File / Help, per
// the reader-chrome design (docs/design/reader-chrome.md). Every entry is
// capability- AND method-gated (red line 2): an item renders only when the
// engine declares the capability and exposes the method, or the host passed
// the matching callback; empty groups are omitted entirely. Save never sits
// in the main toolbar — unsaved changes show as green dots on the ⋯ toggle
// and on the Save item itself (setDirty).

/**
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").CapabilityFlags} CapabilityFlags
 */

/**
 * @param {object} options
 * @param {HTMLElement} options.root Shell root — the menu overlays it.
 * @param {HTMLElement} options.toggle The ⋯ toolbar button (aria-expanded owner).
 * @param {CapabilityFlags} options.caps Capabilities snapshot (static per engine).
 * @param {DocumentEngine} options.engine
 * @param {object} [options.host] Host-supplied file actions:
 *   onOpenFile, onSave, onProperties (each optional; an item appears only
 *   when provided — the shell never invents host chrome).
 * @param {{ get: () => "system" | "light" | "dark", set: (theme: "system" | "light" | "dark") => void }} [options.theme]
 *   Theme controller. When provided, the View group gains a Theme row (the
 *   design keeps the toolbar free of a theme switcher — this is its home).
 * @param {(name: "immersive" | "shortcuts") => void} options.onCommand
 *   Shell-level commands the menu triggers but does not own.
 * @param {AbortSignal} options.signal
 * @returns {{ open: () => void, close: () => void, toggle: () => void, isOpen: () => boolean, setDirty: (dirty: boolean) => void }}
 */
export function mountOverflowMenu({
  root,
  toggle,
  caps,
  engine,
  host = {},
  theme,
  onCommand,
  signal,
}) {
  let visible = false;

  const menu = document.createElement("div");
  menu.className = "dk-shell-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;

  /** @type {HTMLButtonElement | null} */
  let saveItem = null;

  const group = (heading) => {
    const el = document.createElement("div");
    el.className = "dk-shell-menu-group";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", heading);
    const h = document.createElement("h3");
    h.className = "dk-shell-menu-heading";
    h.textContent = heading;
    el.append(h);
    return el;
  };

  const item = (label, activate, kbd = "") => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "dk-shell-menu-item";
    el.setAttribute("role", "menuitem");
    const span = document.createElement("span");
    span.textContent = label;
    el.append(span);
    if (kbd) {
      const keys = document.createElement("kbd");
      keys.textContent = kbd;
      el.append(keys);
    }
    el.addEventListener("click", () => activate(el), { signal });
    return el;
  };

  // Segmented row (e.g. page layout) — an option group, not menuitems.
  // `current` marks the pressed option: a static value, or a (possibly
  // async) getter polled whenever the menu opens, so rows reflect state
  // the host restored from persistence rather than a hardcoded default.
  /** @type {{ buttons: HTMLButtonElement[], options: [string, string][], current: unknown }[]} */
  const segments = [];
  const refreshSegments = async () => {
    for (const { buttons, options, current } of segments) {
      let value = typeof current === "function" ? await current() : current;
      if (value === undefined) {
        value = options[0][0];
      }
      buttons.forEach((button, index) => {
        button.setAttribute("aria-pressed", String(options[index][0] === value));
      });
    }
  };
  const segmented = (label, options, apply, current = options[0][0]) => {
    const row = document.createElement("div");
    row.className = "dk-shell-menu-row";
    const name = document.createElement("span");
    name.textContent = label;
    const seg = document.createElement("div");
    seg.className = "dk-shell-seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", label);
    /** @type {HTMLButtonElement[]} */
    const buttons = [];
    for (const [value, text] of options) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener(
        "click",
        () => {
          for (const other of buttons) {
            other.setAttribute("aria-pressed", String(other === button));
          }
          apply(value);
        },
        { signal }
      );
      buttons.push(button);
      seg.append(button);
    }
    segments.push({ buttons, options, current });
    row.append(name, seg);
    return row;
  };

  const safe = (command) => async () => {
    try {
      await command();
    } catch {
      /* failures surface via the engine "error" channel */
    }
  };

  // ---- View group: presentation-shape actions the engine owns ----
  const view = group("View");
  view.append(
    item(
      "Immersive mode",
      () => {
        close();
        onCommand("immersive");
      },
      "F"
    )
  );
  if (caps.spread === true && typeof engine.setSpread === "function") {
    view.append(
      segmented(
        "Page layout",
        [
          ["single", "Single"],
          ["double", "Two pages"],
        ],
        (mode) => safe(() => engine.setSpread(mode))(),
        // Live state when the engine can report it (view parameters can be
        // restored from persistence — a hardcoded default would lie).
        typeof engine.getSpreadMode === "function" ? () => engine.getSpreadMode() : undefined
      )
    );
  }
  if (caps.scrollMode === true && typeof engine.setScrollMode === "function") {
    view.append(
      segmented(
        "Scrolling",
        [
          ["continuous", "Continuous"],
          ["paginated", "Paginated"],
        ],
        (mode) => safe(() => engine.setScrollMode(mode))(),
        typeof engine.getScrollMode === "function" ? () => engine.getScrollMode() : undefined
      )
    );
  }
  if (caps.rotate === true && typeof engine.rotate === "function") {
    view.append(item("Rotate clockwise", () => safe(() => engine.rotate(90))()));
  }
  if (caps.presentation === true && typeof engine.presentation === "function") {
    view.append(item("Presentation mode", () => safe(() => engine.presentation())()));
  }
  if (theme) {
    // Chrome-level (not engine) — gated purely on the host controller.
    view.append(
      segmented(
        "Theme",
        [
          ["system", "System"],
          ["light", "Light"],
          ["dark", "Dark"],
        ],
        (value) => theme.set(/** @type {"system" | "light" | "dark"} */ (value)),
        theme.get
      )
    );
  }

  // ---- File group: host callbacks first, engine methods second ----
  // kbd hints list only keys the shell itself binds; host/OS bindings stay
  // unlabelled rather than promising shortcuts we do not deliver.
  const file = group("File");
  if (typeof host.onOpenFile === "function") {
    file.append(
      item("Open file…", () => {
        close();
        host.onOpenFile();
      })
    );
  }
  if (typeof host.onSave === "function" || typeof engine.save === "function") {
    saveItem = item("Save", () => safe(() => host.onSave?.() ?? engine.save?.())());
    file.append(saveItem);
  }
  if (caps.print === true && typeof engine.print === "function") {
    file.append(item("Print", () => safe(() => engine.print())()));
  }
  if (typeof host.onProperties === "function") {
    file.append(
      item("Document properties", () => {
        close();
        host.onProperties();
      })
    );
  }

  // ---- Help group ----
  const help = group("Help");
  help.append(
    item(
      "Keyboard shortcuts",
      () => {
        close();
        onCommand("shortcuts");
      },
      "?"
    )
  );

  for (const section of [view, file, help]) {
    // Empty groups (beyond the heading) are omitted entirely.
    if (section.children.length > 1) {
      menu.append(section);
    }
  }
  root.append(menu);
  // Initial pressed states (async getters settle after build).
  refreshSegments();

  const setOpen = (on) => {
    visible = on;
    menu.hidden = !on;
    toggle.setAttribute("aria-expanded", String(on));
    if (on) {
      // Poll segment getters every open: the underlying state may have
      // changed elsewhere (persisted view parameters, keyboard, engine).
      refreshSegments();
      /** @type {HTMLElement} */ (menu.querySelector("button"))?.focus();
    } else {
      toggle.focus({ preventScroll: true });
    }
  };
  const open = () => !visible && setOpen(true);
  const close = () => visible && setOpen(false);
  const toggleMenu = () => setOpen(!visible);

  toggle.addEventListener("click", toggleMenu, { signal });
  // Dismiss on outside pointer-down. The toggle itself is excluded: its
  // pointerdown would close here and its click would then re-open — the
  // click handler owns toggling.
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = /** @type {Node} */ (event.target);
      if (visible && !menu.contains(target) && !toggle.contains(/** @type {Node} */ (target))) {
        close();
      }
    },
    { signal }
  );
  // Dismiss when focus leaves the menu (tab past the last item).
  menu.addEventListener(
    "focusout",
    (event) => {
      if (visible && !menu.contains(event.relatedTarget)) {
        close();
      }
    },
    { signal }
  );
  signal.addEventListener("abort", () => menu.remove(), { once: true });

  const setDirty = (on) => {
    toggle.toggleAttribute("data-dirty", on);
    saveItem?.classList.toggle("dk-shell-menu-dirty", on);
  };

  return { open, close, toggle: toggleMenu, isOpen: () => visible, setDirty };
}
