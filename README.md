<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/main/assets/wl-ui-logo-dark.svg">
    <img alt="WL · World Leading · skills-ui" src="https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/main/assets/wl-ui-logo.svg" width="100%">
  </picture>
</p>

<p align="center"><strong>让 Vue 管理端的颜色、布局和组件表现保持一致，把可检查的 UI 问题变成定位明确、可预览修复、可复验的工程反馈。</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@agile-team/wl-skills-ui"><img src="https://img.shields.io/npm/v/@agile-team/wl-skills-ui?color=7053A7" alt="npm" /></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node-%E2%89%A522-526A81.svg" alt="Node" /></a>
  <a href="https://element-plus.org/"><img src="https://img.shields.io/badge/Vue-3.2%2B%20%7C%20Element%20Plus%202.2%2B-7053A7.svg" alt="Vue / Element Plus" /></a>
</p>

## 一套设计体系，两种交付路径

**包里维护标准，集群只选一次。** 首次装载默认华新 `walsin`，通用标准版为 `base`。安装依赖本身不改变页面。新增企业品牌不会改变已选主题。

过去，每个子应用要自己维护皮肤，还可能被平台登录时写入的颜色覆盖。现在可以由**基座统一装载**，让组件库和同页子应用继承。**平台暂时不能改**时，业务工程也能直接装载同一套设计令牌，JH 项目可使用兼容样式。两条路径共享色板、字号、尺寸和组件映射。

### 第一次用，在工程根目录运行

```sh
pnpm add @agile-team/wl-skills-ui
pnpm exec wl-ui init
```

在交互终端选择工程职责。新工程按两次回车即可采用默认业务应用和华新。组件库、固定继承的子应用只选职责。

| 在哪里运行 | 向导中选择 | 工程需要做的事 |
| --- | --- | --- |
| systemApp 等主应用 | 平台基座 → 华新、标准或已登记企业主题 | 平台先启动。登录、偏好设置复用同一实例 |
| 私有组件库 | 组件库 | 组件样式引用设计变量。不会安装全局主题，也不会自动重写组件源码 |
| 业务工程，既要单独开发又要嵌入平台 | 业务应用 → 选定独立运行的主题 | 同文档已有匹配基座时复用，否则自己装载。绑定不同会提示冲突 |
| 始终跟随平台 | 更多方式 → 始终继承平台 | 不选色、不注入第二套主题。业务代码仍要检查 |
| 平台不能改、旧项目需要兼容 | 更多方式 → 存量项目 | 先排查原有锁色逻辑。已有入口保持原样，迁移时只留一个入口 |

用 `npx wl-ui theme status` 查看当前职责、选择来源、入口实际声明和待验项。用 `npx wl-ui theme list` 查看可选品牌。明确要切换时运行 `npx wl-ui theme use base`，重新构建后在浏览器复验。升级用 `npx wl-ui update`，已绑定的选择会保留。独立审计模式的 Robot_Admin 继续使用自身设计体系。

### 为新集群定制风格

**先看实拍，选一套就能交回。** [Excel 选型单](assets/theme-forms/base.xlsx) 和 [Word 选型单](assets/theme-forms/base.docx) 任选一份。标准版留白更宽，华新版同屏能看更多数据。新集群的选型单预选标准版，**现有项目和首次默认装载仍是华新**。

例如选择华新版，把「品牌主色」填为「松石绿」，把「列表行高」填为 40。其余留空，自动保留华新的输入框、分页等设计。首页只有 8 项可选调整，更细的设置和技术附录放在后面。

实施人员在**主题维护目录**导出、收回并验收。

```sh
npx wl-ui theme export
npx wl-ui theme import wl-ui-forms/base.xlsx --id walsin-green
npx wl-ui theme preview walsin-green
```

Word 可以直接替换上面的 Excel 文件。导入产生独立的差异 JSON，不会自动换肤。私有资产由企业平台管理。可公开的品牌由包维护者单独审定、随包交付，其他集群无需调整。业务项目不必保留填写表或其他客户的资料。

