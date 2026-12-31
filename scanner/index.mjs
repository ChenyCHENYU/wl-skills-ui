#!/usr/bin/env node
/**
 * wl-skills-ui — UI 风格对齐扫描器（CLI）
 *
 * 用法：
 *   wl-scan scan --target <path>          # 风格扫描
 *   wl-scan audit --target <path>         # 只读全量审计（scan 别名）
 *   wl-scan scan --target <path> --only R001,R016
 *   wl-scan scan --target <path> --skip R031-R037
 *   wl-scan scan --target <path> --outFile report.md
 *   wl-scan scan --target <path> --output json
 *   wl-scan scan --target <path> --changed [--base origin/main]
 *   wl-scan check --project <path>        # 接入完整性检查
 *   wl-scan fix --target <path>           # 自动修复 A 类问题
 *   wl-scan fix --target <path> --dry-run
 *   wl-scan all --project <path>          # 接入检查 + 风格扫描 + 报告
 *   wl-scan init                          # 打印接入指引
 *   wl-scan drift --baseline <f> --current <f>  # 漂移检测
 *   wl-scan exempt init --target <path>          # 生成 .wl-exempt.json 豁免模板
 *   wl-scan snapshot list                  # 列出快照
 *   wl-scan snapshot rollback [--id <id>]  # 回退到快照（默认最新）
 *   wl-scan snapshot diff [--id <id>]      # 查看快照与当前差异
 *   wl-scan snapshot clean [--keep <N>]    # 清理旧快照
 *
 * 兼容旧用法：
 *   wl-scan --target <path>               # 等价于 scan
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { parseScannerInput } from "./cli-input.mjs";
import { scannerCommands, SCANNER_OPTIONS, cliOptions } from "../bin/cli-catalog.mjs";
import { expandRuleSelector, selectRuleCallbacks } from "./rule-selector.mjs";
import { getRules } from "./rules/index.mjs";
import { generateReport } from "./report.mjs";
import { checkIntegration, integrationCheckDisplay } from "./integration.mjs";
import { describeFixPreview, runFix } from "./fix.mjs";
import { recommendFlows } from "./coverage.mjs";
import {
  listSnapshots,
  rollbackSnapshot,
  diffSnapshot,
  cleanSnapshots,
} from "./snapshot.mjs";
import { loadExemptConfig } from "./exempt.mjs";
import { SFC_PARSER_MODES } from "./sfc-parser.mjs";
import { resolveProjectProfile } from "../standards/profiles-loader.mjs";
import { collectChangedScanScope, scanFiles } from "./engine.mjs";
import { beginUiCheck, finishUiCheck, fixPreviewFacts, scanFacts, integrationFacts, resolveCheckProfile, core } from "../bin/task-integration.mjs";

const args = process.argv.slice(2);
const SUBCOMMANDS = new Set(scannerCommands().map((command) => command.name));
let subcommand = "scan";
if (args.length > 0 && SUBCOMMANDS.has(args[0])) {
  subcommand = args.shift();
} else if (args.length > 0 && !args[0].startsWith("-")) {
  console.error(`[wl-scan] 未知命令：${args[0]}`);
  process.exit(1);
}
const isAudit = subcommand === "audit";

const REGISTERED_RULES = getRules().map(rule => rule.id);
const { values, positionals } = parseScannerInput(subcommand, args, ["check", "all"].includes(subcommand) ? cliOptions(subcommand) : SCANNER_OPTIONS,
  REGISTERED_RULES);

if (values.help) {
  console.log(`wl-ui ${subcommand} [--project <root>] [--target <file|directory>]\n` +
    "check/all: --role host|library|child|standalone|legacy|scoped [--entry src/main.ts] [--remote-entry src/views/app/style/index.vue]\n" +
    "scan/audit: --only R001,R006 | --skip R031-R037 | --output json|summary|compact-v2|markdown | --fail-on-error | --run-id <id>\n" +
    "fix: --dry-run | --plan-hash <hash>; snapshot: list|rollback|diff|clean; exempt: init\n" +
    "每个值选项只接受一个值；未知参数、操作和规则会在检查或写入前拒绝。");
  process.exit(0);
}

// ── 公共：扫描逻辑 ──────────────────────────────────────────────────────
if (!SFC_PARSER_MODES.includes(values.parser)) {
  console.error(
    `[wl-scan] --parser 仅支持 ${SFC_PARSER_MODES.join(" / ")}，当前为 ${values.parser}`,
  );
  process.exit(1);
}

const recordsCheck = ["scan", "audit", "check", "all", "fix"].includes(subcommand);
let profileResolution;
try {
  profileResolution = (recordsCheck ? resolveCheckProfile : resolveProjectProfile)({
    projectRoot: values.project,
    profile: values.profile || undefined,
    mode: values.mode || undefined,
    runId: values["run-id"],
  });
} catch (error) {
  console.error(`[wl-scan] ${error.message}`);
  process.exit(1);
}
if (!["error", "full"].includes(values["changed-fallback"])) {
  console.error(
    `[wl-scan] --changed-fallback 仅支持 error / full，当前为 ${values["changed-fallback"]}`,
  );
  process.exit(1);
}
const activeProfile = profileResolution.profile;
const themeInputs = { theme: values.theme, role: values.role, entry: values.entry, remoteEntry: values["remote-entry"] };
const rules = selectRuleCallbacks(getRules({ profile: activeProfile.id }), values, REGISTERED_RULES);

function resolveTarget(projectRoot, target) {
  return resolve(projectRoot, target || "src");
}

function runScan(
  targetDir,
  excludeDirs,
  exemptConfig,
  changedScope = null,
  scanOptions = {},
) {
  return scanFiles({
    targetDir,
    excludeDirs,
    exemptConfig,
    fileFilter: changedScope?.files,
    projectBoundary: changedScope?.projectBoundary,
    layoutOnly: changedScope?.layoutOnly,
    parser: scanOptions.parser || values.parser,
    projectRoot: scanOptions.projectRoot || process.cwd(),
    rules,
    profile: activeProfile,
  });
}

// ── 公共：规则范围展开（R031-R037 → R031,R032,...,R037）────────────────────
function expandRuleRange(input) {
  return expandRuleSelector(input, REGISTERED_RULES);
}

// ── 公共：按 layer / vendor / mode 过滤 ─────────────────────────────────────
function applyFilters(issues) {
  let out = issues;
  if (values.layer) {
    const allow = new Set(values.layer.split(",").map((s) => s.trim()));
    out = out.filter((i) => allow.has(i.layer));
  }
  if (values.vendor) {
    const allow = new Set(values.vendor.split(",").map((s) => s.trim()));
    out = out.filter((i) => i.vendor && allow.has(i.vendor));
  }
  if (values.mode === "skin") {
    // 化妆模式：只关注 L0/L1/L2，排除 L3/L4
    out = out.filter((i) => ["L0", "L1", "L2"].includes(i.layer));
  } else if (values.mode === "native") {
    // 原生模式：全部 layer
  }
  // --only R001,R016 → 仅保留指定规则
  if (values.only) {
    const allow = expandRuleRange(values.only);
    out = out.filter((i) => allow.has(i.rule));
  }
  // --skip R031-R037 → 排除指定规则
  if (values.skip) {
    const deny = expandRuleRange(values.skip);
    out = out.filter((i) => !deny.has(i.rule));
  }
  return [...new Set([...out, ...issues.filter((issue) => issue.rule === "SFC_PARSE")])];
}

// ── 子命令分发 ──────────────────────────────────────────────────────────
const excludeDirs = values.exclude.split(",").map((s) => s.trim());
let execution;
try {
  if (recordsCheck) {
    execution = beginUiCheck(resolve(values.project), [subcommand === "check" ? "." : values.target], subcommand, values["run-id"],
      { applyFix: subcommand === "fix" && !values["dry-run"], profile: activeProfile.id, profileSource: profileResolution.source });
  }
} catch (error) {
  console.error(`[wl-scan] ${error.message}`);
  process.exit(1);
}
let executionEvidence;
function recordUiFacts(facts) {
  executionEvidence = finishUiCheck(execution, facts);
  const status = core.readStatus({ ...execution.opts, runId: executionEvidence.runId });
  console.error(core.formatStatus(status));
  return subcommand === "fix" ? { ...executionEvidence, taskValidationStatus: status.validationStatus,
    pendingChecks: status.pendingChecks } : executionEvidence;
}
process.once("exit", (code) => {
  if (execution && !executionEvidence) recordUiFacts({ exitCode: code, validationStatus: "unverified", checks: [], summary: { reason: "Command stopped before checks completed" } });
});
function readIntegration(root) {
  try { return checkIntegration(root, profileResolution, themeInputs); }
  catch (error) {
    console.error("[wl-ui check] " + error.message);
    if (values.output === "json") console.log(JSON.stringify({ ok: false, validationStatus: "unverified", error: error.message }));
    process.exit(1);
  }
}
let latestChangedInfo = null;

function changedScanScope(projectRoot, targetDir) {
  if (!values.changed) {
    latestChangedInfo = { requested: false, fallback: false };
    return null;
  }
  const result = collectChangedScanScope({
    projectRoot,
    targetDir,
    base: values.base,
    rules,
    excludeDirs,
  });
  if (result.fallback) {
    latestChangedInfo = {
      requested: true,
      fallback: true,
      reason: result.reason,
    };
    if (values["changed-fallback"] === "error") {
      console.error(`[wl-scan] 增量范围解析失败：${result.reason}`);
      console.error("如确需全量扫描，请显式传入 --changed-fallback full");
      process.exit(1);
    }
    console.error(`[wl-scan] 增量范围解析失败，已安全回退全量扫描：${result.reason}`);
    return null;
  }
  latestChangedInfo = {
    requested: true,
    fallback: false,
    files: result.files.size,
    base: values.base,
    ...(result.layoutImpact ? { layoutImpact: result.layoutImpact } : {}),
  };
  console.error(`[wl-scan] 增量模式：扫描 ${result.files.size} 个文件`);
  if (result.layoutImpact) console.error(`[wl-scan] R046 样式影响：${result.layoutImpact.componentCount} 个组件，${result.layoutImpact.pageCount} 个引用页面`);
  if (result.layoutImpact?.unresolvedCount) console.error(`[wl-scan] R046 待确认：${result.layoutImpact.unresolvedCount} 个样式变更无法静态定位受影响页面。${result.layoutImpact.next}`);
  return result;
}

if (subcommand === "init") {
  if (activeProfile.mode === "audit") {
    console.log(`# ${activeProfile.id} 静态审计\n\n${activeProfile.description}\n\nbun run wl-ui check --project .\nbun run wl-ui scan --target src --output summary`);
    process.exit(0);
  }
  console.log(`# wl-skills-ui 接入指引

首次接入
   npx wl-ui init
   选择业务应用、平台基座或组件库。默认华新，组件库与固定继承子应用跟随平台。
   已接入工程可用 npx wl-ui theme status 查看绑定，托管入口用 npx wl-ui theme use <标识> 主动切换。
   更新包保留原选择。已有手写入口请复核后单独迁移，不要叠加装载。

手写入口参考（已有托管入口时无需重复添加）

原生接入（新项目）
   import { mountProjectTheme } from '@agile-team/wl-skills-ui/theme';
   const appearance = mountProjectTheme({ role: 'host', theme: 'walsin', allowedThemes: ['walsin'] });
   基座只执行一次，组件库与子应用读取设计变量。

兼容接入（旧项目）
   全局 SCSS 预设自带令牌，保留现有接入时无需重复引入。
   @use '@agile-team/wl-skills-ui/${activeProfile.stylePreset}' as *;
   import '@agile-team/wl-skills-ui/${activeProfile.runtimePreset}';
   以上旧入口不能与原生主题同时装载。

检查入口和页面
   npx wl-ui check --project .
   npx wl-ui scan --target src --profile ${activeProfile.id} --output summary
`);
  process.exit(0);
}

if (subcommand === "check") {
  const projectRoot = resolve(values.project);
  // 严格校验只认显式声明的 profile（--profile / .wl-ui-profile.json /
  // 安装清单）；依赖自动识别仅用于建议口径，保证升级不把存量绿灯判红。
  const checks = readIntegration(projectRoot);
  const evidence = recordUiFacts(integrationFacts(checks, values["fail-on-error"] && checks.some((check) => !check.ok && check.severity === "error") ? 1 : 0));
  if (values.output === "json") {
    console.log(
      JSON.stringify(
        {
          projectRoot,
          runtimeLoadVerified: false,
          profile: {
            id: activeProfile.id,
            source: profileResolution.source,
            explicit: profileResolution.explicit,
          },
          checks,
          ...evidence,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`# wl-skills-ui 静态接入检查\n`);
    console.log(`项目根目录：${projectRoot}\n`);
    if (activeProfile.mode === "audit") {
      console.log(`${activeProfile.id} · ${activeProfile.description}\n`);
    } else if (!profileResolution.explicit) {
      console.log(
        `ℹ️ 未显式声明 profile（当前按 ${activeProfile.id} 自动识别）。使用兼容口径校验；` +
          `如需严格校验请创建 .wl-ui-profile.json 或 npx wl-ui init --profile <id>。\n`,
      );
    }
    for (const c of checks) {
      const [icon] = integrationCheckDisplay(c);
      console.log(`${icon} ${c.id} — ${c.description}`);
      if (c.theme) {
        for (const f of c.theme.findings.slice(0, 12)) {
          console.log(`   ${f.severity === "error" ? "阻断" : "提示"} ${f.file}:${f.line} · ${f.message} ${f.suggestion}`);
        }
        if (c.theme.findings.length > 12) console.log("   更多定位见 --output json 的 checks[].theme.findings。");
      }
      if (c.suggestion) console.log(`   → ${c.suggestion}`);
    }
  }
  const hasError = checks.some((c) => !c.ok && c.severity === "error");
  process.exit(values["fail-on-error"] && hasError ? 1 : 0);
}

if (subcommand === "exempt") {
  const sub = positionals[0] || "init";
  if (sub === "init") {
    const { existsSync } = await import("node:fs");
    const projectRoot = resolve(values.project);
    const targetDir = resolveTarget(projectRoot, values.target);
    const outPath = join(projectRoot, ".wl-exempt.json");
    if (existsSync(outPath)) {
      console.log(`⚠️  ${outPath} 已存在，跳过生成。如需重新生成请先删除。`);
      process.exit(0);
    }
    // 智能扫描目标目录下常见的个性化子目录
    const EXEMPT_KEYWORDS = [
      "big-screen",
      "dashboard",
      "map-view",
      "topology",
      "flow-designer",
      "report-designer",
      "chart",
      "3d",
      "canvas",
      "screen",
      "monitor",
      "cockpit",
      "visual",
    ];
    const smartPaths = [];
    function walkForExempt(dir, depth = 0) {
      if (depth > 4) return;
      try {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          if (["node_modules", "dist", ".git"].includes(entry.name)) continue;
          const rel = relative(projectRoot, join(dir, entry.name)).replace(
            /\\/g,
            "/",
          );
          if (
            EXEMPT_KEYWORDS.some((kw) => entry.name.toLowerCase().includes(kw))
          ) {
            smartPaths.push(rel + "/**");
          } else {
            walkForExempt(join(dir, entry.name), depth + 1);
          }
        }
      } catch {
        /* ignore permission errors */
      }
    }
    if (existsSync(targetDir)) walkForExempt(targetDir);
    const { generateExemptTemplate } = await import("./exempt.mjs");
    const template = JSON.parse(generateExemptTemplate());
    if (smartPaths.length > 0) {
      template.exemptPaths = [
        ...new Set([...smartPaths, ...template.exemptPaths]),
      ];
      template.description += `（自动扫描 ${targetDir} 发现 ${smartPaths.length} 个候选目录）`;
    }
    writeFileSync(outPath, JSON.stringify(template, null, 2) + "\n", "utf8");
    console.log(`✅ 已生成 ${outPath}`);
    if (smartPaths.length > 0) {
      console.log(`   自动发现 ${smartPaths.length} 个候选豁免目录:`);
      for (const p of smartPaths) console.log(`     ${p}`);
    }
    console.log(`   请人工审核后提交至版本库。`);
  }
  process.exit(0);
}

