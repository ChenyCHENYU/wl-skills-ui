import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { packageRoot, resolveAsset, resolvedTokens } from "../theme-catalog.mjs";
import form from "../../standards/theme-form.json" with { type:"json" };
import { fromRows } from "../theme-office.mjs";
import { choiceKey, displayValue, fieldLabel, reviewChoices, versionMarker } from "../theme-decisions.mjs";
import { fingerprint } from "../theme-checks.mjs";

const definition = JSON.parse(readFileSync(join(packageRoot, "scripts/design-system/base.json"), "utf8"));
const custom = new Set([...Object.keys(definition.colors).map(k => "color-" + k),
  ...Object.keys(definition.tokens).filter(k => !k.startsWith("color-") && k !== "border-radius-circle")]);

function example(name, value) {
  if (value.endsWith("px")) return parseFloat(value) + 1 + "px";
  if (name.startsWith("font-weight-")) return value === "400" ? "500" : "400";
  if (name.startsWith("shadow")) return "0px 3px 6px rgba(0, 0, 0, 0.12)";
  if (name === "font-family-sans") return "Arial, sans-serif";
  return "#16685a";
}

const standard = resolvedTokens(packageRoot, "base");
const walsin = resolvedTokens(packageRoot, "walsin");

function sheet(choice = "华新版", overrides = {}) {
  const rows = [
    [versionMarker, versionMarker], [choiceKey, "标准版", "华新版", choice],
    ...Object.keys(form.fields).map(key => [fieldLabel(key), displayValue(key, standard[key]),
      displayValue(key, walsin[key]), overrides[key] ?? ""]),
    ...Object.keys(standard).map(key => [key, fieldLabel(key), standard[key], walsin[key]]),
  ];
  return rows.map((cells,i) => ({cells, where:"第 " + (i + 1) + " 行"}));
}

for (const base of ["base", "walsin"]) {
  test(base + " · 每个独立项分别修改再组合，逐项验证继承和隔离", () => {
    const baseline = resolvedTokens(packageRoot, base);
    const build = tokens => resolveAsset({schema:1, id:"customer", base, tokens}).variables;
    const original = fingerprint(packageRoot, base);
    const edits = {};
    assert.equal(Object.keys(baseline).length, 159);
    assert.equal(custom.size, 77);
    assert.deepEqual(build({}), {});
    for (const [key, value] of Object.entries(baseline)) {
      if (!custom.has(key)) {
        assert.throws(() => build({[key]:"#16685a"}), key);
        continue;
      }
      const next = example(key, value);
      const delta = build({ [key]:next });
      assert.equal(delta["--wl-" + key], next, key);
      assert.throws(() => build({ [key]:"invalid; text" }), key);
      if (key !== "color-primary") assert.ok(!Object.hasOwn(delta,"--wl-color-primary"), key);
      edits[key] = next;
    }
    const choice = base === "base" ? "标准版" : "华新版";
    const blank = fromRows(sheet(choice), "untouched");
    assert.equal(blank.base, base);
    assert.deepEqual(resolveAsset(blank).variables, {});
    const simple = Object.fromEntries(Object.entries(edits).map(([k,v]) => [k,v.replace(/px$/, "")]));
    const imported = fromRows(sheet(choice, simple), "customer");
    assert.deepEqual({...imported.tokens}, edits);
    const changes = build(edits);
    assert.deepEqual(resolveAsset(imported).variables, changes);
    for (const [key, next] of Object.entries(edits)) assert.equal(changes["--wl-" + key], next, key);
    assert.deepEqual(build({}), {});
    assert.equal(fingerprint(packageRoot, base), original);
  });
}

test("华新用独立的审定色阶，保留原始品牌时不能套用标准的默认派生色", () => {
  const original = resolvedTokens(packageRoot,"walsin");
  const unchanged = resolveAsset({schema:1,id:"another",base:"walsin",tokens:{
    "color-primary": original["color-primary"].toUpperCase(), "radius-control":"10px","tree-radius":"6px",
  }});
  assert.deepEqual(unchanged.variables, {"--wl-radius-control":"10px"});
});

