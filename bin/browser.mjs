// Node test runner only. The caller owns navigation; no browser or project script is started here.
import { isDeepStrictEqual } from "node:util";
import { measureLayout, compareLayout } from "./browser-layout.mjs";
import { browserSources, browserSourcesFresh, beginUiCheck, finishUiCheck, journeyFields, resolveCheckProfile, taskOptions } from "./task-integration.mjs";
import core from "./task-observability.cjs";
export { measureLayout, compareLayout };

async function runScenario(id, {
  scenario, sources, runId = process.env.WL_TASK_RUN_ID, projectRoot = process.cwd(),
} = {}, sample) {
  if (!runId || typeof scenario !== "string" || !/^[\p{L}\p{N}_.-]{1,64}$/u.test(scenario)) {
    throw new Error("浏览器回查需要已有任务 runId 和独立场景名称（中英文、数字、点、下划线或短横线）");
  }
  const opts = taskOptions(projectRoot, { runId });
  const plan = core.latestTask(opts);
  if (!plan?.targets.length || !plan.decision.ready || !plan.decision.action?.checksAllowed) {
    throw new Error("请先在当前工程用 wl-ui task 指定目标并确认本步可以检查");
  }
  const sourceEvidence = browserSources(opts.projectRoot, sources);
  const { profile, source } = resolveCheckProfile({ projectRoot, runId });
  const check = beginUiCheck(projectRoot, plan.targets, id + "/" + scenario, runId,
    { profile: profile.id, profileSource: source });
  let result;
  let phase = "操作或采样";
  try {
    if (check.handle.record.planEventId !== plan.eventId) throw new Error("任务步骤已改变，请重新确认目标");
    result = await sample(label => { phase = label; });
    if (result.status === "passed" && !browserSourcesFresh(sourceEvidence, opts.projectRoot)) {
      result = { ...result, status: "unverified", reason: "关联源码发生变化或不可读取，请核对后重新验证" };
    }
  } catch (error) {
    // A Playwright exception may include private page text. Only the test runner sees it.
    finishUiCheck(check, { exitCode: 1, validationStatus: "unverified", checkedFiles: [], summary: { scenario, sourceEvidence },
      checks: [{ id, status: "unverified", reason: phase + "中断，请查看本次测试" }] });
    throw error;
  }
  const { status, reason, summary } = result;
  const receipt = finishUiCheck(check, { exitCode: status === "passed" ? 0 : 1, requireComplete: true, validationStatus: status,
    checks: [{ id, status, reason }], checkedFiles: [], summary: { scenario, sourceEvidence, ...summary } });
  if (receipt.validationStatus !== "passed") {
    throw new Error(scenario + " · " + (status === "passed" ? "源文件变化或采样范围不完整，请重新验证" : reason));
  }
  return receipt;
}

function layoutResult(before, after) {
  const comparison = compareLayout(before, after);
  const status = { stable: "passed", changed: "failed", incomparable: "unverified" }[comparison.status];
  const reason = comparison.reason || comparison.changes.slice(0, 4)
    .map(c => c.field.endsWith("Locked") ? c.field + (c.after ? " 新增滚动锁" : " 滚动锁被解除")
      : c.field + " " + c.before + "→" + c.after + "px").join("、") || "往返前后尺寸和滚动范围稳定";
  return { status, reason, summary: { before, after, comparison } };
}

export async function checkLayout(locator, exercise, options) {
  return runScenario("browser-layout", options, async () => {
    const before = await locator.evaluate(measureLayout);
    if (!before.rendered) throw new Error("首次采样时目标不可见，请等待页面显示后重试");
    await exercise();
    return layoutResult(before, await locator.evaluate(measureLayout));
  });
}

// Project-defined keys and values stay in memory. Copy reactive fields before
// the next action so a mutation cannot retroactively change the saved sample.
const plain = value => value && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const scalar = v => v === null || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v);

