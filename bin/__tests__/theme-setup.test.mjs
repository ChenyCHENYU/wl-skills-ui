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

function enterprise(t) {
  const fixture = sample(t);
  const { root, write, run } = fixture;
  const read = file => readFileSync(join(root, file), "utf8");
  const pkg = JSON.parse(read("package.json"));
  write("package.json", JSON.stringify({ ...pkg, wlSkills: { ui: { profile: "native-element" }, test: { preserve: true } } }));
  mkdirSync(join(root, "wl-ui-themes"));
  write("wl-ui-themes/acme.json", JSON.stringify({ schema: 1, id: "acme", base: "base", tokens: { "color-primary": "#16685a" } }));
  return { ...fixture, read, config: () => JSON.parse(read("package.json")).wlSkills,
    status: () => JSON.parse(run("theme", "status", "--json")),
    check: () => JSON.parse(run("check", "--output", "json")).checks[0] };
}

test("首次交互只展示四个选项，组件库不选择主题，更多方式覆盖所有职责", async t => {
  const { root } = enterprise(t);
  const { promptTheme } = await import("../theme-setup.mjs");
  const lines = [];
  t.mock.method(console, "log", text => lines.push(text));
  const ask = (legacy, ...answers) => promptTheme(root, legacy, { question() {
    assert.ok(answers.length, "出现了额外的问题");
    return answers.shift();
  } });
  assert.deepEqual(await ask(false, "", ""), { role: "auto", theme: "walsin" });
  assert.match(lines[4], /更多方式/);
  assert.match(lines[5], /哪套设计/);
  assert.deepEqual(await ask(true, "", "2"), { role: "auto", theme: "base" });
  assert.deepEqual(await ask(false, "2", "3"), { role: "host", theme: "acme" });
  assert.deepEqual(await ask(false, "3"), { role: "library", theme: undefined });
  assert.deepEqual(await ask(false, "4", ""), { role: "child", theme: undefined });
  assert.deepEqual(await ask(true, "4", "", ""), { role: "legacy", theme: "walsin" });
  await assert.rejects(ask(false, "q"), /取消/);
});

test("企业主题绑定随工程保持，预览不落盘，重新初始化和更新不改品牌，显式切换只改托管代码", t => {
  const { page, html, run, read, check, config, status } = enterprise(t);
  const init = ["init", "--role", "host", "--theme", "acme"];
  const original = read("package.json");
  run(...init, "--dry-run");
  assert.equal(page(), html);
  assert.equal(read("package.json"), original);
  run(...init);
  assert.equal(config().test.preserve, true);
  assert.deepEqual(config().ui, { profile: "native-element", themeRole: "host", theme: "acme" });
  const module = () => read("src/wl-ui-theme.js");
  assert.match(module(), /\.\.\/wl-ui-themes\/acme\.json/);
  assert.match(module(), /allowedThemes: \["acme"\]/);
  assert.equal((page().match(/wl-ui-theme\.js/g) ?? []).length, 1);
  assert.equal(check().status, "passed");
  assert.equal(status().initial, "acme");
  assert.equal(status().runtime, "unverified");
  const first = module();
  run("update");
  run("init");
  run("theme", "use", "base", "--dry-run");
  assert.throws(() => run("init", "--theme", "base"), /theme use/);
  assert.throws(() => run("theme", "use", "other"), /未找到主题/);
  assert.equal(module(), first);
  assert.equal(config().ui.theme, "acme");
  run("theme", "use", "base");
  assert.equal(status().initial, "base");
  assert.doesNotMatch(module(), /acme/);
  assert.equal(config().ui.theme, "base");
  assert.equal(check().status, "passed");
  run("theme", "use", "acme");
  assert.equal(first, module());
  run("clean");
  assert.equal(page(), html);
  assert.throws(module, /ENOENT/);
});

test("静态托管入口可切换企业主题，手改与资源缺失不会回退或覆盖", t => {
  const { root, page, run, config, check, status, read, write } = enterprise(t);
  run("init");
  assert.equal(config().ui.theme, "walsin");
  run("theme", "use", "base");
  assert.match(page(), /dist\/themes\/base\.css/);
  run("theme", "use", "acme");
  assert.doesNotMatch(page(), /themes\/base\.css/);
  assert.equal(check().status, "passed");
  const path = "src/wl-ui-theme.js";
  const modified = read(path) + "// user change";
  write(path, modified);
  assert.throws(() => run("theme", "use", "walsin"), /托管入口/);
  assert.equal(config().ui.theme, "acme");
  assert.equal(read(path), modified);
  rmSync(join(root, "wl-ui-themes/acme.json"));
  assert.match(status().findings[0].message, /未找到主题/);
  assert.throws(() => run("update"), /未找到主题/);
  assert.equal(config().ui.theme, "acme");
});

test("继承方不注入主题，基座未接入的 JH 业务应用自动保留兼容层", t => {
  for (const role of ["library", "child"]) {
    const { run, page, html, config, check } = enterprise(t);
    run("init", "--role", role);
    assert.deepEqual(config().ui, { profile: "native-element", themeRole: role });
    assert.equal(page(), html);
    assert.equal(check().status, "passed");
    assert.throws(() => run("theme", "use", "base"), /基座/);
    run("update");
    assert.equal(page(), html);
  }
  for (const role of ["legacy", "auto"]) {
    const { run, read, check, write } = enterprise(t);
    write("package.json", JSON.stringify({ dependencies: { "@jhlc/common-core": "^3" } }));
    run("init", "--role", role);
    assert.match(read("src/wl-ui-theme.js"), /managed-jh\.scss/);
    assert.match(read("src/wl-ui-theme.js"), /themeLock: false/);
    assert.equal(check().status, "passed");
    run("theme", "use", "acme");
    assert.match(read("src/wl-ui-theme.js"), /managed-jh\.scss/);
    assert.equal(check().status, "passed");
  }
});

