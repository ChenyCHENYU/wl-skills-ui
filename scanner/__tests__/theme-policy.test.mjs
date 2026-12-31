import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { inspectThemePolicy } from "../theme-policy.mjs";

function sample(t, role = "child") {
  const dir = mkdtempSync(join(tmpdir(), "wl-theme-policy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const projectRoot = join(dir, "app");
  function write(name, source) {
    const file = join(projectRoot, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, source);
    return file;
  }
  write("package.json", "{}");
  return { write, check: () => inspectThemePolicy({ projectRoot, role }), projectRoot };
}

test("组件库的表头与行高既定位到 SCSS 原行，又允许变量回退", t => {
  const { write, check } = sample(t, "library");
  const table = [
    "html {", "  .el-table--default {", "    .#{$namespace}-table__header-wrapper,",
    "    .#{$namespace}-table__fixed-header-wrapper {", "      th {", "        height: 36px;",
    "        font-size: 14px;", "        .icon { height: 18px; }", "      }", "    }",
    "    .#{$namespace}-table__row { height: 36px; }", "  }", "}",
  ].join("\n");
  write("src/element-plus/table.scss", table);
  const { findings } = check();
  const header = findings.find(f => f.line === 6);
  assert.equal(header.severity, "error");
  assert.match(header.suggestion, /--wl-table-header-height/);
  assert.match(findings.find(f => f.line === 11).suggestion, /--wl-table-row-height/);
  assert.match(findings.find(f => f.line === 7).suggestion, /--wl-font-size-body/);
  assert.equal(findings.length, 3);
  write("src/element-plus/table.scss", table.replace("36px", "var(--wl-table-header-height, 36px)")
    .replace("14px", "var(--wl-font-size-body, 14px)").replace("height: 36px", "height: var(--wl-table-row-height, 36px)"));
  write("styles/button.css", ".el-button { --el-color-primary: var(--wl-color-primary, #999); }");
  assert.deepEqual(check(), { findings: [], filesChecked: 2 });
});

test("登录改写和动态变量按语法定位，不执行来源脚本或误认注释", t => {
  const { write, check } = sample(t, "host");
  write("src/util/color.ts", [
    "function updateElementPlusTheme(type: string, color: string) {",
    "  const values = [{className: `--el-color-${type}`, color}];",
    "  values.forEach(item => {", "    document.body.style.setProperty(item.className,item.color)", "  })", "}",
    "document.documentElement.style.setProperty('--wl-color-primary', '#123')",
    "document.body.style.setProperty('--business-layout', '8px')",
    "// document.body.style.setProperty('--el-color-primary', 'red')",
    "const example = \"document.body.style.setProperty('--ag-row-height', '40px')\";",
    "throw new Error('不允许执行扫描对象')",
  ].join("\n"));
  const { findings } = check();
  assert.deepEqual(findings.map(item => item.line).sort(), [4, 7]);
  assert.ok(findings.every(item => item.code === "THEME_WRITE" && item.severity === "error"));
  write("src/util/color.ts", "function select(theme) { appearance.setTheme(theme) }");
  assert.equal(check().findings.length, 0);
});

test("业务组件区分受管变量、其他变量和普通样式建议，行号包含模板和脚本", t => {
  const { write, check } = sample(t);
  write("src/Page.vue", [
    '<template>', '  <!-- <a style="color:#123" /> -->', '  <a title="color:#f00" style="color:#123456">详情</a>',
    '</template>', '<script setup lang="ts">', "document.body.style.setProperty('--el-color-primary', color);",
    '</script>', '<style scoped>', '/* :root { --el-color-primary:red; } */',
    '.grid { --ag-header-height: 36px; --wl-color-primary: var(--custom); }',
    '.site { --business-color:#234; --el-test-only: 40px; color:var(--wl-color-primary, #123); }',
    '.el-button { padding: 12px; border-radius: 6px; background: url("/image#fff"); }',
    '.thumb { border-radius:50%; margin:0; padding:0; }', '</style>',
  ].join("\n"));
  const { findings } = check();
  assert.deepEqual(findings.filter(f => f.severity === "error").map(f => f.line).sort((a, b) => a - b), [6, 10, 10]);
  assert.deepEqual(findings.filter(f => f.severity === "warning").map(f => f.line).sort((a, b) => a - b), [3, 12, 12]);
  assert.ok(findings.every(f => f.file === "src/Page.vue"));
});

test("不穿越独立工程或链接，不扫描演示、测试和产物，异常输入明确标示待复核", t => {
  const { projectRoot, write, check } = sample(t, "scoped");
  const header = "th { height: 36px; }";
  for (const path of ["node_modules/test.scss", "dist/demo.css", "examples/page.css", "src/Foo.spec.ts", "tests/a.css", "sub/src/table.scss"]) write(path, header);
  write("sub/package.json", "{}");
  const outside = write("../external.scss", header);
  symlinkSync(outside, join(projectRoot, "linked.scss"));
  write("src/ok.vue", "<template>主页</template>");
  write("src/large.scss", " ".repeat(1024 * 1024 + 1));
  write("src/broken.ts", "document.body.style.setProperty(");
  const { findings, filesChecked } = check();
  assert.equal(filesChecked, 1);
  assert.deepEqual(findings.map(f => f.file).sort(), ["src/broken.ts", "src/large.scss"]);
  assert.ok(findings.every(f => f.code === "THEME_INCOMPLETE"));
});

test("绑定对象的受管变量逐项报告，同类建议聚合，注释和变量读取不拦截", t => {
  const { write, check } = sample(t);
  write("src/views/public/Action.vue", [
    '<template>', '<el-button :style="[{ color: \'var(--wl-text-primary)\' },',
    '  { \'--wl-color-primary\': selectedColor }]" />',
    '<div v-bind:style="{ \'--ag-header-height\': height }" />',
    '<!-- <div :style="{ \'--wl-color-primary\': unused }" /> -->', '</template>',
    '<style>.el-button { color:#abc; } .el-input { color:#def; }</style>',
  ].join("\n"));
  const { findings } = check();
  assert.equal(findings.length, 3);
  assert.deepEqual(findings.filter(f => f.severity === "error").map(f => f.line), [3, 4]);
  assert.match(findings.find(f => f.severity === "warning").message, /共 2 处/);
});

test("非默认密度不强制改高，组件库的错误映射需要修正", t => {
  const { write, check } = sample(t, "library");
  write("src/input.scss", [
    ".el-table--small .el-table__header-wrapper th { height: 28px; }",
    ".el-input { --el-input-height: var(--wl-form-height, 26px) }",
    ".el-input { --el-input-height: var(--wl-padding) }",
  ].join("\n"));
  const errors = check().findings.filter(f => f.severity === "error");
  assert.deepEqual(errors.map(f => f.line), [3]);
  assert.match(errors[0].suggestion, /--wl-form-height/);
});

test("登录及系统设置定位公共库的旧配色调用，排除同名函数、类型、局部参数和未调用的导入", t => {
  const { write, check } = sample(t);
  write("src/Settings.vue", [
    "<template><span /></template>", '<script setup lang="ts">',
    'import { updateElementPlusTheme as paint } from "@jhlc/common-core/src/util/color";',
    'import * as palette from "@jhlc/common-core/lib/util/color.js";',
    'import { updateElementPlusTheme } from "./my-widget";',
    'function apply() { paint("primary", value) }',
    'palette.updateElementPlusTheme("primary", value)',
    'updateElementPlusTheme("primary", value)',
    'function local(paint) { paint(value) }',
    'function widget() { const paint = custom; paint(value) }',
    'const demo = ({palette}) => palette.updateElementPlusTheme(value)',
    '// paint(value)', '</script>',
  ].join("\n"));
  const issues = check().findings;
  assert.deepEqual(issues.map(i => i.line).sort(), [6, 7]);
  assert.ok(issues.every(i => i.code === "THEME_CALL" && i.severity === "error"));
  write("src/Settings.vue", '<script>import { updateElementPlusTheme } from "@jhlc/common-core/src/util/color";</script>');
  assert.deepEqual(check().findings, []);
});

test("继承方延迟加载的业务页面也不应偷偷装载主题，允许读取宿主实例", t => {
  const { write, check } = sample(t);
  write("src/Lazy.vue", [
    "<script setup>",
    'import { installPlatformTheme as boot, getPlatformTheme } from "@agile-team/wl-skills-ui/theme";',
    'import "@agile-team/wl-skills-ui/theme/base.css";',
    'onMounted(() => boot())', 'getPlatformTheme().setTheme("base")', '</script>',
  ].join("\n"));
  assert.deepEqual(check().findings.map(i => [i.line,i.code]), [[3, "THEME_IMPORT"], [4, "THEME_CALL"]]);
  write("src/Lazy.vue", '<script setup>import {getPlatformTheme} from "@agile-team/wl-skills-ui/theme";getPlatformTheme()</script>');
  assert.deepEqual(check().findings, []);
});
