# 主题接入与验收

首次选型见[平台与业务接入](enterprise-themes.md)。要新增集群，先交给设计方一份[附带两套实拍的选型单](theme-forms.md)。

业务项目继承平台选择的风格。设计团队维护品牌差异，组件团队消费语义变量，业务开发者只处理页面行为。应用仓库无需保存客户色板、Excel、主题生成器或其他客户的模板。

## 先看同一张采购订单

以下截图使用相同的 Vue 页面、Element Plus 和 34 条合成订单。点击订单可看详情，支持收起分类、按方式和日期查询、筛选状态、切换每页条数。示例只验证主题和基础组件，实际项目的 BaseTable、AG Grid 或私有组件需在各自页面验收。

### 新项目默认 · 华新

![华新主题的采购订单](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.26.0/docs/images/theme-walsin.png)

### 可选主题 · 标准

![标准主题的采购订单](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.26.0/docs/images/theme-base.png)

### 已有子应用 · 华新兼容

![叠加旧 JH 适配的采购订单](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.26.0/docs/images/theme-legacy.png)

| 验收对象 | 标准原生 | 华新原生 | 华新兼容样例 |
| --- | --- | --- | --- |
| 主按钮背景 | `#3157d5` | `#002a8f` | `#002a8f` |
| 控件圆角 | 8px | 6px | 6px |
| 查询框高度 | 32px | 26px | 26px |
| 表单文字 | 14px | 12px | 12px |
| 树节点最小高度 | 36px | 32px | 32px |
| 页码按钮高度 | 28px | 24px | 26px |

历史 JH 皮肤在 Element 分页上又做了一层尺寸适配。验收请量页码按钮本身，不要只读取父级变量。树节点和表单也有各自的尺寸。日期框须核对外框、输入区以及与相邻按钮的中心线。

## 按页面结构验收

| 顺序 | 先看什么 | 设计团队可定制 | 落地判据 |
| --- | --- | --- | --- |
| 1 整页 | 基座、导航、内容区 | 品牌色阶、文字层级、页面与面板底色 | 登录后与菜单返回时主题来源稳定，无叠加或意外外层滚动 |
| 2 分区 | 左树、查询、工具栏、列表及分页 | 面板圆角、树节点高度、表单行距和控件高 | 缩放和展开筛选后可看见末行和分页，不挤压表格 |
| 3 控件 | 字段、表头、数据、按钮、日期选择 | 字号、行高、边框、圆角、横向留白 | 金额、状态、分组表头和正文居中。复选框同轴，长文本可查看。树保留层级缩进 |
| 4 状态 | 默认、悬浮、选中、禁用、校验、弹层 | 功能色、阴影、遮罩和反馈色 | 信息不依赖颜色单独表达，切换主题保留筛选与勾选 |
| 5 项目 | 页面返回、不同品牌并行 | 在基座统一选主题，组件只读语义值 | 真实账号、微前端、私有组件和异步返回需要在目标环境验收 |

表格按[表格列规范](../standards/ui/01-table.md)检查。R001 独立核对正文，R014 核对表头。浏览器逐格测量可见内容的中心，允许不超过 1px 的水平误差。全选与每个行复选框还需互相同轴。品牌主题不会把金额右对齐或把长文本左对齐。旧页面如已写死其他方向，先检查列配置和渲染器，按确认范围修复后复扫。

## 接入时只选一条路径

### 企业基座与业务项目

涉及登录、系统设置、跨应用复用、企业 JSON 和 CI 约束时，先看[企业集群接入与验收](enterprise-themes.md)。以下 `installDesignSystem` 适用于内置主题。对接现有平台时用 `installPlatformTheme` 取代这一入口，不能同时调用。

### 可控制平台和组件库

先加载组件库自身基础样式，再在基座入口加载一份静态主题。独立应用可充当自己的基座。

```ts
import 'element-plus/dist/index.css'
import '@agile-team/wl-skills-ui/theme/walsin.css'
```

标准风格改用同目录下的 `base.css`。平台已经加载主题时，同一文档内的子应用直接继承。独立 iframe 有自己的文档，需要独立装载。静态方式没有主题 JS、监听器和运行时远程请求。

需要产品内切换时，去掉静态主题导入，在同一入口使用动态装载器。

