# 规范 01：表格列（el-table-column / ag-grid）

## 适用组件
- `<el-table-column>` (Element Plus)
- AG Grid 列定义（`defineColumns` + `COLUMN_AUTO_MAP`）

---

## 规则 R001 与 R014　表头和列表内容统一居中

R001 检查数据格，R014 单独检查表头。标准和华新都要求**每一列的表头、数据各自在列宽内水平居中**，包括金额、日期、长文本、状态、序号、选择及操作。长文本优先按 R039 省略并提供完整内容，不改变对齐方向。固定列的 `fixed="left"` 只决定位置。

```vue
<el-table-column type="selection" width="55" fixed="left" align="center" header-align="center" />
<el-table-column prop="amount" label="金额" align="center" header-align="center" show-overflow-tooltip />
```

- Element Plus 的普通表头允许继承居中的正文。新建页面建议明确写出两项。仅指定 `header-align` 无法使正文居中，选择列必须同时指定两项。
- BaseTable / AG Grid 经 `defineColumns()` 补齐叶子列和分组表头的居中配置。不要把 `align`、`headerAlign` 或 `cellStyle.textAlign` 写成其他方向。已有底层接口兼容显式配置，静态偏移需要核对来源并修正，动态回调与共享配置需要运行时测量。
- 在浏览器逐列核对文本、链接、标签和选择框的中心与对应单元格中心。全选框与行复选框也须同轴，水平偏差不超过 1px。复测固定列、分组表头、翻页、列宽变化及换肤。不要把规则套到树缩进、展开详情、表单标签及编辑器内部。

表格进入编辑态时，仅 `.editable-cell` / `.always-editable-cell` / `.ag-cell-inline-editing` 退出普通文本单元格的左右 padding，让 editor 使用完整单元格宽度；非编辑列仍保留标准留白。

---

## 规则 R002：el-table 必须设置 empty-text

```vue
<!-- ❌ 错误：缺少 empty-text -->
<el-table :data="list">

<!-- ✅ 正确 -->
<el-table :data="list" empty-text="暂无数据">
```

---

## 规则 R039：长文本统一省略并悬停显示完整内容

原生 Element Plus 普通数据列必须声明 `show-overflow-tooltip`：

```vue
<el-table-column
  prop="customerName"
  label="客户名称"
  min-width="160"
  align="center"
  show-overflow-tooltip
/>
```

BaseTable / AG Grid 仍推荐通过 `defineColumns()` 声明，普通文本列会自动补
`showOverflowTooltip: true` 并优先使用平台原生 Tooltip。对于动态 Picker 或未经过
`defineColumns()` 的历史列，项目启动入口必须安装与 adapter 对应的 `runtime/profiles/*`
包级保护；其仅在真实溢出时提供兜底。非 AG 项目不得为了该能力引入 full legacy
`runtime/auto`。自定义渲染列、selection/index/expand、`wrapText`、`autoHeight`、
Tag、编辑列和操作列不会被强制。局部可用 `data-wl-ui-overflow="off"` 显式退出。

## 内容列宽与关键字段

- 表头、单位和排序入口保留可读空间。无数据或当前页整列为空时，显示原有表头并保持合理宽度，不让空列分掉多余空间。只有确认业务字段已下线或误配置时，才调整列定义。
- 物料编码、单据编号及需要完整核对的名称，由页面明确声明完整展示，按当前页实际显示值计算列宽。设置可接受的最大宽度，极长内容通过换行或可查看的完整文本兜底。普通列继续按 R039 处理。
- 内容不足一屏时，由有内容的列在各自上限内分配多余空间。内容宽于容器时，由表格内部横向滚动，保留固定列和操作列。无需新增空白列填充表格。
- 只调整显式启用的列。选择、序号、固定、操作列及用户已手动定宽的列保留原值。查询、翻页、缩放或恢复个性化配置时，用稳定列 ID 局部更新宽度，保留其他列状态和行交互。

接入方式和验收见[按内容设置表格列宽](../../docs/table-content-widths.md)。

---

## 行悬停与选中状态

- hover 使用客户品牌色 4% 透明度，只提示当前位置，不形成整条亮蓝色块。
- selected 使用客户品牌色 7% 透明度，并始终优先于 hover。
- 状态色只作用于数据行背景，不覆盖编辑输入框、校验态、Tag 和业务语义单元格底色。
- 不在业务页面重写 `.ag-row-hover`、`.ag-row-selected`、`hover-row` 或
  `current-row`；Element Table 与 AG Grid 均由化妆包统一管控。

---

## 规则 R004：操作列使用 renderOps / jh-op-btn

操作列按钮**不得**直接使用 `<el-button>` 或裸文本，必须通过 `renderOps` 渲染：

```typescript
// ✅ AG Grid defineColumns 方式
import { renderOps } from '@/components/ag-cell-renders'

defineColumns([
  // ...
  {
    field: 'ops',
    headerName: '操作',
    cellRenderer: (p) => renderOps(p, [
      { label: '修改', type: 'primary', show: (row) => row.status === 1 },
      { label: '作废', type: 'danger',  show: (row) => row.status === 1 },
      { label: '删除', type: 'danger',  show: (row) => row.status === 0 },
    ]),
  },
])
```

```vue
<!-- ✅ el-table 方式 -->
<el-table-column label="操作" align="center" width="120">
  <template #default="{ row }">
    <span class="jh-op-btn primary" @click="handleEdit(row)">修改</span>
    <span class="jh-op-btn danger"  @click="handleVoid(row)" v-if="row.status === 1">作废</span>
  </template>
</el-table-column>
```

---

## 规则 R009：选择列宽度标准

| 列类型        | 宽度     |
|-------------|----------|
| 序号列 (index) | 60px    |
| 多选列 (selection) | 55px |
| 普通固定列   | 按内容估算，最小 80px |

---

## 状态列固定右侧 + 色块渲染

```typescript
// ✅ 状态映射 + 渲染函数（文件顶部定义）
const STATUS_TAG_MAP: Record<string, { label: string; type: '' | 'success' | 'warning' | 'danger' | 'info' }> = {
  '0': { label: '停用', type: 'danger' },
  '1': { label: '启用', type: 'success' },
}

function renderStatusTag(val: string) {
  const cfg = STATUS_TAG_MAP[val]
  if (!cfg) return ''
  return h(ElTag, { type: cfg.type }, { default: () => cfg.label })
}
```

```typescript
// ✅ defineColumns 中引用
{ field: 'enableStatus', headerName: '启用状态', pinned: 'right', defaultSlot: renderStatusTag }
```

---

## COLUMN_AUTO_MAP 自动配置

`defineColumns` 会根据 `COLUMN_AUTO_MAP` 自动为以下字段设置标准格式：

| field 包含关键字 | 自动效果 |
|----------------|---------|
| `checkNo`      | renderBadge 徽章渲染 |
| `level`, `classify` | renderClassifyTag 分级渲染 |
| `status`       | 提示需自定义 renderStatusTag |
| `createTime`, `updateTime` | 宽度 160px |
