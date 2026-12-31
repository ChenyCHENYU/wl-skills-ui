/**
 * 客户品牌主题锁。
 *
 * 平台会在登录后的路由守卫中把后端主题写入 document.body.style，普通样式表
 * 即使提高选择器特异性也无法稳定压过内联变量。本模块把客户已确认的品牌色、
 * 功能色和圆角以 inline !important 写回，并监听后续改写，确保包值最终生效。
 */

import { subscribeDocumentMutations } from "./observer-hub.ts";

import { BRAND_THEME_TOKENS } from "./generated/brand.ts";
import { claimTheme, hasThemeOwner } from "./theme-owner.ts";

export { BRAND_THEME_TOKENS };
let releaseOwnership: (() => void) | undefined;
type Previous = { value: string; priority: string };
const saved = new Map<HTMLElement, Map<string, Previous>>();

function restore(target: HTMLElement) {
  const { style } = target;
  for (const [name, previous] of saved.get(target) ?? []) {
    // 仅撤回本包最后写入的值，项目随后做出的改动由项目保留。
    if (style.getPropertyValue(name).trim().toLowerCase() !== BRAND_THEME_TOKENS[name as keyof typeof BRAND_THEME_TOKENS]
        || style.getPropertyPriority(name) !== "important") continue;
    if (previous.value) style.setProperty(name, previous.value, previous.priority);
    else style.removeProperty(name);
  }
  saved.delete(target);
}

let installedDocument: Document | undefined;
let unsubscribeMutations: (() => void) | undefined;
let waitingForBody = false;

function enforceOn(target: HTMLElement | null): void {
  if (!target) return;

  if (!saved.has(target)) saved.set(target, new Map());
  const originals = saved.get(target)!;
  for (const [name, value] of Object.entries(BRAND_THEME_TOKENS)) {
    if (
      target.style.getPropertyValue(name).trim().toLowerCase() !== value ||
      target.style.getPropertyPriority(name) !== "important"
    ) {
      if (!originals.has(name)) originals.set(name, {
        value: target.style.getPropertyValue(name), priority: target.style.getPropertyPriority(name),
      });
      target.style.setProperty(name, value, "important");
    }
  }
}

function bindObserver(doc: Document): void {
  enforceOn(doc.documentElement);
  enforceOn(doc.body);

  if (unsubscribeMutations) return;
  unsubscribeMutations = subscribeDocumentMutations(doc, (mutations) => {
    // 只有 html/body 自身的 style 被改写，或 body 被 html 的 childList 整替
    // 时才需要重新落锁；深层子树的任何变更都不可能影响两者的内联 token。
    // 该过滤把每帧 75 token × 2 元素的 CSSOM 读取压缩到真正的越权写场景。
    const needsEnforce = mutations.some(
      (mutation) =>
        (mutation.type === "attributes" &&
          (mutation.target === doc.documentElement ||
            mutation.target === doc.body)) ||
        (mutation.type === "childList" &&
          mutation.target === doc.documentElement),
    );
    if (needsEnforce) {
      for (const node of saved.keys()) {
        if (node !== doc.documentElement && node !== doc.body) restore(node);
      }
      enforceOn(doc.documentElement);
      enforceOn(doc.body);
    }
  }, {
    attributes: true,
    attributeFilter: ["style"],
    childList: true,
    subtree: true,
  });
}

function handleBodyReady(): void {
  waitingForBody = false;
  if (installedDocument) bindObserver(installedDocument);
}

/**
 * 安装客户品牌主题锁。可重复调用；SSR/构建阶段自动无操作。
 */
export function installBrandThemeLock(): void {
  if (typeof document === "undefined") return;
  if (installedDocument && installedDocument !== document) {
    uninstallBrandThemeLock();
  }
  if (installedDocument !== document) {
    // 远程子应用随后启动时，局部交互保护可以继续启用，品牌锁让位给基座。
    if (hasThemeOwner(document)) return;
    releaseOwnership = claimTheme(document, "legacy");
  }
  installedDocument = document;
  bindObserver(document);

  if (!document.body && !waitingForBody) {
    waitingForBody = true;
    document.addEventListener("DOMContentLoaded", handleBodyReady, {
      once: true,
    });
  }
}

/** 停止主题变量回写。还原接管前的属性及优先级。 */
export function uninstallBrandThemeLock(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  if (installedDocument) {
    installedDocument.removeEventListener("DOMContentLoaded", handleBodyReady);
  }
  for (const node of saved.keys()) restore(node);
  releaseOwnership?.();
  releaseOwnership = undefined;
  installedDocument = undefined;
  waitingForBody = false;
}
