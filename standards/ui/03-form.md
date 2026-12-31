# 规范 03：表单（el-form）

## 规则 R008：标签宽度按内容和列宽预算确定

`150px` 是静态扫描预警下限，不是固定模板宽度。对 `el-form`、`BaseForm`、`BaseQuery`，应以最长实际标签（包括单位、中英文混排）及当前字体测量所需宽度；jh/Base 封装可能将标签强制单行省略。

每列需同时容纳标签、间距和至少 `160px` 的输入区。放宽标签后若输入区不足，应先减少列数或设置响应式断点，而不是全局覆盖 `.com-text` 或压缩输入框。只在受影响的表单内调整；tooltip 仅作补充。浏览器回归检查宽/窄屏的标签 `scrollWidth <= clientWidth`、输入区宽度及无交叠。

```vue
<!-- ❌ 错误：100px 会截断9字标签 -->
<el-form :model="form" label-width="100px"></el-form>
```

## 规则 R044：密集多列表单的超宽标签预算

静态 `label-width >= 240px`，或动态绑定中包含 `240px` 以上的字面量兜底值，且声明多列时，扫描器只标记人工复核，**不自动改宽度**。无法静态判断的动态值不猜测。宽标签占据每列左侧，短标签右对齐后首列形成大面积空白；这与 R008 的“过窄截断”是同一预算的两端。

修复顺序：先量最长实际标签（含单位），再按每列 `标签宽 + 间距 + 输入区 ≥ 160px` 设局部宽度与响应式列数；卡片左右使用相同内边距。仅修改该表单容器，保留其他业务表单原布局。以宽屏、窄屏的真实 DOM 几何验收：标签不截断、左右外边距接近、输入区不小于 160px、字段无交叠；中文和英数混排均需检查。

```vue
<!-- 按真实字段测量后选择局部宽度，数字仅为示例 -->
<BaseForm :items="actualItems" :columns="responsiveColumns" label-width="184px" />
```

## 自定义“文本输入 + 上下步进”复合控件

炉号等字母数字混合字段不可换成纯数字输入。此类控件外壳负责**唯一**边框、圆角、hover/focus/error/disabled 状态；内部文本输入与两个按钮不得各画一层框。外壳高度用 `--wk-form-control-height`，按钮区宽度用 `--wk-form-number-controls-width`，上下各占半高并由一条水平线分隔，图标尺寸和颜色沿用数字输入步进区。保留按钮的 `type="button"`、可辨认名称、键盘焦点和禁用语义，不改变炉号进退算法。

项目自有复合控件根 class 建议包含 `stepper`，这样 R040 会将未登记结构纳入人工审查；明确边框所有者、高度策略及老/新版 Element DOM 后再登记结构契约。R040 不会自动套用全局 `.el-input-number` 样式到文字输入，也不自动修复，因为这会误伤组件状态和交互。

---

## 规则 R006：输入、选择、日期与时间控件必须加 size="small"

系统统一使用 small 尺寸，与表格行高匹配：

```vue
<!-- ❌ 错误 -->
<el-input v-model="form.name" />
<el-select v-model="form.type"></el-select>
<el-date-picker v-model="form.date" />
<el-time-picker v-model="form.time" />
```

---

## 规则 R007：el-date/time-picker 必须加 style="width:100%"

date-picker 默认宽度固定，在 grid 布局中需撑满列宽：

```vue
<!-- ❌ 错误 -->
<el-date-picker v-model="form.date" type="date" />

<!-- ✅ 正确 -->
<el-date-picker v-model="form.date" type="date" style="width:100%" />
<el-time-picker v-model="form.time" style="width:100%" />
```

---

## 规则 R042：日期输入和弹层几何分别限定

Element Plus 的日期输入根节点是 `.el-date-editor`，Teleport 到 `body` 的日期面板反而
带有 `.el-date-picker`。下面的写法会同时放大弹层，叠加旧项目的 position/inset 后可能
直接变成全屏：

```scss
// ❌ 会误伤日期弹层
.el-date-picker { width: 100%; }

// ✅ 只设置输入组件
.query-form .el-date-editor { width: 100%; }

// ✅ 弹层定制必须从真实 popper 限定
.el-picker__popper .el-date-picker { width: auto; }
```

包内 `_picker.scss` 已提供最后一道弹层几何保护；如业务确实需要完全自定义弹层，可通过
`popper-class="wl-ui-picker-geometry-off"` 显式退出。

