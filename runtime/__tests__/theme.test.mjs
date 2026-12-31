import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { installDesignSystem } from "../theme.ts";
import { installBrandThemeLock, uninstallBrandThemeLock, BRAND_THEME_TOKENS } from "../theme-lock.ts";
import { resolveTheme, variables } from "../../scripts/design-system/resolve.mjs";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const data = path => JSON.parse(read(path));
const base = data("scripts/design-system/base.json");
const walsin = data("scripts/design-system/walsin.json");

test("品牌差异不回写基础值，色阶、语义别名和组件映射来自同一份输入", () => {
  const original = resolveTheme(base);
  const custom = resolveTheme(base, { colors: { primary: "#124578" }, tokens: { "font-size-body": "15px", "radius-control": "9px" } });
  assert.equal(custom["color-primary-rgb"], "18, 69, 120");
  assert.notEqual(custom["color-primary-light-9"], original["color-primary-light-9"]);
  assert.equal(custom["tree-radius"], "9px");
  assert.equal(custom["form-font-size"], "15px");
  assert.deepEqual(resolveTheme(base), original);
  assert.equal(resolveTheme(base, walsin)["form-font-size"], "12px");
  for (const [id, input] of [["base", original], ["walsin", resolveTheme(base, walsin)]]) {
    const vars = data("dist/themes/" + id + ".json");
    for (const [key, value] of Object.entries(variables(input))) assert.equal(vars[key], value, key);
    assert.equal(vars["--ds-primary"], vars["--el-color-primary"]);
    assert.equal(vars["--ag-row-height"], input["table-row-height"]);
    assert.doesNotMatch(read("dist/themes/" + id + ".css"), /!important/);
  }
});

test("维护时拒绝拼错的键、错误单位、非法色值、断引用和循环", () => {
  for (const bad of [
    { colors: { primary: "salmon" } }, { colors: { typo: "#ffffff" } },
    { tokens: { "form-height": "26" } }, { tokens: { "font-size-body": "0px" } },
    { tokens: { "radius-control": "$not-defined" } }, { tokens: { "tree-radius": "$tree-radius" } },
    { tokens: { "tree-radius": "$radius-control", "radius-control": "$tree-radius" } },
    { tokens: { "color-primary": "#ffffff" } }, { tokens: { "surface-page": "rgba(333, 0, 0, 0.2)" } },
    { tokens: { "shadow": "0px 0px 6px rgba(,,)" } }, { tokens: { "form-font-size": "12px; color:red" } },
    { tokens: { "form-height": "$color-primary" } }, { tokens: { "misspelled": "26px" } },
  ]) assert.throws(() => resolveTheme(base, bad));
});

test("华新锁仅维护原有 75 项，固定 CSS 与两个历史入口完全相符", () => {
  const legacy = read("design/tokens/base.css");
  assert.equal(read("dist/tokens.css"), legacy);
  assert.ok(read("styles/tokens/index.scss").endsWith(legacy));
  const vars = data("dist/themes/walsin.json");
  assert.equal(Object.keys(BRAND_THEME_TOKENS).length, 75);
  for (const [name, value] of Object.entries(BRAND_THEME_TOKENS)) {
    assert.equal(vars[name], value);
    assert.ok(legacy.includes(name + ": " + value + " !important;"));
  }
});

test("动态入口按文档隔离，避免双装载，切换失败保留原样，卸载幂等", () => {
  const doc = new Window().document;
  const other = new Window().document;
  doc.documentElement.setAttribute("data-wl-theme", "before");
  const app = installDesignSystem({ document: doc, nonce: "test" });
  const second = installDesignSystem({ document: other });
  const style = doc.head.querySelector("style[data-wl-design-system]");
  assert.equal(style.nonce, "test");
  assert.equal(app.theme, "walsin");
  assert.throws(() => installDesignSystem({ document: doc }), /基座/);
  for (let i = 0; i < 30; i++) app.setTheme(i % 2 ? "walsin" : "base");
  assert.equal(doc.head.querySelectorAll("style").length, 1);
  assert.equal(doc.head.querySelector("style"), style);
  assert.equal(other.documentElement.getAttribute("data-wl-theme"), "walsin");
  assert.throws(() => app.setTheme("other"), /未知主题/);
  assert.equal(doc.documentElement.getAttribute("data-wl-theme"), "walsin");
  app.dispose();
  app.dispose();
  assert.equal(doc.documentElement.getAttribute("data-wl-theme"), "before");
  assert.ok(!doc.head.querySelector("style"));
  assert.throws(() => app.setTheme("base"), /卸载/);
  other.documentElement.setAttribute("data-wl-theme", "external");
  second.dispose();
  assert.equal(other.documentElement.getAttribute("data-wl-theme"), "external");
  installDesignSystem({ document: doc }).dispose();
});

