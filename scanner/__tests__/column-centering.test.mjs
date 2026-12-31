import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanProject } from "../engine.mjs";
import { extractUiContract } from "../ui-contract.mjs";
import { decideTask } from "../../bin/task-integration.mjs";
import { runFix } from "../fix.mjs";

function fixture(t, source, file = "Page.vue", profile = "native-element") {
  const projectRoot = mkdtempSync(join(tmpdir(), "wl-ui-columns-"));
  t.after(() => rmSync(projectRoot, { recursive: true, force: true }));
  const target = join(projectRoot, file);
  writeFileSync(target, source);
  const options = { projectRoot, profile, target };
  return {
    projectRoot,
    scan: () => scanProject({ ...options, only: "R001,R014" }).issues,
    text: () => readFileSync(target, "utf8"),
    fix: (other = {}) => runFix({ ...options, only: new Set(["R001", "R014"]), noSnapshot: true, ...other }),
  };
}

test("正文与表头独立判定，具体位置、预演、局部修复和复扫一致", t => {
  const source = [
    "<template><ElTable>",
    '<ElTableColumn prop="note" header-align="center" />',
    "<el-table-column type='selection' align='right' />",
    '<ElTableColumn prop="name" align="center" headerAlign="left" />',
    '<el-table-column :align="\'left\'" v-bind:header-align="\'right\'" />',
    '<el-table-column align="center" />',
    "</ElTable></template>",
  ].join("\n");
  const f = fixture(t, source);
  assert.deepEqual(f.scan().map(i => i.rule + ":" + i.line).sort(), [
    "R001:2", "R001:3", "R001:5", "R014:3", "R014:4", "R014:5",
  ]);
  assert.equal(f.fix({ dryRun: true }).totalChanges, 6);
  assert.equal(f.text(), source);
  assert.equal(f.fix({ only: new Set(["R014"]) }).totalChanges, 3);
  assert.match(f.text(), /headerAlign="center"/);
  assert.match(f.text(), /v-bind:header-align="'center'"/);
  assert.deepEqual(f.scan().map(i => i.rule), ["R001", "R001", "R001"]);
  assert.equal(f.fix().totalChanges, 3);
  assert.match(f.text(), /:align="'center'"/);
  assert.match(f.text(), /align='center'/);
  assert.deepEqual(f.scan(), []);
  assert.equal(f.fix().totalChanges, 0);
});

test("动态绑定、独立树、布局、注释与 Robot_Admin 原样保留", t => {
  const source = [
    "<template><div>",
    '<ElTree align="left" /><div align="left" />',
    '<!-- <ElTableColumn align="right" /> -->',
    '<ElTableColumn :align="row.pin ? \'right\' : \'center\'" :header-align="heading" />',
    '<el-table-column v-bind="settings" />',
    '<el-table-column :[key]="pick()" />',
    '<el-table-column align="center" label="align=\'left\'" />',
    "</div></template>",
  ].join("\n");
  const f = fixture(t, source);
  assert.deepEqual(f.scan(), []);
  assert.equal(f.fix().totalChanges, 0);
  assert.equal(f.text(), source);
  const robot = fixture(t, '<template><ElTableColumn align="left" /></template>', "Page.vue", "robot-admin");
  assert.equal(robot.fix().totalChanges, 0);
});

test("仅检查本包 defineColumns 静态列与分组子列，标明脚本需人工核对", t => {
  const script = [
    'import { defineColumns as cols } from "@agile-team/wl-skills-ui/runtime";',
    'function local(cols) { return cols([{ align: "right" }]); }',
    'const data = cols([{ name: "amount", align: "right", fixed: "left" },',
    '  { children: [{ headerAlign: "left", cellStyle: { textAlign: "right" } }] },',
    '  { align: getAlign(), cellStyle: () => ({ textAlign: "left" }) },',
    '  { align: "left", ...config }, { fixed: "right" }]);',
  ].join("\n");
  for (const [source, file] of [[script, "data.ts"], ['<script setup lang="ts">' + script + '</script><template><div /></template>', "Page.vue"]]) {
    const f = fixture(t, source, file, "legacy-jh-ag");
    const problems = f.scan();
    assert.deepEqual(problems.map(i => i.rule + ":" + i.line).sort(), ["R001:3", "R001:4", "R014:4"]);
    assert.equal(problems.every(i => i.fixable === false), true);
    assert.equal(f.fix().totalChanges, 0);
    assert.equal(f.text(), source);
  }
  const other = fixture(t, script.replace("@agile-team/wl-skills-ui/runtime", "./other"), "data.ts");
  assert.deepEqual(other.scan(), []);
});

test("可按 R001、R014 单独豁免，例外不影响另一项的修复", t => {
  const f = fixture(t, '<template><ElTableColumn align="right" header-align="left" /></template>');
  writeFileSync(join(f.projectRoot, ".wl-exempt.json"), JSON.stringify({ exemptRules: { R001: ["Page.vue"] } }));
  assert.deepEqual(f.scan().map(i => i.rule), ["R014"]);
  assert.equal(f.fix().totalChanges, 1);
  assert.match(f.text(), /align="right" header-align="center"/);
  assert.deepEqual(f.scan(), []);
});

test("主动任务与 PascalCase 页面契约均要求检查表头和正文", () => {
  const contract = extractUiContract({
    content: '<template><ElTable><ElTableColumn align="center" /></ElTable></template>',
    domain: "demo", profile: "native-element", filename: "Page.vue", parser: "fast",
  });
  assert.ok(contract.constraints.includes("default-table-axis-center"));
  for (const rule of ["R001", "R014"]) assert.ok(contract.rules.required.includes(rule));
  for (const prefix of ["", "BaseTable "]) {
    const decision = decideTask({ task: prefix + "表头和列表数据单元格全部居中", target: "src/Page.vue" });
    assert.ok(decision.selectedSkills.includes(prefix ? "vendors/base-table" : "element/el-table"));
    for (const rule of ["R001", "R014"]) assert.ok(decision.requiredRules.includes(rule));
  }
});

test("正式样例也必须遵守包内对齐规则，金额与列表数据的自然问法会触发", t => {
  for (const name of ["ThemePreview", "ThemeProject"]) {
    const source = readFileSync(new URL("../../tests/visual/src/" + name + ".vue", import.meta.url), "utf8");
    assert.deepEqual(fixture(t, source).scan(), []);
    const drift = source.replace('align="center"', 'align="right"');
    assert.ok(fixture(t, drift).scan().some(issue => issue.rule === "R001"));
  }
  for (const task of ["金额列右对齐怎么改成居中", "列表数据单元格全部居中", "检查 AG Grid 表头和数据列居中"]) {
    const result = decideTask({ task, targets: ["src/Page.vue"], profile: "legacy-jh-ag" });
    assert.deepEqual(result.selectedSkills, [task.includes("AG Grid") ? "vendors/ag-grid" : "element/el-table"]);
    assert.ok(result.requiredRules.includes("R014"));
  }
});
