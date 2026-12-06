// Outline panel — the document-outline sidebar. Pure presentation: the
// tree comes from engine.getOutline(), navigation goes out through the
// caller's onNavigate (the shell's run()-wrapped goToRef), external links
// through onExternalHref. The panel OVERLAYS the body (never in-flow: an
// in-flow column would resize the host and re-trigger paginators'
// ResizeObserver relayout mid-read).

/**
 * @typedef {import("@document-kits/engine-core").DocumentEngine} DocumentEngine
 * @typedef {import("@document-kits/engine-core").OutlineItem} OutlineItem
 */

import { icon } from "./icons.js";

// Narrow scheme allowlist — deliberately does NOT match engine-native
// schemes like MOBI's filepos:/kindle: or plain zip paths.
const EXTERNAL_HREF = /^(?:https?:|mailto:)/i;

let nextPanelId = 0;

/**
 * @param {object} options
 * @param {DocumentEngine} options.engine
 * @param {HTMLElement} options.body The .dk-shell-body element (panel overlays it).
 * @param {HTMLElement} options.toolbar Chrome toolbar (toggle button mounts in its start slot).
 * @param {(href: string) => void} options.onNavigate Called with engine-native hrefs.
 * @param {(url: string) => void} options.onExternalHref Called with http(s)/mailto URLs.
 * @param {AbortSignal} options.signal
 * @returns {{
 *   open: () => void,
 *   close: () => void,
 *   toggle: () => void,
 *   isOpen: () => boolean,
 *   destroy: () => void,
 *   button: HTMLButtonElement,
 * }}
 */
export function mountOutline({ engine, body, toolbar, onNavigate, onExternalHref, signal }) {
  const panelId = `dk-shell-outline-${++nextPanelId}`;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "dk-shell-outline-toggle";
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", panelId);
  button.setAttribute("aria-label", "Outline");
  button.title = "Outline (t)";
  button.innerHTML = icon("side");
  button.addEventListener(
    "click",
    () => {
      toggle();
    },
    { signal }
  );

  const panel = document.createElement("nav");
  panel.className = "dk-shell-outline";
  panel.id = panelId;
  panel.setAttribute("aria-label", "Document outline");
  panel.hidden = true;
  body.append(panel);

  // Reading order: outline toggle first in the toolbar's start slot (ahead
  // of the navigation/zoom controls createShell appends there), closed off
  // by a zone divider — the mockup's leading panel-icon slot.
  const start = toolbar.querySelector(".dk-shell-toolbar-start");
  start?.append(
    button,
    Object.assign(document.createElement("span"), { className: "dk-shell-sep" })
  );

  /** @type {OutlineItem[] | null} outline cache (fetched on first open) */
  let outline = null;

  const renderItems = (items, parent) => {
    const ul = document.createElement("ul");
    for (const item of items ?? []) {
      const li = document.createElement("li");
      if (item.href != null) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "dk-shell-outline-item";
        btn.textContent = item.label;
        btn.title = item.label;
        btn.addEventListener(
          "click",
          () => {
            if (EXTERNAL_HREF.test(item.href) || item.href.startsWith("//")) {
              onExternalHref(item.href);
            } else {
              onNavigate(item.href);
            }
            close();
          },
          { signal }
        );
        li.append(btn);
      } else {
        // group header (e.g. a titled part with no address of its own)
        const span = document.createElement("span");
        span.className = "dk-shell-outline-heading";
        span.textContent = item.label;
        li.append(span);
      }
      if (item.subitems?.length) {
        renderItems(item.subitems, li);
      }
      ul.append(li);
    }
    parent.append(ul);
  };

  const open = async () => {
    button.setAttribute("aria-expanded", "true");
    panel.hidden = false;
    if (!outline) {
      outline = await engine.getOutline();
      if (outline?.length) {
        renderItems(outline, panel);
      } else {
        const empty = document.createElement("p");
        empty.className = "dk-shell-outline-empty";
        empty.textContent = "No outline";
        panel.append(empty);
      }
    }
    panel.querySelector("button")?.focus();
  };

  const close = () => {
    button.setAttribute("aria-expanded", "false");
    panel.hidden = true;
    // focus-return contract (Escape uses it too)
    button.focus();
  };

  const toggle = () => {
    if (panel.hidden) {
      open();
    } else {
      close();
    }
  };

  return {
    open,
    close,
    toggle,
    isOpen: () => !panel.hidden,
    destroy: () => {
      button.remove();
      panel.remove();
    },
    button,
  };
}
