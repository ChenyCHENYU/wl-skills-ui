# 浏览器视觉回归

## 覆盖目标

`tests/visual` 使用真实 Vue、Element Plus、Skin SCSS 和 `runtime/auto`，在 Chromium 中
验证最终计算样式与关键区域截图。它补充现有 Node DOM/SCSS 契约测试，专门发现
“选择器存在但浏览器层叠后没生效”以及“修一处却破坏另一处”的问题。

当前覆盖：

- 客户主色被平台 JS 改写后由主题锁恢复。
- 主按钮、禁用态、功能色和统一圆角。
- textarea focus 品牌边框与轻焦点环。
- 数字输入只有一个边框所有者。
- common-core 复合多标签外壳自然增高、内层无双描边。
- input-group 输入主体、前后附加段、左右图标的统一高度/尺寸/圆角与 focus 描边。
- jh-drag-row 收缩后 AG Grid host 跟随变高，纵向滚动只发生在内部 viewport。
- AG Grid 单层/分组表头下的完整空态均以真实数据区居中；上下双空表空间不足时由
  分屏根统一滚动，插图和两行文案不缩小、不隐藏。
- Element Table 长文本真实溢出、省略号与按需完整提示。
- 固定尺寸横条只有滑块悬停与拖动变色，表格无溢出时收起，旧 AG 样式保持原行为。页面隐藏竖条后仍可用滚轮和键盘滚动。
- 表格选中行柔和状态色、BaseToolbar 分裂按钮与定制区域豁免。
- common-core `jh-input-number` 与普通表单控件同高，保留 `textAlign` 和 controls，且只有
  复合根绘制状态边框。
- AG Grid 焦点单元格四边描边完整，BaseTable/AG Grid 业务列按 R001、R014 核对表头与内容居中，固定选择列和全选框水平同轴误差不超过 1px。
- 受管 Element Table、BaseTable 与 AG Grid 使用同一中英文数字字体链；计算样式契约分别
  在 Windows Edge 和 Google Chrome 运行，像素截图仍只维护一套 Edge 基准。

## 使用

PR 和 `main` 的 Linux / Node 24 检查运行 `pnpm test:visual:contracts`，发版时再次执行。滚动、列宽和弹层契约由浏览器断言验收，截图基准仍在其指定环境维护。

```bash
# 源码仓先构建浏览器测试入口
pnpm build

# Windows 默认复用已安装的 Edge Chromium；非 Windows 首次安装一次
pnpm exec playwright install chromium

# 对比现有基准
pnpm test:visual

# 调试
pnpm test:visual:ui

# 设计变更经评审确认后才更新基准
pnpm test:visual:update

# 发版完整门禁
pnpm release:check
```

截图基准按 Playwright 的浏览器/平台规则保存，不随 npm 包发布。Windows 默认使用企业
环境已有的 Edge Chromium，也可通过 `WL_UI_BROWSER_CHANNEL` 显式指定截图通道；无截图的
字体、尺寸、焦点与对齐契约会额外启动系统 Edge 和 Google Chrome 各验证一次。
视觉像素受操作系统、浏览器版本和字体渲染影响，生成与比较必须使用相同环境；当前
基准为 Windows Edge Chromium。
升级 Playwright、Chromium 或字体后，应单独提交基准变化并人工审图，不能把更新截图当成
消除失败的常规手段。

### 用消费项目的已安装依赖复验

消费项目使用定制 Vue 或 Element Plus 版本时，可以指向其已经完成依赖安装的目录。
测试服务从该目录读取 Vue 编译器与两个依赖的本地版本，包与测试工程继续使用原锁文件。
示例只运行单日历、范围日历及菜单往返的几何用例。

```bash
WL_UI_VISUAL_CONSUMER=/path/to/workspace/wl-ui-produce \
  pnpm test:visual:contracts --grep '旧皮肤单日历 date 网格|双日历 date-range |真实页签空态'
```

测试服务会显示实际使用的 Vue 与 Element Plus 版本。该矩阵复用本机项目依赖，运行的是隔离页面及模拟 AG 结构。

同一命令也能读取 Robot_Admin 的预设。传入可信的工程路径后，使用已安装的 Vue、Naive UI 与组件库的公开入口，不加载公司皮肤。测试在独立页面运行，不启动业务服务。Robot 用例验证亮暗切换、窄屏重排、表单弹窗取消、提交锁、失败重试和表格回填。只传项目路径，无需在其中新增文件。

```bash
WL_UI_VISUAL_CONSUMER=/path/to/Robot_Admin pnpm test:visual:contracts
```

若工程安装了 MachTable，会额外加载其公开的 Vue 和 workflows 入口，验证远程翻页失败后能按原页重试，并核对调用次数。未安装时跳过该用例。

