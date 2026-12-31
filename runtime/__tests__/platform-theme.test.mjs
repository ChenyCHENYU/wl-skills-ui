import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { getPlatformTheme, installPlatformTheme, installDesignSystem } from "../theme.ts";

const asset = color => ({ schema: 1, id: "factory", base: "walsin", tokens: { "color-primary": color, "table-header-height": "48px" } });

test("主应用统一持有主题，设置页复用实例，登录优先级明确，旧记录需显式映射", () => {
  const {document} = new Window();
  assert.throws(() => getPlatformTheme(document), /先在基座/);
  const host = installPlatformTheme({ document, mapping: { 7: "walsin" } });
  const settings = getPlatformTheme(document);
  assert.equal(host, settings);
  assert.throws(() => installDesignSystem({ document }), /已接管/);
  host.applyPlatformThemes([{ themeType: 0, themeId: "base" }, { id: 7, useFlag: "1" }]);
  assert.equal(host.theme, "walsin");
  host.applyPlatformThemes([{ id: 7, themeType: 0, content: JSON.stringify({ themeId: "base" }) }]);
  assert.equal(host.theme, "base");
  settings.setTheme("walsin");
  for (const rows of [null, [{ themeType: 0, content: "{}" }], [{ useFlag: true, themeId: "ghost" }],
    [{ useFlag: 1 }, { useFlag: 1 }], [{ themeType: "0", content: "bad" }]]) {
    assert.throws(() => host.applyPlatformThemes(rows));
    assert.equal(host.theme, "walsin");
  }
  host.applyPlatformThemes([]);
  assert.equal(host.theme, "walsin");
  host.dispose();
  assert.throws(() => getPlatformTheme(document));
  const again = installPlatformTheme({ document });
  settings.dispose();
  assert.equal(getPlatformTheme(document), again);
  again.dispose();
});

test("慢登录的旧返回不能覆盖手工选择、后一次请求或新挂载", async () => {
  const {document} = new Window();
  const host = installPlatformTheme({ document });
  let finish;
  const pending = () => host.refresh(() => new Promise(resolve => { finish = resolve; }));
  const response = () => finish([{ themeType: 0, themeId: "base" }]);
  const first = pending();
  host.setTheme("walsin");
  response();
  assert.equal(await first, false);
  const second = pending();
  assert.equal(await host.refresh(async () => [{ useFlag: 1, themeId: "walsin" }]), true);
  response();
  assert.equal(await second, false);
  await assert.rejects(host.refresh(async () => { throw new Error("offline"); }), /offline/);
  assert.equal(host.theme, "walsin");
  const late = pending();
  host.dispose();
  response();
  assert.equal(await late, false);
  assert.equal(document.querySelectorAll("style").length, 0);
});

test("同名企业主题隔离，资产校验失败、切换和卸载均不污染其他实例", () => {
  const {document} = new Window();
  const [a,b] = [1,2].map(() => document.body.appendChild(document.createElement("div")));
  assert.throws(() => installPlatformTheme({ document, brands: [asset("#336699"),asset("#007799")] }), /重复/);
  assert.throws(() => installPlatformTheme({ document, brands: [asset("url(bad)")] }));
  assert.equal(document.head.querySelectorAll("style").length, 0);
  const left = installPlatformTheme({ scope: a, brands: [asset("#336699")], theme: "factory", nonce: "valid" });
  const right = installPlatformTheme({ scope: b, brands: [asset("#116688")], theme: "factory", nonce: "valid" });
  assert.equal(getPlatformTheme(b), right);
  assert.notEqual(a.dataset.wlThemeAsset, b.dataset.wlThemeAsset);
  assert.equal([...document.head.querySelectorAll("style")].filter(el => el.nonce === "valid").length, 3);
  assert.throws(() => left.setTheme("other"));
  assert.equal(left.theme,"factory");
  left.setTheme("base");
  assert.equal(document.head.querySelectorAll("style").length, 2);
  assert.equal(right.theme,"factory");
  left.dispose();
  right.dispose();
  assert.equal(document.head.querySelectorAll("style").length, 0);
  assert.equal(b.dataset.wlThemeAsset, undefined);
});

test("先开机，后按需登记品牌，不重新装载或覆盖当前品牌", () => {
  const { document } = new Window();
  const host = installPlatformTheme({ document });
  const id = host.registerBrand(asset("#16685a"));
  assert.equal(host.theme, "walsin");
  host.setTheme(id);
  assert.throws(() => host.registerBrand(asset("#ffffff")), /重复/);
  assert.equal(host.theme, "factory");
  host.dispose();
  assert.throws(() => host.registerBrand(asset("#112233")), /卸载/);
});

test("平台仅允许华新时，设置页、登录和新增资产都不能绕过清单，其他项目独立", async () => {
  const {document} = new Window();
  for (const allowedThemes of [[], "walsin", [""]]) assert.throws(() => installPlatformTheme({document, allowedThemes}));
  assert.throws(() => installPlatformTheme({document, allowedThemes:["base"]}), /未获/);
  const ids = ["walsin"];
  const host = installPlatformTheme({document, allowedThemes:ids, mapping:{7:"base"}});
  ids.push("base");
  assert.equal(host.theme,"walsin");
  assert.throws(() => getPlatformTheme(document).setTheme("base"), /未获/);
  assert.throws(() => host.registerBrand(asset("#123456")), /未获/);
  await assert.rejects(host.refresh(async () => [{id:7, useFlag:true}]), /未获/);
  assert.equal(host.theme,"walsin");
  const other = installPlatformTheme({document:new Window().document, theme:"base", allowedThemes:["base"]});
  other.applyPlatformThemes([]);
  assert.equal(other.theme, "base");
  host.dispose();
  other.dispose();
});
