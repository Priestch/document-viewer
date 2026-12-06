// Presentation only: the host adapter supplies document state and owns commands.
// Generic chrome (toolbar/status/theme) comes from @document-kits/shell — this
// module layers the pdf.js-template-specific surgery on top. Since phase ④ of
// the reader-chrome design the SHELL toolbar is the chrome: the native pdf.js
// toolbar stays in the DOM (the app binds its elements at init) but never
// renders, and app_shell.js mounts the engine-shaped command bridge.
// Subpath imports keep the shell package index (and the engine-bound
// createShell graph) out of the viewer bundle — the app path composes the
// specific chrome modules it uses.
import { mountShellChrome } from "@document-kits/shell/chrome.js";
import { icon } from "@document-kits/shell/icons.js";

import { mountAppShellKit } from "./app_shell.js";

// Chrome controllers keyed by root element: decorateReaderShell mounts the
// chrome at template-clone time (no container/signal yet), bindReaderShell
// retrieves it when the app binds events and attaches the AbortSignal.
const chromeByRoot = new WeakMap();

// updateShell() with no arguments resets every slot (pagesdestroy).
const RESET = {
  title: "Document",
  page: 0,
  total: 0,
  percentage: null,
  scale: 0,
  message: "",
};

export function decorateReaderShell(fragment) {
  const q = (id) => fragment.querySelector(`[data-dom-id="${id}"]`);
  const root = q("outerContainer");
  root.classList.add("reader-shell");

  // Generic toolbar + status bar (mountShellChrome also adds .dk-shell and
  // wires the theme controller; signal arrives later via attachSignal).
  // No toolbar theme select — the design keeps the toolbar free of it; the
  // ⋯ menu's Theme row (mounted with the kit in app_shell.js) is its home.
  const mainContainer = q("mainContainer");
  const chrome = mountShellChrome({
    root,
    toolbarParent: mainContainer,
    footerParent: mainContainer,
    // Status-bar shortcuts entry (the dialog is wired by mountAppShellKit).
    shortcuts: true,
    theme: false,
  });
  chromeByRoot.set(root, chrome);

  // The native toolbar (and the secondary ⋮ menu doorhanger inside it) never
  // renders: hidden here via the root class, not [hidden], because the
  // vendored theme styles these containers at id specificity. Their controls
  // moved to the shell chrome (app_shell.js bridges commands via eventBus);
  // keyboard-only native entries (Ctrl+F find, Ctrl+P print) keep working.
  root.classList.add("reader-shell-native-hidden");

  // Reorganize the native findbar into the single-row reader-chrome search bar:
  // move the 4 checkbox toggles under an Options icon popover (backed by pdf.js
  // l10n keys) and append a right-aligned Close icon button.
  const findbar = q("findbar");
  const optionsOne = q("findbarOptionsOneContainer");
  const optionsTwo = q("findbarOptionsTwoContainer");
  if (findbar && optionsOne && optionsTwo) {
    const optsWrap = document.createElement("div");
    optsWrap.className = "dk-find-opts-wrap";

    const optsButton = document.createElement("button");
    optsButton.type = "button";
    optsButton.className = "dk-find-icon-btn dk-find-opts-btn";
    optsButton.setAttribute("aria-expanded", "false");
    optsButton.setAttribute("aria-haspopup", "true");
    optsButton.setAttribute("data-l10n-id", "pdfjs-tools-button");
    optsButton.innerHTML = `${icon(
      "sliders"
    )}<span data-l10n-id="pdfjs-tools-button-label"></span>`;

    const optsPop = document.createElement("div");
    optsPop.className = "dk-find-opts-pop";
    optsPop.hidden = true;
    optsPop.append(optionsOne, optionsTwo);

    optsWrap.append(optsButton, optsPop);
    findbar.append(optsWrap);

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "dk-find-icon-btn dk-find-close";
    closeButton.setAttribute("data-l10n-id", "pdfjs-editor-undo-bar-close-button");
    closeButton.innerHTML = `${icon(
      "close"
    )}<span data-l10n-id="pdfjs-editor-undo-bar-close-button-label"></span>`;
    findbar.append(closeButton);
  }

  return fragment;
}

export function bindReaderShell(container, { signal, app } = {}) {
  const root = container.querySelector(".reader-shell");
  const chrome = root && chromeByRoot.get(root);
  if (!chrome) {
    return () => {};
  }
  chrome.attachSignal(signal);

  // The app instance arrives with bindEvents — mount the command-driven kit
  // (controls, ⋯ menu, annotation rail, shortcuts, immersive, keys).
  let kit = null;
  if (app) {
    kit = mountAppShellKit({ app, root, chrome, signal });
    // The host may drive theme through the app handle (mirrors the engine
    // path, where setTheme rides the engine's chrome).
    if (typeof kit.setTheme === "function") {
      app.setTheme = kit.setTheme;
      signal?.addEventListener(
        "abort",
        () => {
          if (app.setTheme === kit.setTheme) {
            delete app.setTheme;
          }
        },
        { once: true }
      );
    }
  }

  return (state) => {
    chrome.update(state ?? RESET);
    kit?.mirror(state ?? {});
  };
}
