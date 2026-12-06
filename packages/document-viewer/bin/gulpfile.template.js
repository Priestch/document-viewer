// cwd is pdf.js directory.
const cwd = process.cwd();

const APP_DIR = GENERIC_DIR + "web/component";
const ROOT_DIR = path.resolve(cwd, "..");

function createAppBundle(defines) {
  const viewerOutputName = "index.js";

  const viewerFileConfig = createWebpackConfig(defines, {
    filename: viewerOutputName,
  });
  viewerFileConfig.resolve.alias["pdfjs-lib"] = path.resolve(ROOT_DIR, "src/pdf_js/index.js");

  return gulp
    .src(ROOT_DIR + "/src/index.js")
    .pipe(webpack2Stream(viewerFileConfig))
    .pipe(gulp.dest(APP_DIR));
}

function createLibraryBundle(defines) {
  const viewerOutputName = "app.js";

  const viewerFileConfig = createWebpackConfig(defines, {
    filename: viewerOutputName,
    library: {
      type: "module",
    },
  });
  viewerFileConfig.resolve.alias["pdfjs-lib"] = path.resolve(ROOT_DIR, "src/pdf_js/index.js");

  return gulp.src(ROOT_DIR + "/src/viewer.js").pipe(webpack2Stream(viewerFileConfig));
}

// The MessageHandler re-export consumed by other packages (epub-engine's
// worker RPC) via the `@document-kits/viewer/message-handler.mjs` subpath —
// a small standalone ESM so worker chunks don't pull in the whole app.
function createMessageHandlerBundle(defines) {
  const viewerFileConfig = createWebpackConfig(defines, {
    filename: "message-handler.mjs",
    library: {
      type: "module",
    },
  });
  viewerFileConfig.resolve.alias["pdfjs-lib"] = path.resolve(ROOT_DIR, "src/pdf_js/index.js");

  return gulp.src(ROOT_DIR + "/src/message_handler.js").pipe(webpack2Stream(viewerFileConfig));
}

function copyToDist() {
  const options = { cwd: ROOT_DIR, encoding: false };
  return gulp.src("pdf.js/build/**/*", options).pipe(gulp.dest("dist", options));
}

function buildGenericApp(defines, dir) {
  fs.rmSync(dir, { recursive: true, force: true });

  return ordered([
    createLibraryBundle(defines).pipe(gulp.dest(dir + "build")),
    createMessageHandlerBundle(defines).pipe(gulp.dest(dir + "build")),
    createWorkerBundle(defines).pipe(gulp.dest(dir + "build")),
    createSandboxBundle(defines).pipe(gulp.dest(dir + "build")),
    createWebBundle(defines).pipe(gulp.dest(dir + "web")),
    gulp.src(COMMON_WEB_FILES, { base: "web/", encoding: false }).pipe(gulp.dest(dir + "web")),
    gulp.src("LICENSE", { encoding: false }).pipe(gulp.dest(dir)),
    gulp
      .src(["web/locale/*/viewer.ftl", "web/locale/locale.json"], {
        base: "web/",
        encoding: false,
      })
      .pipe(gulp.dest(dir + "web")),
    createCMapBundle().pipe(gulp.dest(dir + "web/cmaps")),
    createICCBundle().pipe(gulp.dest(dir + "web/iccs")),
    createStandardFontBundle().pipe(gulp.dest(dir + "web/standard_fonts")),
    createWasmBundle().pipe(gulp.dest(dir + "web/wasm")),

    preprocessHTML("web/viewer.html", defines).pipe(gulp.dest(dir + "web")),
    preprocessCSS("web/viewer.css", defines)
      .pipe(
        postcss([
          postcssDirPseudoClass(),
          discardCommentsCSS(),
          postcssNesting(),
          postcssLightDarkFunction({ preserve: true }),
          autoprefixer(AUTOPREFIXER_CONFIG),
        ])
      )
      .pipe(gulp.dest(dir + "web")),

    gulp
      .src("web/compressed.tracemonkey-pldi-09.pdf", { encoding: false })
      .pipe(gulp.dest(dir + "web")),
  ]);
}

function overrideStyle(done) {
  // Concatenation order matters: shell.css (shared chrome tokens) before
  // reader_shell.css (our pdf.js overrides always win last).
  const styles = [
    path.join(ROOT_DIR, "src/assets/viewer.css"),
    path.join(ROOT_DIR, "..", "shell", "src", "shell.css"),
    path.join(ROOT_DIR, "src/assets/reader_shell.css"),
  ].map((file) => fs.readFileSync(file, "utf8"));
  fs.writeFileSync(path.join(ROOT_DIR, "dist/generic/web/viewer.css"), styles.join("\n"));
  done();
}

