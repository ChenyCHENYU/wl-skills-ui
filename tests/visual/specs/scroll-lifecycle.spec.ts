import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { checkJourney, measureLayout, compareLayout } from "@agile-team/wl-skills-ui/browser";
import { browserProject } from "../receipt.ts";

async function geometry(page: Page) {
  return page.evaluate(() => {
    const split = document.querySelector<HTMLElement>('[data-testid="lifecycle-split"]')!;
    const pane = document.querySelector<HTMLElement>('[data-testid="lifecycle-bottom"]')!;
    const body = document.querySelector<HTMLElement>(".plan-dialog__body")!;
    const top = split.querySelector<HTMLElement>(".drager_top")!;
    return {
      split: [split.clientHeight, split.scrollHeight],
      pane: [pane.clientHeight, pane.scrollHeight],
      body: [body.clientHeight, body.scrollHeight],
      document: [document.documentElement.clientHeight, document.documentElement.scrollHeight],
      floor: pane.style.getPropertyValue("--wl-ui-empty-pane-min-height"),
      top: top.style.height,
      hiddenManaged: [...split.querySelectorAll<HTMLElement>('.el-tab-pane[aria-hidden="true"] [data-wl-ui-empty-host]')].length,
    };
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/scroll-lifecycle.html");
  await page.getByRole("button", { name: "查看详情", exact: true }).click();
  await expect(page.getByTestId("detail")).toBeVisible();
});

test("有数据页签与隐藏空表共存，自动刷新 20 帧高度不增长", async ({ page }) => {
  const before = await geometry(page);
  await page.evaluate(() => new Promise<void>(resolve => {
    let frames = 0;
    const tick = () => ++frames === 20 ? resolve() : requestAnimationFrame(tick);
    requestAnimationFrame(tick);
  }));
  const after = await geometry(page);
  expect(after).toEqual(before);
  await test.info().attach("height-before-after-20-frames", { body: JSON.stringify({ before, after }, null, 2), contentType: "application/json" });
  expect(before.floor).toBe("");
  expect(before.hiddenManaged).toBe(0);
  expect(before.document[1]).toBeLessThanOrEqual(before.document[0]);
});

test("真实页签空态、详情显隐和 KeepAlive 菜单往返恢复几何与草稿", async ({ page }) => {
  await page.getByRole("textbox", { name: "草稿" }).fill("保留订单草稿");
  const before = await geometry(page);
  const pane = page.getByTestId("lifecycle-split");
  const initialLayout = await pane.evaluate(measureLayout);
  await page.getByRole("tab", { name: "收款协议", exact: true }).click();
  await expect(page.locator('.el-tab-pane:not([style*="display: none"]) .ag-grid-table')).toHaveAttribute("data-wl-ui-empty-host", "");
  await expect.poll(async () => (await geometry(page)).hiddenManaged).toBe(0);
  const emptyGeometry = await geometry(page);
  await page.getByRole("button", { name: "关闭详情", exact: true }).click();
  await expect.poll(() => page.locator('[data-testid="detail"] [data-wl-ui-empty-host]').count()).toBe(0);
  await page.getByRole("button", { name: "查看详情", exact: true }).click();
  await expect.poll(() => geometry(page)).toEqual(emptyGeometry);
  const task = browserProject(readFileSync(new URL("../src/ScrollLifecyclePage.vue", import.meta.url), "utf8"));
  try {
    task.cli("task", "检查切换菜单返回后的布局与草稿", "--target", task.target, "--profile", "legacy-jh-ag");
    const other = page.getByTestId("other-menu");
    await checkJourney(pane, other, {
      open: async () => {
        await page.getByRole("button", { name: "其他菜单", exact: true }).click();
        await expect(other).toBeVisible();
      },
      back: async () => {
        await page.getByRole("button", { name: "销售订单", exact: true }).click();
        await expect.poll(() => geometry(page)).toEqual(emptyGeometry);
      },
      state: async () => ({ draft: await page.getByRole("textbox", { name: "草稿" }).inputValue(),
        tab: await page.getByRole("tab", { selected: true }).innerText() }),
    }, { ...task, scenario: "订单菜单" });
    expect(task.status().browserReview).toMatchObject({ status: "passed", journeys: 1, withState: 1 });
  } finally {
    task.dispose();
  }
  await page.getByRole("tab", { name: "收款执行明细", exact: true }).click();
  await page.getByRole("tab", { name: "子项信息", exact: true }).click();
  await expect.poll(() => geometry(page)).toEqual(before);
  async function roundTrip(remaining: number): Promise<void> {
    if (!remaining) return;
    await page.getByRole("button", { name: "关闭详情", exact: true }).click();
    await expect(page.getByTestId("detail")).toBeHidden();
    await expect.poll(() => page.locator('[data-testid="detail"] [data-wl-ui-empty-host]').count()).toBe(0);
    await page.getByRole("button", { name: "查看详情", exact: true }).click();
    await page.getByRole("button", { name: "其他菜单", exact: true }).click();
    await expect(page.getByTestId("other-menu")).toBeVisible();
    await page.getByRole("button", { name: "销售订单", exact: true }).click();
    await expect.poll(() => geometry(page)).toEqual(before);
    await expect(page.getByRole("textbox", { name: "草稿" })).toHaveValue("保留订单草稿");
    await roundTrip(remaining - 1);
  }
  await roundTrip(3);
  expect(compareLayout(initialLayout, await pane.evaluate(measureLayout))).toEqual({ status: "stable", changes: [] });
  await test.info().attach("tabs-dialog-keepalive-geometry", { body: JSON.stringify({ initial: before, empty: emptyGeometry, restored: await geometry(page) }, null, 2), contentType: "application/json" });
});

test("空态恢复数据、真实拖动和窗口缩放后仍可收缩且不重置分屏", async ({ page }) => {
  await page.getByRole("button", { name: "切换子项数据", exact: true }).click();
  await expect(page.getByTestId("lifecycle-bottom")).toHaveAttribute("data-wl-ui-empty-pane", "");
  const handle = await page.getByTestId("lifecycle-handle").boundingBox();
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y - 90, { steps: 5 });
  await page.mouse.up();
  const dragged = await geometry(page);
  expect(dragged.top).not.toBe("240px");
  await page.getByRole("button", { name: "其他菜单", exact: true }).click();
  await page.getByRole("button", { name: "销售订单", exact: true }).click();
  await expect.poll(async () => (await geometry(page)).top).toBe(dragged.top);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.getByRole("button", { name: "切换子项数据", exact: true }).click();
  await expect(page.getByTestId("lifecycle-bottom")).not.toHaveAttribute("data-wl-ui-empty-pane", "");
  await expect.poll(async () => (await geometry(page)).floor).toBe("");
  const smaller = await geometry(page);
  expect(smaller.split[0]).toBeLessThan(dragged.split[0]);
  expect(smaller.body[1]).toBeLessThanOrEqual(smaller.body[0]);
  expect(smaller.document[1]).toBeLessThanOrEqual(smaller.document[0]);
  await test.info().attach("drag-and-resize-geometry", { body: JSON.stringify({ dragged, smaller }, null, 2), contentType: "application/json" });
});

