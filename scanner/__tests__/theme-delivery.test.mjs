import { OLD_PACKAGE } from "../theme-entry.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkIntegration } from "../integration.mjs";
import { resolveProjectProfile } from "../../standards/profiles-loader.mjs";
import { scanProject } from "../engine.mjs";
import { runFix } from "../fix.mjs";

const pkg = "@agile-team/wl-skills-ui";
const loader = `import { installDesignSystem as apply } from "${pkg}/theme";`;
const initiative = `${loader} export const ui = apply();`;
const sheet = id => `import "${pkg}/theme/${id}.css";`;
const legacy = `import "${pkg}/runtime/auto";`;
const src = "src/main.ts";

function fixture(t) {
  const projectRoot = mkdtempSync(join(tmpdir(), "wl-theme-test-"));
  t.after(() => rmSync(projectRoot, { recursive: true, force: true }));
  const page = join(projectRoot, "src/page.vue");
  const put = (name, content) => {
    const path = join(projectRoot, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  };
  put("package.json", JSON.stringify({ dependencies: { vue: "^3.5.0", "element-plus": "^2.7.0" } }));
  const options = { projectRoot, profile: "native-element", target: page };
  const rules = ["R016", "R017", "R018"];
  return {
    put,
    page: text => put("src/page.vue", text),
    text: () => readFileSync(page, "utf8"),
    scan: () => scanProject({ ...options, only: rules.join(",") }).issues,
    fix: (args = {}) => runFix({ ...options, only: new Set(rules), ...args }),
    check: () => checkIntegration(projectRoot, resolveProjectProfile(options)).slice(0, 3),
  };
}

test("原生路径支持命名别名、命名空间、CSS、JS 和 SCSS 等入口", t => {
  const f = fixture(t);
  for (const [file, source, name] of [
    [src, initiative, "walsin"],
    [src, `import * as api from "${pkg}/theme"; api.installDesignSystem({theme:"walsin"})`, "walsin"],
    [src, sheet("base"), "base"],
    ["index.html", `<link rel="stylesheet" href="/node_modules/${pkg}/dist/themes/walsin.css?v=1">`, "walsin"],
    ["src/main.scss", `@use "${pkg}/theme/base.css";`, "base"],
  ]) {
    f.put(file, source);
    const [tokens, styles, runtime] = f.check();
    assert.match(tokens.description, new RegExp(name));
    assert.equal(tokens.ok, true);
    assert.deepEqual([styles.status, runtime.status], ["not-applicable", "not-applicable"]);
    f.put(file, "");
  }
});

test("当前 SCSS 预设已经自带旧令牌，无需重复修改 index.html", t => {
  const f = fixture(t);
  f.put(src, `import "${pkg}/runtime/profiles/native-element"; import "./assets/theme.scss";`);
  f.put("src/assets/theme.scss", `@use "${pkg}/styles/presets/native-element" as *;`);
  assert.ok(f.check().every(item => item.ok));
  f.put("src/assets/theme.scss", "");
  f.put(src, `import "${pkg}/design/tokens/base.css";`);
  assert.deepEqual(f.check().map(c => c.ok), [true, false, false]);
});

test("注释、类型、同名函数、未执行的包装函数和动态参数均不能冒充已确认装载", t => {
  const f = fixture(t);
  for (const source of [
    `// ${initiative}`,
    `import type { Config } from "${pkg}/theme";`,
    "function installDesignSystem(){}; installDesignSystem()",
    `${loader} function delayed() { apply() }`,
    `${loader} apply({theme: getTheme()})`,
    `${loader} apply({theme: "base", ...other})`,
  ]) {
    f.put(src, source);
    const [result] = f.check();
    assert.ok(!result.ok || result.status === "unverified", source);
  }
  f.put(src, `${loader} apply({theme:"unknown"})`);
  assert.match(f.check()[0].description, /未登记/);
});

test("两个装载器、原生与旧令牌或回写锁混用均报告具体冲突，交互保护可独立保留", t => {
  const f = fixture(t);
  for (const other of [
    legacy, sheet("base"), `import "${pkg}/runtime/profiles/native-element";`,
    `import { installCommonPreset } from "${pkg}/runtime/common-preset"; installCommonPreset();`,
    `import { installUiRuntimeGuards as guard } from "${pkg}/runtime"; guard();`,
    `import "${pkg}/design/tokens/base.css";`,
  ]) {
    f.put(src, initiative + other);
    const [result] = f.check();
    assert.equal(result.ok, false, other);
    assert.equal(result.severity, "error");
    assert.match(result.description, /src\/main.ts/);
  }
  f.put(src, initiative + `import { installUiRuntimeGuards } from "${pkg}/runtime"; installUiRuntimeGuards({themeLock:false});`);
  assert.equal(f.check()[0].ok, true);
  f.put("src/main.scss", `@forward "${pkg}/styles";`);
  assert.match(f.check()[0].description, /src\/main.scss.*冲突/);
});

test("同一进程交替扫描时仅替换当前主题唯一映射的色值，歧义色和其他项目配色交给人工", t => {
  const f = fixture(t);
  const markup = `<template><p style="color:#3157d5">示例</p></template>
<script setup>const demo = "<style>.a{color:#3157d5}</style>"</script>
<style>.a{color:#3157d5; border-color:#c23849; background:#002a8f}
/* .example { color:#3157d5 } */ .b{fill:url(#3157d5);color:var(--main, #3157d5)}</style>`;
  f.page(markup);
  f.put(src, `${loader} apply({theme:"base"});`);
  const initial = f.scan();
  assert.equal(initial.filter(i => i.rule === "R016").length, 3);
  assert.equal(initial.filter(i => i.manualReview && i.fixable === false).length, 2);
  assert.match(initial.find(i => i.description.includes("#c23849")).suggestion, /danger.*error/);
  const plan = f.fix({ dryRun: true });
  assert.deepEqual(plan.changesByRule, { R016: 1, R017: 1 });
  f.put(src, sheet("walsin"));
  assert.throws(() => f.fix({ expectedPlanHash: plan.planHash }), /计划已变化/);
  assert.equal(f.fix({ dryRun: true }).totalChanges, 1);
  f.put(src, `${loader} apply({theme:"base"});`);
  f.fix({ expectedPlanHash: plan.planHash });
  assert.equal((f.text().match(/var\(--wl-color-primary\)/g) || []).length, 2);
  assert.ok(f.text().includes('"<style>.a{color:#3157d5}</style>"'));
  assert.ok(f.text().includes("/* .example { color:#3157d5 } */"));
  assert.ok(f.text().includes("fill:url(#3157d5);color:var(--main, #3157d5)"));
  assert.equal(f.fix({ dryRun: true }).totalChanges, 0);
  assert.ok(f.scan().filter(i => i.rule !== "R018").every(i => i.manualReview));
});

test("装载冲突或动态配置时不套用旧项目的颜色，兼容模式同色异义仍需复核", t => {
  const f = fixture(t);
  const page = '<template><b color="#bb2d3f" /></template><style>.a{color:#002a8f}</style>';
  f.page(page);
  for (const source of [initiative + legacy, `${loader} apply({theme: selection});`, `${loader} apply({theme:"../invalid"})`]) {
    f.put(src, source);
    assert.equal(f.fix().totalChanges, 0);
    assert.equal(f.text(), page);
    assert.deepEqual(f.scan().map(i => i.manualReview), [true, true]);
  }
  f.put(src, legacy);
  assert.equal(f.fix().totalChanges, 1);
  assert.match(f.text(), /#bb2d3f.*var\(--el-color-primary\)/);
  assert.equal(f.scan()[0].manualReview, true);
});

test("公共门户旧包入口提示核对迁移，不建议叠加第二套主题", t => {
  const f = fixture(t);
  const old = `import "${OLD_PACKAGE}/dist/tokens.css";`;
  f.put(src, old);
  assert.equal(f.check()[0].status, "unverified");
  assert.ok(f.check()[0].description.includes(OLD_PACKAGE));
  f.put(src, old + initiative);
  assert.equal(f.check()[0].ok, false);
});

test("独立容器不会误报重复全局入口，跨品牌不进行单一主题自动修复", t => {
  const f = fixture(t);
  const scopes = loader + 'apply({scope: purchasing, theme:"base"}); apply({scope: stock, theme:"walsin"});';
  f.put(src, scopes);
  assert.equal(f.check()[0].status, "unverified");
  assert.match(f.check()[0].description, /独立容器/);
  const markup = '<template><span>金额</span></template><style>.cost {color:#3157d5;}</style>';
  f.page(markup);
  f.fix();
  assert.equal(f.text(), markup);
  f.put(src, scopes + 'apply({scope: review, theme:"invalid"});');
  assert.match(f.check()[0].description, /未登记/);
  f.put(src, scopes + sheet("base") + sheet("walsin"));
  assert.match(f.check()[0].description, /多处主题/);
});
