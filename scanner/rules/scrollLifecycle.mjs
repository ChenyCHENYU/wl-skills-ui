import { existsSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { issue, lineOf } from "./_shared.mjs";
import { literalStyleRules, selectorParts } from "./_style-blocks.mjs";
import { directPageStyles } from "../style-dependencies.mjs";

const normalize = name => name.replace(/[-_]/g, "").toLowerCase();
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const VIEW_BOUNDARIES = new Set(["eltabpane", "eldialog", "eldrawer", "teleport"]);
const HEIGHT = /^(?:height|block-size)$/;
const BOUNDED_LENGTH = /^(?:[1-9]\d*(?:\.\d+)?(?:px|r?em|[dsl]?v[hw])|calc\([^)]*\b\d+(?:\.\d+)?[dsl]?v[hw]\b[^)]*\))$/;

function attributes(text) {
  return new Map([...text.matchAll(/\s+([^\s"'<=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)]
    .map(([, name, doubleQuoted, singleQuoted, unquoted]) => [name, doubleQuoted ?? singleQuoted ?? unquoted]));
}

function percentHeight(text) {
  const attrs = attributes(text);
  const binding = attrs.get(":height") ?? attrs.get("v-bind:height");
  if (binding !== undefined) return /^\s*(["'])\d+%\1\s*$/.test(binding);
  return /^\d+%$/.test(attrs.get("height"));
}

function inlineHeight(text) {
  const style = attributes(text).get("style");
  const height = style?.split(";").map((declaration) => declaration.split(":").map((part) => part.trim()))
    .findLast(([property]) => HEIGHT.test(property))?.[1];
  return BOUNDED_LENGTH.test(height?.replace(/\s*!important$/, ""));
}

function pageStyles(file, context) {
  const blocks = context?.parsed?.styles || [];
  if (!context?.projectRoot) return blocks.map(({ text }) => text);
  const project = realpathSync(context.projectRoot);
  const directStyles = directPageStyles(context.parsed, resolve(project, file), project);
  return [...blocks.map(({ text }) => text), ...directStyles.filter(existsSync).map((path) => readFileSync(path, "utf8"))];
}

function boundedClasses(file, context) {
  const heights = new Map();
  for (const source of pageStyles(file, context)) {
    for (const rule of literalStyleRules(source)) {
      if (rule.selectors.length !== 1) continue;
      for (const branch of selectorParts(rule.selectors[0])) {
        if (!/^\.[\w-]+$/.test(branch)) continue;
        for (const { property, value } of rule.declarations) {
          if (!HEIGHT.test(property)) continue;
          const name = branch.slice(1);
          const bounded = !rule.conditional && BOUNDED_LENGTH.test(value);
          heights.set(name, bounded && heights.get(name) !== false);
        }
      }
    }
  }
  return new Set([...heights].filter(([, bounded]) => bounded).map(([name]) => name));
}

// 只识别明确嵌套的组件组合。属性中的 > 和注释不改变层级，兄弟组件不互相命中。
function layoutCandidates(template, agEnabled) {
  const tokens = /<!--[\s\S]*?-->|<\/?[\w-]+(?:[^<>"']|"[^"]*"|'[^']*')*>/g;
  const stack = [];
  const splits = new Map();
  const nativeTables = new Map();
  for (const match of template.matchAll(tokens)) {
    const text = match[0];
    if (text.startsWith("<!--")) continue;
    const name = normalize(text.match(/^<\/?([\w-]+)/)[1]);
    if (text.startsWith("</")) {
      const index = stack.findLastIndex(node => node.name === name);
      if (index >= 0) stack.length = index;
      continue;
    }
    const node = { name, index: match.index, text };
    if (agEnabled && name === "jhdragrow") splits.set(node, new Map());
    const isAg = agEnabled && (["aggridvue", "aggridvue3"].includes(name) || name === "basetable" && /\s(?:render-type|renderType)\s*=\s*["']agGrid["']/.test(text));
    if (isAg) {
      const split = stack.findLast(parent => parent.name === "jhdragrow");
      const tabs = stack.findLast(parent => parent.name === "eltabs");
      const tab = stack.findLast(parent => parent.name === "eltabpane");
      if (split && tabs && tab && split.index < tabs.index && tabs.index < tab.index) {
        const groups = splits.get(split);
        if (!groups.has(tabs)) groups.set(tabs, new Set());
        groups.get(tabs).add(tab);
      }
    }
    if (name === "eltable" && percentHeight(text)) {
      const root = stack.findLast((parent) => VIEW_BOUNDARIES.has(parent.name)) ||
        stack.find((parent) => parent.name !== "template");
      if (root && !stack.some((parent) => inlineHeight(parent.text))) {
        if (!nativeTables.has(root)) nativeTables.set(root, []);
        nativeTables.get(root).push([...stack]);
      }
    }
    if (!text.endsWith("/>") && !VOID_TAGS.has(name)) stack.push(node);
  }
  return {
    splitTabGrids: [...splits].filter(([, groups]) => [...groups.values()].some(tabs => tabs.size > 1)).map(([split]) => split),
    nativeTables,
  };
}

export const scrollLifecycleRule = {
  id: "R046",
  check(template, file, lineOffset, context) {
    const agEnabled = !context?.profile || context.profile.adapters.includes("ag-grid");
    const { splitTabGrids, nativeTables } = layoutCandidates(template, agEnabled);
    const issues = splitTabGrids.map(split => ({ ...issue(
      file, lineOf(template, split.index, lineOffset), "R046", "runtime-layout", "review",
      "分屏中多个页签含 AG Grid，需验证隐藏空表与菜单返回后的高度稳定性；静态结构不证明已发生高度污染",
      "按 standards/ui/08-scroll-height-lifecycle.md 打开有数据详情并保留隐藏空表，切菜单往返 3 次，拖动分屏后缩放。记录分屏 clientHeight、scrollHeight、隐藏空表标记和草稿是否稳定。当前为浏览器待验证。",
      { layer: "L4", vendor: "ag-grid" },
    ), manualReview: true, fixable: false }));
    const nativeCandidates = [...nativeTables].filter(([, ancestors]) => ancestors.length > 1);
    if (!nativeCandidates.length) return issues;
    const bounded = boundedClasses(file, context);
    for (const [root, tableAncestors] of nativeCandidates) {
      const unbounded = tableAncestors.filter((ancestors) => !ancestors.some(({ text }) =>
        attributes(text).get("class")?.split(/\s+/).some((name) => bounded.has(name)),
      ));
      if (unbounded.length < 2) continue;
      issues.push({ ...issue(
        file, lineOf(template, root.index, lineOffset), "R046", "runtime-layout", "review",
        "同一布局内多个 Element Plus 表格使用百分比高度，局部源码未确认有确定高度的祖先；需检查首开尺寸测量是否循环",
        "按 standards/ui/08-scroll-height-lifecycle.md 冷开页面、等待数据、缩小窗口。分别测量外壳和表格的 clientHeight、scrollHeight，并确认 ResizeObserver 通知停止。本项需浏览器验证。",
        { layer: "L4", vendor: "element" },
      ), manualReview: true, fixable: false });
    }
    return issues;
  },
};
