import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { OLD_PACKAGE, inspectThemeEntries, themeDiagnosis } from "../theme-entry.mjs";
import { inspectThemeOwnership } from "../theme-ownership.mjs";

const ui = "@agile-team/wl-skills-ui";
const host = `import {installPlatformTheme as mount} from "${ui}/theme";\nexport const ui = mount({theme:"walsin"});`;
const runtime = `import "${ui}/runtime/profiles/legacy-jh-ag";`;
const preset = `@use "${ui}/styles/presets/legacy-jh-ag" as *;`;
const main = "src/main.ts", remote = "src/views/purchase/style/index.vue";

function setup(t, files = {}) {
  const base = mkdtempSync(join(tmpdir(), "wl-entry-"));
  const root = join(base, "app");
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const put = (file, text) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  for (const [file, text] of Object.entries({ "package.json": "{}", ...files })) put(file, text);
  const check = (role, options) => inspectThemeOwnership({ projectRoot: root, role, ...options });
  return { root, put, check, codes: (...args) => check(...args).findings.map(f => f.code) };
}

test("基座只装一次，平台主题入口、动态企业资源和系统设置组件分别取证", t => {
  const { put, root, check, codes } = setup(t, { [main]: host });
  assert.deepEqual(codes("host"), []);
  assert.equal(themeDiagnosis(inspectThemeEntries(root)).ok, true);
  assert.equal(check("library").findings[0].line, 2);
  put(main, host.replace('theme:"walsin"', 'theme:"acme", brands:[brand]'));
  assert.deepEqual(codes("host"), ["THEME_ENTRY_UNVERIFIED"]);
  assert.equal(themeDiagnosis(inspectThemeEntries(root)).status, "unverified");
  put(main, `import {getPlatformTheme} from "${ui}/theme"; getPlatformTheme().setTheme('base')`);
  assert.deepEqual(codes("child"), []);
  assert.deepEqual(codes("host"), ["THEME_ENTRY_OWNER"]);
  put(main, host.replace("walsin", "unknown"));
  assert.deepEqual(codes("host"), ["THEME_ENTRY_CONFLICT"]);
});

test("同一文档追踪 HTML、别名、默认入口调用和局部样式依赖，冲突给出真实位置", t => {
  const { put, check, codes } = setup(t, {
    "index.html": '<script type="module" src="/src/main.ts"></script>',
    [main]: 'import "@/setup"; import "./base.scss";',
    "src/setup/index.ts": 'import "../main";\n' + host,
    "src/base.scss": '@use "./variables";',
    "src/_variables.scss": '/* ' + preset + ' */',
  });
  assert.deepEqual(codes("standalone"), []);
  assert.equal(check("host").entries[0].filesChecked, 5);
  put("src/_variables.scss", preset);
  assert.deepEqual(codes("host"), ["THEME_ENTRY_CONFLICT"]);
  put("src/_variables.scss", "");
  put("index.html", `<link rel="stylesheet" href="/node_modules/${ui}/dist/themes/base.css">`);
  const issue = check("host").findings[0];
  assert.deepEqual([issue.file, issue.line], ["src/setup/index.ts", 3]);
  put(main, 'import main from "./main-core"; main();');
  put("src/main-core.ts", `import {installCommonPreset} from "${ui}/runtime/common-preset";
    export default async function(){ installCommonPreset() }`);
  assert.deepEqual(codes("host"), ["THEME_ENTRY_CONFLICT"]);
});

test("独立启动通过不能替代联邦入口，模板空入口和只有 AG 适配均需要修正", t => {
  const { put, check, codes } = setup(t, {
    [main]: 'try { await import("./main-core") } catch(e){throw e}',
    "src/main-core.ts": `${runtime} import "./style.scss";`,
    "src/style.scss": preset,
    [remote]: '<template><span /></template><style lang="scss"></style>',
  });
  assert.deepEqual(codes("legacy"), ["THEME_ENTRY_LEGACY"]);
  assert.equal(check("legacy").findings[0].file, remote);
  put(remote, `<script setup lang="ts">\n${runtime}</script>
  <style lang="scss">@use "${ui}/styles/vendors/ag-grid" as *;</style>`);
  assert.deepEqual(check("legacy").entries[1].legacy, { lock: true, tokens: false, styles: false });
  put(remote, `<script setup lang="ts">\n${runtime}</script><style src="@/style.scss"></style>`);
  assert.deepEqual(codes("legacy"), []);
  assert.deepEqual(check("legacy", { remoteEntry: [remote, remote] }).entries.map(e => e.kind), ["main", "remote"]);
});

