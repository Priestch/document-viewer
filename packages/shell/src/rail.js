// Annotation rail — the floating tool card from the reader-chrome design
// (docs/design/reader-chrome.md), mounted for engines that declare
// annotationEditing + an annotationTools list. The card starts collapsed at
// the right edge (a single maximize-2 toggle), and expands — vertically
// centered, staggered fade-in — into the tool column: the declared tools,
// then undo/redo when the engine has history. Selecting a tool opens its
// property panel (color / thickness / opacity / size) beside the card.
// Tool set and properties are pure data from the engine (red line 2); the
// tool ids below are the shared UI vocabulary, not a format check.

/**
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 */

const ICONS = {
  expand: '<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>',
  collapse:
    '<path d="M14 3v5h5"/><path d="m19 4-6 6"/><path d="M10 21v-5H5"/><path d="m5 20 6-6"/>',
  highlight: '<path d="M5 20h14M8.5 15.5l7-9.5 3 2.4-6.6 9.4z"/>',
  freetext: '<path d="M6 6h12M12 6v13"/>',
  ink: '<path d="M4 16c3-7 5-7 7-2.5s4 4.5 9-4"/>',
  stamp:
    '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17l5-4 4 3 2-2 3 3"/>',
  signature: '<path d="M4 16c2 0 3-8 5-8s0 8 2 8 2-4 4-4 1 4 5 4M4 19.5h16"/>',
  comment: '<path d="M5 5h14v10h-9l-4 4v-4H5z"/>',
  undo: '<path d="M9 7L5 11l4 4"/><path d="M5 11h9a5 5 0 0 1 0 10h-2"/>',
  redo: '<path d="M15 7l4 4-4 4"/><path d="M19 11h-9a5 5 0 0 0 0 10h2"/>',
};

const svg = (name) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

/** Tool vocabulary: icon, label, and which property fields apply. */
const TOOL_META =
  /** @type {Record<string, {label: string, props: string[], action?: string}>} */ ({
    highlight: { label: "Highlight", props: ["color", "thickness"] },
    freetext: { label: "Text", props: ["color", "size"] },
    ink: { label: "Draw", props: ["color", "thickness", "opacity"] },
    stamp: { label: "Image", props: [], action: "Add image" },
    signature: { label: "Signature", props: [] },
    comment: { label: "Comment", props: [] },
  });

const SWATCHES = ["#f2c94c", "#7bd389", "#6fb6ff", "#ff8fa3"];
const FIELD_LABELS = { color: "Color", thickness: "Thickness", opacity: "Opacity", size: "Size" };
const FIELD_RANGES = {
  thickness: { min: 1, max: 12, step: 0.5, value: 3 },
  opacity: { min: 0.2, max: 1, step: 0.05, value: 1 },
  size: { min: 6, max: 36, step: 1, value: 12 },
};

/**
 * @param {object} options
 * @param {HTMLElement} options.body Shell body — the card overlays engine content.
 * @param {string[]} options.tools Tool ids from capabilities.annotationTools.
 * @param {DocumentEngine} options.engine
 * @param {{ get: () => Record<string, unknown>, save: (patch: Record<string, unknown>) => void }} options.prefs
 *   Format prefs (railOpen persists per format).
 * @param {AbortSignal} options.signal
 * @returns {{
 *   toggle: () => void,
 *   open: () => void,
 *   close: () => void,
 *   isOpen: () => boolean,
 *   activeTool: () => string | null,
 *   deactivate: () => void,
 *   setStates: (states: { canUndo?: boolean, canRedo?: boolean }) => void,
 * }}
 */
