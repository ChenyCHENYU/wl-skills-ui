import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../../bin/wl-ui.js", import.meta.url));
const server = fileURLToPath(new URL("../../mcp/server.js", import.meta.url));

function fixture(t, workspaceApp = false) {
  const workspace = mkdtempSync(join(tmpdir(), "wl-ui-entrypoint-"));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const root = workspaceApp ? join(workspace, "packages", "app") : workspace;
  mkdirSync(join(root, "src"), { recursive: true });
  const write = (name, content) => writeFileSync(join(root, name), content);
  write("package.json", JSON.stringify({ dependencies: { vue: "^3.5.0", "element-plus": "^2.7.0" } }));
  const invoke = (executable, argv, input) => {
    const result = spawnSync(process.execPath, [executable, ...argv], { cwd: root, encoding: "utf8", input });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return {
    root, workspace, write,
    cli: (argv) => invoke(cli, [...argv, "--project", root]),
    mcp: (name, args = {}) => {
      const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { project: root, ...args } } };
      const response = invoke(server, [], JSON.stringify(request) + "\n");
      assert.ok(response.result?.structuredContent && !response.result.isError, JSON.stringify(response));
      return response.result.structuredContent;
    },
  };
}

test("CLI and MCP only accept real declarations and share inferred and explicit profile policy", (t) => {
  const f = fixture(t);
  const tokens = '<link rel="stylesheet" href="/node_modules/@agile-team/wl-skills-ui/design/tokens/base.css?v=1">';
  f.write("index.html", `<!-- ${tokens} --><template>${tokens}</template><script>const sample = '${tokens}';</script>`);
  f.write("src/main.scss", '// @use "@agile-team/wl-skills-ui/styles/presets/native-element";\n$x: \'@use "@agile-team/wl-skills-ui/styles/presets/native-element"\';');
  f.write("src/main.ts", '// import "@agile-team/wl-skills-ui/runtime/profiles/native-element";\nimport type { X } from "@agile-team/wl-skills-ui/runtime/profiles/native-element";');
  const check = (profile) => {
    const args = profile ? { profile } : {};
    const argv = profile ? ["--profile", profile] : [];
    const cli = f.cli(["check", "--output", "json", ...argv]);
    const mcp = f.mcp("wl_ui_check", args);
    assert.deepEqual(cli.checks, mcp.checks);
    assert.deepEqual(cli.profile, mcp.profile);
    assert.equal(cli.validationStatus, mcp.validationStatus);
    assert.equal(cli.runtimeLoadVerified, false);
    assert.equal(mcp.runtimeLoadVerified, false);
    return cli.checks.filter((item) => !item.ok).map(({ id }) => id);
  };
  assert.deepEqual(check("native-element"), ["I001", "I002", "I003"]);
  f.write("index.html", tokens);
  f.write("src/main.scss", '@forward "@agile-team/wl-skills-ui/styles";');
  f.write("src/main.ts", 'import { renderOps } from "@agile-team/wl-skills-ui/runtime";');
  assert.deepEqual(check(), []);
  assert.deepEqual(check("native-element"), ["I002", "I003"]);
  f.write("src/main.scss", '@use "@agile-team/wl-skills-ui/styles/presets/native-element" as *;');
  f.write("src/main.ts", 'import "@agile-team/wl-skills-ui/runtime/profiles/native-element";');
  assert.deepEqual(check("native-element"), []);

  f.write("src/main.ts", "export {};");
  mkdirSync(join(f.root, "src/util"), { recursive: true });
  f.write("src/util/ag-cell-renders.ts", "export {};");
  const utilityOnly = f.cli(["check", "--output", "json"]);
  assert.deepEqual(utilityOnly.checks, f.mcp("wl_ui_check").checks);
  const runtime = utilityOnly.checks.find(({ id }) => id === "I003");
  assert.equal(runtime.ok, true);
  assert.equal(runtime.status, "unverified");
  assert.match(runtime.description, /ag-cell-renders.ts，尚未确认 runtime 接入/);
});

