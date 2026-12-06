import { describe, expect, test } from "@rstest/core";
import getViewerTemplate from "../src/viewer_template.js";

describe("decorateReaderShell (phase ④: shell toolbar replaces native)", () => {
  test("keeps the shell toolbar row", () => {
    const fragment = getViewerTemplate();
    expect(fragment.querySelector(".dk-shell-toolbar")).not.toBe(null);
  });

  test("marks the native toolbar row hidden (zero-height doorhanger host)", () => {
    const fragment = getViewerTemplate();
    const root = fragment.querySelector(".reader-shell");
    expect(root.classList.contains("reader-shell-native-hidden")).toBe(true);
    // The native toolbar and its doorhangers (viewsManager sidebar, findbar)
    // stay in the DOM — the app binds their elements at init.
    expect(fragment.querySelector('[data-dom-id="toolbarContainer"]')).not.toBe(null);
    expect(fragment.querySelector('[data-dom-id="viewsManager"]')).not.toBe(null);
  });

  test("theme select is NOT in the toolbar (the ⋯ menu owns theme)", () => {
    const fragment = getViewerTemplate();
    const root = fragment.querySelector(".reader-shell");
    expect(root.querySelector(".dk-shell-theme")).toBe(null);
    // System default: no explicit theme attribute until the menu sets one.
    expect(root.getAttribute("data-dk-theme")).toBe(null);
  });

  test("status bar carries the shortcuts entry (wired by bindReaderShell)", () => {
    const fragment = getViewerTemplate();
    expect(fragment.querySelector(".dk-shell-keys-btn")).not.toBe(null);
  });

  test("findbar moves checkboxes into l10n Options popover and adds l10n Close button", () => {
    const fragment = getViewerTemplate();
    const findbar = fragment.querySelector('[data-dom-id="findbar"]');
    const optsBtn = findbar.querySelector(".dk-find-opts-btn");
    const optsPop = findbar.querySelector(".dk-find-opts-pop");
    const closeBtn = findbar.querySelector(".dk-find-close");

    expect(optsBtn?.getAttribute("data-l10n-id")).toBe("pdfjs-tools-button");
    expect(optsPop?.hidden).toBe(true);
    expect(optsPop?.querySelector('[data-dom-id="findHighlightAll"]')).not.toBe(null);
    expect(closeBtn?.getAttribute("data-l10n-id")).toBe("pdfjs-editor-undo-bar-close-button");
  });
});
