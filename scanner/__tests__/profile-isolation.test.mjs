import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { scanProject } from "../engine.mjs";
import { runFix } from "../fix.mjs";
import { addRules, getRules } from "../rules/index.mjs";
import { runTaskAction } from "../../bin/task-integration.mjs";
import { taskSummary } from "../../mcp/task-summary.mjs";
import { resolveProjectProfile } from "../../standards/profiles-loader.mjs";
import { extractUiContractFromFile, matchUiContracts, validateUiContract } from "../ui-contract.mjs";
import { checkIntegration } from "../integration.mjs";
import { generateReport } from "../report.mjs";

const repo = resolve(import.meta.dirname, "../..");
const page = "src/Page.vue";
const robotRules = ["R047", "R048", "R049", "R050", "R051", "R052"];

function fixture(t, profile) {
  const projectRoot = mkdtempSync(join(tmpdir(), "wl-ui-profile-"));
  t.after(() => rmSync(projectRoot, { recursive: true, force: true }));
  const put = (file, content) => writeFileSync(join(projectRoot, file), content);
  mkdirSync(join(projectRoot, "src"));
  mkdirSync(join(projectRoot, "node_modules/@agile-team"), { recursive: true });
  symlinkSync(repo, join(projectRoot, "node_modules/@agile-team/wl-skills-ui"), "dir");
  put("package.json", JSON.stringify({ dependencies: { "@agile-team/wl-skills-ui": "*", vue: "3" },
    ...(profile ? { wlSkills: { ui: { profile } } } : {}) }));
  const call = (args, input) => spawnSync(process.execPath, args, { input, cwd: projectRoot, encoding: "utf8",
    env: { ...process.env, WL_PROJECT_ROOT: projectRoot }, timeout: 15000 });
  const cli = (...args) => call([join(repo, "bin/wl-ui.js"), ...args]);
  const mcp = (name, args = {}) => {
    const reply = call([join(repo, "mcp/server.js")], JSON.stringify({ jsonrpc: "2.0", id: 1,
      method: "tools/call", params: { name, arguments: { project: ".", ...args } } }) + "\n");
    assert.equal(reply.status, 0, reply.stderr);
    const { result } = JSON.parse(reply.stdout);
    assert.ok(result?.structuredContent, reply.stdout.slice(0, 350));
    return result.structuredContent;
  };
  const scan = only => scanProject({ projectRoot, only, target: page });
  return { projectRoot, put, scan, cli, mcp };
}

const robotPage = `<template>
  <C_Table/><MachTable/><button>原生控件</button>
  <NButton>保存</NButton><NButton :render-icon="icon">删除</NButton>
  <n-button><template #icon><Icon/></template>编辑</n-button>
  <NButton v-bind="attrs">新增</NButton><NButton>{{ label }}</NButton>
  <div :style="{color:'#1890ff'}" />
</template>
<style lang="scss">@use './index.scss';</style>`;

test("Robot_Admin 只看本项目绑定或联合依赖，允许独立绑定 UI 和项目自主选择表格", t => {
  const f = fixture(t);
  const deps = { "naive-ui": "*", "@robot-admin/naive-ui-components": "*", "@agile-team/mach-table-vue": "*" };
  const profile = (dependencies, wlSkills) => {
    f.put("package.json", JSON.stringify({ dependencies, wlSkills }));
    return resolveProjectProfile(f).profile.id;
  };
  assert.equal(profile(deps), "robot-admin");
  assert.equal(profile({ ...deps, "element-plus": "*" }), "native-element");
  assert.equal(profile({ "@robot-admin/form-validate": "*", "@jhlc/common-core": "*" }), "legacy-jh-element");
  assert.equal(profile({ "@agile-team/mach-table-vue": "*" }), "native-element");
  assert.equal(profile({}, { kit: { profile: "robot-admin" } }), "robot-admin");
  assert.equal(profile(deps, { kit: { profile: "robot-admin" }, ui: { profile: "native-element" } }), "native-element");
  assert.equal(profile({}, { ui: { profile: "robot-admin" } }), "robot-admin");
  const checks = checkIntegration(f.projectRoot, resolveProjectProfile(f));
  assert.deepEqual(checks.map(x => x.id), ["I004"]);
  assert.equal(checks[0].status, "failed");
  assert.doesNotMatch(JSON.stringify(checks), /element.plus/i);
});

