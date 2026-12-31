<script setup lang="ts">
import { ref } from "vue";
import type { installDesignSystem } from "../../../runtime/theme.ts";

const props = defineProps<{ scope: HTMLElement; title: string; design: ReturnType<typeof installDesignSystem> }>();
const theme = ref(props.design.theme);
const selected = ref(0);
const open = ref(false);
const purchase = props.scope.id === "purchase";
const rows = [
  { material: "冷轧卷板", qty: "12 卷", price: "42,300.00" },
  { material: "耐热轴承", qty: "18 件", price: "12,580.00" },
  { material: "高温润滑油", qty: "6 桶", price: "4,680.00" },
];
function toggle() {
  props.design.setTheme(theme.value === "base" ? "walsin" : "base");
  theme.value = props.design.theme;
}
</script>

<template>
  <section class="panel">
    <header>
      <div><span class="badge">{{ theme === 'base' ? '标准' : '华新' }}</span><h2>{{ title }}</h2></div>
      <ElButton @click="toggle">切换风格</ElButton>
    </header>
    <ElTable :data="rows" empty-text="暂无明细" row-key="material" @selection-change="selected = $event.length">
      <ElTableColumn type="selection" width="55" fixed="left" align="center" header-align="center" />
      <ElTableColumn type="index" label="序号" width="60" align="center" header-align="center" />
      <ElTableColumn :label="purchase ? '收货明细' : '入库明细'" align="center" header-align="center">
        <ElTableColumn prop="material" label="物料名称" min-width="106" align="center" header-align="center" show-overflow-tooltip />
        <ElTableColumn prop="qty" label="数量" width="78" align="center" header-align="center" show-overflow-tooltip />
      </ElTableColumn>
      <ElTableColumn prop="price" label="金额（元）" min-width="118" align="center" header-align="center" show-overflow-tooltip />
    </ElTable>
    <footer>
      <span>已选 {{ selected }} 项，共 {{ rows.length }} 项</span>
      <ElButton type="primary" @click="open = true">查看单据</ElButton>
    </footer>
    <ElDialog v-model="open" :append-to="scope" :title="title + '单据'" width="min(92%, 440px)">
      <p>{{ purchase ? '收货单 SH-0081' : '入库单 RK-0103' }} · 共 3 种物料</p>
      <p>合计金额 <strong>¥ 59,560.00</strong></p>
      <template #footer><ElButton type="primary" @click="open = false">返回明细</ElButton></template>
    </ElDialog>
  </section>
</template>

<style scoped>
.panel {
  padding: 24px; border: 1px solid var(--el-border-color-lighter);
  background: var(--wl-surface-panel); border-radius: var(--wl-panel-radius);
  font-family: var(--wl-font-family-sans);
}
header, footer, header div { display: flex; align-items: center; gap: 12px; }
header, footer { justify-content: space-between; }
header { margin-bottom: 20px; }
h2 { font-size: 19px; margin: 0; color: var(--wl-text-primary); }
.badge { color: var(--wl-color-primary); background: var(--wl-color-primary-light-9); padding: 2px 10px; border-radius: var(--wl-radius-control); }
footer { margin-top: 24px; color: var(--wl-text-regular); }
</style>