test("SSR 不需要浏览器全局，非法主题不能污染后续实例", () => {
  assert.throws(() => installDesignSystem({ theme: "__proto__" }), /未知主题/);
  const app = installDesignSystem();
  app.setTheme("walsin");
  assert.equal(app.theme, "walsin");
  app.dispose();
});

test("旧锁恢复接管前的值和优先级，原生接管后子应用不再写入根节点", async t => {
  const doc = new Window().document;
  const previous = globalThis.document;
  globalThis.document = doc;
  t.after(() => {
    uninstallBrandThemeLock();
    if (previous) globalThis.document = previous;
    else delete globalThis.document;
  });
  const root = doc.documentElement.style;
  root.setProperty("--el-color-primary", "#123456", "important");
  installBrandThemeLock();
  installBrandThemeLock();
  assert.throws(() => installDesignSystem(), /旧版主题锁/);
  doc.body.style.setProperty("--el-border-radius-base", "11px");
  uninstallBrandThemeLock();
  assert.equal(root.getPropertyValue("--el-color-primary"), "#123456");
  assert.equal(root.getPropertyPriority("--el-color-primary"), "important");
  assert.equal(doc.body.style.getPropertyValue("--el-border-radius-base"), "11px");
  assert.equal(root.getPropertyValue("--el-color-warning"), "");
  const owner = installDesignSystem();
  installBrandThemeLock();
  assert.equal(root.getPropertyValue("--el-color-primary"), "#123456");
  assert.equal(root.getPropertyValue("--el-color-warning"), "");
  owner.dispose();
});

test("同文档项目隔离，非法容器不回退到全局，最后一份样式由最后一个使用者释放", () => {
  const doc = new Window().document;
  const left = doc.createElement("section");
  const right = doc.createElement("section");
  doc.body.append(left, right);
  for (const scope of [null, undefined, doc.body, doc.documentElement, doc.createElement("div"), new Window().document.body]) {
    assert.throws(() => installDesignSystem({ document: doc, scope }), /容器/);
  }
  assert.equal(doc.head.querySelectorAll("style").length, 0);
  const first = installDesignSystem({ scope: left, theme: "base" });
  const second = installDesignSystem({ scope: right, theme: "walsin" });
  const host = installDesignSystem({ document: doc });
  assert.throws(() => installDesignSystem({ scope: left }), /容器/);
  assert.equal(doc.head.querySelectorAll("style").length, 1);
  assert.equal(left.getAttribute("data-wl-theme-scope"), "base");
  assert.equal(right.getAttribute("data-wl-theme-scope"), "walsin");
  first.setTheme("walsin");
  second.setTheme("base");
  host.dispose();
  first.dispose();
  first.dispose();
  assert.equal(doc.head.querySelectorAll("style").length, 1);
  assert.ok(!doc.documentElement.hasAttribute("data-wl-theme-host"));
  assert.ok(!left.hasAttribute("data-wl-theme-scope"));
  assert.equal(right.getAttribute("data-wl-theme-scope"), "base");
  second.dispose();
  assert.equal(doc.head.querySelectorAll("style").length, 0);
});

test("静态主题拒绝再接管整页，旧版皮肤不混用原生容器", () => {
  const doc = new Window().document;
  const scope = doc.createElement("div");
  doc.body.append(scope);
  doc.body.style.setProperty("--wl-theme-delivery", "static");
  assert.throws(() => installDesignSystem({ document: doc }), /固定样式/);
  installDesignSystem({ scope }).dispose();
  doc.body.style.setProperty("--wl-theme-delivery", "legacy");
  assert.throws(() => installDesignSystem({ scope }), /旧版皮肤/);
});
