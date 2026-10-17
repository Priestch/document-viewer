// Fetch the upstream PdfJsKit distribution into demos/public/pdfjskit/
// for the side-by-side skin comparison page (/#/skin-compare). Downloads
// the GitHub tarball once (single request, proxy fallback per repo
// convention) and extracts only the runtime subset — no docs, no samples,
// no sourcemaps. The result is a gitignored demo artifact (~8 MB): this
// script is the reproducible way to (re)create it.
//
// Usage: node demos/scripts/fetch-pdfjskit.mjs

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEMOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(DEMOS, "public/pdfjskit");
const TARBALL = "https://github.com/GleamTech/PdfJsKit/archive/refs/heads/main.tar.gz";
const PROXY = "http://127.0.0.1:1080";
const TMP = path.join(DEMOS, ".pdfjskit-tmp");

function curl(url, out) {
  try {
    execFileSync("curl", ["-sfL", "--max-time", "120", url, "-o", out], { timeout: 130000 });
  } catch {
    execFileSync("curl", ["-sfL", "--max-time", "300", "-x", PROXY, url, "-o", out], {
      timeout: 310000,
    });
  }
}

fs.rmSync(TMP, { recursive: true, force: true });
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const tar = path.join(TMP, "pjk.tar.gz");
curl(TARBALL, tar);
execFileSync("tar", ["-xzf", tar, "-C", TMP]);

// tarball root: PdfJsKit-main/dist/pdfjskit/...
const dist = path.join(TMP, "PdfJsKit-main", "dist", "pdfjskit");
if (!fs.existsSync(dist)) throw new Error("tarball layout changed: dist/pdfjskit not found");

// Runtime subset — everything the embedded iframe needs to boot.
const keep = (rel) => {
  if (rel === "sample.pdf") return false; // we open our own tracemonkey copy
  if (rel.startsWith("pdfjs/build/") && !/\.(mjs|js)$/.test(rel)) return false; // skip maps
  if (rel.startsWith("pdfjs/web/locale/") && !/locale\.json$/.test(rel)) {
    return rel.startsWith("pdfjs/web/locale/en-US/");
  }
  if (rel.startsWith("pdfjskit.min.mjs")) return true;
  return true;
};

let files = 0;
let bytes = 0;
const walk = (dir, relPrefix = "") => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relPrefix + entry.name;
    if (entry.isDirectory()) {
      walk(path.join(dir, entry.name), rel + "/");
    } else if (keep(rel)) {
      const dest = path.join(OUT, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(dir, entry.name), dest);
      files++;
      bytes += fs.statSync(dest).size;
    }
  }
};
walk(dist);
fs.rmSync(TMP, { recursive: true, force: true });
console.log(
  `fetch-pdfjskit: ${files} files, ${(bytes / 1e6).toFixed(1)} MB -> ${path.relative(DEMOS, OUT)}`
);
