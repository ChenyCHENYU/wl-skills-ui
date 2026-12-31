/** 显式启用内容列宽的列。传入当前页实际显示的文本（例如字典标签），空值返回 null 或 undefined。 */
export interface TableContentColumn<Row> {
  header: string;
  readText: (row: Row) => string | number | boolean | null | undefined;
  minWidth: number;
  maxWidth: number;
  fit?: "compact" | "full-text";
  headerExtraWidth?: number;
  cellExtraWidth?: number;
}

/** 使用稳定列 ID。已有固定宽度或用户手调的列只计入可用空间。 */
export type TableColumnSizing<Row> = { key: string } & (
  | { width: number; content?: never }
  | { content: TableContentColumn<Row>; width?: never }
);

export interface TableColumnWidth {
  key: string;
  width: number;
}

export interface TableColumnWidthOptions {
  /** 当前可见列的总可用宽度，包含传入的固定宽度列；省略时只计算内容宽度。 */
  availableWidth?: number;
  /** 按当前表头、单元格字号分别测量文本，不包含留白和图标。 */
  measureText: (text: string, part: "header" | "cell") => number;
}

/** AG Grid 适配只依赖公开的显示列查询与部分列状态更新。 */
export interface GridColumnWidthApi {
  getAllDisplayedColumns(): readonly {
    getColId(): string;
    getActualWidth(): number;
    isPinned(): boolean;
  }[];
  applyColumnState(options: { state: { colId: string; width: number }[] }): boolean;
}

export interface GridColumnWidthOptions<Row> extends TableColumnWidthOptions {
  contentColumns: ReadonlyMap<string, TableContentColumn<Row>>;
  /** 宿主在恢复个性化配置后，及用户手动拖动列宽后，提供已锁定的列 ID。 */
  manuallySized?: ReadonlySet<string>;
}

interface MeasuredColumn extends TableColumnWidth {
  maxWidth: number;
  hasContent: boolean;
}

function measureColumn<Row>(
  key: string,
  content: TableContentColumn<Row>,
  rows: readonly Row[],
  measureText: TableColumnWidthOptions["measureText"],
): MeasuredColumn {
  const { header, readText, minWidth, maxWidth, fit } = content;
  if (
    !Number.isSafeInteger(minWidth) ||
    !Number.isSafeInteger(maxWidth) ||
    minWidth < 1 ||
    maxWidth < minWidth
  ) {
    throw new RangeError(`Invalid width bounds for table column ${key}`);
  }
  const headerExtraWidth = content.headerExtraWidth ?? 0;
  const cellExtraWidth = content.cellExtraWidth ?? 0;
  if (
    !Number.isFinite(headerExtraWidth) || headerExtraWidth < 0 ||
    !Number.isFinite(cellExtraWidth) || cellExtraWidth < 0
  ) {
    throw new RangeError(`Invalid extra width for table column ${key}`);
  }

  const textWidths: number[] = [];
  let longest = 0;
  let hasContent = false;
  for (const row of rows) {
    const value = String(readText(row) ?? "").trim();
    if (!value) continue;
    hasContent = true;
    const width = measureText(value, "cell");
    if (fit === "full-text") longest = Math.max(longest, width);
    else textWidths.push(width);
  }

  textWidths.sort((first, second) => first - second);
  const body = fit === "full-text"
    ? longest
    : (textWidths[Math.ceil(textWidths.length * 0.95) - 1] ?? 0);
  const headerWidth = measureText(header, "header") + headerExtraWidth;
  const bodyWidth = hasContent ? body + cellExtraWidth : 0;
  const width = Math.min(maxWidth, Math.ceil(Math.max(minWidth, headerWidth, bodyWidth)));
  return { key, width, maxWidth, hasContent };
}

function distributeRemainingWidth(columns: MeasuredColumn[], remaining: number): void {
  let growable = columns.filter((column) => column.hasContent && column.width < column.maxWidth);
  while (remaining > 0 && growable.length > 0) {
    const total = growable.reduce((sum, column) => sum + column.width, 0);
    const budget = remaining;
    for (const column of growable) {
      const share = Math.max(1, Math.floor((budget * column.width) / total));
      const added = Math.min(share, column.maxWidth - column.width, remaining);
      column.width += added;
      remaining -= added;
    }
    growable = growable.filter((column) => column.width < column.maxWidth);
  }
}

/**
 * 根据当前显示列、当前页数据和容器宽度计算列宽。只返回启用内容列宽的列，
 * 不修改传入状态。空间不足时保留内容宽度，让表格自身滚动；空列不参与剩余空间分配。
 */
export function planTableColumnWidths<Row>(
  columns: readonly TableColumnSizing<Row>[],
  rows: readonly Row[],
  options: TableColumnWidthOptions,
): TableColumnWidth[] {
  const { availableWidth, measureText } = options;
  if (availableWidth !== undefined && (!Number.isFinite(availableWidth) || availableWidth <= 0)) {
    return [];
  }

  const measurements = { header: new Map<string, number>(), cell: new Map<string, number>() };
  const measure: TableColumnWidthOptions["measureText"] = (text, part) => {
    const cache = measurements[part];
    const cached = cache.get(text);
    if (cached !== undefined) return cached;
    const pixels = measureText(text, part);
    const width = Number.isFinite(pixels) ? Math.max(0, pixels) : 0;
    cache.set(text, width);
    return width;
  };

  let usedWidth = 0;
  const measured: MeasuredColumn[] = [];
  for (const column of columns) {
    if (column.content === undefined) {
      if (!Number.isFinite(column.width) || column.width < 0) return [];
      usedWidth += column.width;
      continue;
    }
    const result = measureColumn(column.key, column.content, rows, measure);
    usedWidth += result.width;
    measured.push(result);
  }

  if (availableWidth !== undefined) {
    distributeRemainingWidth(measured, Math.floor(availableWidth - usedWidth));
  }
  return measured.map(({ key, width }) => ({ key, width }));
}

/** 仅向 AG Grid 写入已启用、可见且实际变化的列宽，保留宿主已有列状态。 */
export function applyGridContentColumnWidths<Row>(
  api: GridColumnWidthApi,
  rows: readonly Row[],
  options: GridColumnWidthOptions<Row>,
): boolean {
  const { contentColumns, manuallySized } = options;
  if (!contentColumns.size) return false;

  const currentWidths = new Map<string, number>();
  const columns = api.getAllDisplayedColumns().map((column): TableColumnSizing<Row> => {
    const key = column.getColId();
    const width = column.getActualWidth();
    currentWidths.set(key, width);
    const content = contentColumns.get(key);
    if (!content || column.isPinned() || manuallySized?.has(key)) return { key, width };
    return { key, content };
  });

  const state = planTableColumnWidths(columns, rows, options)
    .filter(({ key, width }) => currentWidths.get(key) !== width)
    .map(({ key, width }) => ({ colId: key, width }));
  return state.length > 0 && api.applyColumnState({ state });
}
