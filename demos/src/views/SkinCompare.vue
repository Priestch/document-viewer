<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

// 皮肤镜像对比：原版 PdfJsKit（demos/public/pdfjskit/，gitignored，由
// demos/scripts/fetch-pdfjskit.mjs 拉取）⟷ 我们的移植版。同一份 PDF。
//
// 两种模式：
// - split   并排（各半宽，窄屏适用）
// - overlay 叠加：两边都全宽渲染，原版盖在上面、用 clip-path 裁到分割线
//   左侧——拖动分割线做逐像素对照，避免并排时宽度减半导致的换行/布局差异。
const LEFT_THEMES = {
  light: "classic-light",
  dark: "classic-dark",
  system: "classic-light",
};

const mode = ref("overlay");
const theme = ref("light");
const left$ = ref(null);
const right$ = ref(null);
const splitEl = ref(null);
let app = null;
let dragging = false;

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

// overlay 分割线位置（百分比），拖动更新 --split。
const split = ref(50);
const onPointerDown = (e) => {
  dragging = true;
  e.target.setPointerCapture?.(e.pointerId);
};
const onPointerMove = (e) => {
  if (!dragging || !splitEl.value) return;
  const rect = splitEl.value.getBoundingClientRect();
  split.value = Math.min(97, Math.max(3, ((e.clientX - rect.left) / rect.width) * 100));
};
const onPointerUp = () => {
  dragging = false;
};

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
      <label>
        模式
        <select v-model="mode">
          <option value="overlay">叠加（全宽）</option>
          <option value="split">并排</option>
        </select>
      </label>
      <label>
        主题
        <select v-model="theme">
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System</option>
        </select>
      </label>
      <span class="hint">
        {{ mode === "overlay" ? "拖动分割线：左侧原版 / 右侧移植版" : "左原版 ⟷ 右移植版" }}
      </span>
    </div>

    <!-- 叠加：两个 pane 都 absolute 全宽；原版（iframe）clip 到分割线左， -->
    <!-- 移植版垫底。分割线可拖。 -->
    <div
      v-if="mode === 'overlay'"
      ref="splitEl"
      class="compare-overlay"
      :style="{ '--split': split + '%' }"
    >
      <iframe ref="left$" :src="leftSrc()" title="PdfJsKit upstream" class="pane pane-over" />
      <div ref="right$" class="pane pane-under"></div>
      <div
        class="divider"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
      >
        <span class="divider-handle">⇔</span>
      </div>
      <span class="tag tag-left">原版</span>
      <span class="tag tag-right">移植版</span>
    </div>

    <div v-else class="compare-split">
      <iframe ref="left$" :src="leftSrc()" title="PdfJsKit upstream" class="pane" />
      <div ref="right$" class="pane"></div>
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
.hint {
  opacity: 0.7;
}
.compare-split {
  flex: 1;
  min-height: 0;
  display: flex;
}
.compare-overlay {
  flex: 1;
  min-height: 0;
  position: relative;
  overflow: hidden;
}
.pane {
  border: 0;
  width: 100%;
  height: 100%;
}
.compare-split .pane {
  flex: 1;
  min-width: 0;
  width: 50%;
}
.compare-split .pane + .pane {
  border-inline-start: 2px solid #888;
}
.compare-overlay .pane {
  position: absolute;
  inset: 0;
}
.pane-over {
  clip-path: inset(0 calc(100% - var(--split)) 0 0);
  z-index: 1;
}
.divider {
  position: absolute;
  top: 0;
  bottom: 0;
  left: var(--split);
  width: 14px;
  transform: translateX(-50%);
  z-index: 3;
  cursor: ew-resize;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
}
.divider::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 2px;
  background: #0af;
}
.divider-handle {
  position: relative;
  background: #0af;
  color: #fff;
  border-radius: 8px;
  padding: 2px 6px;
  font-size: 12px;
  user-select: none;
}
.tag {
  position: absolute;
  top: 52px;
  z-index: 2;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 4px;
  pointer-events: none;
}
.tag-left {
  left: 12px;
}
.tag-right {
  right: 12px;
}
</style>
