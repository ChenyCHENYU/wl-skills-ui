import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import { createProjectBoundary } from "./project-boundary.mjs";
import { stylesheetImports } from "./style-dependencies.mjs";

const require = createRequire(import.meta.url);
const PACKAGE = "@agile-team/wl-skills-ui";
const loaders = new Set(["installDesignSystem", "installPlatformTheme", "mountProjectTheme"]);
export const THEMES = require("../dist/theme-ids.json");
export const { defaultTheme } = require("../standards/profiles.json");
export const OLD_PACKAGE = "@agile-team/wk-skills-ui";
const STYLE_ENTRIES = [
  "src/assets/style/main.scss", "src/assets/style/index.scss", "src/assets/styles/index.scss",
  "src/styles/main.scss", "src/styles/index.scss", "src/main.scss", "src/style.scss",
];
const MAIN_ENTRIES = ["src/main.ts", "src/main.js", "src/main-core.ts", "src/main-core.js", "src/main.mts", "src/main.mjs"];

export function* linkImports(html) {
  const markup = html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  for (const [tag] of markup.matchAll(/<[a-z][\w-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
    if (!/^<link(?=[\s/>])/i.test(tag)) continue;
    const attributes = new Map([...tag.matchAll(/\s+([^\s"'<=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)]
      .map(([, name, double, single, bare]) => [name.toLowerCase(), double ?? single ?? bare]));
    const href = attributes.get("href")?.split(/[?#]/)[0];
    if (attributes.has("disabled") || !attributes.get("rel")?.toLowerCase().split(/\s+/).includes("stylesheet") || !href) continue;
    yield href;
  }
}
// 仅采信入口模块中直接执行的调用。字符串、注释、类型、同名本地函数和未执行的函数体均不作装载证据。
function topLevelCalls(statement) {
  const node = statement.declaration || statement;
  const values = node.type === "VariableDeclaration" ? node.declarations.map(d => d.init)
    : [node.type === "ExpressionStatement" ? node.expression : node];
  return values.map(expr => expr?.type === "AssignmentExpression" && expr.operator === "=" ? expr.right : expr)
    .map(expr => expr?.type === "AwaitExpression" ? expr.argument : expr)
    .filter(expr => expr?.type === "CallExpression");
}

function option(arg, name, fallback) {
  if (!arg) return fallback;
  if (arg.type !== "ObjectExpression") return null;
  let result = fallback;
  for (const prop of arg.properties) {
    if (prop.type !== "ObjectProperty" || prop.computed) result = null;
    else if ((prop.key.name ?? prop.key.value) === name) result = prop.value.value ?? null;
  }
  return result;
}

function entryCalls(body, declarations) {
  const names = new Map();
  for (const node of declarations) {
    const source = node.source.value;
    if (source !== PACKAGE && !source.startsWith(PACKAGE + "/")) continue;
    for (const spec of node.specifiers) {
      if (spec.importKind !== "type") names.set(spec.local.name, { source, name: spec.imported?.name, namespace: spec.type === "ImportNamespaceSpecifier" });
    }
  }
  const calls = [];
  for (const call of body.flatMap(topLevelCalls)) {
    const fn = call.callee;
    const binding = names.get(fn.name ?? fn.object?.name);
    if (!binding) continue;
    const name = binding.namespace && !fn.computed ? fn.property?.name : fn.name && binding.name;
    calls.push({ source: binding.source, name, arg: call.arguments[0], line: call.loc.start.line });
  }
  return calls;
}

function invalidScope(value) {
  return value?.type === "NullLiteral" || value?.name === "undefined" ||
    (value?.object?.name === "document" && ["body", "documentElement"].includes(value.property?.name));
}

function loader(call, entry, imports = []) {
  const { arg, name, line } = call;
  const properties = new Map(arg?.type === "ObjectExpression" ? arg.properties.filter(p =>
    p.type === "ObjectProperty" && !p.computed).map(p => [p.key.name ?? p.key.value, p.value]) : []);
  const scoped = properties.has("scope") && !invalidScope(properties.get("scope"));
  const local = properties.has("scope") || properties.has("document");
  // 外部品牌由平台校验。检查器不能据此读取任意文件名或套用内置色板。
  const asset = properties.get("brands")?.elements?.[0];
  const path = asset?.type === "Identifier" && imports.find(n => n.specifiers.some(spec =>
    spec.type === "ImportDefaultSpecifier" && spec.local.name === asset.name))?.source.value;
  const brandImport = name === "mountProjectTheme" && path;
  const external = properties.has("brands") && !brandImport;
  const ownership = name === "mountProjectTheme" ? { role: option(arg, "role", "auto") } : {};
  const allowed = properties.get("allowedThemes");
  if (allowed && name !== "installDesignSystem") {
    const list = allowed.type === "ArrayExpression" ? allowed.elements : undefined;
    ownership.allowedThemes = list?.every(node => node?.type === "StringLiteral") ? list.map(item => item.value) : null;
  }
  return { entry, line, theme: external ? null : option(arg, "theme", defaultTheme), ...ownership,
    ...(brandImport ? { brandImport } : {}),
    kind: local ? "local" : "loader", scoped, installer: name };
}

function calledStatements(body, calledDefault) {
  if (!calledDefault) return body;
  const exported = body.find(node => node.type === "ExportDefaultDeclaration")?.declaration;
  return exported?.body?.type === "BlockStatement" && !exported.params?.length
    ? body.concat(exported.body.body) : body;
}

// 组件可能从未挂载。回调只提供待核验的位置，不把它计为已执行的主题入口。
function deferredScope(body, imports, entry) {
  const hooks = new Set(["onMounted"]);
  for (const node of imports.filter(n => n.source.value === "vue")) {
    for (const spec of node.specifiers) if (spec.imported?.name === "onMounted") hooks.add(spec.local.name);
  }
  for (const call of body.flatMap(topLevelCalls)) {
    if (!hooks.has(call.callee.name)) continue;
    const fn = call.arguments[0]?.body;
    if (!fn) continue;
    const statements = fn.type === "BlockStatement" ? fn.body : [{ type: "ExpressionStatement", expression: fn }];
    for (const candidate of entryCalls(statements, imports)) {
      if (candidate.source === PACKAGE + "/theme" && loaders.has(candidate.name)
        && loader(candidate, entry).scoped) return { entry, line: candidate.line };
    }
  }
}

function inspectCalls(body, imports, entry, report, setup) {
  const count = report.native.length;
  const installer = PACKAGE + "/theme";
  for (const call of entryCalls(body, imports)) {
    const { source: path, name, arg } = call;
    if (path === installer && loaders.has(name)) {
      const loaded = loader(call, entry, imports);
      if (setup) report.uncertain = entry;
      if (setup && loaded.scoped) report.deferredScope = loaded;
      else report.native.push(loaded);
    }
    if (["installBrandThemeLock", "installCommonPreset", "installUiRuntimeProfile"].includes(name) ||
        (name === "installUiRuntimeGuards" && option(arg, "themeLock", true) !== false)) {
      report.lock = entry;
      report.lockLine = call.line;
    }
  }
  if (imports.some(node => node.source.value === installer &&
    node.specifiers.some(spec => spec.importKind !== "type" && spec.imported?.name !== "getPlatformTheme"))) {
    report.deferredScope ||= deferredScope(body, imports, entry);
    if (report.native.length === count || report.deferredScope) report.uncertain = entry;
  }
}

export function inspectScript(source, entry, report, styles, { lang = entry.split(".").at(-1), lineOffset = 0, calledDefault, setup } = {}) {
  let body;
  try {
    const plugins = [/^(?:[cm]?ts|tsx)$/.test(lang) && "typescript", /^(?:jsx|tsx)$/.test(lang) && "jsx"].filter(Boolean);
    body = require("@babel/parser").parse(source, {
      sourceType: "unambiguous", plugins, startLine: lineOffset + 1, createImportExpressions: true,
    }).program.body;
  } catch {
    if (source.includes(PACKAGE + "/theme")) report.uncertain = entry;
    return;
  }
  const imports = body.filter(node => node.type === "ImportDeclaration" && node.importKind !== "type" &&
    (!node.specifiers.length || node.specifiers.some(spec => spec.importKind !== "type")));
  for (const { source: { value: specifier }, loc } of imports) {
    report.imports.push({ entry, specifier, line: loc.start.line });
    if (specifier === PACKAGE + "/runtime/auto" || specifier.startsWith(PACKAGE + "/runtime/profiles/")) {
      report.lock = entry;
      report.lockLine = loc.start.line;
    }
    if (/^(?:\.|@)\/.+\.(?:css|scss)$/.test(specifier)) styles?.add(relative("/", resolve("/src", specifier.replace(/^@\//, ""))));
    else if (specifier.startsWith("@agile-team/")) recordStyle(specifier, entry, report, loc.start.line);
  }
  inspectCalls(calledStatements(body, calledDefault), imports, entry, report, setup);
  return body;
}

export function recordStyle(specifier, entry, report, line = 1) {
  const path = specifier.replace(/^~/, "").replace(/\.scss$/, "").replace(/^(.*wl-skills-ui\/(?:styles|styles\/tokens|dist))\/index$/, "$1");
  if (path === OLD_PACKAGE || path.includes(OLD_PACKAGE + "/")) {
    report.previousPackage = entry;
    report.previousLine = line;
    return;
  }
  const theme = path.match(/(?:^|\/)@agile-team\/wl-skills-ui\/(?:dist\/themes|theme)\/([^/]+)\.css$/);
  if (theme) {
    report.native.push({ entry, line, theme: theme[1], kind: "css" });
    return;
  }
  if (path === PACKAGE + "/styles/presets/managed-jh") {
    report.styles.push({ entry, path });
    return;
  }
  if (/(?:^|\/)(?:css-var-compile|tokens)\.css$/i.test(path) ||
      /(?:^|\/)wl-skills-ui\/design\/tokens\/(?:index|base)\.css$/i.test(path) ||
      /^@agile-team\/wl-skills-ui\/(?:design\/tokens|dist|styles(?:\/tokens|\/presets\/[\w-]+)?)$/.test(path)) {
    if (!report.legacy) report.legacyLine = line;
    report.legacy ||= entry;
  }
  if (path === PACKAGE || path.startsWith(PACKAGE + "/styles") || /(?:^|\/)shared\/index$/.test(path) ||
      (path.startsWith(PACKAGE + "/dist") && !path.endsWith(".css"))) report.styles.push({ entry, path });
}

export function inspectThemeEntries(projectRoot) {
  const root = resolve(projectRoot);
  const boundary = createProjectBoundary(root);
  const report = { native: [], imports: [], styles: [], evidence: [] };
  const read = entry => {
    const path = join(root, entry);
    if (!existsSync(path)) return null;
    try {
      if (!boundary.includes(path) || !statSync(path).isFile()) return null;
      report.evidence.push(path);
      return readFileSync(path, "utf8");
    } catch {
      // 入口缺失或指向工程外时不追读；静态证据不足，禁用主题自动替换。
      report.uncertain = entry;
      return null;
    }
  };
  const index = existsSync(join(root, "index.html")) ? "index.html" : "public/index.html";
  for (const href of linkImports(read(index) || "")) recordStyle(href, index, report);
  const styles = new Set(STYLE_ENTRIES);
  for (const entry of MAIN_ENTRIES) {
    const source = read(entry);
    if (source && (source.includes(PACKAGE) || source.includes(OLD_PACKAGE) || /\.s?css/.test(source))) inspectScript(source, entry, report, styles);
  }
  for (const entry of styles) {
    const source = read(entry);
    if (source === null) continue;
    report.styleEntry ||= entry;
    for (const specifier of stylesheetImports(source)) recordStyle(specifier, entry, report);
  }
  return report;
}

export function themeEvidencePaths(projectRoot) {
  return inspectThemeEntries(projectRoot).evidence;
}

export function themeDiagnosis({ native, lock, legacy, uncertain, previousPackage }) {
  const active = native[0];
  if (!active && !uncertain && !previousPackage) return null;
  const problem = (description, suggestion) => ({ severity: "error", ok: false, description, suggestion });
  const review = description => ({ severity: "warning", ok: true, status: "unverified", description,
    suggestion: "请核对主入口调用及浏览器最终样式，确认主题后再自动替换颜色。" });
  if (previousPackage) {
    const note = `${previousPackage} 仍引用旧包 ${OLD_PACKAGE}`;
    if (active || legacy || lock) return problem(note + "，与现有主题入口并存", "核对门户和基座主题来源，迁移后只保留一个装载入口。");
    return review(note + "，请先核对原有适配再迁移，避免叠加主题");
  }
  if (!active) return review(`${uncertain} 无法确认原生主题是否装载，请检查 installDesignSystem 的实际调用`);
  if (lock || legacy) {
    return problem(`${active.entry} 的原生主题与 ${lock || legacy} 的${lock ? "旧主题锁" : "旧样式令牌"}冲突`,
      "同一页面只保留一个主题来源。采用原生主题时请移除旧令牌和回写锁，保留按需加载的交互能力。");
  }
  const globals = native.filter(item => item.kind !== "local");
  if (globals.length > 1) {
    return problem(`检测到多处主题装载（${globals.map(item => item.entry + " · " + (item.theme ?? "动态主题")).join("、")}）`,
      "全页只保留一个主题入口。需独立换肤时请分别指定项目容器 scope。");
  }
  const denied = native.find(item => item.allowedThemes && (!item.allowedThemes.length ||
    item.allowedThemes.some(id => !/^[a-z][a-z0-9-]{0,47}$/.test(id)) ||
    (item.theme !== null && !item.allowedThemes.includes(item.theme))));
  if (denied) return problem(denied.entry + " 的 allowedThemes 无效或未包含初始主题 " + denied.theme,
    "请核对初始主题和平台允许列表，避免浏览器启动时报错。");
  const invalid = native.find(item => item.theme !== null && !item.brandImport && !THEMES.includes(item.theme));
  if (invalid) {
    return problem(`${invalid.entry} 指定了未登记的主题 ${invalid.theme}`, `请选择已发布的主题 ${THEMES.join("、")}。`);
  }
  if (native.length > globals.length) {
    return review(`${active.entry} 声明独立容器或文档。请验证各项目主题及弹层归属，不按单一品牌替换颜色`);
  }
  if (active.theme === null || active.allowedThemes === null || uncertain) return review(`${active.entry} 的主题无法静态确定`);
  const kind = active.kind === "css" ? "静态样式" : `${active.installer} 调用`;
  return { ok: true, severity: "info", description: `${active.entry} 已声明原生主题 ${active.theme}（${kind}）`, suggestion: "" };
}
