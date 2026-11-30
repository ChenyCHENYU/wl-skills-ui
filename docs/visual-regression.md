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
- AG Grid 焦点单元格四边描边完整，`align/headerAlign` 继续由 BaseTable/AG Grid 列配置决定。
- 受管 Element Table、BaseTable 与 AG Grid 使用同一中英文数字字体链；计算样式契约分别
  在 Windows Edge 和 Google Chrome 运行，像素截图仍只维护一套 Edge 基准。

## 使用

PR 和 `main` 的 Linux / Node 24 检查运行 `pnpm test:visual:contracts`，发版时再次执行。滚动、列宽和弹层契约由浏览器断言验收，截图基准仍在其指定环境维护。

```bash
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

## 增加场景

优先向现有固定尺寸区域加入最小状态，不复制整套业务页面。每个缺陷至少提供一个
计算样式断言；只有颜色、边框、布局关系需要肉眼整体判断时再补截图。动态时间、随机数、
动画和远程资源不得进入基准页。
