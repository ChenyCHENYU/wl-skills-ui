import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { checkInteraction, checkJourney, checkSubmission, measureLayout, compareLayout } from "@agile-team/wl-skills-ui/browser";
import { mach } from "../consumer.ts";
import { browserProject } from "../receipt.ts";

async function openWorkspace(page: Page) {
  await page.goto("/robot.html");
  await expect(page.getByTestId("workspace").getByText("测试订单", { exact: true })).toBeVisible();
}

test("Robot 表格打开详情后通过浏览器历史返回，恢复列表与行内容", async ({ page }) => {
  await page.route("**/order-detail", route => route.fulfill({ contentType: "text/html", body: "<main>详情</main>" }));
  await openWorkspace(page);
  const task = browserProject(readFileSync(new URL("../src/RobotHarness.vue", import.meta.url), "utf8"));
  try {
    task.cli("task", "检查表格详情返回列表", "--target", task.target, "--profile", "robot-admin");
    const list = page.getByTestId("workspace");
    const row = list.getByText("测试订单", { exact: true });
    const detail = page.locator("main");
    await checkJourney(list, detail, {
      open: async () => {
        await page.goto("/order-detail");
        await expect(detail).toBeVisible();
      },
      back: async () => {
        await page.goBack();
        await expect(row).toBeVisible();
      },
      state: async () => ({ item: await row.textContent() }),
    }, { ...task, scenario: "浏览器后退" });
    expect(task.status().browserReview).toMatchObject({ status: "passed", journeys: 1, withState: 1 });
  } finally {
    task.dispose();
  }
});

test("MachTable 动态绑定，翻页失败后重试保留页码且无多余请求", async ({ page }) => {
  test.skip(!mach, "此消费项目没有安装 MachTable");
  await page.goto("/mach.html");
  await expect(page.getByText("订单 1", { exact: true })).toBeVisible();
  const task = browserProject(readFileSync(new URL("../src/RemoteTable.vue", import.meta.url), "utf8"));
  try {
    task.cli("task", "检查表格翻页失败重试", "--target", task.target, "--profile", "robot-admin");
    const retry = page.getByRole("button", { name: "重试订单" });
    await checkInteraction(retry, async () => {
      await page.getByRole("button", { name: /下一页|Next/ }).click();
      await expect(retry).toBeEnabled();
    }, { ...task, scenario: "翻页失败", to: "visible" });
    const row = page.getByText("订单 8", { exact: true });
    await checkInteraction(row, async () => {
      await retry.click();
      await expect(retry).toBeHidden();
      await expect(row).toBeVisible();
    }, { ...task, scenario: "重试回填", to: "visible" });
    expect(task.status().browserReview).toMatchObject({ interactions: 2, passed: 2 });
  } finally {
    task.dispose();
  }
  await page.getByRole("button", { name: /上一页|Prev/ }).click();
  await expect(page.getByText("订单 1", { exact: true })).toBeVisible();
  await expect(page.getByTestId("pages")).toHaveText("1,2,2,1");
});

test("Robot 弹窗提交锁、失败后解锁与表格回填关联到同一次任务", async ({ page }) => {
  await openWorkspace(page);
  const task = browserProject(readFileSync(new URL("../src/RobotHarness.vue", import.meta.url), "utf8"));
  try {
    task.cli("task", "检查弹窗表单提交锁和表格回填", "--target", task.target, "--profile", "robot-admin");
    const field = page.getByPlaceholder("输入名称");
    const submit = page.getByRole("button", { name: "确认修改" });
    const finish = () => page.evaluate(() => window.dispatchEvent(new Event("finish-save")));
    await page.getByText("编辑订单").click();
    await field.fill("回执场景样本");
    await checkInteraction(submit, async () => {
      await submit.click();
      await expect(submit).toBeDisabled();
    }, { ...task, scenario: "提交锁定", to: "disabled" });
    const retry = { ...task, scenario: "恢复提交", to: "enabled" } as const;
    await expect(checkInteraction(submit, async () => {
      await page.keyboard.press("Escape");
    }, retry)).rejects.toThrow("禁用→禁用");
    expect(task.status().browserReview).toMatchObject({ status: "failed", passed: 1 });
    await checkInteraction(submit, async () => {
      await finish();
      await expect(page.getByRole("alert").filter({ hasText: "未保存，请重试" })).toBeVisible();
    }, retry);
    const row = page.getByTestId("workspace").getByText("回执场景样本", { exact: true });
    await checkInteraction(row, async () => {
      await submit.click();
      await expect(submit).toBeDisabled();
      await checkInteraction(field, async () => {
        await finish();
        await expect(field).toBeHidden();
      }, { ...task, scenario: "弹窗关闭", to: "hidden" });
    }, { ...task, scenario: "表格回填", to: "visible" });
    expect(task.status().browserReview).toMatchObject({ status: "passed", interactions: 4, passed: 4 });
    expect(task.cli("status", "--json")).not.toContain("回执场景样本");
  } finally {
    task.dispose();
  }
});

