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

  test("theme select stays in the shell toolbar end cluster and still works", () => {
    const fragment = getViewerTemplate();
    const root = fragment.querySelector(".reader-shell");
    const select = root.querySelector(".dk-shell-toolbar-end .dk-shell-theme select");
    expect(select).not.toBe(null);

    expect(root.getAttribute("data-dk-theme")).toBe(null); // system default

    select.value = "dark";
    select.dispatchEvent(new Event("change"));
    expect(root.getAttribute("data-dk-theme")).toBe("dark");

    select.value = "system";
    select.dispatchEvent(new Event("change"));
    expect(root.getAttribute("data-dk-theme")).toBe(null);
  });

  test("status bar carries the shortcuts entry (wired by bindReaderShell)", () => {
    const fragment = getViewerTemplate();
    expect(fragment.querySelector(".dk-shell-keys-btn")).not.toBe(null);
  });
});
