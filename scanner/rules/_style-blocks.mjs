// Read only literal CSS/SCSS declarations, without evaluating Sass or resolving imports.
export function literalStyleRules(source) {
  const masked = source.replace(
    /\/\*[\s\S]*?\*\/|(?<![:\w])\/\/[^\r\n]*|url\([^)]*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#\{[^}]*\}/gi,
    (token) => token.replace(/[^\r\n]/g, " "),
  );
  const stack = [{ start: 0, selectors: [], declarations: [], conditional: false }];
  const rules = [];
  let depth = 0;
  for (const token of masked.matchAll(/[()\[\]{};]/g)) {
    const symbol = token[0];
    if (symbol === "(" || symbol === "[") {
      depth++;
      continue;
    }
    if (symbol === ")" || symbol === "]") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth) continue;

    const current = stack.at(-1);
    const segment = masked.slice(current.start, token.index);
    const start = current.start + segment.search(/\S|$/);
    const value = segment.trim();
    current.start = token.index + 1;
    if (symbol === "{") {
      const atRule = value.startsWith("@");
      const container = /^@(?:media|supports|layer|container)\b/.test(value);
      stack.push({
        start: current.start,
        index: start,
        selectors: atRule ? current.selectors : [...current.selectors, value],
        conditional: current.conditional || atRule,
        unknown: current.unknown || (atRule && !container),
        declarations: [],
      });
      continue;
    }

    const declaration = /^([\w-]+)\s*:\s*(.+)$/s.exec(value);
    if (current.selectors.length && declaration) {
      const [, property, rawValue] = declaration;
      current.declarations.push({
        property: property.toLowerCase(),
        value: rawValue.replace(/\s*!important\s*$/i, "").trim().toLowerCase(),
        index: start,
      });
    }
    if (symbol === "}" && stack.length > 1) {
      stack.pop();
      stack.at(-1).start = token.index + 1;
      if (!current.unknown && current.declarations.length) rules.push(current);
    }
  }
  return rules;
}

// Split selector lists and compounds only outside comparison attributes and functional selectors.
export function selectorParts(selector, separators = /,/) {
  let depth = 0;
  let start = 0;
  const parts = [];
  for (let index = 0; index < selector.length; index++) {
    const character = selector[index];
    if (character === "\\") {
      index++;
      continue;
    }
    if (character === "(" || character === "[") depth++;
    if (character === ")" || character === "]") depth--;
    if (depth === 0 && separators.test(character)) {
      const part = selector.slice(start, index).trim();
      if (part) parts.push(part);
      start = index + 1;
    }
  }
  const part = selector.slice(start).trim();
  if (part) parts.push(part);
  return parts;
}
