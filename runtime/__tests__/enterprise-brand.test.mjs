import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveEnterpriseBrand } from "../enterprise-brand.ts";

const brand = (tokens, base = "base") => ({ schema: 1, id: "acme-2", base, tokens });

test("私有主题只返回差异，主色、功能色、字号和圆角沿用生成器的派生关系", () => {
  const input = brand({
    "color-primary": "#16685A", "color-danger": "#990000", "radius-control": "10px",
    "font-size-body": "15px", "pagination-height": "30px", "table-header-height": "48px",
    "shadow": "0px 1px 4px rgba(34, 40, 90, 0.1)", "font-family-sans": '"微软雅黑", Arial, sans-serif',
  });
  const snapshot = JSON.stringify(input);
  const { id, base, variables } = resolveEnterpriseBrand(input);
  assert.equal(id, "acme-2");
  assert.equal(base, "base");
  assert.ok(Object.keys(variables).every(key => /^--wl-[a-z0-9-]+$/.test(key)));
  assert.equal(variables["--wl-color-primary-rgb"], "22, 104, 90");
  assert.equal(variables["--wl-color-primary-light-1"], "#2d776b");
  assert.equal(variables["--wl-color-primary-dark-4"], "#0d3e36");
  assert.equal(variables["--wl-color-error-light-1"], variables["--wl-color-danger-light-1"]);
  assert.equal(variables["--wl-tree-radius"], "10px");
  assert.equal(variables["--wl-form-font-size"], "15px");
  assert.equal(variables["--wl-jh-pagination-height"], "30px");
  assert.equal(variables["--wl-table-header-height"], "48px");
  assert.equal(JSON.stringify(input), snapshot);
  assert.deepEqual(resolveEnterpriseBrand(brand({})).variables, {});
});

test("继承华新时保留品牌特例，只有明确替换的色系重新推导，不在实例间共享可写结果", () => {
  const same = brand({ "color-primary": "#002A8F", "pagination-height": "30px" }, "walsin");
  assert.deepEqual(resolveEnterpriseBrand(same).variables, { "--wl-pagination-height": "30px" });
  const changed = brand({ "color-primary": "#16685a", "font-size-small": "13px" }, "walsin");
  const { variables } = resolveEnterpriseBrand(changed);
  assert.equal(variables["--wl-color-primary-light-1"], "#2d776b");
  assert.equal(variables["--wl-form-font-size"], "13px");
  assert.equal(variables["--wl-pagination-font-size"], "13px");
  assert.equal(variables["--wl-color-success-dark-2"], undefined);
  variables["--wl-form-font-size"] = "900px";
  assert.equal(resolveEnterpriseBrand(changed).variables["--wl-form-font-size"], "13px");
  assert.deepEqual(resolveEnterpriseBrand(brand({}, "walsin")).variables, {});
});

test("拒绝未知协议、保留 ID、任意 CSS、资源、派生值篡改、访问器和继承属性", () => {
  const valid = brand({ "radius-control": "10px" });
  let invoked = false;
  const accessor = { get shadow() { invoked = true; return "anything"; } };
  const badTokens = [
    null, [], accessor, Object.create({ "radius-control": "1px" }), JSON.parse('{"__proto__":"x"}'),
    { "color-primary": "#ABC" }, { "color-primary": "#336699; }body{color:red" },
    { "color-primary-light-1": "#112233" }, { "color-error": "#445566" }, { "--el-bg-color": "#112233" },
    { shadow: "0px 1px 2px url(https://example.invalid)" }, { "form-height": "24px!important" },
    { "font-family-sans": 'Arial, "oops' }, { "font-family-sans": "url(x)" }, { "font-family-sans": "unset" },
    { "form-height": "var(--wl-other)" }, { "text-primary": "rgba(256, 0, 0, 1)" },
    { "tree-radius": "$radius-control" }, { "tree-radius": null }, { "radius-control": 8 },
    { "font-size-body": "0px" }, { "radius-control": "90000px" }, { "font-family-sans": "a".repeat(257) },
    { "font-family-sans": "Arial\n" }, Object.fromEntries(Array.from({ length: 200 }, (_, i) => [i, "1px"])),
  ];
  for (const data of [
    undefined, null, { ...valid, css: "div{}" }, { ...valid, schema: 2 }, { ...valid, base: "custom" },
    ...["walsin", "base", "legacy", "", "global", "constructor", "__proto__", 'bad"]', "a".repeat(49)]
      .map(id => ({ ...valid, id })), ...badTokens.map(tokens => brand(tokens)),
  ]) assert.throws(() => resolveEnterpriseBrand(data));
  assert.equal(invoked, false);
});

test("离线试色接收同一份企业资产，差异清单只比较所选基线", () => {
  const root = mkdtempSync(join(tmpdir(), "wl-ui-enterprise-"));
  try {
    const input = brand({ "color-primary": "#16685a", "form-height": "34px" }, "walsin");
    const file = join(root, "brand.json");
    writeFileSync(file, JSON.stringify(input));
    const script = fileURLToPath(new URL("../../scripts/generate-themes.mjs", import.meta.url));
    const { dir, changed } = JSON.parse(execFileSync(process.execPath, [script, "--preview", file], {
      env: { ...process.env, TMPDIR: root, TMP: root, TEMP: root }, encoding: "utf8",
    }));
    const { variables } = resolveEnterpriseBrand(input);
    const changes = JSON.parse(readFileSync(join(dir, "changes.json"), "utf8"));
    const css = readFileSync(join(dir, "theme.css"), "utf8");
    assert.equal(changed, Object.keys(variables).length);
    assert.equal(changes.find(c => c.token === "form-height").base, "26px");
    for (const { token, value } of changes) {
      assert.equal(variables["--wl-" + token], value);
      assert.ok(css.includes(`--wl-${token}: ${value};`));
    }
    assert.ok(css.includes("--wl-tree-height: 32px;"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
