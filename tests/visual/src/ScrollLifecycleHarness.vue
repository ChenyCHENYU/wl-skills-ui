<template>
  <nav>
    <button @click="current = 'order'">销售订单</button>
    <button @click="current = 'other'">其他菜单</button>
  </nav>
  <KeepAlive>
    <ScrollLifecyclePage v-if="current === 'order'" />
    <div v-else data-testid="other-menu">其他业务页面</div>
  </KeepAlive>
</template>
<script setup lang="ts">
import { ref } from "vue";
import ScrollLifecyclePage from "./ScrollLifecyclePage.vue";
const current = ref("order");
</script>
