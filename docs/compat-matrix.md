# 项目-依赖适配矩阵

> 单一事实源，集团项目集群推荐版本与 wl-skills-ui 适配关系。  
> scanner / MCP / Skill 文档统一从本表派生。

## 推荐版本（集团内推荐组合）

| 依赖 | 推荐版本 | 说明 |
|---|---|---|
| `vue` | `~3.2.25` 或 `^3.2.25` | 与项目集群保持一致 |
| `element-plus` | **`2.2.6-prod.3`** | 集团 jh- 定制版，搭配 `@jhlc/jh-ui` 使用，DOM 仍为 `.el-input > .el-input__inner` 直挂结构（**EP 2.3.0 起才引入 `.el-input__wrapper`**） |
| `@jhlc/jh-ui` | **`3.1.0`** | SCSS 皮肤包，`.com-text` label 包裹、`.has-colon ::after` 冒号注入、`.el-form-item--default { margin-bottom: 24px }` 等强约束 |
| `@jhlc/common-core` | `3.1.0` 或 `3.1.0-prod.x` | 基础 util/types，`@jhlc/jh-ui` 间接依赖 |
| `@agile-team/wl-skills-ui` | `^1.11.0` | 同时维护 jh-ui + EP 2.2 旧 DOM 与原生 EP 2.7+ wrapper/Teleport 契约；含 Picker 几何隔离、全轴表格对齐和共享运行时观察器 |

## 项目集群当前实测

| 项目 | element-plus | @jhlc/jh-ui | 适配状态 |
|---|---|---|---|
| `wl-ui-sale` | `2.2.6-prod.3` | `3.1.0` | ✅ 推荐组合 |
| `wl-ui-public` | `2.2.6-prod.3` | `3.1.0` | ✅ 推荐组合 |
| `wl-ui-safe` | `2.2.6-prod.3` | `3.1.0` | ✅ 推荐组合 |
| `wl-ui-security` | `2.2.6-prod.3` | `3.1.0` | ✅ 推荐组合 |
| `wl-mdata` | `2.2.6-prod.3` | — | ⚠️ 仅 `@jhlc/common-core`，未装 jh-ui，本表 jh-ui 相关规则不生效 |

## EP 2.2.x vs EP 2.3+ DOM 差异（适配关键依据）

| 维度 | EP 2.2.x（jh-ui 配套） | EP 2.3+（社区主流） |
|---|---|---|
| 输入控件 | `.el-input > .el-input__inner` | `.el-input > .el-input__wrapper > .el-input__inner` |
| focus 标志 | `.el-input.is-focus` / `.el-input__inner:focus` | `.el-input__wrapper.is-focus` / `:focus-within` |
| select | `.el-select .el-input > .el-input__inner` | `.el-select__wrapper` |
| 错误态 | `.el-form-item.is-error .el-input__inner` | `.el-form-item.is-error .el-input__wrapper` |
| 表单 label | jh-ui 注入 `<span class="com-text">` 包裹文本 | EP 默认直接渲染文本节点 |

## 自动验证的兼容 Profile

| Profile | 模式 | 证据门禁 |
|---|---|---|
| `jh-ui-element-plus-2.2` | Skin | legacy input-group fixture、`component-structures.json`、SCSS 契约测试 |
| `native-element-plus-2.7` | Native | wrapper/input-group fixture、DatePicker Teleport fixture、Chrome/Edge 计算样式契约 |

结构化声明位于 `skills/_meta/_compat/vendors.json#compatProfiles`。`npm run check:compat` 会阻止 peer、fixture、required contract 与实际证据漂移。

## 适配建议

- 集团内 jh 项目：**统一锚定 `element-plus@2.2.6-prod.3` + `@jhlc/jh-ui@3.1.0`**，与 wl-skills-ui v1.13.0 三方对齐。
- 新的原生 Element Plus 项目使用社区 wrapper DOM；Date/Time Picker 必须保留 `_picker.scss` 与 R042，禁止裸 `.el-date-picker` 几何规则污染 Teleport 面板。
- 使用 `.wl-ui-profile.json` 显式选择 runtime 入口：`native-element` 和 `legacy-jh-element` 不启动 AG observer，`legacy-jh-ag` 与 `native-jh-ag` 启用。旧 `runtime/auto` 仅保留为 full legacy 兼容入口（其 guard 集与两个 AG Profile 同集）。
- 升级 `element-plus` 到 2.3+ 前，必须同步升级 `@jhlc/jh-ui` 到对应支持版本，否则 `.com-text` / `.el-input__inner` DOM 与 EP `__wrapper` 体系不兼容。
- 新项目接入：见 README 「快速接入」章节，默认会按本表声明 peerDependency 范围。

## 维护流程

- 推荐版本字段统一在 `skills/_meta/_compat/vendors.json` 的 `vendors[id=jh].compat`（结构化 schema：`peers / gatingPeer / conflictsWith / domAssumptions`）。
- 共享加载器 `skills/_meta/_compat/loader.mjs` 暴露 `listCompatVendors / evaluateVendor / buildOverridesSnippet`，scanner、MCP、Vite 插件、CLI 单源共用。
- 本文档由 `scripts/check-docs.mjs` 校验：版本号必须与 `vendors.json` 一致，避免漂移。
- scanner `I005:<vendor>` 对照本表分别检查消费方声明与可读取的本地 package.json 版本。声明匹配而本地无法解析时为待验证，实际版本偏离时为未通过。
- MCP 工具 `wl_ui_detect_skin` 直接读取消费方 `package.json` 给 AI 返回结构化结果。
- Vite 插件 `@agile-team/wl-skills-ui/vite` 在启动期自动校验，无需手动调用。
- `npx wl-ui doctor --print-overrides` 在检测到偏离时输出可直接复制的 pnpm/npm/yarn `overrides` 片段。

## 启动期自动校验（推荐）

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { wlSkillsCheck } from '@agile-team/wl-skills-ui/vite';

export default defineConfig({
  plugins: [
    wlSkillsCheck({
      // enforce: 'warn' | 'error' | 'silent'  默认 'warn'
      // includeVendors: ['jh']                  只校验指定 vendor
      // verbose: true                            额外打印 match 项
    }),
  ],
});
```
