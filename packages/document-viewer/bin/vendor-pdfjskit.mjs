// Vendor the PdfJsKit visual layer (theme css + icons + variable font)
// from https://github.com/GleamTech/PdfJsKit (Apache-2.0) into
// src/assets/pdfjskit/, scoped and dieted for the embedded app path.
//
// Re-runnable: `node bin/vendor-pdfjskit.mjs`. Downloads go through the
// local proxy when direct fetch fails (curl with -x, per repo convention).
//
// Transform spec (each step is mechanical and documented in theme.css's
// provenance header):
//   1. :root base block        -> .viewer-skin (scoped to the template root
//                                 class added in viewer_template.js); strip
//                                 the html-frame declarations (border/
//                                 box-sizing/overflow) — container geometry
//                                 belongs to reader_shell.css. KEEP the
//                                 font-family/size/line-height longhands:
//                                 the concat order puts this layer after
//                                 shell.css so they beat its `font:` shorthand.
//   2. :root.ui-icons block    -> merged into .viewer-skin (icons are not
//                                 opt-in for us).
//   3. slate/white/is-light/is-dark blocks -> deleted. Palette authority is
//                                 --dk-shell-* (reader_shell.css bridges
//                                 pdf.js vars onto it; dark color-scheme is
//                                 already set by shell.css per data-dk-theme).
//   4. ui-sizing-lg blocks + media queries left empty by that -> deleted.
//   5. #foo selectors          -> :is(#foo, [data-dom-id="foo"]) via
//                                 bin/transform-css.js rewriteCss (specificity
//                                 (1,0,0) preserved; unknown ids stay as-is —
//                                 dead rules for their fork's DOM).
//   6. url(../../icons/…)      -> url(icons/…) (resolves against
//                                 dist/generic/web/ in the final concat).
//   7. @font-face diet         -> keep ONLY the upright InterVariable face
//                                 (font-weight 100 900, swap). The 36 static
//                                 Inter/InterDisplay faces and the italic
//                                 variable face are dropped — pdf.js UI uses
//                                 no italic, and statics are 6-10x the
//                                 payload for zero visual gain.
//   8. --font-family:Inter,…   -> InterVariable,… (matches the shipped face).
//
// Phase-B icon diet (keep-list criteria): an icon ships iff its css var is
// consumed by src/assets/viewer.css (upstream mask-image usage) AND declared
// in theme.css, OR theme.css references it directly. Icons for their fork's
// features we don't have (sidebar toggle, error/preparing dialogs, rotate-
// single, full-screen, download-original…) drop out; upstream's own
// url(images/…) fallback still applies should one ever appear.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { rewriteCss, collectDomIds } from "./transform-css.js";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(PKG_ROOT, "src/assets/pdfjskit");
const RAW = "https://raw.githubusercontent.com/GleamTech/PdfJsKit/main/dist/pdfjskit";
const PROXY = "http://127.0.0.1:1080";

const SOURCE_COMMIT_PAGE = "https://github.com/GleamTech/PdfJsKit/tree/main/dist/pdfjskit";

/** Fetch a URL to a Buffer: direct first with a short fuse, proxy fallback. */
function fetchBin(url) {
  try {
    return execFileSync("curl", ["-sfL", "--max-time", "15", url], {
      maxBuffer: 1 << 26,
      timeout: 20000,
    });
  } catch {
    return execFileSync("curl", ["-sfL", "--max-time", "60", "-x", PROXY, url], {
      maxBuffer: 1 << 26,
      timeout: 70000,
    });
  }
}

/** Remove the full rule block starting at css[index] ('{'..matching '}'). */
function removeBlockAt(css, index) {
  const open = css.indexOf("{", index);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") {
      depth--;
      if (depth === 0) {
        // also swallow the preceding selector whitespace
        let start = index;
        while (start > 0 && /\s/.test(css[start - 1])) start--;
        return css.slice(0, start) + css.slice(i + 1);
      }
    }
  }
  throw new Error("unbalanced block");
}

/** Remove every rule whose selector matches `re` (top level only). */
function removeRules(css, re) {
  let out = css;
  let m;
  while ((m = re.exec(out))) {
    out = removeBlockAt(out, m.index);
    re.lastIndex = 0;
  }
  return out;
}

