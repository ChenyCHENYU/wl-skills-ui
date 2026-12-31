import { createProjectTheme, type ProjectThemeOptions } from "./project-theme.ts";
export type { ProjectThemeOptions } from "./project-theme.ts";
import { createPlatformTheme, type PlatformThemeOptions } from "./platform-theme.ts";
export { getPlatformTheme, type PlatformTheme, type PlatformThemeOptions } from "./platform-theme.ts";
export { resolveEnterpriseBrand } from "./enterprise-brand.ts";
import { css, defaultTheme, themes } from "./generated/theme-css.ts";
import { claimTheme, themeDelivery } from "./theme-owner.ts";

export type DesignTheme = (typeof themes)[number];
export interface DesignSystemOptions {
  theme?: DesignTheme;
  /** 独立文档，例如 iframe。默认使用容器所属文档或当前页面。 */
  document?: Document;
  /** 同页并排使用不同品牌时，传入各自的挂载容器。弹层也要挂在容器内部。 */
  scope?: HTMLElement;
  /** 严格 CSP 下由基座提供。固定主题也可直接使用静态样式表。 */
  nonce?: string;
}

function validate(id: DesignTheme) {
  if (!themes.includes(id)) throw new Error(`未知主题 ${id}，可用主题为 ${themes.join("、")}`);
}

// 同一页面内多个独立 bundle 复用样式，每个根节点只归一个实例管理。
const registry = Symbol.for("@agile-team/wl-skills-ui/theme-sheet");
type Sheet = { style: HTMLStyleElement; source: string; count: number; release: () => void };
type Host = Document & { [registry]?: Sheet };

function checkSource(doc: Host) {
  const sheet = doc[registry];
  if (sheet && sheet.source !== css) {
    throw new Error("当前页面已经使用另一版设计体系，请统一基座版本或使用独立文档。");
  }
}

function acquire(doc: Host, nonce?: string) {
  checkSource(doc);
  let sheet = doc[registry];
  if (!sheet) {
    const style = doc.createElement("style");
    style.setAttribute("data-wl-design-system", "");
    if (nonce) style.nonce = nonce;
    style.textContent = css;
    const release = claimTheme(doc, "native");
    try {
      doc.head.appendChild(style);
      sheet = doc[registry] = { style, source: css, count: 0, release };
    } catch (error) {
      release();
      throw error;
    }
  }
  const active = sheet;
  active.count++;
  return () => {
    if (--active.count) return;
    active.style.remove();
    active.release();
    delete doc[registry];
  };
}

function targetFor(options: DesignSystemOptions) {
  const { scope } = options;
  const doc = options.document ?? scope?.ownerDocument ?? (typeof document === "undefined" ? undefined : document);
  // selector 未命中时拒绝挂载，不能把某个子应用的选择悄悄放大到整页。
  if ("scope" in options && (!scope || !doc || scope.ownerDocument !== doc || scope.nodeType !== 1 ||
      scope === doc.body || scope === doc.documentElement || scope.getRootNode() !== doc)) {
    throw new Error("请传入同一文档中已挂载的项目容器，不能使用空节点、html 或 body。");
  }
  return { doc, scope };
}

function context(options: DesignSystemOptions) {
  const { doc, scope } = targetFor(options);
  const target = scope ?? doc?.documentElement;
  const attr = scope ? "data-wl-theme-scope" : "data-wl-theme";
  const marker = scope ? attr : "data-wl-theme-host";
  if (target?.hasAttribute(marker)) {
    throw new Error(scope ? "该容器已绑定主题，请复用现有实例。" : "基座已接管主题，子应用请继承。");
  }
  const fixed = doc && themeDelivery(doc);
  if (fixed === "legacy" || (!scope && fixed === "static")) {
    throw new Error("页面已有固定样式或旧版皮肤，请移除重复入口，历史项目多品牌并行请使用独立文档。");
  }
  return { doc, scope, target, attr, marker };
}

export function installDesignSystem(options: DesignSystemOptions = {}) {
  let current = options.theme ?? defaultTheme;
  validate(current);
  const { doc, scope, target, attr, marker } = context(options);
  const previous = target?.getAttribute(attr);
  const release = doc && acquire(doc, options.nonce);
  let disposed = false;
  if (target) {
    try {
      if (!scope) target.setAttribute(marker, "");
      target.setAttribute(attr, current);
    } catch (error) {
      if (!scope) target.removeAttribute(marker);
      release?.();
      throw error;
    }
  }
  return {
    get theme() { return current; },
    setTheme(next: DesignTheme) {
      if (disposed) throw new Error("主题实例已卸载，请由基座重新装载。");
      validate(next);
      if (next === current) return;
      target?.setAttribute(attr, next);
      current = next;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (!scope) target?.removeAttribute(marker);
      if (target?.getAttribute(attr) === current) {
        if (previous == null) target.removeAttribute(attr);
        else target.setAttribute(attr, previous);
      }
      release?.();
    },
  };
}

export function installPlatformTheme(options: PlatformThemeOptions = {}) {
  return createPlatformTheme(options, installDesignSystem);
}

/** 在应用入口调用一次，独立项目持有资源，共享文档中的子应用优先继承。 */
export function mountProjectTheme(options: ProjectThemeOptions = {}) {
  return createProjectTheme(options, installPlatformTheme, checkSource);
}