不指定消费工程时执行包内基准用例。Windows 分别验证 Edge 和 Chrome，其他平台默认只运行一次 Chromium。发布检查使用包内基准，消费工程矩阵单独运行。在 macOS Codex 沙箱内请通过授权的执行环境启动浏览器。

### 跨页返回与状态恢复

先在项目运行 `wl-ui task "检查详情返回列表后的筛选、页码和选中行" --target src/views/orders --run-id orders`。沿用这个编号执行 `wl-ui scan` 和浏览器测试。测试先输入筛选条件、切到非首页、选中一条记录，断言初始值符合预期，避免只比较两次空列表。

```ts
import { checkJourney } from "@agile-team/wl-skills-ui/browser";

const list = page.getByTestId("orders");
const detail = page.getByTestId("order-detail");
await checkJourney(list, detail, {
  open: async () => {
    await list.getByRole("button", { name: "查看详情" }).first().click();
    await expect(detail.getByText("订单信息")).toBeVisible();
  },
  back: async () => {
    await detail.getByRole("button", { name: "返回" }).click();
    await expect(list.getByTestId("loaded")).toBeVisible();
  },
  state: async () => ({
    filter: await list.getByRole("searchbox").inputValue(),
    page: await list.getByTestId("current-page").innerText(),
    selected: await list.locator('[aria-selected="true"]').evaluateAll(
      rows => rows.map(row => row.getAttribute("data-row-key")).sort(),
    ),
  }),
}, { scenario: "列表详情往返", runId: "orders" });
```

替换为当前工程唯一、互斥的页面定位器。测试负责等请求、渲染和过渡完成，必要时在回调里自行核对路由、记录身份和接口次数。支持缓存视图和浏览器后退，页面地址可以不变。弹窗叠在列表上时使用下方的控件或布局检查。

| 时机 | 核对内容 | 不符合时 |
| --- | --- | --- |
| 出发前 | 只显示起始页 | 不执行操作，记录未验证 |
| 进入后 | 只显示目标页 | 记录进入失败，跳过返回操作 |
| 返回后 | 只显示起始页 | 记录返回失败 |
| 同一视口比较 | 布局、滚动锁和已指定的状态恢复 | 记录变化项。窗口改变、操作或采样中断会提示未验证 |

`state` 返回非空对象，值可以是字符串、有限数字、布尔值、`null` 或其一维数组。只读需要保留的值，数组按顺序比较。无需核对数据时可省略 `state`。

任务明确要求返回时恢复某项状态，就按下表传对应字段。比如要求保留筛选条件、页码和草稿，只传 `filter` 时，`browserReview` 会提示待补验 `page` 和 `draft`。同一步骤的不同场景可以分别验证，同名场景复验只认最新一次。普通页面往返无需凑齐这些字段。

| 要核对的状态 | 在 `state` 中使用 | 建议读取 |
| --- | --- | --- |
| 筛选条件 | `filter` | 已生效的筛选值，多列按固定顺序组成数组 |
| 页码 | `page` | 当前页码 |
| 选中行 | `selected` | 独立的行键，顺序无关时先排序 |
| 草稿 | `draft` | 尚未提交的输入值 |
| 排序 | `sort` | 排序列和方向 |

回执只保存阶段、布局、统计和上表的固定键名。自定义字段按位置提示，地址、选择器、自定义键名、所有状态值和异常正文不会写入回执。场景名使用固定的非敏感名称。外部测试工具的截图、日志和追踪文件需按项目要求单独管理。

用 `wl-ui status --run-id orders` 或 `wl_ui_status` 查看 `browserReview`。修复后沿用同一任务步骤和场景名重测。只做布局检查不能证明已跳转，缺少明确要求的页面状态采样也会提示补验。

### 项目自己的菜单往返测试

在目标工程运行 `wl-ui task "检查订单详情切换菜单后的滚动高度" --target src/views/orders --run-id orders`，用同一编号运行 `wl-ui scan`。在已有的 Playwright 测试里打开目标详情，等数据和动画稳定后调用以下函数。示例中的定位器要换成自己的页面元素。

```ts
import { checkLayout } from "@agile-team/wl-skills-ui/browser";

const detail = page.getByTestId("order-detail");
await expect(detail).toBeVisible();
await checkLayout(detail, async () => {
  await page.getByText("其他菜单").click();
  await expect(page.getByTestId("other-page")).toBeVisible();
  await page.getByText("销售订单").click();
  await expect(detail).toBeVisible();
}, { scenario: "订单详情往返", runId: "orders" });
```

用 `wl-ui status --run-id orders` 或 `wl_ui_status` 读取结果。调用方负责确认页面、路由、数据和往返步骤，函数在同一视口比较目标尺寸、祖先滚动范围和文档溢出量。差值超过 1 CSS 像素时报告位置，`parent[2].overflowY` 表示向上第二层的纵向溢出量变化。即使尺寸一致，也会报告目标、html 或 body 上新增和解除的 `overflow: hidden/clip` 滚动锁。目标不可见、窗口变化或操作中断时不能认定恢复。