R042 检查 Vue 内嵌样式和独立 CSS/SCSS，包括嵌套规则中的单日历、日期范围和月份范围面板。
全局全宽、全高或固定定位会报告明确错误。固定尺寸和定制弹层的全宽几何需根据面板实际用途复核。
例如 `max(100%, 100vw)` 把面板最小宽度撑到视口，按全宽处理。
`var(--panel-w, 100vw)` 要核对实际变量和回退值，标记复核。
`min(100vw, 760px)` 有明确上限，不凭其中的 `100vw` 报全宽。
从触发器父级的输入选择器调整输入，从当前 popper 调整面板。对 Sass 插值、动态样式和门户级联，依据实际浏览器结果定位。

日期弹层按内容最小宽度收敛，日、月、年网格填满所属内容区。范围弹层两个日历各占
日历区一半，快捷项侧栏单独占宽。排查右侧空白时，测量弹层、内容区和网格的边界，
检查是否同时存在外框固定宽度与内列 `width:auto` 或固定网格宽度。修复后验证单日历
的日期、日期时间、周、月、年，以及日期范围、带时间范围、月份范围、快捷项和窄窗口。
确认只保留组件原有的内边距，日历内容可选且窄屏可在弹层内滚动。

---

## 规则：表单控件圆角必须统一

输入、选择、日期、数字输入、级联、自动完成、textarea、上传拖拽区都属于表单控件家族，圆角必须使用统一 token：

```scss
--wk-form-control-radius
```

业务页面不要给单个控件硬编码不同 `border-radius`。确有特殊场景时，在页面容器覆盖 token，而不是逐个控件写死。

---

## 规则：label 与控件间距、单行控件高度必须统一

左侧 label 与右侧输入、选择、日期、数字输入、级联、自动完成等单行控件的横向间距统一为：

```scss
--wk-form-label-control-gap: 16px;
```

单行表单控件高度统一为：

```scss
--wk-form-control-height: 26px;
```

textarea 不强制 26px 高度，只继承统一圆角、字体和状态样式。

多标签、人员/部门多选等复合输入同样不能强制固定为 26px。它们使用
`--wk-form-control-height` 作为最小高度，无内容时与普通单行控件对齐，标签换行后允许外壳自然增高。
复合控件只能由最外层 wrapper 绘制默认、hover、focus、error、disabled 边框；内部编辑 input
必须保持无描边，避免边框消失、内容裁切或出现双描边。

所有非薄封装复合控件必须登记到 `standards/component-structures.json`，明确根节点、边框
所有者、内部无描边层、高度策略、状态与 Teleport 出口，并提供真实 DOM fixture。R040
发现疑似未知结构时只要求人工评审，不自动改写；禁止在结构未确认前扩大全局 Element 选择器。

---

## 规则：紧凑业务表单字号统一为 12px

页面正文仍使用 14px；业务表单的 label、输入值、选择值、picker、textarea、
数字输入框和 placeholder 统一使用：

```scss
--wk-form-font-size: 12px;
```

该规则同时覆盖 Element Plus 2.2 直挂 input DOM、2.3+ wrapper DOM 与 jh-* 封装，
登录页及 `.wl-ui-skin-exempt` / `data-wl-ui-skin="off"` 定制页不参与覆盖。

---

## 规则：textarea 与数字输入框只保留一层状态边框

- textarea 默认使用中性 1px 边框，hover 使用 hover 边框色，focus 强制使用品牌色
  1px 实线与轻外环，不能只依赖平台已有 box-shadow。
- 数字输入框兼容 `.el-input-number > .el-input__wrapper` 和
  `.el-input-number.el-input__wrapper` 两种 DOM；由 wrapper 层绘制唯一边框，
  内部 input 不得再画第二层边框。
- `jh-input-number` 的复合根仍是唯一边框所有者；内层 `.el-input__wrapper`
  只补 11px 左侧文本起始间距，不重置 `textAlign`，不改右侧 controls 或单位后缀。
- error / disabled 状态继续分别使用危险色和禁用色，不得被 focus 覆盖。

---

## 规则 R045：平台字段从配置层关闭冒号

