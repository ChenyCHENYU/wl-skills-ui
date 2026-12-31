/**
 * scanner/rules/index.mjs — 规则注册中心
 *
 * 内置规则按类别拆分在各子文件中。
 * 支持外部插件通过 addRules(rules) 动态注入自定义规则。
 *
 * 导出：
 *   - BUILT_IN_RULES     内置规则数组（只读）
 *   - addRules(rules)    注册外部规则（插件式扩展）
 *   - getRules()         获取当前全部规则（内置 + 外部）
 *   - getRuleById(id)    按 ID 查找规则
 */
import { tableRules } from "./table.mjs";
import { formRules } from "./form.mjs";
import { formColonRule } from "./formColon.mjs";
import { buttonRules } from "./button.mjs";
import { colorRules } from "./color.mjs";
import { robotAdminRules } from "./robot-admin.mjs";
import { dialogRules } from "./dialog.mjs";
import { tagRules } from "./tag.mjs";
import { componentFamilyRules } from "./componentFamily.mjs";
import { componentStructureRules } from "./componentStructure.mjs";
import { semanticRules } from "./semantic.mjs";
import { scrollLifecycleRule } from "./scrollLifecycle.mjs";
import { loadRules } from "../../standards/rules-loader.mjs";
import { inferMeta } from "./_shared.mjs";
import { realpathSync } from "node:fs";
import { getProfile, ruleEnabledForProfile } from "../../standards/profiles-loader.mjs";

const IMPLEMENTATIONS = [
  ...robotAdminRules,
  ...tableRules,
  ...formRules,
  formColonRule,
  ...buttonRules,
  ...colorRules,
  ...dialogRules,
  ...tagRules,
  ...componentFamilyRules,
  ...componentStructureRules,
  ...semanticRules,
  scrollLifecycleRule,
];

const RULE_METADATA = loadRules().rules;
const METADATA_BY_ID = new Map(RULE_METADATA.map((rule) => [rule.id, rule]));
const IMPLEMENTATION_BY_ID = new Map(
  IMPLEMENTATIONS.map((rule) => [rule.id, rule]),
);

if (IMPLEMENTATION_BY_ID.size !== IMPLEMENTATIONS.length) {
  throw new Error("[wl-scan] scanner 规则实现存在重复 R-id");
}
for (const metadata of RULE_METADATA) {
  if (!IMPLEMENTATION_BY_ID.has(metadata.id)) {
    throw new Error(`[wl-scan] 规则 ${metadata.id} 已注册但缺少 scanner 实现`);
  }
}
for (const implementation of IMPLEMENTATIONS) {
  if (!METADATA_BY_ID.has(implementation.id)) {
    throw new Error(`[wl-scan] scanner 规则 ${implementation.id} 未在 rules.json 注册`);
  }
}

function hydrateRule(implementation) {
  const metadata = METADATA_BY_ID.get(implementation.id);
  return Object.freeze({
    ...implementation,
    ...metadata,
    name: metadata.title,
  });
}

export const BUILT_IN_RULES = Object.freeze(
  IMPLEMENTATIONS.map(hydrateRule).sort((a, b) => a.id.localeCompare(b.id)),
);

// 运行时插件只注册到自身工程。工作区长驻进程可调用返回函数释放这一批规则。
const pluginsByRoot = new Map();

export function addRules(rules, { projectRoot = process.cwd(), profile } = {}) {
  const root = realpathSync(projectRoot);
  const current = pluginsByRoot.get(root) || new Map();
  const ids = new Set();
  const batch = rules.map(rule => {
    if (!rule || typeof rule.id !== "string" || !rule.id.trim() || typeof rule.check !== "function") {
      throw new Error("[wl-scan] addRules: 规则必须提供 id 和 check() 方法");
    }
    if (current.has(rule.id) || ids.has(rule.id) || METADATA_BY_ID.has(rule.id) || rule.id === "SFC_PARSE") {
      throw new Error(`[wl-scan] 重复规则 ${rule.id}`);
    }
    ids.add(rule.id);
    if (rule.profiles !== undefined && (!Array.isArray(rule.profiles) || rule.profiles.length === 0 ||
      rule.profiles.some(id => !getProfile(id)))) throw new Error(`[wl-scan] ${rule.id} 的 profiles 无效`);
    if (profile !== undefined && (!getProfile(profile) || !ruleEnabledForProfile(rule, profile))) {
      throw new Error(`[wl-scan] ${rule.id} 不适用于 ${profile}`);
    }
    const profiles = profile ? [profile] : rule.profiles;
    return Object.freeze({ ...rule, ...(profiles ? { profiles: Object.freeze([...profiles]) } : {}) });
  });
  for (const entry of batch) current.set(entry.id, entry);
  if (batch.length) pluginsByRoot.set(root, current);
  return () => {
    for (const entry of batch) if (current.get(entry.id) === entry) current.delete(entry.id);
    if (!current.size && pluginsByRoot.get(root) === current) pluginsByRoot.delete(root);
  };
}

/** 不指定预设时返回该工程可发现的目录。执行扫描时始终传入实际 projectRoot 和 profile。 */
export function getRules({ projectRoot = process.cwd(), profile } = {}) {
  const external = pluginsByRoot.size && pluginsByRoot.get(realpathSync(projectRoot));
  const rules = [...BUILT_IN_RULES, ...(external ? external.values() : [])];
  return profile ? rules.filter(rule => ruleEnabledForProfile(rule, profile)) : rules;
}

/** 用 rules.json 覆盖实现内的重复元数据，确保过滤、报表和 MCP 口径一致。 */
export function normalizeIssue(issue) {
  const metadata = METADATA_BY_ID.get(issue.rule);
  if (!metadata) return issue;
  const inferred = inferMeta(metadata.category);
  return {
    ...issue,
    category: metadata.category,
    severity: issue.manualReview === true ? "review" : metadata.severity,
    layer: metadata.layer ?? inferred.layer,
    vendor: metadata.vendor ?? issue.vendor ?? inferred.vendor,
  };
}

/** 按 ID 查找规则 */
export function getRuleById(id, options) {
  return getRules(options).find((r) => r.id === id);
}

/** 兼容：直接 default 导出全部规则数组 */
export default getRules;
