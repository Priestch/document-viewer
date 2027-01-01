<script setup>
import { injectApps } from "../examples/plugin-annotations-multiple.js";
import { onBeforeUnmount, onMounted, ref, shallowRef } from "vue";

const leftEl$ = ref(null);
const rightEl$ = ref(null);
const apps$ = shallowRef([]);

onMounted(function () {
  apps$.value = injectApps(leftEl$.value, rightEl$.value);
});

onBeforeUnmount(function () {
  for (const app of apps$.value) {
    app?.testingClose();
  }
  apps$.value = [];
});
</script>

<template>
  <div class="main">
    <div ref="leftEl$" class="pane"></div>
    <div ref="rightEl$" class="pane"></div>
  </div>
</template>

<style scoped>
.main {
  display: flex;
  height: 100%;
  width: 100%;
}

.pane {
  height: 100%;
  width: 50%;
}
</style>
