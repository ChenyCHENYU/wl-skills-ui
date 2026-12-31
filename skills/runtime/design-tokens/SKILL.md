---
description: |
  设计 Token 使用规范 Skill — 确保颜色、间距、字体全部通过 CSS 变量引用，
  排查深色主题切换后按钮或文字看不清等配色问题。包含 Token 速查表及 R016/R017/R018。
applyTo: "**/*.{vue,scss,css}"
---

# 颜色间距与字体设计变量

## 企业集群先查装载方

先用 `wl-ui theme status` 读取工程绑定与入口声明。客户选型时先对照标准和华新实拍，按 `docs/theme-forms.md` 只填例外。留空联动，填「保留」固定原值。新表预选标准，业务默认装载华新。核对标识与维护目录，使用 `theme import <文件> --id <新标识> --dry-run` 验证，不代替用户批准公开、切换或覆盖。装载任务读取包内 `docs/enterprise-themes.md`。查看 `wlSkills.ui.themeRole` 以及主、联邦入口。没有绑定时依据实际入口选择 `auto`、`host`、`library`、`child`、`standalone`、`legacy` 或 `scoped`。角色不明先说明缺少什么证据。不得将基座接管理解为业务页面免检。独立主题体系不套用 JH 规则。

1. 同一 runId 调用 `wl_ui_check` 或 `wl-ui check --role <职责> --output json`。读取 I001 的 theme.entries 和 theme.findings，逐项说明入口、文件、行、触发原因及如何修复。非标准入口用 entry、remoteEntry 明确指定。
2. 先消除重复装载和登录配色回写，再把组件库受控尺寸换为带原值回退的语义变量。新项目先用基座实例，旧皮肤与动态主题不能叠加。遇到企业资源只校验批准的 JSON，不推断企业颜色，不向业务仓复制私有资产。
3. 修复后复跑同一角色、入口和页面检查，浏览器复验按钮、默认表头与行高、弹层、菜单往返和卸载。静态检查未覆盖的部分单列，不宣称现场通过。

## 核心原则

1. 主题装载任务用 `wl-ui check` 或 `wl_ui_check` 核对 I001，再用同一 runId 扫描相关 Vue 或样式文件。JS / TS 入口由接入检查核对，不单独作样式扫描目标。基座已装载时，子应用继承；历史工程保留现有兼容路径。不要叠加两种样式或自行在项目创建客户色表。
2. 原生主题从包内 `dist/theme-ids.json` 核对 ID，按目标语义查 `dist/themes/<id>.json`。优先引用 `--wl-color-primary`、`--wl-text-primary`、`--wl-form-height` 等变量。旧组件继续使用现有 `--el-*` 和 `--wk-*`。不得把下面的华新示例当作所有客户的取值。
3. 新项目默认华新 `walsin`，标准版显式选 `base`。升级前确认旧代码有无依赖旧版无参默认值。基座用 `allowedThemes` 管可选项，先用 `wl-ui check --role host --theme walsin --fail-on-error` 核对初始声明，再检查 `verify()` 的实际主题和主色。对已挂载的业务容器调用 `verify(element)` 查看 differences 和 controls，未抽到控件不能报控件通过。动态切换复用同一实例。同页异品牌使用独立 scope，弹层挂回所属容器。不能证明归属时不要跨项目批量替换颜色。样式切换后仍须遵守表头和数据居中要求。发现未知 ID、重复入口或危险与错误同色时，列出位置和原因，先核对语义，不猜测替换。
4. 返回实际入口文件、装载路径、主题 ID、命中的规则和待验证项。修复后同一 runId 复扫。检查登录、路由返回、浮层和切换后的实际样式，静态命中不代表浏览器已经应用主题。

---

## 华新兼容入口速查表

### 品牌色

```css
--el-color-primary         /* #002a8f — 主按钮常规/链接/选中 */
--el-color-primary-light-1 /* #1a3f9a — 主按钮悬停 */
--el-color-primary-dark-1  /* #002681 — 主按钮点击 */
--el-color-primary-light-7 /* #b2bfdd — 主按钮禁用 */
--el-color-primary-light-9 /* #e5eaf4 — 主色浅底/Tag背景 */
--el-color-success         /* #2bb268 — 成功/正常/启用 */
--el-color-warning         /* #ea9a13 — 警告/待处理 */
--el-color-danger          /* #bb2d3f — 危险/失败/停用 */
--el-color-info           /* #909399 — 中性/辅助 */
```

### 文本色

```css
--el-text-color-primary    /* rgba(0,0,0,0.85) — 主要文本 */
--el-text-color-regular    /* rgba(0,0,0,0.65) — 次要文本 */
--el-text-color-secondary  /* rgba(0,0,0,0.45) — 辅助文本 */
```

### 边框/填充

```css
--el-border-color          /* #d9d9d9 */
--el-fill-color-lighter    /* 表格 header 背景 */
```

---

## 常见违规与修正

```diff
/* R016: style 块 */
- color: #4368ff;
+ color: var(--el-color-primary);

- background: #fb2323;
+ background: var(--el-color-danger);

- border-color: #0cc859;
+ border-color: var(--el-color-success);

/* R017: template 内联 style */
- <span :style="{ color: '#ffaf27' }">
+ <span :style="{ color: 'var(--el-color-warning)' }">

/* R018: script 中 ECharts 等配置 */
- color: '#4368ff'
+ color: CHART_COLORS.primary  /* Canvas 需要解析后的实际颜色值 */
```

---

## 主题切换后按钮文字看不清

先对照明暗主题下按钮的文字、背景和透明度，找出覆盖它们的样式、继承来源和变量。检查正常、悬停、聚焦、禁用状态。优先使用项目现有的前景与背景语义变量，避免只修深色主题却让浅色不可读。

R016、R017、R018 能定位已知硬编码颜色。没有命中时，仍须在浏览器实测切换前后的最终颜色和可读性。缺少浏览器证据时明确注明“主题对比度待验证”。只描述现象或仅要求解释时，不自动写入。

## 扫描与自动修复

```bash
# 检测 hex 颜色违规
npx wl-ui scan --target src --only R016,R017,R018 --output summary --run-id <runId>

# 仅预览已有映射的颜色替换，脚本配色需单独核对
npx wl-ui fix --target src --only R016,R017 --dry-run --run-id <runId>
```

## 已覆盖的 hex 映射

| hex                           | → CSS Token                       |
| ----------------------------- | --------------------------------- |
| `#409eff` `#3a7afe` `#4368ff` `#2254f4` `#002a8f` | `var(--el-color-primary)`         |
| `#fb2323` `#f56c6c`           | `var(--el-color-danger)`          |
| `#0cc859` `#67c23a`           | `var(--el-color-success)`         |
| `#ffaf27` `#e6a23c`           | `var(--el-color-warning)`         |
| `#ecf5ff`                     | `var(--el-color-primary-light-9)` |
