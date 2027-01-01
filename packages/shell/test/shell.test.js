import { beforeEach, describe, expect, test } from "@rstest/core";
import { createShell } from "../src/shell.js";
import { mountToolbarControls } from "../src/controls.js";
import { createFormatPrefs, createPositionStore } from "../src/prefs.js";

beforeEach(() => {
  localStorage.clear();
});

// Minimal fake engine covering the surface createShell probes: capabilities
// drive the control gating, getPosition/getMetadata feed the chrome slots.
const fakeEngine = (caps = {}) => {
  const listeners = {};
  let position = { version: 1, percentage: 0.25, sectionIndex: 2 };
  let styleState = { fontSize: "16px" };
  let zoomLevel = 1; // echo setZoom back through getZoom (pullInitialZoom)
  const calls = {
    goTo: [],
    setZoom: [],
    setStyle: [],
    setSpread: [],
    setScrollMode: [],
    setAnnotationTool: [],
    setAnnotationProps: [],
    undo: [],
  };
  return {
    calls,
    format: () => "epub",
    capabilities: () => ({
      pagination: "reflowing",
      outline: true,
      textStyle: true,
      zoom: false, // typography is the size control for reflowing text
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
    setStyle(patch) {
      calls.setStyle.push(patch);
      styleState = { ...styleState, ...patch };
    },
    getStyle: async () => ({ ...styleState }),
    setZoom: async (m) => {
      calls.setZoom.push(m);
      zoomLevel = m;
    },
    getZoom: async () => zoomLevel,
    setSpread: async (mode) => {
      calls.setSpread.push(mode);
    },
    setScrollMode: async (mode) => {
      calls.setScrollMode.push(mode);
    },
    setAnnotationTool: async (tool) => {
      calls.setAnnotationTool.push(tool);
    },
    setAnnotationProps: (patch) => {
      calls.setAnnotationProps.push(patch);
    },
    undoAnnotation: async () => {
      calls.undo.push(1);
    },
    redoAnnotation: async () => {},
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
    // zone divider closes the leading panel slot (mockup's side-icon + sep)
    expect(start.querySelector(".dk-shell-sep")).not.toBe(null);
    expect(start.querySelector(".dk-shell-nav")).not.toBe(null);
    expect(start.querySelector(".dk-shell-jump")).not.toBe(null);
    // typography group is the centered middle zone (textStyle engines);
    // no zoom group, no theme switcher on the engine path
    const toolbar = shell.element.querySelector(".dk-shell-toolbar");
    expect(toolbar.querySelector(":scope > .dk-shell-typo")).not.toBe(null);
    expect(toolbar.querySelector(".dk-shell-typo .dk-shell-readout")).not.toBe(null);
    expect(toolbar.querySelector(".dk-shell-zoom")).toBe(null);
    expect(toolbar.querySelector(".dk-shell-theme")).toBe(null);
    // status bar: position/progress/scale + mobile prev/next nav + shortcuts
    // entry; engine jump input stays in the toolbar
    const status = shell.element.querySelector(".dk-shell-status");
    expect(status.querySelectorAll("button").length).toBe(3);
    expect(status.querySelector(".dk-shell-status-prev")).not.toBe(null);
    expect(status.querySelector(".dk-shell-status-next")).not.toBe(null);
    expect(status.querySelector(".dk-shell-keys-btn")).not.toBe(null);
    expect(status.querySelector("input")).toBe(null);
    expect(status.querySelector(".dk-shell-position")).not.toBe(null);
    // right cluster: reserved search slot + the overflow menu toggle
    expect(toolbar.querySelector(".dk-shell-search.dk-shell-reserve")).not.toBe(null);
    expect(toolbar.querySelector(".dk-shell-menu-toggle")).not.toBe(null);
    shell.destroy();
  });

  test("search slot is reserved without a host action, live with one", () => {
    const host = mountHost();
    const plain = createShell(fakeEngine(), { host });
    expect(plain.element.querySelector(".dk-shell-search").disabled).toBe(true);
    plain.destroy();

    let opened = 0;
    const shell = createShell(fakeEngine(), {
      host,
      onSearch: () => {
        opened += 1;
      },
    });
    const search = shell.element.querySelector(".dk-shell-search");
    expect(search.disabled).toBe(false);
    expect(search.classList.contains("dk-shell-reserve")).toBe(false);
    search.click();
    expect(opened).toBe(1);
    shell.destroy();
  });

  test("font size popover drives setStyle and the A− A+ buttons step it", async () => {
    const host = mountHost();
    const engine = fakeEngine();
    const shell = createShell(engine, { host });
    const readout = shell.element.querySelector(".dk-shell-typo .dk-shell-readout");
    readout.click(); // opens the mid popover
    const pop = shell.element.querySelector(".dk-shell-pop");
    expect(pop.hidden).toBe(false);
    expect(readout.getAttribute("aria-expanded")).toBe("true");
    const preset18 = [...pop.querySelectorAll(".dk-shell-presets button")].find(
      (button) => button.textContent === "18"
    );
    preset18.click();
    expect(engine.calls.setStyle.at(-1)).toEqual({ fontSize: "18px" });
    // selecting closes the popover and syncs the readout
    expect(pop.hidden).toBe(true);
    expect(readout.getAttribute("aria-expanded")).toBe("false");
    expect(readout.textContent).toContain("18px");

    shell.element.querySelector(".dk-shell-typo-larger").click();
    expect(engine.calls.setStyle.at(-1)).toEqual({ fontSize: "19px" });
    // between-preset value still renders a readable label; status shows px
    expect(readout.textContent).toContain("19px");
    expect(shell.element.querySelector(".dk-shell-scale").textContent).toBe("19px");

    // clamped at the ceiling
    shell.setFontSize(40);
    expect(engine.calls.setStyle.at(-1)).toEqual({ fontSize: "28px" });
    shell.destroy();
  });

  test("zoom-capable engines (textStyle off) keep the scale group", async () => {
    const host = mountHost();
    const engine = fakeEngine({ textStyle: false, zoom: true });
    const shell = createShell(engine, { host });
    const toolbar = shell.element.querySelector(".dk-shell-toolbar");
    expect(toolbar.querySelector(".dk-shell-typo")).toBe(null);
    const readout = toolbar.querySelector(".dk-shell-zoom .dk-shell-readout");
    readout.click();
    const pop = shell.element.querySelector(".dk-shell-pop");
    expect(pop.hidden).toBe(false);
    // no zoomFit capability: presets only — fit rows stay hidden
    expect(pop.textContent).not.toContain("Fit page");
    const preset = [...pop.querySelectorAll(".dk-shell-presets button")].find(
      (button) => button.textContent === "125%"
    );
    preset.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(engine.calls.setZoom).toContain(1.25);
    expect(readout.textContent).toContain("125%");
    shell.destroy();
  });

  test("zoomFit engines get fit rows; fit selection labels the readout", async () => {
    const host = mountHost();
    const engine = fakeEngine({ textStyle: false, zoom: true, zoomFit: true });
    const shell = createShell(engine, { host });
    const readout = shell.element.querySelector(".dk-shell-zoom .dk-shell-readout");
    readout.click();
    const pop = shell.element.querySelector(".dk-shell-pop");
    const fitWidth = [...pop.querySelectorAll(".dk-shell-pop-item")].find((item) =>
      item.textContent.includes("Fit width")
    );
    fitWidth.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(engine.calls.setZoom).toContain("page-width");
    // "选了啥显示啥": the readout carries the fit's label, not a percentage;
    // a numeric zoom step takes it back to percentages
    expect(readout.textContent).toContain("Fit width");
    shell.element.querySelector(".dk-shell-zoom-in").click();
    expect(readout.textContent).toMatch(/^\d+%/);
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
    expect(shell.element.querySelector(".dk-shell-pg-total").textContent).toBe("/ 18");
    expect(jump.style.getPropertyValue("--dk-jump-ch")).toBe("3");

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

  test("jump input dynamically sizes --dk-jump-ch for large page counts and live typing", () => {
    const host = mountHost();
    const engine = fakeEngine({
      pagination: "stable",
      textStyle: false,
      zoom: true,
    });
    const shell = createShell(engine, { host });
    const jump = shell.element.querySelector(".dk-shell-jump");
    const pgTotal = shell.element.querySelector(".dk-shell-pg-total");
    const position = shell.element.querySelector(".dk-shell-position");

    expect(jump.inputMode).toBe("numeric");
    expect(jump.style.getPropertyValue("--dk-jump-ch")).toBe("3");

    engine.emit("relocate", { version: 1, page: 1, totalPages: 1200, percentage: 0 });
    expect(jump.style.getPropertyValue("--dk-jump-ch")).toBe("4");
    expect(pgTotal.textContent).toBe("/ 1200");
    expect(position.textContent).toBe("1 / 1,200");

    engine.emit("relocate", { version: 1, page: 12345, totalPages: 25000, percentage: 0.5 });
    expect(jump.style.getPropertyValue("--dk-jump-ch")).toBe("5");

    jump.value = "123456";
    jump.dispatchEvent(new Event("input", { bubbles: true }));
    expect(jump.style.getPropertyValue("--dk-jump-ch")).toBe("6");
    shell.destroy();
  });

  test("status prev/next buttons and popover steppers work without closing the popover", async () => {
    const host = mountHost();
    let prevCalls = 0;
    let nextCalls = 0;
    const engine = fakeEngine({ textStyle: false, zoom: true });
    engine.prev = async () => {
      prevCalls += 1;
    };
    engine.next = async () => {
      nextCalls += 1;
    };
    const shell = createShell(engine, { host });

    shell.element.querySelector(".dk-shell-status-prev").click();
    shell.element.querySelector(".dk-shell-status-next").click();
    expect(prevCalls).toBe(1);
    expect(nextCalls).toBe(1);

    const readout = shell.element.querySelector(".dk-shell-zoom .dk-shell-readout");
    const label = readout.querySelector(".dk-shell-readout-label");
    expect(label).not.toBe(null);

    // Clicking the inner label opens and toggles the popover via pointerdown+click
    label.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    label.click();
    const pop = shell.element.querySelector(".dk-shell-pop");
    expect(pop.hidden).toBe(false);

    // Stepping inside the popover keeps it open and updates the stepper readout
    const zoomInStep = pop.querySelector('.dk-shell-pop-step[aria-label="Zoom in"]');
    zoomInStep.click();
    expect(pop.hidden).toBe(false);
    expect(pop.querySelector(".dk-shell-pop-step-val").textContent).toBe("120%");
    expect(readout.textContent).toContain("120%");

    // Clicking the inner label again closes the popover (re-query because
    // syncReadout() refreshes the readout's innerHTML on step)
    const updatedLabel = readout.querySelector(".dk-shell-readout-label");
    updatedLabel.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    updatedLabel.click();
    expect(pop.hidden).toBe(true);
    shell.destroy();
  });
});

describe("overflow menu, immersive mode, shortcuts panel", () => {
  test("menu opens from the ⋯ toggle; entries are capability-gated", () => {
    const host = mountHost();
    const shell = createShell(fakeEngine(), { host });
    const toggle = shell.element.querySelector(".dk-shell-menu-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.click();
    const menu = shell.element.querySelector(".dk-shell-menu");
    expect(menu.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const text = menu.textContent ?? "";
    // View (immersive) and Help always exist for this engine…
    expect(text).toContain("Immersive mode");
    expect(text).toContain("Keyboard shortcuts");
    // …but undeclared capabilities and absent host callbacks stay hidden,
    // and empty groups are omitted entirely (no File group here)
    expect(text).not.toContain("Page layout");
    expect(text).not.toContain("Save");
    expect(text).not.toContain("File");
    toggle.click();
    expect(menu.hidden).toBe(true);
    shell.destroy();
  });

  test("spread-capable engines get the layout control wired to setSpread", () => {
    const host = mountHost();
    const engine = fakeEngine({ spread: true });
    const shell = createShell(engine, { host });
    shell.element.querySelector(".dk-shell-menu-toggle").click();
    const menu = shell.element.querySelector(".dk-shell-menu");
    expect(menu.textContent).toContain("Page layout");
    const twoPages = [...menu.querySelectorAll(".dk-shell-seg button")].find(
      (button) => button.textContent === "Two pages"
    );
    twoPages.click();
    expect(engine.calls.setSpread).toContain("double");
    expect(twoPages.getAttribute("aria-pressed")).toBe("true");
    shell.destroy();
  });

  test("segmented rows poll live engine state (persisted modes must not lie)", async () => {
    const host = mountHost();
    let spread = "double"; // e.g. restored from per-document view history
    const engine = fakeEngine({ spread: true, scrollMode: true });
    engine.getSpreadMode = async () => spread;
    engine.getScrollMode = async () => "paginated";
    const shell = createShell(engine, { host });
    shell.element.querySelector(".dk-shell-menu-toggle").click();
    await new Promise((resolve) => setTimeout(resolve));
    const pressed = (label) =>
      [...shell.element.querySelectorAll(".dk-shell-menu-row")]
        .find((row) => row.textContent.includes(label))
        ?.querySelector('.dk-shell-seg button[aria-pressed="true"]')?.textContent;
    expect(pressed("Page layout")).toBe("Two pages");
    expect(pressed("Scrolling")).toBe("Paginated");

    // state changed elsewhere → next open reflects it
    spread = "single";
    shell.element.querySelector(".dk-shell-menu-toggle").click(); // close
    shell.element.querySelector(".dk-shell-menu-toggle").click(); // reopen
    await new Promise((resolve) => setTimeout(resolve));
    expect(pressed("Page layout")).toBe("Single");
    shell.destroy();
  });

  test("setDirty lights the toggle dot and the Save item; save runs", () => {
    const host = mountHost();
    const engine = fakeEngine();
    let saved = 0;
    const shell = createShell(engine, {
      host,
      onSave: () => {
        saved += 1;
      },
    });
    const toggle = shell.element.querySelector(".dk-shell-menu-toggle");
    expect(toggle.hasAttribute("data-dirty")).toBe(false);
    shell.setDirty(true);
    expect(toggle.hasAttribute("data-dirty")).toBe(true);
    toggle.click();
    const menu = shell.element.querySelector(".dk-shell-menu");
    const saveItem = [...menu.querySelectorAll(".dk-shell-menu-item")].find((item) =>
      item.textContent?.includes("Save")
    );
    expect(saveItem.classList.contains("dk-shell-menu-dirty")).toBe(true);
    saveItem.click();
    expect(saved).toBe(1);
    shell.setDirty(false);
    expect(toggle.hasAttribute("data-dirty")).toBe(false);
    shell.destroy();
  });

  test("F toggles immersive mode, Escape unwinds it", () => {
    const host = mountHost();
    const shell = createShell(fakeEngine(), { host });
    const root = shell.element;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "f" }));
    expect(root.classList.contains("dk-shell-imm")).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(root.classList.contains("dk-shell-imm")).toBe(false);
    shell.destroy();
  });

  test("shortcuts panel: ? opens, lists capability-filtered entries, Esc closes", () => {
    const host = mountHost();
    const shell = createShell(fakeEngine(), { host });
    const root = shell.element;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "?" }));
    const panel = root.querySelector(".dk-shell-keys");
    expect(panel.hidden).toBe(false);
    const text = panel.textContent ?? "";
    expect(text).toContain("Toggle outline"); // caps.outline is on
    expect(text).toContain("Immersive mode");
    // the status-bar entry opens it too
    root.querySelector(".dk-shell-keys-btn").click();
    expect(panel.hidden).toBe(true);
    root.querySelector(".dk-shell-keys-btn").click();
    expect(panel.hidden).toBe(false);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(panel.hidden).toBe(true);
    shell.destroy();
  });

  test("T toggles the outline panel (outline-capable engines)", () => {
    const host = mountHost();
    const shell = createShell(fakeEngine(), { host });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "t" }));
    const panel = shell.element.querySelector(".dk-shell-outline");
    expect(panel.hidden).toBe(false);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "t" }));
    expect(panel.hidden).toBe(true);
    shell.destroy();
  });
});

