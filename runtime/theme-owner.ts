// 同页可能有独立打包的多个子应用，不能只依靠模块内单例。
const key = Symbol.for("@agile-team/wl-skills-ui/theme-owner");
type Owner = "legacy" | "native";
type Page = Document & { [key]?: Owner };

export function claimTheme(doc: Page, kind: Owner): () => void {
  if (doc[key]) {
    throw new Error(doc[key] === "legacy"
      ? "当前页面已经启用旧版主题锁，请先卸载旧主题并移除旧样式，再由基座装载。"
      : "基座已接管主题，子应用应继承主题，切换时请调用现有实例的 setTheme。");
  }
  doc[key] = kind;
  return () => { delete doc[key]; };
}

// 只在首次装载时检查固定样式的归属，不监听页面或登录状态。
export function themeDelivery(doc: Document) {
  return doc.defaultView?.getComputedStyle?.(doc.body ?? doc.documentElement)
    ?.getPropertyValue("--wl-theme-delivery").trim();
}

export function hasThemeOwner(doc: Page) {
  return Boolean(doc[key]) || themeDelivery(doc) === "static";
}
