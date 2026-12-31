// 仓库维护命令。只编译显式登记的主题，不扫描本机的客户文件。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { elementName, resolveTheme, variables } from "./design-system/resolve.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = file => readFileSync(join(root, file), "utf8");
const load = id => JSON.parse(read(`scripts/design-system/${id}.json`));
const base = load("base");
const themes = { base: resolveTheme(base), walsin: resolveTheme(base, load("walsin")) };
const { defaultTheme } = JSON.parse(read("standards/profiles.json"));
if (!Object.hasOwn(themes, defaultTheme)) throw new Error("默认主题未登记");
const opts = process.argv.slice(2);
if (opts.length && !(opts.length === 1 && opts[0] === "--check") && !(opts.length === 2 && opts[0] === "--preview")) {
  throw new Error("请使用 sync:tokens、check:tokens 或 theme:preview <品牌差异.json>");
}
const generated = "由 pnpm run sync:tokens 生成，请在 scripts/design-system 中维护。";
const output = new Map();
const lines = map => Object.entries(map).map(([key, val]) => `  ${key}: ${val};`).join("\n");
const json = obj => JSON.stringify(obj, null, 2);
output.set("dist/theme-ids.json", json(Object.keys(themes)) + "\n");
const aliases = {
  "--el-bg-color": "surface-panel", "--el-bg-color-page": "surface-page",
  "--el-font-family": "font-family-sans", "--el-component-size": "component-size-default",
  "--ds-primary": "color-primary", "--ds-primary-hover": "color-primary-light-1",
  "--ds-primary-active": "color-primary-dark-1", "--ds-primary-light": "color-primary-light-9",
  "--ag-row-height": "table-row-height", "--ag-header-height": "table-header-height",
};
for (const key of Object.keys(themes.base)) {
  const name = elementName(key);
  if (name) aliases[name] = key;
}

const mapping = Object.fromEntries(Object.entries(aliases).map(([name, key]) => [name, `var(--wl-${key})`]));
const components = read("scripts/design-system/element.css") + read("styles/element/_column-center.scss") + read("styles/element/_table-density.scss");
const header = "/* " + generated + " */\n";
const rootSelector = ":root, :root body";
const css = (selector, map) => selector + " {\n" + lines(map) + "\n}\n";
function nativeCss(native, id) {
  return header + css(rootSelector, { "--wl-theme-delivery": "static", "--wl-theme-id": id, ...native, ...mapping }) + components;
}

// 试色产物始终放在独立临时目录，既不修改已登记主题，也不写入 npm 的发布目录。
if (opts[0] === "--preview") {
  const input = JSON.parse(readFileSync(opts[1], "utf8"));
  let original = themes.base;
  let draft;
  if (input?.schema !== undefined) {
    // 预览和实际装载使用相同的企业资产解析器，差异只相对于所选基线。
    const { resolveEnterpriseBrand } = await import("../runtime/enterprise-brand.ts");
    const brand = resolveEnterpriseBrand(input);
    original = themes[brand.base];
    draft = { ...original };
    for (const [name, value] of Object.entries(brand.variables)) draft[name.slice("--wl-".length)] = value;
  } else {
    draft = resolveTheme(base, input);
  }
  const native = Object.fromEntries(Object.entries(draft).map(([key, value]) => ["--wl-" + key, value]));
  const diff = Object.entries(draft).filter(([key, value]) => original[key] !== value)
    .map(([token, value]) => ({ token, base: original[token], value }));
  const dir = mkdtempSync(join(tmpdir(), "wl-ui-preview-"));
  writeFileSync(join(dir, "theme.css"), nativeCss(native, input?.schema === 1 ? input.id : "preview"));
  writeFileSync(join(dir, "changes.json"), json(diff) + "\n");
  const { buildPreview } = await import("./design-system/preview.mjs");
  await buildPreview(root, dir);
  console.log(JSON.stringify({ dir, preview: join(dir, "index.html"), changed: diff.length }));
  process.exit(0);
}
const common = {};
const variants = {};
for (const [id, tokens] of Object.entries(themes)) {
  const vars = variables(tokens);
  const native = {};
  variants[id] = { "--wl-theme-id": id };
  for (const [key, value] of Object.entries(tokens)) {
    const name = "--wl-" + key;
    native[name] = value;
    if (Object.values(themes).every(item => item[key] === value)) common[name] = value;
    else variants[id][name] = value;
  }
  for (const [name, key] of Object.entries(aliases)) {
    if (!Object.hasOwn(tokens, key)) throw new Error("组件引用不存在 " + key);
    vars[name] = tokens[key];
  }
  output.set(`dist/themes/${id}.json`, json(vars) + "\n");
  output.set(`dist/themes/${id}.css`, nativeCss(native, id));
}

// 仅动态入口携带已登记的切换选项。固定主题仅需一份 CSS。
// 同一份样式仅对装载器标记的文档或容器生效。容器重建组件别名，避免 var() 在父层已解析。
const host = ":root[data-wl-theme-host]";
const local = "[data-wl-theme-scope]";
const dynamic = Object.entries(variants).map(([id, vars]) => {
  const scope = host + `[data-wl-theme="${id}"]`;
  return css(`${scope}, ${scope} body, [data-wl-theme-scope="${id}"]`, vars);
}).join("");
const sharedCss = css(`${host}, ${host} body, ${local}`, { ...common, ...mapping });
const scopedCss = components.replaceAll(":root body", `:is(${host} body, ${local})`);
output.set("runtime/generated/theme-css.ts",
  `// ${generated}\nexport const themes = ${json(Object.keys(themes))} as const;\n` +
  `export const defaultTheme = ${json(defaultTheme)} as const;\n` +
  `export const primary = ${json(Object.fromEntries(Object.entries(themes).map(([id, values]) => [id, values["color-primary"]])))} as const;\n` +
  "export const css = `" + sharedCss + dynamic + scopedCss + "`;\n");

// 老项目继续使用原来的变量名、优先级、色阶和内联保护范围。
const legacy = variables(themes.walsin);
const locked = {};
const oldVars = { "--wl-theme-delivery": "legacy", "--wl-theme-id": "walsin" };
for (const [name, value] of Object.entries(legacy)) {
  const lock = /^--el-(color-(primary|success|warning|danger|error)(-|$)|border-radius-)/.test(name);
  if (lock) locked[name] = value;
  const strong = lock || /^--(wk-font-family-sans|el-fill-color)/.test(name);
  oldVars[name] = value + (strong ? " !important" : "");
}
const legacyCss = header + css(":root body", oldVars);
output.set("design/tokens/base.css", legacyCss);
output.set("dist/tokens.css", legacyCss);
output.set("styles/tokens/index.scss", read("scripts/design-system/aliases.scss") + "\n" + legacyCss);
output.set("runtime/generated/brand.ts",
  `// ${generated}\nexport const BRAND_THEME_TOKENS = Object.freeze(${json(locked)} as const);\n`);

for (const [file, content] of output) {
  if (existsSync(join(root, file)) && read(file) === content) continue;
  if (process.argv.includes("--check")) {
    console.error(`${file} 与令牌源不一致，运行 pnpm run sync:tokens 后检查差异`);
    process.exitCode = 1;
  } else {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
}