if (subcommand === "drift") {
  const { driftFromFiles, formatDriftText, formatDriftJson } =
    await import("./drift.mjs");
  const baselinePath = resolve(values.baseline || ".wl-baseline.json");
  const currentPath = resolve(values.current);
  if (!values.current) {
    console.error(
      "用法: wl-scan drift --baseline .wl-baseline.json --current .wl-current.json",
    );
    process.exit(1);
  }
  const result = driftFromFiles(baselinePath, currentPath);
  if (values.output === "json") {
    console.log(formatDriftJson(result));
  } else {
    console.log(formatDriftText(result));
  }
  const hasNew = result.gained.count > 0;
  process.exit(values["fail-on-error"] && hasNew ? 1 : 0);
}

if (subcommand === "snapshot") {
  const projectRoot = resolve(values.project);
  const sub = positionals[0] || "list";
  if (sub === "list") {
    const snaps = listSnapshots(projectRoot);
    if (snaps.length === 0) {
      console.log("暂无快照。");
      process.exit(0);
    }
    console.log(`# 快照列表（共 ${snaps.length} 个）\n`);
    for (const s of snaps) {
      console.log(
        `  ${s.id}  ${s.createdAt}  ${s.command}  ${s.totalFiles} 个文件  ${s.targetDir}`,
      );
    }
  } else if (sub === "rollback") {
    const result = rollbackSnapshot(
      projectRoot,
      values.id || undefined,
      values["dry-run"],
    );
    const mode = values["dry-run"] ? "[DRY-RUN] " : "";
    console.log(
      `${mode}回退快照 ${result.snapshotId}：还原 ${result.restoredFiles.length} 个文件`,
    );
    if (result.skippedFiles.length > 0) {
      console.log(`  跳过（文件已删除）：${result.skippedFiles.join(", ")}`);
    }
    for (const f of result.restoredFiles) console.log(`  ✔ ${f}`);
  } else if (sub === "diff") {
    const diffs = diffSnapshot(projectRoot, values.id || undefined);
    for (const d of diffs) {
      const icon =
        d.status === "changed" ? "🔸" : d.status === "unchanged" ? "✅" : "❌";
      console.log(`  ${icon} ${d.file} — ${d.status}`);
    }
  } else if (sub === "clean") {
    const removed = cleanSnapshots(projectRoot, Number(values.keep));
    console.log(`清理完成，删除 ${removed} 个旧快照。`);
  }
  process.exit(0);
}

