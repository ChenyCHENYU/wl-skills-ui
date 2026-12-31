---
name: el-form
description: |
  审查和修复 Vue/Element Plus 表单控件尺寸、日期弹层几何、标签预算，以及平台 BaseForm/BaseQuery 字段冒号注入。
applyTo: "**/*.{vue,ts,js,tsx,jsx,css,scss}"
---

# 表单控件与校验布局规范

服务明确拒绝保存后保留输入和重试时，在项目隔离浏览器用例中用 [checkSubmission](../../../docs/visual-regression.md#表单失败恢复与回填) 复验。采样业务主键和实际编辑字段，逐步核对校验拦截、提交锁、失败解锁和回填。 若确认丢失，用 [checkUncertainSubmission](../../../docs/visual-regression.md#确认丢失后只读回查) 检查提交锁、草稿保留与只读回查，即使读到相同数据也保留待确认提示。

## R045 — 平台字段冒号必须从配置层关闭

仅在项目采用 `legacy-jh-element`、`legacy-jh-ag` 或 `native-jh-ag` 时检查平台
`BaseFormItemDesc` / `BaseQueryItemDesc` 对象和 `BaseForm` / `BaseQuery` 的 `items`。
读取 `standards/ui/03-form.md` 的两条注入路径：CSS 只能屏蔽伪元素，不能删除组件拼进
label 文本的冒号。公共构造器在 Vue 或独立 `runtime.ts` 内均须明确输出 `showColon:false`。

```bash
# 同一 runId：读到规则 → 查实际源码 → 预演 → 按计划应用 → 复扫/状态
wl-ui scan --target src --only R045 --output summary --run-id <id>
wl-ui fix --target src --only R045 --dry-run --output json --run-id <id>
wl-ui fix --target src --only R045 --plan-hash <preview.planHash> --run-id <id>
wl-ui status --run-id <id>
```

AST 只自动处理可确定的平台字段：缺省/静态 `true` 改为 `false`，去除静态 label
末尾冒号；保留其他属性和行为。动态 `showColon`、未明展开及文本拼接只报人工复核，
不能覆盖它们来消除报告。未知自定义封装、未关联的平台字段和纯 Element 项目不套此约束。
扫描不写文件；MCP 的修复入口仍只预演；实际 fix 复用计划哈希、快照、回退和自动复扫。

对于工厂展开，先看扫描中的展开函数、具体行号及可能被覆盖的 `label` 或 `showColon`。
同文件工厂只返回可证明不覆盖这两个字段的新对象时，可继续检查或修复外层字段。

## R006 — el-input / el-select 必须 `size="small"` 【中危】

全局统一 `size="small"`，确保 32px 高度的密度体验。

```diff
- <el-input v-model="form.name" placeholder="请输入">
+ <el-input size="small" v-model="form.name" placeholder="请输入">

- <el-select v-model="form.type">
+ <el-select size="small" v-model="form.type">
```

> 可以通过全局配置 `ElConfigProvider` 统一设置，但建议显式声明，避免嵌套组件污染。

---

## R007 — el-date-picker 必须 `style="width:100%"` 【中危】

el-date-picker 默认宽度不会自动撑满 el-form-item，必须显式设置。

```diff
- <el-date-picker v-model="form.date" type="date" placeholder="请选择">
+ <el-date-picker style="width:100%" v-model="form.date" type="date" placeholder="请选择">
```

右侧空白、全屏面板或日期选择区裁切时，对实际命中的页面或全局样式执行 `wl-ui scan --target <路径> --only R042`，按 `standards/ui/03-form.md` 同时检查单日历与范围。项目独立启动和嵌入门户均需确认面板几何、语言和日期回填。

---

## R008 — 表单静态标签宽度预警 【低危】

`label-width="100px"` 等静态小宽度会触发人工检查；不要机械替换成固定 `150px`。

> 扫描覆盖 `el-form`、`BaseForm`、`BaseQuery` 的静态 `labelWidth` / `label-width`；150px 只是预警下限，不是所有表单的最终宽度。`jh-ui` 的 `.com-text` 可能强制单行省略，因此长标签（含单位、中英文混排）需按实际字体测量。
> 修复时先量最长标签，再同时检查列宽预算：每列至少容纳标签、间距和 160px 可输入区；不足时降低列数并设置响应式断点。只作用于受影响表单，不全局取消省略或强迫所有页面使用同一个宽度。tooltip 不能代替标签可见。该规则**仅提示人工确认**，不自动修改。
> 浏览器验收至少核对宽屏和窄屏：标签 `scrollWidth <= clientWidth`、输入区 ≥160px、相邻字段不重叠；若业务允许单列移动布局，可在更窄视口单独验收。

## R044 — 密集多列表单超宽固定标签 【人工复核】

静态 `label-width >= 240px`，或动态绑定中含同等宽度的字面量兜底值，且配置多列时，检查是否出现首列大留白、右侧贴边。无法静态判断的动态值不猜测。按实际最长标签缩窄**当前表单**标签宽度，并给卡片两侧同等内边距；不能把某个示例像素值批量写到所有页面。若长标签确实需要 240px 以上，保留并通过减列保障输入区。宽/窄屏几何验收同 R008，规则只提示不自动修复。

字母数字混合的炉号上下键属于复合文字输入，不能改成 `el-input-number`；外壳单独绘制唯一边框，按钮高度各半，统一使用 `--wk-form-control-height` 和 `--wk-form-number-controls-width`。自有根类包含 `stepper` 时 R040 会提醒登记结构契约。详见 `standards/ui/03-form.md`。

---

## 表单控件圆角一致性 【中危】

表单里的输入类控件必须按控件家族统一判断，不要只修 `el-input`：

- 输入：`el-input` / `el-textarea` / `el-input-number`
- 选择：`el-select` / `el-cascader` / `el-autocomplete`
- 日期：`el-date-picker` / `el-time-picker` / range editor
- 上传：`el-upload-dragger` / upload list item

修复时优先使用全局样式 token `--wk-form-control-radius`，不要在业务页面对某几个控件单独写 `border-radius: 0`、`4px`、`10px` 等局部值。若页面需要特殊圆角，应在页面容器上覆盖 token，而不是逐个控件硬编码。

---

## 表单字号与状态边框一致性 【中危】

- 紧凑业务表单的 label、输入值、选择值、picker、textarea、数字值和 placeholder
  统一使用 `--wk-form-font-size: 12px`；不要在某一种组件上单独保留 13px/14px。
- textarea focus 必须是清晰的品牌色实线与轻外环，不能只改 `border-color` 或依赖
  平台默认阴影。
- 数字输入框必须同时检查社区版“wrapper 子节点”和 jh-ui“wrapper 与
  input-number 同节点”两种 DOM，并确保只存在一层可见边框。
- 带 prepend/append 的 input-group 必须由组合根绘制唯一外轮廓；输入主体、附加段
  统一 26px，左右图标统一 14px。纯图标附加段使用 32px，文字/单位/按钮保持内容宽度。
  不允许业务页分别给 `.el-input__inner` 与 `.el-input-group__append` 写不同高度。
- 登录页和显式定制页继续使用自身样式，不套用上述高权重规则。

---

## 表单列数与输入宽度 【中危】

- 全宽业务表单默认 4 列，严禁使用 5～8 列把输入框压缩到无法阅读或填写。
- 单个控件可输入区不足 160px 时降为 3 列；长标签、带单位字段按同样标准判断。
- 字段较多时使用分区、Tab 或展开/收起，首屏建议展示 4～6 行。
- 不依赖步进操作的数字输入传入 `controls=false`，不得用 CSS 强行覆盖出第二层焦点边框。

---

## 完整标准表单示例

```html
<el-form :model="form" label-width="150px" label-position="right">
  <el-row :gutter="20">
    <el-col :span="12">
      <el-form-item label="姓名" prop="name">
        <el-input size="small" v-model="form.name" placeholder="请输入姓名" />
      </el-form-item>
    </el-col>
    <el-col :span="12">
      <el-form-item label="所属部门" prop="dept">
        <el-select size="small" v-model="form.dept" placeholder="请选择">
          <el-option
            v-for="o in deptOptions"
            :key="o.value"
            :label="o.label"
            :value="o.value"
          />
        </el-select>
      </el-form-item>
    </el-col>
    <el-col :span="12">
      <el-form-item label="开始日期" prop="startDate">
        <el-date-picker
          style="width:100%"
          size="small"
          v-model="form.startDate"
          type="date"
          placeholder="请选择日期"
        />
      </el-form-item>
    </el-col>
  </el-row>
</el-form>
```
