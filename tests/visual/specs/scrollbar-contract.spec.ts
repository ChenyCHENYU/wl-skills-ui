import { expect, test, type Locator } from "@playwright/test";

test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

async function scrollbarPixel(viewport: Locator, x: number) {
  const screenshot = await viewport.screenshot({ scale: "css" });
  return viewport.evaluate(async (_element, args) => {
    const blob = await (await fetch(`data:image/png;base64,${args.png}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return [...context.getImageData(args.x, canvas.height - 4, 1, 1).data];
  }, { x, png: screenshot.toString("base64") });
}

test("原生 AG 横条仅滑块变色并保持尺寸，无溢出时收回", async ({ page }) => {
  await page.goto("/scrollbar-contract.html");
  const viewport = page.getByTestId("ag-scroll");
  const rect = (await viewport.boundingBox())!;
  const barY = rect.y + rect.height - 4;
  expect(await viewport.evaluate(element => element.offsetHeight - element.clientHeight)).toBe(8);
  const gray = [168, 171, 178, 255];
  const primary = [0, 42, 143, 255];
  expect(await scrollbarPixel(viewport, 30)).toEqual(gray);
  await page.mouse.move(rect.x + 220, barY);
  expect(await scrollbarPixel(viewport, 30)).toEqual(gray);
  expect(await viewport.evaluate(element => element.offsetHeight - element.clientHeight)).toBe(8);
  await page.mouse.move(rect.x + 30, barY);
  await expect.poll(() => scrollbarPixel(viewport, 30)).toEqual(primary);
  await page.mouse.down();
  await page.mouse.move(rect.x + 136, barY);
  await expect.poll(() => viewport.evaluate(element => element.scrollLeft)).toBeGreaterThan(100);
  await page.mouse.up();
  await page.getByRole("button", { name: "切换表格宽度" }).click();
  await expect.poll(() => viewport.evaluate(element => ({
    track: element.offsetHeight - element.clientHeight,
    overflow: element.scrollWidth - element.clientWidth,
  }))).toEqual({ track: 0, overflow: 0 });

  const legacy = page.getByTestId("legacy-ag-scroll");
  expect(await legacy.evaluate(element => element.offsetHeight - element.clientHeight)).toBe(4);
  await legacy.hover();
  await expect.poll(() => legacy.evaluate(element => element.offsetHeight - element.clientHeight)).toBe(8);
});

test("Element 横条可拖，隐藏页面竖条保留滚轮与键盘滚动", async ({ page }) => {
  await page.goto("/scrollbar-contract.html");
  const table = page.getByTestId("element-table");
  const native = table.locator(".el-scrollbar__wrap");
  const bar = table.locator(".el-scrollbar__bar.is-horizontal");
  const thumb = bar.locator(".el-scrollbar__thumb");
  await expect(bar).toHaveCSS("height", "8px");
  await expect(thumb).toHaveCSS("background-color", "rgb(168, 171, 178)");
  await thumb.hover();
  await expect(thumb).toHaveCSS("background-color", "rgb(0, 42, 143)");
  await page.mouse.down();
  const rect = (await thumb.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2 + 40, rect.y + rect.height / 2);
  await page.mouse.up();
  await expect.poll(() => native.evaluate(element => element.scrollLeft)).toBeGreaterThan(20);
  await page.getByRole("button", { name: "切换表格宽度" }).click();
  await expect(bar).toBeHidden();

  const pageScroll = page.getByTestId("page-scroll");
  await expect(pageScroll).toHaveCSS("scrollbar-width", "none");
  await expect(pageScroll).toHaveCSS("overflow-y", "auto");
  await pageScroll.hover();
  await page.mouse.wheel(0, 80);
  await expect.poll(() => pageScroll.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await pageScroll.focus();
  await page.keyboard.press("End");
  await expect.poll(() => pageScroll.evaluate(element =>
    element.scrollHeight - element.scrollTop - element.clientHeight,
  )).toBe(0);
});

test("Element 实表的空值列保持表头宽，零值列分配空间，窄窗使用横向滚动", async ({ page }) => {
  await page.goto("/scrollbar-contract.html");
  const table = page.getByTestId("content-widths");
  const headers = table.getByRole("columnheader");
  const columnWidths = () => headers.evaluateAll(elements =>
    elements.filter(element => element.textContent?.trim()).map(element => Math.round(element.getBoundingClientRect().width)),
  );
  await expect.poll(columnWidths).toEqual([85, 70, 185]);
  await expect(table.getByRole("cell", { name: "0", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "切换内容列宽" }).click();
  await expect.poll(columnWidths).toEqual([85, 70, 100]);
  await expect(table).toHaveClass(/el-table--scrollable-x/);
  await expect.poll(() => table.locator(".el-scrollbar__wrap").evaluate(element =>
    element.scrollWidth - element.clientWidth,
  )).toBeGreaterThan(0);
});
