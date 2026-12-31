import { readFileSync, readdirSync, existsSync, realpathSync, lstatSync, statSync, accessSync, constants } from "node:fs";
import { join, relative, resolve, isAbsolute, sep } from "node:path";
import { parseArgs } from "node:util";
import core from "./task-observability.cjs";
import projectScope from "./project-scope.cjs";
import taskIntent from "./task-intent.cjs";
import resultCore from "./integration-result.cjs";
import { GATEWAY_PATH } from "./task-gateway.mjs";
import { TASK_OPTIONS, STATUS_OPTIONS } from "./cli-catalog.mjs";
import { resolveProjectProfile, supportsSkill, getProfile } from "../standards/profiles-loader.mjs";
import { getRules } from "../scanner/rules/index.mjs";
import { sourceExtensions } from "../scanner/engine.mjs";
import { createProjectBoundary } from "../scanner/project-boundary.mjs";
import { parseVueSfc } from "../scanner/sfc-parser.mjs";
import { themeEvidencePaths } from "../scanner/theme-entry.mjs";
import { integrationCheckStatus } from "../scanner/integration.mjs";

const root = resolve(import.meta.dirname, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const POLICY = {
  domainKeywords: ["UI", "Vue", "前端", "样式", "美化", "beautify", "界面", "交互", "布局", "排版", "间距", "滚动", "颜色", "视觉", "主题", "暗色", "深色", "Element Plus", "控件", "按钮", "表格", "表单", "showColon", "BaseForm", "BaseQuery"],
  domainExtensions: [".vue", ".scss", ".css"], negativeKeywords: ["写诗", "诗歌", "旅游", "旅行", "天气", "做饭"],
  baselineRules: ["R001", "R006", "R043"], baselineChecks: ["scan"], minimumScore: 1, minimumMargin: 1,
  unsupportedIntents: ["生成图像", "生成图片", "Figma设计稿导出"],
};
const TRIGGERS = JSON.parse(readFileSync(join(root, "bin/task-triggers.json"), "utf8"));

function catalogFiles(dir, result = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith("_")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) catalogFiles(full, result);
    else if (entry.name === "SKILL.md") result.push(full);
  }
  return result;
}

export function taskCatalog({ profile, projectRoot } = {}) {
  const rules = getRules({ profile: profile?.id, projectRoot });
  const packageRoot = realpathSync(root);
  return catalogFiles(join(root, "skills")).flatMap((file) => {
    const id = relative(join(root, "skills"), file).replace(/\\/g, "/").replace(/\/SKILL\.md$/, "");
    if (!supportsSkill(profile, id)) return [];
    const resourcePath = realpathSync(file);
    if (!resourcePath.startsWith(packageRoot + sep) || !statSync(resourcePath).isFile()) throw new Error(`${id}: canonical Skill 不在当前包内`);
    const content = readFileSync(resourcePath, "utf8");
    const metadata = skillMetadata(content, id);
    const routing = Array.isArray(TRIGGERS[id]) ? { triggers: TRIGGERS[id] } : TRIGGERS[id] || {};
    return { id, name: metadata.name, path: `node_modules/${pkg.name}/skills/${id}/SKILL.md`, resourcePath, description: metadata.description, triggers: routing.triggers || [], intentPatterns: routing.intentPatterns || [], refines: routing.refines || [], rules: rules.filter((rule) => rule.skills?.includes(id)).map((rule) => rule.id), checks: ["scan"], status: "enabled" };
  });
}

function skillMetadata(content, id) {
  const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || "";
  const descriptionField = frontmatter.match(/^description:\s*([^\r\n]*)(?:\r?\n|$)/m);
  let description = descriptionField?.[1]?.trim() || "";
  if (["|", ">"].includes(description)) {
    const lines = [];
    for (const line of frontmatter.slice(descriptionField.index + descriptionField[0].length).split(/\r?\n/)) {
      if (line.trim() && !/^\s+/.test(line)) break;
      if (line.trim()) lines.push(line.trim());
    }
    description = lines.join(" ");
  } else if (description.startsWith('"') && description.endsWith('"')) description = JSON.parse(description);
  else if (description.startsWith("'") && description.endsWith("'")) description = description.slice(1, -1);
  const name = content.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (!name || !description) throw new Error(`${id}: canonical Skill 缺少中文名称或用途描述`);
  return { name, description };
}

// A complete SFC reparse can confirm that the last matching block was removed.
// Never let a disabled rule, a filtered error, an exemption or a fast parse
// supersede an earlier finding. The core also requires the same file and step.
function verifiedAbsences(record) {
  const summary = record.summary;
  if (!record.checkedSnapshot?.complete || record.changedDuringCheck || !summary?.files || summary.exemptFiles !== 0) return null;
  const parsed = summary.parsing;
  if (parsed?.used?.sfc !== summary.files || parsed.errors?.length || parsed.unresolvedStyles) return null;
  if (!Array.isArray(summary.rules) || record.checkedFiles?.length !== summary.files || !record.checkedFiles.every(file => file.path.endsWith(".vue"))) return null;
  return new Set(summary.rules.filter(rule => rule.calls === 0 && !rule.skippedTemplates).map(rule => rule.id));
}

