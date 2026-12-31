import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { inspectThemeEntries, themeDiagnosis } from "../../scanner/theme-entry.mjs";

function sample(t, source = "") {
  const root = mkdtempSync(join(tmpdir(), "wl-setup-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const html = "<html><head></head><body>test</body></html>\n";
  const write = (file, text) => writeFileSync(join(root, file), text);
  const page = () => readFileSync(join(root, "index.html"), "utf8");
  mkdirSync(join(root, "src"));
  write("src/main.ts", source);
  write("index.html", html);
  write("package.json", JSON.stringify({ name: "fixture", dependencies: { vue: "^3.5.0", "element-plus": "^2.9.0" } }));
  const run = (...args) => execFileSync(process.execPath, [resolve(import.meta.dirname, "../wl-ui.js"), ...args], { cwd: root, encoding: "utf8" });
  return { root, html, page, run, write };
}

test("全新工程默认主题一次接入、重复更新和 clean 归属不丢失", t => {
  const { root, html, page, run } = sample(t);
  run("init", "--dry-run");
  assert.equal(page(), html);
  run("init");
  const first = page();
  assert.match(first, /dist\/themes\/walsin\.css/);
  assert.equal(themeDiagnosis(inspectThemeEntries(root)).ok, true);
  run("update");
  assert.equal(page(), first);
  run("clean");
  assert.equal(page(), html);
});

test("基座已装载、动态来源未确认时都不追加华新主题", t => {
  for (const id of ["'base'", "clientTheme"]) {
    const bootstrap = `import {installDesignSystem} from "@agile-team/wl-skills-ui/theme"; installDesignSystem({theme:${id}})`;
    const { run, page, html } = sample(t, bootstrap);
    assert.match(run("init"), /跳过旧版令牌/);
    run("update");
    assert.equal(page(), html);
  }
});

test("明确选择历史预设时不改变入口", t => {
  const { run, page } = sample(t);
  run("init", "--profile", "legacy-jh-element");
  assert.match(page(), /design\/tokens\/base\.css/);
  assert.doesNotMatch(page(), /dist\/themes/);
});

test("继承基座的子应用更新宿主时不追加样式，显式重新初始化可独立接入", t => {
  const { run, page, html } = sample(t);
  run("init", "--skills-only");
  run("update");
  run("update");
  assert.equal(page(), html);
  run("init");
  assert.match(page(), /dist\/themes\/walsin\.css/);
  run("update");
  run("clean");
  assert.equal(page(), html);
});

test("未绑定的工程单独调用更新不会意外注入历史主题", t => {
  const { run, page, html } = sample(t);
  run("update");
  assert.equal(page(), html);
  run("init");
  assert.match(page(), /dist\/themes\/walsin\.css/);
});

test("AG Grid 依赖保留检查能力，不据此安装或推荐历史兼容皮肤", t => {
  const { page, run, write } = sample(t);
  write("package.json", JSON.stringify({ dependencies: { "ag-grid-vue3": "^34", "element-plus": "^2" } }));
  const log = run("init");
  assert.match(log, /AG Grid/);
  assert.doesNotMatch(log, /--profile legacy-jh-ag|styles\/presets\/legacy-jh-ag/);
  assert.match(page(), /dist\/themes\/walsin\.css/);
  assert.doesNotMatch(page(), /design\/tokens/);
  const route = JSON.parse(run("route", "检查 AG Grid 选择列", "--target", "src", "--json"));
  assert.equal(route.profile, "legacy-jh-ag");
  const before = page();
  run("update");
  assert.equal(page(), before);
});

test("原生 Element 通过参数、mode 和项目配置首次接入使用同一华新原生主题", t => {
  for (const args of [["--profile", "native-element"], ["--mode", "native"], []]) {
    const { page, run, write } = sample(t);
    if (!args.length) write("package.json", JSON.stringify({ wlSkills: { ui: { profile: "native-element" } } }));
    run("init", ...args);
    assert.match(page(), /dist\/themes\/walsin\.css/);
    const first = page();
    run("update");
    assert.equal(page(), first);
  }
});

test("明确的 JH 依赖和 Kit 公司预设沿用华新，Robot_Admin 只审计", t => {
  for (const pkg of [
    { dependencies: { "@jhlc/common-core": "^3", "ag-grid-vue3": "^34" } },
    { wlSkills: { kit: { profile: "wl-jh" } } },
    { wlSkills: { kit: { profile: "wl-jh" } }, dependencies: { "ag-grid-community": "^34" } },
  ]) {
    const { page, run, write } = sample(t);
    write("package.json", JSON.stringify(pkg));
    run("init");
    assert.match(page(), /design\/tokens\/base\.css/);
    assert.doesNotMatch(page(), /dist\/themes/);
  }
  const { page, run, write, html } = sample(t);
  write("package.json", JSON.stringify({ wlSkills: { kit: { profile: "robot-admin" } } }));
  run("init");
  assert.equal(page(), html);
});

test("已使用华新令牌的原生和纯 AG 工程升级不换肤", t => {
  for (const dependencies of [{ "element-plus": "^2" }, { "ag-grid-community": "^34" }]) {
    const { page, run, write } = sample(t);
    write("package.json", JSON.stringify({ dependencies }));
    const old = '<html><head><link rel="stylesheet" href="/node_modules/@agile-team/wl-skills-ui/design/tokens/base.css"></head></html>';
    write("index.html", old);
    run("update");
    run("init");
    assert.equal(page(), old);
  }
});

test("企业模板绑定角色后 init 和 update 不会因 JH 依赖注入兼容全局样式", t => {
  for (const themeRole of ["child", "host", "standalone", "library", "scoped"]) {
    const {run,write,page,html} = sample(t);
    write("package.json", JSON.stringify({name:"fixture",wlSkills:{ui:{themeRole}},dependencies:{"@jhlc/common-core":"3.1.0"}}));
    assert.match(run("init"), /主题职责/);
    run("update");
    assert.equal(page(),html);
  }
});

test("标准版显式选用，更新与重新初始化不换肤，CI 预期不一致时返回失败", t => {
  const { run, page } = sample(t);
  run("init", "--theme", "base");
  assert.match(page(), /dist\/themes\/base\.css/);
  const before = page();
  run("update");
  run("init");
  assert.equal(page(), before);
  const check = theme => JSON.parse(run("check", "--theme", theme, "--output", "json")).checks[0];
  assert.equal(check("base").theme.initial, "base");
  assert.equal(check("base").status, "passed");
  assert.equal(check("walsin").status, "failed");
  assert.throws(() => run("check", "--theme", "walsin", "--fail-on-error"));
});

test("依赖 JH 时更新不补写旧皮肤，间接引入的主题保留",t => {
  const jh = sample(t);
  jh.write("package.json", JSON.stringify({dependencies:{"@jhlc/common-core":"3"}}));
  jh.run("update");
  assert.equal(jh.page(),jh.html);
  const indirect = sample(t, 'import "./appearance";');
  indirect.write("src/appearance.ts",'import "@agile-team/wl-skills-ui/theme/base.css";');
  indirect.run("init");
  assert.equal(indirect.page(),indirect.html);
});
