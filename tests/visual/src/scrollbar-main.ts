import { createApp } from "vue";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import "../../../styles/presets/skin.scss";
import Harness from "./ScrollbarHarness.vue";

createApp(Harness).use(ElementPlus).mount("#app");
