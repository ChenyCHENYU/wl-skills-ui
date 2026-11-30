import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, extname, resolve, sep } from "node:path";
import { parseVueSfc } from "./sfc-parser.mjs";

const require = createRequire(import.meta.url);
const STYLE_EXTENSIONS = [".css", ".scss", ".sass"];
const MODULE_EXTENSIONS = [".js", ".ts", ".jsx", ".tsx", ".mjs", ".cjs", ".mts", ".cts"];
export const styleDependencyExtensions = [".vue", ...STYLE_EXTENSIONS, ...MODULE_EXTENSIONS];
export const isLocalStyle = (file) => STYLE_EXTENSIONS.includes(extname(file).toLowerCase());

function moduleStyles(text, lang) {
  if (!/\.(?:css|s[ac]ss)(?:[?#][^"'\r\n]*)?["']/i.test(text) || !/\bimport\b/.test(text)) return [];
  const plugins = [/^(?:ts|tsx|mts|cts)$/.test(lang) && "typescript", /^(?:jsx|tsx)$/.test(lang) && "jsx"].filter(Boolean);
  try {
    const { program } = require("@babel/parser").parse(text, { sourceType: "unambiguous", plugins });
    return program.body.filter(statement => statement.type === "ImportDeclaration" && statement.importKind !== "type" &&
      (!statement.specifiers.length || statement.specifiers.some((item) => item.importKind !== "type"))).map(statement => statement.source.value);
  } catch {
    // A real-looking import that could not be parsed should only add uncertainty.
    return null;
  }
}

function pageStyles(parsed) {
  return [...parsed.styles.map(({ src }) => src).filter(Boolean), ...parsed.scripts.flatMap(({ text, lang }) => moduleStyles(text, lang) || [])];
}

export function directPageStyles(parsed, page, projectRoot) {
  const styles = new Set();
  for (const reference of pageStyles(parsed)) {
    if (!/^\.\.?\//.test(reference) || !isLocalStyle(reference)) continue;
    const path = resolve(dirname(page), reference);
    if (!path.startsWith(projectRoot + sep)) continue;
    if (existsSync(path)) {
      const actual = realpathSync(path);
      if (!actual.startsWith(projectRoot + sep) || !statSync(actual).isFile()) continue;
    }
    styles.add(path);
  }
  return [...styles];
}

const STYLE_IMPORT_SPECIFIER = String.raw`url\(\s*(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s)]+)\s*\)|"[^"\r\n]+"|'[^'\r\n]+'`;
const STYLE_IMPORT_TOKENS = new RegExp(String.raw`\/\*[\s\S]*?\*\/|(?<![:\w])\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@(?:use|forward|import)\s+((?:${STYLE_IMPORT_SPECIFIER})(?:\s*,\s*(?:${STYLE_IMPORT_SPECIFIER}))*)`, "gi");

function stylesheetImports(source) {
  return [...source.matchAll(STYLE_IMPORT_TOKENS)].flatMap(token => token[1] ? [...token[1].matchAll(/"([^"\r\n]+)"|'([^'\r\n]+)'|url\(\s*([^\s"')]+)/gi)]
    .map(match => match[1] || match[2] || match[3]) : []);
}

function referencePaths(reference, importer, projectRoot, sass) {
  const path = reference.split(/[?#]/, 1)[0];
  if (!path || /^([\w+.-]+:|\/\/)/.test(path) || (!sass && !isLocalStyle(path))) return [];
  const absolute = path.startsWith("@/") ? resolve(projectRoot, "src", path.slice(2)) : path.startsWith("/") ?
    resolve(projectRoot, `.${path}`) : resolve(dirname(importer), path);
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

// Build only style references. Module importers may serve many pages, so their
// real scope is reported as pending rather than inferred from a Vue owner.
export function traceChangedStyles({ files, projectRoot, styles }) {
  const importers = new Map();
  let filesRead = 0, bytesRead = 0, limitReached = false, uncertain = false;
  const add = (references, importer, sass = false) => {
    for (const reference of references) {
      if (reference.includes("#{")) { uncertain = true; continue; }
      for (const path of referencePaths(reference, importer, projectRoot, sass)) {
        if (!importers.has(path)) importers.set(path, new Set());
        importers.get(path).add(importer);
      }
    }
  };
  for (const file of files) {
    bytesRead += statSync(file).size;
    if (++filesRead > 4096 || bytesRead > 24 * 1024 * 1024) { limitReached = true; break; }
    const text = readFileSync(file, "utf8");
    if (isLocalStyle(file)) add(stylesheetImports(text), file, true);
    else if (file.endsWith(".vue")) {
      if (!/\.(?:css|s[ac]ss)\b|@(?:use|forward|import)\b/i.test(text)) continue;
      const parsed = parseVueSfc(text.replace(/<!--[\s\S]*?-->/g, ""), { filename: file, mode: "fast" });
      add(parsed.styles.map(({ src }) => src).filter(Boolean), file);
      for (const block of parsed.styles) add(stylesheetImports(block.text), file, true);
      for (const block of parsed.scripts) {
        const refs = moduleStyles(block.text, block.lang);
        if (refs === null) uncertain = true;
        else add(refs, file);
      }
    } else {
      const refs = moduleStyles(text, extname(file).slice(1));
      if (refs === null) uncertain = true;
      else add(refs, file);
    }
  }

  const impact = new Map();
  for (const style of styles) {
    const pending = [style], seen = new Set(), pages = new Set();
    let hasOtherImporter = false, indirect = false;
    while (pending.length) {
      const path = pending.pop();
      if (seen.has(path)) continue;
      seen.add(path);
      if (seen.size > 128) { limitReached = true; break; }
      const parents = importers.get(path);
      if (!parents?.size) hasOtherImporter = true;
      for (const importer of parents || []) {
        if (importer.endsWith(".vue")) {
          pages.add(importer);
          if (path !== style) indirect = true;
        } else if (isLocalStyle(importer)) pending.push(importer);
        else hasOtherImporter = true;
      }
    }
    impact.set(style, { pages, indirect, unresolved: uncertain || !pages.size || hasOtherImporter });
  }
  return { impact, limitReached };
}
