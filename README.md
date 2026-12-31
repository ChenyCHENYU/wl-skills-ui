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

**从 1.25.0 起，首次接入默认华新 `walsin`。** 仅安装依赖不会修改页面。标准风格用 `base`，独立审计项目继续沿用自身设计体系。

平台能改时，由基座装载主题，组件读取设计变量。平台暂时不能改时，业务子应用沿用兼容皮肤。**两条路径共用包内设计令牌，同一页面只选一种。** 业务工程无需维护客户色板或复制一套样式。

过去，子应用各自加载皮肤，登录后平台还可能重写颜色。主题换一次，样式表、组件覆盖、运行时保护和检查规则都要逐项核对。现在由包统一生成样式、映射及保护值，检查器会指出重复装载、未知主题和旧锁冲突。

| 你的工程 | 接入位置 | 推荐做法 |
| --- | --- | --- |
| 普通独立应用 | 应用入口一次 | 默认华新原生 `walsin`，可显式选择 `base` |
| 华新 JH 项目 | 已有 JH 平台依赖或 Kit 绑定 `wl-jh` | 常规初始化沿用华新兼容入口。已由基座控主题时只接入检查 |
| 可改造的平台和自研组件库 | 基座入口与组件源头 | 基座选固定样式或动态装载器，组件消费 `--wl-*` |
| 基座已统一装载的子应用 | 继承当前文档 | 只接入检查能力，避免再写全局样式 |
| 同页并行的两个原生项目 | 各自已挂载的容器 | 用 `scope` 区分品牌，弹层挂回各自容器 |
| 暂时不能改平台的华新项目 | 保留历史入口 | 沿用 JH、Base、AG Grid 等兼容适配，升级不强制换肤 |
| Robot_Admin | 原项目主题服务 | 仅使用适用的审计规则，不注入华新主题 |

### 谁决定安装后用哪一套

| 目标 | 在哪里控制 | 如何确认 |
| --- | --- | --- |
| 公司集群统一使用华新 | 主应用一次调用 `installPlatformTheme({ allowedThemes: ['walsin'] })`，子应用只继承 | 主应用 CI 运行 `npx wl-ui check --role host --theme walsin --fail-on-error`，业务 CI 用 `--role child` 检查越权写入 |
| 普通独立应用固定风格 | 首次运行 `npx wl-ui init` 默认华新。选择标准版改用 `npx wl-ui init --theme base` | `npx wl-ui check` 查看声明。页面打开后按下文核对实际值 |
| 另一个项目集群 | 该集群基座独立指定 `theme: 'base'` 或登记企业 JSON，按需设置可选 ID | 登录、切换和菜单返回后核对 `getPlatformTheme().verify()` |
| 已有入口或存量皮肤 | `update` 保留项目原选择。改变固定样式时由模板维护者替换原入口，完整重新构建 | `design/tokens/base.css` 属于华新兼容，`theme/base.css` 属于标准版 |

在浏览器控制台执行 `getComputedStyle(document.body).getPropertyValue('--wl-theme-id').trim()` 查看当前页面主题 ID。局部主题将 `document.body` 换成该容器。空值代表未读到标记。主题 ID 不能证明控件未被其他样式覆盖。

**升级 1.24.0 请留意**　以前依赖 `installDesignSystem()` 省略主题时的标准样式，升级前请显式写成 `installDesignSystem({ theme: 'base' })`。已明确的静态入口与主题 ID 保持原含义。

### 企业集群怎么接

**平台管选择，组件库管实现，业务页面也要过检查。** 只安装 npm 包不会改写基座、登录逻辑或项目中已有的样式。1.25.0 增加职责检查和平台接口。已用 1.24.0 的项目仍可沿用两套内置主题。

| 场景 | 模板职责 `wlSkills.ui.themeRole` | 验收动作 |
| --- | --- | --- |
| 主应用可改 | `host` | 装载一次，登录和设置页复用同一个实例。排查旧配色写入 |
| 私有组件库 | `library` | 尺寸、颜色等引用令牌，库本身不安装全局主题 |
| 同一文档内的系统管理和业务模块 | `child` | 继承样式，检查违规变量、脚本改色、重复装载 |
| 新模板独立启动，线上作为联邦模块 | `standalone` | 独立入口装载，联邦入口继承，分别检查 |
| 平台暂时不能改，旧项目要统一外观 | `legacy` | 每个实际运行入口核对兼容令牌、预设及运行时 |
| 共享宿主上仅当前模块需要换肤 | `scoped` | 绑定已挂载容器，弹层留在容器，卸载释放 |

