import { createApp, ref } from "vue";
import ElementPlus from "element-plus";
import zhCn from "element-plus/es/locale/lang/zh-cn";
import "element-plus/dist/index.css";
import { defaultTheme } from "../../runtime/generated/theme-css";
import ThemePreview from "./src/ThemePreview.vue";

async function mountPreview() {
  const options = new URLSearchParams(location.search);
  const choice = options.get("theme");
  const current = ref<"base" | "walsin" | "legacy">(choice === "legacy" || choice === "walsin" || choice === "base" ? choice : defaultTheme);
  const system = current.value === "legacy" || options.has("static") ? null : await loadNative(current.value);
  if (current.value === "legacy") {
    await import("../../styles/presets/legacy-jh-element.scss");
    await import("../../runtime/profile-entries/legacy-jh-element.ts");
  } else if (!system) {
    if (current.value === "base") await import("../../dist/themes/base.css");
    else await import("../../dist/themes/walsin.css");
  }

  const select = (theme: "base" | "walsin" | "legacy") => {
    if (theme === current.value) return;
    // 旧项目通过整页切换隔离全局皮肤，原生模式原地换肤，保留订单筛选。
    const url = new URL(location.href);
    url.searchParams.set("theme", theme);
    if (!system || theme === "legacy") return location.assign(url);
    system.setTheme(theme);
    current.value = theme;
    history.replaceState(null, "", url);
  };
  const app = createApp(ThemePreview, { current, select });
  app.use(ElementPlus, { locale: zhCn }).mount("#app");
  if (import.meta.hot) import.meta.hot.dispose(() => {
    app.unmount();
    system?.dispose();
  });
}

async function loadNative(theme: "base" | "walsin") {
  const { installDesignSystem } = await import("../../runtime/theme.ts");
  return installDesignSystem({ theme });
}

void mountPreview();