/** Drop @media blocks whose body is empty after prior removals. */
function dropEmptyMedia(css) {
  return css.replace(/@media[^{]*\{\s*\}/g, "");
}

function transform(css) {
  let out = css;

  // 7. font diet first (before selector rewrite touches nothing here)
  out = out.replace(
    /@font-face\{font-family:InterVariable;font-style:normal[^}]*\}/,
    '@font-face{font-family:InterVariable;font-style:normal;font-weight:100 900;font-display:swap;src:url(fonts/inter/InterVariable.woff2) format("woff2")}'
  );
  out = out.replace(/@font-face\{[^}]*\}/g, (face) =>
    face.includes("font-family:InterVariable;font-style:normal") ? face : ""
  );

  // 3. theme variant blocks
  out = removeRules(out, /(?<![.\w-]):root\.(?:slate|white|is-light|is-dark)\s*\{/g);
  // 4. sizing variant blocks, then the media queries they emptied
  out = removeRules(out, /(?<![.\w-]):root\.ui-sizing-lg[^{]*\{/g);
  out = dropEmptyMedia(out);

  // 1. base block: scope + strip html-frame declarations
  out = out.replace(/^:root\{/, ".viewer-skin{");
  out = out.replace(
    /(?:^|;)(?:border:var\(--toolbar-border-width\)[^;]*;|box-sizing:border-box;|overflow:hidden;)/g,
    ";"
  );

  // 2. icons block merge
  out = out.replace(/:root\.ui-icons\{/, ".viewer-skin{");

  // 8. font family rename
  out = out.replace(/--font-family:Inter,/, "--font-family:InterVariable,");

  // 6. url normalization
  out = out.replaceAll("url(../../icons/", "url(icons/");

  // 9. icon diet: an icon var ships only if our viewer.css actually
  // consumes it (upstream mask-image usage). Vars for their fork's features
  // we don't have (sidebar toggle, error/preparing dialogs, rotate-single,
  // full-screen, download-original) drop out; upstream's own
  // url(images/…) fallback still applies should one ever appear.
  const viewerCss = fs.readFileSync(path.join(PKG_ROOT, "src/assets/viewer.css"), "utf-8");
  const consumed = new Set([...viewerCss.matchAll(/var\((--[\w-]+-icon)\)/g)].map((m) => m[1]));
  out = out.replace(/--[\w-]+-icon:url\(icons\/[\w.-]+\)/g, (decl) => {
    const name = decl.slice(0, decl.indexOf(":"));
    return consumed.has(name) ? decl : "";
  });

  // 5. #id rewrite against our template's data-dom-id set
  out = rewriteCss(out, collectDomIds(path.join(PKG_ROOT, "src/viewer_template.js")));

  return out;
}

// ---- main ----

fs.mkdirSync(path.join(OUT_DIR, "icons"), { recursive: true });
fs.mkdirSync(path.join(OUT_DIR, "fonts/inter"), { recursive: true });

const cssUrl = `${RAW}/pdfjskit.min.css`;
const upstreamCss = fetchBin(cssUrl).toString("utf-8");

// Icon keep-list (same criteria as the css diet in transform()): only what
// our viewer.css consumes via var() reaches the disk.
const viewerCssForIcons = fs.readFileSync(path.join(PKG_ROOT, "src/assets/viewer.css"), "utf-8");
const consumedVars = new Set(
  [...viewerCssForIcons.matchAll(/var\((--[\w-]+-icon)\)/g)].map((m) => m[1])
);
// upstream mixes url(../../icons/…) and url(icons/…) forms — accept both
const declaredFiles = new Map(
  [...upstreamCss.matchAll(/(--[\w-]+-icon):url\((?:\.\.\/)*icons\/([\w.-]+)\)/g)].map((m) => [
    m[1],
    m[2],
  ])
);
const keepIcons = new Set(
  [...declaredFiles].filter(([v]) => consumedVars.has(v)).map(([, f]) => f)
);
// Icons we wire by hand in reader_shell.css's unification block (mapped to
// vars their fork names differently — e.g. our --message-bar-icon consumes
// their circle-exclamation). Extend this set, not the diet criteria.
for (const forced of ["circle-exclamation.svg"]) {
  keepIcons.add(forced);
}
// clean stale icon files from previous runs (the diet shrinks over time)
for (const old of fs.readdirSync(path.join(OUT_DIR, "icons"))) {
  if (!keepIcons.has(old)) {
    fs.rmSync(path.join(OUT_DIR, "icons", old));
  }
}
for (const name of keepIcons) {
  fs.writeFileSync(path.join(OUT_DIR, "icons", name), fetchBin(`${RAW}/icons/${name}`));
}
fs.writeFileSync(
  path.join(OUT_DIR, "fonts/inter/InterVariable.woff2"),
  fetchBin(`${RAW}/fonts/inter/InterVariable.woff2`)
);
fs.writeFileSync(
  path.join(OUT_DIR, "LICENSE-PDFJSKIT"),
  fetchBin("https://raw.githubusercontent.com/GleamTech/PdfJsKit/main/LICENSE")
);
// Inter (SIL OFL 1.1): PdfJsKit ships no license text for the font, pull
// the canonical one from the google/fonts mirror.
fs.writeFileSync(
  path.join(OUT_DIR, "LICENSE-INTER.txt"),
  fetchBin("https://raw.githubusercontent.com/google/fonts/main/ofl/inter/OFL.txt")
);

const header = `\
/* Vendored from PdfJsKit (${SOURCE_COMMIT_PAGE}), Apache-2.0 (LICENSE-PDFJSKIT).
 * Upstream file: dist/pdfjskit/pdfjskit.min.css, vendored ${new Date()
   .toISOString()
   .slice(0, 10)}.
 * Scoped for the embedded app path via the transforms documented in
 * bin/vendor-pdfjskit.mjs (viewer-skin root, data-dom-id id-rewrite, theme
 * variants dropped in favour of the --dk-shell-* token bridge in
 * reader_shell.css, single InterVariable face). Do not hand-edit: re-run
 * the vendor script instead.
 */
`;

const theme = header + transform(upstreamCss) + "\n";
fs.writeFileSync(path.join(OUT_DIR, "theme.css"), theme);

// ---- self-checks ----
const problems = [];
if (/:root/.test(theme)) problems.push("':root' selector survived");
const faces = theme.match(/@font-face/g) ?? [];
if (faces.length !== 1) problems.push(`expected 1 @font-face, found ${faces.length}`);
for (const m of theme.matchAll(/url\((?:icons|fonts)\/[^)]+\)/g)) {
  const target = m[0].slice(4, -1).replace(/['"]/g, "");
  if (!fs.existsSync(path.join(OUT_DIR, target))) problems.push(`missing url target: ${target}`);
}
if (problems.length) {
  console.error("vendor-pdfjskit SELF-CHECK FAILED:\n  " + problems.join("\n  "));
  process.exit(1);
}
console.log(
  `vendor-pdfjskit: ${keepIcons.size} icons, 1 variable font, theme.css ` +
    `${theme.length} bytes -> ${path.relative(PKG_ROOT, OUT_DIR)}`
);