// Browser-only inputs are references, never scan coverage or writable targets.
// The metadata ledger stores at most 50 array entries. Reject larger selections
// up front instead of accepting evidence that cannot be rechecked in full.
export function browserSources(root, sources) {
  if (sources === undefined) return;
  if (!Array.isArray(sources) || sources.length > 50) throw new Error("sources 请提供最多 50 个项目内源码文件");
  if (!sources.length) return;
  const boundary = createProjectBoundary(root);
  const targets = [...new Set(sources.map(source => typeof source === "string" ? source.replace(/^\.\//, "") : source))];
  for (const source of targets) {
    if (typeof source !== "string" || source !== source.trim() || source.length > 900
      || /[:\\\x00-\x1f]/.test(source) || !/\.(?:vue|[cm]?[jt]s|[jt]sx|css|scss|sass|less|styl)$/i.test(source)
      || /(?:^|[._/-])(?:credentials?|secrets?|private[-_]?key|api[-_]?key|passwords?|tokens?)(?:$|[._/-])/i.test(source)) {
      throw new Error("sources 只接受非敏感的项目相对源码路径");
    }
    let current = root;
    for (const part of source.split("/")) {
      if (!part || part.startsWith(".") || /^(?:node_modules|dist|coverage|build|target)$/i.test(part)) {
        throw new Error("sources 不接受越界、隐藏目录、依赖或构建产物");
      }
      current = join(current, part);
      const info = lstatSync(current, { throwIfNoEntry: false });
      if (!info || info.isSymbolicLink()) throw new Error("sources 不能包含符号链接或缺失路径");
    }
    if (!statSync(current).isFile() || !boundary.includes(current)) throw new Error("sources 只能指定当前工程的普通源码文件");
  }
  const snapshot = core.captureSnapshot({ projectRoot: root, targets });
  if (!snapshot.complete || snapshot.files.length !== targets.length) throw new Error("sources 源码采样不完整，请核对路径和文件大小");
  return { files: targets.sort(), sha256: snapshot.sha256 };
}

export function browserSourcesFresh(evidence, root) {
  if (!evidence) return true;
  try { return Boolean(evidence.sha256) && browserSources(root, evidence.files)?.sha256 === evidence.sha256; }
  catch { return false; }
}

export function taskOptions(projectRoot, extra = {}) {
  const actualRoot = realpathSync(resolve(projectRoot));
  const callbacks = new Map(getRules({ projectRoot: actualRoot }).map(rule => [rule.id, rule]));
  const blockKinds = new Map();
  return { projectRoot: actualRoot, packageName: pkg.name, packageVersion: pkg.version, storageDir: ".wl-skills/state/ui/runs",
    verifiedAbsences,
    recordFresh(record) { return browserSourcesFresh(record.summary?.sourceEvidence, actualRoot); },
    // Both names run the same scanner. Let the ledger compare per-rule file
    // coverage across transports, keeping the real invocation names in history.
    currentToolKey(record) {
      const group = { scan: "scan", wl_ui_scan: "scan", fix: "fix", wl_ui_fix_dry_run: "fix" }[record.tool];
      if (!group) return null;
      const targets = record.targets.map(file => relative(actualRoot, resolve(actualRoot, file)) || ".");
      return JSON.stringify([group, record.summary?.profile, targets]);
    },
    ruleFiles: projectEvidencePaths(actualRoot, ["standards/rules.json", "standards/profiles.json", "bin/task-triggers.json",
      "bin/task-integration.mjs", "bin/browser.mjs", "bin/browser-layout.mjs", "scanner/index.mjs", "scanner/fix.mjs", "scanner/engine.mjs", "scanner/sfc-parser.mjs", "scanner/style-dependencies.mjs", "scanner/rules", "scanner/theme-entry.mjs", "scanner/theme-policy.mjs", "scanner/theme-ownership.mjs", "scanner/integration.mjs", "scanner/theme-colors.mjs", "dist/theme-ids.json", "dist/themes"].map(file => join(root, file))),
    configFiles: projectEvidencePaths(actualRoot, ["package.json", ".wl-skills/config.json", ".wl-ui-profile.json", ".wl-skills/state/ui/manifest.json", ".wl-skills-ui-manifest.json", ".wl-exempt.json"].map((rel) => join(actualRoot, rel)).concat(themeEvidencePaths(actualRoot))),
    scopeFileRelevant(file, plan) {
      if (plan.targets.some(target => resolve(actualRoot, target) === resolve(actualRoot, file))) return true;
      const rules = (plan.decision?.requiredRules || []).map(id => callbacks.get(id)).filter(Boolean);
      return sourceExtensions(rules).some(extension => file.endsWith(extension)) && !/\.d\.[cm]?ts$/.test(file);
    },
    scopeRuleRelevant(file, id) {
      const rule = callbacks.get(id);
      if (!rule) return true;
      if (!file.endsWith(".vue")) return Boolean(rule.sourceExtensions?.some(extension => file.endsWith(extension))) && !/\.d\.[cm]?ts$/.test(file);
      if (rule.check || rule.checkSource) return true;
      if (!blockKinds.has(file)) {
        const source = targetText(actualRoot, file);
        if (source === null) return true;
        const parsed = parseVueSfc(source, { mode: "fast" });
        blockKinds.set(file, { script: parsed.scripts.length > 0, style: parsed.styles.length > 0 ||
          parsed.scripts.some(({ text }) => /\bimport\b[^;]*\.(?:css|s[ac]ss)\b/i.test(text)) });
      }
      const kinds = blockKinds.get(file);
      return Boolean(rule.checkScript && kinds.script || rule.checkStyle && kinds.style);
    },
    pendingVerificationForDisplay(tools) {
      const pending = new Set(tools.flatMap(tool => tool.checks.filter(check => check.status === "unverified").map(check => check.id)));
      if (pending.has("R046")) pending.delete("R046-style-impact");
      return [...pending];
    }, ...extra };
}

// 路由只看调用方指定的小文件，不递归、不加载项目编译器，也不以推断代替实际检查。
function targetText(root, file, budget = 512 * 1024) {
  try {
    const actual = realpathSync(resolve(root, file));
    const local = evidenceRelative(root, actual);
    if (!local || /(?:^|\/)(?:node_modules|\.git|dist|\.wl-skills)(?:\/|$)/.test(local)) return null;
    const stat = statSync(actual);
    if (!stat.isFile() || stat.size > budget) return null;
    return readFileSync(actual, "utf8").replace(/<!--[\s\S]*?-->/g, "");
  } catch { return null; }
}

function supplementChecks(decision, opts, enabled) {
  if (!decision.action?.checksAllowed || !["matched", "baseline"].includes(decision.status)) return;
  const add = (rule, reason) => {
    if (!enabled.has(rule) || decision.requiredRules.includes(rule)) return;
    decision.requiredRules.push(rule);
    decision.reasons.push(reason + "，补查 " + rule);
  };
  if (decision.requiredRules.every(id => decision.baselineRules.includes(id))) {
    for (const file of opts.targets.slice(0, 16)) {
      if (!/\.(?:vue|css|scss)$/.test(file)) continue;
      const source = targetText(opts.projectRoot, file);
      if (!source) continue;
      const page = file.endsWith(".vue") ? parseVueSfc(source, { mode: "fast" }) : null;
      const template = page?.template.text || "";
      const styles = (page ? page.styles.map(({ text }) => text).join("\n") : source).replace(/\/\*[\s\S]*?\*\//g, "");
      if (/<el-?(?:date|time)-?picker\b/i.test(template) || /\.el-(?:date|date-range|month-range)-picker\b/.test(styles)) {
        add("R042", "目标文件包含日期控件或日历面板样式");
      } else if (page?.styles.some(block => block.src || /@(?:use|forward|import)\b/.test(block.text)) ||
        page?.scripts.some(block => /\bimport\b[^;]*\.(?:css|s[ac]ss)\b/i.test(block.text))) {
        add("R042", "目标页面引入了外部样式");
      }
      if ((template.match(/<el-?table(?=[\s/>])/gi) || []).length > 1 ||
        /<jh-?drag-?row\b/i.test(template) && /<(?:base-?table|ag-?grid-?vue3?)\b/i.test(template)) {
        add("R046", "目标页面包含多表格或分屏网格");
      }
    }
    if (decision.requiredRules.every(id => decision.baselineRules.includes(id))) {
      decision.reasons.push("仅计划通用检查，未覆盖具体故障。请补充页面路径、控件或复现现象");
    }
    decision.reason = decision.reasons.join("；");
  }
}

function projectEvidencePaths(projectRoot, candidates) {
  return candidates.filter((candidate) => existsSync(candidate)).map((candidate) => projectEvidencePath(projectRoot, candidate)).filter(Boolean);
}

function evidenceRelative(projectRoot, target) {
  const value = relative(projectRoot, target);
  return value && value !== ".." && !value.startsWith("../") && !value.startsWith("..\\") && !isAbsolute(value) ? value.replace(/\\/g, "/") : null;
}

function projectEvidencePath(projectRoot, candidate) {
  const physical = realpathSync(candidate);
  const local = evidenceRelative(projectRoot, physical);
  if (local) return local;
  const dependency = join(projectRoot, "node_modules", pkg.name);
  if (!existsSync(dependency)) return null;
  const internal = evidenceRelative(realpathSync(dependency), physical);
  // The shared reader still verifies package identity and its own realpath boundary.
  return internal ? `node_modules/${pkg.name}/${internal}` : null;
}

function outsideVisualScope(input, evidence) {
  const text = evidence.activeText;
  const excluded = evidence.excluded.some(part => part.kind === "prohibited"
    && /(?:检查|扫描|校验|验证|审计|审查|应用|执行|运行|跳过|使用|调用)\s*(?:任何|所有|项目|这个|本项目的)?\s*(?:UI\b|wl-ui\b|样式|视觉|界面规范)|(?:UI|视觉|样式)(?:检查|扫描|校验)/iu.test(part.text));
  if (excluded) return true;
  if (input.skill) return false;
  if (/^(?:本次|这次)?只(?:做|改|处理)后端$/u.test(text)) return true;
  // IDE 附带的 Vue 路径不能把平台操作变成样式检查。页面本身的问题仍然适用。
  const platform = /(?:查询|查看|创建|新建|新增|删除|同步|建个|调整|批量建|修改|列出|检查|查一下|看下|先查|只查|只看|分配|授权|查)[^，。；\n]{0,24}(?:菜单|字典|角色|权限|审批流)/u.test(text);
  return platform && !/(?:样式|布局|视觉|滚动|宽度|高度|留白|外观|页面|界面|配色|颜色|主题|弹窗|控件|表单|表格|按钮|对齐|切换|空白|边距|字号|字体|图标|边框|CSS|UI\b)/iu.test(text.replace(/(?:不(?:要|用)?|别)(?:动|改|检查|调整)(?:前端|页面|样式|UI)/gu, ""));
}

function incompatibleSkill(input, profile, active) {
  if (!profile) return null;
  const match = taskIntent.phraseMatcher(active);
  return Object.entries(TRIGGERS).find(([id, routing]) => {
    if (supportsSkill(profile, id)) return false;
    if (input.skill) return input.skill === id;
    // 项目专用技能与其他体系共用“表单、主题”等意图，不能据此判定另一体系缺能力。
    if (id.startsWith("projects/") || profile.skills) return false;
    return routing.triggers.some(match) ||
      routing.intentPatterns?.some(pattern => new RegExp(pattern, "iu").test(active));
  })?.[0];
}

export function decideTask(input) {
  const profile = input.profile && getProfile(input.profile);
  if (input.profile && !profile) throw new Error(`未知 UI profile：${input.profile}`);
  const evidence = taskIntent.analyzeTask(input.task);
  const active = evidence.activeText;
  if (outsideVisualScope(input, evidence)) {
    const result = core.evaluateTask({ task: input.task, catalog: [] });
    const reason = "本次范围不包含 UI 检查，未选择样式规则。";
    const action = { ...result.action, checksAllowed: false };
    return { ...result, status: "not-applicable", applicable: false, ready: false, action,
      taskEvidence: { ...evidence, action }, reason, reasons: [reason], missingInputs: [] };
  }
  const unavailable = incompatibleSkill(input, profile, active);
  if (unavailable) {
    const decision = core.evaluateTask({ ...input, catalog: [], policy: POLICY });
    const reason = `UI 预设 ${profile.id} 未启用 ${unavailable}，请核对目标工程与实际组件后再选择预设`;
    return { ...capabilityGap(decision, reason), baselineRules: [], requiredRules: [], requiredChecks: [],
      action: { ...decision.action, checksAllowed: false },
      gaps: [{ reason, suggestion: "用 wl-ui profiles 查看支持的组件组合，保留当前预设时请改用项目已支持的组件" }] };
  }
  const declared = taskCatalog({ profile, projectRoot: input.projectRoot })
    .filter(skill => profile || !skill.id.startsWith("projects/"));
  const policy = profile?.mode === "audit"
    ? { ...POLICY, baselineRules: [...new Set(declared.flatMap(skill => skill.rules))] }
    : POLICY;
  const catalog = scopedCatalog(declared, active);
  const explicit = input.skill && catalog.find((skill) => skill.id === input.skill);
  const signals = Array.isArray(input.context?.signals) ? input.context.signals : [];
  const selectedInput = explicit ? { ...input, context: { ...input.context, domainRelevant: true, signals: [...signals, explicit.id] }, catalog: [{ ...explicit, triggers: [], contexts: [explicit.id] }] } : { ...input, catalog };
  let decision = core.evaluateTask({ ...selectedInput, policy });
  if (explicit) {
    const reason = `显式选择 ${explicit.name}（${explicit.id}）；动作许可仍依据原始任务判定`;
    decision = { ...decision, selectionEvidence: "explicit-skill-id", reasons: [reason], reason };
  }
  const clauseSkills = independentClauseSkills(declared, catalog, active);
  if (!input.skill && (clauseSkills.length > 1 || decision.candidates.length > 1 && /并|同时|以及|分别|和|及|、|，|；/.test(active))) {
    const reason = "任务包含多个独立的视觉能力，请明确本次阶段或按能力分别执行并复用同一 runId";
    decision = { ...decision, status: "ambiguous", selectedSkills: [], skillDetails: [], requiredFiles: [], requiredChecks: [...policy.baselineChecks], requiredRules: [...policy.baselineRules], reasons: [reason], reason, independentSkills: [...new Set([...decision.candidates.map((skill) => skill.id), ...clauseSkills])] };
  }
  if (input.skill && !catalog.some((skill) => skill.id === input.skill)) return capabilityGap(decision, `本包未发布专项 Skill：${input.skill}`);
  if (POLICY.unsupportedIntents.some((intent) => taskIntent.phraseMatches(input.task, intent))) return capabilityGap(decision, "本包没有图像生成或设计稿导出的执行器");
  if (decision.action?.checksAllowed && decision.applicable && ["matched", "baseline"].includes(decision.status)) {
    // 入口由 check / wl_ui_check 取证。普通颜色或字体任务只要求源文件扫描。
    const themeEntry = decision.selectedSkills.includes("runtime/design-tokens") &&
      /installDesignSystem|installPlatformTheme|企业主题|平台换肤|联邦主题|业务越权改色|组件库令牌|基座换肤|多品牌并行|容器换肤|主题(?:隔离|装载|锁|入口|接入|冲突)|(?:原生|默认|品牌)主题|切换.{0,8}设计体系/i.test(active);
    decision.requiredChecks = [...new Set([...decision.requiredChecks, ...(themeEntry ? ["I001"] : []), ...submissionChecks(active)])];
  }
  return decision;
}

// Separate an explicit rejection from an unknown write outcome. A request for
// confirmation-loss recovery alone must never suggest resubmitting the form.
function submissionChecks(active) {
  const requested = active.replace(/(?:忽略|跳过|无需核对)[^，,。；;\n]*/g, "")
    .replace(/(?:重试|重新提交|重新保存|回填|回读|重新读取|回查)(?:按钮|链接|提示|图标)?的?(?:样式|布局|颜色|对齐|宽度|高度|位置|大小|字号|文案|间距)/g, "");
  if (/(?:仅|只)(?:做|执行|运行)?静态/.test(requested)) return [];
  const lost = /checkUncertainSubmission/i.test(requested)
    || /(?:表单|提交|保存|写入|更新)/.test(requested)
      && /(?:确认|回执|响应|应答)(?:丢失|缺失|中断|超时|未收到)|未收到(?:原始|写入|保存|提交)?(?:确认|回执|响应)|(?:保存|提交|写入)(?:结果)?(?:超时|未知|不明|待核对|不确定)|断网|断连/.test(requested)
      && /草稿|回读|回查|重新读取|只读|防重|禁用|重复(?:提交|保存|写入)|重试|核对|恢复/.test(requested);
  const rejection = /(?:保存|提交)(?:请求)?(?:被拒绝|明确拒绝)|(?:明确|服务端?)拒绝|checkSubmission/i.test(requested)
    || /(?:保存|提交)失败后?(?:手动)?重试(?:和|、|及|，|,|同时)/.test(requested);
  const recovery = rejection || !lost && (/(?:保存|提交)(?:请求)?(?:失败|出错|异常)|(?:表单|编辑)(?:提交|保存)(?:流程|恢复)/.test(requested)
    || /(?:表单|编辑)[^。；;\n]{0,16}(?:提交|保存)/.test(requested) && /异常恢复|失败恢复/.test(requested));
  const checks = [];
  if (recovery && /重试|重新提交|重新保存|保留草稿|草稿保留|回填|异常恢复|失败恢复|checkSubmission/i.test(requested)) {
    checks.push("browser-submission");
  }
  if (lost) checks.push("browser-uncertain-submission");
  return checks;
}

function independentClauseSkills(declared, routed, active) {
  const refined = new Set(routed.filter((skill) => !skill.triggers.length).map((skill) => skill.id));
  const clauses = active.split(/，|；|(?:并且|同时|然后|并|以及)(?=\s*(?:请|再|另外|调整|修复|检查|审计|统一|迁移|扫描|整理))/);
  return [...new Set(clauses.flatMap((task) => {
    const selected = core.evaluateTask({ task, catalog: scopedCatalog(declared, task), policy: POLICY }).selectedSkills;
    // 后一句“检查封装表格”仍可指前一句的 BaseTable；只有明确另一对象
    // 才把已由上层能力覆盖的通用控件重新视为独立阶段。
    return selected.filter((id) => !refined.has(id) || /另一个|另一(?:个|张|处|份|套)|其他|别的|另外的/.test(task));
  }))];
}

function scopedCatalog(catalog, task) {
  const matched = catalog.map((skill) => ({ ...skill, triggers: [...new Set([...skill.triggers, ...skill.intentPatterns.flatMap((pattern) => task.match(new RegExp(pattern, "gi")) || [])])] }));
  const match = taskIntent.phraseMatcher(task);
  const refinements = new Set(matched.filter((skill) => skill.triggers.some(match)).flatMap((skill) => skill.refines));
  // “日历弹窗”指向日期控件的面板。另有独立弹窗或显式 el-dialog 时保留两个候选。
  const otherObjects = task.replace(/(?:日历|日期选择器|时间选择器|日期范围|时间范围|日期控件|日期|el-date-picker)\s*的?\s*(?:弹窗|对话框)/gi, "");
  if (otherObjects !== task && !/弹窗|对话框|\bdialog\b/i.test(otherObjects)) {
    refinements.add("element/el-dialog");
  }
  // 「表格高度污染」里的表格是故障对象。保留单独要求的表格规范任务。
  if (/(?:表格|el-table)[^，。；;\n]{0,6}(?:高度污染|高度链)/i.test(task)
    && !/对齐|居中|空态|空状态|操作列|选择列|分页|另一个表格|另一张表格/.test(task)) {
    refinements.add("element/el-table");
  }
  return matched.map((skill) => refinements.has(skill.id) ? { ...skill, triggers: [] } : skill);
}

function capabilityGap(decision, reason) {
  return { ...decision, routingStatus: decision.status, status: "gap", applicable: true, ready: false, selectedSkills: [], skillDetails: [], requiredFiles: [], reasons: [...decision.reasons, reason], reason, gaps: [{ reason, suggestion: "提交本包专项技能/执行器提案并审阅验证，不自动修改技能或安装兄弟包" }] };
}

export function runTaskAction(action, input = {}) {
  const resolved = projectScope.resolveScope({ projectRoot: input.projectRoot || process.env.WL_PROJECT_ROOT || process.cwd(), packageName: pkg.name, targets: input.targets || [] });
  if (input.eventId !== undefined) {
    if (action !== "status") throw new Error("eventId 仅用于 status 读取单条历史记录。");
    return core.readEvent({ projectRoot: resolved.projectRoot, packageName: pkg.name, runId: input.runId, eventId: input.eventId });
  }
  const opts = taskOptions(resolved.projectRoot, { runId: input.runId, targets: resolved.targets });
  if (action === "status") return taskResultReadiness(core.readStatus(opts), opts);
  if (action === "doctor-host") return hostDiagnostic({ ...opts, host: input.host || "unknown" });
  if (resolved.scope.status !== "applicable") return taskResultReadiness(core.attachNotice(projectScope.excludedDecision(resolved.scope), opts), opts);
  const { profile, source: profileSource } = resolveProjectProfile({ projectRoot: opts.projectRoot, profile: input.profile });
  const routed = decideTask({ projectRoot: opts.projectRoot, profile: profile.id, task: input.task || "", targets: opts.targets, skill: input.skill, context: input.context });
  const applicable = getRules({ projectRoot: opts.projectRoot, profile: profile.id });
  const enabled = new Set(applicable.map((rule) => rule.id));
  const decision = { ...routed, scope: resolved.scope, profile: profile.id, profileSource, applicableConstraints: routed.applicable === true ? [...enabled] : [] };
  decision.baselineRules = decision.baselineRules.filter((id) => enabled.has(id));
  decision.requiredRules = decision.requiredRules.filter((id) => enabled.has(id));
  if (profile.mode === "audit" && decision.requiredRules.length) {
    decision.reasons.push(`${profile.id} 按项目组件执行静态检查。亮暗主题、实际布局与交互需打开页面验证`);
    decision.reason = decision.reasons.join("；");
  } else if (!input.skill) supplementChecks(decision, opts, enabled);
  const selectedRules = applicable.filter((rule) => decision.requiredRules.includes(rule.id));
  decision.requiredFiles = [...new Set([...decision.requiredFiles, ...selectedRules.flatMap(rule => (rule.references || []).map(file => `node_modules/${pkg.name}/${file}`))])];
  decision.ruleDetails = selectedRules.map((rule) => ({ id: rule.id, name: rule.title, source: `node_modules/${pkg.name}/${rule.references?.[0] || "standards/rules.json"}` }));
  assetReadiness(decision, opts.projectRoot);
  if (action !== "task") return taskResultReadiness(core.attachNotice(decision, opts), opts);
  const record = core.startTask({ ...opts, task: input.task || "", decision });
  return taskResultReadiness(core.attachNotice({ ...record.decision, ...record }, opts), opts);
}

function taskResultReadiness(result, opts) {
  const effective = resultCore.projectResult(result, opts, { packageName: pkg.name, packageVersion: pkg.version }).integration;
  const review = browserReview(result);
  return { ...result, ...(review && { browserReview: review }), ready: effective.scope?.status === "applicable" && effective.ready === true };
}

// Persist only these fixed names. Other keys and all sampled values stay in the test process.
export const journeyFields = Object.freeze({
  filter: { label: "筛选条件", pattern: /筛选|过滤条件|查询条件|搜索条件|\bfilter\b/i },
  page: { label: "页码", pattern: /页码|当前页数|\bpage\b/i },
  selected: { label: "选中行", pattern: /选中行|已选行|行选中|勾选行|选中状态|\bselected\b/i },
  draft: { label: "草稿", pattern: /草稿|\bdraft\b/i },
  sort: { label: "排序", pattern: /排序|\bsort\b/i },
});

// A passing button or layout check alone cannot establish an explicitly requested page round trip.
function journeyPrompt(text, sample) {
  const navigation = /跨页(?:面)?(?:交互|往返|跳转|返回)|(?:列表|详情|页面|菜单)(?:页)?往返|(?:详情|切换菜单|切换页面|菜单切换)(?:(?!接口|API|请求|响应)[^。；;\n]){0,18}(?:返回|切回|回到|回来)|(?:返回|回到)(?:原)?列表(?:页|后|时)/i;
  if (!navigation.test(text)) return;
  const requested = text.replace(/(?:忽略|跳过|无需核对)[^，,。；;\n]*/g, "")
    .replace(/(?:筛选|页码|选中行|草稿|排序)(?:栏|框|按钮|控件|图标)?(?:样式|布局|颜色|对齐|宽度|高度|位置|大小)/g, "");
  const missingStateKeys = Object.keys(journeyFields).filter(key =>
    journeyFields[key].pattern.test(requested) && !sample?.keys.has(key));
  const call = sample ? "请在 checkJourney 中" : "用 @agile-team/wl-skills-ui/browser 的 checkJourney 确认进入、返回和布局，";
  if (missingStateKeys.length) {
    const names = missingStateKeys.map(key => journeyFields[key].label + "（" + key + "）").join("、");
    return { missingStateKeys, message: call + "用 state 补验" + names };
  }
  if (/保留状态|状态恢复/.test(requested) && !sample?.withState) return { message: call + "用 state 读取需保留的值" };
  if (!sample) return { message: "用 @agile-team/wl-skills-ui/browser 的 checkJourney 确认进入、返回和布局" };
}

function browserPrompt(decision, sample, submitted = new Set()) {
  const journey = journeyPrompt(decision.taskEvidence?.activeText || "", sample);
  const missing = id => decision.requiredChecks?.includes(id) && !submitted.has(id);
  const work = [];
  if (missing("browser-submission")) work.push("checkSubmission 核对校验拦截、提交锁、明确拒绝后的草稿保留和手动重试");
  if (missing("browser-uncertain-submission")) work.push("checkUncertainSubmission 核对确认丢失后锁定提交、保留草稿和只读回查");
  if (!work.length) return journey;
  const message = "在隔离的浏览器测试里用 @agile-team/wl-skills-ui/browser 的 " + work.join("，用 ");
  return { ...journey, message: journey ? journey.message + "。" + message : message };
}

function browserReview(result) {
  const browser = entry => /^browser-(layout|interaction|journey|(?:uncertain-)?submission)\//.test(entry.tool);
  const active = new Set(result.taskSteps?.map(step => step.planEventId));
  if (result.records && result.taskSteps) {
    const finished = new Set(result.records.filter(entry => entry.kind === "tool-finished").map(entry => entry.executionId));
    if (result.records.some(entry => entry.kind === "tool-started" && active.has(entry.planEventId)
      && browser(entry) && !finished.has(entry.eventId))) {
      return { status: "unverified", message: "浏览器检查尚无完整回执，等待本次结果" };
    }
  }
  const tools = result.tools?.filter(browser) || [];
  const plans = result.records?.filter(record => record.kind === "task-decision" && active.has(record.eventId));
  if (tools.length) {
    const passed = tools.filter(tool => tool.validationStatus === "passed").length;
    const layouts = tools.filter(tool => tool.tool.startsWith("browser-layout/")).length;
    const interactions = tools.filter(tool => tool.tool.startsWith("browser-interaction/")).length;
    const trips = tools.filter(tool => tool.tool.startsWith("browser-journey/"));
    const journeys = trips.length;
    const withState = trips.filter(tool => tool.summary?.stateFields > 0).length;
    const sampled = new Map();
    for (const trip of trips) {
      const sample = sampled.get(trip.planEventId) || { keys: new Set(), withState: false };
      sample.withState ||= trip.summary?.stateFields > 0;
      for (const key of trip.summary?.stateKeys || []) sample.keys.add(key);
      sampled.set(trip.planEventId, sample);
    }
    const submissions = tools.filter(tool => /^browser-(?:uncertain-)?submission\//.test(tool.tool));
    const uncertainSubmissions = submissions.filter(tool => tool.tool.startsWith("browser-uncertain-submission/")).length;
    const submitted = new Map();
    for (const tool of submissions) {
      const kinds = submitted.get(tool.planEventId) || new Set();
      kinds.add(tool.tool.split("/")[0]);
      submitted.set(tool.planEventId, kinds);
    }
    const pending = plans?.map(record => browserPrompt(record.decision, sampled.get(record.eventId), submitted.get(record.eventId)))
      .find(Boolean);
    const failures = tools.filter(tool => tool.validationStatus === "failed");
    const status = result.stale ? "stale" : failures.length ? "failed"
      : passed === tools.length && !result.executionOrderUnverified && !pending ? "passed" : "unverified";
    const issue = failures[0] || tools.find(tool => tool.validationStatus !== "passed");
    const reason = issue?.checks.find(check => check.status !== "passed")?.reason;
    const counts = [layouts && `布局 ${layouts} 项`, interactions && `交互 ${interactions} 项`,
      submissions.length && `表单提交 ${submissions.length} 项`, journeys && `跨页 ${journeys} 项，其中 ${withState} 项核对页面状态`].filter(Boolean).join("，");
    const hint = issue ? `。请复查「${issue.tool.split("/")[1]}」，${reason || "源文件或采样范围有变化"}`
      : result.executionOrderUnverified ? "。同名检查执行顺序不明确，请依次复查"
      : pending ? "。" + pending.message : "，仅覆盖已采样的状态";
    const headline = status === "failed" ? `浏览器检查失败，${failures.length}/${tools.length} 个场景未通过`
      : status === "unverified" ? `浏览器待补验，共 ${tools.length} 个场景`
      : `浏览器检查通过 ${passed}/${tools.length} 个场景`;
    return { status, scenarios: tools.length, passed, layouts, interactions, submissions: submissions.length, journeys, withState,
      ...(uncertainSubmissions && { uncertainSubmissions, businessOutcome: "unknown" }),
      ...(pending?.missingStateKeys && { missingStateKeys: pending.missingStateKeys }), message: result.stale
      ? "浏览器回执关联的任务已过期，请核对变更后重测"
      : `${headline}（${counts}）${hint}` + (uncertainSubmissions ? "。确认丢失场景中原写入结果仍待核对" : "") };
  }
  const decision = result.decision || result;
  if (!decision.applicable || !decision.action?.checksAllowed) return;
  const text = decision.taskEvidence?.activeText || "";
  const prompt = plans?.map(record => browserPrompt(record.decision)).find(Boolean) || browserPrompt(decision);
  if (prompt) return { status: "unverified", ...prompt, message: "静态检查未验证操作结果。" + prompt.message };
  if (/滚动|切换菜单|菜单返回|长屏|布局|高度污染|高度链|KeepAlive/i.test(text)) {
    return { status: "unverified", message: "静态检查不含布局实测。可在项目浏览器测试中用 @agile-team/wl-skills-ui/browser 的 checkLayout 关联本次 runId" };
  }
  if (/弹窗|抽屉|弹层|保存失败|提交锁|重复提交|重试|翻页|表格回填/.test(text)) {
    return { status: "unverified", message: "静态检查未验证操作结果。可在项目浏览器测试中用 @agile-team/wl-skills-ui/browser 的 checkInteraction 实测控件状态变化" };
  }
  if (/亮暗|主题|暗色|深色|日历|日期选择器|时间选择器|窄屏/.test(text)) {
    return { status: "unverified", message: "静态检查未验证页面效果，请在实际组件上复现并记录主题、窗口与交互结果" };
  }
}

function hostDiagnostic(opts) {
  const packagePath = `node_modules/${pkg.name}`;
  // Use the published route inventory so a missing file does not disappear from the scan.
  const { profile } = resolveProjectProfile(opts);
  const skillPaths = [`${packagePath}/SKILL.md`, ...Object.keys(TRIGGERS).filter(id => supportsSkill(profile, id)).map(id => `${packagePath}/skills/${id}/SKILL.md`)];
  return core.doctorHost({ ...opts, gatewayPath: GATEWAY_PATH, skillPaths });
}

function assetReadiness(decision, projectRoot) {
  if (decision.applicable !== true) return;
  const required = [...decision.requiredFiles, `node_modules/${pkg.name}/SKILL.md`, `node_modules/${pkg.name}/standards/rules.json`];
  const missing = required.filter((rel) => !isReadableAsset(join(projectRoot, rel)));
  decision.ready = decision.ready !== false && missing.length === 0;
  decision.missingInputs = missing;
  if (missing.length) {
    decision.routingStatus ||= decision.status;
    decision.status = "gap";
    decision.reasons.push("本包所需 canonical Skill/规则入口未安装到目标项目");
    decision.reason = decision.reasons.join("；");
    decision.gaps.push({ reason: "本包所需 canonical Skill/规则入口未安装到目标项目", paths: missing, suggestion: "安装/更新本包项目依赖及本包入口后重新判定；不需要安装兄弟包" });
  }
}

function isReadableAsset(file) {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.R_OK);
    return true;
  } catch { return false; }
}

export function taskCli(action, args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: action === "status" ? STATUS_OPTIONS : TASK_OPTIONS });
  const result = runTaskAction(action, { projectRoot: values.project, task: values.text || positionals.join(" "), targets: values.target, runId: values["run-id"], eventId: values["event-id"], host: values.host, profile: values.profile, skill: values.skill });
  if (values.json) console.log(JSON.stringify(result));
  else if (action === "doctor-host") console.log(core.formatHostDiagnostic(result));
  else {
    console.log(action === "status" ? core.formatStatus(result) : `${core.formatDecision(result)}${result.runId ? `\nrunId: ${result.runId}` : ""}`);
    if (result.browserReview) console.log(result.browserReview.message);
  }
  return result;
}

// A one-task selection must survive CLI ↔ MCP handoff without becoming a project default.
export function resolveCheckProfile({ projectRoot, profile, mode, runId }) {
  const id = runId || process.env.WL_TASK_RUN_ID;
  const plan = id && core.latestTask(taskOptions(projectRoot, { runId: id }));
  const decision = plan?.decision;
  const inherit = !profile && !mode && decision?.profileSource === "argument";
  const resolution = resolveProjectProfile({ projectRoot, profile: inherit ? decision.profile : profile, mode });
  if (decision?.profile && (decision.profile !== resolution.profile.id || (mode && resolution.profile.mode !== mode))) {
    throw new Error(`本次任务使用 ${decision.profile}，本次检查选择了 ${mode || resolution.profile.id}。请沿用任务预设，切换预设后请重新运行 wl-ui task。`);
  }
  return inherit ? { ...resolution, source: "task" } : resolution;
}

export function beginUiCheck(projectRoot, targets, tool, runId, extra = {}) {
  const opts = taskOptions(projectRoot, { targets, tool, runId, readOnlyVerification: true, ...extra });
  const id = runId || process.env.WL_TASK_RUN_ID;
  if (id && extra.applyFix) {
    const plan = core.latestTask({ ...opts, runId: id });
    if (plan) {
      const { activeText, excluded } = taskIntent.analyzeTask(plan.task);
      const readOnly = /(?:仅|只|先)(?:做|看)?(?:预览|预演|检查)/.test(activeText) ||
        excluded.some(part => part.kind === "prohibited" && /(?:改|写入|动|修复)(?:动|写|代码|文件|样式|项目|页面|源码|前端|UI|任何内容|任何文件)*$/i.test(part.text));
      if (readOnly || plan.decision.action?.mode !== "apply" || plan.decision.ready === false ||
        !["matched", "baseline"].includes(plan.decision.status) || plan.decision.profile !== extra.profile) {
        throw new Error("当前任务不允许直接修改文件。可用 fix --dry-run 预览，确认预设和修改范围后再建立修复任务。");
      }
      if (plan.targets.length && !targets.every(file => plan.targets.some(target => {
        const path = relative(resolve(opts.projectRoot, target), resolve(opts.projectRoot, file));
        return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
      }))) throw new Error("修复范围超出当前任务的目标，请缩小 --target 或重新确认范围。");
    }
  }
  return { opts, handle: core.beginExecution(opts) };
}

export function finishUiCheck(execution, facts) {
  const { profile, profileSource, applyFix } = execution.opts;
  // The write is an audit event, not a lasting claim about the resulting files.
  // Preserve the original input, targets and plan. Only the separate scan captures
  // the new state; a later fresh scan can then verify subsequent manual edits.
  const handle = applyFix && !facts.checks?.length
    ? { ...execution.handle, options: { ...execution.handle.options, targets: [], readOnlyVerification: false } }
    : execution.handle;
  const receipt = core.finishExecution(handle, !profile ? facts : {
    ...facts, summary: { ...facts.summary, profile, profileSource },
  });
  return { runId: receipt.runId, executionStatus: receipt.executionStatus, validationStatus: receipt.validationStatus, receiptPath: receipt.recordPath };
}

export function scanFacts(result, issues = result.issues || result.allIssues) {
  const checked = result.fileCount - result.exemptFileCount;
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const hasCallbacks = result.ruleExecutions.some(item => item.calls);
  const unresolved = result.parsing?.unresolvedStyles;
  const ruleChecks = result.ruleExecutions.map((item) => {
    const fact = ruleFact(item, issues);
    if (item.skippedTemplates && fact.status !== "failed") {
      return { id: item.id, status: "unverified", reason: `${item.skippedTemplates} 个模板未解析组件结构，请用 --parser sfc 复查并核对外部脚本与同名组件声明` };
    }
    if (unresolved && ["R042", "R046", "R047"].includes(item.id) && fact.status !== "failed") {
      return { id: item.id, status: "unverified", reason: "外部样式依赖未确认，请核对当前规则涉及的样式" };
    }
    if (hasCallbacks && !item.calls && !result.parsing.errors?.length && !result.parsing.used.fast) {
      return { id: item.id, status: "not-applicable", reason: "已解析的目标没有该规则适用的文件类型或代码块，未调用规则" };
    }
    return fact;
  });
  const layoutImpact = result.changed?.layoutImpact;
  const hasPass = ruleChecks.some((rule) => rule.status === "passed");
  const layoutPending = layoutImpact?.unresolvedCount > 0;
  const scanStatus = errors > 0 ? "failed" : hasPass ? "passed" : "unverified";
  const validationStatus = scanStatus === "passed" && (layoutPending || unresolved || ruleChecks.some(c => c.status === "unverified")) ? "partial" : scanStatus;
  const layoutRule = layoutPending && ruleChecks.find((check) => check.id === "R046");
  if (layoutRule && layoutRule.status !== "failed") {
    layoutRule.status = "unverified";
    layoutRule.reason = "R046 样式影响范围待核验，已检查页面的发现见扫描报告。";
  }
  const checks = checked > 0
    ? [{ id: "scan", status: scanStatus, reason: `${checked} 个非豁免文件已扫描，详见各规则结果` }, parserFact(result.parsing), ...ruleChecks]
    : [{ id: "scan", status: "skipped", reason: "未找到可检查的非豁免源码" }];
  if (layoutPending) checks.push({ id: "R046-style-impact", status: "unverified",
    reason: `${layoutImpact.unresolvedCount} 个样式变更的页面影响范围待确认。${layoutImpact.next}`,
    evidencePaths: layoutImpact.unresolvedStyles });
  if (unresolved) checks.push({ id: "style-dependencies", status: "unverified",
    reason: unresolved.count + " 处样式引用待核验。请确认路径和构建别名后复查。" + unresolved.samples.join("、") });
  return {
    exitCode: 0, validationStatus,
    checkedFiles: result.checkedFiles || [],
    checks,
    summary: { files: result.fileCount, checkedFiles: checked, exemptFiles: result.exemptFileCount, errors, parsing: result.parsing, rules: result.ruleExecutions, ...(layoutImpact ? { layoutImpact } : {}) },
  };
}

export function integrationFacts(checks, exitCode = 0) {
  const records = checks.map((check) => ({ id: check.id, status: integrationCheckStatus(check), reason: check.description }));
  const validationStatus = records.some((check) => check.status === "failed") ? "failed"
    : records.some((check) => check.status === "unverified") ? "partial" : "passed";
  return { exitCode, validationStatus, checks: records, summary: { scope: "dependency-and-runtime-integration-only", sourceRulesVerified: false, runtimeLoadVerified: false } };
}

export function fixPreviewFacts(preview, scan, exitCode = 0) {
  return {
    exitCode,
    validationStatus: "unverified",
    checkedFiles: scan.checkedFiles,
    checks: [{ id: "fix-plan", status: preview.status === "unscanned" ? "skipped" : "passed", reason: preview.message }],
    summary: { dryRun: true, preview },
  };
}

function parserFact(parsing) {
  if (parsing.errors?.length) return { id: "sfc-parse", status: "failed", reason: `${parsing.errors.length} 处语法错误` };
  if (parsing.used.fast > 0) return { id: "sfc-parse", status: "skipped", reason: "快速解析只提取代码块，未验证 Vue 语法" };
  if (parsing.used.script > 0) return { id: "sfc-parse", status: "passed", reason: `Actual JS/TS AST parse for ${parsing.used.script} source files; script type correctness is outside this check` };
  if (!parsing.used.sfc && parsing.used.style > 0) return { id: "sfc-parse", status: "not-applicable", reason: "Standalone CSS/SCSS had literal style rules scanned; no Vue file was parsed" };
  return { id: "sfc-parse", status: "passed", reason: "Actual compiler SFC parse; script type correctness is outside this check" };
}

function ruleFact(item, issues) {
  if (!item.calls) return { id: item.id, status: "skipped", reason: "没有可执行该规则的代码块，请核对文件类型和检查范围" };
  const active = issues.filter((issue) => issue.rule === item.id);
  if (active.some((issue) => issue.severity === "error")) return { id: item.id, status: "failed", reason: `${item.calls} 次检测，发现错误，请查看文件和行号` };
  if (item.errors > 0) return { id: item.id, status: "not-applicable", reason: "Callbacks executed; detected errors excluded from requested result by filters/exemptions" };
  if (active.some((issue) => issue.severity === "review")) return { id: item.id, status: "unverified", reason: "需要人工核对业务表现，静态扫描无法确认" };
  return { id: item.id, status: "passed", reason: `${item.calls} actual callbacks; no active error; semantic applicability not asserted` };
}

export { core };