function copyField(value, nested, parents = new Set()) {
  if (scalar(value)) return value;
  if (!nested) {
    if (Array.isArray(value) && Array.from(value).every(scalar)) return [...value];
    throw new Error("页面状态只支持字符串、有限数字、布尔值、null 或它们的一维数组");
  }
  if (parents.has(value) || (!Array.isArray(value) && !plain(value))) {
    throw new Error("表单字段请使用无循环引用的普通对象、数组或基础值");
  }
  parents.add(value);
  const copy = item => copyField(item, true, parents);
  const output = Array.isArray(value) ? Array.from(value, copy)
    : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]));
  parents.delete(value);
  return output;
}

async function snapshotState(read, nested = false) {
  if (read === undefined) return new Map();
  const data = await read();
  const fields = plain(data) ? Object.entries(data) : [];
  if (!fields.length) throw new Error(nested ? "请返回非空的表单或回填对象" : "请返回非空的页面状态对象，或省略 state");
  return new Map(fields.map(([name, value]) => [name, copyField(value, nested)]));
}

async function visibleLayout(locator) {
  if (!await locator.isVisible()) return null;
  const sample = await locator.evaluate(measureLayout);
  return sample.rendered ? sample : null;
}

// Two mutually exclusive page markers also work for cached views without a URL change.
export async function checkJourney(origin, destination, { open, back, state }, options) {
  return runScenario("browser-journey", options, async setPhase => {
    const views = () => Promise.all([visibleLayout(origin), visibleLayout(destination)]);
    setPhase("出发前采样");
    if (typeof open !== "function" || typeof back !== "function") throw new Error("请同时提供进入与返回操作");
    const [before, alreadyThere] = await views();
    if (!before || alreadyThere) {
      return { status: "unverified", reason: "出发前应只显示起始页，未执行操作", summary: { phase: "start" } };
    }
    const expected = await snapshotState(state);
    setPhase("进入目标页");
    await open();
    const [stillHere, arrived] = await views();
    if (stillHere || !arrived) {
      return { status: "failed", reason: !arrived ? "未进入目标页，未执行返回" : "起始页仍可见，未执行返回",
        summary: { phase: "open" } };
    }
    setPhase("返回起始页");
    await back();
    const [after, stillThere] = await views();
    if (!after || stillThere) {
      return { status: "failed", reason: !after ? "未返回起始页" : "返回后目标页仍可见", summary: { phase: "back" } };
    }
    setPhase("返回后采样");
    const actual = await snapshotState(state);
    const keys = [...new Set([...expected.keys(), ...actual.keys()])];
    const changes = keys.flatMap((key, index) => isDeepStrictEqual(expected.get(key), actual.get(key))
      ? [] : [Object.hasOwn(journeyFields, key) ? journeyFields[key].label : "第 " + (index + 1) + " 项"]);
    const layout = layoutResult(before, after);
    const stateKeys = Object.keys(journeyFields).filter(key => expected.has(key) && actual.has(key));
    const summary = { phase: "compare", ...layout.summary, stateFields: expected.size, stateKeys, changedFields: changes.length };
    if (changes.length) {
      const issue = layout.status === "passed" ? "" : "，" + layout.reason;
      return { status: "failed", reason: "返回后状态未恢复（" + changes.slice(0, 4).join("、") + "）" + issue, summary };
    }
    return { status: layout.status, reason: layout.reason + (expected.size ? "，已核对页面状态" : "，未采样页面状态"), summary };
  });
}

const transitions = new Map([["visible", "hidden"], ["hidden", "visible"], ["enabled", "disabled"], ["disabled", "enabled"]]);
const labels = { visible: "可见", hidden: "隐藏", enabled: "可用", disabled: "禁用" };

