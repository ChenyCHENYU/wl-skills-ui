import { test, expect } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browserProject } from "../receipt.ts";
import { checkInteraction, checkJourney, checkLayout, checkSubmission, checkUncertainSubmission } from "@agile-team/wl-skills-ui/browser";

test("跨页要求起点、到达、返回互斥，操作中断不冒充失败或成功", async ({ page }) => {
  const task = browserProject("<template><main>列表</main></template>");
  const opts = { ...task, scenario: "详情往返" };
  const list = page.locator("main");
  const detail = page.locator("article");
  try {
    await page.setContent('<main>列表</main><article hidden>详情</article>');
    expect(task.cli("task", "检查跨页交互", "--target", task.target)).toContain("checkJourney");
    const noop = async () => {};
    const open = async () => page.setContent("<article>详情</article>");
    const back = async () => page.setContent("<main>列表</main>");
    await checkLayout(list, noop, opts);
    expect(task.status().browserReview).toMatchObject({ status: "unverified", layouts: 1, journeys: 0 });
    await expect(checkJourney(list, list, { open, back }, opts)).rejects.toThrow("未执行操作");
    expect(task.status().browserReview.status).toBe("unverified");
    let returned = false;
    await expect(checkJourney(list, detail, { open: noop, back: async () => { returned = true; } }, opts)).rejects.toThrow("未进入目标页");
    expect(returned).toBe(false);
    expect(task.status().browserReview).toMatchObject({ status: "failed", layouts: 1, journeys: 1, passed: 1 });
    expect(task.status().browserReview.message).toMatch(/^浏览器检查失败，1\/2 个场景未通过.*详情往返.*未进入目标页/);
    const both = async () => page.setContent("<main>列表</main><article>详情</article>");
    await expect(checkJourney(list, detail, { open: both, back }, opts)).rejects.toThrow("起始页仍可见");
    await back();
    await expect(checkJourney(list, detail, { open, back: noop }, opts)).rejects.toThrow("未返回起始页");
    await back();
    await expect(checkJourney(list, detail, { open, back: both }, opts)).rejects.toThrow("返回后目标页仍可见");
    await back();
    await expect(checkJourney(list, detail, { open, back: async () => { throw new Error("敏感异常"); } }, opts)).rejects.toThrow("敏感异常");
    expect(task.status().browserReview.message).toContain("返回起始页中断");
    await back();
    await expect(checkJourney(list, detail, { open, back: async () => page.setContent('<main style="height:300px">列表</main>') }, opts))
      .rejects.toThrow("target.height");
    await back();
    await checkJourney(list, detail, { open, back }, opts);
    expect(task.status().browserReview).toMatchObject({ status: "passed", journeys: 1, withState: 0, layouts: 1, passed: 2 });
    expect(task.cli("status", "--json")).not.toContain("敏感异常");
  } finally {
    task.dispose();
  }
});

