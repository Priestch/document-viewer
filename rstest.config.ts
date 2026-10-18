import { defineConfig } from "@rstest/core";

export default defineConfig({
  // Browser-like globals for the DOM-surgery tests (viewer template,
  // shell chrome). Note: include/testEnvironment are top-level rstest keys.
  testEnvironment: "happy-dom",
  // DOM-level chrome tests (shell + viewer); packages/epub-engine/test/*.mjs
  // are node:test suites (run via node --test) and must not be picked up here.
  include: ["packages/{shell,document-viewer}/test/**/*.test.{js,ts}"],
});
