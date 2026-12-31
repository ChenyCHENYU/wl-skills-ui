import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, relative, resolve } from "node:path";
import { createProjectBoundary } from "./project-boundary.mjs";
import { lineOf } from "./rules/_shared.mjs";
import { literalStyleRules, selectorParts } from "./rules/_style-blocks.mjs";
import { recordStyle } from "./theme-entry.mjs";
import { parseVueSfc } from "./sfc-parser.mjs";

const require = createRequire(import.meta.url);
const ignored = new Set(["node_modules", "dist", "dist-ssr", "build", "coverage", "out", "target", "vendor", "vendors", "third-party",
  "tests", "__tests__", "fixtures", "generated", "storybook-static"]);
const rootOnly = new Set(["test", "examples", "example", "demo", "docs", "public"]);
const extensions = /\.(?:vue|css|scss|less|[cm]?[jt]sx?)$/i;
const omit = /\.(?:test|spec|stories|min|bundle|generated|d)\.[^.]+$/i;
// 与随包发布的桥接表同源。部分变量在根元素和表单内分别映射，保留全部合法映射。
const aliases = new Map();
for (const [, key, token] of readFileSync(new URL("../dist/themes/base.css", import.meta.url), "utf8")
  .matchAll(/^\s*(--(?:el|ag)-[\w-]+):\s*var\((--wl-[\w-]+)/gm)) {
  if (!aliases.has(key)) aliases.set(key, new Set());
  aliases.get(key).add(token);
}

function controlled(key) {
  return key.startsWith("--wl-") || aliases.has(key) ||
    /^--ag-(?:foreground|background|header-background|header-foreground|border|selected-row-background|row-hover)-color$/.test(key);
}

const writeTip = "移除局部重定义，从所属主题读取变量。登录和偏好切换交给同一个装载实例。";
const dimensions = [
  [/^th(?=[.:[\s]|$)|[.-](?:table__header(?:-wrapper)?|ag-header(?:-cell|-row)?)$/, "--wl-table-header-height"],
  [/[.-](?:table__row|ag-row)$/, "--wl-table-row-height"],
  [/[.-]tree-node__content$/, "--wl-tree-height"],
];

function literal(property, value, target, component) {
  if (/\b(?:var|v-bind|url)\(|\$/.test(value)) return;
  if (/^(?:height|min-height|font-size)$/.test(property) && /^\d+(?:\.\d+)?(?:px|rem)$/.test(value)) {
    const dimension = dimensions.find(([pattern]) => pattern.test(target));
    if (dimension && property !== "font-size") return { token: dimension[1], exact: component && property === "height" };
    if (property === "font-size" && (component || dimension)) return { token: "--wl-font-size-body" };
  }
  if (/^(?:background(?:-color)?|color|border(?:-.+)?|box-shadow)$/.test(property) &&
    /(?:#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\()/.test(value)) {
    return { token: property === "box-shadow" ? "--wl-shadow" : null };
  }
  if (!component) return;
  if (property === "border-radius" && /^(?!9{2,}px$)[1-9]\d*(?:\.\d+)?px\b/.test(value)) return { token: "--wl-radius-control" };
  if (/^(?:padding|gap|row-gap|column-gap)(?:-(?:left|right|top|bottom|inline|block))?$/.test(property) &&
    /(?:^|\s)[1-9]\d*px\b/.test(value)) return { token: property.includes("gap") ? "--wl-toolbar-gap" : "--wl-padding" };
}

// 表头内图标的尺寸与表头本身无关，只判断选择器末端。只读静态声明，不执行 Sass。
function inspectStyle({ text, lineOffset }, role, report) {
  for (const { selectors, declarations } of literalStyleRules(text)) {
    const target = selectorParts(selectors.at(-1), /[\s>+~,]/).at(-1) || "";
    const component = (role === "library" || selectors.some(s => /\.(?:el|ag|jh)-[\w-]+/.test(s))) &&
      !selectors.some(s => /--(?:small|large|mini|compact)\b/.test(s));
    for (const { property, value, index } of declarations) {
      const line = lineOf(text, index, lineOffset);
      if (controlled(property)) {
        // 组件库允许将公开设计变量映射到组件变量，业务页面不得反过来覆盖品牌。
        const bridge = /^var\(\s*(--wl-[\w-]+)/.exec(value)?.[1];
        const mappings = aliases.get(property);
        if (role === "library" && mappings?.has(bridge)) continue;
        const tip = mappings ? "删除覆盖声明，读取 " + [...mappings].map(name => "var(" + name + ")").join(" 或 ") + "。" : writeTip;
        report("THEME_WRITE", "error", line, "样式直接改写受管变量 " + property, tip);
        continue;
      }
      const hit = literal(property, value, target, component);
      if (!hit) continue;
      const tip = hit.token ? "核对语义后使用 var(" + hit.token + ")，兼容旧版可将原值作为回退值。" :
        "按用途选择主题的文本、背景、边框或状态颜色，保留有业务依据的例外。";
      report("THEME_LITERAL", hit.exact ? "error" : "warning", line, property + " 写死为 " + value.slice(0, 70), tip);
    }
  }
}

function memberName(node) {
  return node?.computed ? node.property?.value : node?.property?.name;
}

function* nodes(ast, parents) {
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    yield node;
    for (const value of Object.values(node)) {
      if (!Array.isArray(value) && !value?.type) continue;
      for (const child of Array.isArray(value) ? value : [value]) {
        if (!child?.type) continue;
        parents?.set(child, node);
        stack.push(child);
      }
    }
  }
}

function variableName(node) {
  if (node?.type === "StringLiteral") return node.value;
  if (node?.type === "TemplateLiteral") return node.quasis[0].value.cooked || "";
  if (node?.type === "BinaryExpression" && node.operator === "+") return variableName(node.left);
  return "";
}

// 只跟踪明确的模块导入。设置页和登录逻辑常通过公共函数写入，不能仅搜索 setProperty。
const uiPackage = "@agile-team/wl-skills-ui";
const colorModule = /^@jhlc\/common-core\/(?:src|lib)\/util\/color(?:\.[jt]s)?$/;
const inheritanceTip = "复用 getPlatformTheme() 获取宿主实例。组件和继承方不要重复装载主题。";

function importedWriters(body, inherits, lineOffset, report) {
  const bindings = new Map();
  for (const node of body) {
    if (node.type !== "ImportDeclaration" || node.importKind === "type") continue;
    const path = node.source.value;
    const jh = colorModule.test(path);
    if (!jh && (!inherits || !path.startsWith(uiPackage + "/"))) continue;
    const names = jh ? ["updateElementPlusTheme"] : ["installPlatformTheme", "installDesignSystem", "installBrandThemeLock", "mountProjectTheme"];
    for (const spec of node.specifiers) {
      if (spec.importKind === "type") continue;
      const namespace = spec.type === "ImportNamespaceSpecifier";
      if (namespace || names.includes(spec.imported?.name)) {
        bindings.set(spec.local.name, { namespace, names, method: spec.imported?.name, jh });
      }
    }
    if (jh || (node.specifiers.length && node.specifiers.every(s => s.importKind === "type"))) continue;
    const source = { native: [], styles: [] };
    recordStyle(path, path, source);
    if (source.legacy || source.native.length || path === uiPackage + "/runtime/auto" || path.startsWith(uiPackage + "/runtime/profiles/")) {
      report("THEME_IMPORT", "error", lineOffset + node.loc.start.line, "继承方导入了独立主题或旧运行时预设", inheritanceTip);
    }
  }
  return bindings;
}

function defines(pattern, name) {
  if (!pattern) return false;
  if (pattern.type === "ObjectPattern") return pattern.properties.some(p => defines(p.value ?? p.argument, name));
  if (pattern.type === "ArrayPattern") return pattern.elements.some(p => defines(p, name));
  if (pattern.type === "AssignmentPattern") return defines(pattern.left, name);
  if (pattern.type === "RestElement") return defines(pattern.argument, name);
  return pattern.type === "Identifier" && pattern.name === name;
}

function isShadowed(call, parents, name) {
  for (let p = parents.get(call); p && p.type !== "Program"; p = parents.get(p)) {
    if (p.params?.some(param => defines(param, name)) || defines(p.param, name) || defines(p.id, name)) return true;
    const statements = p.type === "BlockStatement" ? p.body : [p.init, p.left];
    if (statements.some(n => defines(n?.id, name) || n?.declarations?.some(d => defines(d.id, name)))) return true;
  }
  return false;
}

function inspectImportedCall(node, parents, bindings, lineOffset, report) {
  const fn = node.callee;
  const local = fn.name ?? fn.object?.name;
  const binding = bindings.get(local);
  if (!binding || (binding.namespace ? !binding.names.includes(memberName(fn)) : fn.name !== local)) return;
  if (isShadowed(node, parents, local)) return;
  const method = binding.method ?? memberName(fn);
  report("THEME_CALL", "error", lineOffset + node.loc.start.line,
    binding.jh ? "调用公共库 " + method + " 会重写平台配色" : "继承方调用 " + method + " 重复装载主题",
    binding.jh ? "登录时由基座恢复主题 ID，设置页复用同一实例切换。移除旧的逐色写入。" : inheritanceTip);
}

function inspectScript({ text, lineOffset, lang }, role, report) {
  const inherits = role === "child" || role === "library";
  if (!text.includes("setProperty") && !text.includes("/util/color") && !(inherits && text.includes(uiPackage))) return;
  const plugins = ["typescript", "decorators-legacy"];
  if (/sx$/.test(lang)) plugins.push("jsx");
  const { program } = require("@babel/parser").parse(text, { sourceType: "unambiguous", plugins });
  const bindings = importedWriters(program.body, inherits, lineOffset, report);
  if (!bindings.size && !text.includes("setProperty")) return;
  const parents = bindings.size ? new WeakMap() : undefined;
  const writes = [];
  const dynamicKeys = new Set();
  for (const node of nodes(program, parents)) {
    if (parents && ["CallExpression", "OptionalCallExpression"].includes(node.type)) {
      inspectImportedCall(node, parents, bindings, lineOffset, report);
    }
    if (node.type === "ObjectProperty" && !node.computed && isThemeKey(variableName(node.value))) dynamicKeys.add(node.key.name ?? node.key.value);
    if (memberName(node.callee) === "setProperty" && memberName(node.callee.object) === "style") writes.push(node);
  }
  for (const { callee, arguments: [first, value], loc } of writes) {
    const key = variableName(first);
    const rootTarget = callee.object.object;
    const onRoot = rootTarget.object?.name === "document" && ["body", "documentElement"].includes(memberName(rootTarget));
    const line = lineOffset + loc.start.line;
    if (isThemeKey(key) || (onRoot && !key && dynamicKeys.has(memberName(first)))) {
      report("THEME_WRITE", "error", line, "脚本通过 style.setProperty 改写" + (key || "动态主题变量"), writeTip);
    } else if (onRoot && !key && (dynamicKeys.size || /color/i.test(memberName(value) ?? value?.name))) {
      report("THEME_WRITE", "warning", line, "根节点使用动态变量名，无法确定是否覆盖主题", writeTip);
    }
  }
}

function isThemeKey(key) {
  return controlled(key) || /^--(?:el-color-|ag-(?:header|row)-)$/.test(key);
}

function inspectTemplate({ text, lineOffset }, role, report) {
  const tags = /<!--[\s\S]*?-->|<[a-z](?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  const attributes = /\s([^\s"'<=>/]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/dg;
  for (const tag of text.matchAll(tags)) {
    if (tag[0].startsWith("<!--") || !tag[0].includes("style")) continue;
    for (const attr of tag[0].matchAll(attributes)) {
      if (!/^(?:(?:v-bind)?:)?style$/.test(attr[1])) continue;
      const index = tag.index + attr.indices[2][0];
      const base = lineOf(text, index, lineOffset) - 1;
      const style = /^['"]/.test(attr[2]) ? attr[2].slice(1, -1) : attr[2];
      if (attr[1] === "style") {
        inspectStyle({ text: "x{" + style + "}", lineOffset: base }, role, report);
      } else if (/--(?:wl|el|ag)-/.test(style)) {
        const expr = require("@babel/parser").parseExpression(style, { plugins: ["typescript"] });
        for (const obj of expr.type === "ArrayExpression" ? expr.elements : [expr]) {
          if (obj?.type !== "ObjectExpression") continue;
          for (const prop of obj.properties) {
            const key = variableName(prop.key);
            if (controlled(key)) report("THEME_WRITE", "error", base + prop.loc.start.line, "模板绑定直接改写受管变量 " + key, writeTip);
          }
        }
      }
    }
  }
}

function inspectFile(file, text, role, report) {
  const extension = extname(file).toLowerCase();
  if (extension === ".vue" || extension === ".html") {
    const { styles, scripts, template } = parseVueSfc(text, { mode: "fast" });
    for (const block of styles) inspectStyle(block, role, report);
    for (const block of scripts) inspectScript(block, role, report);
    inspectTemplate(template, role, report);
  } else if (/\.(?:css|scss|less)$/.test(extension)) inspectStyle({ text, lineOffset: 0 }, role, report);
  else inspectScript({ text, lineOffset: 0, lang: extension.slice(1) }, role, report);
}

export function inspectThemePolicy({ projectRoot, role, sourceRoles = new Map() }) {
  // 真实入口及本地依赖优先于示例、测试目录的名称约定。仅放行已确认的路径。
  const parents = new Set();
  for (const file of sourceRoles.keys()) {
    for (let end = file.lastIndexOf("/"); end > 0; end = file.lastIndexOf("/", end - 1)) parents.add(file.slice(0, end));
  }
  const root = resolve(projectRoot);
  const boundary = createProjectBoundary(root);
  const findings = [];
  const suggestions = new Map();
  const dirs = [{ path: root, restricted: false }];
  function record(item) {
    // 同一类建议仅展示一个位置与总数，明确的写入冲突和漏扫文件逐项保留。
    if (item.code === "THEME_LITERAL" && item.severity === "warning") {
      const first = suggestions.get(item.suggestion);
      if (first) {
        first.count++;
        first.item.message = first.message + "（同类共 " + first.count + " 处，先核对此例）";
        return;
      }
      suggestions.set(item.suggestion, { item, count: 1, message: item.message });
    }
    findings.push(item);
  }
  let filesChecked = 0, bytes = 0, visited = 0;
  function incomplete(file, message) {
    findings.push({ code: "THEME_INCOMPLETE", severity: "warning", file, line: 1, message,
      suggestion: "请核对源码可读性、文件大小与语法，分项目复查。未读取的文件不能计为通过。" });
  }
  while (dirs.length) {
    const { path: dir, restricted } = dirs.pop();
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); }
    catch { incomplete(relative(root, dir) || ".", "无法读取源码目录"); continue; }
    for (const entry of entries) {
      if (++visited > 65536 || filesChecked >= 8192 || bytes >= 64 * 1024 * 1024) {
        incomplete(".", "项目超过扫描上限，仅检查了部分源码");
        return { filesChecked, findings };
      }
      if (entry.name.startsWith(".")) continue;
      const path = join(dir, entry.name);
      const file = relative(root, path).replaceAll("\\", "/");
      const selected = sourceRoles.has(file);
      const excluded = restricted || ignored.has(entry.name) || (dir === root && rootOnly.has(entry.name));
      if (excluded && !selected && !parents.has(file)) continue;
      try {
        if (entry.isDirectory()) {
          if (boundary.includes(path, { directory: true })) dirs.push({ path, restricted: excluded });
          continue;
        }
        if (!entry.isFile() || (!selected && (!extensions.test(file) || omit.test(file))) || !boundary.includes(path)) continue;
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.size > 1024 * 1024) { incomplete(file, "文件过大或类型异常，未检查"); continue; }
        bytes += stat.size;
        inspectFile(file, readFileSync(path, "utf8"), sourceRoles.get(file) ?? role, (code, severity, line, message, suggestion) =>
          record({ code, severity, file, line, message, suggestion }));
        filesChecked++;
      } catch { incomplete(file, "无法安全读取或解析源码"); }
    }
  }
  return { filesChecked, findings };
}
