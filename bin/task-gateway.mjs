import { readFileSync } from "node:fs";
const PACKAGE_VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

export const GATEWAY_PATH = ".agents/skills/wl-skills-ui/SKILL.md";

export const UI_SCOPE = "仅用于自身已接入本包的 PC Vue 管理端。检查表单、表格、弹窗和主题，处理日期选择器右侧留白、切换菜单后双滚动条、高度异常和暗色样式。排除独立的菜单、角色、字典业务操作。";

export function taskGateway(profile) {
  const manager = profile?.id === "robot-admin" ? "bun" : "pnpm";
  return `---
name: wl-skills-ui
description: ${UI_SCOPE}不继承父目录安装，不适用 UniApp、小程序、App/PDA、移动 H5 或未接入项目。
---

# WL 界面样式与交互一致性任务入口

在目标自身的项目根检查接入证据（安装清单、直接依赖或 \`.wl-skills-scope.json\`）。不跨未接入的项目边界，不在聚合根安装。保留用户原话和禁止项，目标路径单独传入。

- 只问原因或方案用本地 \`route\`、\`explain\` 或已连接的 \`wl_ui_route\`、\`wl_ui_explain\`，只读对应规范，不自动扫描。
- 实际任务用 \`node node_modules/@agile-team/wl-skills-ui/bin/wl-ui.js task "<完整任务>" --target <path> --json\` 或本项目同版本的 MCP \`wl_ui_task\`（\`task\`、\`project\`、\`targets\`）。缺执行器、审批受阻或版本漂移要说明未执行。安装入口不等于安装运行依赖。用户授权后才可用 \`${manager} add @agile-team/wl-skills-ui@${PACKAGE_VERSION}\`。
- 首条进度按 \`notice.summary\` 说明匹配技能、实际工具与待检项。读 \`node_modules/@agile-team/wl-skills-ui/SKILL.md\` 和本次所选 Skill，遵守项目预设、\`action.mode\`、\`checksAllowed\` 和用户授权。普通 Vue 修改仍检查基础项。存在缺口先补材料，组合任务仅在关键选择不明时追问，不凭命中迁移组件。
- 跨适用包复用 \`--run-id\` 或 \`WL_TASK_RUN_ID\`。用 \`wl-ui scan --target <path> --fail-on-error --run-id <id>\` 或 \`wl_ui_scan\` 实查，修复后复扫。用 \`wl-ui status --run-id <id>\` 或 \`wl_ui_status\` 展示工具、结果和未验证项。零文件、跳过、未完成的浏览器检查不得报通过。静态诊断用 \`doctor-host --host <宿主ID>\`，路由命中不证明宿主已加载。
`;
}