test("跨页筛选、页码和选中行按值核对，同场景复查不留业务值和地址", async ({ page }) => {
  const task = browserProject("<template><main>列表</main></template>");
  const opts = { ...task, scenario: "状态保持" };
  const list = page.locator("main");
  const detail = page.locator("article");
  try {
    task.cli("task", "检查详情返回后筛选条件、草稿、页码、选中行和排序是否恢复", "--target", task.target);
    await page.setContent(`<main><input value="本地样本"><output>7</output><input type="checkbox" checked value="样本行">
      <input type="hidden" data-testid="draft" value="草稿内容样本">
      <select><option value="私有排序字段">降序</option></select>
      <button onclick="this.parentNode.hidden=true;document.querySelector('article').hidden=false">详情</button></main>
      <article hidden><button onclick="this.parentNode.hidden=true;document.querySelector('main').hidden=false">返回</button></article>`);
    const open = () => list.getByRole("button").click();
    const back = () => detail.getByRole("button").click();
    const selected: string[] = [];
    const state = async () => {
      selected.splice(0, selected.length, ...await list.locator(":checked").evaluateAll(nodes => nodes.map(el => (el as HTMLInputElement).value)));
      return { filter: await list.getByRole("textbox").inputValue(), page: Number(await list.locator("output").textContent()),
        selected, draft: await list.getByTestId("draft").inputValue(), sort: await list.getByRole("combobox").inputValue(),
        "自定义敏感键": "https://journey.invalid/sample" };
    };
    await checkJourney(list, detail, { open, back }, opts);
    expect(task.status().browserReview).toMatchObject({ status: "unverified", missingStateKeys: ["filter", "page", "selected", "draft", "sort"] });
    await checkJourney(list, detail, { open, back, state: async () => ({ filter: (await state()).filter, "自定义敏感键": true }) }, opts);
    const incomplete = task.status().browserReview;
    expect(incomplete).toMatchObject({ status: "unverified", missingStateKeys: ["page", "selected", "draft", "sort"] });
    expect(incomplete.message).toMatch(/^浏览器待补验.*state.*页码（page）.*草稿（draft）/);
    expect(incomplete.message).not.toContain("筛选条件");
    await expect(checkJourney(list, detail, { open, back, state: () => ({}) }, opts)).rejects.toThrow("非空");
    await expect(checkJourney(list, detail, { open, back, state: () => ({ page: NaN }) }, opts)).rejects.toThrow("有限数字");
    await expect(checkJourney(list, detail, { open, state, back: async () => {
      await back();
      await list.getByRole("textbox").clear();
      await list.locator("output").evaluate(el => { el.textContent = "1"; });
      await list.getByRole("checkbox").uncheck();
    } }, opts)).rejects.toThrow("筛选条件、页码、选中行");
    expect(task.status().browserReview).toMatchObject({ status: "failed", journeys: 1, withState: 1 });
    expect(task.cli("status")).toMatch(/浏览器检查失败.*筛选条件、页码、选中行/);
    await list.getByRole("textbox").fill("本地样本");
    await list.getByRole("checkbox").check();
    await checkJourney(list, detail, { open, back, state }, opts);
    expect(task.status().browserReview).toMatchObject({ status: "passed", journeys: 1, withState: 1, passed: 1 });
    const full = task.cli("status", "--json");
    expect(full).not.toMatch(/本地样本|样本行|自定义敏感键|journey\.invalid|草稿内容样本|私有排序字段/);
    expect(JSON.parse(full).tools[0].summary.stateKeys).toEqual(["filter", "page", "selected", "draft", "sort"]);
    await checkJourney(list, detail, { open, back, state: async () => ({ page: (await state()).page }) }, opts);
    expect(task.status().browserReview).toMatchObject({ status: "unverified", missingStateKeys: ["filter", "selected", "draft", "sort"] });
    await checkJourney(list, detail, { open, back, state: async () => {
      const { filter, selected, draft, sort } = await state();
      return { filter, selected, draft, sort };
    } }, { ...opts, scenario: "其他状态" });
    expect(task.status().browserReview).toMatchObject({ status: "passed", journeys: 2, withState: 2 });
    writeFileSync(join(task.projectRoot, task.target), "<template><main>已更改</main></template>");
    expect(task.status().browserReview.status).toBe("stale");
  } finally {
    task.dispose();
  }
});

test("同一任务下浏览器证据独立于静态检查，按场景复查并可过期", async ({ page }) => {
  const { projectRoot, runId, target, cli, status, dispose } = browserProject('<template><main style="height:100px;overflow:auto">订单</main></template>');
  const opts = { projectRoot, scenario: "订单往返", runId };
  try {
    await page.setContent('<main style="height:100px;overflow:auto">订单</main>');
    const area = page.locator("main");
    const roundTrip = async () => {
      await area.evaluate(el => { el.setAttribute("hidden", ""); });
      await area.evaluate(el => { el.removeAttribute("hidden"); });
    };
    await expect(checkLayout(area, roundTrip, opts)).rejects.toThrow("wl-ui task");
    cli("task", "检查滚动布局", "--target", target, "--profile", "robot-admin");
    expect(status().browserReview.status).toBe("unverified");
    await expect(checkLayout(area, async () => { throw new Error("样本内容"); }, opts)).rejects.toThrow("样本内容");
    expect(status().browserReview.status).toBe("unverified");
    await checkLayout(area, async () => {
      expect(status().browserReview.status).toBe("unverified");
      await roundTrip();
    }, opts);
    expect(status().validationStatus).not.toBe("passed");
    cli("scan", "--target", target, "--output", "summary");
    expect(status().validationStatus).toBe("passed");
    await expect(checkLayout(area, async () => {
      await area.evaluate(el => { el.setAttribute("hidden", ""); });
    }, opts)).rejects.toThrow("相同窗口");
    expect(status().validationStatus).not.toBe("passed");
    await area.evaluate(el => { el.removeAttribute("hidden"); });
    await expect(checkLayout(area, async () => {
      await area.evaluate(el => { el.innerHTML = '<section style="height:600px">样本内容</section>'; });
    }, opts)).rejects.toThrow("target.scrollHeight");
    await area.evaluate(el => { el.textContent = "订单"; });
    await checkLayout(area, roundTrip, { ...opts, scenario: "其他弹层" });
    const failed = status();
    expect(failed.validationStatus).toBe("failed");
    expect(failed.browserReview).toMatchObject({ scenarios: 2, passed: 1, status: "failed" });
    expect(failed.problems[0].reason).toContain("target.scrollHeight");
    await checkLayout(area, roundTrip, opts);
    expect(status().validationStatus).toBe("passed");
    expect(cli("status")).toContain("通过 2/2");
    expect(cli("status", "--json")).not.toContain("样本内容");
    writeFileSync(join(projectRoot, target), "<template><main>改版</main></template>");
    expect(status().browserReview.status).toBe("stale");
  } finally {
    dispose();
  }
});