test("跨页提示复用当前项目规则，接口返回列表及普通翻页不触发页面往返", t => {
  for (const profile of ["robot-admin", "legacy-jh-ag"]) {
    const { projectRoot, put } = fixture(t, profile);
    put(page, "<template><main>列表</main></template>");
    const route = task => runTaskAction("route", { task, projectRoot, targets: [page] });
    const actual = route("检查表格详情返回列表后的筛选和页码");
    assert.equal(actual.ready, true);
    assert.deepEqual(actual.selectedSkills, [profile === "robot-admin" ? "projects/robot-admin" : "element/el-table"]);
    assert.match(actual.browserReview.message, /checkJourney/);
    assert.deepEqual(actual.browserReview.missingStateKeys, ["filter", "page"]);
    assert.equal(route("检查详情返回后的筛选框对齐与排序图标位置").browserReview.missingStateKeys, undefined);
    assert.deepEqual(route("检查跨页交互后保留草稿，忽略排序").browserReview.missingStateKeys, ["draft"]);
    assert.equal(route("检查跨页交互").browserReview.missingStateKeys, undefined);
    assert.equal(route("检查详情接口返回列表数据").browserReview, undefined);
    assert.match(route("检查表格翻页").browserReview.message, /checkInteraction/);
  }
});

test("Robot_Admin 复用页面样式、保留自定义内容，扫描、契约提取和修复预演不串项目", t => {
  const f = fixture(t, "robot-admin");
  const legacy = fixture(t, "legacy-jh-ag");
  f.put(page, robotPage);
  legacy.put(page, robotPage);
  f.put("src/index.scss", "/* color:#111; */ .a{color:#abc; fill:url(#aaa);background:var(--theme,#123);} .x{background:linear-gradient(#123,#fff);}");
  const scan = f.scan();
  assert.deepEqual(scan.ruleExecutions.map(item => item.id), robotRules);
  assert.deepEqual(scan.issues.map(it => [it.rule, it.file, it.line]), [
    ["R047", page, 6], ["R048", page, 3], ["R047", "src/index.scss", 1],
  ]);
  assert.doesNotMatch(JSON.stringify([scan.issues, scan.recommendations]), /Element Plus|--el-|el-button|legacy-skin|BaseTable/);
  const report = generateReport(scan.issues, scan.fileCount, "markdown", scan);
  assert.match(report, /需核对/);
  assert.match(report, /#1890ff/);
  assert.match(report, /#abc/);
  const options = { projectRoot: f.projectRoot, target: join(f.projectRoot, page), noSnapshot: true };
  const preview = runFix({ ...options, dryRun: true });
  assert.equal(preview.totalChanges, 0);
  runFix({ ...options, expectedPlanHash: preview.planHash });
  assert.equal(readFileSync(options.target, "utf8"), robotPage);
  const extract = ({ projectRoot }) => extractUiContractFromFile(join(projectRoot, page), { projectRoot, domain: "orders" });
  const robot = extract(f), company = extract(legacy);
  assert.equal(validateUiContract(robot).ok, true);
  assert.deepEqual(robot.components.map(it => it.implementation), ["C_Table", "MachTable"]);
  assert.deepEqual(robot.rules.observed, ["R047", "R048"]);
  assert.ok(!company.rules.observed.includes("R047") && company.rules.observed.includes("R026"));
  assert.deepEqual(matchUiContracts(robot, [robot, company]).map(it => it.id), [robot.id]);
  assert.deepEqual(matchUiContracts(company, [robot]), []);
});

test("Robot_Admin 接入和 CLI、MCP 均按同一预设选择技能、检查、结果和下一步", t => {
  const f = fixture(t, "robot-admin");
  f.put(page, robotPage);
  f.put("src/index.scss", ".a{color:#abc}");
  const init = f.cli("init", "--hosts", "gemini");
  assert.equal(init.status, 0, init.stderr);
  const gateway = readFileSync(join(f.projectRoot, ".agents/skills/wl-skills-ui/SKILL.md"), "utf8");
  assert.match(gateway, /bun add/);
  assert.doesNotMatch(gateway + init.stdout, /pnpm|npx|tokens\.css|styles\/presets/);
  assert.ok(existsSync(join(f.projectRoot, ".gemini/settings.json")));
  const prompts = f.cli("prompts", "--project", ".");
  assert.match(prompts.stdout, /Robot_Admin/);
  assert.deepEqual(f.mcp("wl_ui_detect_skin").recommendedScss, []);
  const expanded = f.cli("update", "--integration", "expanded", "--hosts", "codex,gemini");
  assert.equal(expanded.status, 0, expanded.stderr);
  for (const file of ["AGENTS.md", ".github/wl-skills-ui/TRIGGER_PROMPTS.md", ".github/wl-skills-ui/README.md"]) {
    const content = readFileSync(join(f.projectRoot, file), "utf8");
    assert.doesNotMatch(content, /BaseTable|AG Grid|Element Plus|npx |pnpm |legacy-skin/);
  }
  const skills = JSON.parse(f.cli("protocol", "describe", "--project", ".", "--json").stdout).inventory.skills;
  assert.deepEqual(skills.map(s => s.id), ["projects/robot-admin"]);
  const args = { task: "检查暗色主题下的表单按钮", targets: [page] };
  const route = runTaskAction("route", { projectRoot: f.projectRoot, ...args });
  assert.deepEqual(route.selectedSkills, ["projects/robot-admin"]);
  assert.equal(route.browserReview.status, "unverified");
  assert.match(taskSummary(route, ".", "route").browserReview.message, /静态检查/);
  assert.equal(runTaskAction("route", { projectRoot: f.projectRoot, task: "只做后端" }).browserReview, undefined);
  assert.deepEqual(route.requiredRules, robotRules);
  assert.equal(runTaskAction("route", { projectRoot: f.projectRoot, ...args, skill: "element/el-form" }).ready, false);
  assert.deepEqual(f.mcp("wl_ui_list_rules").rules.map(r => r.id), route.requiredRules);
  assert.equal(f.mcp("wl_ui_describe_rule", { id: "R026" }).ok, false);
  const scan = f.mcp("wl_ui_scan", { target: page, output: "summary" });
  const next = f.mcp("wl_ui_recommend_flow", { scanJson: JSON.stringify(scan) });
  assert.deepEqual(next.recommendedSkills, route.selectedSkills);
  assert.deepEqual(next.recommendedTools, ["wl_ui_scan"]);
  assert.doesNotMatch(JSON.stringify(next), /Element Plus|legacy-skin|--el-/);
  assert.equal(f.mcp("wl_ui_fix_dry_run", { target: page }).totalChanges, 0);
  const task = runTaskAction("task", { projectRoot: f.projectRoot, ...args });
  const check = f.cli("scan", "--target", page, "--run-id", task.runId, "--output", "summary");
  assert.equal(check.status, 0, check.stderr);
  const status = runTaskAction("status", { projectRoot: f.projectRoot, runId: task.runId });
  assert.equal(status.runId, task.runId);
  assert.equal(status.tools.length, 1);
  assert.equal(status.tools[0].checks.find(c => c.id === "R047").status, "unverified");
  assert.equal(status.tools[0].checks.find(c => c.id === "R048").status, "unverified");
});

test("仅缺操作图标也应提示复核，补齐后再按本次任务核验", t => {
  const f = fixture(t, "robot-admin");
  for (const [attrs, expected] of [["", "unverified"], [' :render-icon="icon"', "passed"]]) {
    f.put(page, `<template><NButton${attrs}>保存</NButton></template>`);
    const task = runTaskAction("task", { projectRoot: f.projectRoot, task: "检查操作按钮", targets: [page] });
    const scan = f.mcp("wl_ui_scan", { target: page, output: "summary", runId: task.runId });
    assert.equal(scan.validationStatus, attrs ? "passed" : "partial");
    const status = runTaskAction("status", { projectRoot: f.projectRoot, runId: task.runId });
    assert.equal(status.tools[0].checks.find(c => c.id === "R048").status, expected);
  }
});

test("Robot_Admin 的真实组件绑定可定位至原行，原型、任务、MCP 和复扫一致", t => {
  const f = fixture(t, "robot-admin");
  const bad = `<!-- header -->
<template>
  <NModal v-model="visible">
    <NButton><template #icon><C_Icon /></template></NButton>
    <C_Form :model="draft" :options="options" />
    <C_Table :column-defs="defs" :data="data" />
    <MachTable :data="data" :columnDefs="defs" />
    <NGrid :cols="2"><NGi :span="3"/></NGrid>
    <n-grid cols="2"><n-gi span="1 m:2"/></n-grid>
    <n-drawer v-model:visible="open"/>
    <C_FormSearch v-model:value="query"/>
  </NModal>
</template>`;
  f.put(page, bad);
  const found = f.scan();
  assert.deepEqual(found.issues.map(i => i.rule + "@" + i.line).sort(), [
    "R048@4", "R049@11", "R049@5", "R050@6", "R050@7", "R051@10", "R051@3", "R052@8", "R052@9",
  ]);
  assert.ok(found.issues.every(i => i.severity === "review" && i.vendor !== "element"));
  const contract = extractUiContractFromFile(join(f.projectRoot, page), { domain: "edit", projectRoot: f.projectRoot });
  assert.deepEqual(contract.rules.observed, robotRules.slice(1));
  assert.deepEqual(contract.layout.regions, ["dialog", "drawer", "form", "layout", "query", "table"]);
  const task = runTaskAction("task", { projectRoot: f.projectRoot, task: "检查抽屉和弹窗响应式", targets: [page] });
  assert.deepEqual(task.selectedSkills, ["projects/robot-admin"]);
  const run = () => f.mcp("wl_ui_scan", { target: page, runId: task.runId, output: "summary" });
  const first = run();
  assert.equal(first.summary.total, 9);
  assert.equal(first.validationStatus, "partial");
  const company = fixture(t, "legacy-jh-ag");
  company.put(page, bad);
  assert.ok(!company.scan().issues.some(i => robotRules.includes(i.rule)));
  f.put(page, `<template>
    <NModal v-model:show="visible">
      <NButton aria-label="关闭"><template #icon><C_Icon /></template></NButton>
      <C_Form :model-value="draft" @update:model-value="replace" />
      <C_Table :columns="defs" :data="data" />
      <MachTable :row-data="data" :column-defs="defs" />
      <NGrid :cols="2"><NGi :span="2"/></NGrid>
      <n-grid cols="2" item-responsive><n-gi span="1 m:2"/></n-grid>
      <n-drawer :show="open" @update:show="toggle"/>
      <C_FormSearch v-model="query"/>
    </NModal>
  </template>`);
  const second = run();
  assert.equal(second.summary.total, 0);
  assert.equal(second.validationStatus, "passed");
});

test("Robot_Admin 排除自定义同名组件、动态配置、旧式兼容和展示代码", t => {
  const f = fixture(t, "robot-admin");
  f.put(page, `<template>
    <div v-pre><C_Form :model="test"/><NButton>保存</NButton></div>
    <!-- <NModal v-model="visible"/> -->
    <C_Table :row-data="rows" />
    <mach-table :columns="columns" />
    <C_FormSearch :form-params="query" />
    <C_Form :model="test" v-bind="attrs"/>
    <NButton :[key]="value">保存</NButton>
    <NButton :render-icon="icon" :aria-label="label"/>
    <NButton>{{ label }}</NButton>
    <NDrawer :visible="open" :show="visible"/>
    <NGrid :cols="gridColumns"><NGi span="8"/></NGrid>
    <NGrid cols="2 m:4"><NGi span="1 m:3"/></NGrid>
    <NGrid cols="4" x-gap="8 m:12"><NGi span="1 m:2"/></NGrid>
    <NGrid cols="2"><NGi :span="size"/></NGrid>
  </template>
  <script setup lang="ts">
  import C_Table from "./OwnTable.vue"
  const MachTable = ownFactory()
  const text = '<NModal v-model="visible" />'
  </script>`);
  assert.deepEqual(f.scan().issues, []);
  const fast = scanProject({ projectRoot: f.projectRoot, target: page, parser: "fast" });
  assert.ok(fast.ruleExecutions.filter(i => i.id !== "R047").every(i => i.calls === 0 && i.skippedTemplates === 1));
  for (const script of ['<script src="./custom.js"/>', '<script setup>const C_Table = </script>']) {
    f.put(page, '<template><C_Table :row-data="rows"/></template>' + script);
    const result = f.scan();
    assert.deepEqual(result.issues.filter(i => i.rule === "R050"), []);
    assert.equal(result.ruleExecutions.find(i => i.id === "R050").skippedTemplates, 1);
  }
});

test("Robot 显式导入按实际组件匹配，支持同步和异步别名，跳过同名替代", t => {
  const f = fixture(t, "robot-admin");
  f.put(page, `<script setup lang="ts">
  import { AsyncMachTable as LedgerList } from "@agile-team/mach-table-vue/async";
  import { MachTable as OrderGrid } from "@agile-team/mach-table-vue";
  import { C_Table as StockTable, C_Button as C_Table } from "@robot-admin/naive-ui-components";
  import { NCard as NButton } from "naive-ui";
  import MachTable from "./MyTable.vue";
</script>
<template>
  <ledger-list :data="rows" />
  <OrderGrid :columns="columns" />
  <StockTable :row-data="rows" />
  <C_Table :column-defs="columns" />
  <NButton>保存</NButton>
  <MachTable :data="rows" />
</template>`);
  assert.deepEqual(f.scan().issues.map(x => [x.rule, x.line]).sort((a, b) => a[1] - b[1]),
    [["R050", 9], ["R050", 10], ["R050", 11]]);
});

test("同一份模板只在 JH 预设报告真实操作列，排除示例、列头和旁边的列", t => {
  const button = '<el-button @click="handleEdit(row)">编辑</el-button>';
  const col = '<el-table-column label="操作">';
  const body = [
    '<template><section>', '<!-- ' + col + button + '</el-table-column> -->', button,
    '<el-table-column label="备注">' + button + '</el-table-column>',
    col, '<template #header>' + button + '</template>',
    '<template #default>' + button + '</template></el-table-column>',
    '<el-dialog><ElTableColumn prop="ops"><ElButton link>查看</ElButton></ElTableColumn></el-dialog>',
    '<el-button link>查看</el-button>', '</section></template>',
  ].join("\n");
  for (const profile of ["native-element", "legacy-jh-element", "legacy-jh-ag"]) {
    const f = fixture(t, profile);
    f.put(page, body);
    assert.deepEqual(f.scan("R004,R015").issues.map(i => [i.rule, i.line]),
      profile === "native-element" ? [] : [["R004", 7], ["R015", 8]]);
    const config = { projectRoot: f.projectRoot, targets: [page] };
    assert.equal(runTaskAction("route", { ...config, task: "查询角色" }).status, "not-applicable");
    const route = runTaskAction("route", { ...config, task: "AG Grid 适配", skill: "vendors/ag-grid" });
    assert.equal(route.status, profile === "legacy-jh-ag" ? "matched" : "gap");
  }
});

test("绑定来源、冲突与错配在运行前可见，只有联邦插件不推断 JH", t => {
  const f = fixture(t);
  f.put("package.json", JSON.stringify({ dependencies: { "@originjs/vite-plugin-federation": "*" } }));
  assert.equal(resolveProjectProfile(f).profile.id, "native-element");
  mkdirSync(join(f.projectRoot, ".wl-skills"));
  f.put(".wl-skills/config.json", '{"ui":{"profile":"legacy-jh-element"}}');
  assert.equal(resolveProjectProfile(f).profile.id, "legacy-jh-element");
  assert.throws(() => resolveProjectProfile({ ...f, profile: "native-element" }), /不一致/);
  f.put(".wl-ui-profile.json", '{"profile":"legacy-jh-ag"}');
  assert.throws(() => resolveProjectProfile(f), /冲突/);
  f.put(".wl-skills/config.json", '{"ui":{"profile":"legacy-jh-element","disable":["R001"]}}');
  assert.throws(() => resolveProjectProfile(f), /disable/);
  f.put(".wl-skills/config.json", "{");
  assert.throws(() => resolveProjectProfile(f), /JSON/);
});

test("仅同工程、同预设可执行插件，选择器和释放函数保留隔离", t => {
  const a = fixture(t, "legacy-jh-ag");
  const b = fixture(t, "legacy-jh-ag");
  a.put(page, "<template><div/></template>");
  b.put(page, "<template><div/></template>");
  const extra = { id: "X001", check: () => [] };
  const dispose = addRules([extra], { projectRoot: a.projectRoot, profile: "legacy-jh-ag" });
  t.after(dispose);
  assert.throws(() => addRules([extra], a), /重复/);
  assert.throws(() => addRules([{ ...extra, id: "R004" }], a), /重复/);
  assert.equal(a.scan("X001").ruleExecutions[0].calls, 1);
  assert.throws(() => b.scan("X001"), /X001/);
  assert.equal(getRules({ projectRoot: a.projectRoot, profile: "native-element" }).some(r => r.id === "X001"), false);
  dispose();
  assert.throws(() => a.scan("X001"), /X001/);
});

test("原生工程扫描与实际修复限于真实标签，脚本字符串、注释、BaseToolbar 原样保留", t => {
  const f = fixture(t, "native-element");
  const body = '<template><section><!-- <el-button/> --><BaseToolbar/><el-button/></section></template><script>const doc="<el-button/>"</script>';
  f.put(page, body);
  assert.equal(f.scan("R041").issues.length, 1);
  const opts = { projectRoot: f.projectRoot, target: join(f.projectRoot, page), only: new Set(["R041"]) };
  const preview = runFix({ ...opts, dryRun: true });
  runFix({ ...opts, expectedPlanHash: preview.planHash });
  assert.equal(readFileSync(opts.target, "utf8"), body.replace("Toolbar/><el-button", 'Toolbar/><el-button size="small"'));
  assert.equal(f.scan("R041").issues.length, 0);
});

test("CLI 与 MCP 公开的有效目录一致，检查任务不能直接写入或扩大范围", t => {
  const f = fixture(t, "native-element");
  const file = '<template><el-input/></template>';
  f.put(page, file);
  const list = JSON.parse(f.cli("rules", "list", "--project", ".").stdout);
  assert.equal(list.some(r => r.id === "R004"), false);
  assert.deepEqual(f.mcp("wl_ui_list_rules").rules.map(r => r.id), list.map(r => r.id));
  assert.equal(f.mcp("wl_ui_describe_rule", { id: "R004" }).ok, false);
  assert.deepEqual(f.mcp("wl_ui_describe_rule", { id: "R008" }).appliesTo, ["el-form"]);
  const skills = JSON.parse(f.cli("protocol", "describe", "--project", ".", "--json").stdout).inventory.skills;
  assert.equal(skills.some(s => s.id.startsWith("vendors/")), false);
  for (const task of ["只检查表单", "修复表单，不要改代码", "只预览表单修复", "修复表单"]) {
    const plan = runTaskAction("task", { projectRoot: f.projectRoot, task, targets: [page] });
    const target = task === "修复表单" ? "src" : page;
    const result = f.cli("fix", "--run-id", plan.runId, "--target", target);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /不允许直接修改|超出当前任务/);
    assert.equal(readFileSync(join(f.projectRoot, page), "utf8"), file);
  }
});

test("长任务的首个失败在精简回执中仍可直接定位", () => {
  const taskSteps = Array.from({ length: 12 }, (_, index) =>
    ({ stepId: String(index), validationStatus: index === 0 ? "failed" : "passed", scopeGaps: [] }));
  const tools = taskSteps.map(s => ({ ...s, tool: "scan", checks: [{ id: "R004", status: s.validationStatus }] }));
  const result = taskSummary({ tools, taskSteps, notice: {} }, ".");
  assert.equal(result.taskSteps[0].stepId, "0");
  assert.ok(result.tools.some(tool => tool.stepId === "0"));
  assert.equal(result.problems[0].stepId, "0");
});

test("明暗主题故障的路由规则指向实际颜色用法，正常设计变量不误报", t => {
  for (const profile of ["native-element", "legacy-jh-ag"]) {
    const f = fixture(t, profile);
    const source = '<template><el-button style="color:#409eff">提交</el-button></template>\n' +
      '<script>const chart = {color: "#4368ff"}</script>\n<style>.submit { background: #2254f4 }</style>';
    f.put(page, source);
    const result = runTaskAction("route", { projectRoot: f.projectRoot, task: "切换暗色主题后按钮看不清", targets: [page] });
    assert.deepEqual(result.selectedSkills, ["runtime/design-tokens"]);
    const colors = result.requiredRules.filter(id => ["R016", "R017", "R018"].includes(id)).join(",");
    assert.deepEqual(f.scan(colors).issues.map(it => [it.rule, it.line]).sort(),
      [["R016", 3], ["R017", 1], ["R018", 2]]);
    f.put(page, source.replace("#409eff", "var(--el-text-color-primary)")
      .replace('"#4368ff"', "CHART_COLORS.primary").replace("#2254f4", "var(--el-color-primary)"));
    assert.deepEqual(f.scan(colors).issues, []);
  }
});

test("README 的宿主示例可直接使用，预设保留在统一配置并阻止冲突更新", t => {
  const f = fixture(t);
  const readme = readFileSync(join(repo, "README.md"), "utf8");
  const example = JSON.parse(readme.match(/```json\s*([\s\S]*?"wlSkills"[\s\S]*?)\s*```/)[1]);
  f.put("package.json", JSON.stringify({ ...example, dependencies: { "@agile-team/wl-skills-ui": "*", vue: "3" } }));
  const init = f.cli("init", "--skills-only");
  assert.equal(init.status, 0, init.stderr);
  const current = JSON.parse(f.cli("profiles", "--project", ".").stdout);
  assert.equal(current.source, "wlSkills");
  assert.equal(current.profile.id, "native-element");
  assert.equal(existsSync(join(f.projectRoot, ".wl-ui-profile.json")), false);
  const before = readFileSync(join(f.projectRoot, "package.json"), "utf8");
  const conflict = f.cli("update", "--profile", "legacy-jh-ag", "--skills-only");
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /wlSkills.ui.profile/);
  assert.equal(readFileSync(join(f.projectRoot, "package.json"), "utf8"), before);
});

