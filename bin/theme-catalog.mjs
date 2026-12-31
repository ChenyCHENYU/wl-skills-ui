// 安装时只读标识；仅选中某个品牌时才解析其内容。未登记的企业草稿不进入 npm。
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const packageRoot = fileURLToPath(new URL("../", import.meta.url));
export const brandDir = "wl-ui-themes";
const read = file => JSON.parse(readFileSync(file, "utf8"));
export const builtIns = read(join(packageRoot, "dist/theme-ids.json"));
const packaged = read(join(packageRoot, "package.json")).files
  .filter(f => /^wl-ui-themes\/[a-z][a-z0-9-]*\.json$/.test(f)).map(f => f.slice(brandDir.length + 1, -5));
export const registered = [...builtIns, ...packaged];
const require = createRequire(import.meta.url);
export function resolveAsset(brand) {
  // 源码回归读取未编译的同一解析器，已安装包从发布物读取。
  const source = join(packageRoot, "runtime/enterprise-brand.ts");
  const api = require(existsSync(source) ? source : "../es/theme.js");
  return api.resolveEnterpriseBrand(brand);
}
export function checkId(id) {
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(id) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id)) {
    throw new Error("主题标识应以小写字母开头，仅含小写字母、数字和短横线，最长 48 位。");
  }
  return id;
}
export function brandDirectory(root) {
  const dir = join(root, brandDir);
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (info && !info.isDirectory()) throw new Error(brandDir + " 必须是当前工程的普通目录");
  return dir;
}
function localIds(root) {
  const dir = brandDirectory(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith(".json")).map(f => checkId(f.slice(0, -5))).sort();
}
function isPackage(root) {
  return existsSync(root) && realpathSync(root) === realpathSync(packageRoot);
}
export function listThemes(root) {
  return [...new Set([...registered, ...localIds(root)])];
}
function sourceFor(root, id) {
  checkId(id);
  const local = join(brandDirectory(root), id + ".json");
  const present = lstatSync(local, { throwIfNoEntry: false });
  if (present && registered.includes(id) && (!isPackage(root) || builtIns.includes(id))) {
    throw new Error("本地主题与包内标识重复：" + id + "。请先核对资产，不能覆盖已有主题。");
  }
  if (builtIns.includes(id)) return;
  if (packaged.includes(id)) return join(brandDirectory(packageRoot), id + ".json");
  if (!present) throw new Error("未找到主题 " + id + "。请核对包版本或导入对应资产，不会自动换肤。");
  return local;
}
export function getBrand(root, id) {
  const file = sourceFor(root, id);
  if (!file) return;
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 65536) throw new Error("主题资源需要 64 KB 以内的普通 JSON 文件");
  const value = read(file);
  if (value?.id !== id) throw new Error("资源中的主题标识与文件名不一致：" + id);
  resolveAsset(value);
  return value;
}
export function brandSpecifier(root, id) {
  if (!sourceFor(root, id)) return;
  return (packaged.includes(id) ? "@agile-team/wl-skills-ui/brands/" : "../" + brandDir + "/") + id + ".json";
}
export function resolvedTokens(root, id) {
  const asset = getBrand(root, id);
  const base = read(join(packageRoot, "dist/themes", (asset?.base || id) + ".json"));
  const tokens = Object.fromEntries(Object.entries(base).filter(([k]) => k.startsWith("--wl-")).map(([k, v]) => [k.slice(5), v]));
  if (asset) {
    for (const [k,v] of Object.entries(resolveAsset(asset).variables)) tokens[k.slice(5)] = v;
  }
  return tokens;
}