// A real state transition is required. Do not trust the return value of the exercise.
// The caller knows when data, animations and other asynchronous effects have settled.
export async function checkInteraction(locator, exercise, options) {
  const to = options?.to;
  const from = transitions.get(to);
  if (!from) throw new Error("目标状态须为 visible、hidden、enabled 或 disabled");
  async function state() {
    if (!await locator.isVisible()) return "hidden";
    if (to === "visible" || to === "hidden") return "visible";
    return await locator.isEnabled() ? "enabled" : "disabled";
  }
  return runScenario("browser-interaction", options, async () => {
    const before = await state();
    if (before !== from) {
      return { status: "unverified", reason: "操作前应为" + labels[from] + "，实测" + labels[before] + "，未执行操作",
        summary: { before, to } };
    }
    await exercise();
    const after = await state();
    return { status: after === to ? "passed" : "failed", summary: { before, after, to },
      reason: labels[before] + "→" + labels[after] + (after === to ? "" : "，预期" + labels[to]) };
  });
}

// Only observe operation-specific counters supplied by the test. Never call a
// service or retry a write. Check again just before the next user action so an
// unexpected background write cannot be counted as the requested retry.
async function counter(read, label) {
  const current = async () => {
    const n = await read();
    if (!Number.isSafeInteger(n) || n < 0) throw new Error("请读取实际" + label + "请求累计次数");
    return n;
  };
  const initial = await current();
  return async () => (await current()) - initial;
}

async function observeForm(save, flow, setPhase, steps, markers) {
  setPhase("提交前采样");
  if (![...steps, "requests", "draft", "result"].every(key => typeof flow[key] === "function")
    || ![...markers, save].every(locator => typeof locator?.isVisible === "function")
    || typeof save.isEnabled !== "function") {
    throw new Error("请提供完整的表单操作、提示定位器与采样，未执行操作");
  }
  const writes = await counter(flow.requests, "写");
  const reads = steps.includes("reread") ? await counter(flow.reads, "回读") : null;
  const summary = { phase: "start", writes: 0 };
  const fail = (reason, status = "failed") => ({ status, reason, summary });
  const enabled = async () => await save.isVisible() && await save.isEnabled();
  const blocked = async () => await save.isVisible() && !await save.isEnabled();
  const ready = await enabled() && !(await Promise.all(markers.map(marker => marker.isVisible()))).some(Boolean);
  if (!ready) return { error: fail("请在表单可提交且没有旧提示时开始，未执行操作", "unverified") };
  const target = flow.expected === undefined ? null : await snapshotState(() => flow.expected, true);
  const checkCounts = async (label, expectedWrites, expectedReads = 0) => {
    summary.writes = await writes();
    if (reads) summary.reads = await reads();
    if (summary.writes !== expectedWrites) return fail(label + "应累计发出 " + expectedWrites + " 次写请求，实测 " + summary.writes + " 次");
    if (reads && summary.reads !== expectedReads) return fail(label + "应累计发出 " + expectedReads + " 次回读请求，实测 " + summary.reads + " 次");
  };
  const step = async (key, label, total, readTotal) => {
    setPhase(label);
    summary.phase = key;
    const unexpected = await checkCounts(label + "前", summary.writes, summary.reads);
    if (unexpected) return unexpected;
    await flow[key]();
    return checkCounts(label + "后", total, readTotal);
  };
  return { summary, fail, enabled, blocked, target, step, checkCounts };
}

