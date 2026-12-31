<script setup lang="ts">
import { computed, ref, type Ref } from "vue";
import { FolderOpened, RefreshLeft, Search, View, Fold, Expand } from "@element-plus/icons-vue";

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
const modes = ["框架采购", "询价采购", "直接采购"];
const showTree = ref(true);
const mode = ref("");
const sampleStates = [0, 1, 2, 1, 1, 0, 2, 1, 1, 1, 2];
const orders = Array.from({ length: 34 }, (_, i) => {
  const [group, item, supplier, price] = materials[i % materials.length];
  return {
    id: "PO-2609" + (1036 - i), group, item, supplier, mode: modes[(i + Math.floor(i / 9)) % 3],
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
const filter = ref({ keyword: "", date: "", mode: "" });
const page = ref(1);
const size = ref(20);
const scoped = computed(() => orders.filter(row =>
  (selected.value === "全部物料" || row.group === selected.value || row.item === selected.value)
  && (!filter.value.mode || row.mode === filter.value.mode)
  && (!filter.value.date || row.date === filter.value.date)
  && [row.id, row.item, row.supplier].some(value => value.includes(filter.value.keyword)),
));
const byStatus = (value: string) => value === statuses[0] ? scoped.value : scoped.value.filter(row => row.status === value);
const results = computed(() => byStatus(status.value));
const rows = computed(() => results.value.slice((page.value - 1) * size.value, page.value * size.value));
const currency = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2 });
const total = computed(() => currency.format(results.value.reduce((sum, row) => sum + row.amount, 0)));
const detail = ref<typeof orders[number]>();
const open = ref(false);

function view(row: typeof orders[number]) {
  detail.value = row;
  open.value = true;
}

function search() {
  filter.value = { keyword: keyword.value.trim().toUpperCase(), date: delivery.value, mode: mode.value };
  page.value = 1;
}

function reset() {
  selected.value = tree[0].label;
  status.value = statuses[0];
  keyword.value = delivery.value = mode.value = "";
  search();
}
</script>

<template>
  <header class="masthead">
    <div class="brand"><span>采购管理</span><span aria-hidden="true">/</span><strong>采购订单</strong>
      <span class="badge">组件示例 · 模拟数据</span>
    </div>
    <nav v-if="current && select" aria-label="切换设计体系">
      <button v-for="(name, id) in themes" :key="id" :aria-pressed="current.value === id" @click="select(id)">{{ name }}</button>
    </nav>
    <span v-else class="badge">企业试色 · 未发布</span>
  </header>

  <main :class="{ wide: !showTree }">
    <aside v-show="showTree" class="panel">
      <h2>物料分类</h2>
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

    <section class="ledger">
      <ElForm class="query panel" @submit.prevent="search">
        <ElFormItem label="关键词">
          <ElInput v-model="keyword" placeholder="订单号、物料或供应商" clearable />
        </ElFormItem>
        <ElFormItem label="采购方式">
          <ElSelect v-model="mode" placeholder="全部" clearable>
            <ElOption v-for="item in modes" :key="item" :value="item" :label="item" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="交货日期">
          <ElDatePicker v-model="delivery" type="date" value-format="YYYY-MM-DD" placeholder="选择日期" :default-value="new Date(2026, 8, 1)" />
        </ElFormItem>
        <div class="actions">
          <ElButton type="primary" :icon="Search" native-type="submit">查询</ElButton>
          <ElButton :icon="RefreshLeft" @click="reset">重置</ElButton>
        </div>
      </ElForm>
      <div class="panel results">
        <div class="toolbar">
          <button class="toggle" :aria-label="showTree ? '收起物料分类' : '展开物料分类'" :aria-expanded="showTree" @click="showTree = !showTree">
            <ElIcon><Fold v-if="showTree" /><Expand v-else /></ElIcon>
          </button>
          <div class="filters" role="group" aria-label="按订单状态筛选">
            <button v-for="name in statuses" :key="name" :aria-pressed="name === status" @click="status = name; page = 1">
              {{ name }} <span>{{ byStatus(name).length }}</span>
            </button>
          </div>
          <span class="total">含税合计 <strong>¥ {{ total }}</strong></span>
        </div>
        <ElTable :data="rows" row-key="id" height="100%" border empty-text="无匹配订单，请调整筛选条件">
          <ElTableColumn type="index" :index="(page - 1) * size + 1" width="58" label="序号" align="center" header-align="center" />
          <ElTableColumn align="center" header-align="center" label="采购单号" min-width="140">
            <template #default="{ row }">
              <ElLink type="primary" @click="view(row)">{{ row.id }}</ElLink>
            </template>
          </ElTableColumn>
          <ElTableColumn align="center" header-align="center" show-overflow-tooltip prop="item" label="物料名称" min-width="112" />
          <ElTableColumn align="center" header-align="center" show-overflow-tooltip prop="supplier" label="供应商" min-width="112" />
          <ElTableColumn align="center" header-align="center" prop="mode" label="采购方式" min-width="100" />
          <ElTableColumn align="center" header-align="center" label="含税金额（元）" min-width="154">
            <template #default="{ row }">{{ currency.format(row.amount) }}</template>
          </ElTableColumn>
          <ElTableColumn align="center" header-align="center" show-overflow-tooltip prop="date" label="交货日期" min-width="132" />
          <ElTableColumn align="center" header-align="center" label="订单状态" min-width="104">
            <template #default="{ row }">
              <ElTag size="small" effect="dark" :type="row.status === steps[0] ? 'warning' : row.status === steps[1] ? 'primary' : 'success'">{{ row.status }}</ElTag>
            </template>
          </ElTableColumn>
          <ElTableColumn align="center" header-align="center" label="操作" fixed="right" width="70">
            <template #default="{ row }">
              <ElButton link type="primary" :icon="View" :aria-label="'查看订单 ' + row.id" title="查看详情" @click="view(row)" />
            </template>
          </ElTableColumn>
        </ElTable>
        <footer>
          <span>共 {{ results.length }} 条</span>
          <ElPagination v-model:current-page="page" v-model:page-size="size" :page-sizes="[10,20,30]" layout="prev, pager, next, sizes" background :total="results.length" @size-change="page = 1" />
        </footer>
      </div>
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
  font: var(--wl-font-size-body, 14px)/1.5 var(--wk-font-family-sans, "PingFang SC", "Microsoft YaHei", sans-serif);
  font-variant-numeric: tabular-nums;
}
#app {
  --accent: var(--wl-color-primary, var(--el-color-primary));
  --panel: var(--wl-surface-panel, var(--el-bg-color));
  --radius: var(--wl-radius-control, var(--el-border-radius-base));
  --line: var(--el-border-color-lighter);
}
#app { height: 100dvh; display: flex; flex-direction: column; }
.masthead, .brand, nav, footer, .actions, .toolbar, .category, .filters {
  display: flex;
  align-items: center;
}
.masthead, footer { justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.masthead {
  background: var(--panel);
  border-bottom: 1px solid var(--line);
  padding: 8px 16px;
  min-height: 30px;
}
.brand { gap: 10px; color: var(--el-text-color-regular); }
.brand strong { color: var(--el-text-color-primary); }
.badge { font-size: 12px; color: var(--el-text-color-regular); background: var(--el-fill-color-light); padding: 2px 8px; border-radius: 4px; }
nav { background: var(--el-fill-color-light); padding: 2px; border-radius: var(--radius); }
nav button, .toolbar button {
  font: inherit;
  color: var(--el-text-color-regular);
  cursor: pointer;
  border: none;
  background: transparent;
  white-space: nowrap;
}
nav button { padding: 4px 14px; border-radius: var(--radius); font-size: 13px; }
nav button:hover, .toolbar button:hover { color: var(--accent); }
nav button[aria-pressed="true"] {
  color: var(--accent);
  background: var(--panel);
  font-weight: 600;
  box-shadow: var(--el-box-shadow-lighter);
}
main {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: clamp(200px, 17%, 250px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 12px;
  padding: 10px;
}
main.wide { grid-template-columns: minmax(0, 1fr); }
.panel {
  border-radius: var(--wl-panel-radius);
  background: var(--panel);
  min-width: 0;
}
aside.panel { padding: 0 8px 8px; overflow: auto; }
h2 { font-size: var(--wl-font-size-body); margin: 0 6px 6px; padding: 13px 0; border-bottom: 1px solid var(--line); }
.category { flex: 1; gap: 6px; padding-right: 10px; }
.category .el-icon { color: var(--accent); }
.category small { margin-left: auto; opacity: .75; font-size: 12px; }
.ledger { display: grid; min-height: 0; grid-template-rows: auto minmax(0,1fr); gap: 12px; }
.query {
  display: grid;
  grid-template-columns: minmax(220px, 1.25fr) repeat(2, minmax(180px, 1fr)) auto;
  padding: 14px;
  gap: var(--wl-form-gap) 22px;
  align-items: center;
}
#app .query .el-form-item { margin-bottom: 0; min-width: 0; }
.query .el-date-editor { width: 100%; }
.actions { justify-self: end; }
#app .actions .el-button { height: var(--wl-form-height); padding-block: 0; font-size: var(--wl-form-font-size); }
.results { padding: 0 14px; min-height: 0; display: grid; grid-template-rows: auto minmax(0,1fr) auto; }
.toolbar { gap: 10px; flex-wrap: wrap; padding: 8px 0; }
.toolbar .toggle { display: grid; place-items: center; font-size: 17px; color: var(--accent); padding: 5px; border-right: 1px solid var(--line); padding-right: 12px; }
.filters { gap: 2px; flex-wrap: wrap; }
.filters button { padding: 5px 10px; border-radius: var(--radius); }
.filters span { margin-left: 3px; font-size: 12px; }
.filters button[aria-pressed="true"] {
  color: var(--accent);
  background: var(--el-color-primary-light-9);
  font-weight: 600;
}
.total { margin-left: auto; color: var(--el-text-color-regular); font-size: 13px; }
.total strong { margin-left: 4px; color: var(--el-text-color-primary); }
footer { padding: 10px 0; color: var(--el-text-color-regular); }
@media (max-width: 1100px) {
  .query { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filters button { padding: 5px; }
}
@media (max-width: 820px) {
  main { grid-template-columns: minmax(0,1fr); grid-template-rows: auto minmax(0, 1fr); }
  main.wide { grid-template-rows: minmax(0, 1fr); }
  aside.panel { max-height: 140px; }
}
@media (max-width: 620px), (max-height: 550px) {
  #app { min-height: 100dvh; height: auto; }
  main { display: block; }
  aside.panel { margin-bottom: 10px; }
  .ledger { grid-template-rows: auto 520px; }
  .query { grid-template-columns: 1fr; }
  .toolbar { gap: 4px; }
  .filters button { font-size: 12px; }
  footer .el-pagination { flex-wrap: wrap; row-gap: 8px; }
}
</style>