describe("preference memory (per format) and reading position (per document)", () => {
  test("saved font size is applied on open; changes persist", async () => {
    localStorage.setItem("dk-prefs:epub", JSON.stringify({ fontSize: 20 }));
    const host = mountHost();
    const engine = fakeEngine();
    const shell = createShell(engine, { host });
    await new Promise((resolve) => setTimeout(resolve));
    expect(engine.calls.setStyle.at(-1)).toEqual({ fontSize: "20px" });
    expect(shell.element.querySelector(".dk-shell-typo .dk-shell-readout").textContent).toContain(
      "20px"
    );
    expect(shell.element.querySelector(".dk-shell-scale").textContent).toBe("20px");

    shell.setFontSize(22);
    expect(JSON.parse(localStorage.getItem("dk-prefs:epub"))).toEqual({ fontSize: 22 });
    shell.destroy();
  });

  test("zoom engines restore the saved multiplier instead", async () => {
    localStorage.setItem("dk-prefs:epub", JSON.stringify({ zoom: 1.5 }));
    const host = mountHost();
    const engine = fakeEngine({ textStyle: false, zoom: true });
    const shell = createShell(engine, { host });
    await new Promise((resolve) => setTimeout(resolve));
    expect(engine.calls.setZoom).toContain(1.5);
    expect(shell.element.querySelector(".dk-shell-zoom .dk-shell-readout").textContent).toContain(
      "150%"
    );
    shell.destroy();
  });

  test("reading position: restored once on open, saved on every turn", async () => {
    localStorage.setItem(
      "dk-position:book-1",
      JSON.stringify({ version: 1, percentage: 0.75, sectionIndex: 9, docId: "book-1" })
    );
    const host = mountHost();
    const engine = fakeEngine();
    const shell = createShell(engine, { host });
    engine.emit("relocate", { version: 1, percentage: 0.25, sectionIndex: 2, docId: "book-1" });
    await new Promise((resolve) => setTimeout(resolve));
    expect(engine.calls.goTo).toContainEqual({
      version: 1,
      percentage: 0.75,
      sectionIndex: 9,
      docId: "book-1",
    });

    engine.emit("relocate", { version: 1, percentage: 0.5, sectionIndex: 5, docId: "book-1" });
    const stored = JSON.parse(localStorage.getItem("dk-position:book-1"));
    expect(stored.percentage).toBe(0.5);
    shell.destroy();
  });

  test("positions without docId are ignored (no storage noise)", async () => {
    const host = mountHost();
    const engine = fakeEngine();
    const shell = createShell(engine, { host });
    engine.emit("relocate", { version: 1, percentage: 0.25, sectionIndex: 2 });
    await new Promise((resolve) => setTimeout(resolve));
    expect(localStorage.getItem("dk-position:book-1")).toBe(null);
    // the fake's own initial pull has no docId either: no position keys at all
    expect(Object.keys(localStorage).filter((k) => k.startsWith("dk-position:"))).toEqual([]);
    shell.destroy();
  });
});

