// Lean `pdfjs-lib` stand-in for tests.
//
// The real alias target used by the viewer build (bin/gulpfile.template.js →
// src/pdf_js/index.js) re-exports display/api.js, whose import-time worker
// setup (the `static {}` block on PDFWorker) evaluates the build preprocessor
// symbol PDFJSDev, which does not exist under rstest. Tests only need the
// handful of names that viewer src files import from "pdfjs-lib"
// (app_shell.js, web/annotation_layer_builder.js) — re-export them from the
// real modules instead.
export {
  AnnotationEditorParamsType,
  AnnotationEditorType,
  AnnotationType,
  Util,
} from "../pdf.js/src/shared/util.js";
export { AnnotationLayer } from "../pdf.js/src/display/annotation_layer.js";
export { setLayerDimensions } from "../pdf.js/src/display/display_utils.js";