```ts
import { installDesignSystem } from '@agile-team/wl-skills-ui/theme'

export const appearance = installDesignSystem()
// 在平台已有的偏好设置回调中切换
appearance.setTheme('walsin')
appearance.setTheme('base')
// 整个基座销毁时调用一次
appearance.dispose()
```

动态模式只注册一份样式，切换时修改根元素的 `data-wl-theme`，无需重挂 Vue 或逐项回写 body。未登记的主题会报错并保留当前主题。文档全局只装载一次，其他模块复用基座实例。受 CSP 约束时可传入平台提供的 `nonce`，或采用外部静态样式表。日期弹层、下拉和对话框即使挂在 body，也要和主页面一起验证。

**改造平台时**，将登录主题响应转为经过确认的主题标识，停止旧的行内变量写入、二次计算色阶及旧锁。组件库的 SCSS 编译值、局部变量、写死的尺寸和已有的 `!important` 都可能改变最终结果。先迁移这些声明并验证，再切换基座。包不会擅自修改平台源码。

### 同一个包怎样供多个项目使用

![同一页面中的两个 Vue 应用，左侧标准，右侧华新](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.26.0/docs/images/theme-parallel.png)

1. **独立系统**。每个文档的基座只装载本系统的主题。两个项目可以锁定不同包版本，分别使用标准与华新。颜色、偏好和登录配置不通过共享的 `localStorage` 或单例互相改写。包本身不保存用户偏好。
2. **同一平台内的多个子应用**。优先由基座装载一次，子应用继承。子应用执行 `init --skills-only` 后，后续 `update` 沿用此选择。单独扫描子应用看不到平台入口时，在基座核验并留存浏览器证据。
3. **同页多个原生品牌**。使用下面的容器方式。用同一版设计体系，样式表在文档内复用，每个容器保有自己的主题。切换和卸载只作用于目标容器。固定主题和动态主题不能同时接管整个文档。
4. **老皮肤、全局样式或组件版本互不兼容**。使用独立文档或 iframe。容器隔离只负责本包的主题变量和对应样式，不能隔离第三方全局选择器、任意行内写入或不同版本的组件库。

```ts
import { installDesignSystem } from '@agile-team/wl-skills-ui/theme'

// 在基座完成挂载后运行。主题 ID 由平台对应的入口提供。
const purchaseRoot = document.getElementById('purchase')
const stockRoot = document.getElementById('stock')
if (!purchaseRoot || !stockRoot) throw new Error('项目容器尚未挂载')
const purchase = installDesignSystem({ scope: purchaseRoot, theme: 'base' })
const stock = installDesignSystem({ scope: stockRoot, theme: 'walsin' })

// 在对应的偏好回调中调用 purchase.setTheme('walsin')
// 在各应用卸载钩子中分别调用 purchase.dispose() 和 stock.dispose()
```

弹层要挂回所属容器。例如支持该参数的 Element Plus 对话框使用 `<el-dialog :append-to="purchaseRoot">`。只允许挂到 body 的控件需由组件层适配，或改用独立文档。开发预览访问 `/parallel.html`，左侧勾选一行，切换右侧风格，分别打开单据，核对勾选状态和弹层归属。检查器遇到多容器会提示核对真实 DOM，禁止按单一品牌批量替换颜色。

### 暂时无法修改平台

继续使用原有 SCSS 皮肤及相匹配的运行时入口。示例仅适用于已有的 JH + Element 体系。

```scss
@use "@agile-team/wl-skills-ui/styles/presets/legacy-jh-element" as *;
```

```ts
import '@agile-team/wl-skills-ui/runtime/profiles/legacy-jh-element'
```

历史 `design/tokens/base.css` 仍指向华新配色。它和原生 `theme/base.css` 含义不同。不要把新主题直接叠到旧皮肤上。新版本的旧锁会在卸载时还原自己接管的内联变量；更老的运行时可能保留内联值。跨路径迁移建议移除旧依赖入口后完整刷新，回滚时恢复原入口与锁文件。

### 接入已有的检查工具

```sh
pnpm exec wl-ui init --skills-only
RUN_ID="theme-$(date +%s)"
pnpm exec wl-ui task "检查基座换肤后主题锁冲突" --target src --run-id "$RUN_ID"
pnpm exec wl-ui check --project . --fail-on-error --run-id "$RUN_ID"
pnpm exec wl-ui scan --target src --output summary --run-id "$RUN_ID"
pnpm exec wl-ui status --run-id "$RUN_ID"
```

