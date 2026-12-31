import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, symlinkSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const repo = resolve(import.meta.dirname, "../..");
const cli = join(repo, "bin/wl-ui.js");
const manifestPath = ".wl-skills/state/ui/manifest.json";
const roots = [];
function fixture(metadata = { name: "fixture", private: true }) {
  const root = mkdtempSync(join(tmpdir(), "ui-compact-")); roots.push(root);
  if (metadata) writeFileSync(join(root, "package.json"), JSON.stringify(metadata));
  return root;
}
function run(root, args, expected = 0, preload) {
  const result = spawnSync(process.execPath, [...(preload ? ["--require", preload] : []), cli, ...args, "--project", root], { cwd: root, encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, expected, result.stderr || result.stdout);
  return result;
}
function manifest(root) { return JSON.parse(readFileSync(join(root, manifestPath), "utf8")); }
function tree(root, prefix = "") {
  const files = {};
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(files, tree(root, rel));
    else files[rel] = readFileSync(join(root, rel)).toString("base64");
  }
  return files;
}
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

test("compact 默认只为 Codex 配置 MCP，无本地依赖时提示待安装而不声称已连接", () => {
  const root = fixture({ name: "fixture", private: true, wlSkills: { custom: { keep: true } } });
  const init = run(root, ["init", "--skills-only"]);
  assert.deepEqual(Object.keys(tree(root)).sort(), [".agents/skills/wl-skills-ui/SKILL.md", manifestPath, ".wl-skills/state/.gitignore", "AGENTS.md", ".codex/config.toml", "package.json"].sort());
  const metadata = JSON.parse(readFileSync(join(root, "package.json")));
  assert.deepEqual(metadata.wlSkills, { custom: { keep: true }, schemaVersion: 1, integration: "compact", hosts: ["codex"] });
  assert.ok(Buffer.byteLength(readFileSync(join(root, "AGENTS.md"))) < 1400);
  assert.equal(existsSync(join(root, ".mcp.json")), false);
  assert.equal(manifest(root).integration, "compact");
  for (const result of [init, run(root, ["doctor"])]) {
    assert.match(result.stdout, /MCP codex.*runtime-missing.*连接未验证/);
    assert.doesNotMatch(result.stdout, /✔ MCP/);
  }
});

test("显式停用在无参更新中保留，恢复后新增宿主也能直接接入", () => {
  const root = fixture();
  run(root, ["init", "--no-mcp", "--skills-only"]);
  const update = run(root, ["update", "--skills-only"]);
  assert.equal(manifest(root).mcp, false);
  assert.equal(existsSync(join(root, ".codex")), false);
  assert.match(update.stdout, /wl-ui update --mcp/);
  run(root, ["update", "--mcp", "--skills-only"]);
  run(root, ["update", "--hosts", "codex,gemini", "--skills-only"]);
  assert.deepEqual(Object.keys(manifest(root).managedMcp.records).sort(), [".codex/config.toml", ".gemini/settings.json"]);
  const metadata = JSON.parse(readFileSync(join(root, "package.json")));
  assert.equal(metadata.wlSkills.mcpHosts, undefined);
  metadata.wlSkills.mcpHosts = [];
  writeFileSync(join(root, "package.json"), JSON.stringify(metadata));
  run(root, ["update", "--skills-only"]);
  assert.deepEqual(manifest(root).managedMcp.records, {});
  assert.equal(existsSync(join(root, ".codex")), false);
  assert.equal(existsSync(join(root, ".gemini")), false);
  assert.match(run(root, ["doctor"]).stdout, /codex, gemini 未列入 wlSkills.mcpHosts/);
});

test("错误或冲突的停用参数不会误开启服务", () => {
  const root = fixture();
  const before = tree(root);
  for (const flags of [["--no-mpc"], ["--mcp=false"], ["--mcp", "false"], ["--mcp", "--no-mcp"]]) {
    assert.match(run(root, ["init", ...flags], 1).stderr, /--no-mcp/);
    assert.deepEqual(tree(root), before);
  }
});

