import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getRule } from "./rules-loader.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROFILE_PATH = join(__dirname, "profiles.json");
let cache = null;

/**
 * profile 解析的"显式来源"：只有用户明确声明的 profile 才允许驱动
 * 严格校验（check I002/I003 等）。依赖自动识别仅用于 skill 过滤与建议，
 * 不作为执法依据——避免升级后把本来绿灯的存量项目判红（1.13 兼容承诺）。
 */
const EXPLICIT_SOURCES = new Set(["argument", "config", "manifest", "wlSkills", "task"]);

export function loadProfiles() {
  cache ??= JSON.parse(readFileSync(PROFILE_PATH, "utf8"));
  return cache;
}

export function listProfiles() {
  return loadProfiles().profiles;
}

export function getProfile(id) {
  return listProfiles().find((profile) => profile.id === id) || null;
}

// 安装、路由和扫描报告共享同一份厂商能力映射。
const vendorAdapters = new Map(JSON.parse(readFileSync(
  join(__dirname, "../skills/_meta/_compat/vendors.json"), "utf8",
)).vendors.map(vendor => [vendor.skill, vendor.id]));
vendorAdapters.set("vendors/unknown-wrapper", "custom");

export function supportsSkill(profile, id) {
  if (profile?.skills) return profile.skills.includes(id);
  if (profile && id.startsWith("projects/")) return false;
  if (!profile || !id.startsWith("vendors/")) return true;
  return Boolean(profile.adapters?.includes(vendorAdapters.get(id)));
}

export const THEME_ROLES = Object.freeze(["auto", "host", "library", "child", "standalone", "legacy", "scoped"]);
export function assertThemeRole(role) {
  if (!THEME_ROLES.includes(role)) throw new Error("主题角色无效，请选择 " + THEME_ROLES.join("、"));
  return role;
}

export function resolveThemeRole(root, requested) {
  const pkg = readJson(join(root, "package.json")) || {};
  const settings = Object.hasOwn(pkg, "wlSkills") ? pkg.wlSkills : readJson(join(root, ".wl-skills/config.json"));
  const bound = settings?.ui?.themeRole;
  if (bound !== undefined) assertThemeRole(bound);
  if (requested !== undefined && bound && requested !== bound) {
    throw new Error("检查角色与 wlSkills.ui.themeRole 不一致，不能改变项目的主题职责。");
  }
  if (requested !== undefined) return assertThemeRole(requested);
  return bound || (["@jhlc/jh-ui", "@jhlc/common-core"].includes(pkg.name) ? "library" : undefined);
}

export function resolveThemeId(root) {
  const pkg = readJson(join(root, "package.json")) || {};
  const settings = Object.hasOwn(pkg, "wlSkills") ? pkg.wlSkills : readJson(join(root, ".wl-skills/config.json"));
  return settings?.ui?.theme;
}

function projectBinding(root, pkg) {
  const fallback = join(root, ".wl-skills/config.json");
  const direct = Object.hasOwn(pkg, "wlSkills");
  const configured = direct ? pkg.wlSkills : readJson(fallback);
  if ((direct || existsSync(fallback)) && (!configured || typeof configured !== "object" || Array.isArray(configured))) {
    throw new Error((direct ? "package.json 的 wlSkills" : ".wl-skills/config.json") + " 需要有效的 JSON 对象");
  }
  const ui = configured?.ui;
  if (ui === undefined) return { kit: configured?.kit?.profile };
  if (!ui || Array.isArray(ui) || typeof ui !== "object") throw new Error("wlSkills.ui 必须是对象");
  const invalid = Object.keys(ui).filter(key => !["profile", "themeRole", "theme"].includes(key));
  if (invalid.length) throw new Error("不支持的 wlSkills.ui 配置项 " + invalid.join("、") + "，请用 wl-ui profiles 核对可选预设");
  if (ui.themeRole !== undefined || ui.theme !== undefined) {
    if (ui.themeRole !== undefined) assertThemeRole(ui.themeRole);
    if (ui.theme !== undefined && (typeof ui.theme !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(ui.theme))) {
      throw Error("wlSkills.ui.theme 需要有效的主题标识，请用 wl-ui theme list 查看可选主题。");
    }
    if (ui.theme !== undefined && ["child", "library"].includes(ui.themeRole)) {
      throw Error("继承方由平台统一选择主题，请移除 wlSkills.ui.theme。");
    }
    if (ui.profile === undefined) return { kit: configured?.kit?.profile };
  }
  const selected = getProfile(ui.profile);
  if (!selected) throw new Error("wlSkills.ui.profile 未声明或无效，请用 wl-ui profiles 核对可选预设");
  return { ui: selected };
}