test("CLI and MCP separate project declarations, unresolved peers and actual hoisted or linked versions", (t) => {
  const f = fixture(t, true);
  f.write("index.html", '<link rel="stylesheet" href="/tokens.css">');
  f.write("src/main.scss", '@use "@agile-team/wl-skills-ui/styles" as *;');
  f.write("src/main.ts", 'import "@agile-team/wl-skills-ui/runtime";');
  f.write("package.json", JSON.stringify({ dependencies: {
    vue: "^3.5.0", "element-plus": "2.2.6-prod.3", "@jhlc/jh-ui": "3.1.0",
  } }));
  const check = (expected) => {
    const cli = f.cli(["check", "--output", "json"]);
    const mcp = f.mcp("wl_ui_check");
    assert.deepEqual(cli.checks, mcp.checks);
    assert.equal(cli.validationStatus, expected);
    assert.equal(mcp.validationStatus, expected);
    assert.equal(cli.runtimeLoadVerified, false);
    assert.equal(mcp.runtimeLoadVerified, false);
    return Object.fromEntries(cli.checks.map((item) => [item.id, item]));
  };
  const missing = check("partial");
  assert.equal(missing.I004.ok, true);
  assert.equal(missing.I004.status, "unverified");
  assert.match(missing.I004.description, /尚未确认本地安装/);
  assert.equal(missing.I004.evidence.peers[0].resolution, "unresolved");
  assert.deepEqual([missing["I005:jh"].evidence.declaredStatus, missing["I005:jh"].evidence.actualStatus], ["match", "unresolved"]);

  const install = (dir, name, version) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name, version, exports: { ".": "./never-run.mjs" } }));
    writeFileSync(join(dir, "never-run.mjs"), 'throw new Error("checking package metadata must never execute a dependency")');
  };
  const storedVue = join(f.workspace, "node_modules", ".pnpm", "vue@3.5.40", "node_modules", "vue");
  install(storedVue, "vue", "3.5.40");
  symlinkSync(storedVue, join(f.workspace, "node_modules", "vue"), "junction");
  const elementPlus = join(f.workspace, "node_modules", "element-plus");
  install(elementPlus, "element-plus", "2.7.0");
  install(join(f.workspace, "node_modules", "@jhlc", "jh-ui"), "@jhlc/jh-ui", "3.1.0");
  const mismatched = check("failed");
  assert.equal(mismatched.I004.status, "passed");
  assert.match(mismatched.I004.evidence.peers[0].metadataPath, /^\.\.\/\.\.\/node_modules\/vue\//);
  assert.equal(mismatched.I004.evidence.peers[0].installedVersion, "3.5.40");
  const pair = mismatched["I005:jh"];
  assert.equal(pair.ok, false);
  assert.deepEqual([pair.evidence.declaredStatus, pair.evidence.actualStatus], ["match", "mismatch"]);
  assert.match(pair.description, /element-plus 2\.7\.0/);
  assert.match(pair.suggestion, /element-plus@2\.2\.6-prod\.3/);
  install(elementPlus, "element-plus", "2.2.6-prod.3");
  assert.equal(check("passed")["I005:jh"].evidence.actualStatus, "match");
  install(join(f.root, "node_modules", "vue"), "unrelated-package", "3.5.40");
  const invalid = check("partial");
  assert.equal(invalid.I004.evidence.peers[0].resolution, "invalid-metadata");
  rmSync(join(f.root, "node_modules", "vue", "package.json"));
  assert.equal(check("partial").I004.evidence.peers[0].resolution, "invalid-metadata");
  rmSync(join(f.root, "node_modules", "vue"), { recursive: true, force: true });

  f.write("package.json", '{"dependencies":{"element-plus":"2.2.6-prod.3"}}');
  const missingDeclaration = check("failed");
  assert.equal(missingDeclaration.I004.evidence.peers[0].declared, null);
  assert.equal(missingDeclaration.I004.evidence.peers[0].installedVersion, "3.5.40");
  rmSync(join(f.root, "package.json"));
  const missingManifest = check("failed");
  assert.equal(missingManifest.I004.status, "failed");
  assert.equal(missingManifest.I005.status, "unverified");
});

test("CLI and MCP compact-v2 preserve each severity without changing legacy fields", (t) => {
  const f = fixture(t);
  f.write("src/legacy.scss", ".el-date-picker { min-width: 640px; }\n.el-date-range-picker { width: 100%; }");
  const target = "src/legacy.scss";
  const options = { only: "R042", output: "compact-v2", target };
  const cli = f.cli(["scan", "--only", options.only, "--target", target, "--output", options.output]);
  const mcp = f.mcp("wl_ui_scan", options);
  assert.deepEqual(mcp.issuesByFile, cli.issuesByFile);
  assert.deepEqual(mcp.ruleCatalog, cli.ruleCatalog);
  assert.equal(cli.ruleCatalog.R042[0], "review");
  assert.equal(cli.issuesByFile[target][0].length, 3);
  assert.deepEqual(cli.issuesByFile[target][1][3], { severity: "error" });
  assert.equal(cli.summary.error, 1);
});

test("CLI and MCP dry-run distinguish clean, unscanned, manual and fixable without changing source", (t) => {
  const f = fixture(t);
  const cases = [
    ["css-clean.scss", ".el-date-editor { width: 100%; }", "R042", "clean"],
    ["css-unscanned.scss", ".el-date-picker { width: 100%; }", "R045", "unscanned"],
    ["css-manual.scss", ".el-date-picker { width: 100%; }", "R042", "manual-review"],
    ["fixable.vue", "<template><el-input /></template>", "R006", "fixable"],
  ];
  for (const [name, source, only, status] of cases) {
    const target = `src/${name}`;
    f.write(target, source);
    const cli = f.cli(["fix", "--only", only, "--target", target, "--output", "json", "--dry-run"]);
    const mcp = f.mcp("wl_ui_fix_dry_run", { only, target });
    assert.deepEqual(cli.preview, mcp.preview);
    assert.equal(cli.preview.status, status);
    assert.equal(cli.validationStatus, "unverified");
    assert.equal(mcp.validationStatus, "unverified");
    assert.equal(readFileSync(join(f.root, target), "utf8"), source);
    assert.equal(cli.snapshotId, null);
    assert.equal(mcp.snapshotId, null);
    if (status === "manual-review") assert.equal(cli.preview.manualIssues, 1);
    if (status === "fixable") assert.ok(cli.preview.plannedChanges > 0);
  }
});

