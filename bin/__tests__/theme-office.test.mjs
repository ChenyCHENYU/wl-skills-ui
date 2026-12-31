import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromRows, importForm, editable } from "../theme-office.mjs";
import { resolvedTokens, packageRoot, getBrand, brandSpecifier } from "../theme-catalog.mjs";
import { changes, themeCss, verifyThemes, fingerprint } from "../theme-checks.mjs";

const base = resolvedTokens(packageRoot, "base");
const id = "factory-green";
const patch = {
  "color-primary": "#16685a", "form-height": "34px", "radius-control": "10px", "table-header-height": "48px",
};
function rows(extra = {}) {
  const data = { ...patch, ...extra };
  return [{ cells: ["WL-UI/1/base"] }, ...Object.entries(base).map(([key, value]) =>
    ({ where: "第 5 行", cells: [key, "说明", value, data[key]] }))];
}
function project(t) {
  const dir = mkdtempSync(join(tmpdir(), "wl-ui-offices-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function cli(root, args, bad = false) {
  const result = spawnSync(process.execPath, [join(packageRoot, "bin/wl-ui.js"), "theme", ...args, "--project", root, "--json"],
    { cwd: root, encoding: "utf8" });
  assert.equal(result.status === 0, !bad, result.stderr + result.stdout);
  return bad ? result.stderr + result.stdout : JSON.parse(result.stdout);
}

test("导出、读取两种完整模板。导入不能覆盖、替项目切换或改写原件", async t => {
  const root = project(t);
  const { files } = cli(root, ["export"]);
  assert.deepEqual(files.map(f => f.split(".").at(-1)), ["xlsx", "docx"]);
  const before = readFileSync(files[0]);
  assert.match(cli(root, ["export"], true), /同名/);
  const imported = await Promise.all(files.map(f => importForm(f, id)));
  assert.deepEqual(imported[0], imported[1]);
  assert.equal(Object.keys(imported[0].tokens).length, 0);
  assert.match(cli(root, ["import", files[0]], true), /--id/);
  assert.match(cli(root, ["import", "base.xlsx", "--id", id], true), /wl-ui-forms/);
  const args = ["import", files[0], "--id", id];
  const dry = cli(root, [...args, "--dry-run"]);
  assert.equal(dry.dryRun, true);
  assert.ok(!existsSync(dry.files[0]));
  const { files: [created] } = cli(root, args);
  assert.ok(existsSync(created));
  assert.ok(!existsSync(join(root, "package.json")));
  assert.match(cli(root, args, true), /已存在/);
  assert.match(cli(root, ["create", "walsin"], true), /已存在/);
  assert.match(cli(root, ["create", "../oops"], true), /主题标识/);
  assert.deepEqual(readFileSync(files[0]), before);
  assert.equal(cli(root, ["verify", "--all"]).ids.includes(id), true);
});

test("主参数与派生字段遵守各自约束，错误给出具体位置", () => {
  assert.equal(Object.keys(base).length, 159);
  assert.equal(Object.keys(base).filter(editable).length, 77);
  assert.deepEqual({ ...fromRows(rows().reverse(), id).tokens }, patch);
  assert.throws(() => fromRows(rows().slice(1), id), /模板标识/);
  assert.throws(() => fromRows(rows().slice(0, -1), id), /缺少 1 个/);
  assert.throws(() => fromRows([...rows(), rows()[1]], id), /重复/);
  assert.throws(() => fromRows([...rows(), { cells: ["not-known", "", "", "10px"] }], id), /未登记/);
  const changed = rows();
  changed[1].cells[2] = "已修改";
  assert.throws(() => fromRows(changed, id), /标准值/);
  for (const [key, value] of Object.entries({
    "color-primary": "#fff", "form-height": "-1px", "border-radius-circle": "37%",
    "color-primary-light-1": "#333333", "radius-control": "url(untrusted)",
  })) assert.throws(() => fromRows(rows({ [key]: value }), id), new RegExp("第 5 行.*" + key));
});

test("新企业主题只改变本品牌。预览与运行时解析、基线核验使用同一组值", t => {
  const root = project(t);
  const before = fingerprint(root, "walsin");
  const file = cli(root, ["create", id]).files[0];
  writeFileSync(file, JSON.stringify(fromRows(rows(), id)));
  assert.equal(brandSpecifier(root, id), "../wl-ui-themes/" + id + ".json");
  const delta = changes(base, resolvedTokens(root, id));
  assert.equal(delta.length, 19);
  assert.deepEqual(cli(root, ["diff", id]).diff, delta);
  const html = readFileSync(cli(root, ["preview", id]).files[0], "utf8");
  assert.ok(html.includes(themeCss(root, id)));
  assert.match(html, /采用标准版 · 含联动共 19 项变化/);
  assert.match(html, /品牌主色\s+#3157d5 → #16685a/);
  assert.match(html, /--wl-color-primary: #16685a;/);
  assert.match(html, /--wl-theme-id: factory-green;/);
  assert.equal(fingerprint(root, "walsin"), before);
  assert.throws(() => verifyThemes(root, { walsin: "changed" }), /walsin/);
  writeFileSync(join(root, "wl-ui-themes/walsin.json"), "{}");
  assert.throws(() => getBrand(root, "walsin"), /标识重复/);
});

test("损坏、改后缀的文件和目录链接不会成为主题", async t => {
  const root = project(t);
  const file = join(root, "invalid.xlsx");
  writeFileSync(file, "plain text");
  await assert.rejects(importForm(file, id), /文档损坏/);
  await assert.rejects(importForm(file + ".xlsm", id), /只接受/);
  writeFileSync(file, readFileSync(join(packageRoot, "assets/theme-forms/base.docx")));
  await assert.rejects(importForm(file, id), /扩展名不符/);
  symlinkSync(project(t), join(root, "wl-ui-themes"), "junction");
  assert.throws(() => getBrand(root, id), /普通目录/);
});
