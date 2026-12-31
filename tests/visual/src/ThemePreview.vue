<script setup lang="ts">
import { computed, ref, type Ref } from "vue";
import { Box, CircleCheck, Clock, Document, FolderOpened, RefreshLeft, Search, Van } from "@element-plus/icons-vue";

const themes = { base: "标准", walsin: "华新", legacy: "华新 · 兼容" };
type Theme = keyof typeof themes;
defineProps<{ current?: Ref<Theme>; select?: (theme: Theme) => void }>();

// 固定合成数据，让每种主题、每次验收都呈现同一组订单。
const materials = [
  ["金属原料", "冷轧卷板", "明川金属", 86200],
  ["设备备件", "耐热轴承", "远星精密", 12580],
  ["生产辅料", "高温润滑油", "新禾工业", 4680],
  ["金属原料", "不锈钢板", "南浦材料", 126800],
  ["设备备件", "液压泵", "华洲机电", 28500],
  ["生产辅料", "工业清洗剂", "清研科技", 7320],
  ["金属原料", "镍合金棒", "远星精密", 65780],
  ["设备备件", "传动辊", "启程机械", 36800],
  ["生产辅料", "切削液", "新禾工业", 19200],
] as const;
const steps = ["待确认", "待到货", "已完成"] as const;
const statuses = ["全部订单", ...steps];
const icons = [Document, Clock, Van, CircleCheck];
const sampleStates = [0, 1, 2, 1, 1, 0, 2, 1, 1, 1, 2];
const orders = Array.from({ length: 34 }, (_, i) => {
  const [group, item, supplier, price] = materials[i % materials.length];
  return {
    id: "PO-2609" + (1036 - i), group, item, supplier,
    date: "2026-09-" + (10 + Math.floor(i / 2)),
    amount: price * (1 + Math.floor(i / materials.length)),
    status: steps[sampleStates[i % sampleStates.length]],
  };
});
const groups = [...new Set(materials.map(([group]) => group))];
const tree = [
  { label: "全部物料", count: orders.length },
  ...groups.map(label => ({
    label, count: orders.filter(row => row.group === label).length,
    children: materials.filter(([group]) => group === label).map(([, item]) => ({
      label: item, count: orders.filter(row => row.item === item).length,
    })),
  })),
];

const selected = ref("全部物料");
const status = ref(statuses[0]);
const keyword = ref("");
const delivery = ref("");
const filter = ref({ keyword: "", date: "" });
const page = ref(1);
const size = 8;
const scoped = computed(() => orders.filter(row =>
  (selected.value === "全部物料" || row.group === selected.value || row.item === selected.value)
  && (!filter.value.date || row.date === filter.value.date)
  && [row.id, row.item, row.supplier].some(value => value.includes(filter.value.keyword)),
));
const byStatus = (value: string) => value === statuses[0] ? scoped.value : scoped.value.filter(row => row.status === value);
const results = computed(() => byStatus(status.value));
const rows = computed(() => results.value.slice((page.value - 1) * size, page.value * size));
const currency = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2 });
const total = computed(() => currency.format(results.value.reduce((sum, row) => sum + row.amount, 0)));
const detail = ref<typeof orders[number]>();
const open = ref(false);

function search() {
  filter.value = { keyword: keyword.value.trim().toUpperCase(), date: delivery.value };
  page.value = 1;
}

function reset() {
  selected.value = tree[0].label;
  status.value = statuses[0];
  keyword.value = delivery.value = "";
  search();
}
</script>

