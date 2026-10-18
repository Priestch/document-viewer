// Presentation only: the host adapter supplies document state and owns commands.
// Generic chrome (header/status/theme) comes from @document-kits/shell — this
// module layers the pdf.js-template-specific surgery on top: toolbar
// regrouping, the responsive Tools toggle, and the geometry overrides that
// live in reader_shell.css.
import { mountShellChrome } from "@document-kits/shell";

// Chrome controllers keyed by root element: decorateReaderShell mounts the
// chrome at template-clone time (no container/signal yet), bindReaderShell
// retrieves it when the app binds events and attaches the AbortSignal.
const chromeByRoot = new WeakMap();

// Unique across every viewer instance sharing the document (aria-controls).
let nextShellId = 0;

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
  // wires the theme select; signal arrives later via attachSignal).
  const mainContainer = q("mainContainer");
  const chrome = mountShellChrome({
    root,
    toolbarParent: mainContainer,
    footerParent: mainContainer,
  });
  chromeByRoot.set(root, chrome);

  // The pdf.js app path keeps a single toolbar row: fold the theme select
  // into the right toolbar group and drop the generic shell toolbar (the
  // pdf.js toolbar is the chrome here; the title lives in the host page).
  // dropdownToolbarButton dresses the select in the pdf.js dropdown skin —
  // the same classes the zoom select wears (theme.css styles the pair).
  const themeLabel = chrome.elements.toolbar.querySelector(".dk-shell-theme");
  themeLabel.classList.add("reader-shell-theme", "dropdownToolbarButton");
  q("editorModeSeparator").after(themeLabel);
  chrome.elements.toolbar.remove();

  const group = (name, nodes) => {
    const el = document.createElement("div");
    el.className = `reader-shell-group reader-shell-${name}`;
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", name === "navigation" ? "Page navigation" : "Find and outline");
    nodes[0].before(el);
    el.append(...nodes);
  };
  const left = q("toolbarViewerLeft");
  const children = [...left.children];
  const navigationStart = children.findIndex((el) => el.contains(q("previous")));
  const browse = children.slice(0, navigationStart);
  group("browse", browse);
  group("navigation", children.slice(navigationStart));
  q("toolbarViewerMiddle").setAttribute("role", "group");
  q("toolbarViewerMiddle").setAttribute("aria-label", "Zoom");

  // Upstream PdfJsKit keeps search at the right end of the toolbar: move the
  // find button out of the browse group into the right group (before the
  // editor tools), matching the reference layout on the compare page.
  const findButton = browse.find((el) => el.contains(q("viewFindButton")));
  if (findButton) {
    q("editorModeButtons").before(findButton);
  }

  const toolsToggle = document.createElement("button");
  toolsToggle.type = "button";
  toolsToggle.className = "reader-shell-tools-toggle";
  toolsToggle.textContent = "Tools";
  toolsToggle.setAttribute("aria-expanded", "false");
  const editorTools = q("editorModeButtons");
  editorTools.id = `reader-shell-tools-${++nextShellId}`;
  toolsToggle.setAttribute("aria-controls", editorTools.id);
  editorTools.before(toolsToggle);

  return fragment;
}

export function bindReaderShell(container, { signal }) {
  const root = container.querySelector(".reader-shell");
  const chrome = root && chromeByRoot.get(root);
  if (!chrome) {
    return () => {};
  }
  chrome.attachSignal(signal);

  const tools = root.querySelector(".reader-shell-tools-toggle");
  const setToolsOpen = (open) => {
    root.classList.toggle("reader-shell-tools-open", open);
    tools.setAttribute("aria-expanded", String(open));
  };
  tools.addEventListener(
    "click",
    () => {
      setToolsOpen(tools.getAttribute("aria-expanded") !== "true");
    },
    { signal }
  );
  root.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && tools.getAttribute("aria-expanded") === "true") {
        setToolsOpen(false);
        tools.focus();
      }
    },
    { signal }
  );

  return (state) => chrome.update(state ?? RESET);
}
