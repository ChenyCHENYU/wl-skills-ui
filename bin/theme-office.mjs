// 文档只携带设计数据。按中文名和附录 ID 识别行，不执行公式、不解压到项目或跟随资源链接。
import { lstatSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import { crc32 } from "node:zlib";
import { SaxesParser } from "saxes";
import yauzl from "yauzl";
import { packageRoot, resolveAsset, resolvedTokens } from "./theme-catalog.mjs";

import { appendValue, customerForm, versionMarker, isField } from "./theme-decisions.mjs";

const MB = 1024 * 1024;
const marker = "WL-UI/1/base";
const xmlPart = /^(?:word\/document|xl\/(?:sharedStrings|worksheets\/sheet\d+))\.xml$/;
export function editable(key) {
  return isField(key);
}
function inputError(what) {
  throw new Error("无法导入主题 · " + what);
}

async function readPart(zip, entry) {
  const chunks = [];
  let size = 0;
  const stream = await zip.openReadStreamPromise(entry);
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > entry.uncompressedSize) inputError("文档内部长度不一致");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (crc32(bytes) !== entry.crc32) inputError("文档内部校验失败，请重新保存");
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

async function unpack(file) {
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 20 * MB) inputError("请选择 20 MB 以内的普通文件");
  const zip = await yauzl.fromBufferPromise(readFileSync(file), { strictFileNames: true });
  const parts = new Map();
  let total = 0;
  try {
    if (zip.entryCount > 512) inputError("文档内部文件过多");
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (/vbaProject|\/embeddings\/|\/externalLinks\//i.test(name) || entry.isEncrypted()) {
        inputError("请移除宏、内嵌对象、外部链接或加密保护");
      }
      if (!xmlPart.test(name)) continue;
      total += entry.uncompressedSize;
      if (parts.has(name) || total > 12 * MB) inputError("文档包含重复或过大的数据表");
      // ZIP 惰性读取，每次只展开一份文字或表格内容。
      parts.set(name, await readPart(zip, entry));
    }
  } finally { zip.close(); }
  return parts;
}

function parse(xml, events) {
  const parser = new SaxesParser({ xmlns: true });
  parser.on("doctype", () => inputError("不支持外部实体或文档类型定义"));
  parser.on("opentag", tag => events.open(tag.local, tag.attributes));
  parser.on("text", events.text);
  parser.on("cdata", events.text);
  parser.on("closetag", tag => events.close(tag.local));
  parser.write(xml).close();
}

function sharedStrings(xml) {
  if (!xml) return [];
  const values = [];
  let value, reading;
  parse(xml, {
    open(tag) {
      if (tag === "si") value = "";
      if (tag === "t") reading = true;
    },
    text(str) { if (reading) value += str; },
    close(tag) {
      if (tag === "t") reading = false;
      if (tag === "si") values.push(value);
    },
  });
  return values;
}

function readSheet(xml, file, strings) {
  const rows = [];
  let row, column, type, value, reading;
  parse(xml, {
    open(tag, attr) {
      if (tag === "row") row = { where: file + " 第 " + attr.r?.value + " 行", cells: [] };
      if (tag === "c") {
        const ref = /^([A-Z]+)\d+$/.exec(attr.r?.value || "");
        if (!row || !ref) inputError("缺少 Excel 单元格地址");
        column = ["A", "B", "C", "D", "E", "F"].indexOf(ref[1]);
        type = attr.t?.value;
        value = "";
      }
      if (tag === "f") inputError((row?.where || file) + " 含公式，请粘贴为值");
      if (tag === "v" || tag === "t") reading = true;
    },
    text(str) { if (reading) value += str; },
    close(tag) {
      if (tag === "t" || tag === "v") reading = false;
      if (tag === "c" && column >= 0) {
        if (row.cells[column] !== undefined) inputError(row.where + " 有重复单元格");
        const s = type === "s" ? strings[Number(value)] : value;
        if (typeof s !== "string") inputError(row.where + " 的共享文本丢失");
        row.cells[column] = s.trim();
      }
      if (tag === "row") rows.push(row);
    },
  });
  return rows;
}

