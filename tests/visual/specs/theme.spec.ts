import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { tableCenters } from "../table-centers.ts";

test.use({ viewport: { width: 1360, height: 716 } });

const modes = {
  base: { label: "标准", primary: "rgb(49, 87, 213)", radius: "8px", form: "32px", tree: "36px", pagination: "28px" },
  walsin: { label: "华新", primary: "rgb(0, 42, 143)", radius: "6px", form: "26px", tree: "32px", pagination: "24px" },
  // 兼容路径最终由 JH 分页适配器提供 26px 行高。
  legacy: { label: "华新 · 兼容", primary: "rgb(0, 42, 143)", radius: "6px", form: "26px", tree: "32px", pagination: "26px" },
} as const;

async function assertCenters(page: Page, rows = 20) {
  await expect.poll(() => page.evaluate(tableCenters), { timeout: 3000 }).toMatchObject({
    headerCells: 9, dataCells: rows * 9, headerAligned: true, bodyAligned: true,
  });
}

async function assertTheme(page: Page, id: keyof typeof modes, fixed = false) {
  const mode = modes[id];
  await expect(page.locator("body")).toHaveCSS("--wl-theme-id", id === "legacy" ? "walsin" : id);
  await assertCenters(page, await page.locator(".el-table__row").count() || 20);
  await expect(page.getByRole("button", { name: mode.label, exact: true })).toHaveAttribute("aria-pressed", "true");
  const query = page.getByRole("button", { name: "查询" });
  await expect(query).toHaveCSS("background-color", mode.primary);
  await expect(query).toHaveCSS("border-radius", mode.radius);
  // Element Plus 原生为 content-box，兼容样式为 border-box。验收实际边界，并确认按钮、日期框、文本框垂直对齐。
  const fields = page.locator(".query .el-input__wrapper");
  await expect.poll(() => fields.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height)))
    .toEqual([parseInt(mode.form), parseInt(mode.form)]);
  await expect(query).toHaveCSS("height", mode.form);
  const centers = await page.locator(".query .el-input__wrapper, .query .el-button").evaluateAll(nodes =>
    nodes.map(node => node.getBoundingClientRect().y + node.getBoundingClientRect().height / 2),
  );
  expect(Math.max(...centers) - Math.min(...centers), JSON.stringify(centers)).toBeLessThanOrEqual(1);
  await expect(page.locator(".el-table__header th").first()).toHaveCSS("height", "44px");
  await expect(page.locator(".el-table__row").first()).toHaveCSS("height", id === "base" ? "40px" : "36px");
  await expect(page.locator(".el-tree-node__content").first()).toHaveCSS("height", mode.tree);
  await expect(page.locator(".el-pager li").first()).toHaveCSS("height", mode.pagination);
  await expect(page.locator("style[data-wl-design-system]")).toHaveCount(id === "legacy" || fixed ? 0 : 1);
}

