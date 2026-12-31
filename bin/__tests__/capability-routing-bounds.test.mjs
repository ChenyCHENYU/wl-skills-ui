import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { decideTask, taskCatalog } from "../task-integration.mjs";
import { protocol } from "../protocol-cli.mjs";

const packageRoot = path.resolve(import.meta.dirname, "../..");
const cases = [
  ["对齐 Element Plus 组件组的禁用态与圆角", "element/component-family"],
  ["整理详情页的分组信息和操作栏版式", "layouts/detail-page"],
  ["编辑共用的弹窗表单需要规范布局", "layouts/form-dialog"],
  ["重排搜索区、工具栏和表格分页的布局", "layouts/list-page"],
  ["左侧组织树右侧列表需要联动伸缩", "layouts/tree-list"],
  ["审计当前目录的视觉规范并输出报告", "ops/audit"],
  ["预览并处理已经确认可安全自动修复的样式问题", "ops/fix"],
  ["将 Skin 模式按模块迁移到 Native 原生模式", "ops/migrate"],
  ["检查当前页面的样式规范违规", "ops/scan"],
  ["把间距值改用 CSS 变量统一管理", "runtime/design-tokens"],
  ["迁移旧版 UI 运行时，确认升级兼容", "runtime/migration"],
  ["c-date-picker 的边框与其他控件不一致", "vendors/c-components"],
  ["jh-tree 和 jh-button 的视觉边界需要对齐", "vendors/jh-components"],
  ["业务自有 CustPicker 组件需要探测覆盖位置", "vendors/custom-wrappers"],
  ["识别这个陌生控件的实际 DOM 后给诊断", "vendors/unknown-wrapper"],
  ["BaseTable 列头和分页间距不一致，检查封装表格的样式边界", "vendors/base-table"],
];
for (const [task, id] of cases) test(`${task} selects ${id}`, () => {
  const result = decideTask({ task, targets: ["src/views/index.vue"] });
  assert.equal(result.status, "matched");
  assert.deepEqual(result.selectedSkills, [id]);
  assert.match(result.skillDetails[0].name, /[\u4e00-\u9fff]/);
});
for (const task of ["调整表格和弹窗", "修复表单弹窗布局，同时检查另一个弹窗边框", "审计视觉规范，并统一引用设计变量", "先检查BaseTable，再调整树形左右分栏"]) test(`${task} retains independent stages`, () => {
  const result = decideTask({ task, targets: ["src/views/index.vue"] });
  assert.equal(result.status, "ambiguous");
  assert.deepEqual(result.selectedSkills, []);
});
test("ordinary visual changes remain baseline; denied work is not authorized", () => {
  assert.equal(decideTask({ task: "把按钮文字改短一点", targets: ["src/views/index.vue"] }).status, "baseline");
  const denied = decideTask({ task: "不要调整表单弹窗布局，只解释规范", targets: ["src/views/index.vue"] });
  assert.equal(denied.action.checksAllowed, false);
  assert.deepEqual(denied.selectedSkills, []);
});
test("inventory reuses canonical Chinese metadata", () => {
  for (const skill of taskCatalog()) {
    const exposed = protocol.describe().inventory.skills.find((item) => item.id === skill.id);
    assert.equal(exposed.name, skill.name);
    assert.equal(exposed.description, skill.description);
    assert.match(skill.name, /[\u4e00-\u9fff]/);
    assert.match(skill.description, /[\u4e00-\u9fff]/);
  }
});
test("public CLI and protocol honor explicit IDs, action and project scope", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wl-ui-explicit-"));
  const metadata = (adopted = true, projectType = "pc") => {
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ private: true, dependencies: adopted ? { "@agile-team/wl-skills-ui": "*", vue: "^3.4.0" } : {} }));
    fs.writeFileSync(path.join(root, ".wl-skills-scope.json"), JSON.stringify({ schemaVersion: 1, projectType }));
  };
  const cli = (args) => {
    const result = spawnSync(process.execPath, [path.join(packageRoot, "bin/wl-ui.js"), ...args, "--json"], { cwd: root, encoding: "utf8", timeout: 30000 });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  };
  try {
    metadata();
    fs.mkdirSync(path.join(root, "node_modules/@agile-team"), { recursive: true });
    fs.symlinkSync(packageRoot, path.join(root, "node_modules/@agile-team/wl-skills-ui"), "dir");
    const task = "只列计划，不要扫描";
    const direct = cli(["route", task, "--project", root, "--skill", "ops/audit"]);
    const request = path.join(root, "request.json");
    fs.writeFileSync(request, JSON.stringify({ protocolVersion: 1, operation: "route", projectRoot: root, task, skill: "ops/audit" }));
    const envelope = cli(["protocol", "request", "--input-file", request]);
    for (const result of [direct, envelope.result]) {
      assert.deepEqual(result.selectedSkills, ["ops/audit"]);
      assert.equal(result.selectionEvidence, "explicit-skill-id");
      assert.equal(result.action.checksAllowed, false);
      assert.equal(result.action.businessWritesAuthorized, false);
    }
    assert.equal(cli(["route", task, "--project", root, "--skill", "unpublished"]).status, "gap");
    for (const [adopted, type] of [[false, "pc"], [true, "mobile"]]) {
      metadata(adopted, type);
      const result = cli(["route", "检查样式", "--project", root, "--skill", "ops/audit"]);
      assert.equal(result.status, "not-applicable");
      assert.deepEqual(result.selectedSkills, []);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("distinguishes symptoms, operations, and UI work on the same Vue file", () => {
  const route = task => decideTask({ task, targets: ["src/views/index.vue"] });
  const date = route("日期组件右边好多空白，帮我看看");
  assert.equal(date.action.checksAllowed, true);
  assert.ok(date.requiredRules.includes("R042"));
  for (const task of ["查看角色列表", "查询菜单", "这次只做后端，不动前端样式",
    "修改菜单顺序，不改页面结构", "修改角色权限", "给管理员分配菜单", "新增审批流程",
    "帮我查字典", "上次让我修复日期，这次只看菜单权限", "检查 Vue 页面逻辑，不要扫描 UI 样式"]) {
    assert.equal(route(task).status, "not-applicable");
    assert.equal(route(task).action.checksAllowed, false);
    assert.deepEqual(route(task).requiredChecks, []);
  }
  for (const task of ["检查角色列表的表格对齐", "检查菜单图标颜色", "修改菜单页面的布局", "检查菜单切回后滚动条异常"]) {
    assert.notEqual(route(task).status, "not-applicable", task);
  }
  assert.equal(route("检查“如何修改菜单”按钮显示异常").action.mode, "inspect");
  assert.equal(route("日期选择器右侧空白怎么修复").action.checksAllowed, false);
});

test("主题切换后的可读性问题指向设计变量，保留询问、排除项和独立阶段", () => {
  const route = task => decideTask({ task, targets: ["src/Page.vue"], profile: "native-element" });
  for (const task of [
    "切换暗色主题后按钮看不清", "文字在夜间模式下太浅", "图标看不见，切到深色模式才出现",
    "切换暗色主题后表格里的按钮看不清", "只解释深色模式下按钮对比度低的原因，不要扫描",
  ]) {
    const result = route(task);
    assert.deepEqual(result.selectedSkills, ["runtime/design-tokens"], task);
    for (const rule of ["R016", "R017", "R018"]) assert.ok(result.requiredRules.includes(rule), task);
  }
  for (const [task, mode, checks] of [
    ["切换暗色主题后按钮看不清", "inspect", true],
    ["切换暗色主题后按钮看不清，仅说明原因不要改代码", "explain", false],
    ["只解释深色模式下按钮对比度低的原因，不要扫描", "explain", false],
    ["修复切换暗色主题后按钮看不清的问题", "apply", true],
  ]) {
    const result = route(task);
    assert.deepEqual(result.selectedSkills, ["runtime/design-tokens"], task);
    assert.equal(result.action.mode, mode, task);
    assert.equal(result.action.checksAllowed, checks, task);
    assert.equal(result.action.businessWritesAuthorized, false, task);
  }
  assert.equal(route("切换暗色主题后按钮看不清，同时修复另一个表格分页样式").status, "ambiguous");
  for (const task of ["深色模式下视频看不清", "切换暗色主题后按钮点击没反应", "把按钮文字改短一点",
    "不要处理暗色主题下文字看不清的问题，只看表单"]) {
    const result = route(task);
    assert.equal(result.selectedSkills.includes("runtime/design-tokens"), false, task);
    assert.equal(result.requiredRules.includes("R016"), false, task);
  }
});

test("基座主题和旧主题锁指向令牌技能，不干预 Robot 的审计路径", () => {
  for (const task of ["平台接入原生主题装载器", "检查基座换肤后主题锁冲突", "新项目使用默认主题", "切换公司设计体系"]) {
    const targets = ["src/Page.vue"];
    const route = profile => decideTask({ task, targets, profile });
    assert.deepEqual(route("native-element").selectedSkills, ["runtime/design-tokens"], task);
    const inspect = decideTask({ task: "检查" + task, targets, profile: "native-element" });
    assert.ok(inspect.requiredChecks.includes("I001"), task);
    assert.ok(!route("robot-admin").requiredChecks.includes("I001"));
    assert.ok(!route("robot-admin").selectedSkills.includes("runtime/design-tokens"));
  }
});

test("普通颜色检查无需主题装载验收", () => {
  const result = decideTask({ task: "检查颜色硬编码", targets: ["src/Page.vue"], profile: "native-element" });
  assert.deepEqual(result.selectedSkills, ["runtime/design-tokens"]);
  assert.ok(!result.requiredChecks.includes("I001"));
});
