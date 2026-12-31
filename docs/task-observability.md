# 任务判定与真实检查回执

安装、宿主发现、AI 读取、路由选择、工具执行和检查成功是不同阶段。文件存在只证明静态就绪；模型声明不证明读取或执行。`doctor-host --host codex` 只诊断本包入口，宿主实际发现和读取保持 `unverified`。

```bash
wl-ui route "修改页面文字" --target src --json
wl-ui task "修改页面文字" --target src --json
# 把上一步返回的 runId 用于实际工具
wl-ui scan --target src --output summary --fail-on-error --run-id <runId>
wl-ui status --run-id <runId> --json
```

`route/explain` 只读；`task` 保存计划，尚未执行任何检查。同一用户任务在已安装且适用的包间复用 `--run-id` 或 `WL_TASK_RUN_ID`，各包只读写自己的 `.wl-skills/state/ui/runs`，不要求安装未使用的兄弟包。请为每次新任务使用新 ID；每个工具结束和任务结束时简短报告 runId、执行状态、验证状态、真实检查范围及未验证项。

判定包括 `matched`、`baseline`、`ambiguous`、`gap`、`not-applicable`、`needs-context`。普通相关修改使用基础规范；缺本包 canonical Skill/规则资产返回 `gap`、`ready:false`、`missingInputs`，保留 `routingStatus` 与选定技能。`--skill <未发布ID>` 和显式未支持专项请求报告能力缺口，而不是用基础规范掩盖。确定性路由覆盖已发布目录和明确列出的未支持意图，不能保证理解所有自然语言；遇到歧义/缺上下文须补充目标与意图，缺口只形成审阅建议，不自动增改技能。

每条真实 CLI/MCP 回执分开记录 `executionStatus` 与 `validationStatus`：退出零只代表工具完成；没有检查则 `unverified`，错误为 `failed`，相关检查跳过/人工复核/范围缺口为 `partial` 或 `unverified`。明确不适用单独标识。实际执行器的 `checkedFiles` 才证明处理过的文件；输入目录快照不当作全目录覆盖。未报告检查文件的工具保留范围未知，不把工具运行当作业务规范通过。

同一 `runId` 下，`taskSteps` 分列每个步骤的目标、待查规则和状态。重复检查只更新已经覆盖的范围。先发现 R042 错误，再只查 R001，R042 的错误仍然保留。源码、已检查的外部样式、规则或配置变化会使旧回执变成 `stale`。按更新后的目标重新判定并复查，确认每一步都已完成。

同一步骤可以从 `wl_ui_scan` 切换到 CLI 的 `wl-ui scan` 复验。两端按相同预设、目标和规则更新当前结果，`status` 的完整记录保留每次调用。先前是只读检查，之后又改了源码时，需对新内容重新判定。修复任务则可在原计划范围内复扫。Robot_Admin 的组件检查需要 Vue 模板结构，快速解析缺少结构时请用 `--parser sfc` 复查。

### 修复后确认实际覆盖

沿用同一 `runId`、目标和预设预演、应用、复验。MCP 的 `wl_ui_fix_dry_run` 仅预演。获准后用 CLI 的 `fix --plan-hash` 应用。写入记录包含计划哈希和快照编号，随后独立记录对新内容的 `scan`。回执中的 `summary.afterFix` 可关联本次修复。

`fix --output json` 的 `validationStatus` 表示所选范围的复检结果。整项任务看 `taskValidationStatus` 和 `pendingChecks`。例如只修复 `R006`，此前未检查的 `R043` 仍待执行。受限检查也不能关闭先前发现的其他错误。处理后可用相同目标的 `wl-ui scan --run-id <id>` 补验，再从 CLI 或 MCP 查询 `status`。若有表单或页面往返操作，复用原浏览器场景重新验证。

## 让扫描、修复与技能使用同一套组件

可在项目 `package.json` 设置 `"wlSkills": { "ui": { "profile": "native-element" } }`。无 `wlSkills` 时也可使用 `.wl-skills/config.json` 的 `ui.profile`。已有 `.wl-ui-profile.json` 与安装清单仍可识别，新旧显式配置不一致时先核对。仅安装 Kit 不会指定 UI 的表格类型。

