import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { collectChangedVueFiles } from "../changed.mjs";
import { scanProject } from "../engine.mjs";
import { runFix } from "../fix.mjs";

const repo = resolve(import.meta.dirname, "../..");
const source = '<template><div style="color:#1890ff" /></template>';
const child = "src/robot";
const childPage = child + "/src/Page.vue";
const own = "src/Page.vue";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "wl-ui-nested-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(name, text) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  put("package.json", JSON.stringify({ dependencies: { vue: "3", "@agile-team/wl-skills-ui": "*" } }));
  put(child + "/package.json", JSON.stringify({ wlSkills: { kit: { profile: "robot-admin" } } }));
  put(childPage, source);
  put(own, source);
  const scan = options => scanProject({ projectRoot: root, target: "src", profile: "legacy-jh-ag", only: "R017", ...options });
  const fix = (target, options) => runFix({
    projectRoot: root, target: join(root, target), profile: "legacy-jh-ag", only: new Set(["R017"]), ...options,
  });
  return { root, put, scan, fix };
}

test("全量扫描、预演和应用只处理所属项目，跳过独立子项目及其符号链接", t => {
  const { root, put, scan, fix } = fixture(t);
  put("src/mobile/.wl-skills-scope.json", '{"schemaVersion":1,"projectType":"mobile"}');
  put("src/mobile/Mobile.vue", source);
  symlinkSync(join(root, childPage), join(root, "src/Alias.vue"));
  symlinkSync(root, join(root, "src/Root.vue"), "dir");
  const result = scan();
  assert.deepEqual(result.checkedFiles, [own]);
  assert.deepEqual(result.issues.map(issue => issue.file), [own]);
  assert.equal(result.parsing.separatedProjects.count, 2);
  assert.deepEqual(result.parsing.separatedProjects.samples, ["src/mobile", child]);
  assert.match(result.parsing.warnings.join(" "), /已跳过 2 个独立项目/);
  const preview = fix("src", { dryRun: true });
  assert.equal(preview.totalChanges, 1);
  assert.deepEqual(preview.separatedProjects, result.parsing.separatedProjects);
  const applied = fix("src", { expectedPlanHash: preview.planHash });
  assert.deepEqual(applied.separatedProjects, preview.separatedProjects);
  assert.match(readFileSync(join(root, own), "utf8"), /--el-color-primary/);
  for (const path of [childPage, "src/mobile/Mobile.vue"]) assert.equal(readFileSync(join(root, path), "utf8"), source);
});

test("显式跨项目的目录、正向及反向链接提示换根，不创建修复计划", t => {
  const { root, put, scan, fix } = fixture(t);
  symlinkSync(join(root, childPage), join(root, "src/Alias.vue"));
  symlinkSync(join(root, own), join(root, child, "Back.vue"));
  symlinkSync(join(root, child), join(root, "src/linked"), "dir");
  for (const target of [child, childPage, "src/Alias.vue", child + "/Back.vue", "src/linked/src/Page.vue"]) {
    const message = /独立项目「src\/robot」.*切换.*项目根目录/;
    assert.throws(() => scan({ target }), message);
    assert.throws(() => scan({ target, changedOnly: true }), message);
    assert.throws(() => fix(target, { dryRun: true }), message);
    assert.throws(() => fix(target), message);
  }
  put(child + "/demo/package.json", "{}");
  put(child + "/demo/App.vue", source);
  assert.throws(() => scan({ target: child + "/demo/App.vue" }), /独立项目「src\/robot\/demo」/);
  for (const file of [own, childPage]) assert.equal(readFileSync(join(root, file), "utf8"), source);
});

test("预演后子目录成为独立工程，旧计划不能写入新边界", t => {
  const { root, put, fix } = fixture(t);
  put("src/new/Before.vue", source);
  const preview = fix("src", { dryRun: true });
  assert.equal(preview.totalChanges, 2);
  put("src/new/package.json", "{}");
  assert.throws(() => fix("src", { expectedPlanHash: preview.planHash }), /修复计划已变化/);
  assert.equal(readFileSync(join(root, "src/new/Before.vue"), "utf8"), source);
});

test("页面间接引用独立工程样式及其别名时只记录待核验，不读取样式", t => {
  const { root, put, scan } = fixture(t);
  put(own, source + '<style src="./base.scss"></style><script setup>import "./alias.scss"</script>');
  put("src/base.scss", '@use "./robot/src/Foreign";');
  put(child + "/src/Foreign.scss", ".el-date-picker { width:100%; }");
  symlinkSync(join(root, child, "src/Foreign.scss"), join(root, "src/alias.scss"));
  const result = scan({ target: own, only: "R042,R046" });
  assert.deepEqual(result.checkedFiles, [own, "src/base.scss"]);
  assert.equal(result.parsing.unresolvedStyles.count, 2);
  assert.deepEqual(result.parsing.separatedProjects.samples, [child]);
  assert.deepEqual(result.issues, []);
});

test("增量扫描跳过子项目的变更和删除，追踪样式只归属本项目，切换子根仍能找到改动", t => {
  const { root, put, scan } = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: root });
  const shared = "src/base.scss";
  const deleted = child + "/src/removed.scss";
  put(own, source + '<style src="./base.scss"></style>');
  put(childPage, source + '<style src="../../base.scss"></style>');
  put(shared, ".local {}");
  put(deleted, ".removed {}");
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=wl-ui-test", "-c", "user.email=wl-ui@example.invalid", "commit", "-qm", "fixture");
  put(childPage, source + '<style scoped src="../../base.scss"></style>');
  put(child + "/src/New.vue", source);
  put(child + "/src/New.scss", ".new {}");
  unlinkSync(join(root, deleted));
  const changed = scan({ changedOnly: true, only: "R046" });
  assert.equal(changed.changed.files, 0);
  assert.equal(changed.changed.layoutImpact, undefined);
  assert.deepEqual(changed.parsing.separatedProjects.samples, [child]);
  const nested = collectChangedVueFiles({ projectRoot: join(root, child), targetDir: join(root, child, "src") });
  assert.deepEqual([...nested.files].sort(), [join(root, child, "src/New.vue"), join(root, childPage)]);
  put(shared, ".local { height:100%; }");
  const result = scan({ changedOnly: true, only: "R046" });
  assert.deepEqual(result.changed.layoutImpact.pages, [own]);
  assert.deepEqual(result.changed.layoutImpact.unresolvedStyles, []);
  assert.deepEqual(result.checkedFiles.sort(), [own, shared]);
  // CLI 的 --changed 单独调用 scanFiles，也必须保留过滤时发现的项目。
  mkdirSync(join(root, "node_modules/@agile-team"), { recursive: true });
  symlinkSync(repo, join(root, "node_modules/@agile-team/wl-skills-ui"), "dir");
  put(own, source);
  const cli = JSON.parse(execFileSync(process.execPath, [
    join(repo, "bin/wl-ui.js"), "scan", "--changed", "--target", "src", "--only", "R017", "--output", "json",
  ], { cwd: root, stdio: ["ignore", "pipe", "pipe"] }));
  assert.deepEqual(cli.parsing.separatedProjects.samples, [child]);
  assert.deepEqual(cli.issues.map(issue => issue.file), [own]);
});