test("几何尺寸相同，识别弹层滚动锁残留和完全透明的祖先", async ({ page }) => {
  const { projectRoot, runId, target, cli, status, dispose } = browserProject("<template><main>订单</main></template>");
  const opts = { projectRoot, scenario: "弹窗关闭", runId };
  try {
    await page.setContent("<!doctype html><style>body{height:200vh}</style><main>订单</main>");
    cli("task", "检查弹窗关闭后的滚动布局", "--target", target, "--profile", "robot-admin");
    const area = page.locator("main");
    const body = page.locator("body");
    await expect(checkLayout(area, async () => {
      await body.evaluate(el => { el.style.overflow = "hidden"; });
    }, opts)).rejects.toThrow("body.scrollYLocked");
    expect(status().browserReview.message).toContain("新增滚动锁");
    await body.evaluate(el => { el.style.overflow = ""; });
    await expect(checkLayout(area, async () => {
      await body.evaluate(el => { el.style.opacity = "0"; });
    }, opts)).rejects.toThrow("目标可见");
    await body.evaluate(el => { el.style.opacity = ""; });
    await checkLayout(area, async () => {
      await body.evaluate(el => { el.style.overflow = "hidden"; });
      await body.evaluate(el => { el.style.overflow = ""; });
    }, opts);
    expect(status().browserReview).toMatchObject({ layouts: 1, status: "passed" });
  } finally {
    dispose();
  }
});

test("交互回执要求真实状态变化，布局成功无法掩盖提交失败", async ({ page }) => {
  const { projectRoot, runId, target, cli, status, dispose } = browserProject("<template><button>保存</button></template>");
  const options = { projectRoot, scenario: "提交锁", runId, to: "disabled" } as const;
  try {
    await page.setContent("<button>私有数据</button>");
    const button = page.getByText("私有数据");
    expect(cli("task", "检查弹窗按钮的重复提交", "--target", target, "--profile", "robot-admin")).toContain("checkInteraction");
    let ran = false;
    await expect(checkInteraction(button, async () => { ran = true; }, { ...options, to: "enabled" })).rejects.toThrow("未执行操作");
    expect(ran).toBe(false);
    expect(status().browserReview.status).toBe("unverified");
    await expect(checkInteraction(button, async () => { throw new Error("私有数据"); }, options)).rejects.toThrow("私有数据");
    expect(status().browserReview.status).toBe("unverified");
    await expect(checkInteraction(button, async () => { await button.click(); }, options)).rejects.toThrow("预期禁用");
    await checkLayout(button, async () => { await button.click(); }, options);
    const failed = status();
    expect(failed.browserReview).toMatchObject({ layouts: 1, interactions: 1, passed: 1, status: "failed" });
    expect(failed.browserReview.message).toContain("提交锁");
    expect(failed.problems[0].reason).toContain("可用→可用");
    await checkInteraction(button, async () => {
      expect(status().browserReview.status).toBe("unverified");
      await button.evaluate(el => el.setAttribute("disabled", ""));
    }, options);
    expect(status().browserReview).toMatchObject({ status: "passed", passed: 2 });
    expect(cli("status", "--json")).not.toContain("私有数据");
    writeFileSync(join(projectRoot, target), "<template><button>更新</button></template>");
    expect(status().browserReview.status).toBe("stale");
  } finally {
    dispose();
  }
});