[填写、导入、预览和分发](docs/theme-forms.md) · [按职责接入与排错](docs/enterprise-themes.md) · [设计体系与页面实拍](docs/design-system.md)

### 从整页到控件，先确定哪些可以变

| 位置 | 企业可定制 | 跨品牌保持一致 |
| --- | --- | --- |
| 整页与基座 | 主色、功能色、字体、背景、分隔与阴影 | 同一文档只设一个全局入口，子应用继承 |
| 页面分区 | 面板圆角、查询区间距、工具栏间距 | 导航、查询、操作、列表、分页的职责与顺序 |
| 控件与表格 | 表单字号与高度、树行高、表头及行高、分页尺寸 | 所有列表头和数据居中，包含金额、状态、序号和选择框 |
| 反馈与状态 | 悬浮、选中、禁用和遮罩等视觉值 | 操作状态可辨识，切换主题不清空选择和查询条件 |

主题源由包维护者管理。基座选择内置主题或经审批的企业主题，业务工程不复制变量。各项目可以锁定各自版本，升级时对照生成差异和页面样例。查看[定制、并行使用和验收步骤](docs/design-system.md)。

### 主题对比示例

以下是用模拟数据验证控件的列表页。华新默认蓝色，企业试色只影响对应草稿。示例布局不作为业务项目模板。

![采购订单，默认华新原生主题](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.26.0/docs/images/theme-walsin.png)

| 标准 · 基座原生装载 | 华新 · 子应用兼容 |
| --- | --- |
| [![标准原生](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.26.0/docs/images/theme-base.png)](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.26.0/docs/images/theme-base.png) | [![华新兼容](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.26.0/docs/images/theme-legacy.png)](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.26.0/docs/images/theme-legacy.png) |

以上为 Vue 与 Element Plus 浏览器实拍，使用合成采购订单。[查看大图、验收尺寸、企业定制示例和迁移步骤](docs/design-system.md)。源码仓执行 `npm run preview:themes` 后打开 `/theme.html`，可切换风格、查询、翻页或打开详情。访问 `/parallel.html` 可同时操作两个 Vue 项目，核对独立换肤、分组表头、固定选择列和弹层。

**定制企业风格**　设计维护者在包源码中运行 `npm run theme:preview -- /path/to/brand.json`，只提交与标准主题不同的值。命令会生成可离线操作的 Vue 页面和差异清单，供确认效果，业务工程不落草稿。

### 存量项目和自动化

脚本可直接用 `npx wl-ui init --role host` 或 `npx wl-ui init --role library`。只接入助手与检查时用 `npx wl-ui init --skills-only`。已有手写入口先核对，避免原生、兼容两套样式叠加。使用 `npx wl-ui check --fail-on-error` 核对职责，业务代码另跑 `npx wl-ui scan --target src --fail-on-error`。静态通过后再验登录、菜单返回和弹层。

> 1.24.0 的无参装载器若要保持标准外观，显式指定 `theme: 'base'`。历史路径 `design/tokens/base.css` 保留华新视觉，`theme/base.css` 是标准版。

## 解决什么问题

| 场景 | 提供的能力 | 你能看到的结果 |
| --- | --- | --- |
| 新页面风格不统一 | Design Tokens、Element Plus 样式、布局与运行时预设 | 间距、尺寸、颜色和组件行为有共同基准 |
| 老项目封装多、难以改造 | Base / jh / C 组件与可选 AG Grid 适配 | 按项目现有技术接入皮肤，逐步治理 |
| UI 问题反复出现 | 源码扫描、增量检查、规则解释 | 文件、行号、规则、建议和问题数量 |
| 重复机械调整成本高 | 确定性修复、计划哈希、快照与复扫 | 确认可修复项后执行脚本，保留前后差异 |

适用于**已接入的 PC Vue 3 管理端**。Element Plus 项目支持样式和运行时预设，Robot_Admin 使用独立的静态审计。UniApp、小程序、App/PDA、移动 H5 不套用本包规则。工程目录与接口约定由 Kit 管，Git 钩子和 CI 门禁由 Gate 编排。

