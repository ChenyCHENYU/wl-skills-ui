#!/usr/bin/env node
import { createRequire } from "node:module";
import { AsyncLocalStorage } from "node:async_hooks";
import { lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { buildKitBridge, recommendFlows } from "../scanner/coverage.mjs";
import { scanProject, expandRuleRange } from "../scanner/engine.mjs";
import { compactIssueDetails, generateReport } from "../scanner/report.mjs";
import { checkIntegration } from "../scanner/integration.mjs";
import { describeFixPreview, runFix } from "../scanner/fix.mjs";
import { getProfile, ruleEnabledForProfile, ruleForProfile } from "../standards/profiles-loader.mjs";
import { core, runTaskAction, beginUiCheck, finishUiCheck, fixPreviewFacts, scanFacts, integrationFacts, resolveCheckProfile } from "../bin/task-integration.mjs";

import { MCP_TOOLS as TOOLS, publicMcpTools } from "./catalog.mjs";
import { taskSummary } from "./task-summary.mjs";

const require = createRequire(import.meta.url);
const PKG = require("../package.json");
const { createResultPages, checkedInteger, fitPage } = require("./result-pages.cjs");
const { validateSchema } = require("./schema-validator.cjs");
const { validateRequest } = require("../bin/json-rpc-request.cjs");
const scanPages = createResultPages();

const executionContext = new AsyncLocalStorage();

function toolEvidence(result) {
  const active = executionContext.getStore();
  if (!active?.execution) return undefined;
  if (active.receiptError) return undefined;
  if (!active.evidence) {
    try { active.evidence = finishUiCheck(active.execution, { exitCode: result.isError ? 1 : 0, validationStatus: "unverified", checks: [], summary: { reason: "Tool completed; this tool has no source-rule verification result" } }); }
    catch (error) { active.receiptError = error.message; }
  }
  return active.evidence;
}

function scannerEvidence(facts) {
  const active = executionContext.getStore();
  try { active.evidence = finishUiCheck(active.execution, facts); }
  catch (error) { active.receiptError = error.message; throw error; }
  return active.evidence;
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function sendResult(id, result, preserveTextBlock = false) {
  const evidence = toolEvidence(result);
  const active = executionContext.getStore();
  if (!active?.tool) return send({ jsonrpc: "2.0", id, result });
  if (active.receiptError) result = { ...result, isError: true };
  let payload = result.structuredContent;
  if (!payload) {
    try { payload = JSON.parse(result.content?.[0]?.text); } catch { /* Human-readable tool output stays intact. */ }
  }
  if (!result.isError && active.outputSchema && !validateSchema(active.outputSchema, payload).valid) {
    const runId = evidence?.runId || payload?.notice?.runId;
    const text = `MCP 输出契约验证失败；如操作可能已执行，请查询状态后再重试${runId ? `（runId=${runId}）` : ""}`;
    result = { isError: true, content: [{ type: "text", text }] };
    payload = undefined;
  }
  let record = payload || {};
  let unavailable = active.receiptError ? `\n执行回执不可用：${active.receiptError}` : "";
  if (evidence) {
    try { record = core.readStatus({ ...active.execution.opts, runId: evidence.runId }); }
    catch (error) { record = evidence; unavailable = `\n执行回执状态不可用：${error.message}`; }
  }
  const mcpOutcome = result.isError === true ? "failed" : active.continuation ? "continuation" : active.tool === "wl_ui_fix_dry_run" ? "preview" : "returned";
  const summary = core.formatExecutionReceipt(record, { tool: active.tool, packageName: PKG.name, packageVersion: PKG.version, mcpOutcome });
  const jsonBody = !preserveTextBlock && payload && typeof payload === "object";
  const content = jsonBody ? [{ type: "text", text: summary + unavailable }, ...(result.content || [])]
    : [{ type: "text", text: `${summary}${unavailable}\n\n${result.content?.[0]?.text || ""}` }, ...(result.content || []).slice(1)];
  send({ jsonrpc: "2.0", id, result: { ...result,
    content,
    ...(payload && typeof payload === "object" && !Array.isArray(payload) ? { structuredContent: payload } : {}),
    ...(evidence ? { _meta: { wlExecution: evidence } } : {}),
  } });
}

function sendError(id, code, message) {
  toolEvidence({ isError: true });
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function projectRoot(args = {}) {
  const boundary = realpathSync(resolve(process.env.WL_PROJECT_ROOT || process.cwd()));
  const requested = projectPath(boundary, args.project || ".", "project");
  return realpathSync(requested);
}

function projectPath(root, input, label) {
  const absolute = resolve(root, input);
  if (!isWithinRoot(root, physicalPath(absolute))) {
    throw new Error(`${label} 必须位于项目根目录内`);
  }
  return absolute;
}

function isWithinRoot(root, path) {
  const rel = relative(root, path);
  return rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\") && !isAbsolute(rel);
}

function physicalPath(path) {
  let ancestor = path;
  for (;;) {
    try { lstatSync(ancestor); break; } catch (error) {
      if (error.code !== "ENOENT") throw error;
      const parent = dirname(ancestor);
      if (parent === ancestor) throw error;
      ancestor = parent;
    }
  }
  return resolve(realpathSync(ancestor), relative(ancestor, path));
}

async function detectSkin(args = {}) {
  const root = projectRoot(args);
  const pkgPath = join(root, "package.json");
  const fs = require("node:fs");
  if (!fs.existsSync(pkgPath)) {
    return { ok: false, reason: `未找到 ${pkgPath}` };
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const { profile } = executionContext.getStore().resolution;
  if (profile.mode === "audit") return {
    ok: true, project: pkg.name, profile: profile.id, vendors: [], summary: "no-applicable-vendor",
    fixSnippet: {}, recommendedScss: [], nextActions: [profile.description],
  };
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const loader = await import("../skills/_meta/_compat/loader.mjs");
  const vendors = loader.listCompatVendors();
  const evaluations = vendors.map((c) => ({
    compat: c,
    evaluation: loader.evaluateVendor(c, deps),
  }));
  const applicable = evaluations.filter(
    (e) => e.evaluation.verdict !== "not-applicable",
  );
  const overrides = loader.buildOverridesSnippet(
    applicable.map((e) => e.evaluation),
  );
  return {
    ok: true,
    project: pkg.name,
    vendors: evaluations.map(({ compat, evaluation }) => ({
      vendorId: compat.vendorId,
      vendorLabel: compat.vendorLabel,
      gatingPeer: compat.gatingPeer,
      verdict: evaluation.verdict,
      peers: evaluation.peers,
      conflictsWith: compat.conflictsWith,
      domAssumptions: compat.domAssumptions,
      note: compat.note,
    })),
    summary:
      applicable.length === 0
        ? "no-applicable-vendor"
        : applicable.every((e) => e.evaluation.verdict === "match")
          ? "all-match"
          : "has-mismatch",
    fixSnippet: overrides,
    recommendedScss: applicable.some(
      ({ compat }) => compat.vendorId === "jh" && deps["@jhlc/jh-ui"],
    )
      ? [
          "styles/vendors/_jh-ui.scss",
          "styles/vendors/_jh-tree.scss",
          "styles/vendors/_jh-pagination.scss",
          "styles/vendors/_jh-drag-col.scss",
        ]
      : ["styles/vendors/_base-components.scss"],
  };
}

function runScanner(command, args = {}) {
  const root = projectRoot(args);
  if (command === "scan" && args.resultCursor !== undefined) {
    if (Object.keys(args).some((key) => !["project", "resultCursor", "output", "limit", "maxBytes", "runId"].includes(key))) throw new Error("游标续取不能重设扫描条件，请仅传 resultCursor 与读取预算");
    const snapshot = scanPages.get(root, args.resultCursor);
    if (args.runId !== undefined && args.runId !== snapshot.value.summary.runId) throw new Error("游标与原扫描 runId 不匹配");
    return renderScanSnapshot(snapshot, args, args.output || "compact-v2");
  }
  if (command === "scan") {
    checkedInteger(args.limit, 20, 1, 500, "limit");
    checkedInteger(args.maxBytes, 12000, 4096, 65536, "maxBytes");
  }
  const { resolution } = executionContext.getStore();
  if (command === "check") {
    const checks = checkIntegration(root, resolution, args);
    const theme = checks.find(check => check.theme)?.theme;
    if (theme && theme.findings.length > 12) {
      theme.more = theme.findings.length - 12;
      theme.findings = theme.findings.slice(0, 12);
      theme.detail = "用相同角色和入口运行 wl-ui check --output json 查看完整结果。";
    }
    const evidence = scannerEvidence(integrationFacts(checks));
    return {
      code: 0,
      text: JSON.stringify({
        schema: "wl-ui-check.v1",
        project: root,
        runtimeLoadVerified: false,
        profile: { id: resolution.profile.id, source: resolution.source, explicit: resolution.explicit },
        checks,
        ...evidence,
      }),
    };
  }
  if (command === "fix") {
    const target = projectPath(root, args.target || "src", "target");
    const scan = scanProject({ projectRoot: root, target, profile: resolution.profile.id, only: args.only, skip: args.skip });
    const result = runFix({
      target,
      projectRoot: root,
      dryRun: true,
      profile: resolution.profile.id,
      only: args.only ? expandRuleRange(args.only) : undefined,
      skip: args.skip ? expandRuleRange(args.skip) : undefined,
    });
    const preview = describeFixPreview(result, scan);
    const evidence = scannerEvidence(fixPreviewFacts(preview, scan));
    return { code: 0, text: JSON.stringify({ ...result, ...evidence, preview }) };
  }
  const result = scanProject({
    projectRoot: root,
    target: projectPath(root, args.target || "src", "target"),
    mode: args.mode,
    profile: resolution.profile.id,
    layer: args.layer,
    vendor: args.vendor,
    exempt: args.exempt ? projectPath(root, args.exempt, "exempt") : undefined,
    changedOnly: args.changedOnly,
    changedFallback: args.changedFallback || "error",
    base: args.base,
    parser: args.parser || "auto",
    only: args.only,
    skip: args.skip,
  });
  const extras = {
      execution: scannerEvidence(scanFacts(result)),
      exemptFileCount: result.exemptFileCount,
      exemptedIssueCount: result.exemptedIssues.length,
      coverage: result.coverage,
      parsing: result.parsing,
      recommendations: result.recommendations,
      profile: { id: result.profile.id, source: resolution.source },
      changed: result.changed,
      limit: args.limit,
      cursor: args.cursor,
  };
  const output = String(args.output || "summary");
  if (["summary", "compact-v2"].includes(output)) {
    const value = { issues: result.issues, summary: JSON.parse(generateReport(result.issues, result.fileCount, "summary", extras)), snapshotAt: new Date().toISOString() };
    const snapshot = { ...scanPages.put(root, value), offset: checkedInteger(args.cursor, 0, 0, result.issues.length, "cursor"), value };
    return renderScanSnapshot(snapshot, args, output);
  }
  const text = generateReport(result.issues, result.fileCount, output, extras);
  return { code: 0, text, ...(output === "markdown" ? { structuredContent: extras.execution } : {}) };
}

function renderScanSnapshot(snapshot, args, output) {
  if (!["summary", "compact-v2"].includes(output)) throw new Error("快照续取仅支持 summary/compact-v2；完整证据使用 CLI 工件");
  const { issues, summary, snapshotAt } = snapshot.value;
  if (snapshot.offset > issues.length) throw new Error("结果游标位置越界");
  const limit = checkedInteger(args.limit, 20, 1, 500, "limit");
  const maxBytes = checkedInteger(args.maxBytes, 12000, 4096, 65536, "maxBytes");
  const count = output === "summary" ? 0 : Math.min(limit, issues.length - snapshot.offset);
  const view = fitPage((returned) => {
    let parsed = { ...summary };
    let detailsTruncated = false;
    if (output === "compact-v2") {
      const shorten = (text) => {
        const chars = Array.from(String(text || ""));
        if (chars.length <= 300) return text || "";
        detailsTruncated = true;
        return `${chars.slice(0, 300).join("")}…[truncated]`;
      };
      const details = compactIssueDetails(issues.slice(snapshot.offset, snapshot.offset + returned), shorten);
      const nextOffset = snapshot.offset + returned;
      if (returned === 0 && nextOffset < issues.length) detailsTruncated = true;
      parsed = { ...parsed, schema: "wl-ui-scan.compact.v2",
        summary: { files: summary.summary.files, total: summary.summary.total, ...summary.summary.bySeverity },
        page: { cursor: snapshot.offset, limit, returned, nextCursor: returned > 0 && nextOffset < issues.length ? String(nextOffset) : null },
        ...details, next: summary.next.actions };
    }
    const next = output === "summary" ? snapshot.offset : snapshot.offset + returned;
    parsed.displayOnly = true;
    const canContinue = output === "summary" ? args.resultCursor === undefined : next > snapshot.offset;
    parsed.response = { snapshotAt, expiresAt: snapshot.expiresAt || null, maxBytes, detailsTruncated,
      nextResultCursor: canContinue && snapshot.id && next < issues.length ? `${snapshot.id}:${next}` : null };
    return { text: JSON.stringify(parsed), page: { returned } };
  }, count, maxBytes);
  return { code: 0, text: view.text };
}

function skillPrompt() {
  return `# wl-skills-ui 路由

1. 先调用 wl_ui_route 判定完整任务；需要建立执行链时调用 wl_ui_task，并复用同一 runId。
2. 展示真实 notice，按 selectedSkills 与 requiredFiles 读取局部规范，遵循返回的 profile、scope 与 action。
3. action.checksAllowed=false、只解释、仅计划、禁止扫描、未接入或上下文不足时，不自动扫描或修复。先补齐任务与目标。
4. 只有任务允许检查时才调用 wl_ui_scan，默认 summary；需要明细时用 compact-v2 + resultCursor 读取原扫描快照。
5. 单条规则用 wl_ui_describe_rule 查询。修复先调用 wl_ui_fix_dry_run；CLI 应使用同一 profile/only/skip 与 planHash 应用。结束读取同 runId 的 wl_ui_status。

Profile 以本次路由返回值为准。不要因 BaseTable 存在而推断或迁移 AG Grid。changed-only 失败默认终止，不静默扩大上下文。动态按钮、权限、状态字典、业务颜色、未知复合控件和表格技术迁移保留给 AI/人工确认。`;
}

// Compatibility projection only: scoring, exclusions, project scope and action come from the task router.
function routeIntent(args = {}) {
  const decision = runTaskAction("route", { projectRoot: projectRoot(args), task: args.text || "" });
  const skills = decision.selectedSkills || [];
  const permitted = decision.ready === true && decision.action?.checksAllowed === true;
  const flowBySkill = { "ops/fix": "legacy-skin-align", "ops/migrate": "progressive-migrate", "runtime/migration": "progressive-migrate", "runtime/design-tokens": "progressive-migrate" };
  const componentBySkill = { "element/el-table": "el-table", "element/el-form": "el-form", "element/el-dialog": "el-dialog", "element/el-tag": "el-tag" };
  const audit = getProfile(decision.profile)?.mode === "audit";
  const flow = permitted ? (audit ? "scan" : skills.map((skill) => flowBySkill[skill]).find(Boolean) || "full-audit") : decision.action?.mode === "explain" ? "explain" : decision.status;
  return {
    intent: flow,
    matchedComponents: skills.map((skill) => componentBySkill[skill]).filter(Boolean),
    recommendedFlow: flow,
    recommendedSkills: skills,
    recommendedTools: permitted && decision.requiredChecks.includes("scan") ? ["wl_ui_scan"] : [],
    shouldUseKit: false,
    status: decision.status, ready: decision.ready, action: decision.action, profile: decision.profile, scope: decision.scope,
    requiredChecks: decision.requiredChecks, requiredFiles: decision.requiredFiles, notice: decision.notice,
    nextActions: permitted ? [audit ? "用同一 runId 检查项目组件和主题，另行验证真实交互" : "使用同一 runId 执行本次允许的检查；扫描后按真实结果决定是否预演修复"]
      : [decision.action?.checksAllowed === false ? "本次仅解释或计划；不要自动扫描或修复" : "先解决本次 notice 中的范围、前置条件或任务缺口"],
    compatibility: "wl_ui_route_intent projects wl_ui_route; it does not maintain a separate intent or authorization model",
  };
}

function issuesFromScan(parsed) {
  if (Array.isArray(parsed.issues)) return parsed.issues;
  const compactV2 = parsed.schema === "wl-ui-scan.compact.v2";
  return Object.entries(parsed.issuesByFile || {}).flatMap(([file, items]) =>
    items.map((item) => {
      if (compactV2) {
        const [line, rule, description, override] = item;
        const [severity, suggestion, category] = parsed.ruleCatalog?.[rule] || [];
        return { file, line, rule, description, severity: override?.severity ?? severity,
          suggestion: override?.suggestion ?? suggestion, category: override?.category ?? category };
      }
      const [line, rule, severity, description, suggestion] = item;
      return { file, line, rule, severity, description, suggestion };
    }),
  );
}

function coverageFromScan(parsed) {
  if (parsed.componentCoverage) return parsed.componentCoverage;
  if (!parsed.coverage) return {};
  return {
    ...parsed.coverage,
    businessScenarios: parsed.coverage.scenarios || [],
    recommendedSkills: parsed.skills || [],
  };
}

function addIssueRecommendations(profile, total, recommendedFlows, nextActions) {
  if (total === 0) {
    recommendedFlows.add("full-audit");
    nextActions.add("当前扫描未发现规则问题，建议保留周期性 full-audit");
    return;
  }
  recommendedFlows.add(profile?.startsWith?.("native-") ? "full-audit" : "legacy-skin-align");
  nextActions.add(
    "先用 skin/native 样式层完成视觉统一，再判断是否需要代码级修复",
  );
  nextActions.add("修复前调用 wl_ui_fix_dry_run 并向用户展示摘要");
}

function addCategoryRecommendations(categories, recommendedFlows, nextActions) {
  if (!categories.has("color") && !categories.has("token")) return;
  recommendedFlows.add("progressive-migrate");
  nextActions.add(
    "硬编码色值应迁移为 wl-skills-ui tokens 或 Element Plus 变量",
  );
}

function recommendFromScan(args = {}) {
  const parsed = JSON.parse(String(args.scanJson || "{}"));
  const issues = issuesFromScan(parsed);
  const coverage = coverageFromScan(parsed);
  const profile = getProfile(parsed.profile?.id || parsed.profile) || executionContext.getStore().resolution.profile;
  if (profile?.mode === "audit") return {
    ...recommendFlows({ issues, coverage, profile }),
    recommendedSkills: profile.skills,
    recommendedTools: ["wl_ui_scan"],
    componentCoverage: coverage,
  };
  const rules = new Set([
    ...issues.map((issue) => issue.rule),
    ...Object.keys(parsed.summary?.byRule || {}),
  ]);
  const categories = new Set([
    ...issues.map((issue) => issue.category),
    ...Object.keys(parsed.summary?.byCategory || {}),
  ]);
  const recommendedFlows = new Set(
    parsed.recommendations?.recommendedFlows || parsed.next?.flows || [],
  );
  const nextActions = new Set(
    parsed.recommendations?.nextActions ||
      parsed.next?.actions ||
      (Array.isArray(parsed.next) ? parsed.next : []),
  );

  addIssueRecommendations(
    parsed.profile?.id || parsed.profile,
    Number(parsed.summary?.total ?? issues.length),
    recommendedFlows,
    nextActions,
  );
  addCategoryRecommendations(categories, recommendedFlows, nextActions);

  return {
    recommendedFlows: [...recommendedFlows].sort(),
    recommendedSkills:
      parsed.recommendedSkills || parsed.skills || coverage.recommendedSkills || [],
    componentCoverage: coverage,
    recommendedTools:
      Number(parsed.summary?.total ?? issues.length) > 0
        ? ["wl_ui_scan", "wl_ui_fix_dry_run"]
        : ["wl_ui_scan"],
    kitBridge: buildKitBridge(rules, coverage),
    nextActions: [...nextActions].sort(),
  };
}

async function dispatchContractTool(id, name, args) {
  if (!name.startsWith("wl_ui_contract_")) return false;
  const contractTools = await import("../scanner/ui-contract.mjs");
  if (name === "wl_ui_contract_extract") {
    const root = projectRoot(args);
    const contract = contractTools.extractUiContractFromFile(
      projectPath(root, args.path, "path"),
      {
        domain: args.domain,
        mode: args.mode || "native",
        parser: args.parser || "auto",
        projectRoot: root,
        profile: executionContext.getStore().resolution.profile.id,
        scenario: args.scenario || undefined,
      },
    );
    sendResult(id, {
      content: [{ type: "text", text: JSON.stringify(contract, null, 2) }],
    });
    return true;
  }
  if (name === "wl_ui_contract_validate") {
    const validation = contractTools.validateUiContract(args.contractJson);
    sendResult(id, {
      content: [
        { type: "text", text: JSON.stringify(validation, null, 2) },
      ],
      isError: !validation.ok,
    });
    return true;
  }
  if (name === "wl_ui_contract_match") {
    const query = JSON.parse(args.contractJson);
    const validation = contractTools.validateUiContract(query);
    if (!validation.ok) {
      sendResult(id, {
        content: [
          { type: "text", text: JSON.stringify(validation, null, 2) },
        ],
        isError: true,
      });
      return true;
    }
    const root = projectRoot(args);
    const { contracts: candidates, ...library } = contractTools.readUiContractLibrary(
      projectPath(root, args.library, "library"), { projectRoot: root },
    );
    const result = {
      schema: "wl-ui-contract-match.v1",
      query: query.id,
      candidates: candidates.length,
      library,
      matches: library.complete ? contractTools.matchUiContracts(query, candidates, {
        limit: args.limit || 5,
      }) : [],
    };
    sendResult(id, {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      isError: !library.complete,
    });
    return true;
  }
  return false;
}

async function dispatchTool(id, name, args) {
  if (typeof name !== "string" || !name.trim()) return sendError(id, -32602, "工具 name 必须是非空 string");
  const tool = TOOLS.find((entry) => entry.name === name);
  if (!tool) return sendError(id, -32601, `未知工具: ${name}`);
  const input = validateSchema(tool.inputSchema, args);
  if (!input.valid) return sendError(id, -32602, `参数校验失败: ${input.errors.join("；")}`);
  if (name === "wl_ui_scan" || name === "wl_ui_fix_dry_run") {
    try {
      for (const key of ["only", "skip"]) if (args[key] !== undefined) expandRuleRange(args[key]);
      if (name === "wl_ui_scan") checkedInteger(args.cursor, 0, 0, Number.MAX_SAFE_INTEGER, "cursor");
    } catch (error) { return sendError(id, -32602, `参数校验失败: ${error.message}`); }
  }
  return core.withMcpInvocation(name, () => executionContext.run({ tool: name, outputSchema: tool.outputSchema, continuation: name === "wl_ui_scan" && args.resultCursor !== undefined }, async () => { try {
    const root = projectRoot(args);
    if (tool.taskAction) {
      const result = runTaskAction(tool.taskAction, { ...args, projectRoot: root });
      if (result.historyOnly) return sendResult(id, { content: [], structuredContent: result });
      if (tool.taskAction !== "doctor-host" && args.detail !== "full") {
        const summary = taskSummary(result, args.project, tool.taskAction);
        const brief = [
          !summary.notice.nextActions.some(action => action.code === "align-runtime" && action.message?.startsWith(summary.reason)) && summary.reason,
          summary.requiredFiles?.length && "参考文件 " + summary.requiredFiles.join("、"),
          ...summary.tools.filter(t => t.inspectedFileCount !== undefined).slice(-2).map(t =>
            t.tool + " 实扫 " + t.inspectedFileCount + " 个文件，留存 " + t.retainedFileCount + " 份文件证据"),
          ...summary.problems.slice(0, 2).map(item => item.id + " " + item.reason),
          summary.browserReview?.message,
          ...summary.notice.nextActions.map(action => action.message),
          summary.eventId && `本条证据用 wl_ui_status 传原 runId 和 eventId=${summary.eventId} 查看。`,
          summary.response.full?.reuseInput && `完整判定用 ${name} 传原参数和 detail="full" 复核。`,
        ].filter(Boolean).join("\n");
        return sendResult(id, { content: brief ? [{ type: "text", text: brief }] : [], structuredContent: summary });
      }
      return sendResult(id, { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result });
    }
    if (name === "wl_ui_scan" && args.resultCursor !== undefined) return dispatchToolBody(id, name, args);
    const target = args.target || args.path || (["wl_ui_scan", "wl_ui_fix_dry_run"].includes(name) ? "src" : undefined);
    const targets = target ? [relative(root, projectPath(root, target, "target")) || "."] : name === "wl_ui_check" ? ["."] : [];
    for (const key of ["exempt", "library"]) if (args[key]) projectPath(root, args[key], key);
    if (!tool.effects.records) return dispatchToolBody(id, name, args);
    const withProfile = !["wl_ui_contract_match", "wl_ui_contract_validate", "wl_ui_drift"].includes(name);
    const resolution = withProfile && resolveCheckProfile({
      projectRoot: root, profile: args.profile, mode: name === "wl_ui_contract_extract" ? undefined : args.mode, runId: args.runId,
    });
    executionContext.getStore().resolution = resolution;
    const execution = beginUiCheck(root, targets, name, args.runId, resolution ? {
      profile: resolution.profile.id, profileSource: resolution.source,
    } : {});
    executionContext.getStore().execution = execution;
    return dispatchToolBody(id, name, { ...args, runId: execution.handle.metadata.runId });
  } catch (error) {
    return sendResult(id, { content: [{ type: "text", text: `❌ 工具执行异常: ${error.message}` }], isError: true });
  } }));
}

async function dispatchToolBody(id, name, args) {
  try {
    if (name === "wl_ui_check") {
      const result = await runScanner("check", args);
      sendResult(id, {
        content: [{ type: "text", text: result.text }],
        isError: result.code !== 0,
      });
      return;
    }
    if (name === "wl_ui_scan") {
      const result = await runScanner("scan", args);
      sendResult(id, {
        content: [{ type: "text", text: result.text }],
        ...(result.structuredContent ? { structuredContent: result.structuredContent } : {}),
        isError: result.code !== 0,
      }, args.output === "markdown");
      return;
    }
    if (name === "wl_ui_fix_dry_run") {
      const result = await runScanner("fix", args);
      sendResult(id, {
        content: [{ type: "text", text: result.text }],
        isError: result.code !== 0,
      });
      return;
    }
    if (name === "wl_ui_skill_prompt") {
      sendResult(id, { content: [{ type: "text", text: skillPrompt() }] });
      return;
    }
    if (name === "wl_ui_route_intent") {
      sendResult(id, {
        content: [
          { type: "text", text: JSON.stringify(routeIntent(args), null, 2) },
        ],
      });
      return;
    }
    if (name === "wl_ui_detect_skin") {
      const result = await detectSkin(args);
      sendResult(id, {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      });
      return;
    }
    if (name === "wl_ui_list_rules") {
      const loader = await import("../standards/rules-loader.mjs");
      const { profile } = executionContext.getStore().resolution;
      const rules = loader.listRules({
        category: args.category,
        severity: args.severity,
        autoFixable: args.autoFixable,
      }).filter(rule => ruleEnabledForProfile(rule, profile.id));
      const summary = rules.map((r) => ({
        id: r.id,
        severity: r.severity,
        category: r.category,
        title: r.title,
        autoFixable: !!r.autoFixable,
      }));
      sendResult(id, {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { profile: profile.id, total: summary.length, rules: summary },
              null,
              2,
            ),
          },
        ],
      });
      return;
    }
    if (name === "wl_ui_describe_rule") {
      const loader = await import("../standards/rules-loader.mjs");
      const rule = loader.getRule(args.id);
      const { profile } = executionContext.getStore().resolution;
      if (!rule || !ruleEnabledForProfile(rule, profile.id)) {
        sendResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { ok: false, profile: profile.id, reason: rule ? `规则 ${args.id} 不适用于当前预设 ${profile.id}` : `规则 ${args.id} 未注册` },
                null,
                2,
              ),
            },
          ],
        });
        return;
      }
      const effective = ruleForProfile(rule, profile);
      sendResult(id, {
        content: [{ type: "text", text: JSON.stringify(effective, null, 2) }],
      });
      return;
    }
    if (name === "wl_ui_drift") {
      const { drift, formatDriftJson } = await import("../scanner/drift.mjs");
      try {
        const baseline = JSON.parse(args.baselineJson);
        const current = JSON.parse(args.currentJson);
        const result = drift(baseline, current);
        sendResult(id, {
          content: [{ type: "text", text: formatDriftJson(result) }],
        });
      } catch (e) {
        sendResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { ok: false, reason: String(e.message) },
                null,
                2,
              ),
            },
          ],
        });
      }
      return;
    }
    if (name === "wl_ui_recommend_flow") {
      sendResult(id, {
        content: [
          {
            type: "text",
            text: JSON.stringify(recommendFromScan(args), null, 2),
          },
        ],
      });
      return;
    }
    if (await dispatchContractTool(id, name, args)) return;
    sendError(id, -32601, `未知工具: ${name}`);
  } catch (e) {
    sendResult(id, {
      content: [{ type: "text", text: `❌ 工具执行异常: ${e.message}` }],
      isError: true,
    });
  }
}

process.stdin.setEncoding("utf8");
let buffer = "";
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
      continue;
    }
    const checked = validateRequest(msg);
    if (checked.error) { send(checked.error); continue; }
    if (checked.notification) continue;
    const { id, method, params = {} } = checked.request;
    if (method === "initialize") {
      sendResult(id, {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "wl-skills-ui", version: PKG.version },
        instructions: core.MCP_RECEIPT_GUIDANCE,
      });
    } else if (method === "tools/list") {
      sendResult(id, { tools: publicMcpTools() });
    } else if (method === "tools/call") {
      dispatchTool(id, params.name, params.arguments === undefined ? {} : params.arguments);
    } else if (method === "ping") {
      sendResult(id, {});
    } else {
      sendError(id, -32601, `Method not found: ${method}`);
    }
  }
});
