import { describe, expect, test } from "@rstest/core";
import getViewerTemplate from "../src/viewer_template.js";

describe("decorateReaderShell", () => {
  test("drops the generic shell toolbar row", () => {
    const fragment = getViewerTemplate();
    expect(fragment.querySelector(".dk-shell-toolbar")).toBe(null);
  });

  test("folds the theme select into the toolbar right group", () => {
    const fragment = getViewerTemplate();
    const select = fragment.querySelector(
      '[data-dom-id="toolbarViewerRight"] .dk-shell-theme select'
    );
    // sits right after the editor-mode separator, ahead of print/save
    expect(select).not.toBe(null);
    expect(
      select
        .closest('[data-dom-id="toolbarViewerRight"]')
        .querySelector('[data-dom-id="editorModeSeparator"]').nextElementSibling
    ).toBe(select.closest(".dk-shell-theme"));
  });

  test("theme switching still works through the moved select", () => {
    const fragment = getViewerTemplate();
    const root = fragment.querySelector(".reader-shell");
    const select = root.querySelector(".dk-shell-theme select");
    expect(root.getAttribute("data-dk-theme")).toBe(null); // system default

    select.value = "dark";
    select.dispatchEvent(new Event("change"));
    expect(root.getAttribute("data-dk-theme")).toBe("dark");

    select.value = "system";
    select.dispatchEvent(new Event("change"));
    expect(root.getAttribute("data-dk-theme")).toBe(null);
  });
});
