<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

// 皮肤镜像对比：左边 iframe 跑原版 PdfJsKit（demos/public/pdfjskit/，
// 由 demos/scripts/fetch-pdfjskit.mjs 拉取，gitignored），右边跑我们的
// 移植版（createViewerApp + vendored theme）。同一份 PDF，同一主题状态。
const LEFT_THEMES = {
  light: "classic-light",
  dark: "classic-dark",
  system: "classic-light",
};

const theme = ref("light");
const left$ = ref(null);
const right$ = ref(null);
let app = null;

const leftSrc = () => `./pdfjskit-host.html?theme=${LEFT_THEMES[theme.value] ?? "classic-light"}`;

// 驱动右边（我们的 viewer）：主题下拉在壳层 header 里，通过它同步，
// 两边才会真正镜像。（iframe 的 src 变更由 leftSrc 响应式驱动。）
const syncRightTheme = () => {
  const select = right$.value?.querySelector(".dk-shell-theme select");
  if (select && select.value !== theme.value) {
    select.value = theme.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
};

watch(theme, () => syncRightTheme());

const openRight = async (el) => {
  const { injectApp } = await import("../examples/pdfjs");
  app = injectApp(el);
  await app.initializedPromise;
  syncRightTheme();
};

onMounted(() => openRight(right$.value));
onBeforeUnmount(() => {
  app?.testingClose();
  app = null;
});
</script>

<template>
  <div class="compare">
    <div class="compare-bar">
      <span>PdfJsKit 原版（iframe） ⟷ 我们的移植版</span>
      <label>
        主题
        <select v-model="theme">
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System</option>
        </select>
      </label>
    </div>
    <div class="compare-split">
      <iframe ref="left$" :src="leftSrc()" title="PdfJsKit upstream" class="compare-pane" />
      <div ref="right$" class="compare-pane"></div>
    </div>
  </div>
</template>

<style scoped>
.compare {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.compare-bar {
  display: flex;
  gap: 16px;
  align-items: center;
  padding: 6px 12px;
  background: #1c1b22;
  color: #fff;
  font-size: 13px;
  flex: none;
}
.compare-split {
  flex: 1;
  min-height: 0;
  display: flex;
}
.compare-pane {
  flex: 1;
  min-width: 0;
  width: 50%;
  border: 0;
}
.compare-pane + .compare-pane {
  border-inline-start: 2px solid #888;
}
</style>
