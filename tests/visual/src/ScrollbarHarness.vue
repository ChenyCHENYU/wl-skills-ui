<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { planTableColumnWidths } from "../../../runtime/core/column-widths";

const wide = ref(true);
const rows = [{ code: "A20260001", name: "S17400" }];
const fitWide = ref(true);
const fitRows = [{ code: "A20260001", missing: null, amount: 0 }];
const fitContainer = ref<HTMLElement>();
const fitWidth = ref(340);
let frame = 0;
const observer = new ResizeObserver(([entry]) => {
  if (!entry) return;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => { fitWidth.value = entry.contentRect.width; });
});
onMounted(() => { if (fitContainer.value) observer.observe(fitContainer.value); });
onBeforeUnmount(() => { observer.disconnect(); cancelAnimationFrame(frame); });
const widths = computed(() => Object.fromEntries(planTableColumnWidths([
  { key: "code", width: 85 },
  { key: "missing", content: {
    header: "待检结果", readText: row => row.missing, minWidth: 70, maxWidth: 170,
  } },
  { key: "amount", content: {
    header: "重量(t)", readText: row => row.amount, minWidth: 100, maxWidth: 200,
  } },
], fitRows, {
  availableWidth: fitWidth.value,
  measureText: text => text.length * 10,
}).map(({ key, width }) => [key, width])));
</script>

<template>
  <button type="button" @click="wide = !wide">切换表格宽度</button>
  <div class="test-grid" data-wl-ui-scrollbar="table">
    <div class="test-native ag-body-horizontal-scroll-viewport" data-testid="ag-scroll" tabindex="0">
      <div class="test-native-content" :class="{ 'is-wide': wide }">AG 横向内容</div>
    </div>
  </div>
  <ElTable
    :data="rows"
    height="120"
    scrollbar-always-on
    class="test-table"
    :class="{ 'is-wide': wide }"
    data-testid="element-table"
    data-wl-ui-scrollbar="table"
  >
    <ElTableColumn prop="code" label="钢坯号" width="192" />
    <ElTableColumn prop="name" label="钢种" width="180" />
  </ElTable>
  <div class="test-page" data-wl-ui-scrollbar="hidden" data-testid="page-scroll" tabindex="0">
    <p v-for="item in 18" :key="item">内容 {{ item }}</p>
  </div>
  <div class="test-grid">
    <div class="test-native ag-body-horizontal-scroll-viewport" data-testid="legacy-ag-scroll">
      <div class="test-native-content is-wide">存量 AG 横向内容</div>
    </div>
  </div>
  <button type="button" @click="fitWide = !fitWide">切换内容列宽</button>
  <div ref="fitContainer" :style="{ width: fitWide ? '340px' : '210px' }">
    <ElTable :data="fitRows" :fit="false" height="120" data-testid="content-widths">
      <ElTableColumn prop="code" label="物件号" :width="85" />
      <ElTableColumn prop="missing" label="待检结果" :width="widths.missing" />
      <ElTableColumn prop="amount" label="重量(t)" :width="widths.amount" />
    </ElTable>
  </div>
</template>

<style scoped>
.test-grid,
.test-table,
.test-page {
  margin: 16px 0;
}
.test-grid,
.test-table {
  --el-text-color-disabled: #a8abb2;
}
.test-native {
  width: 320px;
  overflow-x: auto;
  overflow-y: hidden;
  background: #fff;
}
.test-native-content {
  width: 300px;
  height: 54px;
}
.test-native-content.is-wide {
  width: 960px;
}
.test-table {
  width: 420px;
}
.test-table.is-wide {
  width: 300px;
}
.test-page {
  width: 320px;
  height: 90px;
  overflow-y: auto;
}
</style>
