export const SITE_BASE = "/document-viewer/docs";

export function assetUrl(relPath) {
  return `${SITE_BASE}/${String(relPath).replace(/^\/+/, "")}`;
}

export const PDF_RESOURCE_PATH = assetUrl("viewer/generic");

export const SAMPLES = {
  pdf: {
    format: "pdf",
    label: "PDF",
    title: "Trace-based JIT Paper",
    url: assetUrl("viewer/generic/web/compressed.tracemonkey-pldi-09.pdf"),
    altUrl: assetUrl("samples/lc_pdf_overview_format.pdf"),
  },
  epub: {
    format: "epub",
    label: "EPUB",
    title: "Alice's Adventures in Wonderland",
    url: assetUrl("samples/alice.epub"),
  },
  cbz: {
    format: "cbz",
    label: "CBZ",
    title: "The Format Archive (6p Comic)",
    url: assetUrl("samples/comic.cbz"),
  },
  fb2: {
    format: "fb2",
    label: "FB2",
    title: "Alice in Wonderland (FB2)",
    url: assetUrl("samples/alice.fb2"),
  },
  mobi: {
    format: "mobi",
    label: "MOBI",
    title: "Alice in Wonderland (MOBI)",
    url: assetUrl("samples/alice.mobi"),
  },
};

export function detectFormatFromName(filename = "") {
  const name = filename.toLowerCase();
  if (name.endsWith(".pdf")) return "pdf";
  if (name.endsWith(".epub")) return "epub";
  if (name.endsWith(".cbz")) return "cbz";
  if (name.endsWith(".fb2") || name.endsWith(".fbz")) return "fb2";
  if (name.endsWith(".mobi") || name.endsWith(".azw3")) return "mobi";
  return null;
}

const registered = new Set();

export async function ensureFormatEngine(format) {
  if (registered.has(format)) return;
  if (format === "pdf") {
    const { registerPdfEngine } = await import("@document-kits/viewer");
    registerPdfEngine({ resourcePath: PDF_RESOURCE_PATH });
  } else if (format === "epub" || format === "cbz" || format === "fb2" || format === "mobi") {
    const { registerEngine } = await import("@document-kits/viewer/engine");
    if (format === "epub") {
      const { createEpubEngine } = await import("@document-kits/viewer/epub");
      registerEngine("epub", createEpubEngine);
    } else if (format === "cbz") {
      const { createCbzEngine } = await import("@document-kits/viewer/cbz");
      registerEngine("cbz", createCbzEngine);
    } else if (format === "fb2") {
      const { createFb2Engine } = await import("@document-kits/viewer/fb2");
      registerEngine("fb2", createFb2Engine);
    } else if (format === "mobi") {
      const { createMobiEngine } = await import("@document-kits/viewer/mobi");
      registerEngine("mobi", createMobiEngine);
    }
  } else {
    throw new Error(`Unsupported format: ${format}`);
  }
  registered.add(format);
}

export async function mountUniversalViewer({ host, format, source, theme = "system" }) {
  try {
    await ensureFormatEngine(format);
    const [{ openDocument }, { createShell }] = await Promise.all([
      import("@document-kits/viewer/engine"),
      import("@document-kits/viewer/shell"),
    ]);

    host.innerHTML = "";
    const inner = document.createElement("div");
    inner.style.width = "100%";
    inner.style.height = "100%";
    host.append(inner);

    const engine = await openDocument(source, { format });
    const shell = createShell(engine, {
      host: inner,
      theme,
      poll: false,
    });
    await engine.mount(inner);
    return { engine, shell };
  } catch (err) {
    console.error("[mountUniversalViewer]", err);
    throw err;
  }
}

export async function loadPdfApp(options) {
  const { createViewerApp } = await import("@document-kits/viewer");
  return createViewerApp({
    resourcePath: PDF_RESOURCE_PATH,
    disableCORSCheck: true,
    disableAutoSetTitle: true,
    ...options,
  });
}

export async function loadPdfAppWithPlugin() {
  return import("@document-kits/viewer");
}

export function getCodeSnippet(format) {
  const cap = format[0].toUpperCase() + format.slice(1);
  const importLine =
    format === "pdf"
      ? `import { registerPdfEngine } from "@document-kits/viewer";`
      : `import { create${cap}Engine } from "@document-kits/viewer/${format}";`;

  const registerCall =
    format === "pdf"
      ? `registerPdfEngine({ resourcePath: "/viewer/generic" });`
      : `registerEngine("${format}", create${cap}Engine);`;

  const samplePath = format === "pdf" ? "/document.pdf" : `/book.${format}`;

  return `${importLine}
import { openDocument, registerEngine } from "@document-kits/viewer/engine";
import { createShell } from "@document-kits/viewer/shell";
import "@document-kits/viewer/shell.css";

// 1. Register only the format engine you need (isolated worker + zero extra formats)
${registerCall}

// 2. Open URL, File, Blob, or ArrayBuffer
const engine = await openDocument("${samplePath}", { format: "${format}" });

// 3. Attach the capabilities-driven shell (desktop + mobile chrome)
const host = document.getElementById("viewer");
const shell = createShell(engine, { host });

// 4. Mount into the DOM
await engine.mount(host);`;
}
