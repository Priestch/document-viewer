import { describe, expect, test } from "@rstest/core";
import { createShell } from "../src/shell.js";

// Minimal fake engine covering the surface createShell probes: capabilities
// drive the control gating, getPosition/getMetadata feed the chrome slots.
const fakeEngine = (caps = {}) => {
  const listeners = {};
  let position = { version: 1, percentage: 0.25, sectionIndex: 2 };
  let zoomLevel = 1; // echo setZoom back through getZoom (pullInitialZoom)
  const calls = { goTo: [], setZoom: [] };
  return {
    calls,
    capabilities: () => ({
      pagination: "reflowing",
      outline: true,
      zoom: true,
      ...caps,
    }),
    on: (event, cb) => {
      (listeners[event] ??= []).push(cb);
    },
    emit: (event, payload) => (listeners[event] ?? []).forEach((cb) => cb(payload)),
    getPosition: async () => position,
    getMetadata: async () => ({ title: "Alice in Wonderland" }),
    getOutline: async () => [{ label: "Chapter 1", href: "ch1.xhtml" }],
    goTo: async (loc) => {
      calls.goTo.push(loc);
      position = loc;
    },
    goToRef: async () => {},
    prev: async () => {},
    next: async () => {},
    setZoom: async (m) => {
      calls.setZoom.push(m);
      zoomLevel = m;
    },
    getZoom: async () => zoomLevel,
    mount: async () => {},
    destroy: () => {},
  };
};

const mountHost = () => {
  const host = document.createElement("div");
  document.body.append(host);
  return host;
};

describe("createShell layout (unified with the pdf.js toolbar path)", () => {
  test("toolbar / body / status structure with no title row", async () => {
    const host = mountHost();
    const shell = createShell(fakeEngine(), { host });
    const root = shell.element;
    expect(root.classList.contains("dk-shell")).toBe(true);
    expect(root.querySelector(".dk-shell-toolbar")).not.toBe(null);
    expect(root.querySelector(".dk-shell-header")).toBe(null);
    // title is screen-reader-only text, updated from metadata when it lands
    expect(root.querySelector(".dk-shell-title").textContent).toBe("Document");
    await new Promise((resolve) => setTimeout(resolve));
    expect(root.querySelector(".dk-shell-title").textContent).toBe("Alice in Wonderland");
    expect(root.querySelector(".dk-shell-body").contains(host)).toBe(true);
    expect(root.querySelector(".dk-shell-status")).not.toBe(null);
    shell.destroy();
  });

  test("engine controls land in the toolbar, not the status bar", () => {
    const host = mountHost();
    const shell = createShell(fakeEngine(), { host });
    const start = shell.element.querySelector(".dk-shell-toolbar-start");
    expect(start.querySelector(".dk-shell-outline-toggle")).not.toBe(null);
    expect(start.querySelector(".dk-shell-nav")).not.toBe(null);
    expect(start.querySelector(".dk-shell-jump")).not.toBe(null);
    // zoom is the centered middle zone (direct toolbar child after start);
    // the engine path mounts no theme switcher for now
    const toolbar = shell.element.querySelector(".dk-shell-toolbar");
    expect(toolbar.querySelector(":scope > .dk-shell-zoom")).not.toBe(null);
    expect(toolbar.querySelector(".dk-shell-zoom-select")).not.toBe(null);
    expect(toolbar.querySelector(".dk-shell-theme")).toBe(null);
    // status bar is display-only: position/progress/scale, no controls
    const status = shell.element.querySelector(".dk-shell-status");
    expect(status.querySelector("button")).toBe(null);
    expect(status.querySelector("input")).toBe(null);
    expect(status.querySelector(".dk-shell-position")).not.toBe(null);
    shell.destroy();
  });

  test("zoom select drives setZoom and the − + buttons step it", async () => {
    const host = mountHost();
    const engine = fakeEngine();
    const shell = createShell(engine, { host });
    const select = shell.element.querySelector(".dk-shell-zoom-select");
    select.value = "1.25";
    select.dispatchEvent(new Event("change"));
    await new Promise((resolve) => setTimeout(resolve));
    expect(engine.calls.setZoom).toContain(1.25);

    shell.element.querySelector(".dk-shell-zoom-in").click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(engine.calls.setZoom.at(-1)).toBeGreaterThan(1.25);
    // between-preset value still renders a readable label
    expect(select.selectedOptions[0].textContent).toMatch(/%\s*$/);
    shell.destroy();
  });

  test("section pages: status shows §N · p / P and the jump input goes page-mode", () => {
    const host = mountHost();
    const engine = fakeEngine();
    const shell = createShell(engine, { host });
    engine.emit("relocate", {
      version: 1,
      percentage: 0.25,
      sectionIndex: 2,
      sectionPage: 5,
      sectionPageCount: 18,
    });
    const position = shell.element.querySelector(".dk-shell-position");
    expect(position.textContent).toContain("§3 · 5 / 18");
    const jump = shell.element.querySelector(".dk-shell-jump");
    expect(jump.getAttribute("aria-label")).toBe("Go to page");
    expect(jump.max).toBe("18");
    expect(jump.value).toBe("5");

    jump.value = "7";
    jump.dispatchEvent(new Event("input", { bubbles: true }));
    jump.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(engine.calls.goTo.at(-1)).toEqual({
      version: 1,
      sectionIndex: 2,
      sectionPage: 7,
      sectionPageCount: 18,
    });

    // blur commit: edit + change event navigates; untouched blur does not
    jump.value = "9";
    jump.dispatchEvent(new Event("input", { bubbles: true }));
    jump.dispatchEvent(new Event("change", { bubbles: true }));
    expect(engine.calls.goTo.at(-1)).toEqual({
      version: 1,
      sectionIndex: 2,
      sectionPage: 9,
      sectionPageCount: 18,
    });
    const callsBeforeBlur = engine.calls.goTo.length;
    jump.dispatchEvent(new Event("change", { bubbles: true }));
    expect(engine.calls.goTo.length).toBe(callsBeforeBlur);
    shell.destroy();
  });

  test("no visible theme switcher, but setTheme still drives data-dk-theme", () => {
    const host = mountHost();
    const shell = createShell(fakeEngine(), { host });
    expect(shell.element.querySelector(".dk-shell-theme")).toBe(null);

    shell.setTheme("dark");
    expect(shell.element.getAttribute("data-dk-theme")).toBe("dark");
    shell.setTheme("system");
    expect(shell.element.getAttribute("data-dk-theme")).toBe(null);
    shell.destroy();
  });

  test("status bar renders the engine position and follows relocate", async () => {
    const host = mountHost();
    const engine = fakeEngine();
    const shell = createShell(engine, { host });
    const position = shell.element.querySelector(".dk-shell-position");
    await new Promise((resolve) => setTimeout(resolve));
    expect(position.textContent).toContain("25%");

    engine.emit("relocate", { version: 1, percentage: 0.5, sectionIndex: 3 });
    expect(position.textContent).toContain("§4");
    expect(position.textContent).toContain("50%");
    shell.destroy();
  });
});
