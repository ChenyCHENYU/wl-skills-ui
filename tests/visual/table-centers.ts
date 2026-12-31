/** 直接测可见内容的外框。只检查计算样式会漏掉 flex、padding 或自定义插槽偏移。 */
export function tableCenters() {
  const measure = (selector: string) => Array.from(document.querySelectorAll(selector), cell => {
    const box = cell.parentElement!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(cell);
    const item = cell.querySelector(".el-checkbox__inner, .el-tag, .el-link") ?? range;
    const rect = item.getBoundingClientRect();
    return rect.width && box.width ? Math.abs(rect.x + rect.width / 2 - box.x - box.width / 2) : Infinity;
  });
  const headers = measure(".el-table__header th.el-table__cell > .cell");
  const body = measure(".el-table__body td.el-table__cell > .cell");
  return {
    headerCells: headers.length, dataCells: body.length,
    headerAligned: headers.length > 0 && Math.max(...headers) <= 1,
    bodyAligned: body.length > 0 && Math.max(...body) <= 1,
    maxHeaderOffset: Math.max(...headers), maxBodyOffset: Math.max(...body),
  };
}
