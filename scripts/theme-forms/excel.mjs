import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const modulePath = createRequire(import.meta.url).resolve("@oai/artifact-tool");
const { Workbook, SpreadsheetFile } = await import(pathToFileURL(modulePath));
const { quick, pages, appendix } = JSON.parse(await fs.readFile("sections.json", "utf8"));
const source = ["theme-base", "theme-walsin", ...pages.flatMap(p => p.groups.map(g => g.image))];
const images = new Map(await Promise.all(source.map(async id => [id, await fs.readFile(id + ".png")])));
const wb = Workbook.create();
const home = wb.worksheets.add("选方案");
const detail = wb.worksheets.add("细调样式");
const reference = wb.worksheets.add("技术附录");
const views = [];

const ink = "#162C4A", muted = "#405A76", faint = "#F4F7FB", blue = "#2656C5";
const white = "#FFFFFF", teal = "#16685A", pale = "#DFECFF";
const scheme = ["标准版", "华新版"];
const font = (size = 10, color = ink, bold = false) => ({ name: "Arial", size, color, bold });
const choice = key => quick.find(row => row[0] === key);

function prepare(sheet, columns, color) {
  sheet.showGridLines = false;
  sheet.tabColor = color;
  columns.forEach((px, i) => { sheet.getCell(0, i).format.columnWidthPx = px; });
}

function draw(sheet, range, text, height, bg, style, align = "left") {
  const cells = sheet.getRange(range);
  if (range.includes(":")) cells.merge();
  cells.values = [[text]];
  cells.format = { fill: bg, font: style, horizontalAlignment: align, verticalAlignment: "center", wrapText: true };
  cells.format.rowHeightPx = height;
}

function row(sheet, n, values, height, bg = white, style = font()) {
  const cells = sheet.getRange("A" + n + ":" + String.fromCharCode(64 + values.length) + n);
  cells.setNumberFormat("@");
  cells.values = [values];
  cells.format = {
    fill: bg, font: style, horizontalAlignment: "center", verticalAlignment: "center", wrapText: true,
    borders: { bottom: { style: "thin", color: "#E0E7EF" } },
  };
  cells.format.rowHeightPx = height;
}

function photo(sheet, id, n, col, width, offsetX, area) {
  const data = images.get(id);
  const height = Math.round(width * data.readUInt32BE(20) / data.readUInt32BE(16));
  const from = { row: n - 1, col, colOffsetPx: offsetX, rowOffsetPx: Math.round((area - height) / 2) };
  sheet.images.add({
    dataUrl: "data:image/png;base64," + data.toString("base64"),
    anchor: { from, extent: { widthPx: width, heightPx: height } },
  });
}

function heading(sheet, n, labels) {
  row(sheet, n, labels, 35, ink, font(10, white, true));
  if (sheet !== reference) sheet.getRange("D" + n).format.fill = blue;
}

function styleInput(sheet, n) {
  const field = sheet.getRange("D" + n);
  field.format.fill = pale;
  field.format.font = font(11, blue, true);
  return field;
}

function compare(sheet, n, entry, height) {
  const [key, name, base, walsin, hint] = entry;
  row(sheet, n, [name, base, walsin, null, hint], height, n % 2 ? white : faint);
  sheet.getRange("A" + n).format.font = font(10, ink, true);
  sheet.getRange("E" + n).format.font = font(10, muted);
  if (key === "color-primary") {
    sheet.getRange("B" + n).format.fill = base;
    sheet.getRange("C" + n).format.fill = walsin;
    sheet.getRange("B" + n + ":C" + n).format.font = font(10, white, true);
  }
  return styleInput(sheet, n);
}

// Only the scheme is mandatory. Custom colors and sizes stay valid outside the suggestion lists.
function suggestions([key, , base, walsin, hint]) {
  const limits = hint.match(/^([\d.]+)–([\d.]+)/)?.slice(1) || [];
  const candidates = key === "color-primary"
    ? ["松石绿", "标准蓝", "华新蓝"]
    : [base, walsin, ...limits].map(text => text.replace(/px$/, ""));
  return [...new Set(["保留", ...candidates, ...scheme])];
}

function decisionSheet() {
  prepare(home, [212, 168, 168, 188, 360], blue);
  draw(home, "A1:C1", "   企业界面选型单", 54, ink, font(18, white, true));
  draw(home, "D1:E1", "只填浅蓝格   ·   选好方案即可交回", 54, ink, font(11, white), "center");
  scheme.forEach((label, i) => {
    const [start, end] = i ? ["D", "E"] : ["A", "C"];
    const band = n => start + n + ":" + end + n;
    const banner = i ? "紧凑排列，适合逐行核对" : "留白更宽，适合日常阅读";
    draw(home, band(2), label + "      " + banner, 36, choice("color-primary")[i + 2], font(11, white, true), "center");
    draw(home, band(3), null, 244, faint, font());
    photo(home, source[i], 3, i ? 3 : 0, 421, 10, 244);
    const feature = "输入框 " + choice("form-height")[i + 2] + "    ·    列表每行 " + choice("table-row-height")[i + 2];
    draw(home, band(4), feature, 30, faint, font(10, muted, true), "center");
  });
  draw(home, "A5:E5", "   上图为模拟数据。在 D 列选方案，只填要改的项目，其余留空。", 43, white, font(12, ink, true));
  heading(home, 6, ["项目", ...scheme, "我的选择", "怎么选"]);
  row(home, 7, ["采用方案", ...scheme, scheme[0], "点左侧浅蓝格，从下拉列表选一套"], 40, "#EDF2F9", font(10, ink, true));
  styleInput(home, 7).dataValidation = {
    rule: { type: "list", values: scheme }, allowBlank: false,
    errorAlert: { style: "stop", title: "选择整体方案", message: "请选择标准版或华新版。" },
  };
  quick.forEach((record, i) => {
    const field = compare(home, i + 8, record, 35);
    field.dataValidation = { rule: { type: "list", values: suggestions(record) }, allowBlank: true };
  });
  const note = 8 + quick.length;
  draw(home, "A" + note + ":E" + note, "   浅蓝格可下拉选择或直接填写。尺寸填数字，主色可填松石绿、标准蓝、华新蓝或六位色值。上图是原方案，填写后不变。", 40, white, font(10, muted));
  row(home, note + 1, ["填写示例", "方案选华新版", "主色填松石绿", "列表行高填 40", "其余留空，保留华新版样式"], 39, "#E6F4F0", font(10, teal, true));
  home.getRange("C" + (note + 1)).format.fill = teal;
  home.getRange("C" + (note + 1)).format.font = font(10, white, true);
  draw(home, "A" + (note + 2) + ":E" + (note + 2), "   完成后保存为 .xlsx 交回。需要调整导航、字号或阴影时，再打开「细调样式」。技术附录无需填写。", 46, white, font(11, ink, true));
  views.push([home, "A1:E" + (note + 2), "choices"]);
}