test("数据 viewport 暂时收缩到零，空态预算也不累计宿主留白", async ({ page }) => {
  await page.getByRole("button", { name: "切换子项数据", exact: true }).click();
  await expect(page.getByTestId("lifecycle-bottom")).toHaveAttribute("data-wl-ui-empty-pane", "");
  await page.locator('.el-tab-pane:not([style*="display: none"]) .ag-body-viewport').evaluate(element => {
    const viewport = element as HTMLElement;
    viewport.style.flex = "0 0 0px";
    viewport.style.height = "0px";
  });
  const floor = await page.locator('.el-tab-pane:not([style*="display: none"]) .ag-grid-table').evaluate(element => element.getAttribute("style"));
  await page.evaluate(() => new Promise<void>(resolve => {
    let frames = 0;
    const tick = () => ++frames === 20 ? resolve() : requestAnimationFrame(tick);
    requestAnimationFrame(tick);
  }));
  await expect(page.locator('.el-tab-pane:not([style*="display: none"]) .ag-grid-table')).toHaveAttribute("style", floor!);
  expect((await geometry(page)).body[1]).toBeLessThanOrEqual((await geometry(page)).body[0]);
});

test("原生多表冷开、数据加载与缩放后高度和尺寸观察收敛", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/scroll-lifecycle.html?native-tables");
  const workspace = page.getByTestId("native-workspace");
  await expect(workspace.getByText("暂无数据", { exact: true })).toHaveCount(3);
  await workspace.evaluate((element) => {
    const observer = new ResizeObserver((entries) => {
      element.setAttribute("data-resize-count", String(Number(element.getAttribute("data-resize-count")) + entries.length));
    });
    for (const target of element.querySelectorAll('[data-testid="native-panel"], .el-table')) observer.observe(target);
  });
  const expectStableHeights = () => workspace.evaluate(async (element) => {
    const snapshot = () => ({
      workspace: element.clientHeight,
      viewport: document.documentElement.clientHeight,
      document: document.documentElement.scrollHeight,
      panels: Array.from(element.querySelectorAll<HTMLElement>('[data-testid="native-panel"]'),
        (panel) => [panel.clientHeight, panel.querySelector<HTMLElement>(".el-table")!.clientHeight]),
      resizeCount: Number(element.getAttribute("data-resize-count")),
    });
    const frames = (remaining: number) => new Promise<void>((resolve) => {
      const tick = () => --remaining <= 0 ? resolve() : requestAnimationFrame(tick);
      requestAnimationFrame(tick);
    });
    await frames(15);
    const before = snapshot();
    await frames(20);
    return { before, after: snapshot() };
  });
  const initial = await expectStableHeights();
  expect(initial.after).toEqual(initial.before);
  expect(initial.after.resizeCount).toBeGreaterThan(0);
  expect(initial.after.panels).toHaveLength(3);
  await page.getByRole("button", { name: "加载数据", exact: true }).click();
  await expect(workspace.getByText("暂无数据", { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 920, height: 720 });
  const resized = await expectStableHeights();
  expect(resized.after).toEqual(resized.before);
  expect(resized.after.workspace).toBeLessThan(initial.after.workspace);
  expect(resized.after.document).toBeLessThanOrEqual(resized.after.viewport);
  for (const [host, table] of resized.after.panels) {
    expect(host).toBeGreaterThan(0);
    expect(table).toBe(host);
  }
  const viewport = workspace.locator(".el-table__body-wrapper .el-scrollbar__wrap").first();
  await viewport.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await test.info().attach("native-multitable-resize-evidence", {
    body: JSON.stringify({ initial, resized }, null, 2), contentType: "application/json",
  });
});

test("布局采样定位新增外层滚动并区分隐藏与窗口变化", async ({ page }) => {
  const target = page.getByTestId("lifecycle-split");
  const before = await target.evaluate(measureLayout);
  const overflow = await page.addStyleTag({ content: ".edit-section { min-height: 200vh !important }" });
  const change = compareLayout(before, await target.evaluate(measureLayout));
  expect(change.status).toBe("changed");
  expect(change.changes).toContainEqual(expect.objectContaining({ field: "parent[2].overflowY", before: 0, after: expect.any(Number) }));
  await overflow.evaluate(el => { el.parentNode?.removeChild(el); });
  await expect.poll(async () => compareLayout(before, await target.evaluate(measureLayout)).status).toBe("stable");
  await page.getByText("关闭详情").click();
  expect(compareLayout(before, await target.evaluate(measureLayout)).status).toBe("incomparable");
  await page.getByText("查看详情").click();
  await page.setViewportSize({ width: 970, height: 690 });
  expect(compareLayout(before, await target.evaluate(measureLayout)).status).toBe("incomparable");
});
