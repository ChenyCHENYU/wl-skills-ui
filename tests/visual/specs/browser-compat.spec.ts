import { expect, test, type Locator } from "@playwright/test";

test("Edge 与 Chrome 保持字体、数字框、表格对齐和日期弹层契约", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#visual-harness")).toBeVisible();

  const expectedFont =
    '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", Arial, sans-serif';

  await expect(page.getByTestId("business-table")).toHaveCSS("font-family", expectedFont);
  await expect(page.getByTestId("ag-grid-contract")).toHaveCSS("font-family", expectedFont);
  await expect(page.getByTestId("ag-focus-cell")).toHaveCSS("font-size", "13px");
  await expect(page.getByTestId("ag-focus-cell")).toHaveCSS("font-weight", "400");

  const jhNumber = page.getByTestId("jh-input-number");
  await expect(jhNumber).toHaveCSS("height", "26px");
  await expect(jhNumber.locator("input")).toHaveCSS("text-align", "right");

  await expect(page.getByTestId("ag-focus-cell")).toHaveCSS(
    "border-right-color",
    "rgba(0, 42, 143, 0.4)",
  );
  await expect(page.getByTestId("ag-right-cell")).toHaveCSS("text-align", "right");
  await expect(page.getByTestId("ag-right-header")).toHaveCSS(
    "justify-content",
    "flex-end",
  );

  await page
    .getByTestId("picker-section")
    .getByPlaceholder("请选择日期", { exact: true })
    .click();
  const pickerPopper = page.locator(".el-picker__popper:visible");
  const pickerPanel = pickerPopper.locator(
    "> .el-picker-panel.el-date-picker",
  );
  await expect(pickerPanel).toBeVisible();
  await expect(pickerPanel).toHaveCSS("position", "relative");
  const pickerGeometry = await pickerPanel.evaluate((element) => {
    const panel = element.getBoundingClientRect();
    const popper = element.parentElement!;
    const popperStyle = getComputedStyle(popper);
    return {
      panelWidth: panel.width,
      panelHeight: panel.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      popperPosition: popperStyle.position,
    };
  });
  expect(pickerGeometry.panelWidth).toBeLessThan(
    pickerGeometry.viewportWidth * 0.75,
  );
  expect(pickerGeometry.panelHeight).toBeLessThan(
    pickerGeometry.viewportHeight * 0.75,
  );
  expect(pickerGeometry.popperPosition).not.toBe("static");
});

const legacyRangeStyles = `
  html .el-picker-panel.el-date-range-picker { width: fit-content; }
  html .el-picker-panel.el-date-range-picker .el-picker-panel__body { min-width: 504px; }
  html .el-picker-panel .el-picker-panel__content { width: fit-content; }
  html .el-picker-panel.el-date-range-picker .el-picker-panel__content { padding: 0 !important; }
  html .el-date-table { width: 223px; }
  html .el-date-table th { width: 32px !important; }
  html .el-picker-panel .el-month-table { width: 268px; margin: 16px; }
`;

async function confirmEmbeddedTime(panel: Locator) {
  const time = panel.locator(".el-time-panel:visible");
  await expect(time).toBeVisible();
  const [timeBox, panelBox] = await Promise.all([time.boundingBox(), panel.boundingBox()]);
  expect(timeBox!.x).toBeGreaterThanOrEqual(panelBox!.x - 1);
  expect(timeBox!.x + timeBox!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width + 1);
  await time.locator(".el-time-panel__btn.confirm").click();
  await expect(time).toBeHidden();
}

for (const type of ["date", "datetime", "week", "month", "year"]) {
  test(`旧皮肤单日历 ${type} 网格填满内容区`, async ({ page }) => {
    await page.goto("/");
    await page.addStyleTag({ content: legacyRangeStyles + `
      html .el-picker-panel.el-date-picker { width: fit-content; }
      html .el-picker-panel .el-year-table { width: 268px; }
    ` });
    await page.getByTestId(`single-${type}`).getByPlaceholder("选择").click();
    const panel = page.locator(".el-picker__popper:visible > .el-picker-panel.el-date-picker");
    await expect(panel).toBeVisible();
    const geometry = await panel.evaluate(element => {
      const content = element.querySelector(".el-picker-panel__content")!;
      const table = content.querySelector("table")!;
      const box = content.getBoundingClientRect();
      const grid = table.getBoundingClientRect();
      const style = getComputedStyle(content);
      return {
        gridWidth: grid.width,
        left: grid.left - box.left - parseFloat(style.paddingLeft),
        right: box.right - grid.right - parseFloat(style.paddingRight),
        overflow: element.scrollWidth - element.clientWidth,
      };
    });
    expect(Math.abs(geometry.left)).toBeLessThanOrEqual(2);
    expect(Math.abs(geometry.right)).toBeLessThanOrEqual(2);
    expect(geometry.gridWidth).toBeGreaterThanOrEqual(200);
    expect(geometry.overflow).toBeLessThanOrEqual(2);
    if (type === "datetime") {
      await panel.locator(".el-date-picker__editor-wrap:last-child input").click();
      await confirmEmbeddedTime(panel);
    }
  });
}