<template>
  <header class="masthead">
    <div class="brand">
      <svg viewBox="0 0 32 32" width="32" height="32" fill="currentColor" aria-hidden="true">
        <path d="M16 1 31 9 16 17 1 9Z" /><path d="M1 13 16 21 31 13V18L16 26 1 18Z" opacity=".65"/>
        <path d="M1 21 16 29 31 21V24L16 32 1 24Z" opacity=".35"/>
      </svg>
      <strong>采购协同</strong><span>采购订单</span><ElTag type="info" size="small">模拟数据</ElTag>
    </div>
    <nav v-if="current && select" aria-label="切换设计体系">
      <button v-for="(name, id) in themes" :key="id" :aria-pressed="current.value === id" @click="select(id)">{{ name }}</button>
    </nav>
    <ElTag v-else>企业试色 · 未发布</ElTag>
  </header>

  <main>
    <aside class="panel">
      <h2><ElIcon><Box /></ElIcon>物料分类</h2>
      <ElTree
        :data="tree" :current-node-key="selected" node-key="label" highlight-current default-expand-all
        :expand-on-click-node="false" :indent="20" @node-click="node => { selected = node.label; page = 1 }"
      >
        <template #default="{ data }">
          <span class="category">
            <ElIcon v-if="data.children"><FolderOpened /></ElIcon>
            {{ data.label }}<small>{{ data.count }}</small>
          </span>
        </template>
      </ElTree>
    </aside>

    <section class="panel ledger">
      <div class="summary" role="group" aria-label="按订单状态筛选">
        <button v-for="(name, i) in statuses" :key="name" :aria-pressed="name === status" @click="status = name; page = 1">
          <ElIcon><component :is="icons[i]" /></ElIcon>
          {{ name }}<strong>{{ byStatus(name).length }}</strong>
        </button>
      </div>
      <ElForm class="query" @submit.prevent="search">
        <ElFormItem label="关键词">
          <ElInput v-model="keyword" placeholder="订单号、物料或供应商" clearable />
        </ElFormItem>
        <ElFormItem label="交货日期">
          <ElDatePicker v-model="delivery" type="date" value-format="YYYY-MM-DD" placeholder="选择日期" :default-value="new Date(2026, 8, 1)" />
        </ElFormItem>
        <div class="actions">
          <ElButton type="primary" :icon="Search" native-type="submit">查询</ElButton>
          <ElButton :icon="RefreshLeft" @click="reset">重置</ElButton>
        </div>
      </ElForm>
      <ElTable :data="rows" row-key="id" empty-text="无匹配订单，请调整筛选条件">
        <ElTableColumn align="center" header-align="center" label="采购单号" min-width="140">
          <template #default="{ row }">
            <ElLink type="primary" @click="detail = row; open = true">{{ row.id }}</ElLink>
          </template>
        </ElTableColumn>
        <ElTableColumn align="center" header-align="center" show-overflow-tooltip prop="item" label="物料名称" min-width="112" />
        <ElTableColumn align="center" header-align="center" show-overflow-tooltip prop="supplier" label="供应商" min-width="112" />
        <ElTableColumn align="center" header-align="center" label="含税金额（元）" min-width="154">
          <template #default="{ row }">{{ currency.format(row.amount) }}</template>
        </ElTableColumn>
        <ElTableColumn align="center" header-align="center" show-overflow-tooltip prop="date" label="交货日期" min-width="132" />
        <ElTableColumn align="center" header-align="center" label="订单状态" min-width="104">
          <template #default="{ row }">
            <ElTag :type="row.status === steps[0] ? 'warning' : row.status === steps[1] ? 'primary' : 'success'">{{ row.status }}</ElTag>
          </template>
        </ElTableColumn>
      </ElTable>
      <footer>
        <span>筛选合计 <strong>¥ {{ total }}</strong></span>
        <ElPagination v-model:current-page="page" layout="total, prev, pager, next" background :page-size="size" :total="results.length" />
      </footer>
    </section>
  </main>
  <ElDialog v-model="open" title="订单详情" width="min(520px, 94vw)" append-to-body destroy-on-close>
    <ElDescriptions v-if="detail" border :column="1">
      <ElDescriptionsItem label="采购单号">{{ detail.id }}</ElDescriptionsItem>
      <ElDescriptionsItem label="物料名称">{{ detail.item }}</ElDescriptionsItem>
      <ElDescriptionsItem label="供应商">{{ detail.supplier }}</ElDescriptionsItem>
      <ElDescriptionsItem label="含税金额">¥ {{ currency.format(detail.amount) }}</ElDescriptionsItem>
      <ElDescriptionsItem label="交货日期">{{ detail.date }}</ElDescriptionsItem>
      <ElDescriptionsItem label="订单状态">{{ detail.status }}</ElDescriptionsItem>
    </ElDescriptions>
    <template #footer><ElButton type="primary" @click="open = false">返回列表</ElButton></template>
  </ElDialog>