test("显式表单提交恢复要求完整浏览器证据，单次按钮、只做静态或列表翻页不强制该场景", t => {
  for (const profile of ["robot-admin", "legacy-jh-ag"]) {
    const f = fixture(t, profile);
    f.put(page, "<template><main>编辑</main></template>");
    const route = task => runTaskAction("route", { task, projectRoot: f.projectRoot, targets: [page] });
    const request = "检查编辑表单提交失败后草稿保留、重试和回填";
    const plan = route(request);
    assert.equal(plan.ready, true);
    assert.ok(plan.requiredChecks.includes("browser-submission"));
    assert.match(plan.browserReview.message, /checkSubmission/);
    assert.match(route("检查复杂表单编辑与提交、跨模块业务数据一致性、异常恢复和自动修复后的二次验证").browserReview.message, /checkSubmission/);
    assert.match(route("检查表单无效输入拦截提交、服务异常恢复和重试").browserReview.message, /checkSubmission/);
    assert.match(route("检查编辑表单提交失败后重试，详情返回后页码保留").browserReview.message, /checkJourney.*checkSubmission/);
    for (const ordinary of ["检查表单提交锁", "检查翻页重试", "检查提交失败样式",
      "检查提交失败后重试按钮的颜色", "检查表单提交失败后重试按钮样式", "检查表单，忽略保存失败重试", "只做静态检查，" + request]) {
      assert.equal(route(ordinary).requiredChecks.includes("browser-submission"), false, ordinary);
    }
  }
});

