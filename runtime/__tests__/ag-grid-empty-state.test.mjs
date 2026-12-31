import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import {
  AG_GRID_EMPTY_BODY_MIN_HEIGHT,
  installAgGridEmptyStateGuard,
  refreshAgGridEmptyStateLayout,
  uninstallAgGridEmptyStateGuard,
} from "../ag-grid-empty-state.ts";

let window;
const previousGlobals = new Map();

function expose(name, value) {
  previousGlobals.set(name, globalThis[name]);
  globalThis[name] = value;
}

function rect(element, { height, left = 0, top = 0, width = 600 }) {
  element.getBoundingClientRect = () => ({
    bottom: top + height,
    height,
    left,
    right: left + width,
    toJSON: () => ({}),
    top,
    width,
    x: left,
    y: top,
  });
}

function emptyGrid({ bodyHeight, top = 0 }) {
  const host = window.document.createElement("div");
  host.className = "ag-grid-table";
  host.innerHTML = `
    <div class="ag-root-wrapper">
      <div class="ag-header"></div>
      <div class="ag-body">
        <div class="ag-body-viewport"></div>
      </div>
      <div class="ag-overlay">
        <div class="ag-overlay-no-rows-wrapper">
          <span class="ag-overlay-no-rows-center">暂无数据</span>
        </div>
      </div>
    </div>
  `;
  const root = host.querySelector(".ag-root-wrapper");
  const body = host.querySelector(".ag-body-viewport");
  const overlay = host.querySelector(".ag-overlay-no-rows-wrapper");
  const totalHeight = 36 + bodyHeight;
  rect(host, { height: totalHeight, top });
  rect(root, { height: totalHeight, top });
  rect(body, { height: bodyHeight, top: top + 36 });
  rect(host.querySelector(".ag-header"), { height: 36, top });
  return { body, host, overlay, root, totalHeight };
}

beforeEach(() => {
  window = new Window({ url: "https://wl-ui.test/" });
  expose("window", window);
  expose("document", window.document);
  expose("Element", window.Element);
  expose("HTMLElement", window.HTMLElement);
  expose("MutationObserver", window.MutationObserver);
  expose(
    "ResizeObserver",
    class {
      disconnect() {}
      observe() {}
    },
  );
});

afterEach(() => {
  uninstallAgGridEmptyStateGuard();
  window.close();
  for (const [name, value] of previousGlobals) {
    if (value === undefined) delete globalThis[name];
    else globalThis[name] = value;
  }
  previousGlobals.clear();
});

