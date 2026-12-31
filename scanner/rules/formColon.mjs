/** Package-owned platform item contract. Scan and fix share these exact AST findings. */
import { createRequire } from "node:module";
import { extname } from "node:path";
import { parseVueSfc } from "../sfc-parser.mjs";
import { findTags, issue, lineOf } from "./_shared.mjs";

const ITEM_TYPES = new Set(["BaseFormItemDesc", "BaseQueryItemDesc"]);
const require = createRequire(import.meta.url);
let parser;
const scriptParser = () => parser ??= require("@babel/parser");
const unwrap = node => ["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "ParenthesizedExpression"].includes(node?.type) ? unwrap(node.expression) : node;
const keyName = node => node?.type === "Identifier" ? node.name : node?.type === "StringLiteral" ? node.value : null;
function walk(node, visit, parent) {
  if (!node || typeof node !== "object") return;
  if (typeof node.type === "string") visit(node, parent);
  for (const [key, child] of Object.entries(node)) {
    if (["loc", "comments", "tokens", "errors"].includes(key)) continue;
    if (Array.isArray(child)) { for (const item of child) if (item?.type) walk(item, visit, node); }
    else if (child?.type) walk(child, visit, node);
  }
}
function options(filename, lang) {
  return { sourceType: "unambiguous", plugins: [...(/tsx?|mts|cts/.test(lang || extname(filename).slice(1)) ? ["typescript"] : []), ...(/jsx|tsx/.test(lang || filename) ? ["jsx"] : [])] };
}
function returns(fn) {
  if (fn.body?.type !== "BlockStatement") return fn.body ? [fn.body] : [];
  const result = [];
  const visit = node => {
    if (!node || typeof node !== "object") return;
    if (node.type === "ReturnStatement") { if (node.argument) result.push(node.argument); return; }
    if (/Function|Method/.test(node.type || "") || node.type === "ClassDeclaration") return;
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit);
      else if (child?.type) visit(child);
    }
  };
  visit(fn.body); return result;
}

function labelState({ property: label, uncertain: labelSources, inherited }, describeSource) {
  if (!label && !labelSources.length) return null;
  const unknownLabel = !label || label.type !== "ObjectProperty";
  const literal = unwrap(label?.value);
  const suffix = literal?.type === "StringLiteral" && /[:：]\s*$/.test(literal.value);
  const dynamicSuffix = literal?.type === "BinaryExpression" && literal.operator === "+" && literal.right.type === "StringLiteral" && /[:：]\s*$/.test(literal.right.value) || literal?.type === "TemplateLiteral" && literal.expressions.length > 0 && /[:：]\s*$/.test(literal.quasis.at(-1)?.value.cooked || "");
  const shared = suffix && inherited ? describeSource(inherited, "label") : null;
  return { literal, suffix, dynamicSuffix, unknownLabel, shared, labelSources };
}

function colonState({ property: colon, uncertain: colonSources, inherited }, describeSource) {
  const uncertainAfter = colonSources.length > 0;
  const value = unwrap(colon?.value);
  const disabled = value?.type === "BooleanLiteral" && value.value === false && !uncertainAfter;
  const safeColon = !disabled && !uncertainAfter && (!colon || value?.type === "BooleanLiteral" && value.value === true);
  const shared = safeColon && inherited ? describeSource(inherited, "showColon") : null;
  return { colon, value, disabled, safeColon, shared, colonSources };
}

function describeColonIssue(label, setting, canEdit) {
  const { suffix, dynamicSuffix, unknownLabel, labelSources } = label;
  const { colon, disabled, value, safeColon, colonSources } = setting;
  const uncertainLabelAfter = labelSources.length > 0;
  const uncertainAfter = colonSources.length > 0;
  const sharedEdits = [label.shared, setting.shared].filter(Boolean);
  const manualReview = (!disabled && !safeColon) || Boolean(dynamicSuffix) || uncertainLabelAfter || unknownLabel || !canEdit || sharedEdits.length > 0;
  const names = (entries) => entries.map(({ source, line }) => `${source}（第 ${line} 行）`).join("、");
  const reasons = [
    ...(uncertainLabelAfter ? [`展开或计算属性 ${names(labelSources)} 可能提供或覆盖 label 文本`] : unknownLabel ? ["无法静态确定 label 文本"] : []),
    ...(!disabled ? [uncertainAfter ? `后续展开 ${names(colonSources)} 可能覆盖 showColon` : colon && value?.type !== "BooleanLiteral" ? "showColon 为动态值，无法确定为 false" : "平台字段未明确关闭 showColon，原生控件可能直接拼接冒号"] : []),
    ...(suffix || dynamicSuffix ? ["字段 label 文本末尾自带冒号，CSS 无法消除文本后缀"] : []),
    ...(sharedEdits.length ? [`${names(sharedEdits)} 来自共享对象，请在当前字段确认覆盖方式`] : []),
  ];
  const reviewSources = [...labelSources, ...colonSources, ...sharedEdits];
  return { manualReview, reasons, reviewSources };
}