test("MCP 预演和 CLI 修复的复检单独取证，未覆盖规则需补验，后续修改与复扫能更新状态", t => {
  for (const args of [["--only", "R006"], ["--skip", "R043"]]) {
    const f = fixture(t, "native-element");
    const original = "<template><el-input/><el-button>取消</el-button></template>";
    f.put(page, original);
    const { runId } = runTaskAction("task", { projectRoot: f.projectRoot, task: "修复页面样式", targets: [page] });
    const cli = (cmd, ...options) => {
      const result = f.cli(cmd, "--run-id", runId, ...options);
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    };
    const before = f.mcp("wl_ui_fix_dry_run", { runId, target: page, [args[0].slice(2)]: args[1] });
    const applied = cli("fix", "--target", page, "--plan-hash", before.planHash, "--output", "json", ...args);
    assert.ok(applied.totalChanges);
    assert.equal(applied.verification.phase, "after-fix");
    assert.equal(applied.validationStatus, "passed");
    assert.equal(applied.taskValidationStatus, "partial");
    assert.ok(applied.pendingChecks.includes("R043"));
    const current = cli("status", "--json");
    const repair = current.tools.find(tool => tool.tool === "fix");
    assert.ok(repair.inputBefore.files.length);
    assert.equal(repair.checkedFiles.length, 0);
    const check = current.tools.find(tool => tool.tool === "scan");
    assert.equal(check.changedDuringCheck, false);
    assert.equal(check.summary.afterFix.planHash, applied.planHash);
    assert.equal(check.checks.some(rule => rule.id === "R043"), false);
    assert.equal(current.records.filter(item => item.kind === "tool-finished").length, 3);
    f.mcp("wl_ui_scan", { runId, target: page });
    assert.equal(cli("status", "--json").validationStatus, "passed");
    f.put(page, "<template><main>手动修改</main></template>");
    assert.equal(f.mcp("wl_ui_status", { runId }).validationStatus, "stale");
    cli("scan", "--target", page, "--output", "json");
    assert.equal(f.mcp("wl_ui_status", { runId }).validationStatus, "passed");
  }
});

