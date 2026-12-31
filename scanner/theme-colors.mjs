import { readFileSync } from "node:fs";
import { resolveThemeRole, resolveThemeId } from "../standards/profiles-loader.mjs";
import { inspectThemeEntries, themeDiagnosis } from "./theme-entry.mjs";

// 旧组件库和历史客户的迁移别名。当前主题定义从包内构建产物读取。
const HISTORICAL_ALIASES = {
  "#409eff": "var(--el-color-primary)",
  "#3a7afe": "var(--el-color-primary)",
  "#4368ff": "var(--el-color-primary)",
  "#2254f4": "var(--el-color-primary)",
  "#1890ff": "var(--el-color-primary)",
  "#fb2323": "var(--el-color-danger)",
  "#f56c6c": "var(--el-color-danger)",
  "#f5222d": "var(--el-color-danger)",
  "#0cc859": "var(--el-color-success)",
  "#67c23a": "var(--el-color-success)",
  "#52c41a": "var(--el-color-success)",
  "#ffaf27": "var(--el-color-warning)",
  "#e6a23c": "var(--el-color-warning)",
  "#faad14": "var(--el-color-warning)",
  "#ecf5ff": "var(--el-color-primary-light-9)",
};

// 按当前发布物反向建立映射。--wl / --el 是同义输出，只取其中一套，保留同色异义。
function palette(theme, legacy = false) {
  const variables = JSON.parse(readFileSync(new URL(`../dist/themes/${theme}.json`, import.meta.url), "utf8"));
  const byColor = new Map();
  for (const [token, value] of Object.entries(variables)) {
    if (!token.startsWith("--wl-color-") || !/^#[a-f0-9]{6}$/i.test(value)) continue;
    // 兼容路径仅保留原有可修复范围，避免把其他功能色阶当成自动替换对象。
    if (legacy && !/^--wl-color-(?:primary(?:-.+)?|success|warning|danger|error)$/.test(token)) continue;
    const key = value.toLowerCase();
    if (!byColor.has(key)) byColor.set(key, []);
    byColor.get(key).push(`var(${legacy ? token.replace("--wl-", "--el-") : token})`);
  }
  return byColor;
}

const review = message => ({ review: message });

function match(choices) {
  if (choices?.length === 1) return { replacement: choices[0] };
  if (choices) return review(`同色对应多个语义，请按用途选择 ${choices.join(" 或 ")}。`);
}

export function resolveThemeColors(projectRoot) {
  const report = inspectThemeEntries(projectRoot);
  const native = themeDiagnosis(report);
  const role = resolveThemeRole(projectRoot);
  const bound = resolveThemeId(projectRoot);
  if (!native && (!role || role === "legacy") && (!bound || bound === "walsin")) return legacyColors;
  const theme = report.native[0]?.theme;
  const ready = native?.ok && (!bound || theme === bound) && !native.status && !["child", "library", "scoped", "legacy"].includes(role) &&
    !["installPlatformTheme", "mountProjectTheme"].includes(report.native[0]?.installer);
  const colors = ready ? palette(theme) : null;
  return {
    theme: ready ? theme : "unverified",
    lookup(hex) {
      if (!ready) return review("主题入口待确认，请先执行 wl-ui check，再选择颜色语义。");
      if (colors.has(hex)) return match(colors.get(hex));
      if (legacyColors.lookup(hex)) return review(`旧色值未匹配当前主题 ${theme}，请核对用途，避免误套旧品牌色。`);
    },
  };
}

let legacyPalette;
export const legacyColors = {
  theme: "legacy",
  lookup(hex) {
    legacyPalette ??= palette("walsin", true);
    if (legacyPalette.has(hex)) return match(legacyPalette.get(hex));
    if (HISTORICAL_ALIASES[hex]) return { replacement: HISTORICAL_ALIASES[hex] };
  },
};