describe("prefs storage resilience", () => {
  test("setFitValue maps external fit state; numeric values fall through", () => {
    const host = mountHost();
    const root = document.createElement("div");
    root.className = "dk-shell";
    const toolbar = document.createElement("div");
    toolbar.className = "dk-shell-toolbar";
    const slot = document.createElement("div");
    slot.className = "dk-shell-toolbar-start";
    toolbar.append(slot);
    root.append(toolbar);
    host.append(root);
    const engine = fakeEngine({ textStyle: false, zoom: true, zoomFit: true });
    const controls = mountToolbarControls({
      slot,
      caps: engine.capabilities(),
      engine,
      stable: true,
      prefs: createFormatPrefs({ format: "pdf" }),
      update: () => {},
      run: (command) => command().catch(() => {}),
      signal: new AbortController().signal,
    });
    const readout = root.querySelector(".dk-shell-zoom .dk-shell-readout");
    expect(controls.zoom.setFitValue("page-width", 1.41)).toBe(true); // fit → labeled
    expect(readout.textContent).toContain("Fit width");
    // the numeric companion feeds the steppers: + after fit at 141% → 169%
    root.querySelector(".dk-shell-zoom-in").click();
    expect(engine.calls.setZoom.at(-1)).toBeCloseTo(1.41 * 1.2, 2);
    expect(readout.textContent).toMatch(/^\d+%/);
    expect(controls.zoom.setFitValue("1.25", 1.25)).toBe(false); // numeric → caller mirrors
    expect(controls.zoom.setFitValue("page-actual", 1)).toBe(true);
    expect(readout.textContent).toContain("Actual size");
  });

  test("corrupt JSON reads as empty; throwing storage never breaks save", () => {
    const store = {
      getItem: () => "{not json",
      setItem: () => {
        throw new Error("quota");
      },
    };
    const prefs = createFormatPrefs({ format: "epub", storage: store });
    expect(prefs.get()).toEqual({});
    prefs.save({ fontSize: 20 });
    expect(prefs.get()).toEqual({ fontSize: 20 });
  });

  test("position store round-trips and skips empty ids", () => {
    const store = new Map();
    const storage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    };
    const positions = createPositionStore(storage);
    positions.save("", { version: 1 });
    positions.save("doc-1", { version: 1, percentage: 0.4, docId: "doc-1" });
    expect(positions.load("doc-1")).toEqual({ version: 1, percentage: 0.4, docId: "doc-1" });
    expect(positions.load("")).toBe(null);
  });
});