由模板维护者一次绑定职责。技术预设 `profile` 继续控制组件规则，不必为每个应用复制品牌配置。想先评估现状，直接运行 `npx wl-ui check --role child --output json`。确认接入后，在受保护的 CI 中明确传入约定职责，例如 `npx wl-ui check --role child --fail-on-error`，有 Vue 页面的项目另跑 `npx wl-ui scan --target src --fail-on-error`。

**切换是否要发版**　动态入口直接切换 `base` 和 `walsin`。私有品牌 JSON 可从已授权的平台服务按需读取，先校验登记，再切换。两种操作都无需重新发布 UI 包。首次替换旧入口、调整组件库源码或切换固定 CSS，需要构建部署相应工程。新令牌类型或渲染规则仍由包维护者发版。

[按角色接入、企业 JSON 示例、登录恢复、冲突处理和上线验收](docs/enterprise-themes.md) · [设计体系、预览和样式迁移](docs/design-system.md)

### 从整页到控件，先确定哪些可以变

| 位置 | 企业可定制 | 跨品牌保持一致 |
| --- | --- | --- |
| 整页与基座 | 主色、功能色、字体、背景、分隔与阴影 | 同一文档只设一个全局入口，子应用继承 |
| 页面分区 | 面板圆角、查询区间距、工具栏间距 | 导航、查询、操作、列表、分页的职责与顺序 |
| 控件与表格 | 表单字号与高度、树行高、表头及行高、分页尺寸 | 所有列表头和数据居中，包含金额、状态、序号和选择框 |
| 反馈与状态 | 悬浮、选中、禁用和遮罩等视觉值 | 操作状态可辨识，切换主题不清空选择和查询条件 |

主题源由包维护者管理。基座选择内置主题或经审批的企业主题，业务工程不复制变量。各项目可以锁定各自版本，升级时对照生成差异和页面样例。查看[定制、并行使用和验收步骤](docs/design-system.md)。

### 主题对比示例

![采购订单，默认华新原生主题](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.25.0/docs/images/theme-walsin.png)

| 标准 · 基座原生装载 | 华新 · 子应用兼容 |
| --- | --- |
| [![标准原生](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.25.0/docs/images/theme-base.png)](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.25.0/docs/images/theme-base.png) | [![华新兼容](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.25.0/docs/images/theme-legacy.png)](https://raw.githubusercontent.com/ChenyCHENYU/wl-skills-ui/v1.25.0/docs/images/theme-legacy.png) |

以上为 Vue 与 Element Plus 浏览器实拍，使用合成采购订单。[查看大图、验收尺寸、企业定制示例和迁移步骤](docs/design-system.md)。源码仓执行 `npm run preview:themes` 后打开 `/theme.html`，可切换风格、查询、翻页或打开详情。访问 `/parallel.html` 可同时操作两个 Vue 项目，核对独立换肤、分组表头、固定选择列和弹层。

**定制企业风格**　设计维护者在包源码中运行 `npm run theme:preview -- /path/to/brand.json`，只提交与标准主题不同的值。命令会生成可离线操作的 Vue 页面和差异清单，供确认效果，业务工程不落草稿。

### 普通独立应用快速开始

```sh
pnpm add @agile-team/wl-skills-ui
pnpm exec wl-ui init --skills-only
```

只需要固定主题时，在组件库样式之后引入一份 CSS。平台已有入口的子应用跳过此步。

```ts
import '@agile-team/wl-skills-ui/theme/walsin.css'
```

独立应用只切内置品牌时，使用下面的入口替代上面的固定 CSS。对接登录和系统设置的企业基座使用 [installPlatformTheme](docs/enterprise-themes.md)。

```ts
import { installDesignSystem } from '@agile-team/wl-skills-ui/theme'

const theme = installDesignSystem() // 默认华新
// 需要标准主题时执行 theme.setTheme('base')
// 基座卸载时执行 theme.dispose()
```

单独安装依赖不会改页面。普通新工程运行 `wl-ui init` 会尝试在根 `index.html` 加载华新原生样式。只有 AG Grid 时也使用原生样式，不额外启用 JH 兼容锁。未指定 UI 预设时，JH 平台依赖或 Kit 的 `wl-jh` 标识会选择华新兼容路径。已有主题的项目保留原入口。

基座集中装载时，在业务模板绑定 `child`。未绑定的存量子应用可先用 `--skills-only` 避免重复注入，并在 CI 中传入 `--role child`。基座要使用华新原生主题，可引入 `@agile-team/wl-skills-ui/theme/walsin.css` 或使用 `installDesignSystem({ theme: 'walsin' })`，两种方式选一。接入后在基座运行 `pnpm exec wl-ui check --project . --fail-on-error`，再验证登录、菜单返回及弹窗。

> **升级注意**　历史路径 `design/tokens/base.css` 保留华新视觉。新增的 `theme/base.css` 是标准主题。已有项目无需改名，也不要同时加载两个入口。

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
