<template>
  <section class="native-workspace" data-testid="native-workspace">
    <header>
      <button @click="records = Array.from({ length: 60 }, (_, index) => ({ id: index + 1 }))">
        加载数据
      </button>
    </header>
    <div class="native-workspace__panels">
      <div v-for="column in 3" :key="column" class="native-workspace__panel" data-testid="native-panel">
        <ElTable :data="records" height="100%" empty-text="暂无数据">
          <ElTableColumn prop="id" label="编号" />
        </ElTable>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from "vue";
const records = ref<{ id: number }[]>([]);
</script>

<style scoped>
.native-workspace {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 70px);
}
.native-workspace__panels {
  display: flex;
  flex: 1;
  gap: 8px;
  min-height: 0;
}
.native-workspace__panel {
  flex: 1;
  height: 100%;
  min-width: 0;
}
</style>