test("Robot 主题切换及窄屏重排，无公司主题注入或外层横滚", async ({ page }) => {
  await openWorkspace(page);
  const card = page.getByTestId("workspace");
  const color = () => card.evaluate(element => getComputedStyle(element).backgroundColor);
  const light = await color();
  const toggle = page.getByText("切换主题");
  const edit = page.getByText("编辑订单");
  await expect.poll(async () => (await edit.boundingBox())!.x).toBeGreaterThan(500);
  await toggle.click();
  await expect.poll(color).not.toEqual(light);
  expect(await card.evaluate(el => getComputedStyle(el).getPropertyValue("--el-color-primary"))).toBe("");
  await page.setViewportSize({ width: 390, height: 760 });
  await expect.poll(async () => (await edit.boundingBox())!.y - (await toggle.boundingBox())!.y).toBeGreaterThan(20);
  const narrow = await card.evaluate(measureLayout);
  expect(narrow.document.overflowX).toBe(0);
  expect(narrow.target.scrollWidth).toBeLessThanOrEqual(narrow.target.width + 1);
  await toggle.click();
  await expect.poll(color).toEqual(light);
});

test("Robot 弹窗表单取消、失败、重试，表格更新并恢复页面几何", async ({ page }) => {
  await openWorkspace(page);
  const card = page.getByTestId("workspace");
  await page.setViewportSize({ width: 390, height: 760 });
  await card.getByText("切换主题").click();
  const before = await card.evaluate(measureLayout);
  const edit = card.getByText("编辑订单");
  await edit.click();
  const field = page.getByPlaceholder("输入名称");
  await field.fill("保留草稿");
  await page.mouse.click(5, 5);
  await expect(field).toBeVisible();
  const popup = page.locator(".n-modal").filter({ has: field });
  await expect(popup).toBeVisible();
  await expect.poll(async () => {
    const box = await popup.boundingBox();
    return !!box && box.x >= 0 && box.x + box.width <= 391;
  }).toBe(true);
  await page.getByText("取消编辑").click();
  await expect(field).toBeHidden();
  await edit.click();
  await expect(field).toHaveValue("保留草稿");
  const submit = page.getByRole("button", { name: "确认修改" });
  const finish = () => page.evaluate(() => window.dispatchEvent(new Event("finish-save")));
  await submit.click();
  await expect(page.getByRole("button", { name: "取消编辑" })).toBeDisabled();
  await expect(submit).toBeDisabled();
  await page.keyboard.press("Escape");
  await submit.click({ force: true });
  await expect(field).toBeVisible();
  await expect(page.getByTestId("attempts")).toHaveText("1");
  await finish();
  await expect(page.getByText("未保存，请重试")).toBeVisible();
  await expect(field).toHaveValue("保留草稿");
  await expect(submit).toBeEnabled();
  await field.fill("订单已更新");
  await submit.click();
  await expect(page.getByTestId("attempts")).toHaveText("2");
  await finish();
  await expect(field).toBeHidden();
  await expect(card.getByText("订单已更新", { exact: true })).toBeVisible();
  await expect.poll(async () => compareLayout(before, await card.evaluate(measureLayout)).status).toBe("stable");
});

test("Robot 真表单校验失败不写入，保存出错后重新提交保留草稿并回填 C_Table", async ({ page }) => {
  await openWorkspace(page);
  const task = browserProject(readFileSync(new URL("../src/RobotHarness.vue", import.meta.url), "utf8"));
  try {
    task.cli("task", "检查编辑表单提交失败后草稿保留、重试和回填", "--target", task.target, "--profile", "robot-admin");
    await page.getByText("编辑订单").click();
    const save = page.getByRole("button", { name: "确认修改" });
    const validation = page.getByText("请输入订单名称", { exact: true });
    const failure = page.getByText("未保存，请重试", { exact: true });
    const field = page.getByPlaceholder("输入名称");
    const attempts = page.getByTestId("attempts");
    const row = page.getByTestId("workspace").getByText("保留输入", { exact: true });
    const finish = () => page.evaluate(() => window.dispatchEvent(new Event("finish-save")));
    const start = async () => {
      await save.click();
      await expect(save).toBeDisabled();
      await save.click({ force: true });
    };
    await expect(save).toBeEnabled();
    await checkSubmission(save, {
      validation, failure,
      requests: async () => Number(await attempts.textContent()),
      draft: async () => ({ name: await field.inputValue() }),
      result: async () => ({ name: await row.textContent() }),
      invalid: async () => { await save.click(); await expect(validation).toBeVisible(); },
      edit: async () => { await field.fill("保留输入"); await field.blur(); await expect(validation).toBeHidden(); },
      submit: start,
      reject: async () => { await finish(); await expect(failure).toBeVisible(); },
      retry: start,
      resolve: async () => { await finish(); await expect(field).toBeHidden(); await expect(row).toBeVisible(); },
    }, { ...task, scenario: "订单保存" });
    expect(task.status().browserReview).toMatchObject({ status: "passed", submissions: 1, passed: 1 });
    expect(task.cli("status", "--json")).not.toContain("保留输入");
  } finally {
    task.dispose();
  }
});