export function mountAnnotationRail({ body, tools, engine, prefs, signal }) {
  const known = tools.filter((tool) => TOOL_META[tool]);
  const hasHistory = typeof engine.undoAnnotation === "function";

  let open = prefs.get().railOpen === true;
  /** @type {string | null} */
  let activeTool = null;
  // One shared property state across tools (the design's "共享一个颜色状态"):
  // switching tools keeps the chosen color, matching reader expectations.
  const props = {
    color: SWATCHES[0],
    ...Object.fromEntries(Object.entries(FIELD_RANGES).map(([k, r]) => [k, r.value])),
  };
  const states = { canUndo: false, canRedo: false };

  const wrapper = document.createElement("div");
  wrapper.className = "dk-shell-rail" + (open ? " open" : "");
  wrapper.innerHTML = `<div class="dk-shell-rail-card" role="toolbar" aria-label="Annotation tools"></div>
<div class="dk-shell-rail-props" role="group" aria-label="Tool properties" hidden></div>`;
  const card = /** @type {HTMLElement} */ (wrapper.querySelector(".dk-shell-rail-card"));
  const propsPanel = /** @type {HTMLElement} */ (wrapper.querySelector(".dk-shell-rail-props"));

  const button = (className, label, iconName) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = className;
    el.title = label;
    el.setAttribute("aria-label", label);
    el.innerHTML = svg(iconName);
    return el;
  };

  // Toggle — one card, the glyph crossfades maximize-2 (expand) ↔
  // minimize-2 (collapse); the button never moves.
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "dk-shell-rail-toggle";
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", "Annotation tools");
  toggle.innerHTML = svg("expand") + svg("collapse");
  card.append(toggle);

  /** @type {HTMLButtonElement | null} */
  let undoButton = null;
  /** @type {HTMLButtonElement | null} */
  let redoButton = null;

  const toolsColumn = document.createElement("div");
  toolsColumn.className = "dk-shell-rail-tools";
  /** @type {HTMLButtonElement[]} */
  const toolButtons = [];
  known.forEach((tool, index) => {
    const el = button(`dk-shell-rail-item dk-shell-rail-tool`, TOOL_META[tool].label, tool);
    el.style.setProperty("--i", String(index));
    el.setAttribute("aria-pressed", "false");
    el.addEventListener("click", () => setTool(activeTool === tool ? null : tool), { signal });
    toolButtons.push(el);
    toolsColumn.append(el);
  });
  if (hasHistory) {
    const divider = document.createElement("hr");
    divider.className = "dk-shell-rail-item";
    divider.style.setProperty("--i", String(known.length));
    toolsColumn.append(divider);
    const undo = button("dk-shell-rail-item", "Undo", "undo");
    undo.disabled = true;
    undo.addEventListener("click", () => engine.undoAnnotation?.(), { signal });
    const redo = button("dk-shell-rail-item", "Redo", "redo");
    redo.disabled = true;
    redo.addEventListener("click", () => engine.redoAnnotation?.(), { signal });
    undo.style.setProperty("--i", String(known.length + 1));
    redo.style.setProperty("--i", String(known.length + 2));
    toolsColumn.append(undo, redo);
    undoButton = undo;
    redoButton = redo;
  }
  card.append(toolsColumn);
  body.append(wrapper);
  // Expanded height = toggle row + natural tools height (+ padding/border);
  // measured once so the height transition has a concrete target.
  card.style.setProperty("--h", `${46 + toolsColumn.scrollHeight + 8}px`);

  const setOpen = (on) => {
    if (on === open) {
      return;
    }
    open = on;
    wrapper.classList.toggle("open", on);
    toggle.setAttribute("aria-expanded", String(on));
    prefs.save({ railOpen: on });
    if (!on) {
      setTool(null);
    }
  };

  const applyProps = (patch) => {
    Object.assign(props, patch);
    engine.setAnnotationProps?.(patch);
  };

  const renderProps = () => {
    const meta = activeTool ? TOOL_META[activeTool] : null;
    if (
      !activeTool ||
      !meta ||
      (meta.props.length === 0 && !meta.action) ||
      typeof engine.setAnnotationProps !== "function"
    ) {
      propsPanel.hidden = true;
      return;
    }
    let html = `<h3>${meta.label}</h3>`;
    if (meta.action) {
      html += `<button type="button" class="dk-shell-rail-action" data-action="create">${meta.action}</button>`;
    }
    for (const field of meta.props) {
      if (field === "color") {
        html += `<div class="dk-shell-rail-lbl">${
          FIELD_LABELS.color
        }</div><div class="dk-shell-swatch">${SWATCHES.map(
          (c) =>
            `<button type="button" data-field="color" data-value="${c}" aria-label="Color ${c}" aria-pressed="${
              props.color === c
            }" style="background:${c}"></button>`
        ).join("")}</div>`;
      } else {
        const r = FIELD_RANGES[field];
        html += `<div class="dk-shell-rail-lbl">${FIELD_LABELS[field]}</div><input type="range" data-field="${field}" min="${r.min}" max="${r.max}" step="${r.step}" value="${props[field]}" aria-label="${FIELD_LABELS[field]}">`;
      }
    }
    propsPanel.innerHTML = html;
    propsPanel.hidden = false;
    // Anchor beside the active tool button: toggle row + column padding + slot.
    const index = known.indexOf(activeTool);
    propsPanel.style.setProperty("--top", `${46 + 4 + 2 + index * 38}px`);
  };

  const setTool = (tool) => {
    if (tool === null && activeTool === null) {
      return;
    }
    activeTool = tool;
    for (const [i, el] of toolButtons.entries()) {
      el.setAttribute("aria-pressed", String(known[i] === tool));
    }
    renderProps();
    engine.setAnnotationTool?.(tool).catch(() => {});
    // Sync the engine with the panel's current values for the new tool.
    if (tool && typeof engine.setAnnotationProps === "function") {
      const patch = Object.fromEntries(TOOL_META[tool].props.map((f) => [f, props[f]]));
      engine.setAnnotationProps(patch);
    }
  };

  toggle.addEventListener("click", () => setOpen(!open), { signal });
  propsPanel.addEventListener("click", (event) => {
    const actionEl = /** @type {HTMLElement} */ (event.target.closest("[data-action]"));
    if (actionEl?.dataset.action === "create") {
      engine.setAnnotationProps?.({ create: true });
      return;
    }
    const el = /** @type {HTMLElement} */ (event.target.closest("[data-field]"));
    if (el?.dataset.field === "color") {
      applyProps({ color: el.dataset.value });
      renderProps();
    }
  });
  propsPanel.addEventListener("input", (event) => {
    const el = /** @type {HTMLInputElement} */ (event.target.closest("[data-field]"));
    if (el?.dataset.field && el.dataset.field !== "color") {
      applyProps({ [el.dataset.field]: Number(el.value) });
    }
  });
  signal.addEventListener("abort", () => wrapper.remove(), { once: true });

  return {
    toggle: () => setOpen(!open),
    open: () => setOpen(true),
    close: () => setOpen(false),
    isOpen: () => open,
    activeTool: () => activeTool,
    deactivate: () => setTool(null),
    setStates: (next) => {
      Object.assign(states, next);
      if (hasHistory) {
        undoButton.disabled = !states.canUndo;
        redoButton.disabled = !states.canRedo;
      }
    },
  };
}
