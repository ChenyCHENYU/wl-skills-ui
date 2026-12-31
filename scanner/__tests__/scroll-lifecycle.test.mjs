import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { scrollLifecycleRule } from "../rules/scrollLifecycle.mjs";
import { scanProject } from "../engine.mjs";
import { traceChangedStyles } from "../style-dependencies.mjs";
import { getRuleById } from "../rules/index.mjs";
import { runFix } from "../fix.mjs";
import { decideTask, scanFacts } from "../../bin/task-integration.mjs";

const pane = '<el-tab-pane><BaseTable render-type="agGrid" /></el-tab-pane>';
const tabs = `<el-tabs>${pane}${pane}</el-tabs>`;
const layout = `<jh-drag-row>${tabs}</jh-drag-row>`;
const inspect = source => scrollLifecycleRule.check(source, "src/order/index.vue", 0);

test("R046 reports one review per real split/tab group and points to the actual split line", () => {
  const issues = inspect(`\n<div>\n${layout}\n</div>`);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].line, 3);
  assert.equal(issues[0].severity, "review");
  assert.equal(issues[0].fixable, false);
  assert.match(issues[0].suggestion, /08-scroll-height-lifecycle\.md/);
  assert.equal(inspect(layout.replaceAll("jh-drag-row", "JhDragRow").replaceAll("el-tabs", "ElTabs").replaceAll("el-tab-pane", "ElTabPane")).length, 1);
  assert.equal(inspect(layout.replaceAll('<BaseTable render-type="agGrid" />', "<ag-grid-vue />")).length, 1);
  for (const attr of [':render-type="\'agGrid\'"', 'v-bind:renderType="\'agGrid\'"']) {
    assert.equal(inspect(layout.replaceAll('render-type="agGrid"', attr)).length, 1);
  }
});

test("R046 ignores comments, attribute strings, sibling layouts, single tabs and non AG tables", () => {
  for (const source of [
    `<!--${layout}-->`, `<div title='${layout}'></div>`,
    `<jh-drag-row/><div>${tabs}</div>`,
    `<jh-drag-row><el-tabs>${pane}</el-tabs><el-tabs>${pane}</el-tabs></jh-drag-row>`,
    `<jh-drag-row><el-tabs>${pane}</el-tabs></jh-drag-row>`,
    layout.replaceAll('render-type="agGrid"', 'render-type="elTable"'),
    layout.replaceAll('render-type="agGrid"', ':render-type="agGrid"'),
    layout.replaceAll('render-type="agGrid"', 'title=\'看起来像 render-type="agGrid"\''),
    `<jh-drag-row>${tabs.replaceAll("<BaseTable", '<BaseTable :show="a > b"')}</jh-drag-row>`.replaceAll('render-type="agGrid"', ""),
  ]) assert.equal(inspect(source).length, 0, source);
});

test("height pollution intent selects the canonical skill and its R046 rule", () => {
  for (const task of ["排查前端菜单返回后的高度污染", "排查菜单切换后炉坯上料页面表格高度污染和滚动条"]) {
    const decision = decideTask({ task, target: "src/order/index.vue" });
    assert.deepEqual(decision.selectedSkills, ["runtime/style-align"], JSON.stringify(decision));
    assert.ok(decision.requiredRules.includes("R046"));
  }
  const separate = decideTask({ task: "排查表格高度污染，同时检查另一个表格的操作列对齐" });
  assert.equal(separate.status, "ambiguous");
  assert.ok(separate.independentSkills.includes("element/el-table"));
});