for (const scenario of [
  { id: "date-range", viewport: 1280, legacy: false },
  { id: "date-time-range", viewport: 1280, legacy: true },
  { id: "month-range", viewport: 1280, legacy: true },
  { id: "date-range-shortcuts", viewport: 1280, legacy: true },
  { id: "date-range", viewport: 410, legacy: true },
]) {
  test(`双日历 ${scenario.id} ${scenario.viewport}px legacy=${scenario.legacy}`, async ({ page }) => {
    await page.setViewportSize({ width: scenario.viewport, height: 900 });
    await page.goto("/");
    if (scenario.legacy) await page.addStyleTag({ content: legacyRangeStyles });
    await page.getByTestId(scenario.id).getByPlaceholder("开始").click();
    const panel = page.locator(".el-picker__popper:visible > .el-date-range-picker");
    await expect(panel).toBeVisible();

    const geometry = await panel.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const body = element.querySelector(".el-picker-panel__body")!;
      const [left, right] = body.querySelectorAll(".el-date-range-picker__content");
      const leftBox = left.getBoundingClientRect();
      const rightBox = right.getBoundingClientRect();
      const bodyBox = body.getBoundingClientRect();
      return {
        width: bounds.width,
        bodyWidth: bodyBox.width,
        gap: bodyBox.right - rightBox.right,
        leftWidth: leftBox.width,
        rightWidth: rightBox.width,
        widthDifference: Math.abs(leftBox.width - rightBox.width),
        topDifference: Math.abs(leftBox.top - rightBox.top),
        scrollable: element.scrollWidth > element.clientWidth,
        sidebarWidth: element.querySelector(".el-picker-panel__sidebar")?.getBoundingClientRect().width ?? 0,
      };
    });
    expect(Math.abs(geometry.gap), JSON.stringify(geometry)).toBeLessThanOrEqual(2);
    expect(geometry.widthDifference).toBeLessThanOrEqual(2);
    expect(geometry.topDifference).toBeLessThanOrEqual(2);
    if (scenario.viewport < 600) {
      expect(geometry.width).toBeLessThanOrEqual(scenario.viewport - 15);
      expect(geometry.scrollable).toBe(true);
      const offset = await panel.evaluate(element => {
        element.scrollLeft = element.scrollWidth;
        return element.scrollLeft;
      });
      expect(offset).toBeGreaterThan(0);
    } else {
      expect(geometry.width).toBeLessThan(780);
      expect(geometry.scrollable).toBe(false);
    }
    if (scenario.id.endsWith("shortcuts")) {
      expect(geometry.sidebarWidth).toBeGreaterThan(0);
      await panel.getByRole("button", { name: "本月", exact: true }).click();
      await expect(page.getByTestId(scenario.id).getByPlaceholder("开始")).toHaveValue("2026-11-01");
    }
    if (scenario.id === "date-time-range") {
      await panel.getByPlaceholder("End Time", { exact: true }).click();
      await confirmEmbeddedTime(panel);
    }
  });
}

test("修正宽度后交替打开单、双日历，选值回填并关闭弹层", async ({ page }) => {
  await page.goto("/");
  await page.addStyleTag({ content: legacyRangeStyles + "\n.query-form .el-date-editor { width: 100%; }" });
  const single = page.getByTestId("picker-section").getByPlaceholder("请选择日期", { exact: true });
  const range = page.getByTestId("date-range");
  const popper = page.locator(".el-picker__popper:visible");
  async function selectDate(dual: boolean) {
    await (dual ? range.getByPlaceholder("开始") : single).click();
    const panel = popper.locator(dual ? "> .el-date-range-picker" : "> .el-date-picker");
    await expect(panel).toBeVisible();
    const geometry = await panel.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const body = element.querySelector(".el-picker-panel__body")!.getBoundingClientRect();
      const grids = element.querySelectorAll(".el-date-table");
      const rightmost = grids[grids.length - 1].getBoundingClientRect();
      return { count: grids.length, padding: body.right - rightmost.right, gap: bounds.right - body.right };
    });
    expect(geometry.count).toBe(dual ? 2 : 1);
    expect(Math.abs(geometry.gap)).toBeLessThanOrEqual(2);
    expect(geometry.padding).toBeGreaterThanOrEqual(-2);
    expect(geometry.padding).toBeLessThan(28);
    const days = panel.locator(".el-date-table td.available");
    await days.nth(5).click();
    if (dual) await days.nth(10).click();
    await expect(popper).toHaveCount(0);
    if (dual) {
      await expect(range.getByPlaceholder("开始")).not.toHaveValue("");
      await expect(range.getByPlaceholder("结束")).not.toHaveValue("");
    } else await expect(single).not.toHaveValue("");
  }
  await selectDate(false);
  await selectDate(true);
  await selectDate(false);
});
