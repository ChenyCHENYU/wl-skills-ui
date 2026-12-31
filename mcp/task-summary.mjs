// 不改变本地回执。摘要与详情复用同一次判定，查询详情不会重新生成计划或运行检查。
const fields = (record, keys) => Object.fromEntries(keys.filter(key => record?.[key] !== undefined).map(key => [key, record[key]]));

export function taskSummary(result, project, action) {
  const decision = result.decision || result;
  const tools = result.tools || [];
  const steps = result.taskSteps || (result.stepId ? [{
    stepId: result.stepId, task: result.task, targets: result.targets, skills: decision.selectedSkills,
    pendingChecks: decision.requiredChecks, scopeGaps: [], validationStatus: result.validationStatus,
  }] : []);
  // The latest plan is only one step. Coverage spans every plan in this run.
  const targets = new Set(result.targets || result.notice.targets || []);
  for (const step of steps) for (const target of step.targets || []) targets.add(target);
  const checked = new Set();
  const problems = [];
  let overBudget = false;
  for (const tool of tools) {
    if (tool.checkedSnapshot?.omitted?.some(file => file.reason === "snapshot-budget")) overBudget = true;
    for (const file of tool.checkedFiles || []) checked.add(file.path);
    for (const check of tool.checks || []) {
      if (["failed", "unverified", "skipped"].includes(check.status)) {
        problems.push({ tool: tool.tool, stepId: tool.stepId, id: check.id, status: check.status, reason: check.reason?.slice(0, 180) });
      }
    }
  }
  problems.sort((a, b) => Number(b.status === "failed") - Number(a.status === "failed"));
  const notice = fields(result.notice, [
    "schemaVersion", "packageName", "packageVersion", "runId", "stepId", "decision", "skills", "rules", "requiredChecks",
    "executionStatus", "validationStatus", "displayEvidence", "summary", "pendingVerification", "action", "unverified",
  ]);
  const limit = (list, count) => (list || []).slice(0, count);
  const completed = step => ["passed", "not-applicable"].includes(step.validationStatus);
  const failuresFirst = (a, b) => Number(b.validationStatus === "failed") - Number(a.validationStatus === "failed");
  const open = steps.filter(step => !completed(step)).sort(failuresFirst);
  const pending = new Set(open.map(step => step.stepId));
  const recent = [...tools].reverse();
  const focus = tools.length <= 5 ? tools : recent.sort((a, b) =>
    failuresFirst(a, b) || Number(pending.has(b.stepId)) - Number(pending.has(a.stepId))).slice(0, 5).reverse();
  const nextActions = limit(result.notice.nextActions, 3).map(action => fields(action, ["code", "message"]));
  if (overBudget) nextActions.unshift({ code: "split-targets", message: "扫描文件数超出可留存证据的上限。按子目录拆分为更小的目标，分别建立计划、复验并核对每组状态。" });
  const summary = {
    ...fields(result, ["runId", "eventId", "stepId", "packageName", "packageVersion", "ready", "executionStatus", "validationStatus",
      "stale", "outdatedChecker", "planStale", "pendingChecks", "executionOrderUnverified", "recordPath", "browserReview"]),
    ...fields(decision, ["status", "profile", "profileSource", "applicable", "action", "scope", "requiredChecks", "requiredFiles", "requiredRules", "ruleRefs", "selectedSkills", "reason"]),
    notice: { ...notice, nextActions,
      validationIssues: limit(result.notice.validationIssues, 3) },
    targets: limit([...targets], 6),
    gaps: limit(result.gaps, 3),
    missingInputs: limit(decision.missingInputs, 6),
    scopeGaps: limit(result.scopeGaps, 4),
    taskSteps: limit([...open, ...steps.filter(completed)], 5).map(step => ({
      ...fields(step, ["stepId", "planEventId", "skills", "pendingChecks", "validationStatus", "planStale"]),
      task: step.task?.slice(0, 80), targets: limit(step.targets, 2), scopeGapCount: step.scopeGaps.length,
    })),
    tools: focus.map(tool => ({
      ...fields(tool, ["stepId", "eventId", "planEventId", "tool", "executionStatus", "validationStatus", "exitCode", "durationMs"]),
      ...fields(tool.summary, ["profile", "profileSource"]),
      inspectedFileCount: tool.summary?.checkedFiles, retainedFileCount: tool.checkedFiles?.length || 0,
    })),
    problems: limit(problems, 4),
    coverage: { stepCount: steps.length, openStepCount: open.length, toolCount: tools.length, checkedFileCount: checked.size,
      targetCount: targets.size, scopeGapCount: result.scopeGaps?.length || 0, problemCount: problems.length, overBudget },
    response: { detail: "summary", ...(result.runId ? { full: { tool: "wl_ui_status", arguments: { project, runId: result.runId, detail: "full" } } } : {}) },
  };
  if (action === "route" || action === "explain") {
    Object.assign(summary, fields(decision, ["candidates", "skillDetails", "baselineRules", "applicableConstraints", "independentSkills", "routingStatus", "runtime"]));
    summary.response.full = { tool: `wl_ui_${action}`, reuseInput: true, detail: "full" };
  }
  return summary;
}