test("native table first-open reports a review until the actual percentage height chain is bounded", t => {
  const root = mkdtempSync(join(tmpdir(), "wl-native-height-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const table = '<div><ElTable height="100%" /></div>';
  const twoTables = table + '<div><el-table :height="\'100%\'" /></div>';
  const broken = `<template><section class="workspace">${twoTables}${table}</section></template>`;
  const stylesheet = 'section { display: flex; } .workspace { height: 100%; min-height: 100vh; }';
  const file = join(root, "page.vue");
  writeFileSync(file, broken + '<script setup>\nimport "./workspace.scss";\n</script>');
  writeFileSync(join(root, "workspace.scss"), stylesheet);
  const scan = (parser) => scanProject({ projectRoot: root, profile: "native-element", target: "page.vue", only: "R046", parser });
  for (const parser of ["fast", "sfc"]) {
    const report = scan(parser);
    assert.equal(report.issues.length, 1);
    assert.equal(report.issues[0].vendor, "element");
    assert.match(report.issues[0].description, /百分比高度/);
    assert.equal(scanFacts(report).validationStatus, "unverified");
  }
  writeFileSync(join(root, "workspace.scss"), ".workspace { height: calc(100vh - 80px); }");
  assert.equal(scan("fast").issues.length, 0);
  assert.equal(scan("sfc").issues.length, 0);
  writeFileSync(file, broken + '<style src="./workspace.scss"></style>');
  assert.equal(scan("fast").issues.length, 0);
  assert.equal(scan("sfc").issues.length, 0);
  writeFileSync(join(root, "workspace.scss"), "@media (min-height: 1000px) { .workspace { height: 80vh; } }");
  assert.equal(scan("fast").issues.length, 1);
  for (const source of [
    `<section style="height: 400px">${twoTables}</section>`,
    `<section>${table}</section>`,
    `<section><el-table title='height="100%"'/>${table}</section>`,
    `<section>\n<el-tabs><el-tab-pane>${table}</el-tab-pane><el-tab-pane>${table}</el-tab-pane></el-tabs></section>`,
  ]) assert.equal(inspect(source).length, 0, source);
});

test("first-open browser failure routes to R046 without taking backend OOM", () => {
  const task = "炉坯上料首进菜单白屏然后浏览器 OOM";
  const decision = decideTask({ task, target: "src/furnace/index.vue" });
  assert.deepEqual(decision.selectedSkills, ["runtime/style-align"]);
  assert.ok(decision.requiredRules.includes("R046"));
  assert.equal(decideTask({ task: "后台服务任务 OOM，检查 JVM 堆内存", target: "src/Job.java" }).requiredRules.includes("R046"), false);
});

test("CLI and MCP add direct Vue owners for SCSS-only edits and expose unresolved layout scope", t => {
  const root = mkdtempSync(join(tmpdir(), "wl-layout-incremental-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, content) => writeFileSync(join(root, path), content);
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  mkdirSync(join(root, "src"));
  put("package.json", '{"private":true}');
  const table = '<el-table height="100%" />';
  put("src/owner.vue", `<template><main class="page">${table}${table}</main></template>
<script setup lang="ts">
import
  './owner.scss';
</script>`);
  put("src/other.vue", `<template><main>${table}${table}</main></template>
<script setup>
const fake = \`import './owner.scss'\`;
// import './owner.scss';
</script>
<!-- <style src="./owner.scss"></style> -->`);
  put("src/scoped.vue", `<template><main class="page">${table}${table}</main></template><style scoped src="./scoped.css"></style>`);
  put("src/owner.scss", ".page { height: 70vh; }");
  put("src/scoped.css", ".page { height: 70vh; }");
  git("init", "--quiet");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--quiet", "-m", "Fixture baseline");
  put("src/owner.scss", ".page { height: 100%; }");
  rmSync(join(root, "src/scoped.css"));
  const cli = new URL("../../bin/wl-ui.js", import.meta.url).pathname;
  const server = new URL("../../mcp/server.js", import.meta.url).pathname;
  const argv = ["scan", "--target", "src", "--profile", "legacy-jh-ag", "--output", "json", "--changed"];
  const run = (only = "R046") => {
    const result = spawnSync(process.execPath, [cli, ...argv, "--only", only], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wl_ui_scan",
      arguments: { project: root, target: "src", profile: "legacy-jh-ag", only, output: "json", changedOnly: true } } };
    const response = spawnSync(process.execPath, [server], { cwd: root, input: JSON.stringify(request) + "\n", encoding: "utf8" });
    assert.equal(response.status, 0, response.stderr);
    const a = JSON.parse(result.stdout);
    const b = JSON.parse(response.stdout).result.structuredContent;
    assert.deepEqual(a.changed, b.changed);
    assert.deepEqual(a.issues, b.issues);
    assert.equal(a.validationStatus, b.validationStatus);
    return a;
  };
  const owned = run();
  assert.deepEqual(owned.changed.layoutImpact.pages, ["src/owner.vue", "src/scoped.vue"]);
  assert.equal(owned.changed.layoutImpact.pageCount, 2);
  assert.equal(owned.changed.layoutImpact.unresolvedCount, 0);
  assert.deepEqual(owned.issues.map(({ file }) => file), ["src/owner.vue", "src/scoped.vue"]);
  assert.equal(owned.validationStatus, "unverified");
  put("src/global.scss", ".global { height: 60vh; }");
  const partial = run();
  assert.deepEqual(partial.changed.layoutImpact.unresolvedStyles, ["src/global.scss"]);
  assert.equal(partial.changed.layoutImpact.status, "unverified");
  assert.notEqual(partial.validationStatus, "passed");
  put("src/owner.scss", ".page { height: 70vh; }");
  put("src/scoped.css", ".page { height: 70vh; }");
  const globalOnly = run("R042,R046");
  assert.equal(globalOnly.validationStatus, "partial");
  assert.deepEqual(globalOnly.changed.layoutImpact.unresolvedStyles, ["src/global.scss"]);
  assert.equal(globalOnly.summary.total, 0);
  for (let index = 0; index < 13; index++) put(`src/unknown-${index}.scss`, "");
  const bounded = run().changed.layoutImpact;
  assert.equal(bounded.unresolvedCount, 14);
  assert.ok(bounded.unresolvedStyles.length < bounded.unresolvedCount);
});

test("R046 follows Sass owner chains and keeps shared app imports pending even with a direct page owner", t => {
  const root = mkdtempSync(join(tmpdir(), "wl-layout-shared-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src/feature"), { recursive: true });
  mkdirSync(join(root, "src/styles"));
  const put = (file, contents) => writeFileSync(join(root, file), contents);
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  put("package.json", '{"private":true}');
  const table = '<el-table height="100%" />';
  put("src/Victim.vue", `<template><main class="workspace">${table}${table}</main></template>`);
  put("src/Direct.vue", '<template><p>Hello</p></template><script setup>import "./styles/_shared.scss";</script>');
  put("src/feature/Indirect.vue", '<template><p>Hello</p></template><style scoped src="../styles/local.scss"></style>');
  put("src/styles/local.scss", '@forward "./shared";');
  put("src/styles/_shared.scss", '.workspace { height: 100vh; }');
  put("src/styles/theme.scss", '// @use "./shared";\n.example { content: \'@import "./shared";\'; }');
  put("src/main.ts", 'import "./styles/theme.scss";');
  git("init", "--quiet");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--quiet", "-m", "Fixture baseline");
  put("src/styles/_shared.scss", '.workspace { height: 100%; }');
  const options = { projectRoot: root, target: "src", profile: "native-element", only: "R042,R046" };

  const local = scanProject({ ...options, changedOnly: true });
  assert.deepEqual(local.changed.layoutImpact.pages, ["src/Direct.vue", "src/feature/Indirect.vue"]);
  assert.equal(local.changed.layoutImpact.status, "traced-owners-found");
  assert.equal(local.changed.layoutImpact.unresolvedCount, 0);
  assert.equal(scanFacts(local).validationStatus, "passed");
  assert.equal(scanFacts(local).checks.find(({ id }) => id === "R046").status, "passed");
  const narrowed = scanProject({ ...options, target: "src/feature", changedOnly: true });
  assert.deepEqual(narrowed.changed.layoutImpact.pages, ["src/feature/Indirect.vue"]);
  assert.deepEqual(narrowed.changed.layoutImpact.unresolvedStyles, ["src/styles/_shared.scss"]);
  assert.equal(scanFacts(narrowed).validationStatus, "partial");

  put("src/styles/theme.scss", '@use "@/styles/shared";');
  const shared = scanProject({ ...options, changedOnly: true });
  assert.deepEqual(shared.changed.layoutImpact.pages, ["src/Direct.vue", "src/feature/Indirect.vue"]);
  assert.deepEqual(shared.changed.layoutImpact.unresolvedStyles, ["src/styles/_shared.scss", "src/styles/theme.scss"]);
  assert.equal(shared.changed.layoutImpact.status, "unverified");
  assert.equal(scanFacts(shared).validationStatus, "partial");
  assert.ok(scanProject(options).issues.some(({ rule, file }) => rule === "R046" && file === "src/Victim.vue"));

  const cli = new URL("../../bin/wl-ui.js", import.meta.url).pathname;
  const server = new URL("../../mcp/server.js", import.meta.url).pathname;
  const run = (entry, args, input) => {
    const result = spawnSync(process.execPath, [entry, ...args], { cwd: root, encoding: "utf8", input });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout;
  };
  const standalone = JSON.parse(run(cli, ["scan", "--target", "src", "--changed", "--profile", "native-element", "--only", "R046", "--output", "compact-v2", "--run-id", "layout-cli", "--fail-on-error"]));
  const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wl_ui_scan",
    arguments: { project: root, target: "src", profile: "native-element", only: "R046", output: "compact-v2", changedOnly: true, runId: "layout-mcp" } } };
  const reply = JSON.parse(run(server, [], JSON.stringify(request) + "\n")).result;
  assert.notEqual(reply.isError, true);
  assert.equal(standalone.validationStatus, "partial");
  assert.equal(reply.structuredContent.validationStatus, standalone.validationStatus);
  assert.match(reply.content[0].text, /待执行检查=无；待核验=R046/);
  for (const runId of ["layout-cli", "layout-mcp"]) {
    const receipt = JSON.parse(run(cli, ["status", "--run-id", runId, "--json"]));
    const checks = receipt.tools[0].checks;
    assert.equal(checks.find(({ id }) => id === "R046").status, "unverified");
    const impact = checks.find(({ id }) => id === "R046-style-impact");
    assert.equal(impact.status, "unverified");
    assert.deepEqual(impact.evidencePaths, ["src/styles/_shared.scss", "src/styles/theme.scss"]);
    assert.deepEqual(receipt.notice.pendingVerification, ["R046"]);
    assert.doesNotMatch(receipt.notice.summary, /已通过的检查=[^；]*R046/);
    const notice = run(cli, ["status", "--run-id", runId]);
    assert.match(notice, /待执行=0；待核验=1/);
  }
});

test("R046 共享组件样式变更追到六个引用页，只对间接页面执行布局检查", t => {
  const root = mkdtempSync(join(tmpdir(), "wl-layout-reports-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (file, text) => writeFileSync(join(root, file), text);
  const run = (command, args, input) => {
    const p = spawnSync(command, args, { cwd: root, encoding: "utf8", input });
    assert.equal(p.status, 0, p.stderr);
    return p.stdout;
  };
  const component = "src/reports/components/ReportView.vue";
  const style = "src/reports/components/ReportView.scss";
  const pages = ["casting-daily", "eaf-daily", "ingot-daily", "morning", "refining-daily", "vod-daily"];
  mkdirSync(join(root, "src/reports/components"), { recursive: true });
  put("package.json", '{"private":true}');
  put(component, '<template><section /></template><style scoped lang="scss">@import "./ReportView.scss";</style>');
  put(style, ".report { height: 80vh; }");
  put("src/old.css", ".el-date-picker { width: 100%; }");
  for (const name of pages) {
    mkdirSync(join(root, "src/reports", name));
    const source = name === "eaf-daily" ? 'const ReportView = defineAsyncComponent(() => import("@/reports/components/ReportView.vue"))' :
      'import ReportView from "../components/ReportView.vue"';
    const unrelated = name === "eaf-daily" ? '<style src="../../old.css"></style><style>.el-date-picker { width: 100%; }</style>' : "";
    put(`src/reports/${name}/index.vue`, `<template><main><ReportView/>${name === "morning" ? layout : ""}</main></template>
      <script setup lang="ts">${source}</script>${unrelated}`);
  }
  put("src/Unrelated.vue", `<template>${layout}</template><script setup lang="ts">
    import type ReportView from "./reports/components/ReportView.vue";
    import raw from "./reports/components/ReportView.vue?raw";
    const sample = 'import("./reports/components/ReportView.vue")';
    // import ReportView from "./reports/components/ReportView.vue"
  </script>`);
  run("git", ["init", "--quiet"]);
  run("git", ["add", "."]);
  run("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--quiet", "-m", "Fixture baseline"]);
  put(style, ".report { height: 100%; }");
  const options = { projectRoot: root, target: "src", profile: "legacy-jh-ag", only: "R042,R046", changedOnly: true };
  const result = scanProject(options);
  const impact = result.changed.layoutImpact;
  assert.deepEqual(impact.components, [component]);
  assert.equal(impact.componentCount, 1);
  assert.deepEqual(impact.pages, pages.map(name => `src/reports/${name}/index.vue`));
  assert.equal(impact.pageCount, 6);
  assert.equal(impact.unresolvedCount, 0);
  assert.equal(impact.status, "traced-owners-found");
  assert.deepEqual(new Set(result.checkedFiles), new Set([component, style, "src/old.css", ...impact.pages]));
  assert.deepEqual(result.issues.map(i => [i.rule, i.file]), [["R046", "src/reports/morning/index.vue"]]);
  assert.equal(result.ruleExecutions.find(item => item.id === "R046").calls, 7);
  const narrow = scanProject({ ...options, target: "src/reports/morning" });
  assert.deepEqual(narrow.checkedFiles, ["src/reports/morning/index.vue"]);
  assert.deepEqual(narrow.changed.layoutImpact.unresolvedStyles, [style]);
  assert.equal(scanProject({ ...options, only: "R042" }).changed.layoutImpact, undefined);
  const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wl_ui_scan",
    arguments: { project: root, target: "src", profile: options.profile, only: options.only, output: "json", changedOnly: true } } };
  const cli = JSON.parse(run(process.execPath, [new URL("../../bin/wl-ui.js", import.meta.url).pathname,
    "scan", "--target", "src", "--profile", options.profile, "--output", "json", "--changed", "--only", options.only]));
  const mcp = JSON.parse(run(process.execPath, [new URL("../../mcp/server.js", import.meta.url).pathname],
    JSON.stringify(request) + "\n")).result.structuredContent;
  assert.deepEqual(cli.changed, result.changed);
  assert.deepEqual(mcp.changed, cli.changed);
  assert.deepEqual(mcp.issues, cli.issues);
  assert.deepEqual(cli.issues.map(i => i.rule), ["R046"]);
  const edited = "src/reports/eaf-daily/index.vue";
  put(edited, readFileSync(join(root, edited), "utf8") + "\n");
  const direct = scanProject(options);
  assert.deepEqual(direct.issues.filter(i => i.rule === "R042").map(i => i.file).sort(), ["src/old.css", edited]);
});

