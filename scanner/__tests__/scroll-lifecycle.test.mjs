import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { scrollLifecycleRule } from "../rules/scrollLifecycle.mjs";
import { scanProject } from "../engine.mjs";
import { getRuleById } from "../rules/index.mjs";
import { runFix } from "../fix.mjs";
import { decideTask } from "../../bin/task-integration.mjs";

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
});

test("R046 ignores comments, attribute strings, sibling layouts, single tabs and non AG tables", () => {
  for (const source of [
    `<!--${layout}-->`, `<div title='${layout}'></div>`,
    `<jh-drag-row/><div>${tabs}</div>`,
    `<jh-drag-row><el-tabs>${pane}</el-tabs><el-tabs>${pane}</el-tabs></jh-drag-row>`,
    `<jh-drag-row><el-tabs>${pane}</el-tabs></jh-drag-row>`,
    layout.replaceAll('render-type="agGrid"', 'render-type="elTable"'),
    `<jh-drag-row>${tabs.replaceAll("<BaseTable", '<BaseTable :show="a > b"')}</jh-drag-row>`.replaceAll('render-type="agGrid"', ""),
  ]) assert.equal(inspect(source).length, 0, source);
});

test("height pollution intent selects the canonical skill and its R046 rule", () => {
  const decision = decideTask({ task: "排查前端菜单返回后的高度污染", target: "src/order/index.vue" });
  assert.ok(decision.selectedSkills.includes("runtime/style-align"), JSON.stringify(decision));
  assert.ok(decision.requiredRules.includes("R046"));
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