test("客户范例只改主色和行高，表头与其他色系不变", () => {
  assert.equal(form.quick.length, 8);
  assert.equal(form.palette["华新蓝"], walsin["color-primary"]);
  assert.equal(form.palette["标准蓝"], standard["color-primary"]);
  const asset = fromRows(sheet("华新版", {"color-primary":"松石绿","table-row-height":"40"}), "sample");
  assert.deepEqual({...asset.tokens}, {"color-primary":"#16685a","table-row-height":"40px"});
  assert.deepEqual(reviewChoices(asset), []);
  const changed = Object.keys(resolveAsset(asset).variables);
  assert.equal(changed.length,16);
  assert.ok(changed.every(k => k.startsWith("--wl-color-primary") || k === "--wl-table-row-height"));
});

test("保留与留空分开，数值单位、色号、跨版单项和超出建议范围", () => {
  const read = patch => fromRows(sheet("标准版", patch), "sample");
  const patch = {"radius-control":"10 像素", "form-height":"华新版","color-primary":"16685a"};
  const vars = resolveAsset(read(patch)).variables;
  assert.equal(vars["--wl-tree-radius"], "10px");
  assert.equal(vars["--wl-form-height"], "26px");
  assert.equal(vars["--wl-color-primary"], "#16685a");
  for (const keep of ["8","保留","标准版"]) {
    assert.equal(resolveAsset(read({...patch,"tree-radius":keep})).variables["--wl-tree-radius"], undefined);
  }
  const page = {"pagination-height":"36"};
  assert.deepEqual(reviewChoices(read(page)), []);
  const review = patch => reviewChoices(fromRows(sheet("华新版",patch), "sample"));
  assert.match(review(page).join(), /36px.*26px.*平台专用分页高度/);
  assert.deepEqual(review({...page, "jh-pagination-height":"36"}), []);
  const special = read({"table-row-height":"60","form-height":"9","color-primary":"#ffffff"});
  assert.equal(special.tokens["table-row-height"],"60px");
  assert.match(reviewChoices(special).join(" / "), /列表行高.*36–48.*输入框高度不足.*链接可能看不清/);
});

test("误填必须指出位置，删除、重复、混用模板、改变参考或技术值不允许静默通过", () => {
  const parse = rows => fromRows(rows,"sample");
  const rows = sheet();
  assert.throws(() => parse(sheet("")),/采用方案/);
  assert.throws(() => parse(sheet("未设定")),/标准版或华新版/);
  assert.throws(() => parse(sheet("华新版", {"color-primary":"绿色"})), /第 3 行.*品牌主色/);
  assert.throws(() => parse(sheet("华新版", {"form-height":"12%"})), /输入框高度/);
  assert.throws(() => parse([...rows,rows[1]]),/唯一/);
  assert.throws(() => parse([...rows,rows[2]]),/重复/);
  assert.throws(() => parse([...rows,rows.at(-1)]),/重复/);
  assert.throws(() => parse([...rows,{cells:["弹窗标题色","#abcdef","#987654","#00ff00"]}]),/弹窗标题色.*未登记/);
  assert.throws(() => parse([...rows,{cells:["other-id","","","8"]}]),/未登记/);
  assert.throws(() => parse([...rows,{cells:["WL-UI\/1\/base"]}]),/多份/);
  assert.throws(() => parse(rows.slice(0,-1)),/技术附录缺少/);
  assert.throws(() => parse(rows.filter(r => r !== rows[2])),/客户填写区缺少.*品牌主色/);
  rows.at(-1).cells[3] = "已改";
  assert.throws(() => parse(rows),/技术附录已改动/);
  rows[2].cells[1] = "已改";
  assert.throws(() => parse(rows),/参考列已改动/);
  assert.throws(() => fromRows([{cells:["WL-UI/1/base"]}], "sample", {requireCurrent:true}), /过期/);
});