test("配置和显式 hosts 决定入口，目录不扩大宿主选择，三种主流宿主共用一个技能", () => {
  const root = fixture({ name: "fixture", wlSkills: { hosts: ["claude"] } });
  mkdirSync(join(root, ".cursor")); mkdirSync(join(root, ".kiro"));
  run(root, ["init", "--skills-only"]);
  assert.ok(existsSync(join(root, ".claude/skills/wl-skills-ui/SKILL.md")));
  assert.equal(existsSync(join(root, ".agents")), false);
  run(root, ["update", "--skills-only"]);
  assert.deepEqual(manifest(root).hosts, ["claude"]);
  run(root, ["update", "--hosts", "codex,zcode,kilo", "--editor", "claude-code", "--skills-only"]);
  assert.deepEqual(manifest(root).hosts, ["codex", "zcode", "kilo"]);
  assert.equal(existsSync(join(root, ".claude/skills/wl-skills-ui/SKILL.md")), false);
  assert.deepEqual(Object.keys(manifest(root).files).sort(), [".agents/skills/wl-skills-ui/SKILL.md", "AGENTS.md", ".codex/config.toml", ".zcode/config.json", ".kilo/kilo.jsonc"].sort());
  assert.equal(existsSync(join(root, ".mcp.json")), false);
  assert.equal(existsSync(join(root, ".cursor/rules")), false);
});

test("旧清单迁移仅退休未修改贡献，保留用户规则与外来 Markdown 字节", () => {
  const root = fixture();
  run(root, ["init", "--editor", "cursor,agents-generic", "--integration", "expanded", "--skills-only", "--mcp"]);
  const keep = ".cursor/rules/element-el-table.mdc";
  const remove = ".cursor/rules/element-el-form.mdc";
  const customized = `${readFileSync(join(root, keep), "utf8")}\nUser business rule.\n`;
  writeFileSync(join(root, keep), customized);
  const outside = "\r\n<!-- wl-skills-kit:begin -->\r\nTeam rule.  \r\n<!-- wl-skills-kit:end -->\r\n";
  writeFileSync(join(root, "AGENTS.md"), readFileSync(join(root, "AGENTS.md"), "utf8") + outside);
  writeFileSync(join(root, ".wl-skills-ui-manifest.json"), readFileSync(join(root, manifestPath)));
  rmSync(join(root, manifestPath));
  const metadata = JSON.parse(readFileSync(join(root, "package.json"))); delete metadata.wlSkills;
  writeFileSync(join(root, "package.json"), JSON.stringify(metadata));
  run(root, ["update", "--hosts", "codex", "--integration", "compact", "--no-mcp", "--skills-only"]);
  assert.equal(existsSync(join(root, ".wl-skills-ui-manifest.json")), false);
  assert.equal(existsSync(join(root, remove)), false);
  assert.equal(readFileSync(join(root, keep), "utf8"), customized);
  assert.ok(readFileSync(join(root, "AGENTS.md"), "utf8").endsWith(outside));
  assert.ok(manifest(root).files[keep], "保留原始基线，后续 clean 无权删除用户修改");
  run(root, ["clean"]);
  assert.equal(readFileSync(join(root, keep), "utf8"), customized);
  assert.equal(readFileSync(join(root, "AGENTS.md"), "utf8"), outside);
});

test("Devin expanded 复用原生入口，升级只移除安装清单中未修改的旧 Windsurf 规则", () => {
  const root = fixture();
  run(root, ["init", "--editor", "windsurf,cursor", "--integration", "expanded", "--skills-only"]);
  const gateway = ".agents/skills/wl-skills-ui/SKILL.md";
  const cursor = ".cursor/rules/element-el-form.mdc";
  const legacyDir = ".windsurf/rules";
  assert.deepEqual(manifest(root).hosts, ["devin", "cursor"]);
  assert.ok(existsSync(join(root, gateway)));
  assert.ok(existsSync(join(root, cursor)));
  assert.equal(existsSync(join(root, legacyDir)), false);

  mkdirSync(join(root, legacyDir), { recursive: true });
  const old = manifest(root);
  const generated = "# 旧版生成的技能副本\n";
  const expectedHash = createHash("sha256").update(generated).digest("hex");
  const unchanged = `${legacyDir}/element-el-form.md`;
  const modified = `${legacyDir}/element-el-table.md`;
  const foreign = `${legacyDir}/team-rule.md`;
  old.files[unchanged] = expectedHash;
  old.files[modified] = expectedHash;
  writeFileSync(join(root, manifestPath), JSON.stringify(old));
  writeFileSync(join(root, unchanged), generated);
  writeFileSync(join(root, modified), generated + "团队补充\n");
  writeFileSync(join(root, foreign), "团队原生规则\n");

  const before = tree(root);
  const dryRun = run(root, ["update", "--skills-only", "--dry-run"]);
  assert.match(dryRun.stdout, /删除 \.windsurf\/rules\/element-el-form\.md/);
  assert.deepEqual(tree(root), before);
  run(root, ["update", "--skills-only"]);
  assert.equal(existsSync(join(root, unchanged)), false);
  assert.equal(readFileSync(join(root, modified), "utf8"), generated + "团队补充\n");
  assert.equal(readFileSync(join(root, foreign), "utf8"), "团队原生规则\n");
  assert.deepEqual(readdirSync(join(root, legacyDir)).sort(), ["element-el-table.md", "team-rule.md"]);
  assert.equal(manifest(root).files[modified], expectedHash);
  assert.ok(existsSync(join(root, gateway)));
  assert.ok(existsSync(join(root, cursor)));
});