test("表单恢复按阶段检查，拦截写入、重复调用、草稿丢失和错误回填均不可当作通过", async ({ page }) => {
  const task = browserProject("<template><main>编辑</main></template>");
  const opts = { ...task, scenario: "编辑恢复" };
  const save = page.locator("button");
  const field = page.locator("input");
  const validation = page.locator("#invalid");
  const failure = page.locator("#failed");
  const setup = () => page.setContent(`<input><button onclick="if (!document.querySelector('input').value) invalid.hidden=false; else this.disabled=true">提交</button>
    <p id="invalid" hidden>请填入内容</p><p id="failed" hidden>请重试</p><output>原值</output>`);
  const lock = async () => { await save.click(); writes++; };
  let writes = 12;
  const fields = [{ item: "敏感数据", quantity: 3, batch: ["A", "B"] }];
  const flow = {
    validation, failure, requests: () => writes,
    draft: async () => ({ 字段别名: await field.inputValue(), ids: fields }),
    result: async () => ({ 字段别名: await page.locator("output").textContent(), ids: fields }),
    invalid: async () => { await save.click(); },
    edit: async () => {
      await field.fill("内部名称");
      await validation.evaluate(el => el.setAttribute("hidden", ""));
    },
    submit: lock,
    reject: async () => {
      await save.evaluate(el => el.removeAttribute("disabled"));
      await failure.evaluate(el => el.removeAttribute("hidden"));
    },
    retry: lock,
    resolve: async () => {
      await page.locator("output").evaluate(el => { el.textContent = document.querySelector("input")!.value; });
      await failure.evaluate(el => el.setAttribute("hidden", ""));
      await save.evaluate(el => el.removeAttribute("disabled"));
    },
  };
  try {
    expect(task.cli("task", "检查表单提交失败后重试和回填", "--target", task.target)).toContain("checkSubmission");
    task.cli("scan", "--target", task.target, "--output", "summary");
    expect(task.status().pendingChecks).toContain("browser-submission");
    await setup();
    await checkInteraction(validation, flow.invalid, { ...opts, to: "visible" });
    expect(task.status().browserReview.status).toBe("unverified");
    await expect(checkSubmission(save, flow, opts)).rejects.toThrow("未执行操作");
    const fails = async (overrides: Partial<typeof flow>, message: string) => {
      await setup();
      await expect(checkSubmission(save, { ...flow, ...overrides }, opts)).rejects.toThrow(message);
    };
    await fails({ requests: () => NaN }, "实际写请求");
    await fails({ invalid: async () => { throw new Error("内部异常"); } }, "内部异常");
    expect(task.status().browserReview).toMatchObject({ status: "unverified", submissions: 1 });
    await fails({ invalid: async () => { writes++; } }, "校验拦截后应累计发出 0 次");
    await fails({ submit: async () => { writes += 2; } }, "实测 2 次");
    await fails({ submit: async () => { writes++; } }, "首次提交期间按钮");
    await fails({ reject: async () => { await failure.evaluate(el => el.removeAttribute("hidden")); } }, "未恢复可用");
    const prior = writes;
    await fails({ reject: async () => { await flow.reject(); fields[0].quantity++; } }, "草稿发生变化");
    expect(writes).toBe(prior + 1);
    await fails({ retry: async () => { writes += 2; } }, "实测 3 次");
    await fails({ resolve: async () => { await flow.resolve(); await page.locator("output").evaluate(el => { el.textContent = "原值"; }); } }, "回填内容与预期不符");
    expect(task.status().browserReview).toMatchObject({ status: "failed", submissions: 1, interactions: 1 });
    await setup();
    await checkSubmission(save, flow, opts);
    await setup();
    await checkSubmission(save, { ...flow, expected: { projected: "内部名称" },
      result: async () => ({ projected: await page.locator("output").textContent() }) }, opts);
    expect(task.status()).toMatchObject({ validationStatus: "passed", browserReview: { status: "passed", submissions: 1, passed: 2 } });
    const json = task.cli("status", "--json");
    expect(json).not.toMatch(/内部异常|字段别名|内部名称|敏感数据/);
    expect(JSON.parse(json).tools.at(-1).summary).toMatchObject({ writes: 2, draftFields: 2, resultFields: 1 });
    writeFileSync(join(task.projectRoot, task.target), "<template><main>已修改</main></template>");
    expect(task.status().browserReview.status).toBe("stale");
  } finally {
    task.dispose();
  }
});

