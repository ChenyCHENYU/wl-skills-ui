/**
 * 接入完整性检查
 * 检查目标项目是否正确引入了 @agile-team/wl-skills-ui 的样式和 runtime
 *
 * 检查项：
 *   I001 — 原生主题或兼容模式的令牌是否引入，是否存在重复装载
 *   I002 — main.scss / 全局入口是否引入 @agile-team/wl-skills-ui/styles 或 shared/index.scss
 *   I003 — 主入口是否引用 runtime，存量 util 文件仅作为待核对线索
 *   I004 — Vue/Element Plus 声明及本地可读版本
 *   I005 — 声明和本地组件版本与推荐组合的匹配情况
 */
import { existsSync } from 'node:fs';
import { inspectThemeEntries, themeDiagnosis } from "./theme-entry.mjs";
import { join } from 'node:path';
import { checkIntegrationPeers } from "./integration-peers.mjs";


const PACKAGE = "@agile-team/wl-skills-ui";

export function integrationCheckStatus(check) {
  return check.status || (check.ok ? "passed" : "failed");
}

export function integrationCheckDisplay(check) {
  switch (integrationCheckStatus(check)) {
    case "passed": return ["✅", "通过"];
    case "unverified": return ["◷", "待验证"];
    case "not-applicable": return ["ℹ️", "不适用"];
    default: return [check.severity === "error" ? "❌" : "⚠️", "未通过"];
  }
}

/**
 * @param {string} projectRoot — 项目根目录（包含 index.html / src / package.json）
 * @param {{explicit:boolean,profile:{id:string,stylePreset:string,runtimePreset:string}}} resolution
 * @returns {Array<{id, severity, ok, description, suggestion}>}
 */
export function checkIntegration(projectRoot, resolution) {
  if (resolution.profile?.mode === "audit") return checkIntegrationPeers(projectRoot, resolution.profile.peers);
  const profile = resolution.explicit ? resolution.profile : null;
  const entries = inspectThemeEntries(projectRoot);
  const native = themeDiagnosis(entries);
  if (native) {
    const skip = { ok: true, status: "not-applicable", severity: "info", suggestion: "" };
    return [
      { id: "I001", ...native },
      { id: "I002", ...skip, description: "原生主题无需再引入旧皮肤预设" },
      { id: "I003", ...skip, description: "原生主题不要求旧主题锁，交互能力按需验证" },
      ...checkIntegrationPeers(projectRoot),
    ];
  }

  const checks = [{
    id: "I001",
    severity: entries.legacy ? "info" : existsSync(join(projectRoot, "index.html")) ? "error" : "warning",
    ok: Boolean(entries.legacy),
    description: entries.legacy ? `已在 ${entries.legacy} 中引入兼容模式设计令牌` : "未发现设计令牌入口",
    suggestion: entries.legacy ? "" : "如果子应用继承基座，请在基座核验主题，不要重复加载。旧项目请核对样式预设是否加载令牌。独立新项目可从 @agile-team/wl-skills-ui/theme 引入并调用 installDesignSystem()。",
  }];

  // ── I002: 全局样式或脚本中的包样式入口 ───────────────────────────────
  if (entries.styleEntry || entries.styles.length) {
    const expectedStyle = profile
      ? `@agile-team/wl-skills-ui/${profile.stylePreset}`
      : "@agile-team/wl-skills-ui/styles";
    // full preset 的等价写法：包根 styles 入口即 full preset（index.scss
    // 直接 @forward './presets/full'）。两种写法任一命中即视为已引入，
    // 避免把存量项目的合法全量引入判红。
    const isFullPreset = profile?.stylePreset === "styles/presets/full";
    const referenced = entries.styles.find(({ path }) => {
      if (profile) return path === expectedStyle || isFullPreset && path === `${PACKAGE}/styles`;
      return path === PACKAGE || path === `${PACKAGE}/styles` ||
        path.startsWith(`${PACKAGE}/styles/`) || path.startsWith(`${PACKAGE}/dist`) ||
        /(?:^|\/)shared\/index$/.test(path);
    });
    checks.push({
      id: "I002",
      severity: referenced ? "info" : "warning",
      ok: Boolean(referenced),
      description: referenced
        ? `全局样式入口 ${referenced.entry} 已引入 ${referenced.path}`
        : `全局样式入口 ${entries.styleEntry || "src/main.scss"} 未引入 ${expectedStyle}`,
      suggestion: referenced
        ? ""
        : `在 ${entries.styleEntry || "src/main.scss"} 添加：@use '${expectedStyle}' as *;`,
    });
  } else {
    checks.push({
      id: "I002",
      severity: "warning",
      ok: false,
      description: "未找到全局 SCSS 入口（main.scss / index.scss）",
      suggestion: `在 src/assets/style/main.scss 中 @use '@agile-team/wl-skills-ui/${profile?.stylePreset || "styles"}' as *;`,
    });
  }

  // ── I003: runtime 是否被引入 ─────────────────────────────────────────
  const localUtility = ["src/util/ag-cell-renders.ts", "src/util/define-columns.ts"]
    .find((file) => existsSync(join(projectRoot, file)));
  const expectedRuntime = profile
    ? `@agile-team/wl-skills-ui/${profile.runtimePreset}`
    : "@agile-team/wl-skills-ui/runtime";
  // native-jh-ag 的 guard 选项与 runtime/auto（legacy 全量兼容入口）
  // 完全同集，import 两者任一即视为已安装 Profile runtime。
  const runtimeAliases =
    profile?.id === "native-jh-ag"
      ? ["@agile-team/wl-skills-ui/runtime/auto"]
      : [];
  const acceptedRuntimes = [expectedRuntime, ...runtimeAliases];
  const runtimeReference = entries.imports.find(({ specifier }) =>
    acceptedRuntimes.includes(specifier) || !profile && specifier.startsWith(`${expectedRuntime}/`));
  const legacyOnly = !profile && !runtimeReference && Boolean(localUtility);
  const runtimeStatus = runtimeReference ? "passed" : legacyOnly ? "unverified" : "failed";
  checks.push({
    id: "I003",
    severity: runtimeReference ? "info" : "warning",
    ok: runtimeStatus !== "failed",
    status: runtimeStatus,
    description: runtimeReference
      ? `runtime 已引入 ${runtimeReference.specifier}（${runtimeReference.entry} 静态引用）`
      : legacyOnly
        ? `发现存量工具文件 ${localUtility}，尚未确认 runtime 接入`
      : profile
        ? `未发现 Profile runtime：${expectedRuntime}`
        : "未发现主入口引用 runtime 或存量工具文件",
    suggestion: runtimeReference
      ? ""
      : legacyOnly
        ? "检查主入口到实际页面的引用链，并在浏览器验证对应功能。"
        : `在 main.ts 中 import "${expectedRuntime}"。`,
  });

  return [...checks, ...checkIntegrationPeers(projectRoot)];
}
