import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyGridContentColumnWidths, planTableColumnWidths } from "../core/column-widths.ts";

const measureText = (text, part) => text.length * (part === "header" ? 10 : 8);

const contentColumn = (key, options = {}) => ({
  key,
  content: {
    header: key,
    readText: (row) => row[key],
    minWidth: 40,
    maxWidth: 150,
    ...options,
  },
});

describe("planTableColumnWidths 内容列宽", () => {
  it("无数据和仅有空值时保留表头及留白预算，不拉伸空列", () => {
    const columns = [
      contentColumn("material", { header: "物料名称", headerExtraWidth: 28 }),
      contentColumn("remark", { header: "备注" }),
    ];
    const expected = [
      { key: "material", width: 68 },
      { key: "remark", width: 40 },
    ];

    assert.deepEqual(planTableColumnWidths(columns, [], { measureText, availableWidth: 800 }), expected);
    const rows = [{ material: undefined, remark: "   " }, { material: null, remark: "" }];
    assert.deepEqual(planTableColumnWidths(columns, rows, { measureText, availableWidth: 800 }), expected);
  });

  it("可见内容列分配剩余空间，保留锁定宽度并将到顶份额移给其他列", () => {
    const columns = [
      { key: "index", width: 55 },
      { key: "manual", width: 70 },
      contentColumn("empty", { minWidth: 60 }),
      contentColumn("amount", { minWidth: 80, maxWidth: 110 }),
      contentColumn("flag", { maxWidth: 130 }),
    ];
    const rows = [{ empty: null, amount: 0, flag: false }];
    const plan = planTableColumnWidths(columns, rows, { measureText, availableWidth: 355 });

    assert.deepEqual(plan, [
      { key: "empty", width: 60 },
      { key: "amount", width: 110 },
      { key: "flag", width: 60 },
    ]);
    assert.equal(plan.reduce((sum, { width }) => sum + width, 55 + 70), 355);
  });

  it("窄屏保留内容宽度给表格滚动，有空余也不超过列上限", () => {
    const columns = [
      { key: "index", width: 55 },
      contentColumn("name", { header: "名称", minWidth: 80, maxWidth: 100 }),
    ];
    const rows = [{ name: "AB-12345" }];
    assert.deepEqual(planTableColumnWidths(columns, rows, { measureText, availableWidth: 120 }), [
      { key: "name", width: 80 },
    ]);
    assert.deepEqual(planTableColumnWidths(columns, rows, { measureText, availableWidth: 600 }), [
      { key: "name", width: 100 },
    ]);
  });

  it("显式完整展示测量当前页最长显示文本，普通文本忽略少量异常长值", () => {
    const columns = [
      contentColumn("kind", {
        readText: (row) => row.label,
        cellExtraWidth: 16,
        maxWidth: 120,
      }),
      contentColumn("name", {
        readText: (row) => row.label,
        fit: "full-text",
        cellExtraWidth: 16,
        maxWidth: 120,
      }),
    ];
    const rows = Array.from({ length: 20 }, () => ({ label: "特种" }));
    const calls = [];
    const options = {
      measureText: (value, part) => {
        calls.push([value, part]);
        return measureText(value, part);
      },
    };
    rows[19] = { label: "金属材料长编码" };
    assert.deepEqual(planTableColumnWidths(columns, rows, options), [
      { key: "kind", width: 40 },
      { key: "name", width: 72 },
    ]);
    assert.equal(calls.filter(([value, part]) => value === "特种" && part === "cell").length, 1);

    rows[19] = { label: "金属材料长编码".repeat(6) };
    assert.equal(planTableColumnWidths(columns, rows, options)[1].width, 120);
  });

  it("反复调用只更新宽度计划，隐藏时不应用，输入和手动宽度保持原值", () => {
    const fixed = Object.freeze({ key: "name", width: 129 });
    const adaptive = contentColumn("remark", { header: "说明" });
    Object.freeze(adaptive.content);
    const columns = Object.freeze([fixed, Object.freeze(adaptive)]);
    const rows = Object.freeze([Object.freeze({ remark: "新增数据", name: "不应参与测量" })]);

    assert.deepEqual(planTableColumnWidths(columns, rows, { measureText, availableWidth: 0 }), []);
    assert.deepEqual(planTableColumnWidths(columns, rows, { measureText, availableWidth: 215 }), [
      { key: "remark", width: 86 },
    ]);
    assert.deepEqual(planTableColumnWidths(columns, [], { measureText, availableWidth: 215 }), [
      { key: "remark", width: 40 },
    ]);
    assert.equal(fixed.width, 129);
  });

  it("无效的上下限不会给宿主返回可部分应用的宽度", () => {
    const columns = [contentColumn("name", { minWidth: 140, maxWidth: 100 })];
    assert.throws(() => planTableColumnWidths(columns, [], { measureText }), RangeError);
  });

  it("拒绝非有限留白或不可信的现有列宽，避免给宿主写入 NaN 或分出多余宽度", () => {
    const columns = [contentColumn("name")];
    for (const width of [NaN, Infinity, -12]) {
      assert.deepEqual(planTableColumnWidths([{ key: "fixed", width }, ...columns], [], {
        measureText, availableWidth: 240,
      }), []);
    }
    for (const extra of [{ headerExtraWidth: NaN }, { cellExtraWidth: Infinity }, { cellExtraWidth: -1 }]) {
      assert.throws(() => planTableColumnWidths([contentColumn("name", extra)], [], { measureText }), /Invalid extra width/);
    }
  });
});

