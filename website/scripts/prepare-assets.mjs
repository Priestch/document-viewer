import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const websiteDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(websiteDir, "..");

const viewerDist = path.join(repoRoot, "packages/document-viewer/dist");
const demosPublic = path.join(repoRoot, "demos/public");
const legacyAssets = path.join(websiteDir, "assets");

const publicViewer = path.join(websiteDir, "public/viewer");
const publicSamples = path.join(websiteDir, "public/samples");
const publicAssets = path.join(websiteDir, "public/assets");

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
}

function copyFile(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

// CRC-32 table for minimal deterministic ZIP generation (CBZ sample).
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");
    const compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

function buildEditorialComicCbz() {
  const pages = [
    {
      num: "01",
      bg: "#f5f2eb",
      accent: "#345dcc",
      ink: "#18181b",
      title: "THE FORMAT ARCHIVE",
      subtitle: "ISSUE #01 · UNIVERSAL ENGINE",
      caption: "FIVE FORMATS. ONE UNIFIED INTERFACE.",
      art: `
        <rect x="70" y="190" width="660" height="540" rx="14" fill="#ffffff" stroke="#18181b" stroke-width="5"/>
        <circle cx="400" cy="430" r="150" fill="#dfe6f5" stroke="#345dcc" stroke-width="4"/>
        <path d="M295 455 L400 320 L505 455 Z" fill="#345dcc" opacity="0.9"/>
        <rect x="355" y="455" width="90" height="90" rx="8" fill="#18181b"/>
        <rect x="110" y="230" width="120" height="40" rx="6" fill="#18181b"/>
        <text x="170" y="256" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" fill="#ffffff" font-weight="700">CBZ · 01</text>
      `,
    },
    {
      num: "02",
      bg: "#ffffff",
      accent: "#1d5f6b",
      ink: "#18181b",
      title: "ISOLATED BY DESIGN",
      subtitle: "PAGE 02 · WORKER THREADS",
      caption: "EACH ENGINE RUNS IN ITS OWN SANDBOXED WORKER.",
      art: `
        <rect x="60" y="160" width="320" height="310" rx="10" fill="#f4f4f5" stroke="#18181b" stroke-width="4"/>
        <rect x="420" y="160" width="320" height="310" rx="10" fill="#dcebed" stroke="#18181b" stroke-width="4"/>
        <rect x="60" y="510" width="680" height="290" rx="10" fill="#18181b"/>
        <circle cx="220" cy="315" r="76" fill="#1d5f6b"/>
        <rect x="500" y="245" width="160" height="140" rx="16" fill="#ffffff" stroke="#18181b" stroke-width="4"/>
        <text x="400" y="650" text-anchor="middle" font-family="ui-monospace, monospace" font-size="28" fill="#ffffff" font-weight="700">ZERO MAIN-THREAD BLOCKING</text>
        <text x="400" y="695" text-anchor="middle" font-family="system-ui, sans-serif" font-size="20" fill="#a1a1aa">PDF · EPUB · CBZ · FB2 · MOBI</text>
      `,
    },
    {
      num: "03",
      bg: "#fafaf9",
      accent: "#c2410c",
      ink: "#18181b",
      title: "ZERO-COPY BLOB PIPELINE",
      subtitle: "PAGE 03 · RESOURCE LIFECYCLE",
      caption: "IMAGES MINTED IN THE WORKER. REFCOUNTED ON UNLOAD.",
      art: `
        <rect x="60" y="170" width="680" height="350" rx="12" fill="#fff7ed" stroke="#18181b" stroke-width="4"/>
        <path d="M120 420 Q280 220 440 380 T680 260" fill="none" stroke="#c2410c" stroke-width="8" stroke-linecap="round"/>
        <circle cx="280" cy="300" r="24" fill="#c2410c"/>
        <circle cx="520" cy="340" r="24" fill="#18181b"/>
        <rect x="60" y="550" width="320" height="250" rx="10" fill="#ffffff" stroke="#18181b" stroke-width="4"/>
        <rect x="420" y="550" width="320" height="250" rx="10" fill="#ffffff" stroke="#18181b" stroke-width="4"/>
        <text x="220" y="685" text-anchor="middle" font-family="ui-monospace, monospace" font-size="24" fill="#18181b" font-weight="700">MINT()</text>
        <text x="580" y="685" text-anchor="middle" font-family="ui-monospace, monospace" font-size="24" fill="#c2410c" font-weight="700">REVOKE()</text>
      `,
    },
    {
      num: "04",
      bg: "#18181b",
      accent: "#8aa8ff",
      ink: "#fafafa",
      title: "NIGHT STUDIO MODE",
      subtitle: "PAGE 04 · THEME CONTINUITY",
      caption: "ADAPTIVE CHROME WITHOUT TOUCHING YOUR CONTENT.",
      art: `
        <rect x="60" y="170" width="680" height="630" rx="16" fill="#27272a" stroke="#52525b" stroke-width="3"/>
        <circle cx="400" cy="430" r="145" fill="#18181b" stroke="#8aa8ff" stroke-width="4"/>
        <path d="M430 330 A105 105 0 1 0 500 500 A85 85 0 1 1 430 330 Z" fill="#8aa8ff"/>
        <circle cx="240" cy="310" r="6" fill="#fafafa"/>
        <circle cx="570" cy="290" r="8" fill="#8aa8ff"/>
        <circle cx="530" cy="600" r="5" fill="#fafafa"/>
      `,
    },
    {
      num: "05",
      bg: "#ffffff",
      accent: "#345dcc",
      ink: "#18181b",
      title: "MOBILE FIRST CHROME",
      subtitle: "PAGE 05 · RESPONSIVE SHELL",
      caption: "THUMB-FRIENDLY NAVIGATION & BOTTOM SHEETS AT <= 640PX.",
      art: `
        <rect x="240" y="160" width="320" height="640" rx="34" fill="#f4f4f5" stroke="#18181b" stroke-width="6"/>
        <rect x="264" y="210" width="272" height="44" rx="8" fill="#ffffff" stroke="#d4d4d8" stroke-width="2"/>
        <rect x="264" y="272" width="272" height="420" rx="8" fill="#ffffff" stroke="#d4d4d8" stroke-width="2"/>
        <rect x="264" y="708" width="272" height="48" rx="8" fill="#dfe6f5" stroke="#345dcc" stroke-width="2"/>
        <circle cx="300" cy="732" r="10" fill="#345dcc"/>
        <rect x="330" y="727" width="140" height="10" rx="5" fill="#345dcc"/>
        <circle cx="500" cy="732" r="10" fill="#345dcc"/>
      `,
    },
    {
      num: "06",
      bg: "#f5f2eb",
      accent: "#15803d",
      ink: "#18181b",
      title: "READY TO INTEGRATE",
      subtitle: "FINALE · @DOCUMENT-KITS/VIEWER",
      caption: "DROP YOUR OWN PDF, EPUB OR CBZ INTO THE STAGE.",
      art: `
        <rect x="80" y="200" width="640" height="520" rx="16" fill="#ffffff" stroke="#18181b" stroke-width="5"/>
        <rect x="140" y="280" width="520" height="110" rx="10" fill="#18181b"/>
        <text x="400" y="346" text-anchor="middle" font-family="ui-monospace, monospace" font-size="26" fill="#86efac">npm i @document-kits/viewer</text>
        <rect x="140" y="430" width="240" height="200" rx="10" fill="#dcfce7" stroke="#15803d" stroke-width="3"/>
        <rect x="420" y="430" width="240" height="200" rx="10" fill="#dfe6f5" stroke="#345dcc" stroke-width="3"/>
        <text x="260" y="540" text-anchor="middle" font-family="system-ui, sans-serif" font-size="24" font-weight="700" fill="#15803d">PDF App</text>
        <text x="540" y="540" text-anchor="middle" font-family="system-ui, sans-serif" font-size="24" font-weight="700" fill="#345dcc">Universal</text>
      `,
    },
  ];

  const entries = pages.map((p) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1060" width="800" height="1060">
  <rect width="800" height="1060" fill="${p.bg}"/>
  <rect x="28" y="28" width="744" height="1004" rx="18" fill="none" stroke="${p.ink}" stroke-width="4" opacity="0.18"/>
  <text x="60" y="88" font-family="ui-monospace, monospace" font-size="18" font-weight="700" fill="${p.accent}" letter-spacing="2">${p.subtitle}</text>
  <text x="60" y="138" font-family="system-ui, -apple-system, sans-serif" font-size="40" font-weight="800" fill="${p.ink}">${p.title}</text>
  ${p.art}
  <rect x="60" y="860" width="680" height="96" rx="10" fill="${p.ink}" opacity="0.06"/>
  <text x="400" y="918" text-anchor="middle" font-family="ui-monospace, monospace" font-size="20" font-weight="700" fill="${p.ink}">${p.caption}</text>
  <text x="740" y="1004" text-anchor="end" font-family="ui-monospace, monospace" font-size="16" fill="${p.ink}" opacity="0.5">${p.num} / 06</text>
</svg>`;
    return { name: `page-${p.num}.svg`, data: svg };
  });

  return createZip(entries);
}

console.log("[prepare-assets] Copying @document-kits/viewer assets...");
copyDir(path.join(viewerDist, "generic"), path.join(publicViewer, "generic"));
copyFile(path.join(viewerDist, "shell/shell.css"), path.join(publicViewer, "shell.css"));

console.log("[prepare-assets] Copying sample documents...");
for (const file of [
  "alice.epub",
  "alice.fb2",
  "alice.mobi",
  "lc_pdf_overview_format.pdf",
  "recognizing_malformed_pdf_f.pdf",
]) {
  copyFile(path.join(demosPublic, file), path.join(publicSamples, file));
}

fs.mkdirSync(publicSamples, { recursive: true });
fs.writeFileSync(path.join(publicSamples, "comic.cbz"), buildEditorialComicCbz());

console.log("[prepare-assets] Copying legacy documentation images...");
copyDir(legacyAssets, publicAssets);

console.log("[prepare-assets] Done.");
