import { describe, expect, test } from "@rstest/core";
import { createShell } from "../src/shell.js";

// Minimal fake engine covering the surface createShell probes: capabilities
// drive the control gating, getPosition/getMetadata feed the chrome slots.
const fakeEngine = (caps = {}) => {
  const listeners = {};
  let position = { version: 1, percentage: 0.25, sectionIndex: 2 };
  return {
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
      position = loc;
    },
    goToRef: async () => {},
    prev: async () => {},
    next: async () => {},
    setZoom: async () => {},
    getZoom: async () => 1,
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

  test("engine controls land in the toolbar start slot, not the status bar", () => {
    const host = mountHost();
    const shell = createShell(fakeEngine(), { host });
    const start = shell.element.querySelector(".dk-shell-toolbar-start");
    expect(start.querySelector(".dk-shell-outline-toggle")).not.toBe(null);
    expect(start.querySelector(".dk-shell-nav")).not.toBe(null);
    expect(start.querySelector(".dk-shell-jump")).not.toBe(null);
    expect(start.querySelector(".dk-shell-zoom")).not.toBe(null);
    // status bar is display-only: position/progress/scale, no controls
    const status = shell.element.querySelector(".dk-shell-status");
    expect(status.querySelector("button")).toBe(null);
    expect(status.querySelector("input")).toBe(null);
    expect(status.querySelector(".dk-shell-position")).not.toBe(null);
    shell.destroy();
  });

  test("theme select in the toolbar switches data-dk-theme on the root", () => {
    const host = mountHost();
    const shell = createShell(fakeEngine(), { host });
    const root = shell.element;
    const select = root.querySelector(".dk-shell-toolbar .dk-shell-theme select");
    expect(root.getAttribute("data-dk-theme")).toBe(null);

    select.value = "dark";
    select.dispatchEvent(new Event("change"));
    expect(root.getAttribute("data-dk-theme")).toBe("dark");

    select.value = "system";
    select.dispatchEvent(new Event("change"));
    expect(root.getAttribute("data-dk-theme")).toBe(null);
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
