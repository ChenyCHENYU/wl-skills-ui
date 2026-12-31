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
import { getBrand } from "../bin/theme-catalog.mjs";
import { inspectThemeEntries, themeDiagnosis } from "./theme-entry.mjs";
import { join } from 'node:path';
import { resolveThemeRole, resolveThemeId } from "../standards/profiles-loader.mjs";
import { inspectThemeOwnership } from "./theme-ownership.mjs";
import { inspectThemePolicy } from "./theme-policy.mjs";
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
export function checkIntegration(projectRoot, resolution, options = {}) {
  if (resolution.profile?.mode === "audit") {
    if (options.theme !== undefined || options.role || options.entry || options.remoteEntry) throw Error("独立审计项目不使用 JH 或 Element 的主题装载检查。");
    return checkIntegrationPeers(projectRoot, resolution.profile.peers);
  }
  const bound = resolveThemeId(projectRoot);
  if (bound !== undefined) getBrand(projectRoot, bound);
  if (options.theme !== undefined) getBrand(projectRoot, options.theme);
  if (bound !== undefined && options.theme === undefined) options = { ...options, theme: bound };
  const role = resolveThemeRole(projectRoot, options.role);
  if (role) return enterpriseChecks(projectRoot, role, options);
  if (options.entry || options.remoteEntry) throw Error("自定义入口检查需要指定 --role 或 wlSkills.ui.themeRole。");
  const profile = resolution.explicit ? resolution.profile : null;
  const entries = inspectThemeEntries(projectRoot);
  const platform = entries.native.find(n => ["installPlatformTheme", "mountProjectTheme"].includes(n.installer));
  if (options.theme !== undefined && !platform) return enterpriseChecks(projectRoot, entries.legacy ? "legacy" : "standalone", options);
  if (platform) return enterpriseChecks(projectRoot, platform.scoped ? "scoped" : platform.role || "host", options);
  if (resolution.profile?.mode === "skin" && !resolution.agOnly && entries.legacy && !entries.native.length) {
    // 普通老项目保持 I001–I005 与宽松的 runtime 引用判定。确认联邦双入口后才自动启用双路径核验。
    const ownership = inspectThemeOwnership({ projectRoot, role: "legacy" });
    if (ownership.entries.some(e => e.kind === "remote")) return enterpriseChecks(projectRoot, "legacy", options, ownership);
  }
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
    description: entries.legacy ? `已在 ${entries.legacy} 中引入华新 walsin 兼容模式设计令牌` : "未发现设计令牌入口",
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

function enterpriseChecks(projectRoot, role, { entry, remoteEntry, theme: expected }, verifiedEntries) {
  const ownership = verifiedEntries ?? inspectThemeOwnership({ projectRoot, role, entry, remoteEntry });
  const owner = ownership.entries.find(e => e.kind === "main") ?? ownership.entries[0];
  const inherited = role === "child" || role === "library";
  const initial = inherited ? null : role === "legacy" && owner?.legacy.tokens ? "walsin" :
    owner?.native.length === 1 ? owner.native[0].theme : null;
  const label = inherited ? "继承宿主，品牌由宿主确认" : initial ? "初始主题 " + initial : "初始主题待确认";
  const bound = resolveThemeId(projectRoot);
  if (bound && expected !== bound) ownership.findings.push({ code: "THEME_BINDING", severity: "error",
    file: "wlSkills.ui.theme", line: 1, message: "项目绑定 " + bound + " 与要求的 " + expected + " 不一致。",
    suggestion: "请核对项目声明与构建流程中的主题要求。" });
  if (expected !== undefined && (initial !== expected || ownership.entries.some(e => e.uncertain || e.native.some(n => n.theme !== expected)))) {
    const ref = owner?.native[0];
    ownership.findings.push({ code: "THEME_EXPECTED", severity: "error", file: ref?.entry || owner?.file || ".", line: ref?.line || 1,
      message: "不能确认入口符合要求的 " + expected + "。当前" + label + "。",
      suggestion: inherited ? "请在基座核对品牌，继承方只检查职责和违规写入。" : "核对入口的显式主题，并复验登录后实际显示的主题。" });
  }
  const policy = inspectThemePolicy({ projectRoot, role, sourceRoles: ownership.sourceRoles });
  const diagnosed = new Set(ownership.findings.filter(f => f.severity === "error").map(f => f.file + ":" + f.line));
  const extra = policy.findings.filter(f => !["THEME_IMPORT", "THEME_CALL"].includes(f.code) || !diagnosed.has(f.file + ":" + f.line));
  const blockedFiles = new Set(extra.filter(f => f.code === "THEME_CALL").map(f => f.file));
  const entryFindings = ownership.findings.filter(f => f.code !== "THEME_ENTRY_UNVERIFIED" || !blockedFiles.has(f.file));
  const findings = [...entryFindings, ...extra]
    .sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error"));
  const errors = findings.filter(f => f.severity === "error").length;
  const incomplete = !policy.filesChecked || findings.some(f => /INCOMPLETE|UNVERIFIED/.test(f.code));
  const first = findings[0];
  const description = `主题职责 ${role} · ${label} · ${ownership.entries.length} 个入口，${policy.filesChecked} 份源码，${errors} 处阻断，${findings.length - errors} 条提示`;
  const theme = { role, initial, expected, entries: ownership.entries, filesChecked: policy.filesChecked, findings };
  const result = { id: "I001", theme, ok: errors === 0 && !incomplete,
    status: errors ? "failed" : incomplete ? "unverified" : "passed",
    severity: errors ? "error" : first || incomplete ? "warning" : "info",
    description: description + (first ? `。首项 ${first.file}:${first.line} ${first.message}` : ""),
    suggestion: first?.suggestion || (incomplete ? "检查项目入口与源码范围。" : "在浏览器复验登录、主题切换、菜单返回及弹层。"),
  };
  // 样式库可独立发布，不要求在库里安装应用级 Vue 和 Element 运行时。
  return role === "library" ? [result] : [result, ...checkIntegrationPeers(projectRoot)];
}