for (const id of ["base", "walsin", "legacy"] as const) {
  test(`采购订单 · ${modes[id].label}组件、弹层与订单查询`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("/theme.html?theme=" + id);
    await assertTheme(page, id);
    await expect(page.locator(".el-table__row")).toHaveCount(20);
    await expect(page.locator(".el-pagination")).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".el-tree")).toBeInViewport({ ratio: 1 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.WL_UI_CAPTURE_THEMES === "1") {
      await page.evaluate(() => document.fonts.ready);
      const path = fileURLToPath(new URL(`../../../docs/images/theme-${id}.png`, import.meta.url));
      await page.screenshot({ path, animations: "disabled", scale: "css" });
    }

    await expect(page.getByText("组件示例 · 模拟数据")).toBeVisible();
    await page.getByRole("button", { name: "收起物料分类" }).click();
    await expect(page.locator(".el-tree")).toBeHidden();
    await page.getByRole("button", { name: "展开物料分类" }).click();
    await page.locator(".el-table").getByText("PO-26091036").click();
    const dialog = page.getByRole("dialog", { name: "订单详情" });
    await expect(dialog).toContainText("冷轧卷板");
    await expect(dialog.getByRole("button", { name: "返回列表" })).toHaveCSS("background-color", modes[id].primary);
    await dialog.getByRole("button", { name: "返回列表" }).click();
    await expect(dialog).toBeHidden();

    await page.locator(".el-pager li").nth(1).click();
    await expect(page.getByText("PO-26091016")).toBeVisible();
    await assertCenters(page, 14);
    await page.getByPlaceholder("订单号、物料或供应商").fill("po-26091036");
    await page.getByRole("button", { name: "查询" }).click();
    await expect(page.locator(".el-table__row")).toHaveCount(1);
    await expect(page.locator(".el-table").getByText("PO-26091036")).toBeVisible();
    await page.getByRole("button", { name: "重置" }).click();
    await expect(page.locator(".el-table__row")).toHaveCount(20);
    await page.getByPlaceholder("选择日期").click();
    await page.locator(".el-date-table td.available").getByText("10", { exact: true }).click();
    await page.getByRole("button", { name: "查询" }).click();
    await expect(page.locator(".el-table__row")).toHaveCount(2);
    await page.getByRole("button", { name: "重置" }).click();
    await page.locator(".category").filter({ hasText: "液压泵" }).click();
    await expect(page.locator(".el-table__row")).toHaveCount(4);
    await page.getByRole("button", { name: /已完成/ }).click();
    await expect(page.locator(".el-table__row")).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}