test("R046 多层引用只遍历一次，动态路径与循环只标记关联样式待查", t => {
  const projectRoot = mkdtempSync(join(tmpdir(), "wl-layout-cycle-"));
  t.after(() => rmSync(projectRoot, { recursive: true, force: true }));
  const files = new Set();
  function put(file, source) {
    const path = join(projectRoot, file);
    files.add(path);
    writeFileSync(path, source);
    return path;
  }
  const style = put("base.scss", ".base { height: 100%; }");
  const other = put("other.css", "");
  put("Other.vue", '<style src="./other.css"></style>');
  const owner = put("Child.vue", '<style src="./base.scss"></style>');
  const parent = put("Parent.vue", '<script setup>import Child from "./Child.vue"</script>');
  const entry = put("Entry.vue", '<script setup>import Parent from "./Parent.vue"; import Child from "./Child.vue"</script>');
  const trace = () => traceChangedStyles({ projectRoot, files: files.values(), styles: [style, other] }).impact;
  const normal = trace().get(style);
  assert.deepEqual(normal.pages, new Set([entry]));
  assert.deepEqual(normal.components, new Set([parent, owner]));
  assert.equal(normal.unresolved, false);
  put("Dynamic.vue", '<script setup>const view = () => import(`./Chi${name}.vue`)</script>');
  const dynamic = trace();
  assert.equal(dynamic.get(style).unresolved, true);
  assert.equal(dynamic.get(other).unresolved, false);
  assert.deepEqual(dynamic.get(style).pages, new Set([entry]));
  put("Dynamic.vue", "");
  put("Child.vue", '<script setup>import Parent from "./Parent.vue"</script><style src="./base.scss"></style>');
  const cyclic = trace();
  assert.equal(cyclic.get(style).unresolved, true);
  assert.equal(cyclic.get(other).unresolved, false);
  assert.deepEqual(cyclic.get(style).pages, new Set([entry]));
});