test("已发现的日历错误在限制修复范围后仍保留，人工修正再复扫才关闭", t => {
  const f = fixture(t, "native-element");
  const form = '<template><el-input/><el-date-picker size="small" style="width:100%" /></template>';
  f.put(page, form + "<style>.el-date-picker { width:100%; }</style>");
  const { runId } = runTaskAction("task", { projectRoot: f.projectRoot, task: "修复日历右侧大块空白", targets: [page] });
  const scan = () => f.mcp("wl_ui_scan", { runId, target: page });
  assert.equal(scan().validationStatus, "failed");
  for (const args of [["--only", "R006"], ["--skip", "R042"]]) {
    const repair = f.cli("fix", "--run-id", runId, "--target", page, "--output", "json", ...args);
    assert.equal(repair.status, 0, repair.stderr);
    assert.equal(JSON.parse(repair.stdout).taskValidationStatus, "stale");
    const actual = f.mcp("wl_ui_status", { runId });
    assert.ok(actual.problems.some(entry => entry.id === "R042" && entry.status === "failed"));
  }
  assert.equal(scan().validationStatus, "failed");
  f.put(page, form.replace("el-input", 'el-input size="small"'));
  scan();
  assert.equal(f.mcp("wl_ui_status", { runId }).validationStatus, "passed");
});

