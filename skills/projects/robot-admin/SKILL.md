---
description: |
  Robot_Admin 界面审计。核对主题、操作按钮、表单模型、表格行列、弹窗抽屉显隐和响应式栅格。
applyTo: "**/*.{vue,scss,css}"
---

# Robot_Admin 界面审计

沿用同一 runId 在已有 Playwright 用例中回查。列表、详情和菜单往返用 [checkJourney](../../../docs/visual-regression.md#跨页返回与状态恢复) 核对页面切换及筛选、页码和选中行的恢复。弹层关闭后用 [checkLayout](../../../docs/visual-regression.md#项目自己的菜单往返测试) 核对高度与滚动锁。单查提交锁用 [checkInteraction](../../../docs/visual-regression.md#提交锁与表格回填)。服务明确拒绝后的重试用 [checkSubmission](../../../docs/visual-regression.md#表单失败恢复与回填) 记录校验拦截、请求次数、草稿保留与重试回填。亮暗主题及真实接口结果单独验证。 若确认丢失，用 [checkUncertainSubmission](../../../docs/visual-regression.md#确认丢失后只读回查) 检查提交锁、草稿保留与只读回查，即使读到相同数据也保留待确认提示。

先读当前项目 AGENTS.md，按已安装版本核对组件公开 API。项目 MCP 可用时用 list_components、get_component_api 查询。记录实际使用的工具和未验证项。

| 规则 | 静态核对 | 需要实际验证 |
| --- | --- | --- |
| R047 配色 | 核对模板和样式中的固定色值，保留已确认的品牌色、演示色与页面 index.scss 分工。 | 应用主题、组件公开 Token 和亮暗切换 |
| R048 操作 | 复用 C_ActionBar 预设。NButton 保留操作文字并提供 #icon 或 renderIcon，仅图标时补充可访问名称。 | 动态内容、键盘聚焦和读屏 |
| R049 表单 | C_Form 和 C_FormSearch 通过 v-model 或 modelValue 接收模型。保留已有合法接法。 | 搜索重置、提交锁、失败后重试 |
| R050 表格 | C_Table 用 data 和 columns，MachTable 用 rowData 和 columnDefs。按已安装版本核实结构，保留原表格选型。 | 远程加载、空状态、筛选翻页和行选择 |
| R051 弹窗 | NModal 和 NDrawer 核对 v-model:show 或 show 配合 update:show。 | 取消、保存失败、再次打开时的状态 |
| R052 栅格 | 固定 NGrid 下核对直接子项跨度，只有子项声明断点时核对 item-responsive。 | 展开侧栏和缩窄窗口后的布局 |

通过 `bun run wl-ui scan --target <路径> --parser sfc --run-id <id>` 复扫，使用 `bun run wl-ui status --run-id <id>` 查证。组件规则复用 Vue 模板语法树，动态参数名、整对象透传和自定义组件需结合源码核实。所有提示均保留人工判断。全局样式改动还要运行 `bun run check:styles`。涉及路由根节点、缓存或滚动变化，复用 Kit 的路由页检查并实际切换菜单、页签。未运行的项目明确列为待验证。