describe("annotation rail", () => {
  test("hidden without the capability; annotationTools drives the tool list", () => {
    const host = mountHost();
    const plain = createShell(fakeEngine(), { host });
    expect(plain.element.querySelector(".dk-shell-rail")).toBe(null);
    plain.destroy();

    const shell = createShell(
      fakeEngine({ annotationEditing: true, annotationTools: ["highlight", "ink"] }),
      { host }
    );
    const rail = shell.element.querySelector(".dk-shell-rail");
    expect(rail).not.toBe(null);
    const labels = [...rail.querySelectorAll(".dk-shell-rail-tool")].map((b) =>
      b.getAttribute("aria-label")
    );
    expect(labels).toEqual(["Highlight", "Draw"]);
    // declared-but-unknown ids are ignored, not rendered raw
    shell.destroy();
  });

  test("tool buttons drive setAnnotationTool; repeat click deactivates; props apply", () => {
    const host = mountHost();
    const engine = fakeEngine({ annotationEditing: true, annotationTools: ["highlight", "ink"] });
    const shell = createShell(engine, { host });
    const rail = shell.element.querySelector(".dk-shell-rail");

    rail.querySelector(".dk-shell-rail-toggle").click();
    expect(rail.classList.contains("open")).toBe(true);

    const highlight = rail.querySelector('[aria-label="Highlight"]');
    highlight.click();
    expect(engine.calls.setAnnotationTool).toEqual(["highlight"]);
    expect(highlight.getAttribute("aria-pressed")).toBe("true");
    // activating syncs the panel's current values to the engine
    expect(engine.calls.setAnnotationProps.at(-1)).toEqual({
      color: "#f2c94c",
      thickness: 3,
    });

    // props panel: color swatch applies; thickness slider applies
    const propsPanel = rail.querySelector(".dk-shell-rail-props");
    expect(propsPanel.hidden).toBe(false);
    propsPanel.querySelector('[data-field="color"][data-value="#6fb6ff"]').click();
    expect(engine.calls.setAnnotationProps.at(-1)).toEqual({ color: "#6fb6ff" });
    const thickness = propsPanel.querySelector('[data-field="thickness"]');
    thickness.value = "5";
    thickness.dispatchEvent(new Event("input", { bubbles: true }));
    expect(engine.calls.setAnnotationProps.at(-1)).toEqual({ thickness: 5 });

    highlight.click();
    expect(engine.calls.setAnnotationTool).toEqual(["highlight", null]);
    expect(propsPanel.hidden).toBe(true);
    shell.destroy();
  });

  test("A toggles the rail; Esc unwinds tool then rail", () => {
    const host = mountHost();
    const engine = fakeEngine({ annotationEditing: true, annotationTools: ["ink"] });
    const shell = createShell(engine, { host });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    const rail = shell.element.querySelector(".dk-shell-rail");
    expect(rail.classList.contains("open")).toBe(true);

    rail.querySelector('[aria-label="Draw"]').click();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(engine.calls.setAnnotationTool.at(-1)).toBe(null);
    expect(rail.classList.contains("open")).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(rail.classList.contains("open")).toBe(false);
    shell.destroy();
  });

  test("annotationstate lights the dirty dots and the undo/redo states", () => {
    const host = mountHost();
    const engine = fakeEngine({ annotationEditing: true, annotationTools: ["ink"] });
    const shell = createShell(engine, { host });
    const rail = shell.element.querySelector(".dk-shell-rail");
    const undo = rail.querySelector('[aria-label="Undo"]');
    expect(undo.disabled).toBe(true);

    engine.emit("annotationstate", { dirty: true, canUndo: true, canRedo: false });
    expect(shell.element.querySelector(".dk-shell-menu-toggle").hasAttribute("data-dirty")).toBe(
      true
    );
    expect(undo.disabled).toBe(false);

    engine.emit("annotationstate", { dirty: false, canUndo: false, canRedo: false });
    expect(shell.element.querySelector(".dk-shell-menu-toggle").hasAttribute("data-dirty")).toBe(
      false
    );
    expect(undo.disabled).toBe(true);
    shell.destroy();
  });

  test("railOpen persists per format", () => {
    const host = mountHost();
    const caps = { annotationEditing: true, annotationTools: ["ink"] };
    const first = createShell(fakeEngine(caps), { host });
    first.element.querySelector(".dk-shell-rail-toggle").click();
    expect(JSON.parse(localStorage.getItem("dk-prefs:epub")).railOpen).toBe(true);
    first.destroy();

    const second = createShell(fakeEngine(caps), { host });
    expect(second.element.querySelector(".dk-shell-rail").classList.contains("open")).toBe(true);
    second.destroy();
  });

  test("shortcuts panel lists the annotation entry when the rail exists", () => {
    const host = mountHost();
    const shell = createShell(fakeEngine({ annotationEditing: true, annotationTools: ["ink"] }), {
      host,
    });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "?" }));
    expect(shell.element.querySelector(".dk-shell-keys").textContent).toContain(
      "Annotation tools"
    );
    shell.destroy();
  });
});
