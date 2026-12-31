// 企业草案仅装载经过校验的一份 CSS，页面和数据复用正式主题验收样例。
import { createApp } from "vue";
import ElementPlus from "element-plus";
import zhCn from "element-plus/es/locale/lang/zh-cn";
import "element-plus/dist/index.css";
import ThemePreview from "./src/ThemePreview.vue";

createApp(ThemePreview).use(ElementPlus, { locale: zhCn }).mount("#app");