默认工作目录为测试进程目录，也可传入 `projectRoot`。可复用 `WL_TASK_RUN_ID`。多步骤任务在对应步骤建好后立即验证，每个视口、定位器和操作组合使用独立的 `scenario`，同名复查仅更新该步骤当前场景。只需读取尺寸时使用 `locator.evaluate(measureLayout)` 和 `compareLayout(before, after)`，两者不记录任务。此入口供 Node 测试使用，无需在应用运行时安装脚本。

### 提交锁与表格回填

沿用上面的任务编号。在已有 Playwright 用例里用 `checkInteraction` 读取一次操作前后的控件状态。测试负责设置可控的请求延迟及等待渲染稳定。示例假定已打开弹窗，并用测试桩暂停了保存响应。

```ts
import { checkInteraction } from "@agile-team/wl-skills-ui/browser";

const save = page.getByRole("button", { name: "保存" });
await checkInteraction(save, async () => {
  await save.click();
  await expect(page.getByRole("status")).toHaveText("正在保存");
}, { scenario: "提交锁定", runId: "orders", to: "disabled" });

const row = page.getByRole("row").filter({ hasText: "更新后的订单" });
await checkInteraction(row, async () => {
  await releaseMockResponse(); // 换成当前测试的放行函数
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("progressbar")).toBeHidden();
}, { scenario: "订单回填", runId: "orders", to: "visible" });
```

`to` 接受两组相反状态。弹窗或行使用 `visible` 与 `hidden`，可见控件使用 `enabled` 与 `disabled`。例如重试按钮从禁用恢复到可点击时，传入 `to: "enabled"`。选择器要唯一，状态读取遵循 Playwright 的 `isVisible()` 和 `isEnabled()` 语义。每次只在操作前和回调结束时采样，无内置轮询。测试负责确认仍在预期页面，核对业务数据、焦点、颜色、滚动手势及请求次数。

前置状态不符时跳过操作，操作或采样中断时记录未验证。完成操作后状态不符则记录失败。三种情况都会抛错。复查沿用相同场景名，交互结果和布局结果独立保留。回执保存场景名、目标状态与实测状态，不保存定位器、页面文字或表单值。场景名中请勿放入客户资料。浏览器验证不补足静态规则覆盖。

### 表单失败恢复与回填

在目标项目已有 Playwright 用例中，对隔离样本建立任务。比如运行 `wl-ui task "检查编辑表单提交失败后草稿保留、重试和回填" --target src/Orders.vue --run-id orders`。这一类任务会要求 `browser-submission` 回执。只查按钮或布局时可继续使用上面的单项检查。

先拦截待测保存请求，替换为可手动放行的模拟响应。下面假定项目测试桩 `saves` 只统计该保存操作，支持暂停请求、等待指定次数及放行失败或成功结果。举例使用页面中某个固定订单的标识和明细，替换为项目的测试定位器。

```ts
import { checkSubmission } from "@agile-team/wl-skills-ui/browser";

const save = page.getByRole("button", { name: "保存" });
const validation = page.getByText("请输入名称");
const failure = page.getByText("保存失败，请重试");
const name = page.getByLabel("名称");
const quantity = page.getByLabel("第一行数量");
const row = page.getByTestId("order-1");
const send = async () => {
  const next = saves.count() + 1;
  await save.click();
  await saves.waitFor(next);
  await expect(save).toBeDisabled();
};

await checkSubmission(save, {
  validation, failure,
  requests: () => saves.count(),
  draft: async () => ({
    id: await page.getByTestId("editing-id").innerText(),
    name: await name.inputValue(),
    lines: [{ quantity: await quantity.inputValue() }],
  }),
  result: async () => ({
    id: await row.getByTestId("id").innerText(),
    name: await row.getByTestId("name").innerText(),
    lines: [{ quantity: await row.getByTestId("quantity").innerText() }],
  }),
  invalid: async () => {
    await name.clear();
    await save.click();
    await expect(validation).toBeVisible();
  },
  edit: async () => {
    await name.fill("更新后的测试订单");
    await quantity.fill("3");
    await expect(validation).toBeHidden();
  },
  submit: send,
  reject: async () => { await saves.reject(); await expect(failure).toBeVisible(); },
  retry: send,
  resolve: async () => {
    await saves.resolve();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(row.getByTestId("name")).toHaveText("更新后的测试订单");
  },
}, { scenario: "订单保存恢复", runId: "orders" });
```

