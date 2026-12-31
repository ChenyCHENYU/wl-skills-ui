---
description: |
  设计 Token 使用规范 Skill — 确保颜色、间距、字体全部通过 CSS 变量引用，
  排查深色主题切换后按钮或文字看不清等配色问题。包含 Token 速查表及 R016/R017/R018。
applyTo: "**/*.{vue,scss,css}"
---

# 颜色间距与字体设计变量

## 核心原则

**任何 hex 颜色值在业务代码中都是禁止的**，必须使用 `--el-color-*` CSS 变量。

---

## Token 速查表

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
