/** scanner/rules/color.mjs — 颜色 Token 规则：R016 R017 R018 */
import { lineOf, issue } from "./_shared.mjs";
import { legacyColors } from "../theme-colors.mjs";

export function* templateColors(template) {
  // 每个属性只读取一次，避免 :style 同时命中 style。按颜色值在原模板中的位置定位。
  const tags = /<!--[\s\S]*?-->|<[a-zA-Z](?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
  const attributes = /\s([^\s"'<=>/]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/dg;
  for (const tag of template.matchAll(tags)) {
    if (tag[0].startsWith("<!--") || !tag[0].includes("#")) continue;
    for (const attr of tag[0].matchAll(attributes)) {
      if (!/\b(?:color|style)$/.test(attr[1])) continue;
      const valueOffset = tag.index + attr.indices[2][0];
      for (const match of attr[2].matchAll(/(?:url|var)\([^)]*\)|#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
        if (!match[0].startsWith("#")) continue;
        const hex = match[0].toLowerCase();
        yield { hex, index: valueOffset + match.index, attribute: attr[1] };
      }
    }
  }
}

// 仅扫描声明值。CSS 选择器、注释、url 片段及 var 回退值不能作为可替换色值。
export function* styleColors(text) {
  const tokens = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:url|var)\([^)]*\)|[{};:]|#[0-9a-f]{3}(?:[0-9a-f]{3})?\b/gi;
  let value = false;
  for (const match of text.matchAll(tokens)) {
    const token = match[0];
    if (token.length === 1) value = token === ":";
    if (value && token.startsWith("#")) yield { index: match.index, hex: token.toLowerCase() };
  }
}

function findings(text, file, offset, rule, matches, colors) {
  const issues = [];
  const location = { R016: "<style> 块", R017: "template 内", R018: "<script> 块" }[rule];
  for (const { index, hex } of matches) {
    const hit = colors.lookup(hex);
    if (!hit) continue;
    const suggestion = rule === "R018"
      ? `按 ${hit.replacement} 对应的主题色更新图表常量（CHART_COLORS），不要直接向 Canvas 传 CSS 变量。`
      : `将 "${hex}" 替换为 ${hit.replacement}`;
    const result = issue(file, lineOf(text, index, offset), rule, "style", "warning",
      `${location}硬编码颜色 "${hex}"，应使用主题令牌`, hit.review || suggestion);
    if (hit.review) Object.assign(result, { manualReview: true, fixable: false });
    issues.push(result);
  }
  return issues;
}

function* scriptColors(text) {
  for (const line of text.matchAll(/^.+$/gm)) {
    if (/^\s*(\/\/|\*|\/\*)/.test(line[0])) continue;
    for (const match of line[0].matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
      yield { index: line.index + match.index, hex: match[0].toLowerCase() };
    }
  }
}

export const colorRules = [
  {
    id: "R016",
    check() { return []; },
    checkStyle(text, file, offset = 0, { colors = legacyColors } = {}) {
      return findings(text, file, offset, "R016", styleColors(text), colors);
    },
  },
  {
    id: "R017",
    check(text, file, offset = 0, { colors = legacyColors } = {}) {
      return text.includes("#") ? findings(text, file, offset, "R017", templateColors(text), colors) : [];
    },
  },
  {
    id: "R018",
    check() { return []; },
    checkScript(text, file, offset = 0, { colors = legacyColors } = {}) {
      return findings(text, file, offset, "R018", scriptColors(text), colors);
    },
  },
];
