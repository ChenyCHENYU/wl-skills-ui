import { createRequire } from "node:module";
import { findTags, issue, lineOf } from "./_shared.mjs";

const require = createRequire(import.meta.url);
const offCenter = /^(?:left|right|start|end|justify)$/;
const keys = { R001: "align", R014: "header-align" };
const labels = { R001: "数据单元格", R014: "表头" };

// 仅编辑能证明的静态值。先读完整属性，避免 header-align、data-align
// 或 label 中的示例文字被当成正文 align。扫描与修复使用同一组位置。
export function columnCenterEdits(text) {
  if (!text.endsWith(">")) return [];
  const attrs = new Map();
  for (const match of text.matchAll(/\s+([^\s"'<=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/dg)) {
    const [, raw, double, single, bare] = match;
    if (/^(?:v-bind(?:\.|$)|(?:v-bind)?:\[)/.test(raw)) return [];
    const name = raw.replace(/^(?:v-bind)?:/, "").replace(/\..*$/, "").replace(/^headerAlign$/, "header-align");
    if (!["align", "header-align", "type"].includes(name)) continue;
    if (attrs.has(name)) return [];
    const value = double ?? single ?? bare;
    const literal = /^(?:v-bind)?:/.test(raw) ? /^\s*(['"])([a-z]+)\1\s*$/.exec(value)?.[2] : value;
    const start = (match.indices[2] ?? match.indices[3] ?? match.indices[4])?.[0];
    attrs.set(name, { literal, start: literal ? start + value.indexOf(literal) : null });
  }
  const edits = [];
  for (const [rule, key] of Object.entries(keys)) {
    const attr = attrs.get(key);
    if (!attr) {
      if (rule === "R014" && attrs.get("type")?.literal !== "selection") continue;
      const start = text.match(/^<[\w-]+/)[0].length;
      edits.push({ rule, start, end: start, text: " " + key + '="center"' });
    } else if (offCenter.test(attr.literal)) {
      edits.push({ rule, start: attr.start, end: attr.start + attr.literal.length, text: "center", value: attr.literal });
    }
  }
  return edits;
}

export function checkColumns(template, file, offset, rule) {
  const issues = [];
  for (const tag of ["el-table-column", "ElTableColumn"]) {
    for (const { text, index } of findTags(template, tag)) {
      for (const edit of columnCenterEdits(text)) {
        if (edit.rule !== rule) continue;
        const message = edit.value ? labels[rule] + "采用 " + edit.value + " 对齐" :
          rule === "R014" ? "选择列表头未显式居中" : "数据单元格缺少居中设置";
        issues.push(issue(file, lineOf(template, index + edit.start, offset), rule,
          "table", rule === "R001" ? "error" : "warning", message,
          '将本列的 ' + keys[rule] + ' 设为 "center"，核对表头与数据单元格是否对齐'));
      }
    }
  }
  return issues;
}

// 只识别本包 defineColumns 的字面量列。列对象可能被复用，给出位置与修改建议，不自动改业务脚本。
function properties(node) {
  while (node?.type === "TSAsExpression" || node?.type === "TSSatisfiesExpression") node = node.expression;
  const map = new Map();
  if (node?.type === "ObjectExpression") {
    for (const p of node.properties) {
      if (p.type === "SpreadElement" || p.computed) map.clear();
      else map.set(p.key.name ?? p.key.value, p.value);
    }
  }
  return map;
}

function collectColumns(array, findings) {
  if (array?.type === "TSAsExpression" || array?.type === "TSSatisfiesExpression") {
    return collectColumns(array.expression, findings);
  }
  if (array?.type !== "ArrayExpression") return;
  for (const item of array.elements) {
    const column = properties(item);
    const style = properties(column.get("cellStyle"));
    for (const [rule, key, value] of [
      ["R001", "align", column.get("align")],
      ["R001", "cellStyle.textAlign", style.get("textAlign") ?? style.get("text-align")],
      ["R014", "headerAlign", column.get("headerAlign")],
    ]) {
      if (value?.type === "StringLiteral" && offCenter.test(value.value)) {
        findings.push({ rule, key, start: value.start, value: value.value });
      }
    }
    collectColumns(column.get("children"), findings);
  }
}

function parseColumns(script, file) {
  const plugins = ["typescript", "decorators-legacy"];
  if (/\.(?:[jt]sx|vue)$/.test(file)) plugins.push("jsx");
  let program;
  try {
    program = require("@babel/parser").parse(script, { sourceType: "unambiguous", plugins }).program;
  } catch {
    return [];
  }
  const aliases = new Set();
  for (const statement of program.body) {
    if (statement.type !== "ImportDeclaration" || statement.importKind === "type" || statement.source.value !== "@agile-team/wl-skills-ui/runtime") continue;
    for (const specifier of statement.specifiers) {
      if (specifier.importKind !== "type" && specifier.imported?.name === "defineColumns") aliases.add(specifier.local.name);
    }
  }
  if (!aliases.size) return [];
  const findings = [];
  function visit(node) {
    if (node.params?.some(param => aliases.has(param.name))) return;
    if (node.type === "BlockStatement" && node.body.some(item => aliases.has(item.id?.name) ||
        item.declarations?.some(declaration => aliases.has(declaration.id.name)))) return;
    if (node.type === "CallExpression" && aliases.has(node.callee.name)) {
      collectColumns(node.arguments[0], findings);
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const entry of child) if (entry?.type) visit(entry);
      } else if (child?.type) visit(child);
    }
  }
  visit(program);
  return findings;
}

let lastColumns;
export function checkScriptColumns(script, file, offset, rule) {
  if (!script.includes("defineColumns") || !script.includes("@agile-team/wl-skills-ui/runtime")) return [];
  if (lastColumns?.script !== script || lastColumns.file !== file) {
    lastColumns = { script, file, findings: parseColumns(script, file) };
  }
  return lastColumns.findings.filter(entry => entry.rule === rule).map(({ start, key, value }) => ({
    ...issue(file, lineOf(script, start, offset), rule, "table", rule === "R001" ? "error" : "warning",
      "defineColumns 的 " + key + " 使" + labels[rule] + "采用 " + value + " 对齐",
      "核对业务例外，将该列 " + key + " 设为 'center'，并检查表头和数据单元格"),
    fixable: false,
  }));
}