function addColonEdits(edits, object, code, offset, { safeColon, colon }, { suffix, literal }) {
  if (safeColon && colon) edits.push({ start: offset + colon.value.start, end: offset + colon.value.end, text: "false" });
  else if (safeColon) {
    const leading = code.slice(object.start + 1, object.properties[0].start);
    const spacing = leading.match(/\r?\n([\t ]*)/);
    edits.push({ start: offset + object.start + 1, end: offset + object.start + 1, text: spacing ? `${leading.includes("\r\n") ? "\r\n" : "\n"}${spacing[1]}showColon: false,` : " showColon: false," });
  }
  if (suffix) edits.push({ start: offset + literal.start, end: offset + literal.end, text: JSON.stringify(literal.value.replace(/[:：](\s*)$/, "$1")) });
}

export function analyzeFormColon(source, { filename = "source.ts", parsed } = {}) {
  const vue = filename.toLowerCase().endsWith(".vue");
  const blocks = vue ? [...(parsed || parseVueSfc(source, { filename, mode: "fast" })).scripts] : [{ text: source, offset: 0, lang: extname(filename).slice(1) }];
  if (vue && !blocks.length) blocks.push({ text: "", offset: 0, lang: "js" });
  const issues = [], edits = [], seen = new Set();
  const units = blocks.map(block => {
    try { return { ...block, ast: scriptParser().parse(block.text, options(filename, block.lang)) }; }
    catch (error) { throw new Error(`${filename}:${lineOf(source, block.offset || 0) + (error.loc?.line || 1) - 1} 无法解析表单字段源码，R045 未验证：${error.message}`, { cause: error }); }
  });
  for (const unit of units) {
    const bindings = new Map(), aliases = new Map(), types = new Set(ITEM_TYPES), reassigned = new Set();
    const parents = new WeakMap(), declarations = new Map(), stableLocal = new WeakMap(), shadowedHelpers = new Set();
    const spreadBindings = new Map(), otherUses = new Set();
    let shadowedUndefined = false;
    const bind = (name, value) => bindings.set(name, bindings.has(name) ? null : value);
    function collectReferences(node, parent) {
      if (node.type === "Identifier" && parent && parent.id !== node &&
        (parent.computed || parent.key !== node || parent.value === node) && parent.type !== "SpreadElement") {
        let owner = parent;
        while (unwrap(owner) !== owner) owner = parents.get(owner);
        if (owner?.type !== "SpreadElement") otherUses.add(node.name);
      }
    }
    function collectShadowedNames(node) {
      if (/^Import.*Specifier$/.test(node.type) && node.local) shadowedHelpers.add(node.local.name);
      for (const param of node.params || (node.type === "CatchClause" ? [node.param] : [])) walk(param, child => {
        if (child.type === "Identifier") shadowedHelpers.add(child.name);
      });
      if (!shadowedUndefined) {
        const pattern = node.params || (node.type === "CatchClause" ? [node.param] : node.type === "VariableDeclarator" ? [node.id] : []);
        for (const value of pattern) walk(value, child => {
          if (child.type === "Identifier" && child.name === "undefined") shadowedUndefined = true;
        });
        if (node.local?.name === "undefined" || node.id?.name === "undefined") shadowedUndefined = true;
      }
    }
    walk(unit.ast, (node, parent) => {
      if (parent) parents.set(node, parent);
      if (node.type === "ImportSpecifier" && ITEM_TYPES.has(keyName(node.imported))) types.add(node.local.name);
      if (node.type === "AssignmentExpression" && node.left.type === "Identifier") reassigned.add(node.left.name);
      if (node.type === "TSTypeAliasDeclaration") aliases.set(node.id.name, node.typeAnnotation);
      if (node.type === "VariableDeclarator" && node.id.type === "Identifier") {
        bind(node.id.name, node.init);
        declarations.set(node.id.name, node);
      }
      if (node.type === "FunctionDeclaration" && node.id) bind(node.id.name, node);
      collectReferences(node, parent);
      collectShadowedNames(node);
    });
    function itemType(node, depth = 0) {
      if (!node || depth > 6) return false;
      if (["TSTypeAnnotation", "TSArrayType", "TSParenthesizedType"].includes(node.type)) return itemType(node.typeAnnotation || node.elementType, depth + 1);
      if (node.type === "TSTypeReference") {
        const name = keyName(node.typeName);
        return types.has(name) || itemType(aliases.get(name), depth + 1) || ["Array", "ReadonlyArray", "Ref", "ComputedRef"].includes(name) && (node.typeParameters?.params || []).some(value => itemType(value, depth + 1));
      }
      return false;
    }
    function objects(node, depth = 0) {
      node = unwrap(node);
      if (!node || depth > 8) return [];
      if (node.type === "ObjectExpression") return [node];
      if (node.type === "ArrayExpression") return node.elements.flatMap(value => objects(value?.type === "SpreadElement" ? value.argument : value, depth + 1));
      if (node.type === "Identifier") return objects(bindings.get(node.name), depth + 1);
      if (node.type === "ConditionalExpression") return [...objects(node.consequent, depth + 1), ...objects(node.alternate, depth + 1)];
      if (/Function|Method/.test(node.type)) return returns(node).flatMap(value => objects(value, depth + 1));
      if (node.type === "CallExpression") {
        const callee = unwrap(node.callee);
        if (callee?.type === "MemberExpression" && keyName(callee.property) === "map") return objects(node.arguments[0], depth + 1);
        if (callee?.type === "Identifier" && ["ref", "reactive", "computed"].includes(callee.name)) return objects(node.arguments[0], depth + 1);
      }
      return [];
    }
    function localResult(name, fn) {
      const matches = (fn?.body?.body || []).flatMap(statement => statement.type === "VariableDeclaration" && statement.kind === "const" ?
        statement.declarations.filter(item => item.id.type === "Identifier" && item.id.name === name) : []);
      if (matches.length !== 1 || fn.params.some(param => param.name === name)) return null;
      const [declaration] = matches;
      if (!stableLocal.has(declaration)) {
        let stable = true;
        walk(fn.body, (node, parent) => {
          if (!stable || node.type !== "Identifier" || node.name !== name || node === declaration.id) return;
          if (!parent?.computed && parent?.key === node && parent.value !== node) return;
          let current = node;
          let owner = parent;
          while (owner && (owner.type === "ConditionalExpression" && owner.test !== current ||
            ["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "ParenthesizedExpression"].includes(owner.type))) {
            current = owner;
            owner = parents.get(owner);
          }
          stable = owner?.type === "ReturnStatement" || owner?.type === "SpreadElement" ||
            ["IfStatement", "ConditionalExpression"].includes(owner?.type) && owner.test === current;
        });
        stableLocal.set(declaration, stable);
      }
      return stableLocal.get(declaration) ? declaration.init : null;
    }

    function localHelper(name) {
      const helper = bindings.get(name);
      if (!helper || reassigned.has(name) || shadowedHelpers.has(name) || !/Function/.test(helper.type)) return null;
      const declaration = declarations.get(name);
      let scope = parents.get(declaration ? parents.get(declaration) : helper);
      if (scope?.type === "ExportNamedDeclaration") scope = parents.get(scope);
      return scope?.type === "Program" ? helper : null;
    }

    function spreadSafe(node, property = "showColon", depth = 0, fn) {
      node = unwrap(node);
      if (!node || depth > 12) return false;
      if (node.type === "Identifier") {
        if (node.name === "undefined" && !shadowedUndefined && !reassigned.has("undefined")) return true;
        return spreadSafe(localResult(node.name, fn), property, depth + 1, fn);
      }
      if (node.type === "NullLiteral" || node.type === "UnaryExpression" && node.operator === "void") return true;
      if (node.type === "ConditionalExpression") return spreadSafe(node.consequent, property, depth + 1, fn) && spreadSafe(node.alternate, property, depth + 1, fn);
      if (node.type === "CallExpression" && node.callee.type === "Identifier") {
        const helper = localHelper(node.callee.name);
        const values = helper ? returns(helper) : [];
        return values.length > 0 && values.every(value => spreadSafe(value, property, depth + 1, helper));
      }
      return node.type === "ObjectExpression" && node.properties.every(prop => prop.type === "SpreadElement" ?
        spreadSafe(prop.argument, property, depth + 1, fn) : !["get", "set"].includes(prop.kind) &&
        (!prop.computed || prop.key.type === "StringLiteral") && keyName(prop.key) !== null && keyName(prop.key) !== property);
    }

    function staticSpread(node) {
      if (node?.type !== "Identifier") return null;
      if (!spreadBindings.has(node.name)) {
        const declaration = declarations.get(node.name);
        const statement = parents.get(declaration);
        const value = unwrap(bindings.get(node.name));
        const safe = value?.type === "ObjectExpression" && statement?.kind === "const" &&
          parents.get(statement)?.type === "Program" && !otherUses.has(node.name) &&
          !reassigned.has(node.name) && !shadowedHelpers.has(node.name);
        spreadBindings.set(node.name, safe ? value : null);
      }
      const value = spreadBindings.get(node.name);
      return value?.end < node.start ? value : null;
    }

    function inspect(object, code = unit.text, offset = unit.offset || 0, canEdit = true) {
      const id = offset + object.start;
      if (seen.has(id)) return; seen.add(id);
      const describeSource = (prop, field) => {
        const argument = unwrap(prop.argument);
        const spread = argument?.type === "CallExpression" && argument.callee.type === "Identifier" ? `...${argument.callee.name}()`
          : argument?.type === "Identifier" ? `...${argument.name}` : prop.type === "SpreadElement" ? "动态展开" : "计算属性";
        return { field, source: spread, line: lineOf(source, offset + prop.start) };
      };

      const fields = new Map(["label", "showColon"].map(field => [field, { uncertain: [] }]));
      function inspectProperties(current, inherited, depth = 0) {
        for (const prop of current.properties) {
          const spread = prop.type === "SpreadElement";
          if (spread && depth < 12) {
            const value = unwrap(prop.argument);
            if (value?.type === "ObjectExpression") {
              inspectProperties(value, inherited, depth + 1);
              continue;
            }
            const shared = code === unit.text ? staticSpread(value) : null;
            if (shared) {
              inspectProperties(shared, inherited || prop, depth + 1);
              continue;
            }
          }
          const computed = prop.computed && prop.key.type !== "StringLiteral";
          const field = !spread && !computed && fields.get(keyName(prop.key));
          if (field) {
            field.property = prop;
            field.inherited = inherited;
            field.uncertain = [];
          } else if (spread || computed) {
            for (const [name, state] of fields) {
              if (computed || !spreadSafe(prop.argument, name)) state.uncertain.push(describeSource(inherited || prop, name));
            }
          }
        }
      }

      inspectProperties(object);
      const label = labelState(fields.get("label"), describeSource);
      if (!label) return;
      const setting = colonState(fields.get("showColon"), describeSource);
      if (setting.disabled && !label.suffix && !label.dynamicSuffix && !label.labelSources.length && !label.unknownLabel) return;
      const { manualReview, reasons, reviewSources } = describeColonIssue(label, setting, canEdit);
      issues.push({ ...issue(filename, lineOf(source, id), "R045", "vendor-base", manualReview ? "review" : "error", reasons.join("；"), manualReview ? "按给出的行号核对展开后的 label 与 showColon，保留业务动态语义" : "在当前平台字段对象显式设置 showColon:false，去掉静态 label 末尾冒号；先 dry-run 再按计划修复并复扫"), manualReview, fixable: !manualReview, ...(reviewSources.length ? { reviewSources } : {}) });
      if (!manualReview) addColonEdits(edits, object, code, offset, setting, label);
    }
    walk(unit.ast, node => {
      let candidates = [];
      if (node.type === "VariableDeclarator" && itemType(node.id.typeAnnotation)) candidates = objects(node.init);
      else if (/Function|Method/.test(node.type) && itemType(node.returnType)) candidates = objects(node);
      else if (["TSAsExpression", "TSSatisfiesExpression"].includes(node.type) && itemType(node.typeAnnotation)) candidates = objects(node.expression);
      else if (node.type === "CallExpression" && (node.typeParameters?.params || []).some(value => itemType(value))) candidates = objects(node);
      candidates.forEach(value => inspect(value));
    });
    if (!vue) continue;
    const sfc = parsed || parseVueSfc(source, { filename, mode: "fast" });
    for (const tagName of ["BaseForm", "base-form", "BaseQuery", "base-query"]) for (const tag of findTags(sfc.template.text, tagName)) {
      const attr = /\s(?:v-bind:|:)items\s*=\s*(["'])([\s\S]*?)\1/.exec(tag.text);
      if (!attr) continue;
      const expression = attr[2];
      const offset = (sfc.template.offset || 0) + tag.index + attr.index + attr[0].length - 1 - expression.length;
      let node;
      try { node = scriptParser().parseExpression(expression.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&"), options(filename, "ts")); }
      catch { continue; } // Vue parser reports invalid expressions separately; never rewrite them.
      if (node.type === "Identifier") objects(node).forEach(value => inspect(value));
      else objects(node).forEach(value => inspect(value, expression, offset, !/&(?:quot|apos|amp);/.test(expression)));
    }
  }
  return { issues, edits };
}

export function fixFormColon(source, options) {
  const { edits } = analyzeFormColon(source, options);
  let content = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) content = content.slice(0, edit.start) + edit.text + content.slice(edit.end);
  return { content, changes: edits.length };
}

export const formColonRule = { id: "R045", checkSource: (source, filename, _offset, context) => analyzeFormColon(source, { filename, parsed: context?.parsed }).issues };
