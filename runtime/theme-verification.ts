import { baselineTokens, type resolveEnterpriseBrand } from "./enterprise-brand.ts";

type Brand = ReturnType<typeof resolveEnterpriseBrand>;
type Finding = { name: string; expected: string; actual: string };
type Snapshot = { controls: number; differences: Finding[] };

function normalizeColor(value: string) {
  const rgb = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*1(?:\.0+)?)?\s*\)$/i.exec(value);
  if (!rgb) return value.toLowerCase();
  return "#" + rgb.slice(1).map(part => Number(part).toString(16).padStart(2, "0")).join("");
}

// 在页面稳定后，抽取指定区域第一个可见、静止、常规状态的控件。
// 不跨越嵌套主题，也不以禁用、悬停按钮或分组表头推断普通控件。
function sample(root: Element, selector: string, skip?: (el: Element) => boolean) {
  const owner = root.closest("[data-wl-theme-scope]");
  const candidates = root.matches(selector) ? [root] : Array.from(root.querySelectorAll(selector));
  return candidates.find(el => el.closest("[data-wl-theme-scope]") === owner &&
    !el.closest("[data-wl-ui-skin='off'],.wl-ui-skin-exempt,.lp-root,.session-login") &&
    !skip?.(el) && el.getClientRects().length &&
    (!el.checkVisibility || el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) &&
    !el.getAnimations?.().some(animation => animation.playState === "running"));
}

const primaryButton = ".el-button.el-button--primary:not(:disabled,.is-disabled,.is-loading,.is-plain,.is-link,.is-text,:hover,:focus,:active)";
const header = ".el-table .el-table__header-wrapper th:not(.el-table--small *, .el-table--large *,[rowspan]:not([rowspan='1']),[colspan]:not([colspan='1']))";

function comparePixels(snapshot: Snapshot, name: string, expected: string, actual: string) {
  if (!actual.endsWith("px") || Math.abs(parseFloat(actual) - parseFloat(expected)) > 0.5) {
    snapshot.differences.push({ name, expected, actual });
  }
}

// 表单外壳可能使用 content-box。offsetHeight 包含边框与内边距，且不受动画缩放影响。
function controlHeight(control: Element) {
  return String((control as HTMLElement).offsetHeight) + "px";
}

function inspectControls(root: Element, token: (name: string) => string, snapshot: Snapshot) {
  const view = root.ownerDocument.defaultView;
  if (!view) return;
  const button = sample(root, primaryButton);
  if (button) {
    const style = view.getComputedStyle(button);
    const actual = normalizeColor(style.backgroundColor);
    const color = token("color-primary");
    snapshot.controls++;
    if (actual !== color) snapshot.differences.push({ name: "主按钮背景色", expected: color, actual });
    if (!button.matches(".is-round,.is-circle") && !button.closest(".el-button-group")) {
      comparePixels(snapshot, "主按钮圆角", token("radius-control"), style.borderTopLeftRadius);
    }
  }
  const input = sample(root, ".el-form .el-input:not(.el-input--small,.el-input--large,.el-input-group,.el-date-editor) > .el-input__wrapper",
    el => Boolean(el.closest(".el-input-number,.el-select,.el-cascader,.el-pagination,.el-form-item--small,.el-form-item--large")));
  if (input) {
    snapshot.controls++;
    comparePixels(snapshot, "单行表单高度", token("form-height"), controlHeight(input));
  }
  const cell = sample(root, header, el => Boolean(el.closest("thead")?.querySelector("tr + tr")));
  if (cell) {
    snapshot.controls++;
    comparePixels(snapshot, "默认表头高度", token("table-header-height"), controlHeight(cell));
  }
}

export function verifyTheme(brand: Brand, target: HTMLElement, element?: Element) {
  if (!target.isConnected || (element && (!target.contains(element) ||
      element.closest("[data-wl-theme-scope]") !== target.closest("[data-wl-theme-scope]")))) {
    throw new Error("请在当前主题的已挂载容器内选择要检查的元素。");
  }
  const doc = target.ownerDocument;
  const node = element ?? (doc.documentElement === target ? doc.body ?? target : target);
  const style = doc.defaultView?.getComputedStyle(node);
  const value = (name: string) => style?.getPropertyValue(name).trim() ?? "";
  const base = baselineTokens(brand.base);
  const token = (key: string) => brand.variables["--wl-" + key] ?? base[key];
  const expected = token("color-primary");
  const applied = value("--wl-theme-id");
  const wl = normalizeColor(value("--wl-color-primary"));
  const el = normalizeColor(value("--el-color-primary"));
  const snapshot: Snapshot = { controls: 0, differences: [] };
  function compare(name: string, expected: string, actual = value(name)) {
    if (expected !== actual) snapshot.differences.push({ name, expected, actual });
  }
  compare("--wl-theme-id", brand.id, applied);
  compare("--wl-color-primary", expected, wl);
  compare("--el-color-primary", expected, el);
  for (const key of ["table-header-height", "table-row-height", "form-height", "radius-control", "font-size-body"]) {
    compare("--wl-" + key, token(key));
  }
  // 保持无参验证的常数成本，显式传入子应用或某一控件才读取实际渲染结果。
  if (element) inspectControls(element, token, snapshot);
  return { theme: brand.id, applied, ok: snapshot.differences.length === 0, expected, wl, el, ...snapshot };
}