describe("applyGridContentColumnWidths AG Grid 宽度更新契约", () => {
  it("恢复列状态、翻页和缩放后只更新变化的合格显示列，保留用户设置", () => {
    const columnState = [
      { colId: "heat", width: 47, pinned: "left", sort: "desc" },
      { colId: "hidden", width: 160, hide: true },
      { colId: "lot", width: 112, sort: "asc" },
      { colId: "name", width: 80, sort: "desc" },
      { colId: "operations", width: 54, pinned: "right" },
    ];
    const updates = [];
    const api = {
      getAllDisplayedColumns: () => columnState
        .filter((column) => !column.hide)
        .map((column) => ({
          getColId: () => column.colId,
          getActualWidth: () => column.width,
          isPinned: () => Boolean(column.pinned),
        })),
      applyColumnState: (params) => {
        updates.push(params);
        for (const change of params.state) {
          Object.assign(columnState.find((column) => column.colId === change.colId), change);
        }
        return true;
      },
    };
    const original = columnState.map((column) => ({ ...column }));
    const contentColumns = new Map(columnState
      .filter(({ colId }) => colId !== "operations")
      .map(({ colId }) => [colId, contentColumn(colId).content]));
    const options = { contentColumns, measureText, availableWidth: 320, manuallySized: new Set(["lot"]) };

    assert.equal(applyGridContentColumnWidths(api, [{ name: "标准物料" }], options), true);
    assert.equal(applyGridContentColumnWidths(api, [{ name: "其他物料" }], options), false);
    assert.equal(applyGridContentColumnWidths(api, [], { ...options, availableWidth: 0 }), false);
    assert.equal(applyGridContentColumnWidths(api, [{ name: "AB1234567890" }], { ...options, availableWidth: 180 }), true);

    assert.deepEqual(updates, [
      { state: [{ colId: "name", width: 107 }] },
      { state: [{ colId: "name", width: 96 }] },
    ]);
    assert.deepEqual(columnState, original.map((column) => column.colId === "name" ? { ...column, width: 96 } : column));

    columnState[3].width = 72;
    options.manuallySized.add("name");
    assert.equal(applyGridContentColumnWidths(api, [{ name: "AB1234567890" }], options), false);
    assert.equal(columnState[3].width, 72);
    assert.equal(updates.length, 2);
  });
});
