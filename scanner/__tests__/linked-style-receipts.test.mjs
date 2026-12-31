import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { decideTask, runTaskAction, scanFacts } from "../../bin/task-integration.mjs";
import { scanProject } from "../engine.mjs";

const repo = resolve(import.meta.dirname, "../..");
const picker = '<template><el-date-picker size="small" style="width:100%" /></template>';
const issue = ".el-date-picker { width:100%; }";
const tables = '<template><section class="outer"><el-table height="100%" border/><el-table height="100%" border/></section></template>';

function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), "wl-ui-style-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const projectRoot = join(base, "project");
  const put = (file, content) => writeFileSync(join(projectRoot, file), content);
  mkdirSync(join(projectRoot, "src/views"), { recursive: true });
  mkdirSync(join(projectRoot, "node_modules/@agile-team"), { recursive: true });
  symlinkSync(repo, join(projectRoot, "node_modules/@agile-team/wl-skills-ui"), "dir");
  put("package.json", JSON.stringify({ dependencies: { vue: "3", "@agile-team/wl-skills-ui": "*" } }));
  const scan = (options = {}) => scanProject({ projectRoot, profile: "native-element", only: "R042,R046", target: "src/views/Page.vue", ...options });
  const mcp = (name, args) => {
    const message = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } };
    const result = spawnSync(process.execPath, [join(repo, "mcp/server.js")], {
      cwd: projectRoot, env: { ...process.env, WL_PROJECT_ROOT: projectRoot }, input: JSON.stringify(message) + "\n",
      encoding: "utf8", timeout: 30000, maxBuffer: 8 * 1024 * 1024,
    });
    assert.equal(result.status, 0, result.stderr);
    const reply = JSON.parse(result.stdout);
    assert.notEqual(reply.result?.isError, true, result.stdout.slice(0, 800));
    return { bytes: Buffer.byteLength(result.stdout), error: reply.error, data: reply.result?.structuredContent,
      text: reply.result?.content.map(item => item.text).join("\n") };
  };
  return { put, projectRoot, scan, mcp };
}

test("单次指定预设由同任务的 CLI 与 MCP 共用，不影响独立任务或原型", t => {
  const { put, projectRoot, mcp } = fixture(t);
  const target = "src/views/Page.vue", runId = "task-profile";
  put(target, "<template><NButton>保存</NButton></template>");
  const plan = mcp("wl_ui_task", { task: "检查操作按钮", targets: [target], runId, profile: "robot-admin" }).data;
  assert.equal(plan.profileSource, "argument");
  const run = (...extra) => spawnSync(process.execPath, [join(repo, "bin/wl-ui.js"), "scan",
    "--target", target, "--output", "summary", ...extra], {
    cwd: projectRoot, encoding: "utf8", env: { ...process.env, WL_TASK_RUN_ID: runId },
  });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const cli = JSON.parse(result.stdout);
  assert.deepEqual(cli.profile, { id: "robot-admin", source: "task" });
  assert.equal(cli.summary.byRule.R048, 1);
  assert.notEqual(cli.validationStatus, "passed");
  const conflict = run("--profile", "native-element");
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /robot-admin.*native-element.*wl-ui task/);
  const scan = mcp("wl_ui_scan", { target, runId }).data;
  assert.deepEqual(scan.profile, cli.profile);
  assert.deepEqual(scan.summary.byRule, cli.summary.byRule);
  const status = mcp("wl_ui_status", { runId }).data;
  assert.deepEqual(status.tools.map(tool => tool.profile), ["robot-admin"]);
  const history = mcp("wl_ui_status", { runId, detail: "full" }).data.records;
  assert.deepEqual(history.filter(r => r.kind === "tool-finished").map(r => r.tool), ["scan", "wl_ui_scan"]);
  assert.equal(mcp("wl_ui_list_rules", { runId }).data.profile, "robot-admin");
  assert.equal(mcp("wl_ui_contract_extract", { path: target, domain: "sales", runId }).data.profile, "robot-admin");
  const fast = mcp("wl_ui_scan", { target, runId, parser: "fast" }).data;
  assert.notEqual(fast.validationStatus, "passed");
  const full = mcp("wl_ui_status", { runId, detail: "full" }).data;
  assert.ok(full.tools.at(-1).checks.some(check => check.id === "R048" && check.status === "unverified" && check.reason.includes("--parser sfc")));
  assert.equal(mcp("wl_ui_scan", { target, runId: "other-task" }).data.profile.id, "native-element");
});

