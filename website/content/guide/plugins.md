---
title: Plugins & Multi-Instance Isolation
description: Extend the PDF viewer with custom annotation layers, lifecycle hooks, and multiple isolated instances on the same page.
order: 6
---

`createViewerApp` supports a per-instance `plugins` array managed by `PluginManager`. Each viewer instance owns its own `PluginManager` and `AnnotationLayer` registry, so two viewers on the same page can register the same custom annotation type with completely different element classes and data without colliding.

## Writing a Custom Annotation Plugin

```ts
import { createViewerApp, AnnotationElement } from "@document-kits/viewer";
import "@document-kits/viewer/viewer.css";

class StampElement extends AnnotationElement {
  constructor(parameters) {
    super(parameters, { isRenderable: true, ignoreBorder: true });
  }

  render() {
    this.container.classList.add("stampAnnotation");
    this.container.textContent = this.data.label || "STAMP";
    return this.container;
  }
}

const stampPlugin = {
  name: "custom-stamps",
  annotationTypes: {
    "custom-stamp": StampElement,
  },
  getAnnotations: async (pageIndex) => [
    {
      annotationType: "custom-stamp",
      id: `stamp-${pageIndex}`,
      rect: [50, 700, 200, 740],
      label: `Page ${pageIndex + 1}`,
      borderStyle: { width: 0 },
    },
  ],
  onInit(app) {
    console.log("Viewer initialized", app);
  },
};

createViewerApp({
  parent: document.getElementById("viewer")!,
  src: "/document.pdf",
  resourcePath: "/document-viewer",
  plugins: [stampPlugin],
});
```

Try the live [Plugins & Isolation Demo](/demos/plugins) and [Multi-Instance Demo](/demos/multi-instance).
