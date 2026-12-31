import standard from "../scripts/design-system/base.json" with { type: "json" };
import walsin from "../scripts/design-system/walsin.json" with { type: "json" };
import { resolveTheme } from "../scripts/design-system/resolve.mjs";

type Base = "base" | "walsin";
type Variables = Record<string, string>;
const reserved = new Set(["base", "walsin", "legacy", "static", "native", "default", "global", "constructor", "prototype"]);
const maxTokens = Object.keys(standard.tokens).length + Object.keys(standard.colors).length;
const own = (obj: object, name: string) => Object.prototype.hasOwnProperty.call(obj, name);

// 只接受平台提供的 JSON 数据，不执行属性读取器，也不接收样式表、选择器或资源地址。
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) {
    throw new Error("企业主题及 tokens 必须为 JSON 对象");
  }
  const keys = Reflect.ownKeys(value);
  if (keys.length > maxTokens) throw new Error("企业主题包含过多未登记字段");
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !property?.enumerable || !("value" in property)) {
      throw new Error("企业主题仅支持 JSON 数据属性");
    }
  }
  return value as Record<string, unknown>;
}

function checkToken(name: string, value: unknown): asserts value is string {
  if (typeof value !== "string" || !value || value.length > 256 || /[\x00-\x1f\x7f]/.test(value)) {
    throw new Error(`企业令牌 ${name} 需要简短的单行文本`);
  }
  if (name === "font-family-sans" && !value.split(",").every(part =>
    !/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(part.trim()) &&
    /^(?:"[\p{L}\d .-]+"|'[\p{L}\d .-]+'|[\p{L}][\p{L}\d .-]*)$/u.test(part.trim()))) {
    throw new Error("企业字体列表无效");
  }
  if (value.startsWith("$") || (value.endsWith("px") && parseFloat(value) > 4096)) {
    throw new Error(`企业令牌 ${name} 请使用实际设计值`);
  }
}

function overrides(base: Base, raw: Record<string, unknown>) {
  const colors: Variables = base === "walsin" ? { ...walsin.colors } : {};
  const tokens: Variables = base === "walsin" ? { ...walsin.tokens } : {};
  for (const [name, value] of Object.entries(raw)) {
    checkToken(name, value);
    const tone = name.slice("color-".length);
    if (name.startsWith("color-") && own(standard.colors, tone)) {
      const original = base === "walsin" ? walsin.colors : standard.colors;
      if (value.toLowerCase() === original[tone as keyof typeof original]) continue;
      colors[tone] = value.toLowerCase();
      // 华新有经评审的专用色阶。只在换掉对应种子色时重新派生，其他色阶不动。
      for (const key of Object.keys(tokens)) if (key.startsWith(name + "-")) delete tokens[key];
    } else {
      if (!own(standard.tokens, name) || name.startsWith("color-")) {
        throw new Error(`未登记或不可覆盖的企业令牌 ${name}`);
      }
      tokens[name] = value;
    }
  }
  return { colors, tokens };
}

const cache: Partial<Record<Base, Variables>> = {};
export function baselineTokens(base: Base): Readonly<Variables> {
  return cache[base] ??= Object.freeze(resolveTheme(standard, base === "walsin" ? walsin : {}));
}

export function resolveEnterpriseBrand(value: unknown): { id: string; base: Base; variables: Variables } {
  const data = record(value);
  const keys = ["schema", "id", "base", "tokens"];
  if (Object.keys(data).length !== keys.length || !keys.every(k => own(data, k)) || data.schema !== 1) {
    throw new Error("企业主题需要 schema: 1、id、base 和 tokens 四项");
  }
  const { id, base } = data;
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(id) || reserved.has(id)) {
    throw new Error("企业主题标识无效或与内置名称冲突");
  }
  if (base !== "base" && base !== "walsin") throw new Error("企业主题必须继承 base 或 walsin");
  const delta = overrides(base, record(data.tokens));
  const initial = baselineTokens(base);
  const resolved = resolveTheme(standard, delta);
  const variables: Variables = {};
  for (const [name, token] of Object.entries(resolved)) {
    if (initial[name] !== token) variables["--wl-" + name] = token;
  }
  return { id, base, variables };
}
