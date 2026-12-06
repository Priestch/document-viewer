#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";

const ROOT_DIR = process.cwd();

function parseArgs(argv) {
  const options = {
    distDir: "packages/document-viewer/dist/generic",
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--dist-dir":
        options.distDir = argv[++i] ?? options.distDir;
        break;
      case "--help":
      case "-h":
        options.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function printHelp() {
  console.log(`Usage: pnpm pdfjs:smoke [options]

Options:
  --dist-dir <path>   Dist directory to inspect (default: packages/document-viewer/dist/generic)
  --help              Show this help
`);
}

function exists(filePath) {
  return fs.existsSync(filePath);
}

function checkFileContains(filePath, needle) {
  const content = fs.readFileSync(filePath, "utf-8");
  return content.includes(needle);
}

function runSmoke(options) {
  const distDir = path.resolve(ROOT_DIR, options.distDir);
  const buildDir = path.join(distDir, "build");
  const webDir = path.join(distDir, "web");

  const checks = [
    {
      name: "dist/generic/build/app.js exists",
      ok: exists(path.join(buildDir, "app.js")),
      detail: path.join(buildDir, "app.js"),
    },
    {
      name: "dist/generic/build/pdf.worker.mjs exists",
      ok: exists(path.join(buildDir, "pdf.worker.mjs")),
      detail: path.join(buildDir, "pdf.worker.mjs"),
    },
    {
      name: "dist/generic/build/pdf.sandbox.mjs exists",
      ok: exists(path.join(buildDir, "pdf.sandbox.mjs")),
      detail: path.join(buildDir, "pdf.sandbox.mjs"),
    },
    {
      name: "dist/generic/web/viewer.mjs exists",
      ok: exists(path.join(webDir, "viewer.mjs")),
      detail: path.join(webDir, "viewer.mjs"),
    },
    {
      name: "dist/generic/web/viewer.html exists",
      ok: exists(path.join(webDir, "viewer.html")),
      detail: path.join(webDir, "viewer.html"),
    },
    {
      name: "dist/generic/web/compressed.tracemonkey-pldi-09.pdf exists",
      ok: exists(path.join(webDir, "compressed.tracemonkey-pldi-09.pdf")),
      detail: path.join(webDir, "compressed.tracemonkey-pldi-09.pdf"),
    },
  ];

  const appBundlePath = path.join(buildDir, "app.js");
  const viewerHtmlPath = path.join(webDir, "viewer.html");
  const viewerCssPath = path.join(webDir, "viewer.css");

  checks.push({
    // Chrome layering since the @document-kits/shell split: the shared
    // package's tokens/classes (dk-shell, @container dk-shell) concatenated
    // BEFORE the pdf.js-template-specific reader_shell.css overrides.
    name: "viewer.css includes the shared shell chrome and pdf.js-specific overrides",
    ok:
      exists(viewerCssPath) &&
      checkFileContains(viewerCssPath, ".dk-shell") &&
      checkFileContains(viewerCssPath, "@container dk-shell") &&
      checkFileContains(viewerCssPath, ".reader-shell"),
    detail: "expected shell.css + reader_shell.css appended to the native stylesheet",
  });

  // Legacy vendored PdfJsKit skin must stay removed, and all relative asset
  // URLs referenced in viewer.css must exist in dist/generic/web/.
  if (exists(viewerCssPath)) {
    const viewerCssContents = fs.readFileSync(viewerCssPath, "utf-8");
    const noLegacyRefs =
      !viewerCssContents.includes(".viewer-skin") &&
      !viewerCssContents.includes("InterVariable") &&
      !exists(path.join(webDir, "icons")) &&
      !exists(path.join(webDir, "fonts"));
    const missing = [];
    for (const m of viewerCssContents.matchAll(
      /url\(["']?((?:images|icons|fonts)\/[\w/.-]+\.(?:svg|woff2|png|gif|webp))["']?\)/g
    )) {
      if (!exists(path.join(webDir, m[1]))) {
        missing.push(m[1]);
      }
    }
    checks.push({
      name: "PdfJsKit assets removed and viewer.css relative assets resolve",
      ok: noLegacyRefs && missing.length === 0,
      detail: !noLegacyRefs
        ? "found legacy .viewer-skin, InterVariable, icons/, or fonts/ artifacts"
        : missing.length
        ? `missing assets referenced by viewer.css: ${missing.join(", ")}`
        : undefined,
    });
  }

  if (exists(appBundlePath)) {
    checks.push(
      {
        name: "app.js exports createViewerApp",
        ok: checkFileContains(appBundlePath, "createViewerApp"),
        detail: "expected createViewerApp symbol in app bundle",
      },
      {
        // Strict format isolation: the PDF app bundle must not contain any
        // book-engine or book-worker code — those live in their own
        // dist/books/* chunks, loaded only when the matching format opens.
        name: "app.js contains zero cross-format engine/worker identifiers",
        ok: !CROSS_FORMAT_PATTERN.test(fs.readFileSync(appBundlePath, "utf-8")),
        detail: `expected no book-engine/worker identifiers in app bundle (matched ${CROSS_FORMAT_PATTERN})`,
      },
      {
        // The generic chrome (header/title/theme) now comes from the bundled
        // @document-kits/shell modules; only the pdf.js template surgery
        // (toolbar regrouping, Tools toggle) stays in reader_shell.js.
        name: "app.js bundles the shared shell chrome and pdf.js template surgery",
        ok:
          checkFileContains(appBundlePath, "dk-shell-title") &&
          checkFileContains(appBundlePath, "dkTheme") &&
          checkFileContains(appBundlePath, "dk-shell-menu-toggle") &&
          checkFileContains(appBundlePath, "dk-shell-search") &&
          checkFileContains(appBundlePath, "dk-find-opts-btn"),
        detail: "expected the bundled shell modules + decorated template in the viewer bundle",
      },
      {
        name: "app.js contains dynamic _openFileInput usage",
        ok: checkFileContains(appBundlePath, "_openFileInput"),
        detail: "expected dynamic file input handling",
      },
      {
        name: "app.js includes highlight thickness binding",
        ok: checkFileContains(appBundlePath, "editorFreeHighlightThickness"),
        detail: "expected highlight thickness UI binding",
      },
      {
        name: "app.js includes highlight show-all binding",
        ok: checkFileContains(appBundlePath, "editorHighlightShowAll"),
        detail: "expected highlight visibility UI binding",
      },
      {
        name: "app.js does not rely on globalThis.pdfjsLib bridge",
        ok: !checkFileContains(appBundlePath, "globalThis.pdfjsLib"),
        detail: "global bridge is a known runtime regression risk",
      }
    );
  }

  if (exists(viewerHtmlPath)) {
    checks.push(
      {
        name: "viewer.html contains highlight thickness control",
        ok: checkFileContains(viewerHtmlPath, "editorFreeHighlightThickness"),
        detail: "expected highlight thickness control in template",
      },
      {
        name: "viewer.html contains highlight show-all toggle",
        ok: checkFileContains(viewerHtmlPath, "editorHighlightShowAll"),
        detail: "expected highlight visibility toggle in template",
      },
      {
        name: "viewer.html no longer contains static file input",
        ok: !checkFileContains(viewerHtmlPath, 'data-dom-id="fileInput"'),
        detail: "expected dynamic file input only",
      }
    );
  }

  checks.push(...runContractChecks());
  checks.push(...runUnifiedPackageChecks());

  return checks;
}

// Cross-format identifiers that must never appear in the PDF app bundle or
// in the epub engine's static import graph: engines/workers are isolated
// per format, and books must never drag in the pdf.js app or worker.
const CROSS_FORMAT_PATTERN =
  /\b(?:createEpubEngine|createMobiEngine|createCbzEngine|createFb2Engine|createBookEngine|epub-worker\.js|mobi-worker\.js|cbz-worker\.js|fb2-worker\.js)\b/;

const ISOLATION_PATH_PATTERN =
  /(?:^|\/)(?:cbz|fb2|mobi)(?:_engine|-worker|\.js)|app\.js|pdf\.worker/;

// The other formats' parser entry points — bundling any single format must
// never pull these in.
const WORKER_ISOLATION_PATTERN = /\b(?:assembleCbzBook|assembleFB2Book|prepareMobi)\b/;

// Identifiers that must not appear in ANY file reachable from
// dist/books/epub_engine.js: the other formats' parsers and engine
// factories, plus the pdf worker. The code-split build names shared chunks
// `index-<hash>.js`, so smuggled cross-format code would only be visible as
// its exported identifiers — scan contents, not just file paths.
const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const EPUB_GRAPH_FORBIDDEN_PATTERN =
  /\b(?:assembleCbzBook|assembleFB2Book|prepareMobi|createCbzEngine|createFb2Engine|createMobiEngine)\b|pdf\.worker/;

// Unified-package smoke: @document-kits/viewer must be self-contained (no
// workspace deps), expose the per-format subpaths, and build the matching
// dist files. Only runs against a built dist.
function runUnifiedPackageChecks() {
  const checks = [];
  const pkgDir = path.join(ROOT_DIR, "packages/document-viewer");
  const pkgJsonPath = path.join(pkgDir, "package.json");
  if (!exists(pkgJsonPath)) {
    return checks;
  }
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf-8"));

  const workspaceDeps = Object.entries(pkg.dependencies ?? {}).filter(([, range]) =>
    String(range).startsWith("workspace:")
  );
  const requiredExports = [
    "./pdf",
    "./engine",
    "./shell",
    "./shell.css",
    "./epub",
    "./cbz",
    "./fb2",
    "./mobi",
    "./books",
  ];
  const missingExports = requiredExports.filter((subpath) => !pkg.exports?.[subpath]);
  checks.push({
    name: "package.json has no workspace deps and exposes the unified subpaths",
    ok: workspaceDeps.length === 0 && missingExports.length === 0,
    detail: workspaceDeps.length
      ? `workspace dependencies remain: ${workspaceDeps.map(([n]) => n).join(", ")}`
      : missingExports.length
      ? `missing exports: ${missingExports.join(", ")}`
      : undefined,
  });

  const distDir = path.join(pkgDir, "dist");
  if (!exists(distDir)) {
    return checks;
  }

  const requiredDistFiles = [
    "engine/index.js",
    "shell/index.js",
    "shell/shell.css",
    "books/epub_engine.js",
    "books/cbz_engine.js",
    "books/fb2_engine.js",
    "books/mobi_engine.js",
    "books/index.js",
    "books/worker/epub-worker.js",
    "books/worker/cbz-worker.js",
    "books/worker/fb2-worker.js",
    "books/worker/mobi-worker.js",
  ];
  const missingDistFiles = requiredDistFiles.filter((f) => !exists(path.join(distDir, f)));
  checks.push({
    name: "dist exposes engine/shell/books entry points and per-format workers",
    ok: missingDistFiles.length === 0,
    detail: missingDistFiles.length
      ? `missing dist files: ${missingDistFiles.join(", ")}`
      : undefined,
  });

  const appPath = path.join(distDir, "generic/build/app.js");
  if (exists(appPath)) {
    const appCode = fs.readFileSync(appPath, "utf-8");
    const match = appCode.match(CROSS_FORMAT_PATTERN);
    checks.push({
      name: "pdf app bundle contains no book engines or book workers",
      ok: !match,
      detail: match ? `unexpected cross-format identifier in app.js: ${match[0]}` : undefined,
    });
  }

  // The standalone epub worker is one self-contained ES module: fflate and
  // the MessageHandler are bundled inline (zero relative imports) and none
  // of the other formats' parsers ride along.
  const epubWorkerPath = path.join(distDir, "books/worker/epub-worker.js");
  if (exists(epubWorkerPath)) {
    const workerCode = fs.readFileSync(epubWorkerPath, "utf-8");
    const relativeImports = [
      ...workerCode.matchAll(/(?:from|import)\s*(["'])(\.{1,2}\/[^"']+)\1/g),
    ].map((m) => m[2]);
    const crossFormat = workerCode.match(WORKER_ISOLATION_PATTERN);
    checks.push({
      name: "epub worker bundle is self-contained (no imports, no cross-format parsers)",
      ok: relativeImports.length === 0 && !crossFormat,
      detail: relativeImports.length
        ? `relative imports survived in the standalone worker: ${relativeImports.join(", ")}`
        : crossFormat
        ? `cross-format parser reference in epub worker: ${crossFormat[0]}`
        : undefined,
    });
  }

  // Strict format isolation: walking static ESM imports from the epub
  // engine (plus its worker file, referenced as a string) must never reach
  // cbz/fb2/mobi code, the pdf.js app bundle, or the pdf worker. Paths AND
  // contents are checked: a shared chunk (`index-<hash>.js`) that smuggled
  // cross-format code in would betray itself by its identifiers.
  const epubEnginePath = path.join(distDir, "books/epub_engine.js");
  if (exists(epubEnginePath)) {
    const graph = collectStaticImportGraph(epubEnginePath);
    const offenders = [...graph].filter((file) =>
      ISOLATION_PATH_PATTERN.test(path.relative(distDir, file).split(path.sep).join("/"))
    );
    const contaminated = [...graph].filter((file) =>
      EPUB_GRAPH_FORBIDDEN_PATTERN.test(stripComments(fs.readFileSync(file, "utf-8")))
    );
    checks.push({
      name: "epub engine static import graph is isolated from other formats and pdf",
      ok: offenders.length === 0 && contaminated.length === 0,
      detail: offenders.length
        ? `cross-format modules reached from epub_engine.js: ${offenders
            .map((f) => path.relative(ROOT_DIR, f))
            .join(", ")}`
        : contaminated.length
        ? `forbidden identifiers reached from epub_engine.js in: ${contaminated
            .map((f) => path.relative(ROOT_DIR, f))
            .join(", ")}`
        : undefined,
    });
  }

  return checks;
}

// Walks static ESM imports (import ... from / bare import "...") starting
// at entry, plus worker scripts referenced via string literals (the engines
// spin workers up with new Worker(new URL("./worker/x-worker.js", ...))).
function collectStaticImportGraph(entryPath) {
  const seen = new Set();
  const resolveSpec = (fromFile, spec) => {
    for (const candidate of [spec, `${spec}.js`, `${spec}.mjs`]) {
      const resolved = path.resolve(path.dirname(fromFile), candidate);
      if (exists(resolved) && fs.statSync(resolved).isFile()) {
        return resolved;
      }
    }
    return null; // bare package specifiers and misses are skipped
  };
  const stack = [entryPath];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    const content = fs.readFileSync(file, "utf-8");
    const specifiers = [
      ...content.matchAll(/(?:from|import)\s*(["'])(\.{1,2}\/[^"']+)\1/g),
      ...content.matchAll(/(["'])(\.{1,2}\/[^"']*worker\/[\w-]+(?:-worker)?\.js)\1/g),
    ];
    for (const match of specifiers) {
      const resolved = resolveSpec(file, match[2]);
      if (resolved) {
        stack.push(resolved);
      }
    }
  }
  return seen;
}

// Identifiers that bin/gulpfile.template.js relies on from the upstream
// gulpfile scope (textually concatenated into gulpfile.custom.mjs). If
// upstream renames any of these, the build breaks with cryptic errors —
// fail loudly here instead.
const TEMPLATE_UPSTREAM_IDENTIFIERS = [
  "GENERIC_DIR",
  "DEFINES",
  "COMMON_WEB_FILES",
  "AUTOPREFIXER_CONFIG",
  "createWebpackConfig",
  "webpack2Stream",
  "ordered",
  "createBuildNumber",
  "createTemporaryScriptingBundle",
  "createWorkerBundle",
  "createSandboxBundle",
  "createWebBundle",
  "createCMapBundle",
  "createICCBundle",
  "createStandardFontBundle",
  "createWasmBundle",
  "preprocessHTML",
  "preprocessCSS",
  "postcssDirPseudoClass",
  "discardCommentsCSS",
  "postcssNesting",
  "postcssLightDarkFunction",
  "autoprefixer",
];

function runContractChecks() {
  const checks = [];
  const gulpfilePath = path.join(ROOT_DIR, "packages/document-viewer/pdf.js/gulpfile.mjs");
  const templatePath = path.join(ROOT_DIR, "packages/document-viewer/bin/gulpfile.template.js");

  if (!exists(gulpfilePath) || !exists(templatePath)) {
    checks.push({
      name: "gulpfile template contract (files present)",
      ok: false,
      detail: `missing ${gulpfilePath} or ${templatePath}`,
    });
    return checks;
  }

  const gulpfile = fs.readFileSync(gulpfilePath, "utf-8");
  const missing = TEMPLATE_UPSTREAM_IDENTIFIERS.filter(
    (id) => !new RegExp(`\\b${id}\\b`).test(gulpfile)
  );
  checks.push({
    name: "gulpfile template upstream identifiers exist",
    ok: missing.length === 0,
    detail: missing.length
      ? `bin/gulpfile.template.js depends on identifiers no longer present in pdf.js/gulpfile.mjs: ${missing.join(
          ", "
        )}`
      : undefined,
  });

  // src/assets/viewer.css fully REPLACES the upstream compiled CSS in dist
  // (gulp task overrideStyle). It must be regenerated from
  // pdf.js/build/generic/web/viewer.css on every upgrade — a stale copy
  // silently drops icon rules and layout selectors (upstream moved from
  // class-based to id-based icon selectors; a stale override left every
  // toolbar icon blank on 2026-10-11).
  const overrideCssPath = path.join(ROOT_DIR, "packages/document-viewer/src/assets/viewer.css");
  const compiledCssPath = path.join(
    ROOT_DIR,
    "packages/document-viewer/pdf.js/build/generic/web/viewer.css"
  );
  if (exists(compiledCssPath)) {
    const templatePath = path.join(ROOT_DIR, "packages/document-viewer/src/viewer_template.js");
    const templateIds = exists(templatePath)
      ? [...fs.readFileSync(templatePath, "utf-8").matchAll(/data-dom-id="([^"]+)"/g)].map(
          (m) => m[1]
        )
      : [];
    // Only icon rules whose id still exists in the template are required:
    // upstream keeps dead legacy rules around (e.g. #viewThumbnail::before
    // at v5.7.284, where the sidebar buttons were replaced by the views
    // manager menus) — those never match our DOM either way.
    const iconSelectors = [
      ...fs.readFileSync(compiledCssPath, "utf-8").matchAll(/#([A-Za-z][\w-]*)::before\s*\{/g),
    ]
      .map((m) => m[1])
      .filter((id) => templateIds.includes(id));
    const overrideCss = fs.readFileSync(overrideCssPath, "utf-8");
    const missingIcons = iconSelectors.filter(
      (id) => !overrideCss.includes(`[data-dom-id="${id}"]`)
    );
    checks.push({
      name: "override viewer.css covers upstream icon selectors",
      ok: missingIcons.length === 0,
      detail: missingIcons.length
        ? `src/assets/viewer.css is stale — rerun transform:css (pnpm --filter @document-kits/viewer run transform:css); missing icon rules for: ${missingIcons.join(
            ", "
          )}`
        : undefined,
    });
    // Guard the transform itself: any template id still targeted via a bare
    // #id selector in the override CSS matches nothing in the embedded DOM.
    if (templateIds.length) {
      // The :is(#foo, [data-dom-id="foo"]) form is the expected rewrite
      // (it preserves id-level specificity); anything else still targeting
      // a template id via bare #foo never matches the embedded DOM.
      const stripped = overrideCss.replace(
        /:is\(\s*#[\w-]+,\s*\[data-dom-id="[\w-]+"\]\s*\)/g,
        ""
      );
      const bare = templateIds.filter((id) => new RegExp(`#${id}\\b`).test(stripped));
      checks.push({
        name: "override viewer.css rewrites template ids to data-dom-id",
        ok: bare.length === 0,
        detail: bare.length
          ? `these template ids are still targeted with bare #id selectors in src/assets/viewer.css (they never match the embedded DOM): ${bare.join(
              ", "
            )}`
          : undefined,
      });
    }
  }

  // The pdfjs-lib facade must expose exactly the same symbols as the
  // upstream web/pdfjs.js export surface — the webpack alias points web
  // code at our facade, so any drift breaks at runtime.
  const facadePath = path.join(ROOT_DIR, "packages/document-viewer/src/pdf_js/index.js");
  const upstreamPdfjsPath = path.join(ROOT_DIR, "packages/document-viewer/pdf.js/web/pdfjs.js");
  if (exists(facadePath) && exists(upstreamPdfjsPath)) {
    const exportsOf = (content) =>
      new Set(
        [...content.matchAll(/export\s*\{([^}]*)\}/g)]
          .flatMap((m) => m[1].split(","))
          .map((s) =>
            s
              .trim()
              .split(/\s+as\s+/)
              .pop()
          )
          .filter(Boolean)
      );
    const facadeExports = exportsOf(fs.readFileSync(facadePath, "utf-8"));
    const upstreamExports = exportsOf(fs.readFileSync(upstreamPdfjsPath, "utf-8"));
    const missingFromFacade = [...upstreamExports].filter((name) => !facadeExports.has(name));
    const extraInFacade = [...facadeExports].filter((name) => !upstreamExports.has(name));
    checks.push({
      name: "pdfjs-lib facade matches upstream web/pdfjs.js exports",
      ok: missingFromFacade.length === 0 && extraInFacade.length === 0,
      detail:
        missingFromFacade.length || extraInFacade.length
          ? `missing: [${missingFromFacade.join(", ")}] extra: [${extraInFacade.join(", ")}]`
          : undefined,
    });
  }

  return checks;
}

function printResults(checks) {
  for (const item of checks) {
    const label = item.ok ? "PASS" : "FAIL";
    console.log(`[${label}] ${item.name}`);
    if (!item.ok) {
      console.log(`       ${item.detail}`);
    }
  }
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      printHelp();
      return;
    }

    const checks = runSmoke(options);
    printResults(checks);

    const failed = checks.filter((item) => !item.ok);
    if (failed.length > 0) {
      console.error(`\nSmoke checks failed: ${failed.length}`);
      process.exit(1);
    }

    console.log(`\nSmoke checks passed: ${checks.length}`);
  } catch (error) {
    console.error(`[error] ${error.message}`);
    process.exit(1);
  }
}

main();
