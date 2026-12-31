import { createApp } from "vue";
import ElementPlus from "element-plus";
import zhCn from "element-plus/es/locale/lang/zh-cn";
import "element-plus/dist/index.css";
import { installDesignSystem, type DesignTheme } from "../../runtime/theme.ts";
import ThemeProject from "./src/ThemeProject.vue";

function mount(scope: HTMLElement, title: string, theme: DesignTheme) {
  const design = installDesignSystem({ scope, theme });
  const app = createApp(ThemeProject, { scope, title, design });
  app.use(ElementPlus, { locale: zhCn }).mount(scope);
  if (import.meta.hot) import.meta.hot.dispose(() => {
    app.unmount();
    design.dispose();
  });
}
mount(document.getElementById("purchase")!, "采购收货", "base");
mount(document.getElementById("stock")!, "仓储入库", "walsin");
