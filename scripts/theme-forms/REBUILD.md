# 标准版主题模板的离线维护

这是给 UI 包维护者使用的制表工具。业务项目和使用模板的同事均无需安装制表依赖。全程只读取 UI 包，不自动覆盖已交付的模板。

## 使用方法

在包源码根运行，默认读取当前源码。也可用 `WL_UI_ROOT` 指定单独的源码目录。文档制作依赖只在维护工作站使用。

```sh
python3 -B scripts/theme-forms/rebuild.py --check
python3 -B scripts/theme-forms/rebuild.py --out ../review
```

- `--check` 只读检查编译环境、标准值、分组、图例和实际包内导入器。不会重建文档或打开浏览器。
- 默认从源码仓内的 `assets/theme-forms/base.docx` 按图片名提取已验收图例，适合修改中文说明或版式。已有模板与标准值不一致时停止，防止套用过期截图。
- 省略 `--out` 时输出到当前目录的 `theme-forms-out`。指定的目录应为空，且位于 UI 包以外。最终仅接收 `base.docx`、`base.xlsx`。JSON、PNG 和日志留在输出目录用于复核。

若更新了 CSS、标准值、组件版本或图例内容，请使用下列命令重新截图。即使参数值没变，CSS 和组件渲染也可能已变化。

```sh
WL_UI_CAPTURE_THEMES=1 npm run test:visual -- tests/visual/specs/theme.spec.ts -g '采购订单 · (标准|华新|华新 · 兼容)组件'
python3 -B scripts/theme-forms/rebuild.py --capture --out ../new-review
```

`--capture` 调用本地 Chromium 渲染示例，拦截网络请求，不接触业务系统。仅在允许启动浏览器的环境执行。macOS Codex seatbelt 沙箱中请为此次执行申请授权，不要移除环境标识。

## 依赖边界

- `WL_UI_ROOT` 指向已构建、已安装仓库依赖的 UI 包**源码根目录**。实际读取 `scripts/design-system/base.json`、`dist/themes/base.json` 和 `bin/theme-office.mjs`。只安装发布版 npm 包不能替代源码。
- 制表环境曾验证 Python 3.12、python-docx 1.2.0、Node 24 和 `@oai/artifact-tool` 2.8.194。请用包含 python-docx 的 Python 运行。可设置环境变量 `NODE` 指向 Node 可执行文件。可用 `NODE_PATH` 指定已获授权的制表环境中包含该 JS 库的 `node_modules`。它来自已配备该库的创作运行时，无需将其加入 UI 包依赖。缺少该库时不能重制 Excel。
- 仅重新截图时需要源码仓的 Vue、Element Plus、`@playwright/test` 和本机已安装的配套 Chromium，以及 `dist/themes/base.css`。预装可显示简体中文的字体。脚本不会下载依赖。
- 成品可脱离上述环境使用。Word 的分页验收还需要 Word、LibreOffice 或对应的渲染工具。

## 改动后怎样核验

1. `standards/theme-form.json` 维护中文字段、建议、色板与常用项。`sections.py` 维护六组说明和附录。该文件会检查标准版参数是否完整、无重复。若增减分组，请同步检查 `word.py` 的分页、`excel.mjs` 的预览区间和 `samples.cjs` 的图例名。
2. 两个格式共享标记 `WL-UI/2`。填写区前四列为中文名称、标准版、华新版、我的选择。附录对应为参数标识、用途、标准值、华新值。旧版 `WL-UI/1/base` 仅保留导入兼容。两张全页图取自 `docs/images`，另有 17 张细节图。不要调整这四列的顺序。生成结束时 `check.mjs` 调用源码包的 `importForm` 检查两份空白模板，同时核对图例数量。
3. 目视检查 Excel 的 `group-*.png`、`color-*.png` 和 Word 每页。确认四列可读、截图与分组对应、表格没有截断或遮盖。
4. 复制两份模板试填。先选华新版，确认与原版无差异，再把主色填为「松石绿」、列表行高填为 40。分别试导入，确认仅有两项直接设置、共 16 项联动后变化，且两个格式结果一致。仅将通过验收的空白原件交付。
