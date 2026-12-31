import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, relative, resolve, sep } from "node:path";
import { brandSpecifier, getBrand } from "../bin/theme-catalog.mjs";
import { THEME_ROLES } from "../standards/profiles-loader.mjs";
import { createProjectBoundary } from "./project-boundary.mjs";
import { lineOf } from "./rules/_shared.mjs";
import { parseVueSfc } from "./sfc-parser.mjs";
import { isLocalStyle, styleDependencyExtensions, stylesheetImports } from "./style-dependencies.mjs";
import { inspectScript, linkImports, recordStyle, themeDiagnosis } from "./theme-entry.mjs";

const supported = new Set([".html", ".less", ...styleDependencyExtensions]);
const forbidden = new Set(["node_modules", "dist", "dist-ssr", "build", "coverage", "target"]);
const legacyStyle = /^@agile-team\/wl-skills-ui\/(?:dist|styles(?:\/presets\/(?!(?:tokens-only|managed-jh)$)[\w-]+)?)$/;
const name = (root, path) => relative(root, path).split(sep).join("/");

// 只读工作区内的源代码。入口依赖图不执行 vite 配置、项目脚本或项目自带编译器。
function projectFiles(root) {
  const boundary = createProjectBoundary(root);
  const cache = new Map();
  let bytes = 0;
  function inspect(path) {
    const parts = relative(root, path).split(sep);
    if (parts.some(part => !part || part.startsWith(".") || forbidden.has(part))) return;
    let current = root;
    for (const part of parts) {
      current = resolve(current, part);
      if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return;
    }
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat && boundary.includes(path, { directory: stat.isDirectory() })) return stat;
  }
  function read(path) {
    if (cache.has(path)) return cache.get(path);
    const stat = inspect(path);
    if (!stat?.isFile() || !supported.has(extname(path)) || stat.size > 2 ** 20 ||
        cache.size >= 1024 || bytes + stat.size > 16 * 2 ** 20) return null;
    const text = readFileSync(path, "utf8");
    bytes += stat.size;
    cache.set(path, text);
    return text;
  }
  return { root, read, inspect, sourceRoles: new Map() };
}

function remoteFiles(files) {
  const roots = [resolve(files.root, "src/views")], found = [];
  for (const dir of roots) {
    if (!files.inspect(dir)?.isDirectory()) continue;
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (roots.length > 4096 || found.length >= 32) throw Error("入口过多，请显式指定联邦样式入口。");
      if (item.isDirectory()) roots.push(resolve(dir, item.name));
      if (basename(dir) === "style" && item.name === "index.vue") found.push(resolve(dir, item.name));
    }
  }
  return found.sort();
}