- 测试负责等待页面更新、请求发出和模拟响应结束。校验不通过与修正输入期间应无写请求。两次手动提交各增加一次写请求，在途按钮可见且禁用。若需验证快速重复操作，在模拟请求挂起期间额外触发一次同一控件，检查请求次数保持不变。
- 保存失败后须显示提示、按钮恢复、草稿与提交前一致。任一阶段未满足时停止后续步骤。库不自行发请求或重试。模拟失败请使用确定拒绝的样本，真实超时或断连先核对业务是否已写入。
- 回填默认与提交前草稿比较。页面展示格式不同，可提供 `expected` 填入独立的预期对象，与 `result()` 逐项比较。使用可区分于旧记录的新值并读取业务主键。字段可含普通对象、数组、有限数字、字符串、布尔值及 `null`。时间、金额等按业务约定提前转换，数组按顺序比较。
- `requests` 返回写请求的累计次数，勿混入读取、轮询或初始化。回执仅保留阶段、提交次数差值、字段数量和固定提示。实际请求载荷、响应和跨模块持久化需另行核对。检查中断时查看测试现场，修正后沿用任务步骤和场景名复验。

### 确认丢失后只读回查

服务明确拒绝了写入时，用上面的 `checkSubmission` 验证人工重试。请求已经发出但发生断连、超时、响应不完整时，先保留草稿并锁定再次提交。即使读到目标值，也可能由另一笔操作写入。需要服务端可关联到本次操作的确认才能认定原写入成功。

在隔离用例中运行 `wl-ui task "检查表单保存确认丢失后只读回查" --target src/Orders.vue --run-id orders`。沿用上面的定位器和受控接口，`saves.dropResponse()` 模拟写入响应丢失，`reads.count()` 只统计针对该记录的核对请求。预先输入能与旧值区分的有效草稿。

```ts
import { checkUncertainSubmission } from "@agile-team/wl-skills-ui/browser";

const uncertainty = page.getByText("保存结果待核对");
const observed = page.getByText("数据一致，原写入仍待确认");
const receipt = await checkUncertainSubmission(save, {
  uncertainty, observed, success: page.getByText("保存成功", { exact: true }),
  requests: () => saves.count(),
  reads: () => reads.count(),
  draft: async () => ({ id: await page.getByTestId("editing-id").innerText(), name: await name.inputValue() }),
  result: async () => ({ id: await row.getByTestId("id").innerText(), name: await row.getByTestId("name").innerText() }),
  submit: send,
  lose: async () => {
    await saves.dropResponse();
    await expect(uncertainty).toBeVisible();
  },
  reread: async () => {
    await page.getByRole("button", { name: "重新读取" }).click();
    await expect(observed).toBeVisible();
  },
}, { scenario: "订单保存确认丢失", runId: "orders", sources: ["src/useVerifiedEdit.ts", "src/api/orders.ts"] });
expect(receipt.businessOutcome).toBe("unknown");
```

- 用例只允许一次写请求、确认丢失后一次显式读取。提交期间、确认丢失后及回读完成时，保存按钮应可见且禁用。丢失确认及回读后均要显示待确认提示并保留原草稿。回读后沿用原提示可省略 `observed`。提示定位器需在对应阶段唯一。
- `result` 读取回填展示值。默认与草稿逐项比较，若回读仍为旧值，用独立 `expected` 指定应展示的对象。成功提示意外出现、重发写请求、仅使用本地数据伪装回读均会导致场景失败。
- `browserReview.submissions` 包含两种提交场景，`uncertainSubmissions` 单列确认丢失场景。界面检查通过与 `businessOutcome: "unknown"` 可以同时成立。业务结果仍需核对服务端记录，不可据此补发请求。

### 让回执跟踪页面之外的关联源码

如果实际编辑流程在组合函数、请求封装或外部样式中，给浏览器检查的末参添加 `sources`，填入确实用到的项目相对路径。上例的两个文件请按实际项目替换。四个浏览器检查均支持这个可选项，复验时沿用同一场景和来源列表。

- 只接受本工程内的 Vue、JS、TS 及样式源码。使用正斜线，最多 50 个文件，总计不超过 16 MiB。拒绝目录、敏感路径、软链接、独立子工程及依赖或构建目录。
- 检查前后及查看状态时对照摘要。单独改动、删除或替换关联文件会使旧回执过期，需用最新页面重测。列表由用例明确指定，未列的外部依赖不会被自动追踪。
- 完整回执的 `tools[].summary.sourceEvidence` 只保留路径和组合摘要。引用不增加静态扫描文件数，也不扩展修复权限。要检查关联文件的代码规范，请另行指定实际扫描目标。

## 增加场景

优先向现有固定尺寸区域加入最小状态，不复制整套业务页面。每个缺陷至少提供一个
计算样式断言；只有颜色、边框、布局关系需要肉眼整体判断时再补截图。动态时间、随机数、
动画和远程资源不得进入基准页。
