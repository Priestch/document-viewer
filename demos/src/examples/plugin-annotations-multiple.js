import { createViewerApp, AnnotationElement } from "@document-kits/viewer";
import "@document-kits/viewer/viewer.css";

// Two viewers, two plugins: each side registers the SAME annotation type
// with a DIFFERENT element class, so the demo exercises both halves of the
// multi-instance isolation — per-viewer annotation data (left-N / right-N,
// N = 0-based page index) and per-viewer element classes ([L]/[R] prefixes
// stamped by each side's own class).
const STAMP_TYPE = "side-stamp";

class LeftStampElement extends AnnotationElement {
  constructor(parameters) {
    super(parameters, { isRenderable: true, ignoreBorder: true });
  }

  render() {
    this.container.classList.add("stampAnnotation");
    this.container.style.backgroundColor = "rgba(76, 175, 80, 0.5)";
    this.container.style.display = "flex";
    this.container.style.alignItems = "center";
    this.container.style.justifyContent = "center";
    this.container.style.fontSize = "14px";
    this.container.style.fontWeight = "bold";
    this.container.style.color = "#333";
    this.container.textContent = `[L] ${this.data.label}`;
    return this.container;
  }
}

class RightStampElement extends AnnotationElement {
  constructor(parameters) {
    super(parameters, { isRenderable: true, ignoreBorder: true });
  }

  render() {
    this.container.classList.add("stampAnnotation");
    this.container.style.backgroundColor = "rgba(33, 150, 243, 0.5)";
    this.container.style.display = "flex";
    this.container.style.alignItems = "center";
    this.container.style.justifyContent = "center";
    this.container.style.fontSize = "14px";
    this.container.style.fontWeight = "bold";
    this.container.style.color = "#333";
    this.container.textContent = `[R] ${this.data.label}`;
    return this.container;
  }
}

function stampPlugin(side, ElementClass) {
  return {
    name: `${side}-annotations`,
    annotationTypes: { [STAMP_TYPE]: ElementClass },
    getAnnotations(pageIndex) {
      return Promise.resolve([
        {
          annotationType: STAMP_TYPE,
          id: `${side}-stamp-${pageIndex}`,
          rect: [180, 400, 430, 470],
          label: `${side}-${pageIndex}`,
          borderStyle: { width: 0 },
        },
      ]);
    },
  };
}

const appOptions = {
  src: "./document-viewer/web/compressed.tracemonkey-pldi-09.pdf",
  resourcePath: "./document-viewer",
  disableCORSCheck: true,
  disableAutoSetTitle: true,
};

function injectApps(el1, el2) {
  const app1 = createViewerApp({
    parent: el1,
    ...appOptions,
    plugins: [stampPlugin("left", LeftStampElement)],
  });
  const app2 = createViewerApp({
    parent: el2,
    ...appOptions,
    plugins: [stampPlugin("right", RightStampElement)],
  });
  return [app1, app2];
}

export { injectApps };