test("手写入口、重复装载、品牌引用错位与不一致的项目绑定都被拦截", t => {
  const project = sample(t, 'import "@agile-team/wl-skills-ui/theme/base.css";');
  assert.throws(() => project.run("init", "--role", "host", "--theme", "walsin"), /现有入口/);
  assert.equal(project.page(), project.html);
  const { run, read, write, check } = enterprise(t);
  run("init", "--role", "host", "--theme", "acme");
  write("src/main.ts", 'import "@agile-team/wl-skills-ui/theme/walsin.css";');
  assert.equal(check().status, "failed");
  assert.throws(() => run("theme", "use", "base"), /重复入口/);
  write("src/main.ts", "");
  const file = "src/wl-ui-theme.js";
  write(file, read(file).replace("../wl-ui-themes/", "../other/"));
  assert.equal(check().status, "failed");
  assert.ok(check().theme.findings.some(item => item.code === "THEME_ENTRY_BRAND"));
});

test("组件库和继承子应用保留既有业务入口，遇到旧主题拒绝叠加，无入口时提示如何验收", t => {
  for (const role of ["library", "child"]) {
    const { root, read, run, write, page, html } = enterprise(t);
    const entry = role === "library" ? "src/index.ts" : "src/main.ts";
    const original = 'import "@agile-team/wl-skills-ui/theme/base.css";';
    write(entry, original);
    const before = read("package.json");
    assert.throws(() => run("init", "--role", role), /原有主题入口/);
    assert.equal(read("package.json"), before);
    assert.equal(read(entry), original);
    assert.equal(page(), html);
    write(entry, "export const demo = true;");
    run("init", "--role", role);
    run("update");
    assert.equal(read(entry), "export const demo = true;");
    assert.equal(page(), html);
    rmSync(join(root, "index.html"));
    rmSync(join(root, "src"), { recursive: true });
    assert.match(run("init"), /check --entry/);
  }
});

test("显式升级静态托管入口为平台时保留原品牌并真正装载，手写入口不覆盖", t => {
  const { page, html, run, read, config, check } = enterprise(t);
  run("init", "--theme", "base");
  const sheet = page();
  assert.throws(() => run("check", "--role", "host", "--fail-on-error"));
  run("init", "--role", "host", "--dry-run");
  assert.equal(page(), sheet);
  assert.equal(config().ui.themeRole, undefined);
  run("init", "--role", "host");
  assert.equal(config().ui.themeRole, "host");
  assert.match(page(), /src\/wl-ui-theme\.js/);
  assert.doesNotMatch(page(), /themes\/base\.css/);
  assert.match(read("src/wl-ui-theme.js"), /role: "host", theme: "base"/);
  run("update");
  assert.equal(check().status, "passed");
  run("clean");
  assert.equal(page(), html);
  const manual = sample(t, 'import "@agile-team/wl-skills-ui/theme/base.css";');
  assert.throws(() => manual.run("init", "--role", "host"), /静态样式/);
  assert.equal(manual.page(), manual.html);
  const old = sample(t);
  old.run("init", "--profile", "legacy-jh-element");
  const previous = old.page();
  assert.throws(() => old.run("init", "--role", "host"), /兼容入口/);
  assert.equal(old.page(), previous);
});

test("平台允许列表遗漏当前主题时 CI 拦截，动态列表不冒充已验收", t => {
  const { run, read, write, check } = enterprise(t);
  run("init", "--role", "host");
  const file = "src/wl-ui-theme.js";
  const source = read(file);
  for (const list of ['["base"]', "[]", "loadAllowed()"]) {
    write(file, source.replace('["walsin"]', list));
    assert.equal(check().status, "failed");
    assert.throws(() => run("check", "--fail-on-error"));
  }
  write(file, source.replace('["walsin"]', '["base", "walsin"]'));
  assert.equal(check().status, "passed");
});

test("托管 HTML 丢失、角色被改、转为独立审计后都不允许 theme use 改写", t => {
  for (const problem of ["missing", "module", "role", "audit"]) {
    const { root, run, read, write } = enterprise(t);
    run("init", "--role", "host");
    const path = "src/wl-ui-theme.js";
    const before = read(path);
    if (problem === "missing") rmSync(join(root, "index.html"));
    else if (problem === "module") rmSync(join(root, path));
    else {
      const pkg = JSON.parse(read("package.json"));
      if (problem === "role") pkg.wlSkills.ui.themeRole = "legacy";
      else pkg.wlSkills.ui.profile = "robot-admin";
      write("package.json", JSON.stringify(pkg));
    }
    const recorded = read("package.json");
    assert.throws(() => run("theme", "use", "base"), /入口|静态审计/);
    if (problem === "module") assert.throws(() => read(path), /ENOENT/);
    else assert.equal(read(path), before);
    assert.equal(read("package.json"), recorded);
  }
});

test("独立指定品牌的联邦入口不被单项目切换带偏，共享同一入口才可切换", t => {
  const { root, check, run, write, config } = enterprise(t);
  run("init", "--role", "auto");
  mkdirSync(join(root, "src/views/orders/style"), { recursive: true });
  const remote = "src/views/orders/style/index.vue";
  write(remote, '<script>import "@agile-team/wl-skills-ui/theme/walsin.css";</script>');
  assert.throws(() => run("theme", "use", "base"), /联邦模块/);
  assert.equal(config().ui.theme, "walsin");
  write(remote, '<script>import "@/wl-ui-theme.js";</script>');
  run("theme", "use", "base");
  assert.equal(check().status, "passed");
});