// Use only with a definitive rejection simulated by the calling browser test.
export async function checkSubmission(save, flow, options) {
  return runScenario("browser-submission", options, async setPhase => {
    const { validation, failure, draft, result } = flow;
    const setup = await observeForm(save, flow, setPhase,
      ["invalid", "edit", "submit", "reject", "retry", "resolve"], [validation, failure]);
    if (setup.error) return setup.error;
    const { summary, fail, enabled, blocked, target, step, checkCounts } = setup;
    let error = await step("invalid", "校验拦截", 0);
    if (error) return error;
    if (!await validation.isVisible() || await failure.isVisible()) return fail("无效输入未触发表单校验提示");
    error = await step("edit", "修正输入", 0);
    if (error) return error;
    if (!await enabled() || await validation.isVisible() || await failure.isVisible()) return fail("修正后仍有错误提示或提交按钮不可用");
    const before = await snapshotState(draft, true);
    summary.draftFields = before.size;
    error = await step("submit", "首次提交", 1);
    if (error) return error;
    if (!await blocked()) return fail("首次提交期间按钮未保持可见且禁用");
    error = await step("reject", "模拟保存失败", 1);
    if (error) return error;
    if (!await failure.isVisible()) return fail("保存失败后未显示错误提示");
    if (!await enabled()) return fail("保存失败后提交按钮未恢复可用");
    if (!isDeepStrictEqual(before, await snapshotState(draft, true))) return fail("保存失败后草稿发生变化，未执行重试");
    error = await step("retry", "手动重试", 2);
    if (error) return error;
    if (!await blocked()) return fail("手动重试期间按钮未保持可见且禁用");
    error = await step("resolve", "成功回填", 2);
    if (error) return error;
    if (await failure.isVisible() || await validation.isVisible()) return fail("重试成功后仍有错误提示");
    const actual = await snapshotState(result, true);
    error = await checkCounts("回填时", 2);
    if (error) return error;
    summary.resultFields = actual.size;
    if (!isDeepStrictEqual(target ?? before, actual)) return fail("重试后回填内容与预期不符，请核对记录和字段");
    return { status: "passed", reason: "校验已拦截，失败后草稿保留且可重试，两次提交均已锁定，回填符合预期", summary };
  });
}

// A matching read can observe the desired data but cannot attribute the write.
// Never report a confirmed save on this path, including in the return value.
export async function checkUncertainSubmission(save, flow, options) {
  const receipt = await runScenario("browser-uncertain-submission", options, async setPhase => {
    const { uncertainty, observed = uncertainty, success, draft, result } = flow;
    if (typeof flow.reads !== "function") throw new Error("请提供回读请求计数，未执行操作");
    const setup = await observeForm(save, flow, setPhase,
      ["submit", "lose", "reread"], [...new Set([uncertainty, observed, success])]);
    if (setup.error) return setup.error;
    const { summary, fail, blocked, target, step, checkCounts } = setup;
    const before = await snapshotState(draft, true);
    Object.assign(summary, { businessOutcome: "unknown", draftFields: before.size });
    const inspect = async (marker, phase) => {
      if (await success.isVisible()) return fail(phase + "误报保存成功，尚未收到写入确认");
      if (!await marker.isVisible()) return fail(phase + "未提示写入结果待确认");
      if (!await blocked()) return fail(phase + "提交按钮应保持禁用，避免重复写入");
      if (!isDeepStrictEqual(before, await snapshotState(draft, true))) return fail(phase + "草稿发生变化");
    };
    let error = await step("submit", "首次提交", 1);
    if (error) return error;
    if (!await blocked()) return fail("首次提交期间按钮未保持可见且禁用");
    if (await success.isVisible()) return fail("提交期间提前提示保存成功");
    error = await step("lose", "丢失写入确认", 1) || await inspect(uncertainty, "确认丢失后");
    if (error) return error;
    error = await step("reread", "只读核对", 1, 1) || await inspect(observed, "回读后");
    if (error) return error;
    const actual = await snapshotState(result, true);
    summary.resultFields = actual.size;
    error = await checkCounts("回读完成时", 1, 1);
    if (error) return error;
    if (!isDeepStrictEqual(target ?? before, actual)) return fail("回读展示内容与预期不符，请核对记录和字段");
    return { status: "passed", reason: "草稿保留、提交锁定、仅回读一次。界面行为符合预期，原写入结果仍待确认", summary };
  });
  return { ...receipt, businessOutcome: "unknown" };
}
