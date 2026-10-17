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
  // pdfjskit/theme.css (its font longhands must beat shell.css's `font:`
  // shorthand) before reader_shell.css (our overrides always win last).
  const styles = [
    path.join(ROOT_DIR, "src/assets/viewer.css"),
    path.join(ROOT_DIR, "..", "shell", "src", "shell.css"),
    path.join(ROOT_DIR, "src/assets/pdfjskit/theme.css"),
    path.join(ROOT_DIR, "src/assets/reader_shell.css"),
  ].map((file) => fs.readFileSync(file, "utf8"));
  fs.writeFileSync(path.join(ROOT_DIR, "dist/generic/web/viewer.css"), styles.join("\n"));
  done();
}

function copyPdfJsKitAssets(done) {
  // Vendored theme payload: icons + variable font + their licenses. Also
  // prunes what builds never remove: the stale icon experiment that once
  // lived in images/ (unreferenced ui-icons/ + gv-*.svg from a manual port),
  // and icons dropped by a later diet (cpSync only adds).
  fs.rmSync(path.join(ROOT_DIR, "dist/generic/web/icons"), {
    recursive: true,
    force: true,
  });
  fs.cpSync(
    path.join(ROOT_DIR, "src/assets/pdfjskit/icons"),
    path.join(ROOT_DIR, "dist/generic/web/icons"),
    { recursive: true }
  );
  fs.cpSync(
    path.join(ROOT_DIR, "src/assets/pdfjskit/fonts"),
    path.join(ROOT_DIR, "dist/generic/web/fonts"),
    { recursive: true }
  );
  fs.copyFileSync(
    path.join(ROOT_DIR, "src/assets/pdfjskit/LICENSE-PDFJSKIT"),
    path.join(ROOT_DIR, "dist/generic/web/LICENSE-PDFJSKIT")
  );
  fs.copyFileSync(
    path.join(ROOT_DIR, "src/assets/pdfjskit/LICENSE-INTER.txt"),
    path.join(ROOT_DIR, "dist/generic/web/LICENSE-INTER.txt")
  );
  fs.rmSync(path.join(ROOT_DIR, "dist/generic/web/images/ui-icons"), {
    recursive: true,
    force: true,
  });
  const imagesDir = path.join(ROOT_DIR, "dist/generic/web/images");
  for (const stale of fs.readdirSync(imagesDir)) {
    if (stale.startsWith("gv-")) {
      fs.rmSync(path.join(imagesDir, stale));
    }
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
    copyPdfJsKitAssets
  )
);