</template>

<style>
body {
  margin: 0;
  background: var(--wl-surface-page, var(--el-bg-color-page));
  color: var(--wl-text-primary, var(--el-text-color-primary));
  font: 14px/1.5 var(--wk-font-family-sans, "PingFang SC", "Microsoft YaHei", sans-serif);
  font-variant-numeric: tabular-nums;
}
#app {
  --accent: var(--wl-color-primary, var(--el-color-primary));
  --panel: var(--wl-surface-panel, var(--el-bg-color));
  --radius: var(--wl-radius-control, var(--el-border-radius-base));
  --line: var(--el-border-color-lighter);
}
.masthead, .brand, .brand strong, nav, h2, .category, .summary button, footer, .actions {
  display: flex;
  align-items: center;
}
.masthead, footer { justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.masthead {
  background: var(--panel);
  border-bottom: 1px solid var(--line);
  padding: 16px 28px;
}
.brand { gap: 12px; }
.brand svg { color: var(--accent); }
.brand strong { font-size: 19px; letter-spacing: .5px; }
.brand strong::after { content: ""; height: 18px; border-right: 1px solid var(--el-border-color); margin: 0 6px 0 18px; }
nav { background: var(--el-fill-color-light); padding: 4px; border-radius: calc(var(--radius) + 2px); }
nav button, .summary button {
  font: inherit;
  color: var(--el-text-color-regular);
  cursor: pointer;
  border: none;
  background: transparent;
  border-radius: var(--radius);
}
nav button { padding: 5px 16px; }
nav button:hover, .summary button:hover { color: var(--accent); }
nav button[aria-pressed="true"] {
  color: var(--accent);
  background: var(--panel);
  font-weight: 600;
  box-shadow: var(--el-box-shadow-lighter);
}
main {
  display: grid;
  grid-template-columns: clamp(202px, 17%, 250px) minmax(0, 1fr);
  gap: 16px;
  margin: 22px auto;
  padding: 0 24px;
  max-width: 1560px;
}
.panel {
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: calc(var(--radius) + 4px);
  background: var(--panel);
  min-width: 0;
}
aside.panel { padding-inline: 12px; }
h2 { font-size: 16px; gap: 8px; margin: 0 10px 18px; }
h2 .el-icon { color: var(--accent); }
.category { flex: 1; gap: 8px; padding-right: 12px; }
.category .el-icon { color: var(--accent); font-size: 16px; }
.category small { margin-left: auto; opacity: .75; font-size: 12px; }
.summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
}
.summary button {
  padding: 14px 18px;
  gap: 10px;
  border: 1px solid var(--line);
}
.summary button[aria-pressed="true"] {
  color: var(--accent);
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}
.summary .el-icon { font-size: 19px; }
.summary strong { margin-left: auto; font-size: 24px; font-weight: 600; }
.query { margin: 20px 0 calc(20px - var(--wl-form-gap, 0px)); display: flex; align-items: center; flex-wrap: wrap; gap: 12px 24px; }
.query .el-form-item, .actions { margin-bottom: var(--wl-form-gap); }
.query .el-form-item:first-child { flex: 1 0 280px; }
.actions { margin-left: auto; }
footer { padding-top: 20px; color: var(--el-text-color-regular); }
footer strong { margin-left: 6px; color: var(--el-text-color-primary); font-size: 16px; }
@media (max-width: 1050px) {
  .summary button { padding: 8px; gap: 4px; }
  .summary strong { font-size: 18px; }
  main { padding: 0 12px; }
}
@media (max-width: 820px) {
  main { grid-template-columns: minmax(0, 1fr); }
  aside.panel { max-height: 164px; overflow: auto; }
  .summary { grid-template-columns: repeat(2, 1fr); }
}
</style>