test("R046 scan/describe/fix share the public rule, preserve source and exclude non AG profiles", t => {
  const root = mkdtempSync(join(tmpdir(), "wl-scroll-rule-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { "@agile-team/wl-skills-ui": "1.22.4" } }));
  const source = `<template>\n${layout}\n</template>`;
  const file = join(root, "src/order.vue");
  writeFileSync(file, source);
  const options = { projectRoot: root, target: "src", profile: "legacy-jh-ag", only: "R046" };
  for (const parser of ["fast", "sfc"]) {
    const scan = scanProject({ ...options, parser });
    assert.equal(scan.issues.length, 1);
    assert.equal(scan.issues[0].line, 2);
    assert.deepEqual(scan.checkedFiles, ["src/order.vue"]);
    assert.ok(scan.ruleExecutions.some(rule => rule.id === "R046" && rule.calls > 0));
  }
  assert.equal(scanProject({ ...options, profile: "native-element" }).issues.length, 0);
  assert.equal(scanProject({ ...options, vendor: "ag-grid", layer: "L4" }).issues.length, 1);
  assert.equal(getRuleById("R046").autoFixable, false);
  const plan = runFix({ target: file, projectRoot: root, profile: "legacy-jh-ag", only: new Set(["R046"]), dryRun: true });
  assert.equal(plan.totalChanges, 0);
  assert.equal(readFileSync(file, "utf8"), source);
  const cli = new URL("../../bin/wl-ui.js", import.meta.url).pathname;
  const result = spawnSync(process.execPath, [cli, "scan", "--project", root, "--target", "src", "--only", "R046", "--profile", "legacy-jh-ag", "--output", "json"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).issues[0].rule, "R046");
  const message = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  const call = request => {
    const response = spawnSync(process.execPath, [new URL("../../mcp/server.js", import.meta.url).pathname], { cwd: root, input: JSON.stringify(request) + "\n", encoding: "utf8", timeout: 30000 });
    assert.equal(response.status, 0, response.stderr);
    const parsed = JSON.parse(response.stdout);
    assert.notEqual(parsed.result.isError, true, response.stdout);
    return parsed.result.structuredContent;
  };
  const described = call(message("wl_ui_describe_rule", { id: "R046" }));
  assert.match(JSON.stringify(described), /08-scroll-height-lifecycle/);
  const scanned = call(message("wl_ui_scan", { project: root, target: "src", profile: "legacy-jh-ag", only: "R046", output: "json", runId: "scroll-mcp" }));
  assert.equal(scanned.issues[0].rule, "R046");
  assert.equal(scanned.issues[0].severity, "review");
});