**确认技能是否生效：**

- GPT、GLM 等模型由 Codex、Claude Code 或具体 VS Code 插件读取项目入口；模型名称本身不代表已加载技能。
- 先在实际项目根运行 `pnpm exec wl-ui doctor-host --host codex --json`，按实际宿主调整 `--host`；这是入口诊断，不能代替一次真实调用。
- 支持原生技能时可说：`$wl-skills-ui 请在 <项目绝对路径> 中 <完整任务>`；不支持该语法时，让 Agent 先读取 `.agents/skills/wl-skills-ui/SKILL.md`。
- 首条进度应展示真实 `notice.summary`（旧版 `notice`），交付用 `pnpm exec wl-ui status --run-id <runId> --json` 核对执行与待检查项；自动选择取决于宿主，不能据安装承诺每次隐式任务都会触发。

`doctor-host` 的 `discoveryCoverage` 会并列展示当前项目五包的安装版本、原生入口候选、需复核项与缺失入口。候选表示元数据可解析；本地修改、执行器版本、宿主加载和真实执行分别核验，未接入的兄弟包不会自动安装。

Codex、[Gemini CLI](https://geminicli.com/docs/cli/skills/)、ZCode、Copilot 和 Cursor 可共用 `.agents/skills` 的本包入口，换模型无需增加文件。Claude Code 按需启用原生入口。用 `wl-ui doctor-host --host gemini --json` 检查静态配置，在已审阅并信任的工程内再用 `/skills list` 核对实际发现。

四个 MCP 服务会先显示简短中文调用回执，保留实际 `runId`、工具名与执行/验证状态；部分验证会说明未完成原因。机器调用方优先读取 `structuredContent`，兼容 JSON 保留在后续文本块，不再固定对 `content[0].text` 做 `JSON.parse`。仅工具返回、计划建立、检查通过分别展示；没有关联检查记录时明确说明。

ZCode 用户请使用 `--host zcode`，打开实际项目，在 Settings → Skills 刷新并核对启用；仍未出现时用新会话验证。ZCode 不会递归发现所有子项目，也不会合并子项目 AGENTS；不要为显示五包而复制同名入口。每包说明应把具体用途放在前 250 字符，超 1024 字符会被丢弃。显式选择和自然语言自动选择共用技能清单，自动选择还受元数据预算、当前 Agent 的工具开关与任务匹配影响。[官方技能说明](https://zcode.z.ai/en/docs/skill)

## 独立样式评审，无需在项目安装 npm 依赖

把待检查的页面、样式和说明放入个人工作目录，用 AI 编辑器打开它。 电脑需要 Node.js 22+。以下命令按 npm 的全局路径安装一次，后续可重复使用。

```bash
npm install -g @agile-team/wl-skills-ui
wl-ui workspace --hosts codex
```

打开命令返回的目录，在新会话发送 `$wl-skills-ui 检查日期选择器的单日历和范围面板是否存在右侧留白。`。按实际项目选择 `--profile native-element` 或 `--profile legacy-jh-element`。静态扫描后仍需在真实页面验证弹层交互。

默认目录为 `~/WL/wl-skills-ui`，可用 `--dir` 指定专用空目录。按实际编辑器选 `--hosts codex,gemini` 等。工作目录关联本机安装，工具移动后用 `workspace --refresh` 更新。命令行的 `workspace task "需求"` 只建立任务和提示下一步，`workspace status 任务号` 查回执。多个包协作可指定同一个专用目录和任务号。

**选择 AI 工具**　接入或更新时可加 `--hosts workbuddy`、`--hosts trae`，或用 `--hosts generic` 只生成通用入口。切换只作用于本包。项目统一偏好保存在 `wlSkills.hosts`，单包差异保存在 `wlSkills.packages.ui`。没有 package.json 时读取 `.wl-skills/config.json`。 TRAE 需在项目中启用 MCP，WorkBuddy 和通用入口按提示手动添加服务。旧配置关闭 MCP 时，先用 `workspace sync --project <项目路径> --mcp` 预览，确认命令保留单包明确关闭的选择。

已有工程可先用 `wl-ui workspace sync --project <项目路径>` 预览已接入包的配置差异。确认后会执行可恢复包的本地 update，同步受管入口。仅对信任的工程和本地执行器使用确认参数。配置就绪后仍需在编辑器中实际调用验证。

## 存量项目沿用原有预设

以下是旧版样式和运行时预设的接入方式，工具需要 Node.js 22+。旧 Profile 名中的 Native 描述工程组件与布局，仍带有历史主题保护。已经选用上方基座主题的工程跳过旧样式与运行时接入。

### 1. 安装并选对模式

```bash
pnpm add @agile-team/wl-skills-ui
pnpm exec wl-ui init --project . --profile native-element --skills-only
```

| 模式 | Profile | 适用项目 |
| --- | --- | --- |
| Native：统一样式并使用布局、运行时能力 | `native-element` | 原生 Element Plus，无 AG Grid |
| Native：叠加现有封装与 AG Grid | `native-jh-ag` | 使用 Base / jh / C 封装，保留原生运行时能力 |
| Skin：保留存量结构，接入皮肤与保护 | `legacy-jh-element` | 老项目封装，使用 Element 表格 |
| Skin：保留存量结构，启用 AG Grid 适配 | `legacy-jh-ag` | 明确使用 AG Grid 的老项目 |
| Audit：沿用项目主题和组件 | `robot-admin` | 核对配色、操作按钮、表单模型、表格参数、弹窗显隐和响应式栅格 |

**Robot_Admin** 在本项目接入 UI 后可用 `wlSkills.ui.profile` 绑定 `robot-admin`。未指定 UI 预设时可沿用 Kit 同名标识，也能根据 Naive UI 与 Robot_Admin 组件的联合依赖识别。单独安装共享表单库无法确定预设。用 `bun run wl-ui rules list --project .` 查看适用规则，用 `bun run wl-ui scan --target src/views --parser sfc` 定位需核对的代码。此预设保留原组件及运行时，所有发现均由开发者复核。[审计范围和人工验收](skills/projects/robot-admin/SKILL.md)。

临时比较时可在 `wl-ui task` 指定 `--profile`。同一项目的 CLI 和 MCP 用同一个 `runId` 继续检查，会沿用任务预设。任务记录的 `profileSource` 标出选择来源，单次选择不会写入项目默认值。切换预设后请重新建立任务。已接入项目中运行 `wl-ui rules list` 会按项目预设列出规则。

`init` 默认使用 compact，为所选客户端写入短入口和 MCP 配置。规范与技能正文保留在 npm 包内。已有 SCSS 和 runtime import 保持不变。下面以 `native-element` 为例。

### 安装目录与宿主配置

`npx` 临时执行 init 只生成入口，不代替本项目依赖安装。使用前先安装本包的明确版本并保留 lockfile；缺少本地依赖时入口与 CLI 会提示未就绪，不自动下载 latest。

首次安装未指定客户端时使用 Codex，生成共享的 `.agents/skills/wl-skills-ui/SKILL.md`、`AGENTS.md` 本包短区块和 `.codex/config.toml` 中的本包服务。不会为未选的客户端生成配置，默认不复制具体技能。只用 Gemini CLI 可直接执行 `pnpm exec wl-ui init --hosts gemini`。

```json
{
  "wlSkills": {
    "schemaVersion": 1,
    "integration": "compact",
    "hosts": ["codex", "zcode", "kilo"],
    "ui": { "profile": "native-element" }
  }
}
```

将示例合并到项目 `package.json`。`wlSkills.ui.profile` 可选，填上表中的一个预设。项目未声明 `wlSkills` 时，也可在 `.wl-skills/config.json` 根层填写 `ui.profile`。与旧 `.wl-ui-profile.json` 或命令参数冲突时会停止并提示，请统一配置后用 `pnpm exec wl-ui profiles --project .` 核对。

三个宿主共用一份发现入口。配置优先级为 `--hosts` > `--editor` 兼容参数 > 项目配置 > 上次安装选择 > 通用默认 Codex 入口；目录存在不构成选择或宿主已加载的证据。

```bash
pnpm exec wl-ui update --hosts codex,zcode,kilo --integration compact --dry-run
pnpm exec wl-ui update --hosts codex,zcode,kilo --integration compact
pnpm exec wl-ui doctor
```

安装清单与新任务回执统一在 `.wl-skills/state/ui/manifest.json`、`.wl-skills/state/ui/runs/`。旧清单可读取并迁移；更新只退休清单证明属于本包且未修改的贡献，保留项目指令、其他包区块、用户规则与 MCP 节点。整个安装计划失败时恢复文件与配置。`clean` 不删除项目的统一配置和历史执行证据。

MCP 默认跟随 `hosts`，增加客户端后运行 `update` 即可同步接入。旧项目已保存 `"mcp": false` 时，执行一次 `pnpm exec wl-ui update --mcp` 恢复。用 `--no-mcp` 可关闭自动配置。`--skills-only` 跳过样式接入，后续 `update` 沿用这个选择。需要独立接入主题时重新执行 `wl-ui init`。

多个客户端中只给 Gemini CLI 配置 MCP 时，将 `"gemini"` 加入 `hosts`，并设置 `"mcpHosts": ["gemini"]`。空数组不添加服务。Gemini CLI 复用共享技能目录，服务配置位于 `.gemini/settings.json`。安装器不改变用户的项目授权与工具审批。

ZCode 使用 `.zcode/config.json`，已有有效 `.agents/mcp.json` 回退配置会复用。Kilo 复用唯一现有配置，Copilot 复用 `.mcp.json` 或已有 `.vscode/mcp.json`。需要手动接入的客户端会给出诊断。配置使用本地脚本绝对路径与 `WL_PROJECT_ROOT`，从其他目录启动仍指向本项目。

`doctor` 读取真实配置内容，区分缺失、禁用、启动参数不同和依赖缺失，连接仍须宿主实测。切换宿主、`update --no-mcp` 或 `clean` 仅移除本包未修改节点；同名外来服务、用户注释和修改保留，`--force` 不接管它们。旧 `.mcp.json` 节点归属迁入清单的 `managedMcp`，共享原生文件不按整文件删除；更新和清理出现写入失败会回滚配置、入口与清单。

确需旧式叶技能输出时，显式使用 `--integration expanded --hosts <宿主>`；`all` 仅在显式选择时生效，不作为默认安装。规则、模板与适配源继续随独立 npm 包发布，无需另装公共运行时包。

### 2. 核对已有的历史样式和运行时

以下示例仅供已保留 `design/tokens/base.css` 的存量项目核对。已有入口无需重复添加。新项目使用前面的原生装载方式。

```scss
// 项目全局样式入口，在项目基础样式之后引入
@use "@agile-team/wl-skills-ui/styles/presets/native-element" as *;
```

```ts
// src/main.ts
import "@agile-team/wl-skills-ui/runtime/profiles/native-element";
```

其他 Profile 的对应入口用 `pnpm exec wl-ui profiles` 查询；只选一组，AG Grid 按项目实际使用开启。

### 3. 检查接入，看到第一份反馈

```bash
pnpm exec wl-ui check --project . --fail-on-error
pnpm exec wl-ui scan --target src --output summary
```

`check` 验证样式和运行时接入情况，`scan` 返回实际文件数、问题数量和规则分布。已有 Playwright 测试可用同一 runId 验证[返回列表后筛选、页码、选中行和布局是否恢复](docs/visual-regression.md#跨页返回与状态恢复)，以及[提交锁与表格回填](docs/visual-regression.md#提交锁与表格回填)，在 `status` 回查。

## 一个场景：列表页调整后如何闭环

假设修改了 `src/views/order/index.vue`，出现按钮尺寸、控件宽度或表格对齐问题。已接入的 AI 按下面流程调用工具；技术经理也可直接复现。

```bash
# 1. 识别本次任务、目标和待检查项，取得 runId
pnpm exec wl-ui task "修复样式：订单列表页" --target src/views/order/index.vue --json

# 2. 使用返回的 runId 检查同一目标
pnpm exec wl-ui scan --target src/views/order/index.vue --run-id <runId> --output summary

# 3. 修复后复扫，并回查实际结果
pnpm exec wl-ui scan --target src/views/order/index.vue --run-id <runId> --fail-on-error
pnpm exec wl-ui status --run-id <runId> --json
```

| 环节 | 验收点 |
| --- | --- |
| 识别 | `notice` 显示版本、目标、Skill、规则与未检查项 |
| 定位 | 报告给出实际问题；需要明细时再读 `compact-v2` 或 Markdown |
| 修复 | 自动可修复项先 `fix --dry-run` 预览，确认后携带同一 `--plan-hash` 执行；其他问题按建议处理 |
| 复验 | 同目标复扫，核对 `status` 的执行、验证和实际检查范围，再在浏览器验收 |

脚本负责确定性扫描与机械修复，AI 处理布局语义和业务取舍。修复默认保留快照；命令与回滚见 [任务与检查回执](docs/task-observability.md)、`pnpm exec wl-ui --help`。

CLI、协议与 MCP 使用同一任务路由。旧 `wl_ui_route_intent` 仅映射兼容字段；“只解释”“不要扫描”等动作边界不会被旧入口绕过。路由与入口说明只读，不产生扫描回执；只有 `ready` 和 `action.checksAllowed` 允许时才建议运行检查。

## 自动执行放在哪里

把 `wl-ui scan --target src --changed --base origin/main --fail-on-error` 接入已配置的 Git 钩子或 CI，开发者提交时获得反馈；`origin/main` 替换为项目实际基线分支。交付阶段保留完整扫描和浏览器验收。使用 Gate 时由 Gate 配置调用本包，统一汇总结果。

本包的 `init` 提供工具与 AI 入口，实际自动调用取决于宿主、钩子和流水线接线。首次接入用一处可定位的问题验证“触发 → 报告 → 修复 → 复扫”，安装成功本身不代表检查已经执行。

## 按需深入

| 需要 | 入口 |
| --- | --- |
| 项目范围、未触发与版本漂移 | [范围配置](docs/project-scope.md) · [任务与回执](docs/task-observability.md) |
| 组件兼容、架构分层与规则 | [兼容矩阵](docs/compat-matrix.md) · [架构边界](standards/architecture/01-layer-boundaries.md) · `wl-ui rules list` |
| 浏览器视觉验收与页面样例沉淀 | [视觉回归](docs/visual-regression.md) · [UI 契约](docs/ui-contract.md) |
| AI / MCP、协议与维护 | [MCP](mcp/README.md) · [维护契约](docs/maintenance-contract.md) · `wl-ui protocol describe --json` |

## WL 系列

**WL · World Leading**。各包按职责独立接入，已接且适用的包可共享任务 `runId`。

| 包 | 职责 |
| --- | --- |
| [skills-gate](https://github.com/ChenyCHENYU/wl-skills-gate) | 项目接入、钩子与 CI 门禁、报告闭环 |
| [skills-kit](https://github.com/ChenyCHENYU/wl-skills-kit) | PC 前端工程与代码规范 |
| **skills-ui** | UI 一致性、扫描与确定性修复 |
| [skills-bd](https://github.com/ChenyCHENYU/wl-skills-bd) | Java 后端契约、生成与质量检查 |
| [skills-test](https://github.com/ChenyCHENYU/wl-skills-test) | 测试规划、执行与验收证据 |
| [skills-design](https://github.com/ChenyCHENYU/wl-skills-design) | 需求、设计与交付文档 |