- 原生 Element Plus 选 `native-element`。JH 加普通表格选 `legacy-jh-element`。仅实际使用 AG Grid 的 JH 项目按运行时选择 `legacy-jh-ag` 或 `native-jh-ag`。
- `wl-ui profiles --project .` 查看识别来源，`wl-ui rules list --project .` 和 `wl-ui protocol describe --project . --json` 分别查看有效规则与技能。不带项目参数可查完整包目录。
- 指定预设不支持的供应商技能会提示缺口。只检查、只预览的任务可以只读验证，不能以同一计划直接写入修复。MCP 返回精简结果时优先保留失败步骤，完整内容按同一 runId 查 `wl_ui_status` 的 `detail: "full"`。
- 在可信的 Node 进程内，可用 `const release = addRules(rules, { projectRoot, profile })` 注册本项目的附加检查，调用 `release()` 释放。不同项目同名规则互不影响，无法覆盖包内规则。配置文件只选择预设，不加载脚本。

## 日历留白与返回详情后的双滚动条

| 反馈 | 检查重点 | 如何复验 |
| --- | --- | --- |
| 日历右侧大块空白 | `element/el-form` 的 R042 检查日期弹层几何样式，报告实际文件和行号 | 调整样式后复扫，再在浏览器检查单日历、范围面板和窄屏回填 |
| 切换菜单返回详情后出现两条滚动条 | `runtime/style-align` 的 R046 检查分屏网格、表格和容器高度 | 切换菜单往返三次，检查隐藏空表、容器高度和滚动位置 |

明确选中 Vue 页面后，扫描器会跟踪项目内可解析的 `style src`、脚本静态样式导入和 CSS/SCSS 引入。外部样式参与检查和新鲜度校验，自动修复范围保持原目标。遇到缺失、越界、歧义或超出预算的依赖，查看 `parsing.unresolvedStyles` 后补验。通用路由只预读前 16 个目标中不超过 512 KiB 的显式源码文件，不递归分析目录。只有基础规则时，请补充具体症状和目标文件。

## 浏览器回执

