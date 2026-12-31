// 填写表和导入器共用标签与参考区间。建议只提醒，不决定企业能否选用某个合法值。
import form from "../standards/theme-form.json" with { type: "json" };
import { packageRoot, resolvedTokens, resolveAsset } from "./theme-catalog.mjs";

const labels = new Map(Object.entries(form.fields).map(([key, [name]]) => [name, key]));
const names = new Map([["标准版","base"],["标准","base"],["base","base"],["华新版","walsin"],["华新","walsin"],["walsin","walsin"]]);
export const choiceKey = "采用方案";
export const versionMarker = "WL-UI/2";
export const fieldLabel = key => form.fields[key]?.[0] ?? key;
export const isField = key => Object.hasOwn(form.fields, key);
export function displayValue(key, value) {
  if (key === "font-family-sans") return "系统字体";
  if (key.startsWith("shadow")) return "默认";
  return value;
}

function problem(message) {
  throw Error("无法导入主题 · " + message);
}

function selection(rows) {
  const decisions = rows.filter(({cells}) => cells[0] === choiceKey);
  if (decisions.length !== 1) problem("请保留唯一一行「采用方案」");
  const [, standard, walsin, choice] = decisions[0].cells;
  if (standard !== "标准版" || walsin !== "华新版") problem("请还原首页的两个参考方案");
  const brand = names.get(choice);
  if (!brand) problem("请在首页「采用方案」填写标准版或华新版");
  return brand;
}

function parseValue(key, text, source, refs) {
  if (names.has(text)) return refs[names.get(text)][key];
  if (["保留","保持","不变","沿用"].includes(text) || text === displayValue(key, source)) return source;
  if (key === "color-primary" && Object.hasOwn(form.palette, text)) return form.palette[text];
  if (source.endsWith("px") && /^\d+(?:\.\d+)?\s*(?:像素|px)?$/i.test(text)) return parseFloat(text) + "px";
  if (/^(?:#|rgba)/i.test(source) && /^[0-9a-f]{6}$/i.test(text)) return "#" + text;
  return text;
}

// 明确填回原值也有意义，例如改按钮圆角的同时，树节点仍需维持原尺寸。
export function appendValue(asset, key, next, position) {
  try { resolveAsset({ ...asset, tokens:{ [key]: next } }); }
  catch (error) {
    const info = form.fields[key];
    const help = info ? "。可填「保留」或参照样例，" + info[1] : "";
    problem(position + " · " + error.message + help);
  }
  asset.tokens[key] = next;
}

function assertComplete(seen, expected, section) {
  const missing = expected.filter(key => !seen.has(key));
  if (missing.length) problem(section + "缺少 " + missing.length + " 行，包括 " + missing.slice(0, 3).map(fieldLabel).join("、"));
}

export function customerForm(rows, id) {
  const base = selection(rows);
  const refs = {base: resolvedTokens(packageRoot,"base"), walsin: resolvedTokens(packageRoot,"walsin")};
  const asset = {schema:1, id, base, tokens:Object.create(null)};
  const seen = new Set(), appendix = new Set();
  for (const {cells: [name, left, right, value], where} of rows) {
    const at = where + " · " + name;
    if (Object.hasOwn(refs.base, name)) {
      if (appendix.has(name)) problem(at + " 在技术附录重复出现");
      if (right !== refs.base[name] || value !== refs.walsin[name] || (isField(name) && left !== fieldLabel(name))) {
        problem(at + " 技术附录已改动，请还原参考值，只填写「我的选择」");
      }
      appendix.add(name);
      continue;
    }
    const key = labels.get(name);
    if (!key) {
      // 合并单元格和示例行可能重复填充，但不能悄悄丢弃自行添加的参数。
      const referencePair = [left, right].every(v => /^(?:#|rgba\(|\d|默认$|系统字体$)/i.test(v || ""));
      if (value && (referencePair || /^[a-z][a-z0-9]*-[a-z0-9-]+$/.test(name)) && name !== left) {
        problem(at + " 未登记的标识，请使用原表填写");
      }
      continue;
    }
    if (seen.has(key)) problem(at + " 重复出现");
    seen.add(key);
    if (displayValue(key, refs.base[key]) !== left || displayValue(key, refs.walsin[key]) !== right) {
      problem(at + " 参考列已改动，请还原原值。只填写「我的选择」");
    }
    if (value) appendValue(asset, key, parseValue(key, value, refs[base][key], refs), at);
  }
  assertComplete(seen, Object.keys(form.fields), "客户填写区");
  assertComplete(appendix, Object.keys(refs.base), "技术附录");
  resolveAsset(asset);
  return asset;
}

export function reviewChoices(asset) {
  const baseline = resolvedTokens(packageRoot, asset.base);
  const { variables } = resolveAsset(asset);
  const value = key => variables["--wl-" + key] ?? baseline[key];
  const warnings = [];
  for (const key of Object.keys(asset.tokens)) {
    const [name, , low, high] = form.fields[key] || [];
    const num = parseFloat(value(key));
    if (low !== undefined && (num < low || num > high)) {
      warnings.push(name + "为 " + value(key) + "，建议 " + low + "–" + high + "。已保留填写值，请在页面复核。");
    }
  }
  if (value("pagination-height") !== baseline["pagination-height"] &&
    value("jh-pagination-height") !== value("pagination-height") && !Object.hasOwn(asset.tokens, "jh-pagination-height")) {
    warnings.push("普通翻页按钮已改为 " + value("pagination-height") + "，旧平台分页仍为 " + value("jh-pagination-height") +
      "。如需同步，请在「细调样式」填写「平台专用分页高度」。");
  }
  if (parseFloat(value("form-height")) <= parseFloat(value("form-font-size"))) {
    warnings.push("输入框高度不足，请检查是否遮挡表单文字。");
  }
  if (value("color-primary").toLowerCase() === value("surface-panel").toLowerCase()) {
    warnings.push("主色与卡片底色相同，链接可能看不清。");
  }
  return warnings;
}
