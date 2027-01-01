<script setup>
import { onBeforeUnmount, ref } from "vue";

import { coerceLocation, openDocument } from "@document-kits/viewer/engine";
import { createShell } from "@document-kits/viewer/shell";
import "@document-kits/viewer/shell.css";

// Engines load on demand: the first open of a format pulls that format's
// chunk (CSS and book worker included) and registers it with engine-core;
// the page never pays for formats it never opens. Registration is
// last-wins and idempotent, so one load per format per app is enough.
const loaded = new Map();
const ensureEngine = (format) => {
  if (!loaded.has(format)) {
    loaded.set(
      format,
      format === "pdf"
        ? import("../lazy/pdf-engine.js").then((m) => m.register())
        : import("../lazy/book-engines.js").then((m) => m.registerBookEngine(format))
    );
  }
  return loaded.get(format);
};

const host = ref(null);
const status = ref("点击按钮打开文档");
const fileInput = ref(null);

/** @type {import("vue").ShallowRef<any>} */
let engine = null;
// Reader chrome from @document-kits/shell — the same package the pdf.js app
// path composes, bound to the engine interface (zero format checks).
let shell = null;

// Location 往返持久化：relocate 事件顺带充当 E2E 探针（demo 关闭了
// shell 的轮询兜底，两者都走事件路径）。The host — not the shell — owns
// the engine and the persisted position.
const persist = (fmt, pos) =>
  localStorage.setItem("engine-demo:last", JSON.stringify({ fmt, pos }));

const open = async (format, source) => {
  if (engine) engine.destroy();
  shell?.destroy();
  shell = null;
  if (host.value) host.value.innerHTML = "";
  status.value = "加载格式引擎…";
  // Location 往返：读档必须在挂载之前——mount 的首次 relocate 就会
  // persist 当前位置，晚读会被覆写。
  let last = null;
  try {
    last = JSON.parse(localStorage.getItem("engine-demo:last") ?? "null");
  } catch {
    /* corrupt storage falls through to start */
  }
  try {
    await ensureEngine(format);
    engine = await openDocument(source, { format });
    engine.on("relocate", (pos) => persist(format, pos));
    // Chrome wraps the host BEFORE the engine mounts into it: engines that
    // measure the host during first layout (the paginator) must see their
    // final geometry. poll:false keeps the demo on the pure event path (both
    // first-party engines emit relocate).
    shell = createShell(engine, { host: host.value, poll: false });
    await engine.mount(host.value);
    // docId guard: a saved position from a DIFFERENT book of the same format
    // must not be restored (its CFI cannot resolve here — Location.docId
    // exists for exactly this)
    const fresh = await engine.getPosition();
    const sameDoc = !last?.pos?.docId || !fresh.docId || last.pos.docId === fresh.docId;
    if (last?.fmt === format && last.pos && sameDoc) {
      await engine.goTo(coerceLocation(last.pos) ?? { version: 1, percentage: 0 });
    }
    status.value = `已加载：${format.toUpperCase()}`;
  } catch (err) {
    // 失败时清掉半初始化的 engine/shell，避免残留监听和悬空 host
    engine?.destroy();
    shell?.destroy();
    engine = null;
    shell = null;
    status.value = `加载失败：${err?.message ?? err}`;
  }
};

const onFilePicked = (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  // 扩展名即用户的格式声明（显式分派，非内容嗅探）
  const name = file.name.toLowerCase();
  const format = name.endsWith(".pdf")
    ? "pdf"
    : name.endsWith(".epub")
    ? "epub"
    : name.endsWith(".cbz")
    ? "cbz"
    : name.endsWith(".fb2") || name.endsWith(".fbz")
    ? "fb2"
    : name.endsWith(".mobi") || name.endsWith(".azw3")
    ? "mobi"
    : null;
  if (!format) {
    status.value = `不支持的文件：${file.name}`;
    return;
  }
  open(format, file);
  event.target.value = "";
};

onBeforeUnmount(() => {
  shell?.destroy();
  shell = null;
  engine?.destroy();
  engine = null;
});
</script>

<template>
  <div class="engine-demo">
    <div class="bar">
      <button @click="open('pdf', './document-viewer/web/compressed.tracemonkey-pldi-09.pdf')">
        打开 PDF
      </button>
      <button @click="open('epub', './alice.epub')">打开 EPUB</button>
      <button @click="open('cbz', './comic.cbz')">打开 CBZ</button>
      <button @click="open('fb2', './alice.fb2')">打开 FB2</button>
      <button @click="open('mobi', './alice.mobi')">打开 MOBI</button>
      <button @click="fileInput?.click()">打开本地文件…</button>
      <input
        ref="fileInput"
        type="file"
        accept=".pdf,.epub,.cbz,.fb2,.fbz,.mobi,.azw3,application/pdf,application/epub+zip,application/vnd.comicbook+zip,application/x-fictionbook+xml"
        hidden
        @change="onFilePicked"
      />
      <span class="sep" />
      <span class="status">{{ status }}</span>
    </div>
    <div ref="host" class="host"></div>
  </div>
</template>

<style scoped>
.engine-demo {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.bar {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px;
  background: #1c1b22;
  color: #fff;
  flex-wrap: wrap;
  font-size: 14px;
}
.bar button {
  padding: 4px 12px;
  cursor: pointer;
}
.sep {
  width: 1px;
  height: 20px;
  background: #555;
}
.status {
  opacity: 0.8;
}
.host {
  position: relative;
  flex: 1;
  min-height: 0;
}

@media (max-width: 640px) {
  .bar {
    flex-wrap: nowrap;
    overflow-x: auto;
    gap: 6px;
    padding: 6px 8px;
  }

  .bar button,
  .status {
    flex: none;
    white-space: nowrap;
  }
}
</style>