test("组合部署下局部容器与平台继承不能混用，未执行的函数、类型和注释不算装载", t => {
  const { put, check, codes } = setup(t, { [main]: host.replace('theme:"walsin"', "scope: document.querySelector('#app')") });
  assert.deepEqual(codes("scoped"), []);
  assert.deepEqual(codes("child"), ["THEME_ENTRY_INHERIT"]);
  put(main, host.replace('theme:"walsin"', "document: iframe.contentDocument"));
  assert.deepEqual(codes("scoped"), ["THEME_ENTRY_SCOPE"]);
  put(main, `// ${runtime}\nimport type { DesignTheme } from "${ui}/theme"`);
  assert.deepEqual(codes("host"), ["THEME_ENTRY_OWNER"]);
  put(main, host.replace("export const ui = ", "function init(){") + "}");
  assert.equal(check("host").entries[0].native.length, 0);
  put(main, `\n\nimport "${OLD_PACKAGE}/dist/tokens.css"`);
  assert.equal(check("host").findings[0].line, 3);
  assert.deepEqual(codes("host"), ["THEME_ENTRY_OLD"]);
  put(main, `\n${runtime}`);
  assert.equal(check("child").findings[0].line, 2);
});

test("组件库 SCSS 入口及联邦模块独立检查，不扫描孤立文件", t => {
  const { put, codes } = setup(t, {
    "src/element-plus/index.scss": '@import "./table";',
    "src/element-plus/table.scss": '.el-table { height: var(--wl-table-header-height); }',
    "src/unused.ts": host,
  });
  assert.deepEqual(codes("library"), []);
  put("src/element-plus/table.scss", preset);
  assert.deepEqual(codes("library"), ["THEME_ENTRY_INHERIT"]);
  put("src/overrides.vue", `<script setup>${host}</script>`);
  assert.deepEqual(codes("child", { remoteEntry: "src/overrides.vue" }), ["THEME_ENTRY_INHERIT"]);
});

test("onMounted 与 setup 声明仅为待核验线索，不能冒充已挂载的独立容器", t => {
  const { put, check, codes } = setup(t);
  for (const statement of [
    "mounted(() => { ui = bind({ scope: root.value }) })",
    "mounted(() => bind({ scope: root.value }))",
    "const active = bind({ scope: root.value })",
  ]) {
    put(remote, `<script setup lang="ts">
    import { onMounted as mounted } from 'vue';
    import { installPlatformTheme as bind } from '${ui}/theme';
    ${statement}
    </script>`);
    const result = check("scoped");
    assert.deepEqual(result.entries[0].native, []);
    assert.equal(result.entries[0].uncertain, true);
    assert.deepEqual(result.findings.map(f => [f.code, f.line]), [["THEME_ENTRY_UNVERIFIED", 4]]);
  }
  for (const value of ["null", "undefined", "document.body", "document.documentElement"]) {
    put(remote, `<script>${host.replace('theme:"walsin"', "scope:" + value)}</script>`);
    assert.deepEqual(codes("scoped"), ["THEME_ENTRY_SCOPE"]);
  }
});

test("越界、符号链接和独立项目不读入内容，不能将未查到证据当成通过", t => {
  const { root, put, codes, check } = setup(t, { "../outside.ts": host, "sub/package.json": "{}", "sub/main.ts": host });
  assert.deepEqual(codes("child"), ["THEME_ENTRY_MISSING"]);
  symlinkSync(join(root, "../outside.ts"), join(root, "outside-link.ts"));
  for (const entry of ["../outside.ts", "outside-link.ts", "sub/main.ts", "missing.ts"]) {
    const result = check("child", { entry });
    assert.equal(result.entries[0].filesChecked, 0);
    assert.deepEqual(result.findings.map(f => f.code), ["THEME_ENTRY_PATH"]);
  }
  put(main, 'import "./missing";');
  assert.deepEqual(codes("child"), ["THEME_ENTRY_UNVERIFIED"]);
  assert.throws(() => check("invalid"), /未知主题角色/);
});

test("新模板独立运行自管，联邦运行继承；不能从联邦入口再加载全局主题", t => {
  const { put, check, codes } = setup(t, { [main]:host,[remote]:"<template><span /></template>" });
  assert.deepEqual(check("standalone").entries.map(e => e.role),["standalone","child"]);
  assert.deepEqual(codes("standalone"),[]);
  put(remote,`<script setup lang="ts">${runtime}</script>`);
  assert.deepEqual(codes("standalone"),["THEME_ENTRY_INHERIT"]);
});