test("提交确认丢失按只读回查验证，避免把超时当作拒绝或把按钮颜色当作完整提交", t => {
  for (const profile of ["legacy-jh-ag", "robot-admin"]) {
    const f = fixture(t, profile);
    f.put(page, "<template><main>编辑</main></template>");
    const route = task => runTaskAction("route", { task, projectRoot: f.projectRoot, targets: [page] });
    for (const task of ["检查表单保存确认丢失后只读回查", "检查表单提交异常断网后重试", "检查表单确认丢失后仅回读",
      "检查表单保存超时后重试与异常恢复", "检查表单保存响应中断后草稿保留"]) {
      const decision = route(task);
      assert.deepEqual(decision.requiredChecks, ["scan", "browser-uncertain-submission"], task);
      assert.match(decision.browserReview.message, /checkUncertainSubmission/);
      assert.doesNotMatch(decision.browserReview.message, /checkSubmission|手动重试/);
    }
    const both = route("检查表单保存失败重试，确认丢失只回读");
    assert.deepEqual(both.requiredChecks, ["scan", "browser-submission", "browser-uncertain-submission"]);
    assert.match(both.browserReview.message, /checkSubmission.+checkUncertainSubmission/);
    for (const uiOnly of ["检查表单保存确认丢失后重新读取按钮的样式", "只做静态检查表单保存超时后回查", "检查翻页超时重试"]) {
      assert.deepEqual(route(uiOnly).requiredChecks, ["scan"], uiOnly);
    }
  }
});

