import {
  AnnotationLayer,
  StampAnnotationElement,
} from "../pdf.js/src/display/annotation_layer.js";
import { DOMSVGFactory } from "../pdf.js/src/display/svg_factory.js";
import { AnnotationLayerBuilder } from "../pdf.js/web/annotation_layer_builder.js";

const AnnotationElement = Object.getPrototypeOf(StampAnnotationElement);
const _svgFactory = new DOMSVGFactory();
const _customTypes = new Map();

/**
 * Register a custom annotation element class.
 * @param {string|number} typeName
 * @param {typeof AnnotationElement} ElementClass
 */
function registerAnnotationType(typeName, ElementClass) {
  _customTypes.set(typeName, ElementClass);
}

// pdf.js instantiates AnnotationLayerBuilder and AnnotationLayer deep inside
// PDFPageView with no injection point, so the prototype patches below must
// recover the owning viewer from what their instances carry: a builder
// stores the per-app EventBus (created in default_app.js
// `_initializeViewerComponents`) and a layer stores its PDFPageProxy — both
// 1:1 with the viewer app. Keying by those keeps each viewer routed to its
// own plugin manager even with several viewers on one page; module-level
// "active" state cannot — the latest viewer would own every page's
// annotations and element classes.
const _eventBusToPluginManager = new WeakMap();
const _pdfPageToPluginManager = new WeakMap();

// In-flight state of the getAnnotations patch below, keyed by pdfPage.
const _pdfPagePatchState = new WeakMap();

// Rendered custom elements per layer. pdf.js rebuilds the layer DOM on
// inferred-link injection and on editor updates (#addElementsToDOM ends in
// div.replaceChildren()) and re-adds only its own #elements — custom
// elements, which the render patch appends directly, would be wiped. Keep
// them here and re-append after each rebuild.
const _layerCustomElements = new WeakMap();

function _reappendCustomElements(layer) {
  const customs = _layerCustomElements.get(layer);
  if (customs?.length) {
    layer.div.append(...customs);
  }
}

const _originalAddLinkAnnotations = AnnotationLayer.prototype.addLinkAnnotations;
AnnotationLayer.prototype.addLinkAnnotations = async function (annotations) {
  try {
    return await _originalAddLinkAnnotations.call(this, annotations);
  } finally {
    _reappendCustomElements(this);
  }
};

const _originalUpdateFakeAnnotations = AnnotationLayer.prototype.updateFakeAnnotations;
AnnotationLayer.prototype.updateFakeAnnotations = function (editors) {
  try {
    return _originalUpdateFakeAnnotations.call(this, editors);
  } finally {
    _reappendCustomElements(this);
  }
};

const _originalLayerRender = AnnotationLayer.prototype.render;
AnnotationLayer.prototype.render = async function (params) {
  // Element classes resolve per viewer: the page's plugin-manager registry
  // first (a viewer's plugins may shadow a type name that another viewer
  // registered), the global registerAnnotationType registry as the
  // viewer-independent fallback.
  const pluginManager = this.page ? _pdfPageToPluginManager.get(this.page) : null;
  const resolveElementClass = (type) =>
    pluginManager?.getAnnotationElementClass(type) ?? _customTypes.get(type);

  const builtIn = [];
  const custom = [];

  for (const data of params.annotations) {
    if (resolveElementClass(data.annotationType)) {
      custom.push(data);
    } else {
      builtIn.push(data);
    }
  }

  await _originalLayerRender.call(this, { ...params, annotations: builtIn });

  const renderedCustoms = [];
  for (const data of custom) {
    const ElementClass = resolveElementClass(data.annotationType);
    if (!ElementClass) continue;

    const element = new ElementClass({
      data,
      layer: this.div,
      linkService: params.linkService,
      downloadManager: params.downloadManager,
      imageResourcesPath: params.imageResourcesPath || "",
      renderForms: params.renderForms !== false,
      svgFactory: _svgFactory,
      annotationStorage: params.annotationStorage,
      enableScripting: params.enableScripting,
      hasJSActions: params.hasJSActions,
      fieldObjects: params.fieldObjects,
      parent: this,
      elements: null,
    });

    if (element.isRenderable) {
      const rendered = element.render();
      if (data.hidden) rendered.style.visibility = "hidden";
      this.div.append(rendered);
      renderedCustoms.push(rendered);
    }
  }
  _layerCustomElements.set(this, renderedCustoms);
};