test("同版本更新仍按配置迁移，dry-run 不改任何字节", () => {
  const root = fixture();
  run(root, ["init", "--hosts", "claude", "--skills-only"]);
  const metadata = JSON.parse(readFileSync(join(root, "package.json"))); metadata.wlSkills.packages.ui.hosts = ["codex"];
  writeFileSync(join(root, "package.json"), JSON.stringify(metadata));
  const before = tree(root);
  const preview = run(root, ["update", "--dry-run", "--skills-only"]);
  assert.match(preview.stdout, /MCP write.*\.codex\/config\.toml/);
  assert.doesNotMatch(preview.stdout, /已安装能力|✔ MCP|✅ wl-ui update 完成/);
  assert.deepEqual(tree(root), before);
  run(root, ["update", "--skills-only"]);
  assert.ok(existsSync(join(root, ".agents/skills/wl-skills-ui/SKILL.md")));
  assert.equal(existsSync(join(root, ".claude/skills/wl-skills-ui/SKILL.md")), false);
});

test("迁移末尾写入失败时恢复已退休文件、配置、入口与旧清单", () => {
  const root = fixture();
  run(root, ["init", "--editor", "cursor", "--integration", "expanded", "--skills-only"]);
  const preload = join(root, "inject.cjs");
  writeFileSync(preload, `const fs = require('node:fs'); const open = fs.openSync; const write = fs.writeFileSync; const descriptors = new Set();
fs.openSync = function(file, ...args) { const fd = open(file, ...args); if (String(file).includes('.manifest.json.wl-skills-')) descriptors.add(fd); return fd; };
fs.writeFileSync = function(file, ...args) { if (descriptors.has(file)) throw new Error('Injected final manifest failure'); return write(file, ...args); };`);
  const before = tree(root);
  const result = run(root, ["update", "--hosts", "codex", "--integration", "compact", "--skills-only"], 1, preload);
  assert.match(result.stderr, /Injected final manifest failure/);
  assert.deepEqual(tree(root), before);
});

test("MCP 默认接入与显式关闭，只移除本包节点并保留外来 JSONC", () => {
  const root = fixture();
  writeFileSync(join(root, ".mcp.json"), '{\n// Team connection\n"mcpServers":{"team":{"command":"team"}}\n}\n');
  run(root, ["init", "--hosts", "claude", "--skills-only"]);
  assert.match(readFileSync(join(root, ".mcp.json"), "utf8"), /wl-skills-ui/);
  run(root, ["update", "--no-mcp", "--skills-only"]);
  const text = readFileSync(join(root, ".mcp.json"), "utf8");
  assert.match(text, /Team connection/); assert.match(text, /"team"/); assert.doesNotMatch(text, /wl-skills-ui/);
});

test("无 package.json 项目复用统一配置目录，非法配置和越界链接零写入", () => {
  const root = fixture(null);
  run(root, ["init", "--skills-only"]);
  assert.ok(existsSync(join(root, ".wl-skills/config.json")));
  assert.equal(existsSync(join(root, "package.json")), false);
  const invalid = fixture({ name: "invalid", wlSkills: { hosts: ["glm"] } });
  const before = tree(invalid);
  run(invalid, ["init", "--skills-only"], 1);
  assert.deepEqual(tree(invalid), before);
  const blocked = fixture(); const outside = fixture();
  symlinkSync(outside, join(blocked, ".agents"), "dir");
  run(blocked, ["init", "--skills-only"], 2);
  assert.deepEqual(readdirSync(outside), ["package.json"]);
});

test("compact 实际依赖的任务、扫描、状态保留真实包版本与统一证据路径", () => {
  const pkg = JSON.parse(readFileSync(join(repo, "package.json")));
  const root = fixture({ name: "runtime-fixture", devDependencies: { [pkg.name]: pkg.version, vue: "^3.4.0" } });
  mkdirSync(join(root, "node_modules/@agile-team"), { recursive: true });
  symlinkSync(repo, join(root, "node_modules", pkg.name), "dir");
  const source = "src/index.vue"; mkdirSync(dirname(join(root, source)), { recursive: true });
  writeFileSync(join(root, source), '<template><div class="example">Example</div></template>\n<style scoped>.example { display: block; }</style>\n');
  run(root, ["init", "--skills-only"]);
  const task = JSON.parse(run(root, ["task", "检查当前 Vue 代码", "--target", source, "--run-id", "compact-runtime", "--json"]).stdout);
  assert.equal(task.ready, true); assert.equal(task.notice.runtime.status, "aligned");
  run(root, ["scan", "--target", source, "--run-id", "compact-runtime", "--output", "json"]);
  const status = JSON.parse(run(root, ["status", "--run-id", "compact-runtime", "--json"]).stdout);
  assert.equal(status.executionStatus, "completed");
  assert.equal(status.stale, false);
  run(root, ["update", "--skills-only"]);
  const refreshed = JSON.parse(run(root, ["status", "--run-id", "compact-runtime", "--json"]).stdout);
  assert.equal(refreshed.stale, false);
  assert.equal(refreshed.validationStatus, status.validationStatus);
  assert.ok(existsSync(join(root, ".wl-skills/state/ui/runs/compact-runtime")));
  assert.equal(existsSync(join(root, ".wl-skills-ui")), false);
});