test("浏览器任务绑定稳定的采样源码，重建或清理 es 不会使检查输入消失", async t => {
  const f = fixture(t, "native-element");
  f.put(page, "<template><main>展示</main></template>");
  const task = runTaskAction("task", { task: "检查滚动布局", projectRoot: f.projectRoot, targets: [page] });
  const files = task.ruleSnapshot.files.map(item => item.path);
  assert.ok(files.some(file => file.endsWith("/bin/browser-layout.mjs")));
  assert.ok(!files.some(file => file.endsWith("/es/browser.js")));
  const tools = await import("@agile-team/wl-skills-ui/browser");
  assert.equal(typeof tools.measureLayout, "function");
  assert.equal(typeof tools.checkUncertainSubmission, "function");
});

test("浏览器 sources 仅作源码新鲜度依据，阻止越界、敏感文件、符号链接及子项目", async t => {
  const f = fixture(t, "robot-admin");
  f.put(page, "<template><main>编辑</main></template>");
  const model = "src/model.ts";
  const code = "export const x = '不应公开的源码样本'";
  f.put(model, code);
  f.put("src/secrets.ts", code);
  f.put("src/.env.ts", code);
  f.put("src/private-key.js", code);
  for (const dir of ["src/sub", "src/styles.css"]) mkdirSync(join(f.projectRoot, dir));
  f.put("src/sub/package.json", "{}");
  f.put("src/sub/view.vue", code);
  symlinkSync(join(f.projectRoot, model), join(f.projectRoot, "src/link.ts"));
  symlinkSync(join(f.projectRoot, "src"), join(f.projectRoot, "linked"), "dir");
  const { runId } = runTaskAction("task", { projectRoot: f.projectRoot, task: "检查按钮状态", targets: [page] });
  const { checkInteraction } = await import("@agile-team/wl-skills-ui/browser");
  let visible = false;
  const button = { isVisible: async () => visible };
  const run = (sources, exercise = async () => { visible = true; }) =>
    checkInteraction(button, exercise, { runId, projectRoot: f.projectRoot, scenario: "按钮显示", sources, to: "visible" });
  for (const path of ["../model.ts", "/tmp/out.ts", "C:\\src\\model.ts", "src/../src/model.ts", "src/.env.ts", "src/secrets.ts",
    "src/private-key.js", "src/styles.css", "src/link.ts", "linked/model.ts", "src/sub/view.vue", "node_modules/example/index.ts", "src/missing.ts"]) {
    await assert.rejects(run([path]), /sources/);
  }
  await assert.rejects(run(Array(51).fill(model)), /sources/);
  assert.equal(visible, false);
  const status = () => f.mcp("wl_ui_status", { runId, detail: "full" });
  await run([model, "./" + model]);
  const initial = status();
  assert.equal(initial.browserReview.status, "passed");
  assert.deepEqual(initial.tools[0].summary.sourceEvidence.files, [model]);
  assert.deepEqual(initial.tools[0].checkedFiles, []);
  assert.deepEqual(initial.tools[0].targets, [page]);
  assert.doesNotMatch(JSON.stringify(initial), /不应公开的源码样本/);
  f.put(model, code + ";");
  assert.equal(status().browserReview.status, "stale");
  visible = false;
  await assert.rejects(run([model], async () => { visible = true; f.put(model, code); }), /关联源码发生变化/);
  assert.equal(status().browserReview.status, "stale");
  visible = false;
  await run([model]);
  assert.equal(status().browserReview.status, "passed");
  rmSync(join(f.projectRoot, model));
  assert.equal(status().browserReview.status, "stale");
  symlinkSync(join(f.projectRoot, "src/secrets.ts"), join(f.projectRoot, model));
  assert.equal(status().browserReview.status, "stale");
});