if (subcommand === "fix") {
  const projectRoot = resolve(values.project);
  const targetDir = resolveTarget(projectRoot, values.target);
  let result;
  try {
    result = runFix({
      target: targetDir,
      exclude: excludeDirs,
      dryRun: values["dry-run"],
      projectRoot,
      noSnapshot: values["no-snapshot"],
      profile: activeProfile.id,
      only: values.only ? expandRuleRange(values.only) : undefined,
      skip: values.skip ? expandRuleRange(values.skip) : undefined,
      expectedPlanHash: values["plan-hash"] || undefined,
      exemptConfig: loadExemptConfig(projectRoot, values.exempt || undefined),
    });
  } catch (error) {
    console.error(`[wl-scan] ${error.message}`);
    process.exit(1);
  }
  // Separate the intentional write from the read-only scan. The latter must
  // snapshot the new source and can replace only the files and rules it checks.
  if (!values["dry-run"]) {
    const write = execution;
    execution = null;
    const saved = finishUiCheck(write, { exitCode: 0, validationStatus: "unverified", checks: [], checkedFiles: [],
      summary: { totalChanges: result.totalChanges, planHash: result.planHash, snapshotId: result.snapshotId } });
    execution = beginUiCheck(projectRoot, [values.target], "scan", saved.runId,
      { profile: activeProfile.id, profileSource: profileResolution.source });
    if (execution.handle.record.planEventId !== write.handle.record.planEventId) {
      console.error("[wl-scan] 修复后任务步骤已改变，请核对本次写入目标并重新扫描。");
      process.exit(1);
    }
  }
  const verification = runScan(
    targetDir,
    excludeDirs,
    loadExemptConfig(projectRoot, values.exempt || undefined),
    null,
    { parser: values.parser, projectRoot },
  );
  const remaining = applyFilters(verification.allIssues);
  const remainingErrors = remaining.filter((issue) => issue.severity === "error");
  const exitCode = values["fail-on-error"] && remainingErrors.length > 0 ? 1 : 0;
  const preview = values["dry-run"] ? describeFixPreview(result, verification, remaining) : null;
  const facts = preview ? fixPreviewFacts(preview, verification, exitCode) : { ...scanFacts(verification, remaining), exitCode };
  if (!preview) facts.summary.afterFix = { planHash: result.planHash, totalChanges: result.totalChanges };
  const evidence = recordUiFacts(facts);
  if (values.output !== "json") {
    if (preview) {
      console.log(`[DRY-RUN] 已检查 ${preview.checkedFiles} 个文件。${preview.message}`);
      if (preview.status === "fixable") console.log("应用时保持相同目标与规则，使用下方计划哈希。");
    } else {
      console.log(`扫描 ${result.totalFiles} 个文件，修改 ${result.changedFiles.length} 个文件，共 ${result.totalChanges} 处改动：`);
    }
    for (const { file, changes } of result.changedFiles.sort((a, b) =>
      a.file.localeCompare(b.file),
    )) {
      console.log(`  ${file}: ${changes} 处`);
    }
    if (result.snapshotId) {
      console.log(`\n📸 已创建快照: ${result.snapshotId}`);
      console.log(
        `   回退命令: npx wl-scan snapshot rollback --id ${result.snapshotId}`,
      );
    }
    if (!preview || preview.status === "fixable") console.log(`\n修复计划哈希: ${result.planHash}`);
    console.log(`Profile: ${result.profile}`);
  }
  if (values.output === "json") {
    console.log(
      JSON.stringify(
        {
          ...result,
          ...evidence,
          ...(preview ? { preview } : {}),
          verification: {
            remaining: remaining.length,
            errors: remainingErrors.length,
            phase: preview ? "before-fix" : "after-fix",
          },
        },
        null,
        2,
      ),
    );
  } else if (!preview) {
    console.log(`\n所选范围复检后剩余 ${remaining.length} 项，其中 error ${remainingErrors.length} 项。`);
    if (evidence.pendingChecks.length) console.log("本次任务仍待检查 " + evidence.pendingChecks.join("、") + "，请沿用同一 runId 补验。");
  }
  process.exit(exitCode);
}