复用项目 Playwright 用例的 [跨页返回](visual-regression.md#跨页返回与状态恢复)、[布局检查](visual-regression.md#项目自己的菜单往返测试) 和 [交互检查](visual-regression.md#提交锁与表格回填)。`status` 中的 `browserReview` 分列跨页、布局、交互和表单提交场景数。浏览器和静态检查的结果分开阅读。源码变化后查验旧结果会提示过期。

- 页面逻辑拆到组合函数或接口文件时，可用 [sources 登记关联源码](visual-regression.md#让回执跟踪页面之外的关联源码)。这些文件仅用于判定证据是否过期，`checkedFiles` 仍按实际扫描统计。
- `submissions` 汇总提交场景。明确拒绝时核对[保留输入与手动重试](visual-regression.md#表单失败恢复与回填)，确认丢失时核对[禁止再次提交和只读回查](visual-regression.md#确认丢失后只读回查)。两类回执分别计入对应的任务步骤。后者单列 `uncertainSubmissions`，原写入结果仍为 `businessOutcome: "unknown"`。
- `journeys` 统计跨页场景，`withState` 统计其中已对比页面状态的场景，包括对比失败的场景。
- `status: failed` 时先看失败场景和原因。明确要求往返时，单独的布局或按钮检查不证明已到达目标页。
- `status: unverified` 时看提示。若有 `missingStateKeys`，请在当前任务步骤的 `checkJourney` 里补验所列字段。只识别 `filter`、`page`、`selected`、`draft` 和 `sort`。

## MCP 回执

只看一条原始证据时，给 `wl_ui_status` 同时传 `runId` 和 `eventId`。CLI 等价命令为 `wl-ui status --run-id <任务编号> --event-id <事件编号> --json`。选计划用任务返回的 `eventId` 或步骤的 `planEventId`，选某次扫描用 `tools[].eventId`。原始记录在 `records[0]`，`historyOnly: true` 表示仅看历史。复查当前文件请去掉事件编号。

`wl_ui_task` 使用 `task` 和 `targets`，`wl_ui_scan` 使用单个 `target`，省略时默认 `src`。`wl_ui_status` 用相同 `runId` 查询。任务和状态默认返回摘要，包含技能、必要文件、未完成步骤、失败项与下一步。用 `response.full.arguments` 调用 `wl_ui_status` 可读取完整本地记录，无需重跑检查。

`wl_ui_route` 与 `wl_ui_explain` 默认返回只读摘要，保留候选技能和动作限制。看到 `response.full.reuseInput` 时，用原工具、原参数加 `detail: "full"` 获取当前完整判定以及兼容旧客户端的 JSON 文本。只读查询不生成历史记录。

`tools[].inspectedFileCount` 是本次实扫数，`tools[].retainedFileCount` 是留存的文件证据数，`coverage.checkedFileCount` 对已留存文件去重。若 `coverage.overBudget` 为真，按子目录拆分目标分别复验，并对照原范围确认没有遗漏。

compact 默认只为选定宿主生成短入口，规则与技能正文保留在 npm 包。安装会生成本包独有 `.agents/skills/wl-skills-ui/SKILL.md` 薄适配器，先判定，再按需读 selected canonical Skill 与标准。现有 editor 入口也提示同样流程，安装/更新/清理继续遵守各自 manifest 所有权；没有归属证据不会接管用户内容。宿主是否重新索引新入口须由真实宿主确认，CLI 不伪造宿主事件。

UI scan 记录规则真实回调次数及 SFC_PARSE 错误；解析错误不受规则过滤隐藏。fast/fallback 仅提取区块，未验证 SFC 语法；compiler SFC 解析也不替代脚本 TypeScript 类型编译、浏览器视觉和业务语义复核。UI Vite 插件只检查依赖组合，明确列出源码 scan 尚未执行。运行时 guard 的存在不证明静态规范已通过。

当前 CLI 检查回执覆盖 scan / audit / check / fix / all 与 Vite 依赖检查，本包 MCP 记录实际调用；其他 CLI snapshot / drift / exempt / contract / 脚手架保留既有产物与日志，不自动等同于 UI 源码检查。未由执行器报告实际文件的操作，其检查范围明确未知；不能用输入目录快照或成功退出补造文件覆盖。

规则选择器来自实际注册表；未知 ID、格式错误和无界范围在扫描前拒绝。CLI 的未知参数、重复值选项、空值与额外位置参数同样不会启动检查或写入回执；JSON/summary/compact-v2 输出返回 `invalid-input` 与 `not-executed`。MCP 的错误调用返回 `isError=true` 与真实失败记录，保留同 runId，`checkedFiles` 与源码检查为空。已注册的规则选择和语法错误检查继续按原有契约执行。

## 稳定协议执行

编排层先调用 `protocol request` 的 `task`，再发送 `operation: "execute"`、当前项目绝对 `projectRoot`、同一 `runId`、`executorId: "scan"` 与 `parameters.targets`。UI 的 `rules` 只接受本次计划内的规则子集；省略时执行当前计划的 R 规则，不扩大到全量规则。SFC 解析检查独立执行且不能被隐藏。请求的执行器必须在当前状态的 `integration.allowedExecutors` 内；目标不能扩大，参数按目录 Schema 校验。解释、规划、禁止检查、未接入/移动项目、缺口、计划过期与已知版本漂移不会启动执行器。

执行接线只保留本包参数映射，复用原 scan CLI，不复制规则或检查器。业务文件只读，原执行器仍写本包真实回执；返回 `result.execution` 和重新回查的 `result.integration`。调用 `ok=true` 不等于检查通过，非零退出、取消信号、实际文件和未验证项须如实展示。稳定接口使本包新版本不要求适配器或兄弟包同步修改；宿主/模型的实际读取和展示仍需独立证据。

`--only/--skip` 在扫描前选择实际规则回调，CLI 与 MCP 使用同一选择器；回执的 ruleExecutions 只记录实际选中的规则。它们不只是过滤问题展示；SFC_PARSE 仍独立验证，不能被规则选择隐藏。

原 scanner 与修复器在读取 Vue 文件前核验实际路径属于本项目；目录目标中的外部符号链接叶子也明确拒绝，不能静默跳过后称检查通过。本项目内合法文件链接继续可读；公开 execute 在启动原 CLI 前另做目标边界预检。