test("保存确认丢失后只允许回读，匹配数据不证明原写入成功", async ({ page }) => {
  const task = browserProject("<template><main>编辑</main></template>");
  const opts = { ...task, scenario: "丢失确认", sources: ["src/useVerifiedEdit.ts"] };
  const editor = join(task.projectRoot, opts.sources[0]);
  const save = page.locator("button");
  const draft = page.locator("input");
  const success = page.locator("#success");
  const uncertainty = page.locator("#unknown");
  const observed = page.locator("#observed");
  const row = page.locator("output");
  const setup = () => page.setContent(`<input value="内部别名"><button onclick="this.disabled=true">保存</button>
    <p id="unknown" hidden>未确认</p><p id="success" hidden>已保存</p>
    <p id="observed" hidden>内容相同但未确认</p><output>旧值</output>`);
  let writes = 7, reads = 3;
  const show = (locator: typeof save) => locator.evaluate(el => el.removeAttribute("hidden"));
  const unlock = () => save.evaluate(el => el.removeAttribute("disabled"));
  const flow = {
    uncertainty, observed, success, requests: () => writes, reads: () => reads,
    draft: async () => ({ 私有字段: await draft.inputValue() }),
    result: async () => ({ 私有字段: await row.textContent() }),
    submit: async () => { await save.click(); writes++; },
    lose: async () => { await show(uncertainty); },
    reread: async () => {
      reads++;
      await uncertainty.evaluate(el => el.setAttribute("hidden", ""));
      await show(observed);
      await row.evaluate(el => { el.textContent = document.querySelector("input")!.value; });
    },
  };
  try {
    writeFileSync(editor, "export const revision = 1;");
    expect(task.cli("task", "检查表单保存确认丢失后只读回查", "--target", task.target)).toContain("checkUncertainSubmission");
    task.cli("scan", "--target", task.target, "--output", "summary");
    await setup();
    await checkInteraction(uncertainty, flow.lose, { ...opts, to: "visible" });
    expect(task.status()).toMatchObject({ pendingChecks: ["browser-uncertain-submission"], browserReview: { status: "unverified" } });
    await expect(checkUncertainSubmission(save, flow, opts)).rejects.toThrow("未执行操作");
    const fails = async (overrides: Partial<typeof flow>, reason: string) => {
      await setup();
      await expect(checkUncertainSubmission(save, { ...flow, ...overrides }, opts)).rejects.toThrow(reason);
    };
    await fails({ reads: () => NaN }, "回读请求累计次数");
    await fails({ lose: async () => { throw new Error("写入敏感信息"); } }, "写入敏感信息");
    expect(task.status().browserReview).toMatchObject({ status: "unverified" });
    const previous = reads;
    await fails({ lose: async () => { await flow.lose(); await unlock(); } }, "按钮应保持禁用");
    await fails({ lose: async () => { await flow.lose(); await draft.fill("改错内容"); } }, "草稿发生变化");
    await fails({ lose: async () => { await flow.lose(); writes++; } }, "实测 2 次");
    expect(reads).toBe(previous);
    await fails({ lose: async () => { reads++; } }, "应累计发出 0 次回读请求");
    await fails({ reread: async () => {} }, "应累计发出 1 次回读请求");
    await fails({ reread: async () => { await flow.reread(); writes++; } }, "实测 2 次");
    await fails({ reread: async () => { await flow.reread(); await unlock(); } }, "按钮应保持禁用");
    await fails({ reread: async () => { await flow.reread(); await draft.fill("覆盖草稿"); } }, "草稿发生变化");
    await fails({ reread: async () => { await flow.reread(); await row.evaluate(el => { el.textContent = "旧值"; }); } }, "内容与预期不符");
    await fails({ reread: async () => { await flow.reread(); await show(success); } }, "误报保存成功");
    expect(task.status().browserReview.status).toBe("failed");
    await setup();
    const receipt = await checkUncertainSubmission(save, flow, opts);
    expect(receipt).toMatchObject({ validationStatus: "passed", businessOutcome: "unknown" });
    expect(task.status()).toMatchObject({ validationStatus: "passed", browserReview: {
      status: "passed", submissions: 1, uncertainSubmissions: 1, businessOutcome: "unknown" } });
    const json = task.cli("status", "--json");
    expect(json).not.toMatch(/写入敏感信息|内部别名|私有字段|改错内容|覆盖草稿/);
    expect(JSON.parse(json).tools.at(-1).summary).toMatchObject({ writes: 1, reads: 1, businessOutcome: "unknown" });
    expect(task.cli("status")).toContain("原写入结果仍待核对");
    await setup();
    await checkUncertainSubmission(save, { ...flow, observed: undefined, uncertainty: uncertainty.or(observed).filter({ visible: true }) }, opts);
    expect(task.status().coverage.checkedFileCount).toBe(1);
    writeFileSync(editor, "export const revision = 2;");
    expect(task.status().browserReview.status).toBe("stale");
    expect(JSON.parse(task.cli("status", "--json")).validationStatus).toBe("stale");
    await setup();
    await checkUncertainSubmission(save, flow, opts);
    // Both checks sampled this source. Repeating only the submission cannot
    // silently refresh the separate interaction receipt from the old version.
    expect(task.status().browserReview.status).toBe("stale");
    await setup();
    await checkInteraction(uncertainty, flow.lose, { ...opts, to: "visible" });
    expect(task.status().browserReview.status).toBe("passed");
  } finally {
    task.dispose();
  }
});