if (subcommand === "all") {
  const projectRoot = resolve(values.project);
  const targetDir = resolveTarget(projectRoot, values.target);
  // 与 check 同口径：仅显式声明的 profile 驱动严格接入校验。
  const integration = readIntegration(projectRoot);
  const exemptConfig = loadExemptConfig(
    projectRoot,
    values.exempt || undefined,
  );
  const {
    allIssues,
    exemptedIssues,
    fileCount,
    exemptFileCount,
    coverage,
    parsing,
    ruleExecutions,
    checkedFiles,
  } = runScan(
      targetDir,
      excludeDirs,
      exemptConfig,
      changedScanScope(projectRoot, targetDir),
      { parser: values.parser, projectRoot },
    );
  const filtered = applyFilters(allIssues);
  const recommendations = recommendFlows({
    issues: filtered,
    coverage,
    profile: activeProfile,
  });
  const scanResult = { fileCount, exemptFileCount, ruleExecutions, parsing, checkedFiles, changed: latestChangedInfo };
  const facts = scanFacts(scanResult, filtered);
  facts.checks.push(...integrationFacts(integration).checks);
  const evidence = recordUiFacts({ ...facts, exitCode: values["fail-on-error"] && (filtered.some((issue) => issue.severity === "error") || integration.some((check) => !check.ok && check.severity === "error")) ? 1 : 0 });
  const report = generateReport(filtered, fileCount, values.output, {
    execution: evidence,
    integration,
    exemptFileCount,
    exemptedIssueCount: exemptedIssues.length,
    exemptPaths: exemptConfig.exemptPaths,
    coverage,
    parsing,
    ruleExecutions,
    recommendations,
    profile: { id: activeProfile.id, source: profileResolution.source },
    changed: latestChangedInfo,
    limit: values.limit,
    cursor: values.cursor,
  });
  if (values.outFile) {
    writeFileSync(values.outFile, report, "utf8");
    console.error(`[wl-scan] 报告已写入: ${values.outFile}`);
  } else {
    console.log(report);
  }
  const hasError =
    filtered.some((i) => i.severity === "error") ||
    integration.some((c) => !c.ok && c.severity === "error");
  process.exit(values["fail-on-error"] && hasError ? 1 : 0);
}