function detailsSheet() {
  prepare(detail, [172, 167, 167, 150, 232, 323], teal);
  draw(detail, "A1:F1", "   细调样式    /    按需填写", 46, ink, font(15, white, true));
  draw(detail, "A2:F2", "   只改 D 列。填「标准版」或「华新版」可单独采用那一格的值，也可填写新值。其余留空，沿用首页方案。右侧为标准版实拍。", 42, white, font(10, muted));
  heading(detail, 3, ["项目", ...scheme, "我的选择", "填写参考", "标准版实拍"]);
  detail.freezePanes.freezeRows(3);
  let n = 4;
  pages.forEach((p, i) => {
    const first = n;
    draw(detail, "A" + n + ":F" + n, "   " + String(i + 1).padStart(2, "0") + "    " + p.title, 40, "#EAF0FB", font(12, ink, true));
    n++;
    draw(detail, "A" + n + ":F" + n, "   " + p.help, 36, white, font(10, muted));
    n++;
    for (const group of p.groups) {
      const start = n;
      const image = images.get(group.image);
      const px = Math.ceil(238 * image.readUInt32BE(20) / image.readUInt32BE(16));
      const minHeight = Math.ceil((px + 16) / group.rows.length);
      let height = 0;
      for (const record of group.rows) {
        const longest = Math.max(...record.slice(2, 4).map(v => v.length));
        const h = Math.max(minHeight, 44, Math.ceil(longest / 15) * 18 + 12);
        compare(detail, n++, record, h);
        height += h;
      }
      detail.getRange("F" + start + ":F" + (n - 1)).format.fill = faint;
      photo(detail, group.image, start, 5, 238, 14, height);
    }
    draw(detail, "A" + n + ":F" + n, "   核对效果     " + p.check, 41, "#EAF6F2", font(10, teal));
    views.push([detail, "A" + (i ? first : 1) + ":F" + n, "group-" + i]);
    n++;
  });
}

function appendixSheet() {
  prepare(reference, [263, 177, 313, 313, 84, 84], muted);
  draw(reference, "A1:C1", "   技术附录    /    仅供核对", 44, ink, font(15, white, true));
  draw(reference, "D1:F1", "WL-UI/2", 44, ink, font(10, white), "center");
  draw(reference, "A2:F2", "   本表记录两套原方案的参数，不随填写变化。色块用于对照标准版和华新版的实色。", 36, white, font(10, muted));
  heading(reference, 3, ["参数标识", "项目", ...scheme, "标准色", "华新色"]);
  reference.freezePanes.freezeRows(3);
  let n = 4;
  appendix.forEach((group, index) => {
    const first = n;
    draw(reference, "A" + n + ":F" + n, "   " + String(index + 1).padStart(2, "0") + "    " + group.title, 37, "#EAF0FB", font(11, ink, true));
    n++;
    for (const record of group.rows) {
      const h = Math.max(31, Math.ceil(Math.max(record[2].length, record[3].length) / 30) * 18 + 10);
      row(reference, n, record, h, n % 2 ? white : faint);
      reference.getRange("A" + n).format.font = font(10, muted);
      reference.getRange("A" + n).format.horizontalAlignment = "left";
      for (const [i, col] of ["E", "F"].entries()) {
        const color = record[i + 2];
        if (/^#[a-f\d]{6}$/i.test(color)) reference.getRange(col + n).format.fill = color;
      }
      n++;
    }
    views.push([reference, "A" + (index ? first : 1) + ":F" + (n - 1), "reference-" + index]);
  });
}

decisionSheet();
detailsSheet();
appendixSheet();
wb.recalculate();
const sample = await wb.inspect({ kind: "table", range: "选方案!A6:D15", include: "values,formulas", tableMaxRows: 10, tableMaxCols: 4 });
const errors = await wb.inspect({ kind: "match", searchTerm: "#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!", options: { useRegex: true, maxResults: 10 } });
await fs.writeFile("excel-validation.log", sample.ndjson + "\n" + errors.ndjson);
await Promise.all(views.map(async ([sheet, range, name]) => {
  const png = await wb.render({ sheetName: sheet.name, range, scale: 1, format: "png" });
  await fs.writeFile(name + ".png", new Uint8Array(await png.arrayBuffer()));
}));
await (await SpreadsheetFile.exportXlsx(wb)).save("base.xlsx");
