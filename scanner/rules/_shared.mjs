/**
 * scanner/rules/_shared.mjs — 规则引擎公共工具
 * 规则共享的文本解析与定位工具
 */

let cachedLineText = null;
let cachedLineStarts = [0];

/** 计算匹配位置的行号；同一代码块的所有 issue 复用一次换行索引。 */
export function lineOf(text, matchIndex, lineOffset = 0) {
  if (text !== cachedLineText) {
    cachedLineText = text;
    cachedLineStarts = [0];
    for (let index = text.indexOf("\n"); index >= 0; index = text.indexOf("\n", index + 1)) {
      cachedLineStarts.push(index + 1);
    }
  }
  let low = 0;
  let high = cachedLineStarts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (cachedLineStarts[middle] <= matchIndex) low = middle + 1;
    else high = middle;
  }
  return low + lineOffset;
}

/** 构造 issue 对象（自动推断 layer/vendor，规则可通过 meta 覆盖） */
export function issue(
  file,
  line,
  rule,
  category,
  severity,
  description,
  suggestion,
  meta = {},
) {
  const inferred = inferMeta(category);
  return {
    file,
    line,
    rule,
    category,
    severity,
    description,
    suggestion,
    layer: meta.layer ?? inferred.layer,
    vendor: meta.vendor ?? inferred.vendor,
  };
}

/**
 * 根据 category 推断 layer + vendor 默认值
 *   - color/token  → L0 / —
 *   - table/form/dialog/button/tag → L1 / element
 *   - vendor-base / vendor-jh / vendor-c / vendor-custom / vendor-ag → L2 / 对应 vendor
 *   - layout-* → L3 / —
 *   - runtime-* → L4 / —
 */
/**
 * 判定标签文本中布尔属性是否为真（`:attr="true"`、裸 attr、`attr="true"`）。
 * 规则与 fixer 共用同一实现，避免"扫描报问题但 fix 不修"的判定漂移。
 */
export function hasTrueBooleanAttr(tagText, attr) {
  return new RegExp(
    `(?:^|\\s)(?::${attr}\\s*=\\s*["']true["']|${attr}(?:\\s*=\\s*["'](?:true|)["'])?)(?=\\s|/?>)`,
  ).test(tagText);
}

export function inferMeta(category) {
  if (!category) return { layer: "L1", vendor: "element" };
  if (category === "color" || category === "token" || category === "style")
    return { layer: "L0", vendor: null };
  if (
    [
      "table",
      "form",
      "dialog",
      "button",
      "tag",
      "pagination",
      "input",
      "card",
      "tabs",
      "descriptions",
      "tree",
      "drawer",
      "upload",
      "steps",
      "overlay",
      "navigation",
      "feedback",
    ].includes(category)
  )
    return { layer: "L1", vendor: "element" };
  if (category.startsWith("vendor-")) {
    return { layer: "L2", vendor: category.replace("vendor-", "") };
  }
  if (category.startsWith("layout-")) {
    return { layer: "L3", vendor: null };
  }
  if (category.startsWith("runtime-")) {
    return { layer: "L4", vendor: null };
  }
  return { layer: "L1", vendor: "element" };
}

let cachedTagTemplate = null;
let cachedTagsByName = new Map();

/**
 * 查找完整 HTML/Vue 标签（处理多行、引号嵌套）。规则按文件串行执行，
 * 因此只缓存最近一个 template：避免 40+ 规则重复扫描，又不长期持有项目源码。
 */
export function findTags(template, tagName) {
  if (template !== cachedTagTemplate) {
    cachedTagTemplate = template;
    cachedTagsByName = new Map();
  }
  const cached = cachedTagsByName.get(tagName);
  if (cached) return cached;
  const results = [];
  const pattern = new RegExp(`<${tagName}(?=[\\s/>])`, "g");
  let m;
  while ((m = pattern.exec(template)) !== null) {
    const start = m.index;
    let i = start + tagName.length + 1;
    let inSingle = false,
      inDouble = false;
    while (i < template.length) {
      const ch = template[i];
      if (ch === '"' && !inSingle) inDouble = !inDouble;
      else if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (!inSingle && !inDouble) {
        if (template.slice(i, i + 2) === "/>") {
          i += 2;
          break;
        }
        if (ch === ">") {
          i += 1;
          break;
        }
      }
      i++;
    }
    results.push({ text: template.slice(start, i), index: start });
  }
  cachedTagsByName.set(tagName, results);
  return results;
}

export function attributes(text) {
  return new Map([...text.matchAll(/\s+([^\s"'<=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)]
    .map(([, name, doubleQuoted, singleQuoted, unquoted]) => [name, doubleQuoted ?? singleQuoted ?? unquoted]));
}
