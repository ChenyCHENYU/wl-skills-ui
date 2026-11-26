import { issue, lineOf } from "./_shared.mjs";

const normalize = name => name.replace(/[-_]/g, "").toLowerCase();
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

// 只识别明确嵌套的组件组合。属性中的 > 和注释不改变层级，兄弟组件不互相命中。
function splitTabGrids(template) {
  const tokens = /<!--[\s\S]*?-->|<\/?[\w-]+(?:[^<>"']|"[^"]*"|'[^']*')*>/g;
  const stack = [];
  const splits = new Map();
  for (const match of template.matchAll(tokens)) {
    const text = match[0];
    if (text.startsWith("<!--")) continue;
    const name = normalize(text.match(/^<\/?([\w-]+)/)[1]);
    if (text.startsWith("</")) {
      const index = stack.findLastIndex(node => node.name === name);
      if (index >= 0) stack.length = index;
      continue;
    }
    const node = { name, index: match.index };
    if (name === "jhdragrow") splits.set(node, new Map());
    const isAg = ["aggridvue", "aggridvue3"].includes(name) || name === "basetable" && /\s(?:render-type|renderType)\s*=\s*["']agGrid["']/.test(text);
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
    if (!text.endsWith("/>") && !VOID_TAGS.has(name)) stack.push(node);
  }
  return [...splits].filter(([, groups]) => [...groups.values()].some(tabs => tabs.size > 1)).map(([split]) => split);
}

export const scrollLifecycleRule = {
  id: "R046",
  check(template, file, lineOffset) {
    return splitTabGrids(template).map(split => ({ ...issue(
      file, lineOf(template, split.index, lineOffset), "R046", "runtime-layout", "review",
      "分屏中多个页签含 AG Grid，需验证隐藏空表与菜单返回后的高度稳定性；静态结构不证明已发生高度污染",
      "按 standards/ui/08-scroll-height-lifecycle.md 核对实际 UI 版本和 AG runtime，执行有数据页签+隐藏空表、详情开关、菜单往返、拖动和缩放回归；记录 clientHeight/scrollHeight 与私有 min-height。禁止用全局裁切、固定高度上限或关闭缓存掩盖；本项不自动改业务布局。",
      { layer: "L4", vendor: "ag-grid" },
    ), manualReview: true, fixable: false }));
  },
};
