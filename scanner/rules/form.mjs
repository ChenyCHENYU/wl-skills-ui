/** scanner/rules/form.mjs — 表单控件规则：R006 R007 R008 R042 R044 */
import { lineOf, issue, findTags } from "./_shared.mjs";
import { literalStyleRules, selectorParts } from "./_style-blocks.mjs";

const PICKER_PANEL = /\.(?:el-date-picker|el-date-range-picker|el-month-range-picker)(?![-\w])/;
const POPPER = /\.el-picker__popper(?![-\w])/;
const EDITOR = /\.el-date-editor(?![-\w])/;
const CSS_FUNCTION = /:([\w-]+)\(([^()]*)\)/g;

function targetsPicker(branch, inheritsPicker = false) {
  const target = selectorParts(branch, /[\s>+~]/).at(-1);
  if (!target) return false;
  const direct = target.replace(/\[[^\]]*\]/g, "").replace(CSS_FUNCTION, "");
  if (EDITOR.test(direct)) return false;
  return PICKER_PANEL.test(direct) || inheritsPicker && direct.startsWith("&") ||
    [...target.matchAll(CSS_FUNCTION)].some(([, name, alternatives]) =>
      ["is", "where", "global", "deep"].includes(name) &&
      selectorParts(alternatives).some((alternative) => targetsPicker(alternative)),
    );
}

function barePopper(branch) {
  const direct = branch.replace(/\[[^\]]*\]/g, "");
  return POPPER.test(direct.replace(CSS_FUNCTION, "")) ||
    [...direct.matchAll(CSS_FUNCTION)].some(([, name, alternatives]) =>
      ["is", "where", "global", "deep"].includes(name) &&
      selectorParts(alternatives).every((alternative) => POPPER.test(alternative)),
    );
}

// A lower bound can prove a full panel. A fixed upper bound cannot.
// Keep the analysis local to the declaration. Never resolve user variables or run Sass.
const FULL_WIDTH = /^100(?:\.0+)?(?:%|[dsl]?vw)$/;
const FULL_HEIGHT = /^100(?:\.0+)?(?:%|[dsl]?vh)$/;
const DIMENSION = /^(?:\d+\.?\d*|\.\d+)(?:px|r?em|%|[dsl]?v[hw])$/;
const CAP = /^(?:\d+\.?\d*|\.\d+)(?:px|r?em)$/;

function boundedMinimum(values, risks) {
  if (values.some(value => CAP.test(value))) return null;
  if (risks.every(risk => risk === "error")) return "error";
  return risks.some(Boolean) ? "review" : null;
}

function dimensionRisk(value, full, depth = 0) {
  if (full.test(value)) return "error";
  if (DIMENSION.test(value) && parseFloat(value) > 0) return "review";
  const call = /^(calc|min|max|clamp|var)\((.*)\)$/s.exec(value);
  if (!call) return null;
  if (depth >= 12) return "review";
  const [, name, body] = call;
  // A CSS variable may override even a full-viewport fallback.
  if (name === "var") return "review";
  if (name === "calc") {
    const identity = body.trim().replace(/\s+[-+]\s+0(?:\.0+)?(?:px|r?em|%|[dsl]?v[hw])$/, "");
    return dimensionRisk(identity, full, depth + 1) || "review";
  }
  const parts = selectorParts(body);
  if (!parts.length) return null;
  const risks = parts.map(part => dimensionRisk(part, full, depth + 1));
  if (name === "min") return boundedMinimum(parts, risks);
  if (name === "clamp") {
    if (parts.length !== 3) return null;
    // clamp(lo, x, hi) = max(lo, min(x, hi)); the minimum can win even over hi.
    if (risks[0] === "error") return "error";
    if (CAP.test(parts[0]) && CAP.test(parts[2])) return null;
    return boundedMinimum(parts.slice(1), risks.slice(1)) || "review";
  }
  if (risks.includes("error")) return "error";
  return risks.some(Boolean) ? "review" : null;
}

function pickerGeometry({ property, value }) {
  if (property === "position" && value === "fixed") return "error";
  if (property === "inset" && /^0(?:px|r?em|%|[dsl]?v[hw])?$/.test(value)) return "error";
  const size = /^(min-)?(width|inline-size|height|block-size)$/.exec(property);
  if (!size) return null;
  const risk = dimensionRisk(value, ["width", "inline-size"].includes(size[2]) ? FULL_WIDTH : FULL_HEIGHT);
  return size[1] && risk ? "review" : risk;
}

