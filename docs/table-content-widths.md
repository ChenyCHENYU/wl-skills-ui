# 按内容设置表格列宽

`planTableColumnWidths` 供需要按当前页数据定列宽的表格按列开启。传入当前显示的叶子列、当前页行数据和同一表格可分给列的实际宽度。序号、选择、固定、操作和用户手动调宽的列传 `{ key, width }`，只占宽度预算。隐藏列不传入。

- 内容列按表头、留白和当前页显示值定宽。普通文本取第 95 百分位，标记 `fit: "full-text"` 的列取当前页最长值；两种模式均受显式 `minWidth` 和 `maxWidth` 约束。
- 标签、日期和字典用渲染后的文字测量。真实的 `0`、`false` 是有效值；如果界面用破折号提示缺值，`readText` 仍应返回空值。
- 无行或整列为空时保留表头宽度和最小宽度。剩余空间只在有内容的列之间分配，到达最大宽度后多余空间留在容器。空间不足时保留内容宽度，让表格内部滚动。传入宽度为 `0` 的隐藏容器不会产生调整计划。
- 为表头和单元格传入各自实际字号的文本测量函数。表头排序图标、Tag 内边距等可以计入 `headerExtraWidth` 或 `cellExtraWidth`。超出上限的内容保留已有的完整文本提示或换行能力。

## AG Grid 接入

`applyGridContentColumnWidths` 通过公开 API 读取显示列和当前宽度，仅将变化按列 ID 应用到宽度这一项。固定列和手动调宽列由原配置或用户状态管理。参与内容宽度计算的列使用同一套 `minWidth`/`maxWidth`，宽度计算交给这一处处理。相关接口见 [AG Grid 列状态](https://www.ag-grid.com/javascript-data-grid/column-state/) 和 [Grid API](https://www.ag-grid.com/javascript-data-grid/grid-api/)。

```ts
import type { GridApi } from "ag-grid-community";
import {
  applyGridContentColumnWidths,
  type TableColumnWidthOptions,
  type TableContentColumn,
} from "@agile-team/wl-skills-ui/runtime";

interface MaterialRow {
  materialName?: string;
}

const contentColumns = new Map<string, TableContentColumn<MaterialRow>>([
  ["materialName", {
    header: "物料名称",
    readText: (row) => row.materialName,
    minWidth: 132,
    maxWidth: 300,
    headerExtraWidth: 36,
    cellExtraWidth: 20,
    fit: "full-text",
  }],
]);

function fitMaterialColumns(
  api: GridApi<MaterialRow>,
  pageRows: readonly MaterialRow[],
  options: TableColumnWidthOptions,
  manuallySized: ReadonlySet<string>,
) {
  return applyGridContentColumnWidths(api, pageRows, {
    ...options,
    contentColumns,
    manuallySized,
  });
}
```

恢复个性化状态后填入已有的手调列 ID，之后在用户主动拖动列宽结束时同步该清单。等容器可见、首批数据加载、翻页、列配置恢复或实际容器宽度变化后更新。容器宽度扣除表格内的列工具条、边框和占空间的滚动条，包含固定列。对连续 resize 合并更新，由实际容器变化触发，保持一次宽度写入。平台封装未暴露所需 Grid API 时，沿用其现有列布局能力。

原生 Element Table 可以把计算值绑定到叶子列 `width`，固定及手调的宽度继续按原值绑定。由该计划负责填宽的表格可用 `:fit="false"` 避免再由 Element Table 按 `min-width` 扩展空列。包内函数不会接管表格实例、修改列定义或注册全局观察器。

## 验收

| 场景 | 应看到的效果 |
| --- | --- |
| 空表、部分列无值 | 表头完整，空状态完整，已有列按合理最小宽度展示，无额外空白占位列 |
| 显示字典标签、长编码和名称 | 按显示值定宽，可容纳的业务关键文本完整，超出上限可查看全文 |
| 窄窗、宽窗 | 窄窗的横向滚动限于表格，宽窗只有有内容的列在上限内加宽 |
| 手调列宽、固定、隐藏及排序后翻页 | 用户设置保留，固定及操作列稳定，只有仍开启内容宽度的显示列更新 |