上面使用 Bash 或 Zsh。只查装载入口可单独执行 `wl-ui check --project . --fail-on-error`。完整任务还需要扫描包含 Vue 或样式文件的目录。不要把单个 JS 或 TS 启动文件当作样式扫描目标。

`--skills-only` 只跳过样式接入，仍按宿主安装技能与 MCP。工具查找 HTML、常见的 src/main 与 main-core 入口、直接引用的全局样式及顶层装载调用。动态参数、条件调用、远程注入或多层封装可能需要人工确认。检查结果表示源码证据，实际装载还需浏览器验证。颜色同时代表危险操作和错误提示时，先区分用途再修复。

## 组件团队如何复用

优先让组件读取语义变量，保留组件库自有 API 和作用域。以平台按钮为例：

```scss
.platform-action {
  color: var(--wl-color-primary);
  border-radius: var(--wl-radius-control);
  font-size: var(--wl-font-size-body);
  gap: var(--wl-toolbar-gap);
}
```

原生入口同时提供 Element 变量、部分门户主色别名与 AG Grid 行高变量。对于使用 JS 计算行高的表格、图表、Canvas 或不读取 CSS 变量的组件，按当前主题读取 `@agile-team/wl-skills-ui/theme/base.json` 或 `theme/walsin.json` 中对应的值。由组件自己的刷新接口在切换后重新计算，避免全局重建页面。Robot_Admin 继续使用自己的主题服务。

## 设计团队如何提出与验证定制

设计团队通过[Word 或 Excel 选型单](theme-forms.md)选定基础方案。用 `wl-ui theme import` 读取本包导出的表，生成仅含所选企业差异的 JSON。历史验收清单仍供人工对照，不直接导入任意 Excel。维护者将审批后的资产保存在受控位置。下例与选型单首页的填写示例一致。

```json
{
  "schema": 1,
  "id": "walsin-green",
  "base": "walsin",
  "tokens": {
    "color-primary": "#16685a",
    "table-row-height": "40px"
  }
}
```

在包源码根目录执行下列命令，替换为实际文件路径。

```sh
npm run theme:preview -- /path/to/brand.json
```

命令会返回独立临时目录。直接打开其中的 `index.html`，即可离线试用定制后的同一张采购订单。保留同目录的脚本和样式文件。打开 `changes.json` 对照变更及派生值，用生成的 `theme.css` 在隔离样例中试用。未知键、类型和单位错误、无效引用、循环引用会在生成前报错。预览不会登记主题、改项目或进入 npm 包。

运行时企业主题可由平台在审批后通过 `registerBrand` 登记，无需发布 UI 包。若要作为新的随包内置主题，则在包维护仓中登记，复用 `scripts/generate-themes.mjs` 的解析与生成流程。固定主题在 `package.json` 的 exports 和 files 显式登记 CSS / JSON。新增的动态主题会进入 JS 产物，专有主题应在私有发行中维护。公开分发的字体、颜色与尺寸在浏览器端可读取。**内部设计原稿、客户专属资产与业务数据不得进入公开仓库或公开构建。**

## 如何复验

在已安装开发依赖的包源码中运行：

```sh
npm run sync:tokens
npm run verify
npm run preview:themes
```

访问开发服务器输出地址下的 `/theme.html`，点击右上角的「标准」「华新」「华新 · 兼容」。截图来自 `tests/visual/src/ThemePreview.vue`。具备本地浏览器运行条件时，可用 `npm run test:visual:contracts` 回归。设置 `WL_UI_CAPTURE_THEMES=1` 会更新仓库样例截图，需人工复核。

1. 核对主色、表头、阴影、表单字号、控件高度、树与分页。重登和切换菜单后检查是否被平台覆盖。
2. 选择树节点，输入关键字并切换原生主题。筛选条件、订单明细与滚动位置要保留。
3. 打开日期和详情，核对浮层与主体配色，确认无截断、异常空白或重复滚动条。
4. 分别从静态和动态入口渲染同一页面，对比计算样式和截图。真实 JH、微前端及客户浏览器仍需在目标环境复验。
