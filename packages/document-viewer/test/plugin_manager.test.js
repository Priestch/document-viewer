import { describe, expect, test } from "@rstest/core";
import {
  AnnotationElement,
  PluginManager,
  bindPluginManager,
  registerAnnotationType,
} from "../src/plugin_manager.js";
import { AnnotationLayerBuilder } from "../pdf.js/web/annotation_layer_builder.js";
import { PageViewport } from "../pdf.js/src/display/display_utils.js";
import { AnnotationType } from "../pdf.js/src/shared/util.js";

// The annotation element the plugins below register — one class shared by
// both sides, mirroring viewers that render the same annotation type with
// per-viewer data. What must differ is the DATA (left-N vs right-N), not the
// class: the per-manager registry routes by annotationType.
const STAMP_TYPE = "test-stamp";

class StampElement extends AnnotationElement {
  constructor(parameters) {
    super(parameters, { isRenderable: true, ignoreBorder: true });
  }

  render() {
    this.container.classList.add("stampAnnotation");
    this.container.textContent = this.data.label;
    return this.container;
  }
}

function stampData(id, label) {
  return {
    annotationType: STAMP_TYPE,
    id,
    rect: [50, 700, 200, 740],
    label,
    borderStyle: { width: 0 },
  };
}

function makePlugin(side) {
  return {
    name: `${side}-plugin`,
    annotationTypes: { [STAMP_TYPE]: StampElement },
    getAnnotations(pageIndex) {
      return Promise.resolve([stampData(`${side}-${pageIndex}`, `${side}-${pageIndex}`)]);
    },
  };
}

// Minimal stand-ins for what AnnotationLayerBuilder touches on a pdfPage and
// a linkService. The bus doubles as the plugin-manager routing key, exactly
// like the per-app EventBus a real app passes via PDFLinkService.
function makePdfPage(pageIndex) {
  return {
    _pageIndex: pageIndex,
    // Crop box, as PDFPageProxy.view — element construction normalizes
    // annotation rects against it.
    view: [0, 0, 612, 792],
    getAnnotations: async () => [],
  };
}

function makeBuilder(bus, pdfPage) {
  return new AnnotationLayerBuilder({
    pdfPage,
    linkService: {
      eventBus: bus,
      isInPresentationMode: false,
      // LinkAnnotationElement.render binds URL links through this.
      addLinkAttributes(link, url) {
        link.href = url;
      },
    },
  });
}

const viewport = new PageViewport({
  viewBox: [0, 0, 612, 792],
  userUnit: 1,
  scale: 1,
  rotation: 0,
});

async function renderLabels(builder) {
  await builder.render({ viewport, intent: "display" });
  return builder.div.textContent;
}