const _originalBuilderRender = AnnotationLayerBuilder.prototype.render;
AnnotationLayerBuilder.prototype.render = async function (params) {
  const pluginManager = _eventBusToPluginManager.get(this._eventBus);
  if (!pluginManager) {
    return _originalBuilderRender.call(this, params);
  }

  const pdfPage = this.pdfPage;
  // Route the layer patch's element-class lookups to this viewer's plugins.
  _pdfPageToPluginManager.set(pdfPage, pluginManager);

  // Swap in a getAnnotations that merges plugin annotations. Renders on the
  // same page can overlap (a zoom cancels a render whose plugin fetch is
  // still in flight and starts a new builder render before the old one
  // settles — pdf_page_view cancelRendering nulls the builder), so the swap
  // is depth-counted: the first in-flight render installs the patch and the
  // last one to settle restores the pristine function — never a nested
  // patch, never a restore that clobbers a patch a live render depends on.
  let patchState = _pdfPagePatchState.get(pdfPage);
  if (!patchState) {
    const pristine = pdfPage.getAnnotations;
    patchState = {
      builtin: pristine.bind(pdfPage),
      // Restore exactly what was there: an own property back in place, a
      // prototype method by deleting the patch.
      restore: Object.hasOwn(pdfPage, "getAnnotations")
        ? () => (pdfPage.getAnnotations = pristine)
        : () => delete pdfPage.getAnnotations,
      depth: 0,
    };
    _pdfPagePatchState.set(pdfPage, patchState);
  }
  if (patchState.depth === 0) {
    pdfPage.getAnnotations = async function (opts) {
      const [builtin, plugin] = await Promise.all([
        patchState.builtin(opts),
        pluginManager.getAnnotationsForPage(pdfPage._pageIndex, pdfPage),
      ]);
      return builtin.concat(plugin);
    };
  }
  patchState.depth++;

  try {
    return await _originalBuilderRender.call(this, params);
  } finally {
    patchState.depth--;
    if (patchState.depth === 0) {
      patchState.restore();
    }
  }
};

function bindPluginManager(eventBus, manager) {
  _eventBusToPluginManager.set(eventBus, manager);
}

/**
 * Plugin manager for @document-kits/viewer.
 *
 * Plugin interface:
 * {
 *   name: string,
 *   annotationTypes?: { [typeName]: AnnotationElementClass },
 *   getAnnotations?(pageIndex, pdfPage): Promise<AnnotationData[]>,
 *   onInit?(app): void | Promise<void>,
 *   onDocumentLoad?(app): void | Promise<void>,
 *   onDestroy?(app): void,
 * }
 */
class PluginManager {
  #plugins = [];

  #annotationTypes = new Map();

  constructor(plugins = []) {
    for (const plugin of plugins) {
      this.register(plugin);
    }
  }

  register(plugin) {
    if (!plugin.name) {
      throw new Error("Plugin must have a name");
    }
    if (plugin.annotationTypes) {
      for (const [name, Class] of Object.entries(plugin.annotationTypes)) {
        // Per-manager registry, NOT the global one: two viewers may
        // register the same type name with different element classes.
        // registerAnnotationType() stays the viewer-independent fallback.
        this.#annotationTypes.set(name, Class);
      }
    }
    this.#plugins.push(plugin);
  }

  /**
   * Get the element class this viewer's plugins registered for a custom
   * annotation type.
   * @param {string|number} typeName
   * @returns {typeof AnnotationElement | undefined}
   */
  getAnnotationElementClass(typeName) {
    return this.#annotationTypes.get(typeName);
  }

  async getAnnotationsForPage(pageIndex, pdfPage) {
    const results = await Promise.allSettled(
      this.#plugins
        .filter((p) => p.getAnnotations)
        .map((p) => p.getAnnotations(pageIndex, pdfPage))
    );
    const all = [];
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status === "fulfilled" && r.value) {
        all.push(...r.value);
      } else if (r.status === "rejected") {
        const plugin = this.#plugins.filter((p) => p.getAnnotations)[i];
        console.error(`Plugin "${plugin.name}" getAnnotations error:`, r.reason);
      }
    }
    return all;
  }

  async #invokeHook(hookName, app) {
    const applicable = this.#plugins.filter((p) => p[hookName]);
    const results = await Promise.allSettled(
      applicable.map((p) => Promise.resolve(p[hookName](app)))
    );
    for (let i = 0; i < results.length; i++) {
      if (results[i].status === "rejected") {
        console.error(`Plugin "${applicable[i].name}" ${hookName} error:`, results[i].reason);
      }
    }
  }

  initPlugins(app) {
    return this.#invokeHook("onInit", app);
  }

  notifyDocumentLoad(app) {
    return this.#invokeHook("onDocumentLoad", app);
  }

  notifyDestroy(app) {
    return this.#invokeHook("onDestroy", app);
  }
}

export { PluginManager, AnnotationElement, registerAnnotationType, bindPluginManager };