function resolveImport(root, from, ref, sass) {
  const path = ref.split(/[?#]/, 1)[0];
  if (!path || /^(?:[\w+.-]+:|\/\/|~?@[^/])/.test(path)) return;
  const local = /^(?:\.\.?\/|@\/|\/)/.test(path);
  if (!local && !sass) return;
  if (extname(path) && !supported.has(extname(path))) return;
  const base = path.startsWith("@/") ? resolve(root, "src", path.slice(2)) :
    path.startsWith("/") ? resolve(root, "." + path) : resolve(dirname(from), path);
  if (!base.startsWith(root + sep)) return null;
  const extensions = sass ? [".scss", ".sass", ".css", ".less"] : [".ts", ".js", ".vue", ".tsx", ".jsx", ".mjs", ".mts"];
  const paths = extname(base) ? [base] : extensions.flatMap(ext => [base + ext, resolve(base, "index" + ext)]);
  if (sass) paths.push(...paths.map(file => resolve(dirname(file), "_" + basename(file))));
  const matches = paths.filter(existsSync);
  if (matches.length !== 1) return local || matches.length ? null : undefined;
  return matches[0];
}

// 识别顶层执行的静态导入、await import 和无条件调用的默认启动函数。路由懒加载不算入口。
function scriptEdges(body, add) {
  const statements = body.flatMap(node => node.type === "TryStatement" ? node.block.body : [node]);
  const calls = new Set();
  for (const { expression } of statements) {
    const expr = expression?.type === "AwaitExpression" ? expression.argument : expression;
    if (expr?.type === "CallExpression" && expr.callee.type === "Identifier") calls.add(expr.callee.name);
  }
  for (const node of statements) {
    if (node.source && node.importKind !== "type" && node.exportKind !== "type" &&
        (!node.specifiers?.length || node.specifiers.some(s => s.importKind !== "type" && s.exportKind !== "type"))) {
      add(node.source.value, node.specifiers?.some(s => s.type === "ImportDefaultSpecifier" && calls.has(s.local.name)));
    }
    const expressions = node.declarations?.map(d => d.init) ?? [node.expression];
    for (const expr of expressions) {
      const current = expr?.type === "AwaitExpression" ? expr.argument : expr;
      if (current?.type === "ImportExpression") add(current.source.value, false, true);
    }
  }
}

function scanSource(text, file, calledDefault, report, add) {
  function styles(block) {
    if (block.src) add(block.src);
    let cursor = 0;
    for (const ref of stylesheetImports(block.text)) {
      cursor = block.text.indexOf(ref, cursor);
      recordStyle(ref, file, report, lineOf(block.text, cursor, block.lineOffset));
      add(ref, false, false, true);
      cursor += ref.length;
    }
  }
  function script(block) {
    if (block.src) return add(block.src);
    const body = inspectScript(block.text, file, report, null, { ...block, calledDefault });
    if (!body) { report.uncertain = file; return; }
    scriptEdges(body, add);
  }
  if (isLocalStyle(file) || file.endsWith(".less")) return styles({ text });
  if (!/\.(vue|html)$/.test(file)) return script({ text });
  const parsed = parseVueSfc(text, { mode: "fast" });
  for (const block of parsed.styles) styles(block);
  for (const block of parsed.scripts) script(block);
  if (file.endsWith(".html")) {
    for (const href of linkImports(text)) {
      recordStyle(href, file, report, lineOf(text, text.indexOf(href)));
      if (!href.includes("/node_modules/")) add(href);
    }
  }
}

function trace(files, role, start, fallback, output) {
  const report = { native: [], imports: [], styles: [], filesChecked: 0 };
  const queue = [{ path: start }], seen = new Set();
  for (const { path, calledDefault } of queue) {
    if (seen.has(path)) continue;
    seen.add(path);
    const file = name(files.root, path);
    let text;
    try { text = files.read(path); } catch { /* 不能读取的文件不能算作已验证。 */ }
    if (text == null) {
      output("PATH", "入口或依赖不可读、超限、跨项目或为符号链接。", "指定当前工程内的真实源文件。", file);
      report.incomplete = true;
      continue;
    }
    // 同一文件也被联邦模块使用时，以共享文档的继承约束为准。
    if (!files.sourceRoles.has(file) || role === "child") files.sourceRoles.set(file, role);
    report.filesChecked++;
    const add = (ref, call, lazy, sass) => {
      if (typeof ref !== "string") { report.uncertain = file; return; }
      if (lazy && ref.startsWith("@agile-team/")) {
        inspectScript("import " + JSON.stringify(ref), file, report);
        if (ref.endsWith("/theme")) report.uncertain = file;
      }
      const dependency = resolveImport(files.root, path, ref, sass);
      if (dependency === null) report.uncertain = file;
      if (dependency) queue.push({ path: dependency, calledDefault: call });
    };
    scanSource(text, file, calledDefault, report, add);
    if (start === path && fallback && !queue.some(item => /\.[cm]?[jt]sx?$/.test(item.path) && item.path !== resolve(files.root, "src/wl-ui-theme.js"))) {
      queue.push({ path: fallback });
    }
    if (queue.length > 4096) { report.uncertain = file; break; }
  }
  return report;
}

function checkRole(role, report, legacy, output) {
  const { native, lock, previousPackage } = report;
  const global = native.filter(item => item.kind !== "local");
  const old = report.legacy || lock;
  const check = themeDiagnosis(report);
  if (previousPackage) {
    output("OLD", "入口仍引用旧版 UI 包，主题来源不统一。", "先核对当前门户入口，避免叠加两套主题。", previousPackage, report.previousLine);
  } else if (check && !check.ok) {
    const conflict = global[1] || native[0];
    output("CONFLICT", check.description, check.suggestion, conflict?.entry, conflict?.line);
  } else if (role === "child" || role === "library") {
    if (old || native.length) output("INHERIT", "继承方正在装载额外主题或启用旧主题锁。",
      "移除本地主题入口，组件读取设计变量，切换操作复用基座实例。", old || native[0].entry,
      report.legacyLine || report.lockLine || native[0]?.line);
  } else if (role === "host" && global.length === 1 && !["mountProjectTheme", "installPlatformTheme"].includes(global[0].installer)) {
    output("HOST", "当前静态入口未提供可由子应用复用的基座实例。",
      "请用 mountProjectTheme 或 installPlatformTheme 建立唯一的平台入口。", global[0].entry, global[0].line);
  } else if (role === "legacy" && !native.some(item => item.installer === "mountProjectTheme")) {
    const missing = [!legacy.tokens && "华新令牌", !legacy.styles && "兼容样式", !legacy.lock && "运行时预设"].filter(Boolean);
    if (native.length || missing.length) output("LEGACY", native.length ? "兼容路径不能叠加原生装载器。" : "缺少" + missing.join("、") + "。",
      "在本入口加载完整兼容预设和对应的运行时。若基座已接管主题，请改用继承路径。");
  } else if (role === "scoped") {
    if (old || global.length || (!native.some(item => item.scoped) && !report.deferredScope)) output("SCOPE", "缺少明确的独立容器，或混入全局入口。",
      "使用 installDesignSystem({ scope }) 绑定已挂载的容器，弹层也须挂到该容器。");
  } else if (old || global.length !== 1) {
    output("OWNER", "未确认唯一的全局原生主题入口。",
      "在基座或独立应用入口选择一种装载方式，移除旧令牌和旧主题锁。");
  }
}

function checkProjectLoaders(root, role, native, output) {
  for (const loader of native) {
    if (loader.installer !== "mountProjectTheme") continue;
    if (loader.role !== role && !["child", "library"].includes(role)) {
      output("ROLE", "入口装载职责与项目绑定不一致。", "请核对 mountProjectTheme 的 role。", loader.entry, loader.line);
    }
    if (!loader.brandImport) continue;
    try {
      const expected = brandSpecifier(root, loader.theme);
      const matches = expected?.startsWith(".") && loader.brandImport.startsWith(".")
        ? resolve(root, "src", expected) === resolve(root, dirname(loader.entry), loader.brandImport)
        : loader.brandImport === expected;
      if (!getBrand(root, loader.theme) || !matches) {
        throw Error("主题标识与品牌来源不一致。");
      }
    } catch (error) {
      output("BRAND", error.message, "请恢复项目选定的主题资源及其导入路径。", loader.entry, loader.line);
    }
  }
}

function inspectEntry(files, role, kind, start, fallback, findings) {
  const file = name(files.root, start);
  const initial = findings.length;
  const prefix = (kind === "remote" ? "联邦入口 " : "主入口 ") + file + " · ";
  function output(id, message, suggestion, source = file, line, severity = "error") {
    findings.push({ code: "THEME_ENTRY_" + id, severity, file: source, line: line ?? 1, message: prefix + message, suggestion });
  }
  const report = trace(files, role, start, fallback, output);
  const { native, filesChecked, uncertain } = report;
  const legacy = { tokens: Boolean(report.legacy), styles: report.styles.some(style => legacyStyle.test(style.path)), lock: Boolean(report.lock) };
  if (filesChecked) checkRole(role, report, legacy, output);
  checkProjectLoaders(files.root, role, native, output);
  const dynamic = native.find(item => item.theme === null || item.allowedThemes === null);
  if (findings.length === initial) {
    if (report.deferredScope) output("UNVERIFIED", "容器主题声明位于组件生命周期，尚未验证实际挂载。",
      "进入该页面，检查容器归属、弹层与切换结果，离开页面后确认卸载。", report.deferredScope.entry, report.deferredScope.line, "warning");
    else if (dynamic || uncertain) output("UNVERIFIED", "有动态主题或无法静态确认的装载路径。",
      "复核依赖、实际挂载和登录后样式，不能据此判定运行时已生效。", dynamic?.entry || uncertain, dynamic?.line, "warning");
  }
  return { kind, role, file, filesChecked, native, legacy, uncertain: Boolean(uncertain || dynamic || report.incomplete || report.deferredScope) };
}

function defaults(files, role) {
  const first = paths => paths.map(path => resolve(files.root, path)).find(existsSync);
  const script = first(["src/main.ts", "src/main.js", "src/main.mts", "src/main.mjs", "src/main-core.ts"]);
  if (role === "library") return [first(["src/index.ts", "src/index.js", "src/index.scss", "src/element-plus/index.scss", "index.ts"]) || script];
  const html = first(["index.html", "public/index.html"]);
  return html ? [html, script] : [script];
}

export function inspectThemeOwnership({ projectRoot, role, entry, remoteEntry } = {}) {
  if (!THEME_ROLES.includes(role)) throw Error("未知主题角色，请使用 " + THEME_ROLES.join("、"));
  const files = projectFiles(resolve(projectRoot));
  const findings = [], entries = [];
  const [main, fallback] = entry == null ? defaults(files, role) : [resolve(files.root, entry)];
  if (main) entries.push(inspectEntry(files, role, "main", main, fallback, findings));
  const remotes = remoteEntry == null ? remoteFiles(files) : [remoteEntry].flat().map(file => resolve(files.root, file));
  // 独立启动由自身入口持有主题，联邦模式继承宿主，不向共享文档再次注入。
  const remoteRole = role === "standalone" ? "child" : role;
  if (!main && remotes.length && role === "standalone") findings.push({ code: "THEME_ENTRY_MISSING", severity: "error", file: ".", line: 1,
    message: "独立启动缺少主入口。", suggestion: "指定独立入口文件并分别确认两种运行方式。" });
  for (const remote of new Set(remotes)) entries.push(inspectEntry(files, remoteRole, "remote", remote, undefined, findings));
  if (!entries.length) findings.push({ code: "THEME_ENTRY_MISSING", severity: "error", file: ".", line: 1,
    message: "未找到可核对的主题入口。", suggestion: "请指定主入口或联邦模块真正执行的样式入口。" });
  return { findings, entries, sourceRoles: files.sourceRoles };
}
