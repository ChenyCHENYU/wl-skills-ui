import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { getPlatformTheme, installPlatformTheme, mountProjectTheme } from "../theme.ts";

const asset = (color = "#16685a") => ({
  schema: 1, base: "base", id: "factory", tokens: { "color-primary": color, "table-header-height": "48px" },
});
const styleCount = doc => doc.head.querySelectorAll("style").length;

test("未发现平台时自动接入，多个应用共享同一企业主题，最后一个卸载才释放", () => {
  const {document} = new Window();
  const options = {document, theme:"factory",brands:[asset()]};
  const a = mountProjectTheme(options);
  const b = mountProjectTheme({...options,role:"standalone"});
  const c = mountProjectTheme({document,role:"child"});
  assert.equal(a.mode,"standalone");
  assert.equal(b.mode,"inherited");
  assert.equal(c.theme,"factory");
  assert.equal(styleCount(document),2);
  assert.throws(() => mountProjectTheme({...options,brands:[asset("#112233")]}),/企业资源/);
  assert.throws(() => mountProjectTheme({document,theme:"walsin"}),/不一致/);
  a.dispose();
  a.dispose();
  assert.throws(() => a.verify(),/卸载/);
  b.dispose();
  assert.equal(getPlatformTheme(document).theme,"factory");
  c.dispose();
  assert.equal(styleCount(document),0);
  assert.throws(() => getPlatformTheme(document),/基座/);
});

test("基座命中时子应用与兼容入口只继承，不装第二套主题，也不能释放基座", () => {
  const {document} = new Window();
  const host = mountProjectTheme({document,role:"host",theme:"base"});
  const app = mountProjectTheme({document,role:"legacy"});
  assert.equal(host.mode,"host");
  assert.equal(app.mode,"inherited");
  assert.equal(app.theme,"base");
  assert.equal(styleCount(document),1);
  assert.equal(document.documentElement.hasAttribute("data-wl-theme-compat"),false);
  getPlatformTheme(document).setTheme("walsin");
  assert.equal(app.theme,"walsin");
  assert.throws(() => mountProjectTheme({document,allowedThemes:["base"]}),/不一致/);
  assert.throws(() => mountProjectTheme({document,role:"host"}),/基座/);
  app.dispose();
  assert.equal(getPlatformTheme(document).theme,"walsin");
  host.dispose();
  assert.equal(styleCount(document),0);
});

test("旧平台独立兼容通过变量桥接，不重写已有行内样式，热更新后无旧样式残留", () => {
  const {document} = new Window();
  document.body.style.setProperty("--el-color-primary","#de7314");
  for (const options of [{role:"legacy"},{compatibility:true}]) {
    const skin = mountProjectTheme({document,...options,theme:"factory",brands:[asset()],nonce:"nonce"});
    assert.equal(skin.mode,"legacy");
    assert.equal(document.documentElement.hasAttribute("data-wl-theme-compat"),true);
    assert.equal(Array.from(document.head.querySelectorAll("style")).filter(style => style.nonce === "nonce").length,3);
    const other = mountProjectTheme({document});
    skin.dispose();
    assert.equal(styleCount(document),3);
    other.dispose();
    assert.equal(styleCount(document),0);
    assert.equal(document.documentElement.hasAttribute("data-wl-theme-compat"),false);
    assert.equal(document.body.style.getPropertyValue("--el-color-primary"),"#de7314");
  }
  const old = mountProjectTheme({document,role:"legacy"});
  getPlatformTheme(document).dispose();
  const later = mountProjectTheme({document, role:"legacy"});
  old.dispose();
  assert.equal(document.documentElement.hasAttribute("data-wl-theme-compat"),true);
  later.dispose();
  assert.equal(styleCount(document),0);
});

test("独立容器、平台、组件库各自履行职责，错误配置不会把主题扩大到整个文档", () => {
  const {document} = new Window();
  const scope = document.body.appendChild(document.createElement("article"));
  const lib = mountProjectTheme({role:"library",document});
  assert.equal(lib.theme,undefined);
  assert.throws(() => lib.verify(),/主应用/);
  assert.throws(() => mountProjectTheme({role:"child",document}),/基座/);
  assert.throws(() => mountProjectTheme({role:"scoped",document}),/容器/);
  assert.throws(() => mountProjectTheme({role:"legacy",scope}),/容器/);
  assert.throws(() => mountProjectTheme({role:"bad",document}),/职责/);
  assert.equal(styleCount(document),0);
  const host = installPlatformTheme({document});
  const child = mountProjectTheme({role:"scoped",scope,theme:"base"});
  assert.equal(child.mode,"scoped");
  assert.equal(lib.theme,"walsin");
  assert.equal(lib.verify().theme,"walsin");
  assert.equal(child.theme,"base");
  assert.throws(() => child.verify(document.body),/容器/);
  assert.throws(() => host.verify(new Window().document.body),/容器/);
  lib.dispose();
  child.dispose();
  assert.equal(getPlatformTheme(document),host);
  host.dispose();
  assert.equal(styleCount(document),0);
});

test("继承入口校验全部资产、允许清单和同页的样式来源，失败不增加引用", () => {
  const {document} = new Window();
  const owner = mountProjectTheme({document,theme:"factory",brands:[asset()]});
  assert.throws(() => mountProjectTheme({document,brands:[asset("#ff8811")]}),/企业资源/);
  assert.throws(() => mountProjectTheme({document,theme:"factory",brands:[asset(),asset("#ff8811")]}),/重复/);
  assert.throws(() => mountProjectTheme({document,allowedThemes:"factory"}),/allowedThemes/);
  assert.throws(() => mountProjectTheme({document,brands:"factory"}),/brands/);
  const sheet = document[Symbol.for("@agile-team/wl-skills-ui/theme-sheet")];
  const original = sheet.source;
  sheet.source = "另一版设计体系";
  assert.throws(() => mountProjectTheme({document,theme:"factory",brands:[asset()]}),/另一版/);
  sheet.source = original;
  const child = mountProjectTheme({document,brands:[asset()]});
  child.dispose();
  owner.dispose();
  assert.equal(styleCount(document),0);
});

test("组件库按实际容器委托验收，独立品牌不交给主应用，卸载与移除后不能伪造回执", () => {
  const {document} = new Window();
  const scope = document.body.appendChild(document.createElement("section"));
  const app = scope.appendChild(document.createElement("article"));
  const host = mountProjectTheme({document,role:"host"});
  const sub = mountProjectTheme({role:"scoped",scope,theme:"base"});
  const lib = mountProjectTheme({document,role:"library"});
  assert.equal(lib.verify(app).theme,"base");
  assert.throws(() => host.verify(app),/容器/);
  lib.dispose();
  lib.dispose();
  assert.throws(() => lib.verify(),/卸载/);
  assert.equal(lib.theme,undefined);
  assert.equal(host.verify().theme,"walsin");
  scope.remove();
  assert.throws(() => sub.verify(),/容器/);
  sub.dispose();
  host.dispose();
  assert.equal(styleCount(document),0);
});