test("窄屏订单查询、切换每页条数和右侧操作列返回保留筛选", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.goto("/theme.html");
  await page.locator(".query .el-select").click();
  await page.getByRole("option", { name: "框架采购" }).click();
  await page.getByRole("button", { name: "查询" }).click();
  await expect(page.locator(".el-table__row")).toHaveCount(12);
  await page.locator(".el-pagination .el-select").click();
  await page.getByRole("option", {name: /10\s*条/}).click();
  await expect(page.locator(".el-table__row")).toHaveCount(10);
  await page.getByRole("button", { name: "查看订单 PO-26091036" }).click();
  await expect(page.getByRole("dialog")).toContainText("PO-26091036");
  await page.getByRole("button", { name: "返回列表" }).click();
  await expect(page.locator(".el-table__row")).toHaveCount(10);
  await expect(page.locator(".el-pagination")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("原生切换保留筛选与已选分类，跨兼容入口后可返回默认主题", async ({ page }) => {
  await page.goto("/theme.html");
  await assertTheme(page, "walsin");
  const nav = page.getByRole("navigation");
  await page.locator(".category").filter({ hasText: "液压泵" }).click();
  const keyword = page.getByPlaceholder("订单号、物料或供应商");
  await keyword.fill("华洲");
  await keyword.press("Enter");
  await nav.getByRole("button", { name: "华新", exact: true }).click();
  await assertTheme(page, "walsin");
  await expect(keyword).toHaveValue("华洲");
  await expect(page.locator(".el-table__row")).toHaveCount(4);
  await nav.getByRole("button", { name: "标准" }).click();
  await assertTheme(page, "base");
  await expect(page.locator(".el-table__row")).toHaveCount(4);
  await nav.getByRole("button", { name: "华新 · 兼容" }).click();
  await assertTheme(page, "legacy");
  await nav.getByRole("button", { name: "标准" }).click();
  await assertTheme(page, "base");
});

function sampleStyles(page: Page) {
  return page.evaluate(() =>
    [".query .el-input__inner", ".query .el-button", ".el-tree-node__content", ".el-table th", ".el-pager li"]
      .map(selector => {
        const target = document.querySelector(selector)!;
        const { backgroundColor, color, borderRadius, fontSize } = getComputedStyle(target);
        return { selector, backgroundColor, color, borderRadius, fontSize, height: target.getBoundingClientRect().height };
      }),
  );
}

for (const id of ["base", "walsin"] as const) {
  test(`${modes[id].label} · 固定样式表和基座动态装载呈现相同主题`, async ({ page }) => {
    await page.goto("/theme.html?theme=" + id);
    await assertTheme(page, id);
    const dynamic = await sampleStyles(page);
    await page.goto("/theme.html?static&theme=" + id);
    await assertTheme(page, id, true);
    expect(await sampleStyles(page)).toEqual(dynamic);
  });
}

test("维护者提供少量差异即可离线验收，不加载其他主题或访问网络", async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), "wl-theme-review-"));
  try {
    const input = join(root, "brand.json");
    writeFileSync(input, JSON.stringify({ schema: 1, id: "factory-green", base: "base",
      tokens: { "color-primary": "#16685a", "radius-control": "10px", "form-height": "34px", "table-header-height": "48px" } }));
    const script = fileURLToPath(new URL("../../../scripts/generate-themes.mjs", import.meta.url));
    const { preview, changed } = JSON.parse(execFileSync(process.execPath, [script, "--preview", input], {
      env: { ...process.env, TMPDIR: root, TMP: root, TEMP: root }, encoding: "utf8",
    }));
    expect(changed).toBe(19);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (/^https?:/i.test(request.url())) errors.push(request.url()); });
    await page.goto(pathToFileURL(preview).href);
    await expect(page.getByText("企业试色 · 未发布")).toBeVisible();
    await expect(page.locator(".el-table__header th").first()).toHaveCSS("height", "48px");
    await assertCenters(page);
    const query = page.getByRole("button", { name: "查询" });
    await expect(query).toHaveCSS("background-color", "rgb(22, 104, 90)");
    await expect(query).toHaveCSS("border-radius", "10px");
    await expect.poll(() => page.locator(".query .el-input__wrapper").first().evaluate(el => el.getBoundingClientRect().height)).toBe(34);
    await page.getByPlaceholder("订单号、物料或供应商").fill("po-26091036");
    await query.click();
    await expect(page.locator(".el-table__row")).toHaveCount(1);
    expect(errors).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("选型单的八项常用选择在华新版离线页面实际生效", async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), "wl-theme-overrides-"));
  try {
    const input = join(root, "brand.json");
    writeFileSync(input, JSON.stringify({ schema: 1, id: "review", base: "walsin", tokens: {
      "color-primary": "#16685a", "font-size-body": "16px", "radius-control": "10px", "form-height": "34px",
      "tree-height": "38px", "table-header-height": "48px", "table-row-height": "40px", "pagination-height": "30px",
    }}));
    const script = fileURLToPath(new URL("../../../scripts/generate-themes.mjs", import.meta.url));
    const { preview } = JSON.parse(execFileSync(process.execPath, [script, "--preview", input], {
      env: { ...process.env, TMPDIR: root, TMP: root, TEMP: root }, encoding: "utf8",
    }));
    await page.goto(pathToFileURL(preview).href);
    const query = page.getByRole("button", { name: "查询" });
    await expect(query).toHaveCSS("background-color", "rgb(22, 104, 90)");
    await expect(query).toHaveCSS("border-radius", "10px");
    await expect(page.locator("body")).toHaveCSS("font-size", "16px");
    await expect.poll(() => page.locator(".query .el-input__wrapper").first().evaluate(el => el.getBoundingClientRect().height)).toBe(34);
    await expect(page.locator(".el-tree-node__content").first()).toHaveCSS("height", "38px");
    await expect(page.locator(".el-table__header th").first()).toHaveCSS("height", "48px");
    await expect(page.locator(".el-table__row").first()).toHaveCSS("height", "40px");
    await expect(page.locator(".el-pager li").first()).toHaveCSS("height", "30px");
    await assertCenters(page);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("两个独立 Vue 应用同页换肤，分组表头、固定列、选择列与弹窗互不干扰", async ({ page }) => {
  await page.goto("/parallel.html");
  const purchase = page.locator("#purchase");
  const stock = page.locator("#stock");
  const primary = (name: string) => page.locator(name + " footer button");
  await expect(primary("#purchase")).toHaveCSS("background-color", modes.base.primary);
  await expect(primary("#stock")).toHaveCSS("background-color", modes.walsin.primary);
  await expect(page.locator("style[data-wl-design-system]")).toHaveCount(1);
  await expect(page.locator("html")).not.toHaveAttribute("data-wl-theme", /.+/);
  await expect.poll(() => page.evaluate(tableCenters)).toMatchObject({
    headerCells: 12, dataCells: 30, headerAligned: true, bodyAligned: true,
  });
  if (process.env.WL_UI_CAPTURE_THEMES === "1") {
    await page.evaluate(() => document.fonts.ready);
    const path = fileURLToPath(new URL("../../../docs/images/theme-parallel.png", import.meta.url));
    await page.screenshot({ path, animations: "disabled", scale: "css" });
  }
  await Promise.all([purchase, stock].map(async app => {
    const offsets = await app.locator(".el-checkbox__inner").evaluateAll(boxes => boxes.map(box => {
      const { x, width } = box.getBoundingClientRect();
      return x + width / 2;
    }));
    expect(offsets).toHaveLength(4);
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThanOrEqual(1);
  }));
  await stock.locator("tbody .el-checkbox__inner").first().click();
  await purchase.getByText("切换风格").click();
  await expect(primary("#purchase")).toHaveCSS("background-color", modes.walsin.primary);
  await stock.getByText("切换风格").click();
  await expect(primary("#stock")).toHaveCSS("background-color", modes.base.primary);
  await expect(primary("#purchase")).toHaveCSS("background-color", modes.walsin.primary);
  await expect(stock.getByText("已选 1 项", { exact: false })).toBeVisible();
  await expect(purchase.getByText("已选 0 项", { exact: false })).toBeVisible();
  await primary("#purchase").click();
  const back = purchase.getByRole("button", { name: "返回明细" });
  await expect(back).toHaveCSS("background-color", modes.walsin.primary);
  await back.click();
  await expect(purchase.getByRole("dialog")).toBeHidden();
  await primary("#stock").click();
  await expect(stock.getByRole("button", { name: "返回明细" })).toHaveCSS("background-color", modes.base.primary);
});

test("平台复用、登录竞态、内联冲突、企业资源及子模块原地切换", async ({ page }) => {
  await page.route("**/platform-test", route => route.fulfill({
    contentType: "text/html; charset=utf-8", body: `<!doctype html><meta charset="utf-8"><style>
      html .el-table--default .el-table__header-wrapper th { height:36px }
      button {background: var(--el-color-primary)}
    </style><button>设置</button><section><input value="保留筛选">
      <button>查询</button><div class="el-table--default"><div class="el-table__header-wrapper">
        <table><thead><tr><th>订单</th></tr></thead></table></div></div></section>`,
  }));
  await page.goto("/platform-test");
  const moduleUrl = "/@fs/" + fileURLToPath(new URL("../../../runtime/theme.ts", import.meta.url));
  const report = await page.evaluate(async url => {
    const { installPlatformTheme, getPlatformTheme } = await import(url);
    const asset = { schema:1, id:"factory", base:"base", tokens:{"color-primary":"#16685a", "table-header-height":"48px"} };
    const host = installPlatformTheme({ brands:[asset], nonce:"sample" });
    const button = document.querySelector("section button")!;
    const snapshot = () => [getComputedStyle(button).backgroundColor, getComputedStyle(document.querySelector("th")!).height];
    const original = snapshot();
    const settings = getPlatformTheme();
    await host.refresh(async () => [{ useFlag:true, content:JSON.stringify({ themeId:"factory" }) }]);
    const factory = snapshot();
    const verified = settings.verify().ok && settings.verify().applied === "factory";
    const late = host.refresh(async () => [{ useFlag:true, themeId:"base" }]);
    settings.setTheme("walsin");
    const ignored = !(await late);
    const selected = snapshot();
    document.body.style.setProperty("--el-color-primary","#bf4512");
    const collision = !settings.verify().ok;
    const scope = document.querySelector("section")!;
    const local = installPlatformTheme({ scope, theme:"factory", brands:[asset] });
    const isolated = snapshot();
    const body = getComputedStyle(document.querySelector("body > button")!).backgroundColor;
    local.setTheme("base");
    const switched = snapshot();
    local.dispose();
    document.body.style.removeProperty("--el-color-primary");
    const recovered = host.verify().ok;
    host.dispose();
    return { original,factory,verified,ignored,selected,collision,isolated,body,switched,recovered,
      clean: document.querySelectorAll("style[nonce], [data-wl-theme-asset], [data-wl-theme-host], [data-wl-theme-scope]").length,
      input:document.querySelector("input")!.value };
  },moduleUrl);
  expect(report).toEqual({
    original:["rgb(0, 42, 143)","44px"],factory:["rgb(22, 104, 90)","48px"],verified:true,
    ignored:true,selected:["rgb(0, 42, 143)","44px"],collision:true,isolated:["rgb(22, 104, 90)","48px"],
    body:"rgb(191, 69, 18)",switched:["rgb(49, 87, 213)","44px"],recovered:true,clean:0,input:"保留筛选",
  });
});

test("子应用真实按钮和表头可复查，旧平台的兼容化妆随基座接管而退出", async ({page}) => {
  await page.route("**/theme-mount.html", route => route.fulfill({
    contentType: "text/html", body: '<!doctype html><html><body><section id="child"></section></body></html>',
  }));
  await page.goto("/theme-mount.html");
  const url = "/theme-mount.ts";
  const report = await page.evaluate(async source => {
    const { mountProjectTheme, renderChild } = await import(source);
    const root = document.querySelector<HTMLElement>("#child")!;
    const brand = {schema:1,id:"factory",base:"base",tokens:{
      "color-primary":"#16685a", "radius-control":"10px", "table-header-height":"48px", "form-height":"34px",
    }};
    const opts = {role:"legacy",theme:brand.id,brands:[brand]};
    const legacy = mountProjectTheme(opts);
    renderChild(root);
    const loaded = mountProjectTheme(opts);
    const query = root.querySelector<HTMLElement>(".el-button:not(.is-plain)")!;
    query.style.backgroundColor = "#ef0022";
    legacy.dispose();
    document.body.style.setProperty("--el-color-primary","#bf4512");
    const settle = () => new Promise(resolve => setTimeout(resolve, 360));
    await settle();
    const snapshot = () => {
      const button = getComputedStyle(root.querySelector(".el-button:not(.is-plain)")!);
      return [button.backgroundColor,button.borderRadius,getComputedStyle(root.querySelector("th")!).height];
    };
    const grid = root.querySelector(".ag-root-wrapper")!;
    const old = {actual:snapshot(), verified:loaded.verify(root),
      alignment:["th","td"].map(tag => getComputedStyle(root.querySelector(tag + " .cell")!).textAlign),
      agHeader:getComputedStyle(grid).getPropertyValue("--ag-header-height").trim(),
      agCell:getComputedStyle(grid.querySelector(".ag-header-cell")!).height};
    const panel = root.appendChild(document.createElement("article"));
    const localTheme = mountProjectTheme({role:"scoped",scope:panel,theme:"base"});
    const copy = panel.appendChild(query.cloneNode(true)) as HTMLElement;
    const independent = [localTheme.verify().theme,getComputedStyle(copy).backgroundColor,loaded.verify(root).controls];
    localTheme.dispose();
    panel.remove();
    query.style.removeProperty("background-color");
    loaded.dispose();
    const restored = getComputedStyle(document.body).getPropertyValue("--el-color-primary").trim();
    document.body.style.removeProperty("--el-color-primary");
    const host = mountProjectTheme({role:"host",theme:"walsin"});
    const remote = mountProjectTheme({role:"legacy"});
    await settle();
    const before = remote.verify(root);
    root.style.setProperty("--el-color-primary","#bf4512");
    root.querySelector<HTMLElement>(".el-input__wrapper")!.style.setProperty("height","42px");
    root.querySelector("th")!.style.setProperty("height","61px");
    await settle();
    const local = {global:host.verify().ok,report:remote.verify(root),actual:snapshot()};
    root.removeAttribute("style");
    root.querySelector<HTMLElement>(".el-input__wrapper")!.style.removeProperty("height");
    root.querySelector("th")!.style.removeProperty("height");
    await settle();
    const after = remote.verify(root);
    remote.dispose();
    host.dispose();
    return {old,independent,restored,mode:remote.mode,before,local,after,
      clean: document.querySelectorAll("[data-wl-theme-compat], [data-wl-theme-host], style[data-wl-design-system]").length};
  }, url);
  expect(report.independent).toEqual(["base","rgb(239, 0, 34)",3]);
  expect(report.old.alignment).toEqual(["center","center"]);
  expect(report.old.agHeader).toBe("48px");
  expect(report.old.agCell).toBe("48px");
  expect(report.old.actual).toEqual(["rgb(22, 104, 90)","10px","48px"]);
  expect(report.old.verified).toMatchObject({ok:true,theme:"factory",controls:3,differences:[]});
  expect(report.restored).toBe("#bf4512");
  expect(report.mode).toBe("inherited");
  expect(report.before).toMatchObject({ok:true,theme:"walsin",controls:3,differences:[]});
  expect(report.local.global).toBe(true);
  expect(report.local.report.ok).toBe(false);
  expect(report.local.report.differences.map((item:{name:string}) => item.name)).toEqual([
    "--el-color-primary","主按钮背景色","单行表单高度","默认表头高度",
  ]);
  expect(report.local.actual).toEqual(["rgb(191, 69, 18)","6px","61px"]);
  expect(report.after).toMatchObject({ok:true,controls:3});
  expect(report.clean).toBe(0);
});

test("常规控件验收略过隐藏按钮、数字输入与多行表头，仍能发现后续控件偏差", async ({page}) => {
  await page.route("**/theme-mount.html", route => route.fulfill({
    contentType: "text/html", body: '<!doctype html><html><body><section id="app"></section></body></html>',
  }));
  await page.goto("/theme-mount.html");
  const report = await page.evaluate(async url => {
    const { mountProjectTheme, renderChild } = await import(url);
    const root = document.querySelector<HTMLElement>("#app")!;
    const host = mountProjectTheme({role:"host"});
    renderChild(root);
    await new Promise(requestAnimationFrame);
    const btn = root.querySelector<HTMLElement>(".el-button:not(.is-plain)")!;
    const input = root.querySelector<HTMLElement>(".el-input__wrapper")!;
    const title = root.querySelector("th")!;
    const excluded = document.createElement("aside");
    root.prepend(excluded);
    const hidden = excluded.appendChild(btn.cloneNode(true)) as HTMLElement;
    hidden.style.cssText = "visibility:hidden;background-color:red";
    const compound = excluded.appendChild(root.querySelector("form")!.cloneNode(true)) as HTMLElement;
    compound.classList.add("el-input-number");
    const grouped = excluded.appendChild(root.querySelector(".el-table")!.cloneNode(true)) as HTMLElement;
    const head = grouped.querySelector("thead")!;
    head.appendChild(head.firstElementChild!.cloneNode(true));
    const settle = () => new Promise(resolve => setTimeout(resolve, 360));
    await settle();
    const verified = host.verify(root);
    btn.style.borderRadius = "7px";
    input.style.height = "40px";
    title.style.height = "52px";
    await settle();
    const errors = host.verify(root).differences.map((item:{name:string}) => item.name);
    host.dispose();
    return {verified,errors};
  }, "/theme-mount.ts");
  expect(report.verified).toMatchObject({ok:true,controls:3});
  expect(report.errors).toEqual(["主按钮圆角","单行表单高度","默认表头高度"]);
});