function cleanLegacyAssets(done) {
  // Prune artifacts of removed skins/experiments from incremental dists
  // (builds only add to dist/, never clean it).
  for (const stale of [
    "dist/generic/web/icons",
    "dist/generic/web/fonts",
    "dist/generic/web/LICENSE-PDFJSKIT",
    "dist/generic/web/LICENSE-INTER.txt",
    "dist/generic/web/images/ui-icons",
  ]) {
    fs.rmSync(path.join(ROOT_DIR, stale), { recursive: true, force: true });
  }
  const imagesDir = path.join(ROOT_DIR, "dist/generic/web/images");
  if (fs.existsSync(imagesDir)) {
    for (const stale of fs.readdirSync(imagesDir)) {
      if (stale.startsWith("gv-")) {
        fs.rmSync(path.join(imagesDir, stale));
      }
    }
  }
  done();
}

// Bundle the sibling workspace packages into pre-built dist ESMs so the
// published package has no workspace:* runtime refs and zero npm deps:
// engine-core/shell become single files, each per-format worker a
// self-contained module (fflate + MessageHandler inlined), and the book
// engines code-split entries that share pipeline chunks — engine-core and
// the worker files stay external, rewritten to dist-relative specifiers.
async function buildUnifiedDist() {
  const { createRequire } = await import("node:module");
  const { pathToFileURL } = await import("node:url");
  const req = createRequire(path.join(ROOT_DIR, "package.json"));

  // Rollup rides along with vite (docs/demos tooling) — borrow the
  // workspace's install instead of adding a dedicated dependency.
  const vitePkg = req.resolve("vite/package.json", {
    paths: [ROOT_DIR, path.join(ROOT_DIR, "pdf.js"), path.join(ROOT_DIR, "..", "..")],
  });
  const rollupPath = req.resolve("rollup", { paths: [path.dirname(vitePkg)] });
  const rollupNamespace = await import(pathToFileURL(rollupPath).href);
  const { rollup } = rollupNamespace.rollup ? rollupNamespace : rollupNamespace.default;
  const esbuildPath = req.resolve("esbuild", { paths: [path.dirname(vitePkg)] });
  const esbuildNamespace = await import(pathToFileURL(esbuildPath).href);
  const esbuild = esbuildNamespace.transform ? esbuildNamespace : esbuildNamespace.default;

  // fflate (resolved from epub-engine's node_modules) is bundled inline into
  // every worker and the books chunks — only its LICENSE is shipped.
  const fflateRoot = fs.realpathSync(
    path.join(ROOT_DIR, "..", "epub-engine", "node_modules", "fflate")
  );

  const distDir = path.join(ROOT_DIR, "dist");

  for (const distName of ["engine", "shell", "books"]) {
    fs.rmSync(path.join(distDir, distName), { recursive: true, force: true });
  }

  // Bare-specifier rewrites for the unified dist. `externalEngineCore` /
  // `externalWorkers` keep engine-core and the per-format worker entry
  // files as runtime imports (relative to dist/books/*) instead of
  // bundling them in; fflate and message-handler always bundle inline.
  const createResolvePlugin = ({ externalEngineCore, externalWorkers }) => ({
    name: "dk-unified-dist",
    resolveId(source) {
      if (source === "fflate") {
        return path.join(fflateRoot, "esm", "browser.js");
      }
      if (source === "@document-kits/viewer/message-handler.mjs") {
        return path.join(distDir, "generic", "build", "message-handler.mjs");
      }
      if (externalEngineCore && source === "@document-kits/engine-core") {
        return { id: "../engine/index.js", external: true };
      }
      // Only the worker ENTRIES (…-worker.js) go external; helper modules
      // under worker/ (compat.js, host.js, …) bundle into their parent.
      const workerEntry = externalWorkers
        ? source.match(/^\.{1,2}\/worker\/([\w-]+-worker\.js)$/)
        : null;
      if (workerEntry) {
        return { id: "./worker/" + workerEntry[1], external: true };
      }
      return null;
    },
  });

  // Single-file engine-core and shell ESMs (both are dependency-free
  // sources; JSDoc typedef references to engine-core are comments, not
  // imports, so nothing needs externalizing here).
  for (const [pkg, distName] of [
    ["engine-core", "engine"],
    ["shell", "shell"],
  ]) {
    const bundle = await rollup({
      input: path.join(ROOT_DIR, "..", pkg, "src", "index.js"),
      plugins: [createResolvePlugin({ externalEngineCore: false, externalWorkers: false })],
    });
    await bundle.write({ file: path.join(distDir, distName, "index.js"), format: "es" });
    await bundle.close();
  }
  fs.copyFileSync(
    path.join(ROOT_DIR, "..", "shell", "src", "shell.css"),
    path.join(distDir, "shell", "shell.css")
  );

  // Standalone per-format workers: one self-contained ES module each, so a
  // worker spin-up never pulls another format's parsers or the app bundle.
  const workerSrcDir = path.join(ROOT_DIR, "..", "epub-engine", "src", "worker");

  // Minified worker sources kept around for the engine chunks below: they get
  // inlined as Blob Workers so Vite's optimizeDeps can pre-bundle the engines
  // without chasing `new URL(…, import.meta.url)` worker refs outside dist.
  const minifiedWorkers = new Map();

  for (const name of [
    "epub-worker.js",
    "cbz-worker.js",
    "fb2-worker.js",
    "mobi-worker.js",
    "book-worker.js",
  ]) {
    const bundle = await rollup({
      input: path.join(workerSrcDir, name),
      plugins: [createResolvePlugin({ externalEngineCore: false, externalWorkers: false })],
    });
    const { output } = await bundle.write({
      file: path.join(distDir, "books", "worker", name),
      format: "es",
    });
    await bundle.close();
    const { code } = await esbuild.transform(output[0].code, {
      minify: true,
      format: "esm",
    });
    minifiedWorkers.set(name, code);
  }

  // Code-split book engine entries: shared pipeline modules land in common
  // chunks; engine-core and the worker files resolve at runtime against
  // dist/books/ (../engine/index.js, ./worker/<format>-worker.js).
  const engineSrcDir = path.join(ROOT_DIR, "..", "epub-engine", "src");
  const enginesBundle = await rollup({
    input: {
      epub_engine: path.join(engineSrcDir, "epub_engine.js"),
      cbz_engine: path.join(engineSrcDir, "cbz_engine.js"),
      fb2_engine: path.join(engineSrcDir, "fb2_engine.js"),
      mobi_engine: path.join(engineSrcDir, "mobi_engine.js"),
      index: path.join(engineSrcDir, "index.js"),
    },
    plugins: [
      createResolvePlugin({ externalEngineCore: true, externalWorkers: true }),
      {
        name: "dk-blob-worker-rewrite",
        // Swap `new Worker(new URL("./worker/x", import.meta.url), …)` for a
        // Blob Worker built from the minified standalone worker code — Vite's
        // dep optimizer can't follow import.meta.url workers inside .vite/deps.
        // The `import("./worker/x")` fake-worker fallback stays untouched.
        renderChunk(code) {
          return code.replace(
            /new Worker\(new URL\((['"])\.\/worker\/([\w-]+-worker\.js)\1\s*,\s*import\.meta\.url\)\s*,\s*(\{\s*type\s*:\s*(['"])module\4\s*\})\)/g,
            (match, _oq, workerName, _args, _iq) => {
              const minified = minifiedWorkers.get(workerName);
              if (minified === undefined) {
                throw new Error(`No minified worker found for ${workerName}`);
              }
              return (
                "new Worker(URL.createObjectURL(new Blob([" +
                JSON.stringify(minified) +
                '], { type: "text/javascript" })), { type: "module" })'
              );
            }
          );
        },
      },
    ],
  });
  await enginesBundle.write({
    dir: path.join(distDir, "books"),
    format: "es",
    entryFileNames: "[name].js",
    chunkFileNames: "[name]-[hash].js",
  });
  await enginesBundle.close();

  fs.mkdirSync(path.join(distDir, "books", "vendor"), { recursive: true });
  fs.copyFileSync(
    path.join(fflateRoot, "LICENSE"),
    path.join(distDir, "books", "vendor", "fflate.LICENSE")
  );
}

gulp.task(
  "app",
  gulp.series(
    createBuildNumber,
    "locale",
    function scriptingGeneric() {
      const defines = { ...DEFINES, GENERIC: true };
      return createTemporaryScriptingBundle(defines);
    },
    function createGeneric() {
      console.log();
      console.log("### Creating generic document viewer");
      const defines = { ...DEFINES, GENERIC: true };

      return buildGenericApp(defines, GENERIC_DIR);
    },
    copyToDist,
    overrideStyle,
    cleanLegacyAssets,
    buildUnifiedDist
  )
);
