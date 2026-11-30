<template>
  <nav>
    <button @click="current = 'order'">销售订单</button>
    <button @click="current = 'native-tables'">原生表格</button>
    <button @click="current = 'other'">其他菜单</button>
  </nav>
  <KeepAlive>
    <ScrollLifecyclePage v-if="current === 'order'" />
    <ScrollLifecycleNativeTables v-else-if="current === 'native-tables'" />
    <div v-else data-testid="other-menu">其他业务页面</div>
  </KeepAlive>
</template>
<script setup lang="ts">
import { ref } from "vue";
import ScrollLifecyclePage from "./ScrollLifecyclePage.vue";
import ScrollLifecycleNativeTables from "./ScrollLifecycleNativeTables.vue";
const current = ref(new URLSearchParams(location.search).has("native-tables") ? "native-tables" : "order");
</script>