function readWord(xml) {
  const rows = [];
  let cells, value, reading;
  parse(xml, {
    open(tag) {
      if (["ins", "del", "moveFrom", "moveTo", "fldSimple", "instrText", "altChunk"].includes(tag) && cells) {
        inputError("Word 表格含修订或域，请先接受修订并仅填写纯文本");
      }
      if (tag === "tr") {
        if (cells) inputError("请勿在填写区嵌套表格");
        cells = [];
      }
      if (tag === "tc") value = "";
      if (tag === "t") reading = true;
      if (tag === "br" && cells) value += " ";
    },
    text(str) { if (reading && cells) value += str; },
    close(tag) {
      if (tag === "t") reading = false;
      if (tag === "tc") cells.push(value.trim());
      if (tag === "tr") {
        rows.push({ cells, where: "Word 表格第 " + (rows.length + 1) + " 行" });
        cells = undefined;
      }
    },
  });
  return rows;
}

function rowsFrom(parts, extension) {
  if (extension === ".docx" && parts.has("word/document.xml")) return readWord(parts.get("word/document.xml"));
  if (extension !== ".xlsx" || parts.has("word/document.xml")) inputError("文件内容与扩展名不符");
  const strings = sharedStrings(parts.get("xl/sharedStrings.xml"));
  return [...parts.entries()].filter(([name]) => name.startsWith("xl/worksheets/"))
    .flatMap(([name, xml]) => readSheet(xml, name.split("/").pop().replace(".xml", ""), strings));
}

export function fromRows(rows, id, { requireCurrent = false } = {}) {
  // 一些办公软件会在合并单元格的每个位置保存相同文本。按行归并，仍拒绝拼接的多份模板。
  const marks = rows.flatMap(({ cells }) => [...new Set(cells.filter(c => c === marker || c === versionMarker))]);
  if (marks.length !== 1) inputError("缺少模板标识或存在多份填写表，请用 wl-ui theme export 重新导出");
  if (marks[0] === versionMarker) return customerForm(rows, id);
  if (requireCurrent) inputError('交付模板版本已过期，请重新生成包含两套方案的填写表');
  // 已经发给客户的旧标准表继续可用。
  const baseline = resolvedTokens(packageRoot, "base");
  const seen = new Set();
  const tokens = Object.create(null);
  const asset = { schema: 1, id, base: "base", tokens };
  resolveAsset(asset);
  for (const { cells, where } of rows) {
    const [key, , reference, next] = cells;
    if (!key || !Object.hasOwn(baseline, key)) {
      if (key && /^[a-z][a-z0-9]*-[a-z0-9-]+$/.test(key) && next) inputError(where + " 未登记的标识 " + key);
      continue;
    }
    const at = where + " · " + key;
    if (seen.has(key)) inputError(at + " 重复出现");
    seen.add(key);
    if (baseline[key] !== reference) inputError(at + " 的标准值已变化，请还原标准列，仅修改新值列");
    if (!next) continue;
    if (!editable(key)) inputError(at + " 为只读值，请调整对应的基础参数");
    appendValue(asset, key, next, at);
  }
  const missing = Object.keys(baseline).filter(key => !seen.has(key));
  if (missing.length) inputError("缺少 " + missing.length + " 个参数行，包括 " + missing.slice(0, 3).join("、"));
  resolveAsset(asset);
  return asset;
}

export async function importForm(file, id, options) {
  const extension = extname(file).toLowerCase();
  if (![".docx", ".xlsx"].includes(extension)) inputError("只接受导出的 .xlsx 或 .docx 文件");
  let rows;
  try { rows = rowsFrom(await unpack(file), extension); }
  catch (err) {
    if (err.message?.startsWith("无法导入主题")) throw err;
    if (err.code === "ENOENT") inputError("找不到文件，请确认路径 " + file);
    if (err.code === "EACCES") inputError("无法读取文件，请确认访问权限");
    inputError("文档损坏或格式不受支持，请从原模板另存为 .xlsx 或 .docx 后重试");
  }
  return fromRows(rows, id, options);
}