// 默认：scan（兼容旧用法）
{
  const projectRoot = resolve(values.project);
  const targetDir = resolveTarget(projectRoot, values.target);
  const exemptConfig = loadExemptConfig(
    projectRoot,
    values.exempt || undefined,
  );
  const {
    allIssues,
    exemptedIssues,
    fileCount,
    exemptFileCount,
    coverage,
    parsing,
    ruleExecutions,
    checkedFiles,
  } = runScan(
      targetDir,
      excludeDirs,
      exemptConfig,
      changedScanScope(projectRoot, targetDir),
      { parser: values.parser, projectRoot },
    );
  const filtered = applyFilters(allIssues);
  const recommendations = recommendFlows({
    issues: filtered,
    coverage,
    profile: activeProfile,
  });
  const evidence = recordUiFacts({ ...scanFacts({ fileCount, exemptFileCount, ruleExecutions, parsing, checkedFiles, changed: latestChangedInfo }, filtered), exitCode: values["fail-on-error"] && filtered.some((issue) => issue.severity === "error") ? 1 : 0 });
  const report = generateReport(filtered, fileCount, values.output, {
    execution: evidence,
    exemptFileCount,
    exemptedIssueCount: exemptedIssues.length,
    exemptPaths: exemptConfig.exemptPaths,
    coverage,
    parsing,
    recommendations,
    profile: { id: activeProfile.id, source: profileResolution.source },
    changed: latestChangedInfo,
    limit: values.limit,
    cursor: values.cursor,
  });
  if (values.outFile) {
    writeFileSync(values.outFile, report, "utf8");
    console.error(`[wl-scan] 报告已写入: ${values.outFile}`);
  } else {
    console.log(report);
  }

  if (isAudit && values["refresh-baseline"]) {
    const baselinePath = resolve(projectRoot, values.baseline || ".wl-baseline.json");
    const baseline = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      issues: filtered,
    };
    writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
    console.error(`[wl-scan] 基线已刷新: ${baselinePath}`);
  }

  // ── baseline 漂移检测（--baseline <file>）────────────────────────────────
  let driftResult = null;
  if (values.baseline && !values["refresh-baseline"]) {
    const { existsSync: fileExists } = await import("node:fs");
    const baselinePath = resolve(values.baseline);
    if (fileExists(baselinePath)) {
      const { drift, formatDriftText, formatDriftJson } =
        await import("./drift.mjs");
      const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
      const currentData = { issues: filtered };
      driftResult = drift(baseline, currentData);
      console.error("");
      if (values.output === "json") {
        console.error(formatDriftJson(driftResult));
      } else {
        console.error(formatDriftText(driftResult));
      }
    } else {
      console.error(`[wl-scan] 基线文件不存在: ${baselinePath}，跳过漂移检测`);
    }
  }

  const hasError = filtered.some((i) => i.severity === "error");
  const hasDriftNew = driftResult && driftResult.gained.count > 0;
  process.exit(values["fail-on-error"] && (hasError || hasDriftNew) ? 1 : 0);
}