test("新清单存在时不接管并存的未知旧清单", () => {
  const root = fixture();
  run(root, ["init", "--skills-only"]);
  const legacy = join(root, ".wl-skills-ui-manifest.json");
  const foreign = '{"projectNote":"user migration notes"}\n';
  writeFileSync(legacy, foreign);
  run(root, ["update", "--skills-only"]);
  assert.equal(readFileSync(legacy, "utf8"), foreign);
  run(root, ["clean"]);
  assert.equal(readFileSync(legacy, "utf8"), foreign);
});

test("重复更新不重写原生入口、共享说明、MCP 或任务证据清单", () => {
  const root = fixture();
  const options = ["--hosts", "codex", "--mcp", "--skills-only"];
  run(root, ["init", ...options]);
  const files = [".agents/skills/wl-skills-ui/SKILL.md", "AGENTS.md", ".codex/config.toml", manifestPath];
  for (const file of files) utimesSync(join(root, file), 1700000000, 1700000000);
  const before = tree(root);
  const result = run(root, ["update", ...options]);
  assert.doesNotMatch(result.stdout, /✔ 写入 (托管区块 )?(?:\.agents|AGENTS\.md)/);
  assert.deepEqual(tree(root), before);
  for (const file of files) assert.equal(statSync(join(root, file)).mtimeMs, 1700000000000, file);
  run(root, ["clean"]);
  assert.equal(existsSync(join(root, ".agents")), false);
  assert.equal(existsSync(join(root, ".codex")), false);
});

test("切换宿主或清理只回收自行创建的空目录，保留预存目录、团队文件和同级技能", () => {
  const root = fixture();
  mkdirSync(join(root, ".claude/skills"), { recursive: true });
  mkdirSync(join(root, ".codex"));
  run(root, ["init", "--hosts", "claude", "--skills-only"]);
  run(root, ["update", "--hosts", "codex", "--mcp", "--skills-only"]);
  assert.deepEqual(readdirSync(join(root, ".claude/skills")), []);
  writeFileSync(join(root, ".agents/skills/team.md"), "shared");
  run(root, ["clean", "--dry-run"]);
  assert.ok(existsSync(join(root, ".agents/skills/wl-skills-ui/SKILL.md")));
  run(root, ["clean"]);
  assert.deepEqual(readdirSync(join(root, ".agents/skills")), ["team.md"]);
  assert.deepEqual(readdirSync(join(root, ".codex")), []);
});

test("无目录来源记录的旧清单只移除受管文件", () => {
  const root = fixture();
  run(root, ["init", "--hosts", "codex", "--skills-only"]);
  const old = manifest(root);
  delete old.createdDirs;
  writeFileSync(join(root, manifestPath), JSON.stringify(old));
  run(root, ["clean"]);
  assert.deepEqual(readdirSync(join(root, ".agents/skills/wl-skills-ui")), []);
});

test("启用 Gemini MCP 时共用发现目录，项目的禁用列表与规则文件原样保留", () => {
  const root = fixture({name:"fixture",wlSkills:{hosts:["codex","gemini","copilot"],mcpHosts:["gemini"]}});
  mkdirSync(join(root,".gemini"));
  const settings = join(root,".gemini/settings.json");
  const team = '{\n  "skills": {"disabled": ["other"]}\n}\n';
  writeFileSync(settings,team);
  run(root,["init","--skills-only"]);
  assert.equal(existsSync(join(root,".github/copilot-instructions.md")),false);
  assert.equal(existsSync(join(root,".codex")),false);
  assert.equal(existsSync(join(root,"GEMINI.md")),false);
  assert.equal(existsSync(join(root,".gemini/skills")),false);
  assert.ok(JSON.parse(readFileSync(settings,"utf8")).mcpServers["wl-skills-ui"]);
  run(root,["clean"]);
  assert.equal(readFileSync(settings,"utf8"),team);
});