describe("plugin manager multi-viewer isolation", () => {
  test("builders route to the plugin manager bound to their own event bus", async () => {
    // Two viewer apps: same wiring as app_manager.js createViewerApp, which
    // binds each app's plugin manager to its own event bus. The builder for
    // a page must consult the viewer that owns the page, not whichever app
    // was created last.
    const leftBus = { _on() {} };
    const rightBus = { _on() {} };
    bindPluginManager(leftBus, new PluginManager([makePlugin("left")]));
    bindPluginManager(rightBus, new PluginManager([makePlugin("right")]));

    // Page 1 on both sides — the exact rows from the reported table.
    expect(await renderLabels(makeBuilder(leftBus, makePdfPage(0)))).toBe("left-0");
    expect(await renderLabels(makeBuilder(rightBus, makePdfPage(0)))).toBe("right-0");

    // Page 2 keeps routing the same way once a second viewer exists.
    expect(await renderLabels(makeBuilder(leftBus, makePdfPage(1)))).toBe("left-1");
    expect(await renderLabels(makeBuilder(rightBus, makePdfPage(1)))).toBe("right-1");
  });

  test("a builder on an unbound bus renders built-in annotations only", async () => {
    // No plugin manager for this viewer (e.g. apps created without plugins):
    // the patch must fall through to the original render path.
    const builder = makeBuilder({ _on() {} }, makePdfPage(0));
    await builder.render({ viewport, intent: "display" });
    expect(builder.div).not.toBe(null);
    expect(builder.div.textContent).toBe("");
  });

  test("overlapping renders on one page never stack or clobber the getAnnotations patch", async () => {
    // pdf.js page views re-render on zoom: cancelRendering nulls the
    // builder while a slow plugin fetch is still in flight and a new
    // builder renders the same PDFPageProxy before the old render settles.
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const plugin = {
      name: "slow-plugin",
      annotationTypes: { [STAMP_TYPE]: StampElement },
      getAnnotations() {
        return gate.then(() => [stampData("slow-0", "slow-0")]);
      },
    };
    const bus = { _on() {} };
    bindPluginManager(bus, new PluginManager([plugin]));

    const pdfPage = makePdfPage(0);
    const pristineGetAnnotations = pdfPage.getAnnotations;

    // First render starts and stalls inside the plugin fetch.
    const first = makeBuilder(bus, pdfPage);
    const firstRender = first.render({ viewport, intent: "display" });

    // The zoom: a second builder starts rendering the same page.
    const second = makeBuilder(bus, pdfPage);
    const secondRender = second.render({ viewport, intent: "display" });

    release();
    await Promise.all([firstRender, secondRender]);

    // Each render merged exactly one set of plugin annotations — no nested
    // patch doubling them up.
    expect(first.div.textContent).toBe("slow-0");
    expect(second.div.textContent).toBe("slow-0");

    // The pristine function is back: no patched getAnnotations outlives the
    // last render, so later callers see built-in annotations only.
    expect(pdfPage.getAnnotations).toBe(pristineGetAnnotations);
    expect((await pdfPage.getAnnotations({ intent: "display" })).length).toBe(0);
  });

  test("viewers can register the same annotation type with different element classes", async () => {
    // Same typeName, two classes: each viewer must render its own class, not
    // whichever plugin happened to register last.
    class LeftStampElement extends StampElement {
      render() {
        this.container.textContent = `[L] ${this.data.label}`;
        return this.container;
      }
    }
    class RightStampElement extends StampElement {
      render() {
        this.container.textContent = `[R] ${this.data.label}`;
        return this.container;
      }
    }
    const makeSidePlugin = (ElementClass) => ({
      name: `plugin-${ElementClass.name}`,
      annotationTypes: { [STAMP_TYPE]: ElementClass },
      getAnnotations(pageIndex) {
        return Promise.resolve([stampData(`shared-${pageIndex}`, `shared-${pageIndex}`)]);
      },
    });

    const leftBus = { _on() {} };
    const rightBus = { _on() {} };
    bindPluginManager(leftBus, new PluginManager([makeSidePlugin(LeftStampElement)]));
    bindPluginManager(rightBus, new PluginManager([makeSidePlugin(RightStampElement)]));

    expect(await renderLabels(makeBuilder(leftBus, makePdfPage(0)))).toBe("[L] shared-0");
    expect(await renderLabels(makeBuilder(rightBus, makePdfPage(0)))).toBe("[R] shared-0");
  });

  test("registerAnnotationType remains the viewer-wide fallback", async () => {
    // A globally registered type must render even when no plugin registered
    // it with the page's plugin manager.
    const GLOBAL_TYPE = "global-stamp";
    class GlobalStampElement extends StampElement {
      render() {
        this.container.textContent = `[G] ${this.data.label}`;
        return this.container;
      }
    }
    registerAnnotationType(GLOBAL_TYPE, GlobalStampElement);

    const bus = { _on() {} };
    const plugin = {
      name: "global-provider",
      getAnnotations() {
        return Promise.resolve([
          { ...stampData("global-0", "global-0"), annotationType: GLOBAL_TYPE },
        ]);
      },
    };
    bindPluginManager(bus, new PluginManager([plugin]));

    expect(await renderLabels(makeBuilder(bus, makePdfPage(0)))).toBe("[G] global-0");
  });

  test("inferred-link injection does not wipe custom elements from the layer", async () => {
    // pdf.js rebuilds the layer DOM when it injects links inferred from the
    // text layer (addLinkAnnotations → #addElementsToDOM ends in
    // replaceChildren over its own #elements) — the plugin's stamps must
    // survive the rebuild.
    const bus = { _on() {} };
    bindPluginManager(bus, new PluginManager([makePlugin("side")]));

    const builder = makeBuilder(bus, makePdfPage(0));
    await builder.render({ viewport, intent: "display" });
    expect(builder.div.textContent).toBe("side-0");

    await builder.annotationLayer.addLinkAnnotations([
      {
        annotationType: AnnotationType.LINK,
        id: "inferred_link_0",
        rect: [50, 650, 200, 680],
        url: "https://example.com",
      },
    ]);

    const stamps = builder.div.querySelectorAll(".stampAnnotation");
    expect(stamps).toHaveLength(1);
    expect(stamps[0].textContent).toBe("side-0");
    expect(builder.div.querySelector(".linkAnnotation")).not.toBe(null);
  });
});