test("原生主题与旧锁互斥，CLI 和 MCP 对路径与静态验收边界的判定一致", t => {
  const f = fixture(t);
  const setup = 'import { installDesignSystem } from "@agile-team/wl-skills-ui/theme"; installDesignSystem({theme:"base"});';
  for (const legacy of [false, true]) {
    f.write("src/main.ts", setup + (legacy ? 'import "@agile-team/wl-skills-ui/runtime/auto";' : ""));
    const cli = f.cli(["check", "--output", "json"]);
    const mcp = f.mcp("wl_ui_check");
    assert.deepEqual(cli.checks, mcp.checks);
    assert.equal(cli.runtimeLoadVerified, false);
    assert.equal(mcp.runtimeLoadVerified, false);
    assert.equal(cli.checks[0].ok, !legacy);
    assert.equal(cli.checks[1].status, "not-applicable");
    assert.equal(cli.checks[2].status, "not-applicable");
    assert.match(cli.checks[0].description, legacy ? /冲突/ : /base/);
    f.write("src/Color.vue", '<template><span style="color:#3157d5"></span></template>');
    const result = f.mcp("wl_ui_fix_dry_run", { only: "R017", target: "src/Color.vue" });
    assert.equal(result.preview.status, legacy ? "manual-review" : "fixable");
    assert.equal(result.preview.plannedChanges, legacy ? 0 : 1);
  }
});

test("基座接管后业务仍受约束，CLI 与 MCP 同步识别越权覆盖，移除后复验", t => {
  const f = fixture(t);
  f.write("package.json", JSON.stringify({ wlSkills:{ui:{themeRole:"child"}}, dependencies:{ vue:"3.5.0","element-plus":"2.2.6" } }));
  f.write("src/main.ts", 'import "./business.css";');
  f.write("src/business.css", ".item { --el-color-primary: #aabbcc; }");
  const run = () => f.cli(["check","--output","json"]).checks[0];
  const before = run();
  assert.equal(before.theme.role, "child");
  assert.equal(before.status,"failed");
  assert.equal(before.theme.findings[0].file,"src/business.css");
  assert.deepEqual(f.mcp("wl_ui_check").checks[0],before);
  const gate = spawnSync(process.execPath,[cli,"check","--fail-on-error"],{cwd:f.root,encoding:"utf8"});
  assert.equal(gate.status,1);
  assert.match(gate.stdout,/business.css:1/);
  f.write("src/business.css",".item { color:var(--wl-color-primary); }");
  assert.equal(run().status,"passed");
  assert.equal(f.mcp("wl_ui_check").checks[0].status,"passed");
});

test("MCP 指定组件库角色只验证组件，不强制引入应用级主题", t => {
  const f = fixture(t);
  f.write("src/theme.scss", "html .el-table--default th { height:36px }");
  const params = { role: "library", entry:"src/theme.scss" };
  const result = f.mcp("wl_ui_check", params);
  assert.equal(result.checks[0].status,"failed");
  f.write("src/theme.scss", "html .el-table--default th { height:var(--wl-table-header-height, 36px) }");
  assert.equal(f.mcp("wl_ui_check",params).checks[0].status,"passed");
});

test("联邦模块和其真实依赖按继承方约束检查，目录叫 example 也不会漏检或误扫未引用的示例", t => {
  const f = fixture(t);
  const remote = "src/views/example/style/index.vue";
  mkdirSync(join(f.root, "src/views/example/style"), { recursive:true });
  mkdirSync(join(f.root, "examples"));
  f.write("src/main.ts", 'import { installPlatformTheme } from "@agile-team/wl-skills-ui/theme"; installPlatformTheme()');
  f.write(remote, '<script setup lang="ts">import "../../../../examples/active";import {updateElementPlusTheme as paint} from "@jhlc/common-core/src/util/color";const change = () => paint("primary", color)</script>');
  const extra = 'import {installPlatformTheme} from "@agile-team/wl-skills-ui/theme";export const boot=()=>installPlatformTheme()';
  f.write("examples/active.ts", extra);
  f.write("examples/not-in-use.ts", extra);
  const check = () => f.cli(["check","--role","standalone","--output","json"]).checks[0];
  const before = check();
  assert.equal(before.status,"failed");
  assert.deepEqual(before.theme.findings.map(f => f.file).sort(), ["examples/active.ts",remote]);
  assert.deepEqual(f.mcp("wl_ui_check", { role:"standalone" }).checks[0],before);
  f.write("examples/active.ts", "export {}");
  f.write(remote, '<script setup lang="ts">import {getPlatformTheme} from "@agile-team/wl-skills-ui/theme"; const change = () => getPlatformTheme().setTheme("base")</script>');
  assert.equal(check().status,"passed");
});