describe("AG Grid 空状态布局守护", () => {
  for (const [attribute, value] of [["style", "display:none"], ["style", "visibility:hidden"], ["hidden", ""], ["aria-hidden", "true"]]) {
    it(`隐藏祖先 ${attribute}=${value} 不参与空态预算，重新显示后恢复`, () => {
      const wrapper = document.createElement("div");
      const grid = emptyGrid({ bodyHeight: 64 });
      wrapper.append(grid.host);
      document.body.append(wrapper);
      wrapper.setAttribute(attribute, value);
      installAgGridEmptyStateGuard();
      refreshAgGridEmptyStateLayout();
      assert.ok(!grid.host.hasAttribute("data-wl-ui-empty-host"));
      wrapper.removeAttribute(attribute);
      refreshAgGridEmptyStateLayout();
      assert.ok(grid.host.hasAttribute("data-wl-ui-empty-host"));
      wrapper.setAttribute(attribute, value);
      refreshAgGridEmptyStateLayout();
      assert.equal(grid.host.style.getPropertyValue("--wl-ui-empty-host-min-height"), "");
    });
  }

  it("零尺寸宿主等待布局恢复，不生成空态最小高度", () => {
    const grid = emptyGrid({ bodyHeight: 64 });
    document.body.append(grid.host);
    rect(grid.host, { height: 0, width: 0 });
    installAgGridEmptyStateGuard();
    refreshAgGridEmptyStateLayout();
    assert.ok(!grid.host.hasAttribute("data-wl-ui-empty-host"));
    rect(grid.host, { height: 100 });
    refreshAgGridEmptyStateLayout();
    assert.ok(grid.host.hasAttribute("data-wl-ui-empty-host"));
  });

  it("数据 viewport 暂时为零时也不能把宿主留白累计成表头高度", () => {
    const grid = emptyGrid({ bodyHeight: 0 });
    document.body.append(grid.host);
    rect(grid.host, { height: 1900 });
    rect(grid.root, { height: 1900 });
    installAgGridEmptyStateGuard();
    for (let index = 0; index < 20; index++) refreshAgGridEmptyStateLayout();
    assert.equal(grid.host.style.getPropertyValue("--wl-ui-empty-host-min-height"), "196px");
  });

  it("可见有数据页签与两个隐藏空表混用，反复计量不得撑高分区", () => {
    const split = document.createElement("div");
    split.className = "drager_row";
    split.innerHTML = '<div class="drager_bottom"><div class="el-tabs__content"><div class="el-tab-pane">有数据的当前页签</div></div></div>';
    const pane = split.firstElementChild;
    for (let index = 0; index < 2; index++) {
      const tab = document.createElement("div");
      tab.className = "el-tab-pane";
      tab.style.display = "none";
      const grid = emptyGrid({ bodyHeight: 0 });
      rect(grid.host, { height: 0, width: 0 });
      tab.append(grid.host);
      pane.firstElementChild.append(tab);
    }
    document.body.append(split);
    rect(pane, { height: 300 });
    installAgGridEmptyStateGuard();
    for (let index = 0; index < 20; index++) refreshAgGridEmptyStateLayout();
    assert.ok(!pane.hasAttribute("data-wl-ui-empty-pane"));
    assert.ok(!split.hasAttribute("data-wl-ui-empty-scroll"));
  });

  it("预算只计入可见工具栏、边距和空态内容，旧分区高度不反馈进新预算", () => {
    const split = document.createElement("div");
    split.className = "drager_row";
    split.innerHTML = '<div class="drager_bottom" style="padding:4px;display:flex;flex-direction:column;row-gap:6px"><div class="toolbar" style="margin-bottom:2px"></div></div>';
    const pane = split.firstElementChild;
    const grid = emptyGrid({ bodyHeight: 64 });
    pane.append(grid.host);
    document.body.append(split);
    rect(pane, { height: 1900 });
    rect(pane.firstElementChild, { height: 32 });
    installAgGridEmptyStateGuard();
    for (let index = 0; index < 20; index++) refreshAgGridEmptyStateLayout();
    assert.equal(pane.style.getPropertyValue("--wl-ui-empty-pane-min-height"), "244px");
    rect(pane.firstElementChild, { height: 20 });
    refreshAgGridEmptyStateLayout();
    assert.equal(pane.style.getPropertyValue("--wl-ui-empty-pane-min-height"), "232px");
    split.remove();
    refreshAgGridEmptyStateLayout();
    assert.ok(!pane.hasAttribute("data-wl-ui-empty-pane"));
    document.body.append(split);
    refreshAgGridEmptyStateLayout();
    assert.equal(pane.style.getPropertyValue("--wl-ui-empty-pane-min-height"), "232px");
  });

  it("同一分区并排空表取高度最大值，纵排空表累计需求", () => {
    const split = document.createElement("div");
    split.className = "drager_row";
    split.innerHTML = '<div class="drager_bottom" style="display:flex;flex-direction:row"></div>';
    const pane = split.firstElementChild;
    pane.append(emptyGrid({ bodyHeight: 64 }).host, emptyGrid({ bodyHeight: 64 }).host);
    document.body.append(split);
    rect(pane, { height: 1900 });
    installAgGridEmptyStateGuard();
    refreshAgGridEmptyStateLayout();
    assert.equal(pane.style.getPropertyValue("--wl-ui-empty-pane-min-height"), "196px");
    pane.style.flexDirection = "column";
    refreshAgGridEmptyStateLayout();
    assert.equal(pane.style.getPropertyValue("--wl-ui-empty-pane-min-height"), "392px");
  });

  it("始终按真实数据区定位并保留完整 160px 空态", () => {
    assert.equal(AG_GRID_EMPTY_BODY_MIN_HEIGHT, 160);
    const grid = emptyGrid({ bodyHeight: 64 });
    window.document.body.append(grid.host);

    installAgGridEmptyStateGuard();
    refreshAgGridEmptyStateLayout();

    assert.ok(grid.overlay.hasAttribute("data-wl-ui-empty-overlay"));
    assert.equal(
      grid.overlay.style.getPropertyValue("--wl-ui-empty-overlay-top"),
      "36px",
    );
    assert.equal(
      grid.overlay.style.getPropertyValue("--wl-ui-empty-overlay-height"),
      "160px",
    );
    assert.ok(grid.host.hasAttribute("data-wl-ui-empty-host"));
    assert.equal(
      grid.host.style.getPropertyValue("--wl-ui-empty-host-min-height"),
      "196px",
    );
  });

  it("上下分屏只给持有空态 Grid 的 pane 设置内容地板", () => {
    const split = window.document.createElement("div");
    split.className = "drager_row";
    const topPane = window.document.createElement("div");
    topPane.className = "drager_top";
    const slider = window.document.createElement("div");
    slider.className = "slider_row";
    const bottomPane = window.document.createElement("div");
    bottomPane.className = "drager_bottom";
    const grid = emptyGrid({ bodyHeight: 64 });
    topPane.append(grid.host);
    split.append(topPane, slider, bottomPane);
    window.document.body.append(split);
    rect(split, { height: 220 });
    rect(topPane, { height: 100 });
    rect(bottomPane, { height: 100, top: 120 });

    installAgGridEmptyStateGuard();
    refreshAgGridEmptyStateLayout();

    assert.equal(split.getAttribute("data-wl-ui-empty-scroll"), "row");
    assert.equal(
      topPane.style.getPropertyValue("--wl-ui-empty-pane-min-height"),
      "196px",
    );
    // 未持有空态 Grid 的 pane 不得钉死：旧逻辑按初始高度快照给它设置
    // min-height，导致分栏手柄失去行程。
    assert.ok(!bottomPane.hasAttribute("data-wl-ui-empty-pane"));
    assert.equal(
      bottomPane.style.getPropertyValue("--wl-ui-empty-pane-min-height"),
      "",
    );
  });

  it("上下分栏存在空表格时手柄必须保留拖动行程", () => {
    // 复刻 wl-ui-produce 计划下达页实测场景：上 pane 为有数据的表格
    // （无空态 overlay，不属于守护管辖），下 pane 为未加载明细的空表格。
    const split = window.document.createElement("div");
    split.className = "drager_row";
    const topPane = window.document.createElement("div");
    topPane.className = "drager_top";
    const slider = window.document.createElement("div");
    slider.className = "slider_row";
    const bottomPane = window.document.createElement("div");
    bottomPane.className = "drager_bottom";
    const dataHost = window.document.createElement("div");
    dataHost.className = "ag-grid-table";
    dataHost.innerHTML = '<div class="ag-root-wrapper"></div>';
    topPane.append(dataHost);
    const empty = emptyGrid({ bodyHeight: 288, top: 400 });
    bottomPane.append(empty.host);
    split.append(topPane, slider, bottomPane);
    window.document.body.append(split);
    rect(split, { height: 724 });
    rect(topPane, { height: 380 });
    rect(slider, { height: 20, top: 380 });
    rect(bottomPane, { height: 324, top: 400 });

    installAgGridEmptyStateGuard();
    refreshAgGridEmptyStateLayout();

    assert.equal(split.getAttribute("data-wl-ui-empty-scroll"), "row");
    // 有数据的上 pane 完全不被钉死。
    assert.ok(!topPane.hasAttribute("data-wl-ui-empty-pane"));
    // 空表格 pane 的地板是内容需求（196px），不是初始快照（324px）。
    assert.ok(bottomPane.hasAttribute("data-wl-ui-empty-pane"));
    assert.equal(
      bottomPane.style.getPropertyValue("--wl-ui-empty-pane-min-height"),
      "196px",
    );
    // 地板之和 + 手柄必须小于容器高度，手柄才有行程。
    assert.ok(0 + 20 + 196 < 724);
  });

  it("左右分屏使用同一最小高度，避免两侧视觉尺寸不一致", () => {
    const split = window.document.createElement("div");
    split.className = "drag-col-container";
    const leftPane = window.document.createElement("div");
    leftPane.className = "drag-left";
    const slider = window.document.createElement("div");
    slider.className = "slider-col";
    const rightPane = window.document.createElement("div");
    rightPane.className = "drag-right";
    const grid = emptyGrid({ bodyHeight: 64 });
    rightPane.append(grid.host);
    split.append(leftPane, slider, rightPane);
    window.document.body.append(split);
    rect(split, { height: 100 });
    rect(leftPane, { height: 100, width: 290 });
    rect(rightPane, { height: 100, left: 310, width: 290 });

    installAgGridEmptyStateGuard();
    refreshAgGridEmptyStateLayout();

    assert.equal(split.getAttribute("data-wl-ui-empty-scroll"), "column");
    assert.equal(
      leftPane.style.getPropertyValue("--wl-ui-empty-pane-min-height"),
      "196px",
    );
    assert.equal(
      rightPane.style.getPropertyValue("--wl-ui-empty-pane-min-height"),
      "196px",
    );
  });

  it("数据恢复和豁免区域不会残留尺寸或结构标记", () => {
    const grid = emptyGrid({ bodyHeight: 64 });
    window.document.body.append(grid.host);
    installAgGridEmptyStateGuard();
    refreshAgGridEmptyStateLayout();
    grid.overlay.closest(".ag-overlay").classList.add("ag-hidden");
    refreshAgGridEmptyStateLayout();

    assert.ok(!grid.overlay.hasAttribute("data-wl-ui-empty-overlay"));
    assert.ok(!grid.host.hasAttribute("data-wl-ui-empty-host"));
    assert.equal(grid.host.style.getPropertyValue("--wl-ui-empty-host-min-height"), "");

    const exempt = window.document.createElement("div");
    exempt.className = "session-login";
    const exemptGrid = emptyGrid({ bodyHeight: 64 });
    exempt.append(exemptGrid.host);
    window.document.body.append(exempt);
    refreshAgGridEmptyStateLayout();
    assert.ok(!exemptGrid.overlay.hasAttribute("data-wl-ui-empty-overlay"));
    assert.ok(!exemptGrid.host.hasAttribute("data-wl-ui-empty-host"));
  });

  it("嵌套 Grid 的空态只归属于最近的 Grid 根", () => {
    const outerHost = window.document.createElement("div");
    outerHost.className = "ag-grid-table";
    outerHost.innerHTML = `
      <div class="ag-root-wrapper">
        <div class="ag-body"><div class="ag-body-viewport"></div></div>
      </div>
    `;
    const outerRoot = outerHost.querySelector(".ag-root-wrapper");
    const outerBody = outerHost.querySelector(".ag-body-viewport");
    const innerGrid = emptyGrid({ bodyHeight: 64, top: 36 });
    outerBody.append(innerGrid.host);
    window.document.body.append(outerHost);
    rect(outerHost, { height: 260 });
    rect(outerRoot, { height: 260 });
    rect(outerBody, { height: 224, top: 36 });

    installAgGridEmptyStateGuard();
    refreshAgGridEmptyStateLayout();

    assert.ok(!outerHost.hasAttribute("data-wl-ui-empty-host"));
    assert.ok(innerGrid.host.hasAttribute("data-wl-ui-empty-host"));
    assert.ok(innerGrid.overlay.hasAttribute("data-wl-ui-empty-overlay"));
  });
});