Element Plus 原生控件、picker 类控件和 jh-\* 封装控件的 label 后不强制追加 `:`。`@jhlc/jh-ui` 的 `.has-colon .com-text:after` / `.text-line-2:after` 冒号注入由 wl-skills-ui 统一屏蔽，避免 input / select / picker 之间出现有的带冒号、有的不带冒号。

冒号有**两条注入路径，CSS 屏蔽只覆盖第一条**，必须双保险：

1. **CSS 伪元素注入**：`.has-colon .el-form-item__label .com-text::after`——已由 `styles/vendors/_jh-ui.scss` 通杀。
2. **组件文本拼接注入**：BaseForm **原生控件分支**按字段级 `showColon`（`BaseFormItemDesc` / `BaseQueryItemDesc` 可选项，**平台默认 `true`**）把 `：` 直接拼进 label 文本节点——CSS 杀不掉文本，残留即此因（案例：wl-ui-produce 炼钢 `runtime.ts` 构造器未配，2026-10-30 修复）。

**硬性要求**：
- 公共 item 构造器（如各域 page-factory 的 `toQueryItems` / `toFormItems`）必须显式输出 `showColon: false`，禁止依赖 CSS 屏蔽兜底；
- 新封装表单组件禁止在 label 文本内自带 `：`；
- 平台 `showColon` 默认值翻转（默认 false）之前，新页面唯一合规写法是配置层关闭。

R045 对采用 jh/Base 平台 Profile 的项目执行 AST 检查，覆盖 Vue 及独立 JS/TS
字段构造器，不能只扫描 `.vue` 后宣称公共 `runtime.ts` 已验证。缺省/静态 true 和
静态 label 尾部冒号可经 `wl-ui fix --only R045 --dry-run` 预演，再按计划应用并复扫。
动态值、未知展开和动态文本后缀仅提示人工复核；不自动覆盖业务分支，不扩到未知封装
或原生 Element 项目。CSS 屏蔽与配置层检查分别验证，读规范或扫描通过均不代替真实
宽/窄屏 DOM 中的 label 文本验收。


---

## 布局标准

### 列数与可用宽度

- 独立作业页/实绩页的主表单最多 4 列；不得为了“一行塞完”使用 5～8 列。
- 单个控件的实际可输入宽度应不小于 160px；标签较长、单位较多或容器变窄时，应主动降为 3 列。
- 字段很多时优先分区、Tab 或“展开更多”，不要压缩输入框。默认区域建议控制在 4～6 行。
- 数字输入若业务不依赖步进操作，应设置 `controls=false`，避免步进按钮挤占内容宽度。

### 搜索区（列表页顶部）

```vue
<el-form :inline="true" :model="queryForm" size="small">
  <el-form-item label="关键词">
    <el-input v-model="queryForm.keyword" size="small" placeholder="请输入" />
  </el-form-item>
  <el-form-item label="状态">
    <el-select v-model="queryForm.status" size="small" placeholder="请选择" clearable>
      <el-option label="启用" :value="1" />
      <el-option label="停用" :value="0" />
    </el-select>
  </el-form-item>
  <el-form-item>
    <el-button type="primary" size="small" icon="Search" @click="handleSearch">搜索</el-button>
    <el-button size="small" icon="Refresh" @click="handleReset">重置</el-button>
  </el-form-item>
</el-form>
```

### 弹窗表单（新增/修改）

```vue
<el-form ref="formRef" :model="form" :rules="rules" label-width="150px">
  <el-row :gutter="20">
    <el-col :span="12">
      <el-form-item label="名称" prop="name">
        <el-input v-model="form.name" size="small" />
      </el-form-item>
    </el-col>
    <el-col :span="12">
      <el-form-item label="日期" prop="date">
        <el-date-picker
          v-model="form.date"
          type="date"
          style="width:100%"
          size="small"
        />
      </el-form-item>
    </el-col>
  </el-row>
</el-form>
```

---

## 复杂表单判断

| 条件                    | 方案                      |
| ----------------------- | ------------------------- |
| 字段 ≤ 15，无子表       | 弹窗（`el-dialog`）       |
| 字段 > 15，或含多个子表 | 独立路由页（`/xxx-form`） |
| Tab > 3 个              | 独立路由页                |

---

## 校验规则命名

```typescript
const rules = {
  name: [{ required: true, message: "请输入名称", trigger: "blur" }],
  type: [{ required: true, message: "请选择类型", trigger: "change" }],
  date: [{ required: true, message: "请选择日期", trigger: "change" }],
};
```
