import { defineConfig } from "@rstest/core";

export default defineConfig({
  // Browser-like globals for the DOM-surgery tests (viewer template,
  // shell chrome). Note: include/testEnvironment are top-level rstest keys.
  testEnvironment: "happy-dom",
  // DOM-level chrome tests (shell + viewer); packages/epub-engine/test/*.mjs
  // are node:test suites (run via node --test) and must not be picked up here.
  include: ["packages/{shell,document-viewer}/test/**/*.test.{js,ts}"],
  resolve: {
    alias: {
      // The viewer build's webpack alias (bin/gulpfile.template.js points
      // pdfjs-lib at the package barrel src/pdf_js/index.js) — mirrored here
      // by a lean stand-in, because the real barrel re-exports display/api.js
      // whose import-time worker setup needs the build preprocessor symbol
      // PDFJSDev (undefined under rstest). See test/pdfjs_lib.js.
      "pdfjs-lib": new URL("./packages/document-viewer/test/pdfjs_lib.js", import.meta.url)
        .pathname,
    },
  },
});
