<script setup>
import { injectApps } from "../examples/multiple-files.js";
import { onBeforeUnmount, onMounted } from "vue";

const apps$ = [];

onMounted(function () {
  apps$.push(...injectApps());
});

onBeforeUnmount(function () {
  for (const app of apps$) {
    app?.testingClose();
  }
});
</script>

<template>
  <div class="main">
    <div id="app1"></div>
    <div id="app2"></div>
  </div>
</template>

<style>
.main {
  display: flex;
  height: 100%;
  width: 100%;
}

#app1,
#app2 {
  height: 100%;
}

#app2 {
  width: 50%;
  float: right;
}

#app1 {
  width: 50%;
  float: left;
}

@media (max-width: 640px) {
  .main {
    flex-direction: column;
  }

  #app1,
  #app2 {
    width: 100%;
    height: 50%;
    float: none;
  }
}
</style>