test("同一修复任务的 CLI 复扫可以接续 MCP，未复查的旧规则仍保留", t => {
  const { put, projectRoot, mcp } = fixture(t);
  const target = "src/views/Page.vue", runId = "repair-cross-channel";
  const task = "修复订单页面按钮样式";
  const rescan = (...args) => {
    const result = spawnSync(process.execPath, [join(repo, "bin/wl-ui.js"), "scan", "--run-id", runId,
      "--target", "./" + target, "--output", "summary", ...args], { cwd: projectRoot, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return mcp("wl_ui_status", { runId }).data;
  };
  put(target, '<template><NButton style="color:#abc">保存</NButton></template>');
  mcp("wl_ui_task", { task, targets: [target], runId, profile: "robot-admin" });
  const before = mcp("wl_ui_scan", { target, runId }).data;
  assert.equal(before.summary.total, 2);
  put(target, '<template><NButton :render-icon="icon">保存</NButton></template>');
  assert.notEqual(rescan("--only", "R047").validationStatus, "passed");
  const fresh = rescan();
  assert.equal(fresh.stale, false);
  assert.equal(fresh.validationStatus, "passed");
  assert.equal(fresh.tools[0].tool, "scan");
});

test("已接入工程默认按项目预设列规则，Kit 通用模式保留 UI 依赖判断", t => {
  const { put, projectRoot } = fixture(t);
  put("package.json", JSON.stringify({ dependencies: { vue: "3", "@agile-team/wl-skills-ui": "*" },
    optionalDependencies: { "naive-ui": "*", "@robot-admin/naive-ui-components": "*" },
    wlSkills: { kit: { profile: "common" } } }));
  const cli = (file, ...args) => {
    const result = spawnSync(process.execPath, [join(repo, file), ...args], { cwd: projectRoot, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const rules = JSON.parse(cli("bin/wl-ui.js", "rules", "list"));
  assert.ok(rules.some(r => r.id === "R048"));
  assert.ok(!rules.some(r => r.id === "R026"));
  const guide = cli("scanner/index.mjs", "init") + cli("bin/wl-ui.js", "check");
  assert.match(guide, /robot-admin/);
  assert.doesNotMatch(guide, /undefined|pnpm|npx|tokens\.css|element-plus|缺少 peer/);
});

test("版本不同只提示一次具体原因并保留建议", t => {
  const { put, mcp } = fixture(t);
  put("src/views/Page.vue", "<template><div /></template>");
  put(".wl-skills-ui-manifest.json", JSON.stringify({ version: "0.10.1" }));
  const plan = mcp("wl_ui_route", { task: "检查页面样式", targets: ["src/views/Page.vue"] });
  assert.equal(plan.data.ready, false);
  assert.equal(plan.text.split("0.10.1").length, 2);
  assert.match(plan.text, /项目依赖.*预览本包 update/);
});

test("日历留白和菜单切回的真实说法命中专项规则，保留独立阶段与只读边界", () => {
  for (const [task, skill, id] of [
    ["修复日历右侧大块空白", "element/el-form", "R042"],
    ["检查日期选择器右侧留白", "element/el-form", "R042"],
    ["修复订单详情切菜单再回来页面多一个滚动条", "runtime/style-align", "R046"],
    ["修复订单详情页切换菜单后返回时右侧出现两条滚动条", "runtime/style-align", "R046"],
    ["检查页面滚动高度异常", "runtime/style-align", "R046"],
  ]) {
    const result = decideTask({ task, targets: ["src/views/Page.vue"] });
    assert.deepEqual(result.selectedSkills, [skill], task);
    assert.ok(result.requiredRules.includes(id), task);
  }
  assert.equal(decideTask({ task: "修复双滚动条，同时检查日历留白" }).status, "ambiguous");
  assert.equal(decideTask({ task: "只解释日历留白，不要扫描" }).action.checksAllowed, false);
  assert.equal(decideTask({ task: "查询后台工作日历数据" }).requiredRules.includes("R042"), false);
});

test("普通检查根据指定文件补齐必要规则，不读取其他页面、注释或被禁止检查的文件", t => {
  const { projectRoot, put } = fixture(t);
  const file = "src/views/Page.vue";
  const route = task => runTaskAction("route", { projectRoot, targets: [file], task, profile: "native-element" });
  put(file, picker);
  assert.ok(route("检查页面样式").requiredRules.includes("R042"));
  assert.equal(route("只解释页面样式，不要扫描").requiredRules.includes("R042"), false);
  put(file, tables);
  assert.ok(route("检查页面样式").requiredRules.includes("R046"));
  put(file, "<!-- " + picker + " --><template><p>普通文本</p></template>");
  const generic = route("检查页面样式");
  assert.deepEqual(generic.requiredRules, generic.baselineRules);
  assert.match(generic.notice.reason, /未覆盖具体故障/);
});

test("外部样式按真实路径和行号报告。兼容脚本 import、Sass 引入、循环依赖、查询串与 scoped", t => {
  const { scan, put } = fixture(t);
  put("src/base.scss", '@use "./panel";');
  put("src/_panel.scss", '@forward "./base";\n' + issue);
  for (const source of [
    '<style src="../base.scss"></style>',
    '<style lang="scss">@use "@/base";</style>',
    '<script setup lang="ts">import "../base.scss?inline";</script>',
  ]) {
    put("src/views/Page.vue", picker + source);
    for (const parser of ["fast", "sfc"]) {
      for (const target of ["src/views/Page.vue", "src"]) {
        const result = scan({ parser, target });
        assert.deepEqual(result.issues.map(i => [i.file, i.line, i.rule]), [["src/_panel.scss", 2, "R042"]]);
        assert.equal(result.fileCount, 3);
        assert.equal(new Set(result.checkedFiles).size, 3);
        assert.equal(result.parsing.unresolvedStyles, undefined);
      }
    }
  }
  put("src/views/Page.vue", picker + '<style scoped src="../base.scss"></style>');
  assert.equal(scan().issues.length, 0);
  put("src/views/Page.vue", picker + '<!-- <style src="../base.scss"></style> -->');
  assert.deepEqual(scan({ parser: "fast" }).checkedFiles, ["src/views/Page.vue"]);
});

test("缺失或越界的样式不读取、不伪造通过，展示明确的依赖提示", t => {
  const { projectRoot, scan, put } = fixture(t);
  put("../outside.scss", issue);
  symlinkSync(join(projectRoot, "../outside.scss"), join(projectRoot, "src/link.scss"));
  for (const reference of ["../missing.scss", "../link.scss", "../../../outside.scss"]) {
    put("src/views/Page.vue", picker + '<style src="' + reference + '"></style>');
    const result = scan({ only: "R001,R042,R046" });
    assert.deepEqual(result.checkedFiles, ["src/views/Page.vue"]);
    assert.equal(result.issues.length, 0);
    assert.equal(result.parsing.unresolvedStyles.count, 1);
    const facts = scanFacts(result);
    assert.equal(facts.validationStatus, "partial");
    assert.ok(facts.checks.some(c => c.id === "style-dependencies" && c.reason.includes(reference)));
  }
});

test("stdio 真实扫描只选页面也锁定外部文件，窄扫不能撤销失败，完整回执按需获取", t => {
  const { put, mcp } = fixture(t);
  const target = "src/views/Page.vue", runId = "picker-linked";
  put(target, picker + '<style src="./picker.scss"></style>');
  put("src/views/picker.scss", issue);
  assert.equal(mcp("wl_ui_task", { text: "检查日历留白", target }).error.code, -32602);
  const plan = mcp("wl_ui_task", { task: "修复日历右侧大块空白", targets: [target], runId });
  assert.ok(plan.bytes < 16384);
  assert.ok(plan.data.requiredRules.includes("R042"));
  assert.equal(plan.data.coverage.stepCount, 1);
  assert.equal(plan.data.inputSnapshot, undefined);
  const failed = mcp("wl_ui_scan", { target, runId }).data;
  assert.equal(failed.validationStatus, "failed");
  assert.equal(failed.summary.byRule.R042, 1);
  mcp("wl_ui_scan", { target, runId, only: "R001" });
  const status = mcp("wl_ui_status", { runId });
  assert.ok(status.bytes < 16384);
  assert.equal(status.data.validationStatus, "failed");
  assert.equal(status.data.coverage.checkedFileCount, 2);
  assert.ok(status.data.problems.some(p => p.id === "R042" && p.status === "failed"));
  assert.equal(status.data.records, undefined);
  const full = mcp("wl_ui_status", status.data.response.full.arguments).data;
  assert.ok(full.records.length);
  assert.ok(full.tools.some(tool => tool.checkedFiles.some(file => file.path === "src/views/picker.scss")));
  assert.ok(plan.data.eventId);
  assert.ok(status.data.tools.at(-1).eventId);
  for (const eventId of [plan.data.eventId, status.data.tools.at(-1).eventId]) {
    const single = mcp("wl_ui_status", { runId, eventId });
    assert.equal(single.data.historyOnly, true);
    assert.equal(single.data.ready, false);
    assert.equal(single.data.records.length, 1);
    assert.deepEqual(single.data.records[0], full.records.find(record => record.eventId === eventId));
    assert.ok(single.bytes < Buffer.byteLength(JSON.stringify(full)));
  }
  put("src/views/picker.scss", "");
  assert.ok(mcp("wl_ui_status", { runId }).data.stale);
});

test("只跑 R046 也绑定样式。样式变化先使回执过期，复扫后仍需浏览器核验", t => {
  const { put, mcp } = fixture(t);
  const target = "src/views/Page.vue", runId = "scroll-linked";
  put(target, tables + '<style src="./height.scss"></style>');
  put("src/views/height.scss", ".outer {height:600px}");
  assert.equal(mcp("wl_ui_scan", { runId, target, only: "R046" }).data.validationStatus, "passed");
  assert.equal(mcp("wl_ui_status", { runId }).data.coverage.checkedFileCount, 2);
  put("src/views/height.scss", ".outer {height:auto}");
  assert.ok(mcp("wl_ui_status", { runId }).data.stale);
  const repeat = mcp("wl_ui_scan", { runId, target, only: "R001,R046" }).data;
  assert.equal(repeat.validationStatus, "partial");
  assert.equal(repeat.summary.byRule.R046, 1);
});

test("MCP 默认 src 实扫 1001 个文件，证据预算外的目标有明确的补验提示", t => {
  const { put, mcp } = fixture(t);
  const runId = "large-default";
  for (let index = 0; index < 1001; index++) put("src/views/" + index + ".vue", "<template><p>hello</p></template>");
  const plan = mcp("wl_ui_task", { task: "检查页面样式", targets: ["src"], runId });
  assert.ok(plan.bytes < 16384);
  const scanned = mcp("wl_ui_scan", { runId, only: "R001,R006,R043" });
  assert.equal(scanned.data.summary.files, 1001);
  const status = mcp("wl_ui_status", { runId });
  assert.ok(status.bytes < 16384);
  assert.equal(status.data.tools[0].inspectedFileCount, 1001);
  assert.equal(status.data.tools[0].retainedFileCount, 1000);
  assert.equal(status.data.validationStatus, "partial");
  assert.equal(status.data.coverage.scopeGapCount, 1);
  assert.equal(status.data.notice.nextActions[0].code, "split-targets");
});

test("多步 MCP 状态统计整次任务的不同目标，重复检查同一个文件不会放大数量", t => {
  const { put, mcp } = fixture(t);
  const runId = "target-union";
  const pages = ["src/views/Page.vue", "src/views/Next.vue"];
  for (const page of pages) put(page, "<template><div /></template>");
  for (const target of [...pages, pages[1]]) {
    mcp("wl_ui_task", { task: "检查表单样式", targets: [target], runId });
    mcp("wl_ui_scan", { target, runId });
  }
  const { data } = mcp("wl_ui_status", { runId });
  assert.equal(data.coverage.targetCount, 2);
  assert.equal(data.coverage.checkedFileCount, 2);
  assert.deepEqual([...data.targets].sort(), [...pages].sort());
});

test("日历函数宽度由 CLI、MCP 和任务回执共同复核，修改源样式后重新取证", t => {
  const { put, projectRoot, mcp } = fixture(t);
  const target = "src/views/Page.vue", runId = "calendar-geometry";
  const task = "检查日期范围和单日历弹窗右侧留白";
  const status = () => mcp("wl_ui_status", { runId }).data;
  for (const [width, exitCode, expected] of [
    ["max(100%, 100vw)", 1, "failed"], ["var(--panel-w, 100vw)", 0, "partial"], ["auto", 0, "passed"],
  ]) {
    put(target, picker + `<style>.el-date-picker, .el-date-range-picker { width: ${width}; }</style>`);
    if (width !== "max(100%, 100vw)") assert.equal(status().validationStatus, "stale");
    mcp("wl_ui_task", { task, targets: [target], runId, profile: "native-element" });
    const cli = spawnSync(process.execPath, [join(repo, "bin/wl-ui.js"), "scan", "--run-id", runId,
      "--target", target, "--fail-on-error", "--output", "summary"], { cwd: projectRoot, encoding: "utf8" });
    assert.equal(cli.status, exitCode, cli.stderr);
    assert.equal(JSON.parse(cli.stdout).validationStatus, expected);
    assert.equal(status().validationStatus, expected);
    const report = mcp("wl_ui_scan", { target, runId }).data;
    assert.equal(report.validationStatus, expected);
    assert.equal(report.summary.byRule.R042 || 0, expected === "passed" ? 0 : 1);
    assert.equal(status().validationStatus, expected);
  }
});

test("只读任务的源文件被外部修改后，回执要求先刷新原计划再复扫", t => {
  const { put, mcp } = fixture(t);
  const target = "src/views/Page.vue", runId = "inspect-picker";
  const plan = () => mcp("wl_ui_task", { task: "检查日历右侧大块空白，只检查不改代码", targets: [target], runId });
  const scan = () => mcp("wl_ui_scan", { target, runId }).data;
  const status = () => mcp("wl_ui_status", { runId }).data;
  put(target, picker + "<style>" + issue + "</style>");
  plan();
  assert.equal(scan().validationStatus, "failed");
  put(target, picker);
  assert.equal(scan().validationStatus, "passed");
  const stale = status();
  assert.equal(stale.validationStatus, "stale");
  const next = stale.notice.nextActions.find(action => action.code === "refresh-task-plan");
  assert.match(next.message, /第 1 步.*runId.*task.*status/);
  plan();
  assert.notEqual(status().validationStatus, "passed");
  scan();
  assert.equal(status().validationStatus, "passed");
});

test("删除最后一个污染样式块，只有完整解析并复验该规则才能更新旧结果", t => {
  const { put, mcp } = fixture(t);
  const target = "src/views/Page.vue", runId = "picker-delete";
  const status = () => mcp("wl_ui_status", { runId }).data;
  put(target, picker + "<style>" + issue + "</style>");
  mcp("wl_ui_task", { task: "修复日历右侧大块空白", targets: [target], runId });
  mcp("wl_ui_scan", { target, runId });
  assert.equal(status().validationStatus, "failed");
  put("ignore.json", JSON.stringify({ exemptRules: { R042: [target] } }));
  mcp("wl_ui_scan", { target, runId, exempt: "ignore.json" });
  assert.equal(status().validationStatus, "failed");
  put(target, picker);
  assert.equal(status().validationStatus, "stale");
  mcp("wl_ui_scan", { target, runId, only: "R001" });
  assert.equal(status().validationStatus, "stale");
  mcp("wl_ui_scan", { target, runId, parser: "fast" });
  assert.equal(status().validationStatus, "stale");
  mcp("wl_ui_scan", { target, runId });
  const checked = status();
  assert.equal(checked.validationStatus, "passed");
  assert.equal(checked.coverage.problemCount, 0);
  const full = mcp("wl_ui_status", checked.response.full.arguments).data;
  assert.ok(full.records.some(record => record.validationStatus === "failed"));
  assert.ok(full.tools.some(tool => tool.checks.some(check => check.id === "R042" && check.status === "not-applicable")));
});
