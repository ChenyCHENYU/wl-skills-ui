import { createRequire } from "node:module";
import { lineOf, issue } from "./_shared.mjs";
import { templateColors } from "./color.mjs";

function reviewColor(file, line, value) {
  return issue(file, line, "R047", "style", "review",
    `固定色值 ${value} 需要核对亮暗主题`,
    "对照应用主题和当前组件公开 Token。按用途选择颜色，保留经过确认的品牌色与示例色。");
}

export const robotAdminRules = [
  {
    id: "R047",
    check(template, file, offset) {
      const issues = [];
      if (!template.includes("#")) return issues;
      for (const { hex, index, attribute } of templateColors(template)) {
        if (!/^(?:(?:v-bind)?:)?(?:color|style)$/.test(attribute)) continue;
        if (/url\(\s*['"]?$/i.test(template.slice(Math.max(0, index - 32), index))) continue;
        issues.push(reviewColor(file, lineOf(template, index, offset), hex));
      }
      return issues;
    },
    checkStyle(source, file, offset) {
      const issues = [];
      // 只核对可确定的展示属性。排除注释、选择器、URL 和主题变量定义。
      const clean = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|url\([^)]*\)/gi, s => s.replace(/[^\n]/g, " "));
      const property = /(?:^|[;{])\s*(?:color|background(?:-color)?|border(?:-(?:left|right|top|bottom))?(?:-color)?|box-shadow|fill|stroke)\s*:\s*([^;{}]+)/gdi;
      for (const declaration of clean.matchAll(property)) {
        if (/\b(?:var|[\w-]*gradient)\s*\(/i.test(declaration[1])) continue;
        for (const match of declaration[1].matchAll(/#(?:[\da-f]{6}|[\da-f]{3})\b/gi)) {
          issues.push(reviewColor(file, lineOf(source, declaration.indices[1][0] + match.index, offset), match[0]));
        }
      }
      return issues;
    },
  },
  componentRule("R048", "button", ["NButton"], checkButton),
  componentRule("R049", "form", ["C_Form", "C_FormSearch"], ({ tag, props }, report) => {
    if (props.has("modelValue") || (tag === "C_FormSearch" && props.has("formParams"))) return;
    const wrong = props.get("model") || props.get("value");
    if (wrong) report(wrong, tag + " 未通过 modelValue 接收表单模型",
      "核对组件 API，使用 v-model 或 :model-value 配合 @update:model-value，保留已有字段配置和提交逻辑。");
  }),
  componentRule("R050", "table", ["MachTable", "C_Table"], ({ tag, props }, report) => {
    const pairs = [["rowData", "data"], ["columnDefs", "columns"]];
    for (const keys of pairs) {
      const [expected, other] = tag === "MachTable" ? keys : keys.reverse();
      if (props.has(other) && !props.has(expected)) report(props.get(other), tag + " 使用了另一类表格的 " + other,
        "保留 " + tag + "，按已安装版本核对 " + expected + " 与数据结构。使用预设或远程取数时核对实际配置来源。");
    }
  }),
  componentRule("R051", "dialog", ["NModal", "NDrawer"], ({ tag, props }, report) => {
    const wrong = props.get("modelValue") || props.get("visible");
    if (wrong && !props.has("show")) report(wrong, tag + " 未通过 show 绑定显隐",
      "使用 v-model:show 或 :show 配合 @update:show。验证打开、取消、保存和再次打开的状态。");
  }),
  componentRule("R052", "layout", ["NGi", "NGridItem"], checkSpan),
];

function checkButton({ node, props }, report) {
  const children = node.children.filter(n => n.type !== 3 && (n.type !== 2 || n.content.trim()));
  const icon = props.has("renderIcon") || props.has("icon");
  const text = children.length === 1 && children[0].type === 2 ? children[0].content.trim() : "";
  if (!icon && /^(新增|新建|查询|重置|保存|编辑|删除|导入|导出|确认|取消|关闭)$/.test(text)) {
    report(node, "“" + text + "”操作按钮未见语义图标",
      "优先复用 C_ActionBar 预设，或给 NButton 添加 #icon 插槽或 renderIcon，保留操作文字。");
  }
  if (props.has("ariaLabel") || props.has("ariaLabelledby")) return;
  const onlyIcon = children.length === 1 && (["C_Icon", "NIcon", "n-icon"].includes(children[0].tag) ||
    children[0].props?.some(p => p.name === "slot" && p.arg?.isStatic && p.arg.content === "icon"));
  if (onlyIcon || (!children.length && icon)) report(node, "仅图标的 NButton 未见可访问名称",
    "用 aria-label 说明操作，或用 aria-labelledby 关联已有文字。验证键盘聚焦和读屏名称。");
}

function checkSpan({ props, parent }, report) {
  if (parent?.tag !== "NGrid" || props.has("suffix")) return;
  const value = prop => prop?.type === 6 ? prop.value?.content : prop?.exp?.content;
  const cols = value(parent.props.get("cols"));
  const span = value(props.get("span"));
  if (cols && !/^\d+$/.test(cols)) return;
  if (/^\d+$/.test(span) && Number(span) > Number(cols || 24)) {
    report(props.get("span"), "单个栅格项跨度 " + span + " 超过父级 " + (cols || 24) + " 列",
      "核对相同宽度下的 cols 和 span，避免隐式新增网格列。");
  } else if (/[\w-]+:\d+/.test(span) && props.get("span").type === 6 && !parent.props.has("itemResponsive")
    && ["xGap", "yGap"].every(key => !parent.props.has(key) || /^\d+$/.test(value(parent.props.get(key))))) {
    report(props.get("span"), "子项使用断点跨度，父级 NGrid 未见响应式配置",
      "核对父级 item-responsive 或响应式列配置，并切换容器宽度验证断点。");
  }
}

// 每份 SFC 仅索引一次真实组件节点。动态属性名、对象透传和项目同名组件留给人工核对。
const indexByTemplate = new WeakMap();
const require = createRequire(import.meta.url);
const camel = name => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
const componentName = tag => camel(tag[0].toUpperCase() + tag.slice(1));
function publicComponent(source, binding) {
  const name = binding.imported?.name ?? binding.imported?.value;
  if (source === "@agile-team/mach-table-vue/async" && name === "AsyncMachTable") return "MachTable";
  if (source === "@agile-team/mach-table-vue" && name === "MachTable") return name;
  if (name?.startsWith("N") && source === "naive-ui") return name;
  const library = "@robot-admin/naive-ui-components";
  if (name?.startsWith("C_") && (source === library || source === library + "/" + name)) return name;
  return null;
}
function localComponents(parsed) {
  const local = new Map();
  for (const script of parsed.scripts) {
    if (script.src) return null;
    if (!/\b(?:C_Form(?:Search)?|C_Table|(?:Async)?MachTable|N(?:Button|Grid|GridItem|Gi|Modal|Drawer))\b/.test(script.text)) continue;
    let program;
    try {
      ({ program } = require("@babel/parser").parse(script.text, {
        sourceType: "module", plugins: ["typescript", "decorators-legacy", ...(/sx$/.test(script.lang) ? ["jsx"] : [])],
      }));
    } catch (error) {
      if (error.code !== "BABEL_PARSER_SYNTAX_ERROR") throw error;
      return null;
    }
    for (const entry of program.body) {
      if (entry.type === "ImportDeclaration" && entry.importKind !== "type") {
        for (const binding of entry.specifiers) {
          if (binding.importKind !== "type") local.set(binding.local.name, publicComponent(entry.source.value, binding));
        }
      }
      if (entry.type === "VariableDeclaration") for (const decl of entry.declarations) local.set(decl.id.name, null);
      if (entry.type === "FunctionDeclaration") local.set(entry.id?.name, null);
    }
  }
  return local;
}

function staticProps(node) {
  const props = new Map();
  for (const p of node.props) {
    if (p.type === 6) props.set(camel(p.name), p);
    else if (p.name === "bind" || p.name === "model") {
      if (p.name === "model" && !p.arg) props.set("modelValue", p);
      else if (p.arg?.isStatic) props.set(camel(p.arg.content), p);
      else return null;
    }
  }
  return props;
}

function componentIndex(parsed) {
  const ast = parsed?.template.ast;
  if (!ast) return null;
  if (indexByTemplate.has(ast)) return indexByTemplate.get(ast);
  const index = new Map(), local = localComponents(parsed);
  if (!local) {
    indexByTemplate.set(ast, null);
    return null;
  }
  function visit(node, parent) {
    if (node.type !== 1) return;
    let item;
    if (node.tagType === 1) {
      const registered = componentName(node.tag);
      const tag = local.has(registered) ? local.get(registered) : registered;
      const props = tag && staticProps(node);
      if (props) {
        item = { node, tag, props, parent };
        if (!index.has(tag)) index.set(tag, []);
        index.get(tag).push(item);
      }
    }
    for (const child of node.children) visit(child, item);
  }
  for (const child of ast.children) visit(child);
  indexByTemplate.set(ast, index);
  return index;
}

function componentRule(id, category, tags, check) {
  return {
    id,
    requiresTemplateAst: true,
    canCheckTemplate: parsed => componentIndex(parsed) !== null,
    check(_text, file, _offset, { parsed } = {}) {
      const issues = [];
      const report = (node, description, suggestion) =>
        issues.push(issue(file, node.loc.start.line, id, category, "review", description, suggestion));
      const index = componentIndex(parsed);
      for (const tag of tags) for (const item of index?.get(tag) || []) check(item, report);
      return issues;
    },
  };
}
