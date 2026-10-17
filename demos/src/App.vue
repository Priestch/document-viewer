<script setup>
import { computed, ref } from "vue";
import { RouterLink, RouterView, useRoute } from "vue-router";

const route = useRoute();

// bare 路由（如皮肤镜像对比）默认收起侧栏给内容全宽；浮动按钮唤回
// （覆盖式，不挤压内容）。computed 跟随路由变化。
const navOverlay = ref(false);
const bare = computed(() => route.meta.bare === true);
</script>

<template>
  <aside :class="{ hidden: bare && !navOverlay, overlay: bare && navOverlay }">
    <nav>
      <RouterLink class="nav-link" :class="{ active: route.path === '/' }" to="/"
        >PDF Reader</RouterLink
      >
      <RouterLink
        class="nav-link"
        :class="{ active: route.path === '/custom-toolbar' }"
        to="/custom-toolbar"
        >Custom Toolbar</RouterLink
      >
      <RouterLink
        class="nav-link"
        :class="{ active: route.path === '/multiple-pdf-files' }"
        to="/multiple-pdf-files"
        >Multiple PDF</RouterLink
      >
      <RouterLink
        class="nav-link"
        :class="{ active: route.path === '/plugin-annotations' }"
        to="/plugin-annotations"
        >Plugin Annotations</RouterLink
      >
      <RouterLink class="nav-link" :class="{ active: route.path === '/engine' }" to="/engine"
        >Dual Engine</RouterLink
      >
      <RouterLink
        class="nav-link"
        :class="{ active: route.path === '/skin-compare' }"
        to="/skin-compare"
        >Skin Compare</RouterLink
      >
    </nav>
  </aside>

  <button
    v-if="bare"
    class="nav-float"
    type="button"
    :title="navOverlay ? '隐藏导航' : '显示导航'"
    @click="navOverlay = !navOverlay"
  >
    ☰
  </button>

  <main :class="{ bare: bare && !navOverlay }">
    <RouterView />
  </main>
</template>

<style scoped>
aside {
  width: var(--sidebar-width);
  height: 100%;
  z-index: 101;
  border-right: 1px solid #c7c7c7;
  position: fixed;
  left: 0;
  top: 0;
  background: #f9f9fa;
}

aside.hidden {
  display: none;
}

/* 唤回时覆盖在内容上，不挤压对比页宽度 */
aside.overlay {
  display: block;
  box-shadow: 0 0 24px rgba(0, 0, 0, 0.25);
}

.nav-float {
  position: fixed;
  left: 10px;
  top: 10px;
  z-index: 200;
  width: 32px;
  height: 32px;
  border: 1px solid #999;
  border-radius: 6px;
  background: #fff;
  cursor: pointer;
}

a:visited {
  color: unset;
}

.nav-link {
  display: block;
  height: 3em;
  line-height: 3em;
  padding-left: 1em;
}

.nav-link.active {
  font-weight: bold;
  background: rgba(0, 0, 0, 0.1);
}

main {
  height: 100%;
  width: calc(100% - var(--sidebar-width));
  min-width: 0;
  margin-inline-start: var(--sidebar-width);
}

main.bare {
  width: 100%;
  margin-inline-start: 0;
}

@media (max-width: 760px) {
  aside {
    width: 100%;
    height: 48px;
    border-right: 0;
    border-bottom: 1px solid #c7c7c7;
  }

  nav {
    display: flex;
    overflow-x: auto;
    height: 100%;
  }

  .nav-link {
    flex: none;
    padding-inline: 12px;
    line-height: 48px;
  }

  main,
  main.bare {
    width: 100%;
    margin-inline-start: 0;
    padding-top: 48px;
    box-sizing: border-box;
  }

  .nav-float {
    top: 58px;
  }
}
</style>
