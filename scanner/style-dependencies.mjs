import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, extname, relative, resolve, sep } from "node:path";
import { parseVueSfc } from "./sfc-parser.mjs";
import { createProjectBoundary } from "./project-boundary.mjs";

const require = createRequire(import.meta.url);
const STYLE_EXTENSIONS = [".css", ".scss", ".sass"];
const MODULE_EXTENSIONS = [".js", ".ts", ".jsx", ".tsx", ".mjs", ".cjs", ".mts", ".cts"];
export const styleDependencyExtensions = [".vue", ...STYLE_EXTENSIONS, ...MODULE_EXTENSIONS];
export const isLocalStyle = (file) => STYLE_EXTENSIONS.includes(extname(file).toLowerCase());

const STYLE_SPECIFIER = /\.(?:css|s[ac]ss)(?:[?#][^"'\r\n]*)?["']/i;
function moduleImports(text, lang, onComponent = null) {
  if ((!onComponent && !STYLE_SPECIFIER.test(text)) || !/\bimport\b/.test(text)) return [];
  const plugins = [/^(?:ts|tsx|mts|cts)$/.test(lang) && "typescript", /^(?:jsx|tsx)$/.test(lang) && "jsx"].filter(Boolean);
  try {
    const { program } = require("@babel/parser").parse(text, { sourceType: "unambiguous", plugins, createImportExpressions: true });
    const imports = program.body.filter(statement => statement.type === "ImportDeclaration" && statement.importKind !== "type" &&
      (!statement.specifiers.length || statement.specifiers.some((item) => item.importKind !== "type"))).map(statement => statement.source.value);
    if (onComponent) {
      for (const reference of imports) onComponent(reference);
      if (/\bimport\s*\(/.test(text)) visitLazyImports(program, onComponent);
    }
    return imports;
  } catch {
    // A real-looking import that could not be parsed should only add uncertainty.
    return null;
  }
}

function visitLazyImports(program, visit) {
  const stack = [program];
  while (stack.length) {
    const node = stack.pop();
    if (node.type === "ImportExpression") {
      const source = node.source;
      if (source.type === "StringLiteral") visit(source.value);
      if (source.type === "TemplateLiteral") {
        const prefix = source.quasis[0].value.cooked;
        if (prefix) visit(prefix, source.expressions.length ? source.quasis.at(-1).value.cooked : undefined);
      }
    }
    for (const item of Object.values(node)) {
      if (Array.isArray(item)) {
        for (const child of item) if (child?.type) stack.push(child);
      } else if (item?.type) stack.push(item);
    }
  }
}

const STYLE_IMPORT_SPECIFIER = String.raw`url\(\s*(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s)]+)\s*\)|"[^"\r\n]+"|'[^'\r\n]+'`;
const STYLE_IMPORT_TOKENS = new RegExp(String.raw`\/\*[\s\S]*?\*\/|(?<![:\w])\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@(?:use|forward|import)\s+((?:${STYLE_IMPORT_SPECIFIER})(?:\s*,\s*(?:${STYLE_IMPORT_SPECIFIER}))*)`, "gi");

export function stylesheetImports(source) {
  return [...source.matchAll(STYLE_IMPORT_TOKENS)].flatMap(token => token[1] ? [...token[1].matchAll(/"([^"\r\n]+)"|'([^'\r\n]+)'|url\(\s*([^\s"')]+)/gi)]
    .map(match => match[1] || match[2] || match[3]) : []);
}

function resolveLocal(path, importer, projectRoot) {
  return path.startsWith("@/") ? resolve(projectRoot, "src", path.slice(2)) : path.startsWith("/") ?
    resolve(projectRoot, `.${path}`) : resolve(dirname(importer), path);
}

function referencePaths(reference, importer, projectRoot, sass) {
  const path = reference.split(/[?#]/, 1)[0];
  if (!path || /^([\w+.-]+:|\/\/)/.test(path) || (!sass && !isLocalStyle(path))) return [];
  const absolute = resolveLocal(path, importer, projectRoot);
  if (!absolute.startsWith(projectRoot + sep)) return [];
  if (!sass) return [absolute];
  if (isLocalStyle(absolute)) return [absolute, resolve(dirname(absolute), `_${basename(absolute)}`)];
  if (extname(absolute)) return [];
  return STYLE_EXTENSIONS.flatMap(extension => [
    absolute + extension,
    resolve(dirname(absolute), `_${basename(absolute)}${extension}`),
    resolve(absolute, `index${extension}`),
    resolve(absolute, `_index${extension}`),
  ]);
}

// 同次扫描只加载一次依赖。检查内容和回执使用同一组项目内路径，绝不执行构建配置。
export function createStyleResolver(projectRoot, excludeDirs, exempt, projectBoundary = createProjectBoundary(projectRoot)) {
  const root = resolve(projectRoot), physicalRoot = realpathSync(root);
  const excluded = new Set(["node_modules", ".git", ".wl-skills", ...excludeDirs]);
  const styles = new Map(), pending = new Set();
  let bytesRead = 0;
  const name = file => relative(root, file).replaceAll("\\", "/");
  const allowed = (file, base) => file.startsWith(base + sep) &&
    !relative(base, file).split(sep).some(part => excluded.has(part));
  const warn = (file, reference, reason = "找不到唯一的项目内文件") => {
    const label = /^(?:[\w+.-]+:|\/\/)/.test(reference) ? "外部地址" : reference.split(/[?#]/, 1)[0].slice(0, 140);
    pending.add(name(file) + " → " + label + "（" + reason + "）");
  };
  function read(path, scoped) {
    if (styles.has(path)) {
      const previous = styles.get(path);
      previous.scoped &&= scoped;
      return previous;
    }
    const actual = realpathSync(path);
    if (!allowed(actual, physicalRoot) || !isLocalStyle(actual) || exempt.isExempt(name(path)) ||
        !projectBoundary.includes(path, { actual })) return null;
    const stat = statSync(actual);
    if (!stat.isFile() || styles.size >= 4096 || bytesRead + stat.size > 24 * 1024 * 1024) return null;
    bytesRead += stat.size;
    const text = readFileSync(actual, "utf8");
    const entry = { path, scoped, text, imports: stylesheetImports(text) };
    styles.set(path, entry);
    return entry;
  }
  function forPage(page, parsed) {
    const linked = new Map();
    const queue = [];
    for (const { src, text, scoped } of parsed.styles) {
      if (src) queue.push({ importer: page, reference: src, scoped });
      for (const reference of stylesheetImports(text)) queue.push({ importer: page, reference, scoped, sass: true });
    }
    for (const { text, lang } of parsed.scripts) {
      const imports = moduleImports(text, lang);
      if (!imports) warn(page, "import", "脚本中的样式引用解析失败");
      for (const reference of imports || []) {
        if (isLocalStyle(reference.split(/[?#]/, 1)[0]) && /^(?:\.\.?\/|@\/|\/)/.test(reference)) {
          queue.push({ importer: page, reference, scoped: false });
        }
      }
    }
    for (const [index, { importer, reference, scoped, sass }] of queue.entries()) {
      if (index >= 128) { warn(page, "…", "样式依赖超过单页追踪上限"); break; }
      if (reference.startsWith("sass:")) continue;
      const paths = referencePaths(reference, importer, root, sass)
        .filter(path => allowed(path, root) && existsSync(path));
      if (paths.length !== 1 || reference.includes("#{")) { warn(importer, reference); continue; }
      const path = paths[0];
      if (linked.has(path) && (!linked.get(path).scoped || scoped)) continue;
      let entry;
      try { entry = read(path, scoped); } catch { /* 失效链接、拒绝读取等均无可核验证据 */ }
      if (!entry) { warn(importer, reference, "越界、被排除、不可读或超出读取预算"); continue; }
      if (path.endsWith(".sass")) warn(importer, reference, "缩进式 Sass 需编译后核验");
      linked.set(path, entry);
      for (const child of entry.imports) queue.push({ importer: path, reference: child, scoped, sass: true });
    }
    return [...linked.values()];
  }
  return { styles, forPage, pending };
}

// Index both kinds of edges once. Follow only Vue consumers of a changed style,
// never infer application-wide coverage from a JS entry or a dynamic path.
export function traceChangedStyles({ files, projectRoot, styles }) {
  const importers = new Map();
  const pendingVue = new Set(), dynamicVue = [];
  let filesRead = 0, bytesRead = 0, limitReached = false, uncertain = false;
  const link = (path, importer) => {
    if (!importers.has(path)) importers.set(path, new Set());
    importers.get(path).add(importer);
  };
  const add = (references, importer, sass = false) => {
    for (const reference of references) {
      if (reference.includes("#{")) { uncertain = true; continue; }
      for (const path of referencePaths(reference, importer, projectRoot, sass)) link(path, importer);
    }
  };
  const addComponent = (file, reference, suffix) => {
    if (!/^(?:\.\.?\/|@\/|\/(?!\/))/.test(reference)) return;
    const path = resolveLocal(reference, file, projectRoot);
    if (!path.startsWith(projectRoot + sep)) return;
    if (suffix !== undefined) {
      dynamicVue.push({ prefix: path + (reference.endsWith("/") ? sep : ""), suffix });
    } else if (reference.endsWith(".vue")) link(path, file);
  };
  for (const file of files) {
    bytesRead += statSync(file).size;
    if (++filesRead > 4096 || bytesRead > 24 * 1024 * 1024) { limitReached = true; break; }
    const text = readFileSync(file, "utf8");
    if (isLocalStyle(file)) add(stylesheetImports(text), file, true);
    else if (file.endsWith(".vue")) {
      if (!/\.(?:css|s[ac]ss|vue)\b|@(?:use|forward|import)\b/i.test(text)) continue;
      const parsed = parseVueSfc(text.replace(/<!--[\s\S]*?-->/g, ""), { filename: file, mode: "fast" });
      add(parsed.styles.map(({ src }) => src).filter(Boolean), file);
      for (const block of parsed.styles) add(stylesheetImports(block.text), file, true);
      for (const block of parsed.scripts) {
        const refs = moduleImports(block.text, block.lang, block.text.includes(".vue") ?
          (reference, suffix) => addComponent(file, reference, suffix) : null);
        if (refs === null) {
          if (STYLE_SPECIFIER.test(block.text)) uncertain = true;
          // A malformed script in an unrelated view cannot invalidate all styles.
          for (const [, path] of block.text.matchAll(/["'`]((?:\.\.?\/|@\/|\/)[^"'`\r\n]+\.vue)["'`]/g)) {
            pendingVue.add(resolveLocal(path, file, projectRoot));
          }
        } else add(refs, file);
      }
    } else {
      const refs = moduleImports(text, extname(file).slice(1));
      if (refs === null) uncertain = true;
      else add(refs, file);
    }
  }

  const impact = new Map();
  for (const style of styles) {
    const seen = new Set(), visiting = new Set(), pages = new Set(), components = new Set(), owners = new Set();
    let hasOtherImporter = false, indirect = false;
    function visit(path) {
      if (visiting.has(path)) { hasOtherImporter = true; return; }
      if (seen.has(path)) return;
      if (seen.size >= 128) { limitReached = true; return; }
      seen.add(path);
      visiting.add(path);
      const parents = importers.get(path);
      const vue = path.endsWith(".vue");
      if (vue) {
        const pending = pendingVue.has(path) || dynamicVue.some(({ prefix, suffix }) => path.startsWith(prefix) && path.endsWith(suffix));
        if (pending) hasOtherImporter = true;
        if (parents?.size || pending || relative(projectRoot, path).split(sep).includes("components")) {
          components.add(path);
          if (!parents?.size) hasOtherImporter = true;
        } else pages.add(path);
      } else if (!parents?.size) hasOtherImporter = true;
      for (const importer of parents || []) {
        if (importer.endsWith(".vue")) {
          if (!vue) owners.add(importer);
          if (path !== style) indirect = true;
          visit(importer);
        } else if (isLocalStyle(importer)) visit(importer);
        else hasOtherImporter = true;
      }
      visiting.delete(path);
    }
    visit(style);
    impact.set(style, { pages, components, owners, indirect, unresolved: uncertain || !pages.size || hasOtherImporter });
  }
  return { impact, limitReached };
}
