---
description: |
  jh-* 前缀的封装组件系列（不限于 jh-form / jh-table / jh-tree / jh-pagination / jh-drag-col）
  的识别、诊断和修复规则。Layer L2，优先级 #2（次于 Base*）。
applyTo: "**/*.vue"
---

# jh 系列平台组件样式适配

> Layer L2 · Vendor priority **#2**

## Detect（识别）

所有 `<jh-*>` 标签均归入本 Skill。下表是当前项目集群的代表性基线，不是完整清单。

| 类型          | 子组件        | 标签              | 关键类名                                                                                                                   | 治理方式                                     |
| ------------- | ------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| SCSS 皮肤适配 | `@jhlc/jh-ui` | —                 | `.com-text` / `.text-line-2` / `.com-input` / `.com-picker` / `.com-reference-picker` / `.com-textarea` / `.com-input-tip` | `styles/vendors/_jh-ui.scss`                 |
| 专项样式覆盖  | jh-tree       | `<jh-tree>`       | `.jh-tree` / `.base-tree`                                                                                                  | `styles/vendors/_jh-tree.scss`               |
| 专项样式覆盖  | jh-pagination | `<jh-pagination>` | `.jh-pagination`                                                                                                           | `styles/vendors/_jh-pagination.scss`         |
| 专项样式覆盖  | jh-drag-col   | `<jh-drag-col>`   | `.drag-col-container` / `.drag-left` / `.slider-col`                                                                       | `styles/vendors/_jh-drag-col.scss`           |
| 专项样式覆盖  | jh-drag-row   | `<jh-drag-row>`   | `.drager_row` / `.drager_top` / `.drager_bottom` / `.slider_row`                                                           | `styles/vendors/_jh-drag-row.scss`           |
| 通用规则治理  | jh-table      | `<jh-table>`      | `.jh-table`                                                                                                                | 继承 L0 tokens + L1 table 视觉原则           |
| 通用规则治理  | jh-form       | `<jh-form>`       | `.jh-form`                                                                                                                 | 继承 L0 tokens + L1 form 视觉原则            |
| 通用规则治理  | 其它 jh-\*    | `<jh-*>`          | `.jh-*` / 组件内部 Element Plus 类                                                                                         | 先按 jh 通用规则治理，复杂结构再升级专项样式 |

### `@jhlc/jh-ui` SCSS 皮肤包识别

**推荐组合（钉死版本）**：`@jhlc/jh-ui@3.1.0` + `element-plus@2.2.6-prod.3`。详见 `docs/compat-matrix.md` 与 `skills/_meta/_compat/vendors.json` 的 `jh.compat` 字段。

项目同时安装 `@jhlc/jh-ui` 与 `element-plus@2.2.x` 时，输入控件 DOM 为 `.el-input > .el-input__inner`（**无 `.el-input__wrapper`**，EP 2.3.0 起才引入），表单 label 文本被包成 `<span class="com-text">` 或 `.text-line-2`，并由 `.has-colon .com-text:after` / `.text-line-2:after` 注入冒号。`_jh-ui.scss` 已精准覆盖：

- label `.com-text` / `.text-line-2` 单行省略 + has-colon 冒号屏蔽
- EP 2.2.x `.el-input__inner` 26px 高度、圆角 / focus / error 三态
- jh-picker / reference-picker 的 `.com-picker` / `.com-reference-picker` 输入高度兜底
- common-core 多标签/人员选择器的 `.com-input-multi-tag-wrap` 使用 26px 最小高度并允许标签换行自然增高；只由外层绘制统一状态边框，内部编辑 input 不重复描边
- common-core 复合结构统一登记在 `standards/component-structures.json`；R040 遇到未登记的疑似 picker/multiple/tag 混合 wrapper 时只提示人工核对，不允许直接放大通用 Element 选择器
- jh-select / jh-date-picker 的 `.el-select.is-focus` / `.el-input.is-focus` 兼容
- 必填星号在 inline-flex label 下显式声明颜色

**反例**（常见错误覆盖姿势）：

- ❌ 在 jh-ui 项目里用 `.el-input__wrapper.is-focus` —— EP 2.2.x 没有 `__wrapper`，规则永不生效。
- ❌ 直接给 `.el-form-item__label` 写 `text-overflow: ellipsis` —— jh-ui 把它设为 `inline-flex`，文本在 `.com-text` 里，省略不会触发。
- ❌ 给 `.el-form-item__label` 加 `padding-right` 期望腾出冒号位 —— 表单 label 不强制冒号，`.has-colon .com-text:after` / `.text-line-2:after` 已由 `_jh-ui.scss` 统一屏蔽。
- ❌ 在不确定 EP 版本的情况下下笔修复 —— 必须先跑 `wl_ui_detect_skin` 或 `wl-ui check` 看 I005 结果。

## Diagnose

分屏内多个页签含 AG Grid 时，R046 提示按包根 `standards/ui/08-scroll-height-lifecycle.md` 验证隐藏空表、详情开关与菜单返回的高度稳定性。先检查包内守护和真实 DOM，禁止直接给业务页加全局裁切或固定高度上限。

- ❌ 自行给 `.jh-tree` 写颜色覆盖（应用全局 `vendors/_jh-tree.scss`）
- ❌ jh-drag-col 内自定义 padding 破坏拖拽条对齐
- ❌ jh-drag-row 上下分栏缺可收缩高度链，拖动后仅靠 pane 的 `overflow:hidden` 裁切 AG Grid；AG 项目必须接入 `runtime/profiles/legacy-jh-ag`，由 ResizeObserver 通知表格内部重布局，禁止给外层随意加滚动条
- ❌ 页面自行重画 `.slider_row`；手柄必须统一使用 `_jh-drag-row.scss` 的细分隔线 + 三点胶囊
- ❌ jh-pagination 未对齐到右侧（同 R011）
- ❌ jh-form 内不用 `size="small"` 控件（同 R006）
- ❌ 发现新的复杂 `<jh-*>` 组件后只在页面局部写补丁，而不沉淀到 L2 Project Vendors
- ❌ 新复合结构未登记边框所有者、高度策略、内部无描边层与 Teleport 出口就直接写全局覆盖（R040）

## Repair

### A 类

- 控件 size 缺失 → 补 `size="small"`
- 表单内日期选择器无宽度 → `style="width:100%"`（R007）

### B 类

- 直接全局覆盖 `.jh-*` → 改为引入 `wl-skills-ui/styles` 由 vendors 层处理
- `jh-drag-row + AG Grid` → 启动入口引入一次 `@agile-team/wl-skills-ui/runtime/profiles/legacy-jh-ag`，详见 `docs/split-grid-resize.md`
- 新的复杂 `<jh-*>` 组件 → 先判断是否只是 Element Plus 薄封装；若不是，应新增 `styles/vendors/_jh-xxx.scss` 和对应 Skill/检测规则

## 全局样式来源

- `styles/vendors/_jh-ui.scss`
- `styles/vendors/_jh-tree.scss`
- `styles/vendors/_jh-pagination.scss`
- `styles/vendors/_jh-drag-col.scss`
- `styles/vendors/_jh-drag-row.scss`

## 新增 jh 专项覆盖准入

满足任一条件时，应从通用规则治理升级为专项样式覆盖：

- 组件内部包含多个 Element Plus 组件或复杂 DOM 结构
- 默认样式明显偏离当前项目集群 tokens / spacing / radius
- 高频出现在列表、树表、弹窗、详情、上传、流程等核心页面
- scanner 或人工审计反复发现相同视觉问题
- AI 按通用规则无法稳定修复
