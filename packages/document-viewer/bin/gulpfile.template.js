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

// Vendor sibling workspace sources into dist so the published package has no
// workspace:* runtime refs. Bare workspace specifiers are rewritten to the
// relative dist paths baked in below.
function copyUnifiedDist(done) {
  const distDir = path.join(ROOT_DIR, "dist");

  const specifiers = [
    ["engine-core", ".js", "engine", () => []],
    ["shell", [".js", ".css"], "shell", () => []],
    [
      "epub-engine",
      ".js",
      "books",
      (file) => {
        const rewrites = [];
        const rel = path.relative(path.join(distDir, "books"), file);
        switch (rel.split(path.sep).join("/")) {
          case "index.js":
            rewrites.push(['"@document-kits/engine-core"', '"../engine/index.js"']);
            break;
          case "worker_backend.js":
            rewrites.push([
              '"@document-kits/viewer/message-handler.mjs"',
              '"../generic/build/message-handler.mjs"',
            ]);
            break;
          case "worker/host.js":
          case "worker/book-worker.js":
            rewrites.push([
              '"@document-kits/viewer/message-handler.mjs"',
              '"../../generic/build/message-handler.mjs"',
            ]);
            break;
        }
        // Any bare "fflate" import maps to the vendored copy, whatever the file.
        const vendorRel = path
          .relative(path.dirname(file), path.join(distDir, "books", "vendor", "fflate.js"))
          .split(path.sep)
          .join("/");
        const vendorSpec = vendorRel.startsWith(".") ? vendorRel : `./${vendorRel}`;
        rewrites.push(['"fflate"', `"${vendorSpec}"`]);
        return rewrites;
      },
    ],
  ];
  const extensionsByPackage = new Map(specifiers.map(([pkg, exts]) => [pkg, [].concat(exts)]));
  const rewritesByPackage = new Map(specifiers.map(([pkg, , , rewrites]) => [pkg, rewrites]));

  const targets = [];
  for (const [pkg, , distName] of specifiers) {
    const srcDir = path.join(ROOT_DIR, "..", pkg, "src");
    fs.rmSync(path.join(distDir, distName), { recursive: true, force: true });
    for (const file of fs.readdirSync(srcDir, { recursive: true })) {
      const ext = path.extname(file);
      if (!extensionsByPackage.get(pkg).includes(ext)) {
        continue;
      }
      const src = path.join(srcDir, file);
      const dest = path.join(distDir, distName, file);
      targets.push([src, dest, rewritesByPackage.get(pkg).bind(null, dest)]);
    }
  }

  // Vendor fflate (resolved from epub-engine's node_modules) so the published
  // package carries zero runtime npm dependencies.
  const fflateRoot = fs.realpathSync(
    path.join(ROOT_DIR, "..", "epub-engine", "node_modules", "fflate")
  );
  const vendorDir = path.join(distDir, "books", "vendor");
  fs.mkdirSync(vendorDir, { recursive: true });
  fs.copyFileSync(path.join(fflateRoot, "esm", "browser.js"), path.join(vendorDir, "fflate.js"));
  fs.copyFileSync(path.join(fflateRoot, "LICENSE"), path.join(vendorDir, "fflate.LICENSE"));

  fs.mkdirSync(path.join(distDir, "engine"), { recursive: true });
  fs.mkdirSync(path.join(distDir, "shell"), { recursive: true });
  fs.mkdirSync(path.join(distDir, "books"), { recursive: true });
  for (const [src, dest, rewrites] of targets) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    let content = fs.readFileSync(src, "utf8");
    for (const [from, to] of rewrites()) {
      content = content.replaceAll(from, to);
    }
    fs.writeFileSync(dest, content);
  }
  done();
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
    copyUnifiedDist
  )
);