function readJson(path) {
  try {
    // Windows 编辑器/PowerShell 写入的 JSON 常带 UTF-8 BOM，剥掉再解析。
    const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function resolveProjectProfile({ projectRoot = ".", profile, mode } = {}) {
  const root = resolve(projectRoot);
  const pkg = readJson(join(root, "package.json")) || {};
  const { ui: binding, kit } = projectBinding(root, pkg);
  if (binding && profile && binding.id !== profile) {
    throw new Error(`--profile ${profile} 与项目 wlSkills.ui.profile ${binding.id} 不一致，请先核对项目预设`);
  }
  if (profile && !binding) {
    const selected = getProfile(profile);
    if (!selected) throw new Error(`未知 UI profile：${profile}`);
    return { profile: selected, source: "argument", explicit: true };
  }

  const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies };
  const hasLegacy = kit === "wl-jh" ||
    Boolean(deps["@jhlc/jh-ui"] || deps["common-core"] || deps["@jhlc/common-core"]);
  const hasAg =
    [
      "ag-grid-community",
      "ag-grid-enterprise",
      "ag-grid-vue",
      "ag-grid-vue3",
    ].some((name) => Boolean(deps[name])) ||
    // 平台子应用的 AG Grid 经 Module Federation 远程（agGridApp）提供，
    // 仅有联邦插件无法证明项目采用了 JH。
    (hasLegacy && Boolean(deps["@originjs/vite-plugin-federation"]));
  if (binding && mode && mode !== binding.mode) throw new Error(`--mode ${mode} 与 wlSkills.ui.profile ${binding.id} 不一致`);
  if (!binding && mode === "native") {
    return { profile: getProfile("native-element"), source: "mode", explicit: false };
  }
  if (!binding && mode === "skin") {
    return {
      profile: getProfile(hasAg ? "legacy-jh-ag" : "legacy-jh-element"),
      source: "mode",
      explicit: false,
    };
  }

  const configPath = join(root, ".wl-ui-profile.json");
  if (existsSync(configPath)) {
    const raw = readJson(configPath);
    const configured = raw?.profile;
    if (!raw || !configured) {
      throw new Error(
        `${configPath} 不是有效 JSON 或缺少 "profile" 字段，请修正或删除后重试`,
      );
    }
    const selected = getProfile(configured);
    if (!selected) throw new Error(`${configPath} 声明了未知 profile：${configured}`);
    if (binding && binding.id !== selected.id) throw new Error(`wlSkills.ui.profile ${binding.id} 与 .wl-ui-profile.json ${selected.id} 冲突，请保留一致的预设`);
    if (!binding) return { profile: selected, source: "config", explicit: true };
  }

  if (binding) return { profile: binding, source: "wlSkills", explicit: true };

  // 安装清单里的 profile 由 wl-ui init 在用户显式 --profile 时写入，
  // 同样视为显式声明；自动识别的安装不写该字段。
  const manifestProfile = (readJson(join(root, ".wl-skills/state/ui/manifest.json")) || readJson(join(root, ".wl-skills-ui-manifest.json")))?.profile;
  if (manifestProfile) {
    const selected = getProfile(manifestProfile);
    if (!selected) {
      throw new Error(
        `.wl-skills-ui-manifest.json 声明了未知 profile：${manifestProfile}`,
      );
    }
    return { profile: selected, source: "manifest", explicit: true };
  }

  // UI 自身显式声明优先。共享表单库、单个表格依赖和项目名都不能决定设计体系。
  if (kit === "robot-admin" || ((!kit || kit === "common") && !hasLegacy && !deps["element-plus"] &&
      deps["naive-ui"] && deps["@robot-admin/naive-ui-components"])) {
    return { profile: getProfile("robot-admin"), source: kit === "robot-admin" ? "kit" : "dependencies", explicit: false };
  }
  if (hasAg) {
    return {
      profile: getProfile("legacy-jh-ag"),
      source: kit === "wl-jh" ? "kit" : "dependencies",
      // 复用既有 AG 检查规则。只有表格依赖时不能据此选用企业皮肤。
      agOnly: !hasLegacy,
      explicit: false,
    };
  }

  return {
    profile: getProfile(hasLegacy ? "legacy-jh-element" : "native-element"),
    source: kit === "wl-jh" ? "kit" : hasLegacy ? "dependencies" : "default",
    explicit: false,
  };
}

export function ruleEnabledForProfile(rule, profileId) {
  if (Array.isArray(rule.profiles)) return rule.profiles.includes(profileId);
  // 旧内置规则按既有 Element 系列发布，其他体系逐条声明适用范围。
  return getProfile(profileId)?.mode !== "audit" || !getRule(rule.id);
}

export function isExplicitProfileSource(source) {
  return EXPLICIT_SOURCES.has(source);
}

// 同一条规则可能同时约束原生控件和平台组件，文档只投影本预设的对象。
export function ruleForProfile(rule, profile) {
  if (!profile) return rule;
  const applies = target =>
    (profile.adapters.includes("base") || !/\bBase(?:Form|Query|Table|Toolbar)\b|base-toolbar/i.test(target)) &&
    (profile.adapters.includes("ag-grid") || !/ag-?grid/i.test(target));
  return { ...rule, skills: rule.skills?.filter(id => supportsSkill(profile, id)), appliesTo: rule.appliesTo?.filter(applies) };
}