export const formRules = [
  // R006: 表单输入与 picker 缺少 size="small"
  {
    id: "R006",
    category: "form",
    severity: "warning",
    name: '表单控件缺少 size="small"',
    check(template, file, lineOffset) {
      const issues = [];
      for (const tagName of [
        "el-input",
        "el-select",
        "el-date-picker",
        "el-time-picker",
      ]) {
        for (const tag of findTags(template, tagName)) {
          if (!/:?size\s*=/.test(tag.text))
            issues.push(
              issue(
                file,
                lineOf(template, tag.index, lineOffset),
                "R006",
                "form",
                "warning",
                `<${tagName}> 缺少 size="small"`,
                '添加 size="small"',
              ),
            );
        }
      }
      return issues;
    },
  },

  // R007: el-date/time-picker 缺少 width:100%
  {
    id: "R007",
    category: "form",
    severity: "warning",
    name: 'el-date/time-picker 缺少 style="width:100%"',
    check(template, file, lineOffset) {
      const issues = [];
      for (const tagName of ["el-date-picker", "el-time-picker"]) {
        for (const tag of findTags(template, tagName)) {
          const hasDynamicStyle = /(?:^|\s):style\s*=/.test(tag.text);
          const staticStyle = tag.text.match(/(?:^|\s)style\s*=\s*["']([^"']*)["']/)?.[1];
          if (hasDynamicStyle || /(?:width|inline-size)\s*:\s*100%/.test(staticStyle || "")) {
            continue;
          }
          issues.push(
            issue(
              file,
              lineOf(template, tag.index, lineOffset),
              "R007",
              "form",
              "warning",
              `${tagName} 缺少 width:100% 宽度样式`,
              '添加 style="width:100%"',
            ),
          );
        }
      }
      return issues;
    },
  },

  // R042: 布局几何命中的是弹层面板，不应从表单输入宽度直接继承。
  {
    id: "R042",
    category: "form",
    severity: "error",
    name: "裸 .el-date-picker 几何样式污染 Teleport 弹层",
    checkStyle(style, file, lineOffset, context) {
      const issues = [];
      if (!PICKER_PANEL.test(style)) return issues;
      for (const { selectors, declarations } of literalStyleRules(style)) {
        const groups = selectors.map((selector) => selectorParts(selector));
        const ownBranches = groups.at(-1);
        const ancestors = groups.slice(0, -1);
        const parentTargetsPicker = ancestors.at(-1)?.every((branch) => targetsPicker(branch)) || false;
        const pickerBranches = ownBranches.filter((branch) => targetsPicker(branch, parentTargetsPicker));
        if (!pickerBranches.length) continue;
        if (context?.scoped && !selectors.some((selector) => /:(?:global|deep)\(/.test(selector))) continue;
        const declarationsByRisk = declarations.map((entry) => ({ ...entry, risk: pickerGeometry(entry) }));
        const geometry = declarationsByRisk.find((entry) => entry.risk === "error") ||
          declarationsByRisk.find((entry) => entry.risk === "review");
        if (!geometry) continue;
        const scoped = ancestors.some((branches) => branches.every(barePopper)) || pickerBranches.every(barePopper);
        if (scoped && geometry.risk === "review") continue;
        const severity = scoped ? "review" : geometry.risk;
        issues.push({
          ...issue(
            file, lineOf(style, geometry.index, lineOffset), "R042", "form", severity,
            `日期弹层面板的 ${geometry.property}: ${geometry.value} 可能撑大单日历或范围面板`,
            "输入尺寸应写在 .el-date-editor 或组件根；弹层确需定制时，限定当前 popper 并在门户验收单/双日历、窄屏和选择回填",
          ),
          manualReview: severity === "review",
          fixable: false,
        });
      }
      return issues;
    },
  },

  // R008: 静态标签宽度小于基础阈值；长标签仍需按实际文本测量。
  {
    id: "R008",
    category: "form",
    severity: "info",
    name: "表单静态标签宽度偏小（< 150px）",
    check(template, file, lineOffset, context) {
      const issues = [];
      const tags = context?.profile && !context.profile.adapters.includes("base") ? ["el-form"] : ["el-form", "BaseForm", "base-form", "BaseQuery", "base-query"];
      for (const tagName of tags) {
        for (const tag of findTags(template, tagName)) {
          const match = tag.text.match(/(?:^|\s)(?:label-width|labelWidth)\s*=\s*["'](\d+)px["']/);
          if (!match || Number(match[1]) >= 150) continue;
          issues.push(
            issue(
              file,
              lineOf(template, tag.index, lineOffset),
              "R008",
              "form",
              "info",
              `${tagName} 标签宽度 ${match[1]}px 偏小，长标签可能被截断`,
              "量取最长实际标签并核对控件宽度；必要时增加标签宽度、减少列数（需人工确认）",
            ),
          );
        }
      }
      return issues;
    },
  },

  // R044: 多列表单的超宽静态标签或动态字面量兜底值会把首列输入推向右侧。
  // 只做 review：标签文本、列宽和响应式断点都可能使宽标签成为必要配置。
  {
    id: "R044",
    category: "form",
    severity: "review",
    name: "多列表单标签宽度过大（≥ 240px）",
    check(template, file, lineOffset, context) {
      const issues = [];
      const tags = context?.profile && !context.profile.adapters.includes("base") ? ["el-form"] : ["el-form", "BaseForm", "base-form"];
      for (const tagName of tags) {
        for (const tag of findTags(template, tagName)) {
          const widthAttribute = tag.text.match(
            /(?:^|\s)(:)?(?:label-width|labelWidth)\s*=\s*(["'])([\s\S]*?)\2/,
          );
          if (!widthAttribute) continue;
          const widths = widthAttribute[1]
            ? [...widthAttribute[3].matchAll(/(["'`])(\d+)px\1/g)].map((match) => Number(match[2]))
            : [Number(/^(\d+)px$/.exec(widthAttribute[3].trim())?.[1])];
          const wideWidth = widths.find((width) => width >= 240);
          if (!wideWidth) continue;
          const columns = tag.text.match(/(?:^|\s)(?::columns|columns)\s*=\s*["']([^"']+)["']/);
          if (!columns || columns[1].trim() === "1") continue;
          issues.push(
            issue(
              file,
              lineOf(template, tag.index, lineOffset),
              "R044",
              "form",
              "review",
              `${tagName} 在多列布局中使用 ${wideWidth}px 标签宽度，可能造成首列大留白`,
              "核对最长实际标签与输入区≥160px；仅在本表单缩窄标签并设置对称边距，宽/窄屏实测后再应用，不自动改写",
            ),
          );
        }
      }
      return issues;
    },
  },
];
