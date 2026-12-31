import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getBrand, listThemes, packageRoot, registered, resolvedTokens } from "./theme-catalog.mjs";

export function changes(left, right) {
  return Object.keys(right).filter(key => left[key] !== right[key]).map(key => ({ key, before: left[key], after: right[key] }));
}

// 比较每套主题展开后的实际令牌和组件映射，不能只看覆盖文件是否变化。
export function themeCss(root, id) {
  const brand = getBrand(root, id);
  const template = readFileSync(join(packageRoot, "dist/themes", (brand?.base || id) + ".css"), "utf8");
  if (!brand) return template;
  const tokens = resolvedTokens(root, id);
  return template.replace(/^(  --wl-([a-z0-9-]+): )([^;]+);$/gm, (_, prefix, key, prior) =>
    prefix + (key === "theme-id" ? id : tokens[key] ?? prior) + ";");
}
export function fingerprint(root, id) {
  return createHash("sha256").update(JSON.stringify(resolvedTokens(root, id)))
    .update(themeCss(root, id).replaceAll("\r\n","\n")).digest("hex");
}

export function verifyThemes(root, lock = JSON.parse(readFileSync(join(packageRoot, "standards/theme-baseline.json"), "utf8"))) {
  const ids = listThemes(root);
  const errors = [];
  for (const id of new Set([...Object.keys(lock), ...ids])) {
    if (!ids.includes(id)) { errors.push(id + " 缺少已登记资产"); continue; }
    const digest = fingerprint(root, id);
    if (registered.includes(id) && lock[id] !== digest) errors.push(id + " 的令牌或组件样式与已审定版本不同");
    if (!registered.includes(id) && Object.hasOwn(lock, id)) errors.push(id + " 不应从包内变为本地草稿");
  }
  if (errors.length) throw new Error("主题基线检查失败，" + errors.join("，") + "。请核对受影响的品牌和本次修改范围。");
  return ids;
}
