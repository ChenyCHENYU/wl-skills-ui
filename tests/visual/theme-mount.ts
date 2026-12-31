import { createApp, h } from "vue";
import { ElButton, ElForm, ElInput, ElTable, ElTableColumn } from "element-plus";
import "element-plus/dist/index.css";
import "../../styles/presets/managed-jh.scss";
export { getPlatformTheme, mountProjectTheme } from "../../runtime/theme.ts";

export function renderChild(root: Element) {
  createApp({ render: () => h("div", [
    h(ElButton, { type:"primary", plain:true }, () => "次要按钮"),
    h(ElButton, { type:"primary" }, () => "查询"),
    h(ElForm, null, () => h(ElInput, { placeholder:"采购编号" })),
    h("div", { class:"ag-root-wrapper" }, [h("div", {class:"ag-header"}, [h("div", {class:"ag-header-cell"})])]),
    h(ElTable, {data:[{name:"待审核"}]}, () => [
      h(ElTableColumn, {prop:"name",label:"采购状态"}),
    ]),
  ]) }).mount(root);
}
